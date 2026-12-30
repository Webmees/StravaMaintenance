/* Cloudflare-versie: geen Google Agenda-koppeling, alleen het agendabestand. */
function calBox(){
  const box=el('div',null,'cal');
  if(S.dl){const f=el('button',t('cal_dl'),'btn');f.onclick=()=>exportIcs(f);box.append(f)}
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
  box.prepend(c,el('p','Agenda-abonnement: plak de link in Google Agenda bij Andere agenda\'s, Via URL. Deel de link met niemand.'));
  return box;
}
