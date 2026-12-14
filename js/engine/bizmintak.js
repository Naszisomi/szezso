// Bizonyított minták (Zsófi, 2026-12-14: „Mindet optimalizáld, amit használni tudunk, az marad meg. Csak hogy ne legyen akkora a zaj.”)
// A mintás indikátorok optimalizálása (teszt/mintaopt.mjs, eredmény: teszt/eredmenyek/mintaopt-2026-12-14.txt) 541 minta × idősík
//  csoportból ennyi maradt meg: a szűrőt és a horizontot az 1. évben választottuk, és a 2. évben (amit a választás nem látott) és a
//  tükrözött piacon is ugyanabba az irányba mutatott (t ≥ 2). A többi mintaréteg alapból kikapcsolva (zaj).
//  1) 15m Emelkedő háromszög emelkedő trendben → FORDÍTVA (lefelé), 24 óra: +123 bp (n 610; 1. év +163, 2. év +50, tükrözve +42)
//  2) 1h Ereszkedő ék kulcsszintnél (Volumatic S/R ±0,5 ATR) → felfelé, 24 óra: +438 bp (n 53; 1. év +570, 2. év +301, tükrözve +231)
//  3) 15m AB=CD RSI-kimerülésnél (long: RSI < 40, short: RSI > 60) → a minta irányába, 4 óra: +34 bp (n 482; 1. év +41, 2. év +21, tükrözve +26)
//  (bp = a jel irányában mért hozam a piaci sodródáson felül; a díj oda-vissza kb. 10 bp)
import { allPatterns } from "./patterns.js";
import { rsi } from "./osc.js";
import { vsrLevels } from "./vsr.js";

function atrArr(B, n = 14) { const o = []; let p = null; for (let i = 0; i < B.length; i++) { const x = B[i], pc = i ? B[i - 1].c : x.c, tr = Math.max(x.h - x.l, Math.abs(x.h - pc), Math.abs(x.l - pc)); p = p == null ? tr : (p * (n - 1) + tr) / n; o.push(p); } return o; }
const ema = (a, n) => { const o = []; let p = null; const k = 2 / (n + 1); for (const v of a) { p = p == null ? v : k * v + (1 - k) * p; o.push(p); } return o; };

export function bizSignals(bars, barSec, from = 0) {
  const out = []; if (bars.length < 320 || (barSec !== 900 && barSec !== 3600)) return out;
  const C = bars.map(x => x.c), e50 = ema(C, 50), R = rsi(C), A = atrArr(bars), lv = barSec === 3600 ? vsrLevels(bars) : [];
  const seen = new Set(); let li = 0; const live = [];
  for (let i = Math.max(300, from); i < bars.length; i++) {
    if (bars[i].done === false) break;
    while (li < lv.length && lv[li].i <= i) { live.push(lv[li].p); if (live.length > 10) live.shift(); li++; }
    const r = allPatterns(bars.slice(i - 299, i + 1)), a = A[i] || 1, tr = i >= 10 ? Math.sign(e50[i] - e50[i - 10]) : 0;
    for (const p of r.chart || []) { const key = p.name + "|" + Math.round((p.neck ?? p.target ?? 0) / (0.5 * a)); if (seen.has(key)) continue; seen.add(key);
      if (barSec === 900 && p.name === "Emelkedő háromszög" && tr > 0) out.push({ i, dir: -1, k: "Emelkedő háromszög emelkedő trendben → le (24 ó)" });
      if (barSec === 3600 && p.name === "Ereszkedő ék" && live.some(q => Math.abs(bars[i].l - q) <= 0.5 * a)) out.push({ i, dir: 1, k: "Ereszkedő ék kulcsszinten → fel (24 ó)" }); }
    for (const p of r.harmonic || []) { const key = p.name + "|" + Math.round(p.prz / (0.5 * a)); if (seen.has(key)) continue; seen.add(key);
      if (barSec === 900 && /AB=CD/.test(p.name) && (p.dir > 0 ? R[i] < 40 : R[i] > 60)) out.push({ i, dir: p.dir, k: `AB=CD RSI-kimerülésnél → ${p.dir > 0 ? "fel" : "le"} (4 ó)` }); }
  }
  return out;
}

export function bizLayer(bars, barSec, keep = 8) {
  const items = [];
  for (const s of bizSignals(bars, barSec, Math.max(300, bars.length - 600)).slice(-keep)) {
    const b = bars[s.i], col = s.dir > 0 ? "#22c55e" : "#ef4444";
    items.push({ type: "label", t: b.t, p: s.dir > 0 ? b.l : b.h, text: (s.dir > 0 ? "▲ " : "▼ ") + s.k, color: col, size: 10, align: "center", vAlign: s.dir > 0 ? "below" : "above", bold: true });
  }
  return items;
}
