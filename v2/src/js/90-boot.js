(async()=>{
  document.title=t('title');document.documentElement.lang=lang;
  say(t('loading_bikes'));
  const use=n=>window.claude?.use(n);
  S.mcp=await use('mcp');
  if(!S.mcp){say(t('no_strava'));return}
  try{
    const d=await call('get_gear',{gear_types:['Bike']});
    S.allBikes=d.gear.filter(g=>!g.retired).map(g=>({id:g.gear_id.id,name:g.name,km:g.total_distance/1000,ft:g.frame_type,wet:g.wet,wetPending:g.wet_pending}));
  }catch(e){say(t('strava_fail'));return}
  if(!S.allBikes.length){say(t('no_bikes'));return}
  $('msg').replaceChildren();applyPrefs();render();
  use('assets').then(x=>{S.assets=x;render()}).catch(()=>{});
  use('sample').then(async x=>{S.smp=x;render();if(x?.limits){S.canScan=!!(await x.limits())?.images;render()}}).catch(()=>{});
  use('downloads').then(x=>{S.dl=x;render()}).catch(()=>{});
  const db=await use('db'),user=await use('user');
  const uid=user&&await user.id();
  if(db&&uid){
    S.col=db.collection('data/users/'+uid);render();
    let sig='';
    S.col.onSnapshot(s=>{
      const all=s.docs.map(x=>({id:x.id,...x.data()}));
      /* de lease-wijzigingen van het agenda-schrijven mogen niet opnieuw tekenen */
      const rest=JSON.stringify(all.filter(x=>x.id!=='_lease'));
      if(rest===sig&&S.loaded)return;sig=rest;
      S.calCfg=all.find(x=>x.id==='_cal')||{on:false};
      S.pcCfg=all.find(x=>x.id==='_pc')||{};
      S.prefs=all.find(x=>x.id==='_prefs')||{};
      ['hidden','lang','photos'].forEach(k=>{if(!S.prefs[k])delete S.prefs[k]});
      S.parts=all.filter(x=>!x.id.startsWith('_'));
      S.loaded=true;applyPrefs();render();
    },()=>say(t('parts_fail')));
  }
})();
