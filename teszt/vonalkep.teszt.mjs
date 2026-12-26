// a trendvonal képe: egyetlen hamis átbökés se maradjon, a valódi áttörés látsszon (Zsófi, 2026-12-26 01:14)
import { vonalPontok, oldal, vonalKep } from "../js/vonalkep.js";
let j = 0, r = 0; const ok = (n, x) => { x ? j++ : r++; console.log(x ? "✓" : "✗", n); }, H = 3600000, T0 = Date.UTC(2026, 0, 5);
let s = 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647, ert = (P, t) => P[0].p + (P[1].p - P[0].p) * (t - P[0].t) / (P[1].t - P[0].t);
let hamis0 = 0, hamis = 0, valodi = 0, valodiLat = 0, veg = 0, db = 0;
for (let n = 0; n < 400; n++) { const x = []; let p = 70, dr = (rnd() - .5) * .06; for (let i = 0; i < 12 * 40; i++) { const o = p; p += dr + (rnd() - .5) * .25; x.push({ t: T0 + i * 3e5, h: Math.max(o, p) + rnd() * .05, l: Math.min(o, p) - rnd() * .05 }); }
  const bars = []; for (let i = 0; i < 40; i++) { const y = x.slice(i * 12, i * 12 + 12); bars.push({ t: T0 + i * H, h: Math.max(...y.map(b => b.h)), l: Math.min(...y.map(b => b.l)) }); }
  const a = x[Math.floor(rnd() * 60)], P0 = { t: a.t, p: a.h }; let best = null; for (const b of x) if (b.t > a.t + 6 * H) { const m = (b.h - a.h) / (b.t - a.t); if (!best || m > best.m) best = { m, b }; }   // felső burkoló: két valódi csúcson
  const P = [P0, { t: best.b.t, p: best.b.h }]; if (n % 4 === 3) P[1].p -= .4; db++;                                                                                                                     // minden negyediket az ár tényleg áttöri
  const N = await vonalPontok(P, bars, 3600, b => oldal(P, b, x.filter(q => q.t >= b.t && q.t < b.t + H))), at = t => { let i = 1; while (i < N.length - 1 && N[i].t < t) i++; return ert([N[i - 1], N[i]], t); };
  if (N[0].p !== P[0].p || N.at(-1).p !== P[1].p) veg++;
  for (const b of bars) { if (b.t <= N[0].t || b.t >= N.at(-1).t) continue; const o = oldal(P, b, x.filter(q => q.t >= b.t && q.t < b.t + H)), e = ert(P, b.t);
    if (o === 1) { if (b.h > e * 1.00002) hamis0++; if (b.h > at(b.t) * 1.00002) hamis++; } else if (o === -1) { if (b.l < e * .99998) hamis0++; if (b.l < at(b.t) * .99998) hamis++; }
    else if (b.h > e && b.l < e) { valodi++; if (b.h > at(b.t) && b.l < at(b.t)) valodiLat++; } } }
console.log("  vonal", db, "| hamis átbökés egyenessel", hamis0, "→ most", hamis, "| valódi áttörés", valodi, "ebből látszik", valodiLat);
ok("hamis átbökés nem marad", hamis0 > 50 && hamis === 0); ok("a végpontok ára változatlan", veg === 0); ok("a valódi áttörés legalább 90 %-a látszik", valodiLat / valodi > .9);
const bars = Array.from({ length: 8 }, (_, i) => ({ t: T0 + i * H, h: 71 + i * .1, l: 70 })), d = { id: "a", type: "trend", pts: [{ t: T0, p: 71 }, { t: T0 + 7 * H, p: 71.6 }] }; let hiv = 0, kész = 0;
const k = vonalKep(() => async (sec, a) => { hiv++; const b = bars.find(q => q.t === a); return [{ t: a, h: b.h, l: b.l }]; }, () => kész++), i = { instId: "X" };
const e = k(i, d, bars, 3600); ok("azonnal rajzol, egyenest", e.length === 2); await new Promise(q => setTimeout(q, 50)); const h1 = hiv; for (let q = 0; q < 50; q++) k(i, d, bars, 3600); await new Promise(q => setTimeout(q, 20)); ok("a gyorsítótár nem kérdez újra", hiv === h1);
const hal = vonalKep(() => async () => { throw new Error("nincs hálózat"); }, () => {}); hal(i, d, bars, 3600); await new Promise(q => setTimeout(q, 20)); ok("hálózat nélkül marad az egyenes", hal(i, d, bars, 3600).length === 2);
console.log(j, "jó", r, "rossz"); process.exit(r ? 1 : 0);
