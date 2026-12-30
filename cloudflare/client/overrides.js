/* Cloudflare-versie: geen Google Agenda-koppeling, alleen het agendabestand. */
function calBox(){
  const box=el('div',null,'cal');
  if(S.dl){const f=el('button',t('cal_dl'),'btn');f.onclick=()=>exportIcs(f);box.append(f)}
  return box;
}
