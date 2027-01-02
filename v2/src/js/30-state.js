/* Toestand en kleine hulpjes voor het scherm */
const DEFAULT_HIDDEN=['17547752'];
const PHOTOS={'16877010':'filante.jpg','13689077':'rave.jpg'};
const S={allBikes:[],bikes:[],parts:[],prefs:{},calCfg:{on:false},pcCfg:{},pace:{},rides:{},loaded:false,col:null,mcp:null,dl:null,smp:null,assets:null,
  cur:null,sel:null,logOpen:false,ridesOpen:false,priceOpen:false,setOpen:false,ridesShow:25,logShow:10,ridesYear:new Date().getFullYear(),
  editEntry:null,scan:null,canScan:false,pcBusy:false,pcMsg:'',calStatus:'',calFailed:false,syncing:false};
const wide=matchMedia('(min-width:640px)');wide.onchange=()=>render();
const hiddenIds=()=>S.prefs.hidden??DEFAULT_HIDDEN;
const photoOf=id=>(S.prefs.photos&&S.prefs.photos[id])||PHOTOS[id];
const rateOf=b=>S.pace[b.id];
const infoOf=(p,b)=>info(p,b,rateOf(b));
const levelFor=(p,b)=>levelOf(infoOf(p,b));
function applyPrefs(){
  setLang(S.prefs.lang||AUTO_LANG);
  document.documentElement.lang=lang;document.title=t('title');
  S.bikes=S.allBikes.filter(b=>!hiddenIds().includes(b.id));
  if(S.cur&&!S.bikes.some(b=>b.id===S.cur)){S.cur=null;S.sel=null}
  S.bikes.forEach(b=>{loadPace(b.id);loadWet(b)});
}
function el(tag,text,cls){const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e}
function say(s){$('msg').replaceChildren(el('p',s))}
async function save(fn){try{await fn()}catch(e){say(t('save_fail'))}}
const put=(id,data)=>{document.activeElement?.blur();return save(()=>S.col.doc(id).set(data))};
