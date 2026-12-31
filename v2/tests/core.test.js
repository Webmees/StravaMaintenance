// node tests/core.test.js  (draait de kern zonder browser)
const fs=require('fs'),vm=require('vm'),assert=require('assert');
const dir=__dirname+'/../src/js/';
const code=['00-i18n.js','10-util.js','20-core.js'].map(f=>fs.readFileSync(dir+f,'utf8')).join('\n');
const ctx={navigator:{language:'nl'},URL,Date,Math};vm.createContext(ctx);
vm.runInContext(code+';this.api={totalKm,editLog,info,levelOf,dueDate,byDue,cheaper,shopFields,addLog,priceUpdates,isDocUrl,gcol,t,setLang,wetKm,wetFactor}',ctx);
const A=ctx.api,NOW=Date.UTC(2026,11,16,12);
const b={id:'1',km:1000};
let n=0;const ok=(name,fn)=>{fn();n++;console.log('ok',name)};
ok('km: ruimte en datum',()=>{const i=A.info({start:0,interval:3000},b,70,NOW);assert.equal(i.used,1000);assert.equal(i.left,2000);assert.equal(i.kmDays,200);assert.equal(i.over,false);assert.equal(A.levelOf(i),'ok')});
ok('km: over tijd',()=>{const i=A.info({start:0,interval:900},b,70,NOW);assert.ok(i.over);assert.equal(i.days,0);assert.equal(A.levelOf(i),'late')});
ok('tijd: verlopen en bijna',()=>{
  const old=new Date(NOW-800*864e5).toISOString();
  assert.ok(A.info({start:1000,interval:0,months:24,sinceDate:old},b,0,NOW).over);
  const near=new Date(NOW-(24*30.44-10)*864e5).toISOString();
  const i=A.info({start:1000,interval:0,months:24,sinceDate:near},b,0,NOW);assert.equal(A.levelOf(i),'soon')});
ok('beide: kortste telt',()=>{const i=A.info({start:0,interval:3000,months:6,sinceDate:new Date(NOW-10*864e5).toISOString()},b,70,NOW);assert.equal(i.days,Math.min(i.kmDays,i.tDays))});
ok('sortering: te laat eerst',()=>{const a=A.info({start:0,interval:900},b,70,NOW),c=A.info({start:0,interval:3000},b,70,NOW);assert.ok(A.byDue(a,c)<0)});
ok('onderhoud met datum',()=>{const p={start:500,log:[]};const r=A.addLog(p,b,[],'2026-12-01','zelf','x',40);assert.equal(r.log[0].km,960);assert.equal(r.start,960);assert.equal(r.log[0].part,460)});
ok('onderhoud in het verleden verandert start niet',()=>{const log=[{date:'2026-12-10T12:00:00',km:990}];const r=A.addLog({start:990},b,log,'2026-11-01','pro','y',200);assert.equal(r.start,990);assert.equal(r.log[0].date.slice(0,10),'2026-11-01')});
ok('goedkoper',()=>{assert.ok(A.cheaper({price:'10',bprice:9}));assert.ok(!A.cheaper({price:10,bprice:11}));assert.ok(!A.cheaper({price:'',bprice:5}))});
ok('printlinks geweigerd',()=>{['https://x.nl/nl/print/product/1','https://x.nl/a.pdf','https://x.nl/download/x'].forEach(u=>assert.ok(A.isDocUrl(u)));assert.ok(!A.isDocUrl('https://www.lecyclo.com/nl-nl/products/chaine'))});
ok('prijscontrole',()=>{
  const u=A.priceUpdates({price:40},{shop_price:31.5,other_price:29,other_url:'https://s.nl/p/1'},'https://s.nl/x','2026-12-16');
  assert.equal(u.price,31.5);assert.equal(u.bprice,29);assert.ok(u.bauto);
  assert.deepEqual(Object.keys(A.priceUpdates({bman:true},{other_price:5,other_url:'https://s.nl/p'},null,'d')),[]);
  const w=A.priceUpdates({bauto:true,bprice:5},{other_price:5,other_url:'https://s.nl/print/p'},null,'d');assert.equal(w.bauto,false);assert.equal(w.bprice,null)});
ok('shopFields: handmatig bij wijziging',()=>{const o=A.shopFields({bprice:5},{bprice:4,price:''},'2026-12-16');assert.ok(o.bman);assert.equal(o.bdate,'2026-12-16')});
ok('teksten NL/EN',()=>{A.setLang('en');assert.equal(A.t('back'),'Back');A.setLang('nl');assert.equal(A.t('back'),'Terug')});
ok('alle sleutels hebben twee talen',()=>{const m=fs.readFileSync(dir+'00-i18n.js','utf8');const d=vm.runInContext('D',ctx);for(const k in d){assert.equal(d[k].length,2,k);assert.ok(d[k][0]&&d[k][1],k)}});
ok('onderhoud aanpassen',()=>{
  const p={start:1000,log:[{date:'2026-10-01T12:00:00',km:500,part:null,by:'zelf',what:'a'},{date:'2026-12-01T12:00:00',km:1000,part:500,by:'zelf',what:'b'}]};
  let r=A.editLog(p,1,{what:'nieuw',km:900,by:'specialist'});assert.equal(r.log[1].what,'nieuw');assert.equal(r.log[1].part,400);assert.equal(r.start,900);
  r=A.editLog(p,0,{what:'x'});assert.equal(r.start,1000);assert.equal(r.log[0].what,'x');
  r=A.editLog(p,0,{date:'2026-12-20T12:00:00'});assert.equal(r.log[1].what,'a');assert.equal(r.start,500);
  r=A.editLog(p,1,null);assert.equal(r.log.length,1);assert.equal(r.start,500);
  r=A.editLog({start:7,log:[p.log[0]]},0,null);assert.equal(r.log.length,0);assert.equal(r.start,7)});
ok('totaal km',()=>{
  assert.equal(A.totalKm({start:17,log:[{km:4180,part:null},{km:4277,part:4277},{km:4342,part:4342}]},4466),4466);
  assert.equal(A.totalKm({start:1000,log:[{km:1000,part:500}]},1200),700);
  assert.equal(A.totalKm({start:50,log:[]},120),70)});
ok('regen: natte km tellen zwaarder voor ketting, niet voor andere delen',()=>{
  const w={id:'1',km:1000,wet:[[100,1,2026],[100,0,2026],[100,1,2026]]};
  assert.equal(A.wetKm(w.wet,250),150);
  const i=A.info({name:'Ketting',start:750,interval:3000},w,70,NOW);assert.equal(i.used,250);assert.equal(i.extra,75);assert.equal(i.left,2675);
  assert.equal(A.info({name:'Kettingblad',start:750,interval:3000},w,70,NOW).extra,0);
  assert.equal(A.wetFactor({name:'Remblokken'}),1.5);assert.equal(A.wetFactor({name:'Cassette',wetx:2}),2);
});
console.log(n,'tests geslaagd');
