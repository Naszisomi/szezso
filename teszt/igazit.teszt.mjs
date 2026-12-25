import fs from "fs";import { igazit, pontIdo } from "../js/igazit.js";
const A="/home/claude/szezso-allapot/",M=new Map();
for(const b of JSON.parse(fs.readFileSync("/tmp/opt/data/h24-hype.json")).b5)M.set(b[0],{t:b[0],h:b[2],l:b[3]});
for(const l of fs.readFileSync(A+"naplo/Zsofirobot/of-HYPE-USD_UM_XPERP-310523-5m.jsonl","utf8").trim().split("\n")){const x=JSON.parse(l);M.set(x.t,{t:x.t,h:x.h,l:x.l})}
const K=[...M.keys()].sort((a,b)=>a-b),B5=K.map(t=>M.get(t)),C=new Map([[300,B5]]);
const tf=s=>{if(!C.has(s)){const m=new Map();for(const b of B5){const k=Math.floor(b.t/s/1e3)*s*1e3,g=m.get(k);if(!g)m.set(k,{t:k,h:b.h,l:b.l});else{g.h=Math.max(g.h,b.h);g.l=Math.min(g.l,b.l)}}C.set(s,[...m.values()])}return C.get(s)};
const get=async(s,a,z)=>tf(s).filter(b=>b.t>=a&&b.t<=z);
const T=s=>Date.parse("2026-12-25T"+s+":00+01:00"),H=t=>new Date(t).toLocaleString("hu-HU",{timeZone:"Europe/Budapest",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"}),v=(P,t)=>P[0].p+(P[1].p-P[0].p)*(t-P[0].t)/(P[1].t-P[0].t);
let jo=0,rossz=0;const ok=(n,x)=>{x?jo++:rossz++;console.log(x?"✓":"✗",n)};
// 1) ugyanaz a két kanóc 5m / 15m / 1h-n rajzolva → 23:00-kor ugyanaz az ár
for(const [nm,p1,p2,k] of [["vékony",69.012,69.596,{300:["16:25","19:30"],900:["16:15","19:30"],3600:["16:00","19:00"]}],["vastag",69.065,69.596,{300:["17:30","19:30"],900:["17:30","19:30"],3600:["17:00","19:00"]}]]){
  const e=[],u=[];for(const s of [300,900,3600]){const P=[{t:T(k[s][0]),p:p1},{t:T(k[s][1]),p:p2}],q=await igazit({type:"trend",pts:P},get,s)||P;e.push(v(P,T("23:00")).toFixed(3));u.push(v(q,T("23:00")).toFixed(3))}
  console.log("  ",nm,"előtte 5m/15m/1h",e.join(" "),"utána",u.join(" "));ok(nm+" vonal minden idősíkon azonos",new Set(u).size===1);
  // meghosszabbított, szabad végű vonal 1h-n, idősík ismeretlen
  const P0={t:T(k[3600][0]),p:p1},P=[P0,{t:T("22:37"),p:v([P0,{t:T(k[3600][1]),p:p2}],T("22:37"))}],q=await igazit({type:"trend",pts:P},get);ok(nm+" szabad végű régi vonal is beáll",q&&Math.abs(v(q,T("23:00"))-u[0])<0.002)}
ok("második igazítás már nem változtat",await (async()=>{const P=[{t:T("16:00"),p:69.012},{t:T("19:00"),p:69.596}],q=await igazit({type:"trend",pts:P},get);return await igazit({type:"trend",pts:q},get)===null})());
ok("szabad pontokhoz nem nyúl",await igazit({type:"trend",pts:[{t:T("16:07"),p:69.4},{t:T("20:11"),p:69.1}]},get)===null);
// 2) Zsófi mai rajzai
const R=JSON.parse(fs.readFileSync(A+"naplo/Zsofirobot/rajzok/rajzok-2026-12-25.json")).rajzok,N={};let mx=[];const uj=[];
for(const d of R){const q=await igazit(d,get),n=N[d.type]??=[0,0];n[0]++;uj.push(q?{...d,pts:q}:d);if(!q)continue;n[1]++;if(q.some((z,i)=>d.type!=="trend"&&d.type!=="channel"&&z.p!==d.pts[i].p))ok("ár nem változhat "+d.id,false);
 if(d.type==="trend"||d.type==="channel"){const t=T("23:00"),a=v(d.pts,t),b=v(q,t);mx.push([Math.abs(b-a),a,b,d,q])}}
console.log("   rajzok: típus [összes, igazított]",JSON.stringify(N));mx.sort((a,b)=>b[0]-a[0]);
for(const [x,a,b,d,q] of mx)console.log("   ",d.type,d.color,"23:00-kor",a.toFixed(3),"→",b.toFixed(3),"|",d.pts.slice(0,2).map((z,i)=>`${H(z.t)} ${z.p.toFixed(3)} → ${H(q[i].t)} ${q[i].p.toFixed(3)}`).join(" ; "));
let nem=0;for(const d of uj)if(await igazit(d,get))nem++;ok("a mai rajzok második igazítása nem változtat ("+nem+")",nem===0);
fs.writeFileSync("/tmp/rajzok-igazitott.json",JSON.stringify(uj));console.log(jo,"jó",rossz,"rossz");
