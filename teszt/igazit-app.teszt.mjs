// az app-oldal hamis OKX-szel és hamis tárolóval: új rajz, egyszeri igazítás, visszaállíthatóság, hálózati hiba
import fs from "fs";const S=new Map();globalThis.localStorage={getItem:k=>S.has(k)?S.get(k):null,setItem:(k,v)=>S.set(k,String(v)),removeItem:k=>S.delete(k),key:i=>[...S.keys()][i],get length(){return S.size}};
const A="/home/claude/szezso-allapot/",M=new Map();for(const b of JSON.parse(fs.readFileSync("/tmp/opt/data/h24-hype.json")).b5)M.set(b[0],{t:b[0],o:b[1],h:b[2],l:b[3],c:b[4]});
for(const l of fs.readFileSync(A+"naplo/Zsofirobot/of-HYPE-USD_UM_XPERP-310523-5m.jsonl","utf8").trim().split("\n")){const x=JSON.parse(l);M.set(x.t,x)}
const B5=[...M.keys()].sort((a,b)=>a-b).map(t=>M.get(t)),NOW=B5.at(-1).t+3e5,dn=Date.now;Date.now=()=>NOW;let halo=1,kérés=0;const C={};
const tf=s=>{if(C[s])return C[s];const m=new Map();for(const b of B5){const k=Math.floor(b.t/s/1e3)*s*1e3,g=m.get(k);if(!g)m.set(k,{t:k,o:b.o,h:b.h,l:b.l,c:b.c});else{g.h=Math.max(g.h,b.h);g.l=Math.min(g.l,b.l);g.c=b.c}}return C[s]=[...m.values()]},SEC={"5m":300,"15m":900,"1H":3600,"4H":14400,"1Dutc":86400};
globalThis.fetch=async u=>{kérés++;if(!halo)throw new Error("nincs hálózat");const q=new URL(u).searchParams,z=+(q.get("after")||1e18);if(q.get("instId")!=="HYPE-USD_UM_XPERP-310523")return{ok:true,status:200,json:async()=>({code:"0",data:[]})};
  const l=tf(SEC[q.get("bar")]).filter(b=>b.t<z).slice(-(+q.get("limit"))).reverse();return{ok:true,status:200,json:async()=>({code:"0",data:l.map(b=>[b.t,b.o,b.h,b.l,b.c,0,0,0,"1"].map(String))})}};
const {igazitEgy,igazitMind}=await import("../js/igazit-app.js"),inst={instId:"HYPE-USD_UM_XPERP-310523",short:"HYPE"},T=s=>Date.parse("2026-12-25T"+s+":00+01:00");
const L=()=>JSON.parse(localStorage.getItem("d")||"[]"),W=l=>localStorage.setItem("d",JSON.stringify(l));let j=0,r=0;const ok=(n,x)=>{x?j++:r++;console.log(x?"✓":"✗",n)};
const d={id:"d1",type:"trend",pts:[{t:T("16:00"),p:69.012},{t:T("19:00"),p:69.596}]};W([d]);ok("új 1h vonal beáll",await igazitEgy(inst,d,3600,L,W)&&L()[0].pts[0].t===T("16:25")&&L()[0].pts[1].t===T("19:30"));
W([{...d,pts:[{t:T("16:00"),p:69},{t:T("19:00"),p:69.5}]}]);ok("közben elhúzott rajzot nem ír felül",await igazitEgy(inst,d,3600,L,W)===false&&L()[0].pts[0].p===69);
const R=JSON.parse(fs.readFileSync(A+"naplo/Zsofirobot/rajzok/rajzok-2026-12-25.json")).rajzok;W(R);halo=0;let v=0;await igazitMind("HYPE",inst,L,W,()=>v++).catch(()=>{});ok("hálózati hibánál semmi nem változik",JSON.stringify(L())===JSON.stringify(R)&&!v);
halo=1;kérés=0;const n=await igazitMind("HYPE",inst,L,W,()=>v++),X=L();console.log("   igazított:",n,"/",R.length,"kérés:",kérés);
ok("minden rajz megvan, sorrend, id, szín, at változatlan",X.length===R.length&&X.every((x,i)=>{const {pts:_,...a}=x,{pts:__,...b}=R[i];return JSON.stringify(a)===JSON.stringify(b)}));
ok("azonos a magmodul eredményével",JSON.stringify(X)===fs.readFileSync("/tmp/rajzok-igazitott.json","utf8"));
ok("az eredeti lista elmentve, a ↶ mentése lefutott",localStorage.getItem("szezso.rajzelott.HYPE")===JSON.stringify(R)&&v===1);
ok("másodszor nem fut",await igazitMind("HYPE",inst,L,W,()=>v++)===null);console.log(j,"jó",r,"rossz");
