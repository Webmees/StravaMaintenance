/* Hoofdscherm: fietsen, agenda, prijzen, instellingen */
function calBox(){
  const box=el('div',null,'cal');
  if(!S.calCfg.on){
    const b=el('button',t('cal_conn'),'btn main');b.onclick=enableCal;
    box.append(b,el('p',t('cal_explain')));
  }else{
    const st=el('p',S.calStatus||t('cal_on'));st.id='calstat';
    const now=el('button',t('cal_now'),'btn main'),off=el('button',t('cal_off'),'btn');
    now.onclick=()=>{S.calFailed=false;syncAll(true)};off.onclick=()=>disableCal(off);
    box.append(st,now,off);
  }
  if(S.dl){const f=el('button',t('cal_dl'),'btn');f.onclick=()=>exportIcs(f);box.append(f)}
  return box;
}
function priceBox(b){
  const rows=[];
  S.parts.filter(p=>p.bike===b.id&&(+p.price>0||+p.bprice>0)).forEach(p=>rows.push({p,price:+p.price||0}));
  if(!rows.length)return null;
  rows.sort((x,y)=>(x.price||+x.p.bprice)-(y.price||+y.p.bprice));
  const box=el('details',null,'panel');box.open=S.priceOpen;box.ontoggle=()=>S.priceOpen=box.open;
  box.append(el('summary',t('prices')));
  rows.forEach(({p,price})=>{
    const r=el('div',null,'setrow'),l=el('span'),sh=p.shop||'';
    l.append(el('b',p.name),el('br'),el('small',[p.gear,b.name].filter(Boolean).join(' · ')));
    const rt=el('span',null,'prc');
    rt.append(el('b',price>0?eur(price):'—'));
    if(sh){rt.append(el('br'));if(isHttps(sh)){const h=hostName(sh);if(h)rt.append(extLink(h,sh))}else rt.append(el('small',sh))}
    if(+p.bprice>0){
      rt.append(el('br'));
      const txt=t('best')+' '+eur(+p.bprice)+(p.bdate?' ('+fdate(p.bdate,{day:'numeric',month:'short'})+')':''),ch=cheaper(p);
      if(isHttps(p.bshop)&&!isDocUrl(p.bshop)){const a=extLink(txt+' · '+hostName(p.bshop),p.bshop);if(ch)a.className='cheap';rt.append(a)}
      else rt.append(el('small',txt,ch?'cheap':''));
    }
    r.append(l,rt);box.append(r);
  });
  return box;
}
function pcBox(){
  if(!S.smp||!S.parts.some(p=>String(p.gear||'').trim()))return null;
  const box=el('section',null,'panel');box.append(el('h3',t('pc_h')));
  box.append(el('p',S.pcMsg||(S.pcCfg.at?t('pc_last',fdate(S.pcCfg.at,{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'})):t('pc_never')),'note'));
  const b=el('button',t('pc_btn'),'btn');b.disabled=S.pcBusy;b.onclick=priceCheck;box.append(b);
  return box;
}
function settingsBox(){
  const box=el('details',null,'panel');box.open=S.setOpen;box.ontoggle=()=>S.setOpen=box.open;
  box.append(el('summary',t('settings')));
  box.append(el('p',t('language'),'sub'));
  const lc=el('div',null,'chips');
  [['nl','Nederlands'],['en','English']].forEach(([k,n])=>{const c=el('button',n,'chip'+(k===lang?' on':''));c.onclick=()=>savePrefs({lang:k});lc.append(c)});
  box.append(lc,el('p',t('bikes_shown'),'sub'));
  S.allBikes.forEach(b=>{
    const hid=hiddenIds().includes(b.id),row=el('div',null,'setrow');
    const c=el('button',t(hid?'hidden':'shown'),'chip'+(hid?'':' on'));
    c.onclick=()=>savePrefs({hidden:hid?hiddenIds().filter(x=>x!==b.id):[...hiddenIds(),b.id]});
    row.append(el('span',b.name),c);box.append(row);
    if(S.assets){
      const pr=el('div',null,'setrow'),inp=el('input');inp.type='file';inp.accept='image/*';inp.hidden=true;
      inp.onchange=()=>{if(inp.files[0])setPhoto(b,inp.files[0])};
      const up=el('button',t('photo_up'),'chip');up.onclick=()=>inp.click();
      const bx=el('span',null,'chips');bx.append(up);
      if(S.prefs.photos&&S.prefs.photos[b.id]){const d=el('button',t('photo_del'),'chip');d.onclick=()=>{const ph={...S.prefs.photos};delete ph[b.id];savePrefs({photos:ph})};bx.append(d)}
      pr.append(el('span','↳ '+t('photo'),'sub'),bx,inp);box.append(pr);
    }
  });
  return box;
}
function overview(v){
  setHeader(t('title'));
  const grid=el('div',null,'bikes');
  S.bikes.forEach(b=>{
    const mine=S.parts.filter(p=>p.bike===b.id),card=el('section',null,'bike'),hero=el('div',null,'hero'),ph=photoOf(b.id);
    if(ph){
      hero.classList.add('photo');hero.style.setProperty('--img',`url(${ph})`);hero.tabIndex=0;hero.setAttribute('role','button');hero.setAttribute('aria-label',t('photo_big',b.name));
      hero.onclick=()=>showPhoto(ph,b.name);hero.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();showPhoto(ph,b.name)}};
    }else hero.insertAdjacentHTML('afterbegin',BIKE_SVG);
    hero.append(el('h2',b.name),el('p',typeName(b),'meta'),el('p',t('distance',nl(b.km)),'meta'));
    if(S.loaded&&mine.length){
      const all=mine.map(p=>infoOf(p,b)),g=el('div',null,'gauges');
      if(all.some(i=>i.over))g.append(ring(0,t('g_now'),t('g_service')));
      else{
        const d=all.filter(i=>i.days!=null).sort((x,y)=>x.days-y.days)[0];
        const k=all.filter(i=>i.kmOn).sort((x,y)=>x.kmR-y.kmR)[0];
        if(d)g.append(ring(d.r,nl(d.days),t('g_days')));
        if(d&&k)g.append(el('span',t('g_or'),'or'));
        if(k)g.append(ring(k.kmR,nl(k.left),t('g_km')));
      }
      hero.append(g);
    }
    const go=el('button',null,'go');go.append(el('span',t('see_bike')),el('span','→'));
    go.onclick=()=>{S.cur=b.id;S.sel=null;render();scrollTo(0,0)};
    const al=alertButtons([b],false);
    const box=el('div',null,'alerts');box.append(...al);card.append(box);
    card.append(hero,go);grid.append(card);
  });
  v.append(grid);
  const pc=pcBox();if(pc&&S.loaded)v.append(pc);
  const c=calBox();if(c&&S.loaded&&S.parts.length)v.append(c);
  v.append(settingsBox());
}
