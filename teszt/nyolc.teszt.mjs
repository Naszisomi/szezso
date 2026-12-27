// ÁL-TŐZSDE: a 8 jeles robot-modul ugyanazon az úton (desired → plan) ad megbízást, mint élesben; a tőzsde érintésre tölt. Hibakeresés: pozíció-egyezés, felesleges piaci igazítás, újraindítás, kiesés.
//  node teszt/nyolc.teszt.mjs [kezdet] [vég] [tőke] [újraindítások] [kiesések]
import fs from "fs";import {NyolcRobot} from "../robot/nyolc-robot.mjs";import {desiredState} from "../robot/desired.mjs";import {plan,idOf} from "../robot/reconcile.mjs";
const [,,K="2026-04-01",V="2026-12-10",E="99067",UJ="0",KI="0"]=process.argv,B=JSON.parse(fs.readFileSync(new URL("../data/h24-hype.json",import.meta.url))),kz=Date.parse(K),vg=Date.parse(V),i0=B.b5.findIndex(b=>b[0]>=kz),i1=B.b5.findIndex(b=>b[0]>=vg),N=i1<0?B.b5.length:i1;
const base={...B,b5:B.b5.slice(0,i0)},inst={ctVal:.1,lotSz:1,minSz:1,tickSz:.001},SUB="Fő";let S=JSON.parse(process.env.BEALL?`{"n8b":${process.env.BEALL}}`:"{}"),NY=new NyolcRobot({base,S,sub:SUB});
const X={penz:+E,pos:{long:{q:0,c:0},short:{q:0,c:0}},ord:new Map(),alg:new Map(),fills:[],dij:0,piac:{n:0,usd:0,ok:{}}};
function tolt(ps,be,sz,px,rate,id,ts){const p=X.pos[ps],q=sz*.1;X.penz-=q*px*rate;X.dij+=q*px*rate;if(be){p.q+=q;p.c+=q*px;}else{const z=Math.min(q,p.q),a=p.c/p.q;if(z<=0)return;X.penz+=(ps==="long"?1:-1)*(px-a)*z;p.c-=a*z;p.q-=z;if(p.q<1e-6)p.q=p.c=0;}if(id)X.fills.push({clOrdId:id,fillSz:sz,ts});}
const upl=px=>(X.pos.long.q*px-X.pos.long.c)+(X.pos.short.c-X.pos.short.q*px);
let mx=0,mn=1,elt=0,meg=0,hibak=[],rosszEgy=0,csucs=+E,dd=0;const r=[...Array(+UJ)].map((_,i)=>i0+Math.floor((N-i0)*(i+.5)/(+UJ))),ko=[...Array(+KI)].map((_,i)=>i0+Math.floor((N-i0)*(i+.3)/(+KI)));let kies=0;
{const h=NY.valt("el",{eq:+E});if(h)throw Error(h);}
const LOG=new Map();const ablak=[];for(let i=i0;i<N;i++){const b=B.b5[i],[t,o,h,l,c]=b;ablak.push({t,o,h,l,c,v:b[5]});
 for(const[id,x]of[...X.ord])if(x.side==="buy"?l<=x.px:h>=x.px){X.ord.delete(id);if(x.reduce&&!(X.pos[x.ps].q>1e-6))continue;const sz=x.reduce?Math.min(x.sz,Math.round(X.pos[x.ps].q*10)):x.sz;tolt(x.ps,!x.reduce,sz,x.px,.0002,id,t+1000);}
 for(const[id,x]of[...X.alg])if(x.side==="sell"?l<=x.px:h>=x.px){X.alg.delete(id);const sz=Math.min(x.sz,Math.round(X.pos[x.ps].q*10));if(sz>0)tolt(x.ps,false,sz,x.side==="sell"?Math.min(o,x.px):Math.max(o,x.px),.0005,null,t);}
 if(i%96===0)X.penz-=.0001*c*(X.pos.long.q-X.pos.short.q);
 if(ko.includes(i)){kies=36;X.ord.clear();}if(kies>0){kies--;continue;}   // 3 óra kiesés: az életjel törli a limiteket
 if(r.includes(i)){S=JSON.parse(JSON.stringify(S));NY=new NyolcRobot({base,S,sub:SUB});}
 const eq=X.penz+upl(c),R=NY.lep({bars5:ablak,price:c,eq,upl:upl(c),fills:X.fills});X.fills=[];for(const l of NY.kesz)LOG.set(l.id,JSON.parse(JSON.stringify(l)));
 const d=desiredState({sb:{trades:R.trades,pendLim:R.pend}},{})[SUB]||{pos:{long:0,short:0},orders:[]},act={pos:{long:Math.round(X.pos.long.q*10),short:Math.round(X.pos.short.q*10)},orders:[...X.ord].map(([id,x])=>({clOrdId:id,px:x.px,sz:x.sz,posSide:x.ps,side:x.side})),algos:[...X.alg].map(([id,x])=>({algoClOrdId:id,algoId:id,px:x.px,sz:x.sz,posSide:x.ps}))};
 const ids=d.orders.map(idOf);if(new Set(ids).size!==ids.length)hibak.push(new Date(t).toISOString()+" azonos azonosító "+ids.filter((x,j)=>ids.indexOf(x)!==j));NY.kiad(d.orders,idOf,inst.ctVal);
 for(const a of plan(d,act,inst,{price:c})){meg++;if(a.type==="cancel")X.ord.delete(a.clOrdId);else if(a.type==="cancelAlgo")X.alg.delete(a.algoId);else if(a.type==="market"){tolt(a.posSide,!a.reduceOnly,a.sz,c,.0005,null,t);const jel=R.trades.some(x=>x.dir===(a.posSide==="long"?1:-1)&&x.fills[0].t>=t+3e5&&x.fills[0].t<t+3e5+1e3&&/forduló|csúcs fölé|csésze/.test(x.window));const k=(a.reduceOnly?"zár ":"nyit ")+(jel?"jelre":"igazítás");X.piac.ok[k]=(X.piac.ok[k]||0)+1;X.piac.usd+=jel?0:a.sz*.1*c;if(!jel&&process.env.R)console.log(new Date(t).toISOString().slice(0,16),a.posSide,k,a.sz*.1,"@",c);}
  else if(a.type==="limit")X.ord.set(a.clOrdId,{px:+a.px,sz:a.sz,ps:a.posSide,side:a.side,reduce:a.reduceOnly});else if(a.type==="stop")X.alg.set(a.algoClOrdId,{px:+a.px,sz:a.sz,ps:a.posSide,side:a.side});}
 for(const s of["long","short"]){const w=Math.round((d.pos[s]||0)*10),hv=Math.round(X.pos[s].q*10);if(Math.abs(w-hv)>Math.max(1,.02*Math.max(w,hv)))rosszEgy++;}
 const e=X.penz+upl(c);mn=Math.min(mn,e/X.penz);csucs=Math.max(csucs,e);dd=Math.max(dd,1-e/csucs);mx=Math.max(mx,X.ord.size+X.alg.size);}
if(process.env.LG)fs.writeFileSync(process.env.LG,JSON.stringify([...LOG.values()]));
const c=B.b5[N-1][4];console.log(`${K} → ${V}, tőke ${E}, újraindítás ${UJ}, kiesés ${KI}: vagyon ${(X.penz+upl(c)).toFixed(0)} $ (nyereség ${(X.penz+upl(c)-E).toFixed(0)}), legnagyobb lebegő mínusz ${(100*(1-mn)).toFixed(1)} %, csúcstól ${(100*dd).toFixed(1)} %, díj ${X.dij.toFixed(0)} $, üzenet ${meg}, egyszerre kint legfeljebb ${mx} megbízás; piaci:`,X.piac.ok,"igazítás értéke",X.piac.usd.toFixed(0),"$; rossz egyezés",rosszEgy,"hiba",hibak.length,hibak.slice(0,3));
