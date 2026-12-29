/* Kleine bouwstenen voor het scherm */
const BIKE_SVG='<svg viewBox="0 0 400 220" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="85" cy="145" r="62"/><circle cx="315" cy="145" r="62"/><path d="M85 145 160 145 215 70 300 70 315 145M160 145 130 70 215 70M130 70 120 55M105 55 140 55M300 70 285 45 320 40"/></svg>';
const GRAD='linear-gradient(90deg,#ff1744,#ffe600 35%,#5cf070 65%)';
function bar(r,lv){
  const tr=el('div',null,'track'),f=el('i');tr.style.setProperty('--c',`var(--${lv})`);
  f.style.width=r*100+'%';f.style.background=GRAD;f.style.backgroundSize=r>0?100/r+'% 100%':'0 0';
  tr.append(f);
  if(r>0){const m=el('b');m.style.left=r*100+'%';tr.append(m)}
  return tr;
}
function rb(r){const b=el('div',null,'rbar'),i=el('i'),w=Math.max(.02,r);i.style.width=w*100+'%';i.style.background=GRAD;i.style.backgroundSize=100/w+'% 100%';b.append(i);return b}
function ring(r,big,small){
  const e=el('div',null,'ring'),a=r*360;
  e.style.background=`radial-gradient(closest-side,#1b1b1b 79%,transparent 80%),conic-gradient(from ${a}deg,var(--track) 0deg ${360-a}deg,transparent ${360-a}deg),conic-gradient(from 0deg,#ff1744,#ffe600 35%,#5cf070 65%,#5cf070)`;
  e.append(el('b',big),el('small',small));return e;
}
function setHeader(title,back){
  const h=$('top');h.replaceChildren();
  if(back){const b=el('button','‹','back');b.setAttribute('aria-label',t('back'));b.onclick=back;h.append(b)}
  h.append(el('h1',title));
}
/* terug: eerst het actieve invoerveld loslaten, anders slaat render() de verandering over */
const goBack=fn=>()=>{document.activeElement?.blur();fn();render();scrollTo(0,0)};
function ago(date){
  const day=d=>Date.UTC(d.getFullYear(),d.getMonth(),d.getDate());
  const n=Math.round((day(new Date())-day(new Date(date)))/864e5);
  return n<=0?t('today'):n===1?t('ago1'):t('agoN',nl(n));
}
/* \u0001..\u0002 markeert het getal dat paars moet worden */
const since=h=>{const bk=S.bikes.find(x=>x.id===S.cur);if(!bk||(h.bike&&h.bike!==S.cur))return '';return t('since','\u0001'+nl(Math.max(0,bk.km-h.km))+' km\u0002')};
function paint(s){const p=el('p');s.split(/\u0001(.*?)\u0002/).forEach((x,i)=>p.append(i%2?el('span',x,'km'):x));return p}
const who=h=>t(h.by==='zelf'?'by_self':'by_pro');
const lineOf=h=>`${h.what?h.what+', ':''}${fdate(h.date)} ${who(h)}, ${t('at_bike',nl(h.km))}${since(h)}`;
function dueText(i,p){
  const w=(p&&p.mtype)||t('m_word');
  if(i.over)return i.kmOn&&i.left<=0?t('km_over',nl(-i.left)):t('days_over',nl(-i.tDays));
  return i.limit==='tijd'?t('due_days',nl(i.tDays),w):t('due_km',nl(i.left),w);
}
function field(label,value,type){const l=el('label',label),i=el('input');i.type=type||'number';i.value=value;i.required=true;if(!type){i.min=0;i.inputMode='decimal'}l.append(i);return[l,i]}
function basisPick(km,mo,zl,ml){
  const l=el('label',t('basis')),s=el('select');l.className='wide';
  [['km',t('b_km')],['mo',t('b_mo')],['both',t('b_both')]].forEach(([v,x])=>{const o=el('option',x);o.value=v;s.append(o)});
  s.value=km>0&&mo>0?'both':mo>0?'mo':'km';
  const upd=()=>{zl.style.display=s.value==='mo'?'none':'';ml.style.display=s.value==='km'?'none':''};
  s.onchange=upd;upd();l.append(s);return[l,s]}
const extLink=(txt,href)=>{const a=el('a',txt);a.href=href;a.target='_blank';a.rel='noopener noreferrer';return a};
const typeName=b=>t({Road:'t_road',Gravel:'t_gravel'}[b.ft]||'t_bike');
function showPhoto(src,name){
  if(document.getElementById('lightbox'))return;
  const ov=el('div',null,'lightbox');ov.id='lightbox';ov.setAttribute('role','dialog');ov.setAttribute('aria-modal','true');ov.setAttribute('aria-label',name);
  const box=el('div',null,'lbbox'),im=el('img');im.src=src;im.alt=name;
  const x=el('button','×','lbx');x.setAttribute('aria-label',t('close'));
  const prev=document.activeElement,close=()=>{ov.remove();document.removeEventListener('keydown',kd);prev&&prev.focus&&prev.focus()};
  const kd=e=>{if(e.key==='Escape')close()};
  x.onclick=close;ov.onclick=e=>{if(e.target!==im)close()};document.addEventListener('keydown',kd);
  box.append(im,x);ov.append(box);document.body.append(ov);x.focus();
}
/* meldingen voor onderhoud dat bijna of al nodig is; per fiets of voor de gekozen fiets */
function alertButtons(bikes,showBike){
  const due=[];
  bikes.forEach(b=>S.parts.filter(p=>p.bike===b.id).forEach(p=>{const i=infoOf(p,b),l=levelOf(i);if(l!=='ok')due.push({p,b,l,i})}));
  due.sort((x,y)=>x.i.r-y.i.r);
  return due.map(({p,b,l,i})=>{
    const c=el('button',`⚠️ ${showBike?b.name+', ':''}${p.name}: ${dueText(i,p)}`);
    c.style.setProperty('--c',`var(--${l})`);
    c.onclick=()=>{S.cur=b.id;S.sel=p.id;render();scrollTo(0,0)};return c;
  });
}
/* meldingen staan alleen op het hoofdscherm, boven de fiets zelf; de balk bovenaan blijft leeg */
const alerts=()=>$('alert').replaceChildren();
/* regels bij een onderhoudsmoment: kilometerstand en km daarna (alleen als het moment op deze fiets was) */
function odoLines(h,b){
  const box=el('div',null,'odo'),row=(l,v,c)=>{const r=el('div',null,'stat');r.append(el('span',l),el('span',v,c));return r};
  box.append(row(t('m_odo'),t('km_n',nl(h.km)),'km'));
  if(b&&(!h.bike||h.bike===b.id))box.append(row(t('m_after'),t('km_n',nl(Math.max(0,b.km-h.km))),'km'));
  return box;
}
