/* Gemaakt door build.py, niet bewerken */
const clamp=x=>Math.max(0,Math.min(1,x));
/* Kern: zuivere berekeningen zonder scherm of netwerk. Te testen met node (zie tests/core.test.js). */
const DEF=[['p_chain',3000,0],['p_cassette',9000,0],['p_front',5000,0],['p_rear',3500,0],['p_pads',3000,0],['p_fluid',0,24]];
/* referentiedatum voor het tijdsinterval: laatste onderhoud, anders de startdatum */
function refDate(p){const l=p.log||[];return l.length?l[l.length-1].date:(p.sinceDate||null)}
/* regen: ketting en remblokken slijten harder; elke natte km telt dan 1,5 keer (per onderdeel aan te passen) */
const wetFactor=p=>p.wetx!=null&&p.wetx!==''?Math.max(1,+p.wetx||1):/^(?!.*(blad|ring|wiel))(?=.*(ketting|chain|remblok|brake pad))/i.test(p.name||'')?1.5:1;
/* natte km binnen de laatste 'km' kilometers; rides = [[km,nat,jaar]], nieuwste eerst */
function wetKm(rides,km){
  let left=km,w=0;
  for(const[d,wet]of rides||[]){if(left<=0)break;const x=Math.min(d,left);if(wet)w+=x;left-=x}
  return w;
}
/* b = {km, wet?}, rate = km per week of null/-1 als onbekend, now = Date.now() */
function info(p,b,rate,now=Date.now()){
  const kmOn=p.interval>0,used=Math.max(0,b.km-p.start);
  const wet=wetKm(b.wet,used),extra=wet*(wetFactor(p)-1);
  const left=kmOn?p.interval-used-extra:null;
  const kmR=kmOn?clamp(left/p.interval):1;
  const kmDays=kmOn&&left>0&&rate>0?Math.round(left/rate*7):null;
  let tDays=null,tR=1,due=null;
  if(p.months>0){
    const ref=refDate(p);
    if(ref){due=new Date(ref);due.setMonth(due.getMonth()+p.months);tDays=Math.ceil((due-now)/864e5);tR=clamp(tDays/(p.months*30.44))}
  }
  const over=(kmOn&&left<=0)||(tDays!=null&&tDays<=0);
  const cand=[kmDays,tDays].filter(x=>x!=null&&x>0);
  const days=over?0:cand.length?Math.min(...cand):null;
  return{kmOn,used,wet,extra,left,kmR,kmDays,tDays,tR,due,over,days,limit:tDays!=null&&tR<kmR?'tijd':'km',r:Math.min(kmR,tR)};
}
function levelOf(i){
  if(i.over)return 'late';
  return i.r<=.2||(i.days!=null&&i.days<=30)?'soon':'ok';
}
/* verwachte onderhoudsdatum (of null) */
function dueDate(i,now=Date.now()){
  if(i.over)return new Date(now);
  const c=[i.kmDays,i.tDays].filter(x=>x!=null);
  return c.length?new Date(now+Math.min(...c)*864e5):null;
}
/* sorteersleutel: te laat eerst, dan het minste aantal dagen, dan de minste ruimte */
const sortKey=i=>i.over?-1:i.days!=null?i.days:Infinity;
const byDue=(ia,ib)=>{const ka=sortKey(ia),kb=sortKey(ib);return ka===kb?ia.r-ib.r:ka<kb?-1:1};
/* prijs: eigen prijs of laatst gevonden prijs elders */
const cheaper=p=>+p.price>0&&+p.bprice>0&&+p.bprice<+p.price;
/* nieuwe velden bij opslaan van een onderdeel (prijzen, handmatig/automatisch) */
function shopFields(p,extra,today){
  const o={...extra};
  Object.keys(o).forEach(k=>{if(o[k]===''||o[k]==null)delete o[k]});
  const chg=String(o.bprice??'')!==String(p.bprice??'')||(o.bshop||'')!==(p.bshop||'');
  if(chg)o.bman=true;else{if(p.bman)o.bman=true;if(p.bauto)o.bauto=true}
  if(chg)o.bdate=today;else if(p.bdate)o.bdate=p.bdate;
  if(String(o.price??'')!==String(p.price??''))o.pdate=today;else if(p.pdate)o.pdate=p.pdate;
  return o;
}
/* nieuw logboek na onderhoud op 'day' (YYYY-MM-DD); afterM = meters gereden na die dag */
function addLog(p,b,log,day,by,what,afterKm){
  const km=b.km-afterKm,date=day+'T12:00:00';
  const newest=!log.some(h=>h.date.slice(0,10)>day);
  const prev=log.filter(h=>h.date.slice(0,10)<=day).pop();
  const from=newest?p.start:prev?.km,part=from==null?null:Math.max(0,Math.round(km-from));
  const all=[...log,{date,km:Math.round(km),part,by,bike:b.id,what}].sort((x,y)=>x.date.localeCompare(y.date)).slice(-50);
  return{log:all,start:newest?km:p.start};
}
/* prijscontrole: bepaal wat er bijgewerkt moet worden uit het antwoord */
function priceUpdates(p,r,shopUrl,today){
  const upd={},okP=v=>Number.isFinite(v)&&v>0&&v<5000,rd=v=>Math.round(v*100)/100;
  const sp=+r.shop_price;
  if(shopUrl&&okP(sp)&&rd(sp)!==+p.price){upd.price=rd(sp);upd.pdate=today}
  if(!p.bman){
    const op=+r.other_price,url=String(r.other_url||'');
    if(okP(op)&&isHttps(url)&&!isDocUrl(url)){if(rd(op)!==+p.bprice||url!==p.bshop){upd.bprice=rd(op);upd.bshop=url;upd.bdate=today}upd.bauto=true}
    else if(p.bauto){upd.bprice=null;upd.bshop=null;upd.bdate=null;upd.bauto=false}
  }
  return upd;
}

/* Eén onderhoudsmoment aanpassen of verwijderen (patch=null). Geeft het nieuwe logboek en de nieuwe startstand.
   idx = plaats in p.log. 'start' volgt het nieuwste moment, alleen als dat moment wijzigt. */
function editLog(p,idx,patch){
  const log=(p.log||[]).map(h=>({...h}));
  if(idx<0||idx>=log.length)return{log:p.log||[],start:p.start};
  const newest=l=>l.reduce((m,h,i)=>!m||h.date>=m.h.date?{h,i}:m,null);
  const wasNewest=newest(log).i===idx;
  if(patch)log[idx]={...log[idx],...patch};else log.splice(idx,1);
  const hit=patch?log[idx]:null;
  log.sort((x,y)=>x.date.localeCompare(y.date));
  /* onderdeel-km tussen twee momenten opnieuw uitrekenen waar een voorganger is */
  for(let i=1;i<log.length;i++)if(hit&&(log[i]===hit||log[i-1]===hit)||!hit)log[i].part=Math.max(0,Math.round(log[i].km-log[i-1].km));
  let start=p.start;
  const n=log.length?newest(log):null;
  if(n&&(wasNewest||(hit&&n.h===hit)||!hit&&wasNewest))start=n.h.km;
  return{log,start};
}

/* totaal gereden met het onderdeel: fietsstand nu min de vroegste bekende beginstand.
   Beginstand = de huidige start of (km - onderdeel-km) van een onderhoudsmoment, de laagste telt. */
function totalKm(p,bikeKm){
  const origins=[p.start,...(p.log||[]).filter(h=>h.part!=null).map(h=>h.km-h.part)].filter(Number.isFinite);
  return Math.max(0,bikeKm-Math.min(...origins));
}

export{info,dueDate};
