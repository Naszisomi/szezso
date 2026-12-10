// A Wyckoff-jelkombó mérése (js/engine/wycombo.js): 2 év HYPE (data/h24-hype.json), 15m / 1h / 4h.
// Esemény: a gyertya az utolsó W gyertyán belül új 20 gyertyás aljat (long) / csúcsot (short) ütött – „fordulópont-jelölt”.
// Belépő a gyertya zárásán, stop az ablak szélsőértékén túl 0,1 ATR-rel, cél 2R (és 1R); kimenet 5m gyertyákon, díjjal (0,11 %).
// Csoportosítás a kombó pontszáma (hány kategória áll össze) szerint – a 0 pontos jelöltek a kontroll. Ugyanaz a jelölt csak
// egyszer (W gyertyán belül nincs új). Opcionálisan (WY=1) a 4h/1h Wyckoff-séma várt eseménye is: egyezik-e az iránnyal.
// Használat: node teszt/wycombo.mjs [WY=1]
import fs from "fs";
import { wyComboScan, wyComboAt, CATS } from "../js/engine/wycombo.js";
import { wyckoffSchemaAll } from "../js/engine/wysem.js";
const D = JSON.parse(fs.readFileSync(new URL("../data/h24-hype.json", import.meta.url))), b5 = D.b5, N5 = b5.length;
const SPLIT = Date.parse("2025-12-01"), FEE = 0.0011, W = 5, WY = process.argv.includes("WY=1");
const t5 = b5.map(r => r[0]);
const idx5 = t => { let lo = 0, hi = N5 - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (t5[m] <= t) lo = m; else hi = m - 1; } return lo; };
function outcome(j5, entry, stop, tgt, d, hz) {
  const r = Math.abs(entry - stop); if (!(r > 0)) return null;
  for (let j = j5 + 1; j < Math.min(N5, j5 + hz); j++) { const [, , h, l] = b5[j];
    if (d > 0 ? l <= stop : h >= stop) return -1; if (d > 0 ? h >= tgt : l <= tgt) return Math.abs(tgt - entry) / r; }
  const j = Math.min(N5 - 1, j5 + hz - 1); return d * (b5[j][4] - entry) / r;
}
const rows = [];
for (const [tf, ms] of [["15m", 9e5], ["1h", 36e5], ["4h", 144e5]]) {
  const B = []; for (const r of b5) { const t = r[0] - (r[0] % ms), x = B[B.length - 1];
    if (x && x.t === t) { x.h = Math.max(x.h, r[2]); x.l = Math.min(x.l, r[3]); x.c = r[4]; x.v += r[5]; } else B.push({ t, o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] }); }
  B.pop();   // az utolsó lehet befejezetlen
  const sc = wyComboScan(B, ms / 1000), per = ms / 3e5, last = { 1: -99, "-1": -99 };
  for (let i = 30; i < sc.N - 1; i++) for (const d of [1, -1]) {
    if (i - last[d] < W) continue;
    let ext = d > 0 ? Infinity : -Infinity, ext20 = ext;
    for (let j = i - W + 1; j <= i; j++) ext = d > 0 ? Math.min(ext, B[j].l) : Math.max(ext, B[j].h);
    for (let j = i - 20; j < i - W + 1; j++) ext20 = d > 0 ? Math.min(ext20, B[j].l) : Math.max(ext20, B[j].h);
    if (d > 0 ? !(ext < ext20) : !(ext > ext20)) continue;
    last[d] = i;
    const c = wyComboAt(sc, i, d, W), a = sc.A[i], entry = B[i].c, stop = ext - d * 0.1 * a, r = Math.abs(entry - stop);
    if (!(r > 0) || r > 6 * a) continue;
    const j5 = idx5(B[i].t + ms - 1), hz = 60 * per, fee = FEE * entry / r;
    const R2 = outcome(j5, entry, stop, entry + d * 2 * r, d, hz), R1 = outcome(j5, entry, stop, entry + d * r, d, hz);
    if (R2 == null) continue;
    const row = { tf, d, t: B[i].t, i, score: c.score, cats: Object.keys(c.have), contra: c.contra.length > 0, R2: R2 - fee, R1: R1 - fee, G2: R2, h: B[i].t < SPLIT ? 1 : 2 };
    if (WY && c.score >= 2 && tf !== "15m") { try { const m = wyckoffSchemaAll(B.slice(Math.max(0, i - 1500), i + 1), [], ms / 1000), p0 = m && m.per[0];
        const want = d > 0 ? "L" : "H";
        row.wy = !p0 ? "nincs" : p0.proj && p0.proj.k === want ? "várt esemény" : p0.best.cur.k === want ? "épp ez az esemény" : "ellentétes";
        row.sdir = p0 ? (p0.best.dir === d ? "séma egyirányú" : "séma ellenirányú") : "–"; } catch (e) { row.wy = "hiba"; } }
    rows.push(row);
  }
}
fs.writeFileSync("/tmp/wycombo.json", JSON.stringify(rows));
const st = g => { const n = g.length, m = k => g.reduce((s, x) => s + x[k], 0) / (n || 1), h1 = g.filter(x => x.h === 1), h2 = g.filter(x => x.h === 2);
  const mm = (a, k) => a.length ? (a.reduce((s, x) => s + x[k], 0) / a.length).toFixed(2) : "  –  ";
  return `n ${String(n).padStart(4)}  2R: ${m("R2").toFixed(2).padStart(5)} (½: ${mm(h1, "R2")} / ${mm(h2, "R2")})  1R: ${m("R1").toFixed(2).padStart(5)} (½: ${mm(h1, "R1")} / ${mm(h2, "R1")})  bruttó2R ${m("G2").toFixed(2)}  találat2R ${(100 * g.filter(x => x.R2 > 1).length / (n || 1)).toFixed(0)}%`; };
for (const tf of ["15m", "1h", "4h"]) {
  console.log(`\n== ${tf}`);
  for (const d of [1, -1]) for (const s of [0, 1, 2, 3, 4]) { const g = rows.filter(x => x.tf === tf && x.d === d && (s < 4 ? x.score === s : x.score >= 4)); if (g.length) console.log(`${d > 0 ? "long " : "short"} pont ${s}${s === 4 ? "+" : " "}  ${st(g)}`); }
}
console.log("\n== kategóriánként (mind, pont ≥ 1; a kategória jelen van vs. nincs)");
for (const k of CATS) { const g = rows.filter(x => x.cats.includes(k)), h = rows.filter(x => !x.cats.includes(k) && x.score >= 1); console.log(`${k.padEnd(11)} van: ${st(g)}\n${"".padEnd(11)} nincs: ${st(h)}`); }
console.log("\n== ellenjel (BOS az ablakban)"); for (const v of [true, false]) console.log(`${v ? "van " : "nincs"} ${st(rows.filter(x => x.contra === v && x.score >= 2))}`);
if (WY) { console.log("\n== Wyckoff-séma (1h/4h, pont ≥ 2): a várt következő esemény iránya");
  for (const tf of ["1h", "4h"]) for (const w of ["várt esemény", "épp ez az esemény", "ellentétes", "nincs"]) for (const sd of ["séma egyirányú", "séma ellenirányú"]) { const g = rows.filter(x => x.tf === tf && x.wy === w && x.sdir === sd); if (g.length) console.log(`${tf} ${w.padEnd(17)} ${sd.padEnd(16)} ${st(g)}`); }
  for (const tf of ["1h", "4h"]) for (const sd of ["séma egyirányú", "séma ellenirányú"]) for (const s of [2, 3, 4]) { const g = rows.filter(x => x.tf === tf && x.sdir === sd && x.wy !== "ellentétes" && (s < 4 ? x.score === s : x.score >= 4)); if (g.length) console.log(`${tf} fázis stimmel, ${sd}, pont ${s}${s === 4 ? "+" : ""}: ${st(g)}`); } }
