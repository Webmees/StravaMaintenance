/* Cloudflare-versie: geen Google Agenda-koppeling, alleen het agendabestand. */
function calBox(){
  const box=el('div',null,'cal');
  if(S.dl){const f=el('button',t('cal_dl'),'btn');f.onclick=()=>exportIcs(f);box.append(f)}
  /* geen agenda-link op telefoon of tablet: die stel je op de computer in (iPad meldt zich als Mac) */
  const mobiel=/Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent)||(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1);
  const c=el('button','Kopieer agenda-link','btn main');
  c.onclick=async()=>{
    c.disabled=true;
    try{
      const{url}=await(await fetch('/api/feed')).json();
      const inp=el('input');inp.value=url;inp.readOnly=true;inp.style.width='100%';inp.setAttribute('aria-label','Agenda-link');
      box.querySelector('input')?.remove();box.append(inp);inp.select();
      try{await navigator.clipboard.writeText(url);c.textContent='Gekopieerd'}catch(e){c.textContent='Kopieer de link hieronder'}
    }catch(e){c.textContent='Niet gelukt, probeer opnieuw'}
    c.disabled=false;
  };
  if(!mobiel)box.prepend(c,el('p','Agenda-abonnement: plak de link in Google Agenda bij Andere agenda\'s, Via URL. Deel de link met niemand.'));
  const st=el('p','Prijzen worden elke maandag gecontroleerd op je opgeslagen winkelpagina\'s.');
  const show=r=>{
    if(!r||!r.at)return;
    const when=new Date(r.at).toLocaleDateString('nl-NL',{day:'numeric',month:'long'});
    st.textContent=`Laatste prijscontrole ${when}: ${r.checked} gecontroleerd, ${r.changed.length} gewijzigd`
      +(r.changed.length?' ('+r.changed.map(c=>`${c.name}: € ${c.to.toLocaleString('nl-NL',{minimumFractionDigits:2})}`).join(', ')+')':'')
      +(r.failed.length?`. Niet gelukt: ${r.failed.join(', ')}.`:'.');
  };
  const pc=el('button','Controleer prijzen nu','btn');
  pc.onclick=async()=>{
    pc.disabled=true;pc.textContent='Bezig…';
    try{const r=await fetch('/api/prices',{method:'POST'});if(!r.ok)throw 0;show(await r.json());pc.textContent='Controleer prijzen nu';document.dispatchEvent(new Event('visibilitychange'))}
    catch(e){pc.textContent='Niet gelukt, probeer opnieuw'}
    pc.disabled=false;
  };
  fetch('/api/prices').then(r=>r.json()).then(show).catch(()=>{});
  box.append(pc,st);
  return box;
}

/* Bon scannen gaat in Cloudflare via de eigen Worker (Workers AI) */
S.canScan=true;
async function readBill(prompt,blob){
  const image=await new Promise((ok,no)=>{const f=new FileReader();f.onload=()=>ok(f.result);f.onerror=no;f.readAsDataURL(blob)});
  const r=await fetch('/api/scan',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({prompt,image})});
  if(!r.ok)throw Object.assign(new Error('scan '+r.status),{code:r.status===429?'limit':'fail'});
  return r.json();
}
