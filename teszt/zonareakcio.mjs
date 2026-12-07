// Zóna-indikátorok reakciója (2026-12-07): Volumatic OB (vob.js, 1D blokk, a POC az érintési szint) és a golden pocket zónák (struct2,
//  napi, erősség 4–10). 6 óránként, csak az addig ismert (és még élő) zónákból, az ártól 1–15 %-ra a legközelebbi; az első érintéskor
//  ≥ 2 % fordulás 24 órán belül, kontroll: a zóna és az ár közti 70 %-os tetszőleges szint. Erősség szerint és két félévre.
import fs from 'fs';
import { volumaticOB } from '../js/engine/vob.js';
import { goldenPocketZones } from '../js/engine/struct2.js';
const D = JSON.parse(fs.readFileSync(process.env.SRC || 'data/h24-hype.json', 'utf8'));
const B = D.b1h.map(r => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5], done: true })), N = B.length, H7 = 168;
const DL = D.d1.map(r => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5], done: true }));
const VOB = volumaticOB(B, 86400000);
const hitAt = (k, p) => { const up = p > B[k].c; for (let q = k + 1; q < Math.min(N, k + H7); q++) if (up ? B[q].h >= p : B[q].l <= p) return q; return -1; };
const react = (k, p, R = 0.02) => { const up = p > B[k].c, q = hitAt(k, p); if (q < 0) return null; for (let z = q; z < Math.min(N, q + 24); z++) if (up ? B[z].l <= p * (1 - R) : B[z].h >= p * (1 + R)) return true; return false; };
const rows = [];
for (let k = 300; k < N - H7; k += 6) { const T = B[k].t + 3600000, px = B[k].c;
  const vo = VOB.filter(o => o.known <= T && (o.dead == null || o.dead > T)).map(o => ({ p: o.poc, s: Math.abs(o.delta), kind: 'Volumatic OB' }));
  const dd = DL.filter(x => x.t + 86400000 <= T), gp = dd.length > 12 ? goldenPocketZones(dd).map(z => ({ p: px > z.upper ? z.upper : z.lower, s: z.strength, kind: 'golden pocket' })) : [];
  for (const kind of ['Volumatic OB', 'golden pocket']) { const c = [...vo, ...gp].filter(z => z.kind === kind && Math.abs(z.p / px - 1) >= 0.01 && Math.abs(z.p / px - 1) <= 0.15).sort((a, b) => Math.abs(a.p - px) - Math.abs(b.p - px))[0];
    if (!c) continue; const ctl = px * (1 + 0.7 * (c.p / px - 1)); rows.push({ t: B[k].t, kind, s: c.s, r: react(k, c.p), rc: react(k, ctl) }); } }
const half = (B[300].t + B[N - H7].t) / 2, pc = (a, b) => b ? Math.round(100 * a / b) + '%' : '-';
for (const kind of ['Volumatic OB', 'golden pocket']) { const R = rows.filter(x => x.kind === kind && x.r != null && x.rc != null), ss = R.map(x => x.s).sort((a, b) => a - b), med = ss[Math.floor(ss.length / 2)];
  for (const [lab, A] of [['mind', R], ['1. félév', R.filter(x => x.t < half)], ['2. félév', R.filter(x => x.t >= half)], ['erősebb fele', R.filter(x => x.s > med)], ['gyengébb fele', R.filter(x => x.s <= med)]])
    console.log(`${(kind + ' – ' + lab).padEnd(30)} n=${String(A.length).padStart(4)}  fordul ≥2 % ${pc(A.filter(x => x.r).length, A.length)} (tetszőleges ${pc(A.filter(x => x.rc).length, A.length)})`); }
