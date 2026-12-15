// Mintakép-mérés (2026-12-15): ok-okozati – minden lezárt gyertyánál csak az addigi gyertyákból illeszt; a KÉSZ minta első észlelésekor
//  rögzíti a zónákat, majd megnézi: elérte-e az ár a belépő zónát (TF-enként 48 gyertyán belül), és onnan előbb a TP1-et vagy az
//  érvénytelenítést érte-e el (120 gyertyán belül). Kimenet: /tmp/mk-<TF>.json (események) + összesítés mintánként.
// Használat: TF=1h|4h [DATA=data/h24-hype.json] [MIR=1 tükrözött piac] node teszt/mintakep-meres.mjs
import fs from "fs";
import { matchShapes } from "../js/engine/mintakep.js";
import { resample } from "../js/engine/vonalak.js";
import { rsi, kdj } from "../js/engine/osc.js";
const TF = process.env.TF || "1h", ms = TF === "4h" ? 14400e3 : TF === "15m" ? 900e3 : 3600e3;
const H = JSON.parse(fs.readFileSync(process.env.DATA || "data/h24-hype.json"));
let B = (TF === "4h" ? H.b4h : TF === "1h" ? H.b1h : resample(H.b5.map(([t,o,h,l,c,v]) => ({ t,o,h,l,c,v })), ms).map(b => [b.t,b.o,b.h,b.l,b.c,b.v])).map(([t,o,h,l,c,v]) => ({ t,o,h,l,c,v }));
if (process.env.MIR) { const K = 200; B = B.map(b => ({ t: b.t, o: K - b.o, h: K - b.l, l: K - b.h, c: K - b.c, v: b.v })); }
const seen = new Map(), ev = [], W = 48, HOR = 120;
for (let s = 300; s < B.length - 1; s++) {
  const r = matchShapes(B.slice(Math.max(0, s - 600), s + 1), ms / 1000, { max: 20 });
  for (const m of r) { if (!m.done) continue; const key = m.id + "|" + m.pts[0].t; if (seen.has(key)) continue; seen.set(key, s); ev.push({ s, t: B[s].t, id: m.id, name: m.name, dir: m.dir, sim: m.sim, z: m.zones }); } }
// kiértékelés
const out = [];
for (const e of ev) { const d = e.dir, lo = e.z.entry[0], hi = e.z.entry[1], ent = (lo + hi) / 2, tp1 = e.z.tp[0], tp2 = e.z.tp[1], inv = e.z.inval;
  if (!(d * (tp1 - ent) > 0) || !(d * (ent - inv) > 0)) { out.push({ ...e, res: "hibás zóna" }); continue; }
  let ti = -1; for (let k = e.s + 1; k <= Math.min(B.length - 1, e.s + W); k++) if (B[k].l <= hi && B[k].h >= lo) { ti = k; break; }
  if (ti < 0) { out.push({ ...e, res: "nem érte el" }); continue; }
  let res = "nyitott", tp2hit = false;
  for (let k = ti; k <= Math.min(B.length - 1, ti + HOR); k++) { const hitInv = d > 0 ? B[k].l <= inv : B[k].h >= inv, hitTp = d > 0 ? B[k].h >= tp1 : B[k].l <= tp1;
    if (hitInv) { res = "érvénytelen"; break; } if (hitTp) { res = "TP1"; for (let q = k; q <= Math.min(B.length - 1, ti + HOR); q++) { if (d > 0 ? B[q].l <= inv : B[q].h >= inv) break; if (d > 0 ? B[q].h >= tp2 : B[q].l <= tp2) { tp2hit = true; break; } } break; } }
  out.push({ ...e, res, tp2hit, R: Math.abs(tp1 - ent) / Math.abs(ent - inv), ti }); }
fs.writeFileSync(`/tmp/mk-${TF}${process.env.MIR ? "-tukor" : ""}.json`, JSON.stringify({ out, bars: B.map(b => [b.t, b.o, b.h, b.l, b.c]), vol: B.map(b => b.v || 0) }));
const g = new Map(); for (const o of out) { const x = g.get(o.name) || { n: 0, touch: 0, tp: 0, inv: 0, tp2: 0, R: 0 }; x.n++; if (o.res === "TP1" || o.res === "érvénytelen" || o.res === "nyitott") x.touch++; if (o.res === "TP1") { x.tp++; x.R += o.R; if (o.tp2hit) x.tp2++; } if (o.res === "érvénytelen") { x.inv++; x.R -= 1; } g.set(o.name, x); }
console.log(`${TF}${process.env.MIR ? " tükör" : ""}: ${ev.length} kész minta`);
for (const [k, x] of [...g].sort((a, b) => b[1].n - a[1].n)) console.log(`${k.padEnd(44)} ${String(x.n).padStart(4)} db · zónát elérte ${x.touch} · TP1 ${x.tp} · érvénytelen ${x.inv} · TP2 ${x.tp2} · találat ${x.tp + x.inv ? Math.round(100 * x.tp / (x.tp + x.inv)) : 0} % · összes R ${x.R.toFixed(1)}`);

// pontosított változat (Zsófi: „a minták adják a zónát, a többi pontosítja”): zónaérintés után 6 gyertyán belül osc-szélsőérték
//  (long: J < 20 vagy RSI < 35) ÉS gyertyadinamika (elutasító kanóc / elnyelő) vagy volumendivergencia; belépő a megerősítő gyertya záróján
const R14 = rsi(B.map(b => b.c)), KJ = kdj(B).J;
const conf = (d, k) => { if (k < 13) return false; if (!(d > 0 ? (KJ[k] < 20 || R14[k] < 35) : (KJ[k] > 80 || R14[k] > 65))) return false;
  const x = B[k], p = B[k - 1], r = x.h - x.l; if (!(r > 0)) return false;
  const wick = d > 0 ? Math.min(x.o, x.c) - x.l : x.h - Math.max(x.o, x.c), half = d > 0 ? x.c >= x.l + r / 2 : x.c <= x.h - r / 2; if (wick >= 0.5 * r && half) return true;
  if (d > 0 ? x.c > x.o && p.c < p.o && x.c >= p.o && x.o <= p.c : x.c < x.o && p.c > p.o && x.c <= p.o && x.o >= p.c) return true;
  let j = k - 12; for (let q = k - 12; q < k - 1; q++) if (d > 0 ? B[q].l < B[j].l : B[q].h > B[j].h) j = q;
  return (d > 0 ? x.l < B[j].l : x.h > B[j].h) && (x.v || 0) < 0.8 * (B[j].v || 0); };
let S = [0, 0, 0, 0]; const mid = B[Math.floor(B.length / 2)].t;
for (const e of ev) { const d = e.dir, [lo, hi] = e.z.entry, tp = e.z.tp[0], inv = e.z.inval;
  let ti = -1; for (let k = e.s + 1; k <= Math.min(B.length - 1, e.s + W); k++) if (B[k].l <= hi && B[k].h >= lo) { ti = k; break; } if (ti < 0) continue;
  let ci = -1; for (let k = ti; k <= Math.min(B.length - 1, ti + 6); k++) if (conf(d, k)) { ci = k; break; } if (ci < 0) continue;
  const en = B[ci].c; if (!(d * (tp - en) > 0 && d * (en - inv) > 0)) continue;
  let r = 0; for (let k = ci + 1; k <= Math.min(B.length - 1, ci + HOR); k++) { if (d > 0 ? B[k].l <= inv : B[k].h >= inv) { r = -1; break; } if (d > 0 ? B[k].h >= tp : B[k].l <= tp) { r = Math.abs(tp - en) / Math.abs(en - inv); break; } }
  const h = e.t < mid ? 0 : 1; S[h]++; S[2 + h] += r; }
console.log(`JS pontosítva: 1. év ${S[2].toFixed(1)} R (${S[0]} kör) · 2. év ${S[3].toFixed(1)} R (${S[1]} kör)`);
