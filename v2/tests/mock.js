(()=>{
const gear=[
 {gear_id:{id:'13689077',gear_type:'Bike'},name:'Rave',retired:false,total_distance:2296765,frame_type:'Gravel'},
 {gear_id:{id:'16877010',gear_type:'Bike'},name:'Filante',retired:false,total_distance:4342411,frame_type:'Road'},
 {gear_id:{id:'17547752',gear_type:'Bike'},name:'ERG',retired:false,total_distance:0,frame_type:'Road'},
 {gear_id:{id:'1',gear_type:'Bike'},name:'Oud',retired:true,total_distance:1,frame_type:'Road'}];
const acts=[...Array(12)].map((_,i)=>({id:String(i),name:'Rit '+i,location_summary:'Zoetermeer, Netherlands',start_local:'2026-12-0'+(1+i%9)+'T10:00:00',summary:{distance:(15+i*7)*1000},weather:{condition:i%4?'Cloudy':'Rain'}}));
const now=Date.now();
const day=n=>new Date(now-n*864e5).toISOString().slice(0,10)+'T12:00:00';
const store={
 a:{bike:'16877010',name:'Ketting',start:4342.411-2600,interval:3000,months:0,log:[{date:day(40),km:1700,part:1700,by:'zelf',what:'Gepoetst'}]},
 b:{bike:'16877010',name:'Remvloeistof',start:4300,interval:0,months:24,sinceDate:day(700)},
 c:{bike:'13689077',gear:'Campagnolo Ekar GT',price:226.95,name:'Cassette',start:2296.765-8800,interval:9000,months:0},
 d:{bike:'13689077',gear:'Vittoria T30',price:44.95,name:'Banden',start:2296.765-100,interval:5000,months:6,sinceDate:day(30)}
};
const listeners=[];
const snap=()=>({docs:Object.entries(store).map(([id,d])=>({id,data:()=>d}))});
const fire=()=>listeners.forEach(f=>f(snap()));
const mcp={callTool:async(srv,tool,args)=>{
  if(srv==='Strava'){
    if(tool==='get_gear')return{payload:{gear}};
    return{payload:{activities:acts,has_next_page:false}};
  }
  (window.__log=window.__log||[]).push(tool+':'+(args.eventId||''));
  if(tool==='create_event'){const id='ev'+Math.random();if(window.__other)setTimeout(()=>{for(const k in store)if(store[k].cal&&store[k].cal.id===id){store[k]={...store[k],cal:{id:'OTHER-'+k,date:store[k].cal.date,rv:3}}}},300);return{payload:{id}}}
  return{payload:{id:'x'}};
}};
window.__store=store;
window.claude={use:async n=>({
 mcp,
 db:{collection:()=>({doc:id=>({get:async()=>({exists:!!store[id],data:()=>store[id]}),set:async d=>{store[id]=d;fire()},update:async d=>{store[id]={...store[id],...d};fire()},delete:async()=>{delete store[id];fire()}}),onSnapshot:(cb)=>{listeners.push(cb);setTimeout(()=>cb(snap()),20)}})},
 user:{id:async()=>'u1'},
 downloads:{save:async()=>({status:'saved'})},
 sample:Object.assign(async()=>({text:''}),{limits:async()=>({images:{maxPerCall:1}}),json:async(p,o)=>{window.__calls=(window.__calls||0)+1;window.__opts=o;
 if(o&&o.images)return{soort:'reparatie',datum:'2026-12-20',winkel:'Fietswinkel Test',regels:[{part_id:'a',naam:'Ketting',merk_model:'Shimano CN-M8100',prijs:39.95,werk:'Ketting vervangen'},{part_id:'bestaat-niet',naam:'Stuurlint',prijs:15,werk:'Stuurlint vervangen'}]};const items=JSON.parse(p.slice(p.indexOf('[{"id"')));return items.map((x,i)=>({id:x.id,shop_price:x.shop_url?31.5:null,other_price:i%2?9.99:1500,other_url:i==1?'https://shop.example/print/x':'https://shop.example/'+i,other_shop:'x'}))}})
}[n]??null)};
})();
