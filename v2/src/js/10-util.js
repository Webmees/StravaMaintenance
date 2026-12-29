const $=id=>document.getElementById(id);
const clamp=x=>Math.max(0,Math.min(1,x));
const isoDay=(d=new Date())=>d.toLocaleDateString('sv-SE');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const newId=()=>'p'+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
const hostName=u=>{try{const h=new URL(u).hostname.replace(/^www\./,'');return h.charAt(0).toUpperCase()+h.slice(1)}catch(e){return ''}};
const isHttps=u=>/^https:\/\//i.test(u||'');
/* links naar documenten, PDF's of printversies zijn nooit een winkelpagina */
const isDocUrl=u=>/\/print\/|[?&\/](print|printable|printversion)\b|\.(pdf|docx?|xlsx?|pptx?|csv)(\?|#|$)|\/(download|downloads|documents?)\//i.test(u||'');
/* kleur van groen via geel naar rood, 0..1 */
function gcol(r){
  const S=[[0,[255,23,68]],[.35,[255,230,0]],[.65,[92,240,112]],[1,[92,240,112]]];
  r=clamp(r||0);
  for(let k=1;k<S.length;k++)if(r<=S[k][0]){const[a,A]=S[k-1],[c,C]=S[k],f=(r-a)/(c-a);return `rgb(${A.map((v,j)=>Math.round(v+(C[j]-v)*f)).join(',')})`}
  return 'rgb(92,240,112)';
}
