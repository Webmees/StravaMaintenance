/* Vervangt de diensten van Claude (window.claude) door de eigen Worker. */
(()=>{
const req=async(path,opt={})=>{
  const r=await fetch(path,opt);
  if(r.status===401){login();throw Object.assign(new Error('niet ingelogd'),{code:'needs_reauth'})}
  if(!r.ok)throw Object.assign(new Error('fout '+r.status),{code:'tool_error'});
  return r.json();
};
const send=(path,method,body)=>req(path,{method,headers:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
function login(){
  const a=document.createElement('a');a.href='/auth/login';a.className='btn main';a.textContent='Verbind met Strava';
  document.getElementById('msg').replaceChildren(a);
}
/* Strava-vragen na elkaar, zodat de ritten maar een keer worden opgehaald */
let queue=Promise.resolve();
const mcp={callTool:(srv,tool,args)=>{
  if(srv!=='Strava')return Promise.reject(Object.assign(new Error('niet beschikbaar'),{code:'server_not_connected'}));
  const next=queue.then(()=>send('/api/strava/'+tool,'POST',args||{})).then(payload=>({payload}));
  queue=next.catch(()=>{});
  return next;
}};
const listeners=[];
async function refresh(){
  const all=await req('/api/docs');
  const snap={docs:all.map(d=>({id:d.id,data:()=>d.data}))};
  listeners.forEach(l=>l.cb(snap));
}
const reload=()=>refresh().catch(e=>listeners.forEach(l=>l.err&&l.err(e)));
const change=async(path,method,body)=>{await send(path,method,body);await reload()};
const db={collection:()=>({
  doc:id=>{const p='/api/docs/'+encodeURIComponent(id);return{
    get:async()=>{const{data}=await req(p);return{exists:data!=null,data:()=>data}},
    set:d=>change(p,'PUT',d),update:d=>change(p,'PATCH',d),delete:()=>change(p,'DELETE')}},
  onSnapshot:(cb,err)=>{listeners.push({cb,err});reload()}
})};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&listeners.length&&!/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName))reload()});
const assets={upload:blob=>req('/api/photos',{method:'POST',headers:{'content-type':'image/jpeg'},body:blob})};
const downloads={save:async({filename,data})=>{
  const a=document.createElement('a');a.href=URL.createObjectURL(data);a.download=filename;document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),10000);return{status:'saved'};
}};
let me;
window.claude={use:async name=>{
  if(name==='mcp'){
    me=me||fetch('/api/me').then(async r=>{
      if(r.ok)return r.json();
      if(r.status===401){login();return new Promise(()=>{})}
      document.getElementById('msg').textContent=await r.text();return new Promise(()=>{});
    });
    await me;return mcp;
  }
  if(name==='user')return{id:async()=>(await me).id};
  return{db,assets,downloads}[name]||null;
}};
})();
