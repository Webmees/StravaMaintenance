/* Fietsscherm en onderdeelscherm */
const SHOPF=['mtype','pdate','bdate','gear','spec','sku','price','shop','bprice','bshop','bman','bauto','wetx'];
function buyBox(p){
  const q=[p.gear||p.name,p.spec,p.sku].filter(Boolean).join(' '),bx=el('div',null,'buy');
  bx.append(el('h4',t('buy')));
  const info2=[p.gear,p.spec,p.sku&&('EAN/SKU '+p.sku)].filter(Boolean).join(' · ');
  if(info2)bx.append(el('p',info2));
  const pl=[];
  if(p.price!=null&&p.price!=='')pl.push(t('price_in')+': '+eur(+p.price)+(p.pdate?' ('+fdate(p.pdate,{day:'numeric',month:'short'})+')':''));
  if(p.shop&&!isHttps(p.shop))pl.push(p.shop);
  if(pl.length)bx.append(el('p',pl.join(' · ')));
  if(+p.bprice>0)bx.append(el('p',t('best')+': '+eur(+p.bprice)+(p.bdate?' ('+fdate(p.bdate,{day:'numeric',month:'short'})+')':''),'found'));
  const links=el('div',null,'links');
  if(isHttps(p.shop)&&!isDocUrl(p.shop)){const h=hostName(p.shop);if(h)links.append(extLink(t('find_at',h),p.shop))}
  if(isHttps(p.bshop)&&!isDocUrl(p.bshop))links.append(extLink(t('best_at',hostName(p.bshop)),p.bshop));
  links.append(extLink(t('find_g'),'https://www.google.nl/search?tbm=shop&q='+encodeURIComponent(q)));
  bx.append(links);return bx;
}
function detail(p,b){
  const i=infoOf(p,b),lv=levelOf(i),log=p.log||[],rate=rateOf(b);
  const base={bike:p.bike,name:p.name,log,months:p.months||0,...Object.fromEntries(SHOPF.filter(k=>p[k]!=null&&p[k]!=='').map(k=>[k,p[k]])),...(p.sinceDate?{sinceDate:p.sinceDate}:{}),...(p.cal?{cal:p.cal}:{})};
  const box=el('section',null,'panel');
  box.append(el('h3',p.name));
  const s1=el('div',null,'stat');s1.append(el('span',t(log.length?'ridden_with':'since_buy')),el('span',i.kmOn?t('of_km',nl(i.used),nl(p.interval)):t('km_n',nl(i.used))));
  const s2=el('div',null,'stat');s2.append(el('span',t('total_with')),el('span',t('km_n',nl(totalKm(p,b.km))),'km'));
  box.append(s1,bar(i.r,lv),s2);
  if(b.wet){
    const s3=el('div',null,'stat');s3.append(el('span',t('wet_since')),el('span',t('km_n',nl(i.wet)),'km'));box.append(s3);
    if(i.kmOn&&i.extra>=1)box.append(el('p',t('wet_extra',nl(i.extra)),'sub'));
  }
  if(i.kmOn){
    let when;
    if(i.left<=0)when=t('over_limit',nl(-i.left));
    else if(rate==null)when=t('left_calc',nl(i.left));
    else if(rate<=0)when=t('left_nodate',nl(i.left));
    else{const days=i.left/rate*7;when=days>730?t('left_2y',nl(i.left)):t('left_around',nl(i.left),fdate(Date.now()+days*864e5,{day:'numeric',month:'long',year:'numeric'}))}
    box.append(el('p',when));
  }
  if(p.months>0)box.append(el('p',i.tDays==null?t('t_nostart',p.months):i.tDays<=0?t('t_over',p.months):t('t_due',fdate(i.due,{day:'numeric',month:'long',year:'numeric'}),nl(i.tDays),p.months)));
  box.append(buyBox(p));
  /* aanpassen */
  const det=el('details'),ed=el('div',null,'edit');det.append(el('summary',t('edit')),ed);
  const[a,ai]=field(t('ridden_km'),Math.round(i.used)),[z,zi]=field(t('km_int'),p.interval||0),[m,mi]=field(t('mo_int'),p.months||0),[nf,ni]=field(t('part_name'),p.name,'text');
  m.className='wide';nf.className='wide';ni.maxLength=60;
  const[bl,bs]=basisPick(p.interval||0,p.months||0,z,m);
  const opt=(k,type,cls)=>{const[l,inp]=field(t(k),p[k]??'',type||'text');inp.required=false;inp.maxLength=200;if(type==='number')inp.step='0.01';if(cls)l.className=cls;return[l,inp]};
  const[gf,gi]=opt('gear',0,'wide'),[sf,si]=opt('spec'),[kf,ki]=opt('sku'),[pf,pi]=opt('price','number'),[hf,hi]=opt('shop',0,'wide'),[bpf,bpi]=opt('bprice','number'),[bsf,bsi]=opt('bshop',0,'wide'),[mf,mi2]=opt('mtype',0,'wide');
  const[xf,xi]=field(t('wet_factor'),wetFactor(p));xi.min=1;xi.step='0.1';xf.className='wide';
  const ok=el('button',t('save_changes'),'btn'),self=el('button',t('do_self'),'btn main'),pro=el('button',t('do_pro'),'btn main'),del=el('button',t('del'),'btn');
  const[w,wi]=field(t('what_done'),'','text');wi.maxLength=200;wi.placeholder=t('ph_done');w.className='wide';
  const today=isoDay(),[dl2,di]=field(t('date_maint'),today,'date');di.max=today;dl2.className='wide';
  const done=async by=>{
    const day=di.value;if(!day||day>today){say(t('pick_date'));return}
    self.disabled=pro.disabled=true;let after=0;
    if(day<today)try{after=await kmAfter(b.id,day)}catch(e){self.disabled=pro.disabled=false;say(t('since_fail'));return}
    const r=addLog(p,b,log,day,by,wi.value.trim(),after);
    put(p.id,{...base,start:r.start,interval:p.interval||0,log:r.log});
  };
  ok.onclick=()=>{
    const km=bs.value==='mo'?0:+zi.value,mo=bs.value==='km'?0:+mi.value;
    if(!(km>=0&&mo>=0&&(km>0||mo>0))){say(t('need_int'));return}
    const nm=ni.value.trim();if(!nm){say(t('part_name'));return}
    const extra=shopFields(p,{gear:gi.value.trim(),spec:si.value.trim(),sku:ki.value.trim(),shop:hi.value.trim(),bshop:bsi.value.trim(),price:pi.value===''?'':Math.max(0,+pi.value),bprice:bpi.value===''?'':Math.max(0,+bpi.value),mtype:mi2.value.trim(),wetx:b.wet&&+xi.value!==wetFactor({name:nm})?Math.max(1,+xi.value||1):b.wet?'':p.wetx},isoDay());
    SHOPF.forEach(k=>delete base[k]);
    put(p.id,{...base,...extra,name:nm,start:b.km-+ai.value,interval:km,months:mo,...(!base.sinceDate&&mo>0?{sinceDate:today}:{})});
  };
  self.onclick=()=>done('zelf');pro.onclick=()=>done('specialist');
  del.onclick=()=>{
    if(del.dataset.sure){const cal=p.cal;S.sel=null;save(async()=>{if(cal&&S.calCfg.on){try{await gcal('delete_event',{eventId:cal.id,notificationLevel:'NONE'})}catch(e){}}await S.col.doc(p.id).delete()})}
    else{del.dataset.sure=1;del.textContent=t('del_sure')}
  };
  ed.append(nf,mf,a,bl,z,m,...(b.wet?[xf]:[]),gf,sf,kf,pf,hf,bpf,bsf,ok,w,dl2,self,pro);
  const others=S.bikes.filter(x=>x.id!==b.id);
  if(others.length){
    ed.append(el('p',t('move_h'),'sub wide'));
    others.forEach(nb=>{
      const mv=el('button',t('move_to',nb.name),'btn');
      mv.onclick=async()=>{
        mv.disabled=true;
        const used=Math.max(0,b.km-p.start),stamped=log.map(h=>h.bike?h:{...h,bike:b.id});
        await put(p.id,{...base,bike:nb.id,start:nb.km-used,log:stamped});
        S.cur=nb.id;S.sel=p.id;render();
      };
      ed.append(mv);
    });
  }
  ed.append(del);
  box.append(det,el('h3',t('done_h')));
  if(!log.length)box.append(el('p',t('none_yet'),'sub'));
  log.map((h,idx)=>({h,idx})).reverse().forEach(({h,idx})=>{
    const d=el('div',null,'entry'),key=p.id+':'+idx;
    if(S.editEntry===key){d.append(entryForm(p,b,h,idx));box.append(d);return}
    d.append(el('div',h.what||t('no_desc')),paint(`${fdate(h.date)}, ${who(h)}, ${ago(h.date)}`),odoLines(h,b));
    const eb=el('button',t('e_edit'),'chip');eb.onclick=()=>{S.editEntry=key;render()};d.append(eb);
    box.append(d);
  });
  return box;
}
function entryForm(p,b,h,idx){
  const f=el('div',null,'edit'),[w,wi]=field(t('what_done'),h.what||'','text'),[dl,di]=field(t('date_maint'),h.date.slice(0,10),'date'),[kl,ki]=field(t('e_km'),h.km);
  wi.maxLength=200;wi.required=false;w.className='wide';di.max=isoDay();
  const bl=el('label',t('e_by')),bs=el('select');[['zelf',t('by_self')],['specialist',t('by_pro')]].forEach(([v,x])=>{const o=el('option',x);o.value=v;bs.append(o)});bs.value=h.by==='zelf'?'zelf':'specialist';bl.append(bs);
  const ok=el('button',t('save_changes'),'btn main'),no=el('button',t('cancel'),'btn'),del=el('button',t('del'),'btn');
  const base={...p};
  const write=patch=>{
    const r=editLog(p,idx,patch);S.editEntry=null;
    put(p.id,{...Object.fromEntries(Object.entries(p).filter(([k])=>k!=='id')),log:r.log,start:r.start});
  };
  ok.onclick=()=>{
    if(!di.value||di.value>isoDay()){say(t('pick_date'));return}
    const day=di.value===h.date.slice(0,10)?h.date:di.value+'T12:00:00';
    write({what:wi.value.trim(),date:day,km:Math.max(0,Math.round(+ki.value||0)),by:bs.value});
  };
  no.onclick=()=>{S.editEntry=null;render()};
  del.onclick=()=>{if(del.dataset.sure)write(null);else{del.dataset.sure=1;del.textContent=t('del_sure')}};
  f.append(w,dl,kl,bl,ok,no,del);return f;
}
function partRow(p,b,chosen){
  const i=infoOf(p,b),lv=levelOf(i),it=el('button',null,'item'+(p===chosen?' sel':''));
  it.append(el('span',p.name.slice(0,1).toUpperCase(),'ic'));
  const c=el('span'),l1=el('span',null,'line'),l2=el('span',null,'line');
  const nm=el('span',p.name);if(p.gear)nm.append(el('span',' - ','gd'),el('span',p.gear,'gm'));
  l1.append(nm,el('span',i.over?t('overdue'):i.days!=null?t('days_n',nl(i.days)):i.kmOn?t('km_n',nl(i.left)):t('no_date')));
  const bits=i.over?[dueText(i,p)]:[i.kmOn?t('left_km',nl(i.left)):null,i.tDays!=null?t('days_n',nl(i.tDays)):null].filter(Boolean);
  l2.append(el('span',bits.length?bits.join(t('or_w')):t('no_start'),'sub'));
  c.append(l1,l2,bar(i.r,lv));
  it.append(c,el('span','›','chev'));
  it.onclick=()=>{S.sel=p.id;document.activeElement?.blur();render();if(!wide.matches)scrollTo(0,0)};
  return it;
}
function logPanel(mine,b){
  const all=mine.flatMap(p=>(p.log||[]).map(h=>({...h,name:p.name}))).sort((x,y)=>y.date.localeCompare(x.date));
  if(!all.length)return null;
  const box=el('details',null,'panel');box.open=S.logOpen;box.ontoggle=()=>S.logOpen=box.open;box.append(el('summary',t('maint_h')));
  const pick=el('div',null,'chips');
  [5,10,25,Infinity].forEach(n=>{const c=el('button',n===Infinity?t('all'):String(n),'chip'+(n===S.logShow?' on':''));c.onclick=()=>{S.logShow=n;render()};pick.append(c)});
  box.append(el('p',t('show_n'),'sub'),pick,el('p',t('n_of',nl(Math.min(S.logShow,all.length)),nl(all.length)),'sub'));
  all.slice(0,S.logShow).forEach(h=>{const d=el('div',null,'entry');d.append(el('div',h.name+(h.what?': '+h.what:'')),paint(`${fdate(h.date)}, ${who(h)}, ${ago(h.date)}`),odoLines(h,b));box.append(d)});
  return box;
}
function ridesPanel(b){
  const rd=el('details',null,'panel');rd.open=S.ridesOpen;
  rd.ontoggle=()=>{S.ridesOpen=rd.open;if(rd.open)ensureRides(b.id)};
  rd.append(el('summary',t('rides_h')));
  const R=S.rides[b.id];
  if(!R||(R.loading&&!R.items.length)){rd.append(el('p',t('rides_load'),'sub'));return rd}
  if(R.error)rd.append(el('p',R.error,'sub'));
  const shown=R.items.filter(inYear).slice(0,S.ridesShow),tot=shown.reduce((s,x)=>s+x.km,0),pick=el('div',null,'chips');
  [10,25,50,100,Infinity].forEach(n=>{const c=el('button',n===Infinity?t('all'):String(n),'chip'+(n===S.ridesShow?' on':''));c.onclick=()=>{S.ridesShow=n;render();ensureRides(b.id)};pick.append(c)});
  const ypick=el('div',null,'chips'),y0=new Date().getFullYear();
  for(let y=y0;y>y0-5;y--){const c=el('button',String(y),'chip'+(y===S.ridesYear?' on':''));c.onclick=()=>{S.ridesYear=y;render();ensureRides(b.id)};ypick.append(c)}
  rd.append(el('p',t('rides_year'),'sub'),ypick,el('p',t('rides_show'),'sub'),pick);
  rd.append(el('p',t('rides_sum',nl(shown.length),nl(tot))+(R.loading?t('loading_s'):''),'sub'));
  if(b.wet){
    const wet=b.wet.reduce((s,r)=>s+(r[1]&&r[2]===S.ridesYear?r[0]:0),0);
    rd.append(el('p',t('wet_year',nl(wet),S.ridesYear)+(b.wetPending?t('wet_pending',nl(b.wetPending)):''),'sub'));
  }
  const top=Math.max(0,...shown.map(x=>x.km));
  shown.forEach(x=>{const d=el('div',null,'entry ride'+(x.km===top?' longest':''));d.style.setProperty('--rc',gcol(top?x.km/top:0));const nm=el('div',x.name+(x.place?' - '+x.place:''));
    if(x.wet){const w=el('span',' 🌧️');w.title=t('rainy');w.setAttribute('role','img');w.setAttribute('aria-label',t('rainy'));nm.append(w)}
    d.append(nm,el('p',`${fdate(x.date,{day:'numeric',month:'short',year:'numeric'})}, ${x.km.toLocaleString(loc(),{minimumFractionDigits:1,maximumFractionDigits:1})} km`),rb(top?x.km/top:0));rd.append(d)});
  if(R.osm&&shown.some(x=>x.place))rd.append(el('p','Plaatsnamen © OpenStreetMap','sub'));
  if(R.error){const mb=el('button',t('retry'),'btn');mb.onclick=()=>ensureRides(b.id);rd.append(mb)}
  return rd;
}
function addForm(b){
  const f=el('form',null,'add panel'),[n,ni]=field(t('new_part'),'','text'),[a,ai]=field(t('already_km'),0),[z,zi]=field(t('km_int'),3000),[m,mi]=field(t('mo_int'),0);
  n.className='wide';m.className='wide';const[bl,bs]=basisPick(3000,0,z,m);const add=el('button',t('add_part'),'btn main wide');add.type='submit';
  f.append(n,a,bl,z,m,add);
  f.onsubmit=e=>{
    e.preventDefault();
    const km=bs.value==='mo'?0:+zi.value,mo=bs.value==='km'?0:+mi.value;
    if(!(km>=0&&mo>=0&&(km>0||mo>0))){say(t('need_int'));return}
    put(newId(),{bike:b.id,name:ni.value.trim(),start:b.km-+ai.value,interval:km,months:mo,...(mo>0?{sinceDate:isoDay()}:{})}).then(render);
  };
  return f;
}
function bikeView(v,b){
  const mine=S.parts.filter(p=>p.bike===b.id).sort((x,y)=>byDue(infoOf(x,b),infoOf(y,b)));
  const chosen=mine.find(p=>p.id===S.sel);
  if(chosen&&!wide.matches){setHeader(chosen.name,goBack(()=>{S.sel=null}));v.append(detail(chosen,b));return}
  setHeader(b.name,goBack(()=>{S.cur=null;S.sel=null}));
  const pace=rateOf(b);
  v.append(el('p',t('total_km',nl(b.km))+(pace>0?t('avg_week',nl(pace)):''),'note'));
  if(b.wet){
    const y=new Date().getFullYear(),sum=b.wet.reduce((s,r)=>s+(r[1]&&r[2]===y?r[0]:0),0);
    v.append(el('p',t('wet_year',nl(sum),y)+(b.wetPending?t('wet_pending',nl(b.wetPending)):''),'note'));
  }
  if(!S.col){v.append(el('p',t('no_db'),'note'));return}
  if(!S.loaded){v.append(el('p',t('loading_parts'),'note'));return}
  const list=el('section',null,'panel');list.append(el('h3',t('parts_h')));
  mine.forEach(p=>list.append(partRow(p,b,chosen)));
  if(!mine.length){
    list.append(el('p',t('no_parts'),'sub'));
    const s=el('button',t('add_std'),'btn main');
    s.onclick=()=>{s.disabled=true;DEF.forEach(([name,interval,months])=>put(newId(),{bike:b.id,name:t(name),interval,months,start:b.km,...(months>0?{sinceDate:isoDay()}:{})}))};list.append(s);
  }
  if(S.smp&&S.canScan)v.append(scanBox(b));
  const cols=el('div',null,wide.matches&&chosen?'cols':'');
  cols.append(list);if(chosen&&wide.matches)cols.append(detail(chosen,b));v.append(cols);
  const pb=priceBox(b);if(pb)v.append(pb);
  const lp=logPanel(mine,b);if(lp)v.append(lp);
  v.append(ridesPanel(b),addForm(b));
}
function render(){
  if($('view').contains(document.activeElement)&&document.activeElement.tagName==='INPUT')return;
  alerts();
  const v=$('view');v.replaceChildren();
  if(!S.allBikes.length)return;
  const b=S.bikes.find(x=>x.id===S.cur);
  if(b)bikeView(v,b);else overview(v);
  if(S.calCfg.on)scheduleSync();
}
