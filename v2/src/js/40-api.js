/* Koppelingen: Strava, Google Agenda, prijscontrole, agendabestand */
const unwrap=r=>{const d=r.payload??r.structuredContent??r.content?.find(c=>c.type==='text')?.text;return typeof d==='string'?JSON.parse(d):d};
const call=(tool,args)=>S.mcp.callTool('Strava',tool,args).then(unwrap);
const gcal=(tool,args)=>S.mcp.callTool('Google Calendar',tool,args).then(unwrap);
async function loadPace(id){
  if(id in S.pace)return;S.pace[id]=null;
  try{
    const from=new Date(Date.now()-90*864e5).toISOString().slice(0,19);
    let m=0,offset=0;
    for(let i=0;i<3;i++){
      const d=await call('search_activities',{bike_id:id,start_date_min:from,first:100,offset});
      d.activities.forEach(a=>m+=a.summary.distance||0);
      if(!d.has_next_page)break;offset=d.next_offset;
    }
    S.pace[id]=m/1000/(90/7);
  }catch(e){S.pace[id]=-1}
  render();
}
/* ---- natte km uit het weer dat Strava bij een rit geeft ---- */
/* In Cloudflare levert de Worker b.wet al aan; zonder weergegevens blijft b.wet leeg */
const WET_RE=/rain|drizzle|shower|thunder|sleet|snow|hail/i;
const isWet=a=>a.sport_type!=='VirtualRide'&&WET_RE.test(a.weather?.condition||'');
const wetSeen={};
async function loadWet(b){
  if(b.wet||wetSeen[b.id])return;wetSeen[b.id]=true;
  try{
    const rides=[];let offset=0,weather=false;
    for(let i=0;i<10;i++){
      const d=await call('search_activities',{bike_id:b.id,first:100,offset});
      d.activities.forEach(a=>{
        if(a.weather)weather=true;
        const wet=isWet(a);
        rides.push([(a.summary.distance||0)/1000,wet?1:0,+String(a.start_local).slice(0,4)]);
      });
      if(!d.has_next_page)break;offset=d.next_offset;
    }
    if(weather){b.wet=rides;render()}
  }catch(e){delete wetSeen[b.id]}
}
/* ---- ritten ---- */
const inYear=x=>+String(x.date).slice(0,4)===S.ridesYear;
async function loadRides(id){
  const R=S.rides[id]||(S.rides[id]={items:[],next:0,more:true,loading:false});
  if(R.loading||!R.more)return;
  R.loading=true;R.error='';render();
  try{
    const d=await call('search_activities',{bike_id:id,first:50,offset:R.next});
    d.activities.forEach(a=>R.items.push({id:a.id,name:a.name,date:a.start_local,km:(a.summary.distance||0)/1000,wet:isWet(a),place:String(a.location_summary||'').replace(/, (Netherlands|Nederland)$/,'')}));
    R.osm=d.places_source==='osm';R.more=!!d.has_next_page;R.next=d.next_offset??R.next+50;
  }catch(e){R.error=t('rides_err')}
  R.loading=false;render();
}
async function ensureRides(id){
  while(true){
    const R=S.rides[id];
    if(R&&(R.loading||R.error||!R.more||R.items.filter(inYear).length>=S.ridesShow||(R.items.length&&+String(R.items[R.items.length-1].date).slice(0,4)<S.ridesYear)))return;
    await loadRides(id);
  }
}
/* km die na een datum zijn gereden (voor onderhoud met een datum in het verleden); gooit bij een fout */
async function kmAfter(bikeId,day){
  const next=new Date(day+'T12:00:00Z');next.setUTCDate(next.getUTCDate()+1);
  let offset=0,d,after=0;
  for(let n=0;n<20;n++){
    d=await call('search_activities',{bike_id:bikeId,start_date_min:next.toISOString().slice(0,10)+'T00:00:00',first:100,offset});
    d.activities.forEach(x=>after+=x.summary.distance||0);
    if(!d.has_next_page)break;offset=d.next_offset;
  }
  if(d.has_next_page)throw new Error('te veel ritten');
  return after/1000;
}
/* ---- agendabestand (.ics) ---- */
const whyLines=(p,i)=>[i.kmOn?t('ev_km',nl(p.interval),nl(Math.max(0,i.left))):'',i.due?t('ev_time',p.months,fdate(i.due)):'',t('ev_est')+t('ev_auto')].filter(Boolean);
const icsEsc=s=>String(s).replace(/\\/g,'\\\\').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/\r?\n/g,'\\n');
const ymd=d=>d.getFullYear()+String(d.getMonth()+1).padStart(2,'0')+String(d.getDate()).padStart(2,'0');
function buildIcs(){
  const stamp=new Date().toISOString().replace(/[-:]/g,'').slice(0,15)+'Z';
  const L=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Fietsonderhoud//NL','CALSCALE:GREGORIAN'];
  let n=0;
  S.bikes.forEach(b=>S.parts.filter(p=>p.bike===b.id).forEach(p=>{
    const i=infoOf(p,b),d=dueDate(i);if(!d)return;n++;
    const end=new Date(d);end.setDate(end.getDate()+1);
    const title=t('ev_title',b.name,p.name),alarm=m=>['BEGIN:VALARM','ACTION:DISPLAY',`DESCRIPTION:${icsEsc(title)}`,`TRIGGER:-P${m}D`,'END:VALARM'];
    L.push('BEGIN:VEVENT',`UID:${p.id}@fietsonderhoud`,`DTSTAMP:${stamp}`,`DTSTART;VALUE=DATE:${ymd(d)}`,`DTEND;VALUE=DATE:${ymd(end)}`,`SUMMARY:${icsEsc(title)}`,`DESCRIPTION:${icsEsc(whyLines(p,i).join('\n'))}`,'TRANSP:TRANSPARENT',...alarm(14),...alarm(7),...alarm(1),'END:VEVENT');
  }));
  L.push('END:VCALENDAR');
  return{n,text:L.join('\r\n')+'\r\n'};
}
async function exportIcs(btn){
  const{n,text}=buildIcs();
  if(!n){say(t('ics_none'));return}
  btn.disabled=true;
  try{await S.dl.save({filename:t('ics_name'),data:new Blob([text],{type:'text/calendar'})});say(t('ics_ok',n))}
  catch(e){if(e?.code!=='declined')say(t('ics_fail'))}
  btn.disabled=false;
}
/* ---- Google Agenda: precies een schrijver tegelijk ----
   Een scherm mag alleen bijwerken als het de 'lease' in het _cal-document heeft.
   Claim, even wachten, teruglezen: staat mijn naam er nog, dan ben ik de schrijver. */
const ME=Math.random().toString(36).slice(2,10);
const LEASE_MS=90000;
async function claimLease(){
  const on=(await S.col.doc('_cal').get()).data();
  if(!on||!on.on)return false;
  const ref=S.col.doc('_lease'),sn=await ref.get(),c=sn.exists?sn.data():null;
  if(c&&c.by!==ME&&c.until>Date.now())return false;
  await ref.set({by:ME,until:Date.now()+LEASE_MS});
  await sleep(1200+Math.random()*800);
  const c2=(await ref.get()).data();
  return !!(c2&&c2.by===ME);
}
async function releaseLease(){
  try{const ref=S.col.doc('_lease'),c=(await ref.get()).data();if(c&&c.by===ME)await ref.set({by:ME,until:0})}catch(e){}
}
const isoD=d=>d.toLocaleDateString('sv-SE');
function eventArgs(b,p,i,d){
  const end=new Date(d);end.setDate(end.getDate()+1);
  return{summary:t('ev_title',b.name,p.name),description:whyLines(p,i).join('<br>'),startTime:isoD(d)+'T00:00:00',endTime:isoD(end)+'T00:00:00',allDay:true,availability:'AVAILABILITY_FREE',colorId:'11',notificationLevel:'NONE',overrideReminders:[{method:'popup',minutes:20160},{method:'popup',minutes:10080},{method:'popup',minutes:1440}]};
}
function calErr(e){
  if(['server_not_connected','server_not_found','needs_reauth'].includes(e?.code))return t('cal_e_conn');
  if(['not_granted','consent_required','approval_required','blocked_by_policy'].includes(e?.code))return t('cal_e_perm');
  return t('cal_e_other',e?.message?': '+e.message:'.');
}
function setStat(s){S.calStatus=s;const x=$('calstat');if(x)x.textContent=s}
let syncT=null;
function scheduleSync(){clearTimeout(syncT);syncT=setTimeout(()=>syncAll(false),1500)}
async function syncAll(manual){
  if(S.syncing||!S.calCfg.on||!S.col||!S.loaded||(S.calFailed&&!manual))return;
  if(!manual&&Date.now()-(S.lastSync||0)<60000)return;
  S.lastSync=Date.now();
  if(!manual&&S.bikes.some(b=>S.pace[b.id]==null))return;
  S.syncing=true;if(manual)setStat(t('cal_busy'));
  let made=0,moved=0;
  try{
    if(!await claimLease()){if(manual)setStat(t('cal_other_dev'));S.syncing=false;return}
    const stored=async p=>{const sn=await S.col.doc(p.id).get();return sn.exists?(sn.data().cal||null):null};
    for(const b of S.bikes)for(const p of S.parts.filter(x=>x.bike===b.id)){
      const i=infoOf(p,b),d=dueDate(i);if(!d)continue;
      const day=isoD(d),cal=await stored(p);
      if(!cal||!cal.id){
        const ev=await gcal('create_event',eventArgs(b,p,i,d));
        try{await S.col.doc(p.id).update({cal:{id:ev.id,date:day,rv:3}})}catch(e){await gcal('delete_event',{eventId:ev.id,notificationLevel:'NONE'}).catch(()=>{});throw e}
        made++;
      }else{
        const diff=Math.abs((new Date(day)-new Date(cal.date))/864e5);
        if(cal.rv!==3||(i.over?cal.date>isoD(new Date()):diff>=7)){
          try{await gcal('update_event',{eventId:cal.id,...eventArgs(b,p,i,d)});await S.col.doc(p.id).update({cal:{id:cal.id,date:day,rv:3}});moved++}
          catch(e){
            if(e?.code!=='tool_error')throw e;
            const ev=await gcal('create_event',eventArgs(b,p,i,d));await S.col.doc(p.id).update({cal:{id:ev.id,date:day,rv:3}});made++;
          }
        }
      }
    }
    const tm=new Date().toLocaleTimeString(loc(),{hour:'2-digit',minute:'2-digit'});
    setStat(made+moved?t('cal_done',tm,made,moved):t('cal_ok',tm));
  }catch(e){S.calFailed=true;setStat(calErr(e))}
  await releaseLease();
  S.syncing=false;
}
async function enableCal(){
  S.calFailed=false;S.calCfg={on:true};
  await save(()=>S.col.doc('_cal').set({on:true}));
  render();syncAll(true);
}
async function disableCal(btn){
  if(!btn.dataset.sure){btn.dataset.sure=1;btn.textContent=t('cal_off_sure');return}
  btn.disabled=true;let fail=0;
  await save(()=>S.col.doc('_cal').set({on:false}));
  S.calCfg={on:false};S.calStatus='';
  for(const p of S.parts.filter(x=>x.cal)){
    try{await gcal('delete_event',{eventId:p.cal.id,notificationLevel:'NONE'})}catch(e){fail++}
    await S.col.doc(p.id).update({cal:null}).catch(()=>{});
  }
  say(fail?t('cal_unl_fail',fail):t('cal_unl'));
  render();
}
/* ---- prijscontrole ---- */
const PC_PROMPT='Zoek op het web de meest recente (actuele) prijs in euro, inclusief btw en zonder verzendkosten, voor elk onderdeel hieronder. Geef per onderdeel twee prijzen. (1) shop_price: de actuele prijs bij dezelfde webshop als shop_url (alleen als shop_url is ingevuld). (2) other_price: de laagste actuele prijs bij een andere webshop die naar Nederland levert, met other_url (de productpagina) en other_shop (naam). Gebruik alleen de gewone productpagina van een webshop: nooit een document, PDF, prijslijst, catalogus of printversie (zoals een link met /print/). Neem alleen een prijs over als je die op een productpagina hebt gezien en het precies hetzelfde product is (zelfde merk, model, maat en aantal speeds). Verzin nooit een prijs of link. Antwoord ALLEEN met JSON, een lijst met voor elk onderdeel {"id":"...","shop_price":getal of null,"other_price":getal of null,"other_url":"https://... of null","other_shop":"naam of null"}. Onderdelen: ';
async function priceCheck(){
  if(!S.smp||S.pcBusy||!S.col||!S.loaded)return;
  const list=S.parts.filter(p=>S.bikes.some(b=>b.id===p.bike)&&String(p.gear||'').trim());
  if(!list.length)return;
  S.pcBusy=true;S.pcMsg=t('pc_busy');render();
  try{
    const items=list.map(p=>({id:p.id,product:[p.gear,p.spec].filter(Boolean).join(' '),ean:p.sku||null,shop_url:isHttps(p.shop)&&!isDocUrl(p.shop)?p.shop:null}));
    const res=await S.smp.json(PC_PROMPT+JSON.stringify(items),{webSearch:true,cache:false});
    const arr=Array.isArray(res)?res:(res&&Array.isArray(res.results)?res.results:[]);
    let n=0;
    for(const p of list){
      const r=arr.find(x=>x&&x.id===p.id)||{},it=items.find(x=>x.id===p.id);
      const upd=priceUpdates(p,r,it.shop_url,isoDay());
      if(Object.keys(upd).length){await S.col.doc(p.id).update(upd);n++}
    }
    await S.col.doc('_pc').set({date:isoDay(),at:Date.now()});
    S.pcMsg=t('pc_done',new Date().toLocaleTimeString(loc(),{hour:'2-digit',minute:'2-digit'}),n);
  }catch(e){
    if(e&&e.code==='not_granted'){S.smp=null;S.pcMsg=t('pc_denied')}else S.pcMsg=t('pc_fail');
  }
  S.pcBusy=false;render();
}
/* ---- foto's ---- */
function shrink(f,max=1400){return new Promise((ok,no)=>{const u=URL.createObjectURL(f),i=new Image();i.onerror=()=>no(new Error('img'));i.onload=()=>{const k=Math.min(1,max/Math.max(i.width,i.height)),c=document.createElement('canvas');c.width=Math.round(i.width*k);c.height=Math.round(i.height*k);c.getContext('2d').drawImage(i,0,0,c.width,c.height);URL.revokeObjectURL(u);c.toBlob(b=>b?ok(b):no(new Error('blob')),'image/jpeg',.85)};i.src=u})}
async function setPhoto(b,f){
  try{const blob=await shrink(f),r=await S.assets.upload(blob);savePrefs({photos:{...(S.prefs.photos||{}),[b.id]:r.url}})}catch(e){say(t('photo_fail'))}
}
function savePrefs(p){
  S.prefs={...S.prefs,...p};applyPrefs();render();
  if(S.col)save(()=>S.col.doc('_prefs').set({hidden:hiddenIds(),lang:S.prefs.lang||null,photos:S.prefs.photos||{}}));
}
