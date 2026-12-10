// A szabály szerinti Wyckoff-események mérése (js/engine/wyrules.js), 2 év HYPE, 15m / 1h / 4h / 1D, előretekintés nélkül.
// Belépők: Spring/UTAD (zárás vissza), Test, SOS/SOW, LPS/LPSY – a modul célja és stopja; kimenet 5m gyertyákon, díjjal (0,11 %).
// Kontroll: véletlen időpont, ugyanaz az irány, ugyanaz a stop- és céltáv ATR-ben (5 db / kereskedés). Használat: node teszt/wyrules_meres.mjs
import fs from "fs";
import { wyRules } from "../js/engine/wyrules.js";
// változat: node teszt/wyrules_meres.mjs [szigorú|A|B] [idősíkok, pl. 1h,4h]
const VAR = process.argv[2] || "szigorú", OPT = { "szigorú": {}, A: { vx: 1.5, rx: 1.0, mx: 2 }, B: { vx: 1.3, rx: 0.8, mx: 2 } }[VAR];
const TFS = (process.argv[3] || "15m,1h,4h,1D").split(",");
const D = JSON.parse(fs.readFileSync(new URL("../data/h24-hype.json", import.meta.url))), b5 = D.b5, N5 = b5.length;
const SPLIT = Date.parse("2025-12-01"), FEE = 0.0011; let seed = 21; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const t5 = b5.map(r => r[0]); const idx5 = t => { let lo = 0, hi = N5 - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (t5[m] <= t) lo = m; else hi = m - 1; } return lo; };
const A5 = []; { let a = null; for (let i = 0; i < N5; i++) { const [, , h, l, c] = b5[i], pc = i ? b5[i - 1][4] : c, tr = Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)); a = a == null ? tr : a + (tr - a) / 168; A5.push(a); } }
function outcome(j5, entry, stop, tgt, d, hz) { const r = Math.abs(entry - stop); if (!(r > 0)) return null;
  for (let j = j5 + 1; j < Math.min(N5, j5 + hz); j++) { const h = b5[j][2], l = b5[j][3]; if (d > 0 ? l <= stop : h >= stop) return -1; if (d > 0 ? h >= tgt : l <= tgt) return Math.abs(tgt - entry) / r; }
  const j = Math.min(N5 - 1, j5 + hz - 1); return d * (b5[j][4] - entry) / r; }
const rows = [], evAll = [];
for (const [tf, ms] of [["15m", 9e5], ["1h", 36e5], ["4h", 144e5], ["1D", 864e5]].filter(x => TFS.includes(x[0]))) {
  const B = []; for (const r of b5) { const t = r[0] - (r[0] % ms), x = B[B.length - 1];
    if (x && x.t === t) { x.h = Math.max(x.h, r[2]); x.l = Math.min(x.l, r[3]); x.c = r[4]; x.v += r[5]; } else B.push({ t, o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] }); }
  B.pop();
  const { ev, tr } = wyRules(B, OPT); for (const e of ev) evAll.push({ tf, ...e });
  for (const x of tr) {
    const j5 = idx5(x.t + ms - 1), hz = Math.min(Math.max(3 * (x.i - x.start), 30), 400) * ms / 3e5, d = x.dir, r = Math.abs(x.entry - x.stop);
    const R = outcome(j5, x.entry, x.stop, x.tgt, d, hz); if (R == null) continue;
    const sa = r / A5[j5], ta = Math.abs(x.tgt - x.entry) / A5[j5]; let rc = 0, nc = 0;
    for (let q = 0; q < 5; q++) { const j = 300 + Math.floor(rnd() * (N5 - 6000)), e = b5[j][4], o = outcome(j, e, e - d * sa * A5[j], e + d * ta * A5[j], d, hz); if (o != null) { rc += o - FEE * e / (sa * A5[j]); nc++; } }
    rows.push({ tf, e: x.e, k: x.k, d, t: x.t, R: R - FEE * x.entry / r, ctrl: nc ? rc / nc : NaN, tR: ta / sa, h: x.t < SPLIT ? 1 : 2 });
  }
}
fs.writeFileSync(`/tmp/wyrules-${VAR}.json`, JSON.stringify({ rows, ev: evAll }));
const f2 = x => (x >= 0 ? "+" : "") + x.toFixed(2), avg = (g, k) => g.reduce((s, r) => s + r[k], 0) / (g.length || 1);
const line = g => { const h1 = g.filter(r => r.h === 1), h2 = g.filter(r => r.h === 2);
  return `n ${String(g.length).padStart(3)}  R díj után ${f2(avg(g, "R"))}  (félév ${h1.length ? f2(avg(h1, "R")) : "  –  "} / ${h2.length ? f2(avg(h2, "R")) : "  –  "})  kontroll ${f2(avg(g, "ctrl"))}  cél előbb ${(100 * g.filter(r => r.R > 0.5).length / (g.length || 1)).toFixed(0)}%  cél ${avg(g, "tR").toFixed(1)}R`; };
console.log("Események száma idősíkonként:"); for (const tf of TFS) { const c = {}; for (const e of evAll.filter(e => e.tf === tf)) c[e.e] = (c[e.e] || 0) + 1; console.log(" ", tf, JSON.stringify(c)); }
for (const tf of TFS) { console.log(`\n== ${tf}`);
  for (const k of ["SP", "TE", "SO", "LP"]) for (const d of [1, -1]) { const g = rows.filter(r => r.tf === tf && r.k === k && r.d === d); if (g.length) console.log(`  ${g[0].e.padEnd(7)} ${line(g)}`); } }
console.log("\n== minden idősík együtt"); for (const k of ["SP", "TE", "SO", "LP"]) for (const d of [1, -1]) { const g = rows.filter(r => r.k === k && r.d === d); if (g.length) console.log(`  ${g[0].e.padEnd(7)} ${line(g)}`); }
console.log(`  ÖSSZES  ${line(rows)}`);
