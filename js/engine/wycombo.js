// Wyckoff-jelkombó (Zsófi, 2026-12-10): a Wyckoff-fázis csak keret. Az erős jel az, amikor a fázis egy pontján (alul: SC, ST,
//  Spring, Test, LPS, a SOW utáni alj; felül: BC, UT, UTAD, LPSY) egyszerre több, egymástól független jelzés áll össze –
//  „holisztikusan”: bármelyik fordulóminta (dupla alj, Ádám & Éva, fej-váll, csésze, gyémánt, ék, csatorna, Bart Simpson …),
//  a CRT és a gyertyaminták minden típusa, megállító volumen, volumendivergencia, a fib korrekciós zóna, a likviditás kisöprése,
//  Gann-időablak, kisebb idősíkon mini-(re)akkumuláció / redisztribúció, order flow.
//  Ellenjel: ha az ár a fib-zónán túl, a láb kiindulópontján túl zár (BOS / CHoCH a várt irány ellen) – az már másik forgatókönyv.
//  A jelek csak a lezárt gyertyákból, előretekintés nélkül (a pivot-alapúak a megerősítésük gyertyáján számítanak).
//  CSAK KIJELZÉS – a robot nem ebből kereskedik, amíg mérés nem igazolja (teszt/wycombo.mjs).
import { atr } from "./gaps.js";
import { patterns2 } from "./patterns2.js";
import { candleScan, CANDLE_GOOD } from "./candles2.js";
import { crtSignals, vol3 } from "./crt3.js";
import { volDivergence } from "./extra.js";
import { zigPivots } from "./structs.js";

export const CATS = ["minta", "gyertya", "CRT", "volumen", "voldiv", "fib", "likviditás"];   // a gyertyákból számolhatók (mérhetők)
export const LIVE_CATS = ["Gann", "kisebb TF Wyckoff", "order flow"];                     // csak élőben (a mérésben nincsenek)
const f2 = x => (Math.round(x * 100) / 100).toLocaleString("hu-HU");

// minden lezárt gyertyára: a jelek kategóriánként, irányonként (+1 alj / long, −1 tető / short), és az ellenjelek
export function wyComboScan(bars, barSec, opt = {}) {
  const B = bars.filter(b => b.done !== false), N = B.length, A = atr(B, 14);
  const S = [new Array(N), new Array(N)], X = [new Array(N), new Array(N)];
  const put = (i, d, k, txt) => { if (i < 0 || i >= N) return; const a = S[d > 0 ? 0 : 1]; (a[i] = a[i] || []).push({ k, txt }); };
  const contra = (i, d, txt) => { if (i < 0 || i >= N) return; const a = X[d > 0 ? 0 : 1]; (a[i] = a[i] || []).push(txt); };
  if (N < 60) return { B, A, S, X, N };
  // 1) fordulóminták és kitörések a mintafelismerőből (mind; a nevük a jel)
  //    (a CRT TBS/TWS és a Turtle Soup nem itt: nagyon gyakoriak, és önmagukban nincs mért előnyük – a CRT-nek saját kategóriája van)
  try { for (const s of patterns2(B, barSec, N).sig) if (!/CRT|Turtle/.test(s.name)) put(s.i, s.dir, "minta", s.name.replace(/ – kitörés (felfelé|lefelé)/, " kitörés").replace(/ \(.*\)$/, "")); } catch (e) { /* minták nélkül is megy */ }
  // 2) gyertyaminták (a fordulós típusok), de csak a megerősítettek: szinten + volumennel (Tradingsim), vagy a HYPE-on mérten jók
  const tf = barSec <= 900 ? "15m" : barSec <= 3600 ? "1h" : barSec <= 14400 ? "4h" : "1D", good = new Set(CANDLE_GOOD.filter(g => g.tf === tf).map(g => g.name));
  try { for (const c of candleScan(B)) if (c.kind === "fordulós" && c.dir && (c.strong || good.has(c.name))) put(c.i, c.dir, "gyertya", c.name + (c.strong ? " (szinten, volumennel)" : "")); } catch (e) { /* */ }
  // 3) CRT (klasszikus, késleltetett, szökőgyertyás)
  // JAVÍTVA 2026-12-13 (az indikátor-értékelőlap találta): a „CRT + szökő” a 3. gyertya testét is nézi, ezért csak az i+1. gyertya zárásakor
  //  ismert – eddig az i. gyertyára került, így a visszamérésben egy gyertyát előre látott (élőben a robot amúgy is csak egy gyertyával később látja)
  try { for (const c of crtSignals(B, A, 0)) put(c.kind === "CRT + szökő" ? c.i + 1 : c.i, c.dir, "CRT", c.kind); } catch (e) { /* */ }
  // 4) volumendivergencia: 3 gyertyás, és a pivotos (5 gyertyás pivot – a megerősítés gyertyáján)
  for (const v of vol3(B, 0)) put(v.b, v.bear ? -1 : 1, "voldiv", "3 gyertyás");
  try { for (const v of volDivergence(B, 5, 1e9)) if (!v.live) put(v.b + 5, v.bear ? -1 : 1, "voldiv", "pivot"); } catch (e) { /* */ }
  // 5) megállító / klimax volumen: ≥ 2,5× a 20 gyertyás medián, és a gyertya új 20 gyertyás szélsőértéket ütött
  for (let i = 20; i < N; i++) {
    const w = B.slice(i - 20, i), med = w.map(b => b.v || 0).sort((a, b) => a - b)[10], v = B[i].v || 0; if (!(med > 0 && v >= 2.5 * med)) continue;
    if (B[i].l <= Math.min(...w.map(b => b.l))) put(i, 1, "volumen", `${(v / med).toFixed(1)}× az aljon`);
    if (B[i].h >= Math.max(...w.map(b => b.h))) put(i, -1, "volumen", `${(v / med).toFixed(1)}× a csúcson`);
  }
  // 6) fib korrekciós zóna (0,5–0,786) az utolsó megerősített cikcakk-lábon; ellenjel: zárás a láb kiindulópontján túl (BOS)
  const piv = zigPivots(B, A, 2); let pi = 0, last = [];
  for (let i = 0; i < N; i++) {
    while (pi < piv.length && piv[pi].c <= i) { last.push(piv[pi]); if (last.length > 2) last.shift(); pi++; }
    if (last.length < 2) continue;
    const [a, b] = last, R = Math.abs(b.p - a.p); if (!(R > 0)) continue;
    if (b.hi && !a.hi) {        // emelkedő láb → visszahúzódás: long-zóna
      const r = (b.p - B[i].l) / R; if (r >= 0.5 && r <= 0.786) put(i, 1, "fib", `${f2(r)} (${f2(b.p - 0.5 * R)}–${f2(b.p - 0.786 * R)})`);
      if (B[i].c < a.p) contra(i, 1, `BOS: zárás a láb alja (${f2(a.p)}) alatt`);
    }
    if (!b.hi && a.hi) {        // eső láb → visszapattanás: short-zóna
      const r = (B[i].h - b.p) / R; if (r >= 0.5 && r <= 0.786) put(i, -1, "fib", `${f2(r)} (${f2(b.p + 0.5 * R)}–${f2(b.p + 0.786 * R)})`);
      if (B[i].c > a.p) contra(i, -1, `BOS: zárás a láb teteje (${f2(a.p)}) fölött`);
    }
  }
  // 7) likviditás kisöprése: egyenlő aljak / csúcsok (≥ 2 db 5 gyertyás pivot 0,15 ATR-en belül), kanóccal alá / fölé, zárás vissza
  const pools = [];
  for (let i = 10; i < N; i++) {
    const j = i - 5, a = A[i] || 0;   // az i. gyertyán erősödik meg a j. pivot
    if (j >= 5) for (const hi of [true, false]) {
      let ok = true; for (let k = j - 5; k <= j + 5 && ok; k++) if (k !== j && (hi ? B[k].h >= B[j].h : B[k].l <= B[j].l)) ok = false;
      if (!ok) continue; const p = hi ? B[j].h : B[j].l, g = pools.find(x => x.hi === hi && Math.abs(x.p - p) <= 0.15 * a);
      if (g) { g.n++; g.p = hi ? Math.max(g.p, p) : Math.min(g.p, p); } else pools.push({ hi, p, n: 1, at: j });
    }
    for (let q = pools.length - 1; q >= 0; q--) { const g = pools[q];
      if (i - g.at > 600) { pools.splice(q, 1); continue; }
      if (g.hi ? B[i].h > g.p + 0.05 * a : B[i].l < g.p - 0.05 * a) {
        if (g.n >= 2 && (g.hi ? B[i].c < g.p : B[i].c > g.p)) put(i, g.hi ? -1 : 1, "likviditás", `${g.hi ? "EQH" : "EQL"} ${f2(g.p)} kisöpörve (${g.n}×)`);
        pools.splice(q, 1); } }
  }
  return { B, A, S, X, N };
}

// a kombó az i. gyertyán, d irányban: az utolsó W gyertya jelei kategóriánként (+ az élő jelek, ha vannak)
export function wyComboAt(scan, i, d, W = 5, live = {}) {
  const k = d > 0 ? 0 : 1, have = {}, contra = [];
  for (let j = Math.max(0, i - W + 1); j <= i; j++) {
    for (const s of scan.S[k][j] || []) if (!have[s.k]) have[s.k] = s.txt;
    for (const c of scan.X[k][j] || []) if (!contra.includes(c)) contra.push(c);
  }
  for (const c of LIVE_CATS) if (live[c] && live[c][k]) have[c] = live[c][k];
  const cats = CATS.concat(LIVE_CATS.filter(c => live[c] !== undefined));
  return { d, have, contra, score: Object.keys(have).length, of: cats.length, cats };
}

// élő jelek a ctx-ből: Gann-időablak, kisebb idősíkú Wyckoff-séma, order flow (ha az app átadja)
function liveSignals(ctx, opts) {
  const L = {};
  if (ctx && ctx.gannNow) { const g = ctx.gannNow.w > 0 ? `időablak (súly ${ctx.gannNow.w})` : null; L["Gann"] = [g, g]; }
  // kisebb idősíkú séma: a legkisebb idősík (a chart idősíkja) mini-(re)akkumulációja / (re)disztribúciója – akkor számít, ha egy
  //  NAGYOBB idősík ugyanabba az irányba vár eseményt (aljat / csúcsot); „minta a mintában”
  if (ctx && ctx.wysem && ctx.wysem.per && ctx.wysem.per.length > 1) {
    const [lo, ...hi] = ctx.wysem.per, g = lo.best.grp, r = [null, null];
    for (const [k, want, re] of [[0, "L", /akkumul/], [1, "H", /disztrib/]]) { const up = hi.find(m => m.proj && m.proj.k === want);
      if (up && re.test(g)) r[k] = `${lo.best.tf} ${g} (${lo.best.at}) a ${up.best.tf} várt ${up.proj.e} előtt`; }
    L["kisebb TF Wyckoff"] = r;
  }
  if (opts.ofSig) { const r = [null, null]; for (const s of opts.ofSig) { const k = s.dir > 0 ? 0 : 1; if (!r[k]) r[k] = s.k; } L["order flow"] = r; }
  return L;
}

// rajzréteg: a várt Wyckoff-esemény(ek)hez a kombó – mi áll már össze, mi hiányzik, van-e ellenjel
export function wyComboLayer(bars, barSec, ctx, opts = {}) {
  const scan = wyComboScan(bars, barSec); if (scan.N < 60) return { items: [], res: null };
  const i = scan.N - 1, b = scan.B[i], live = liveSignals(ctx, opts);
  const per = (ctx && ctx.wysem && ctx.wysem.per) || [];
  const res = [];
  for (const d of [1, -1]) {
    const c = wyComboAt(scan, i, d, opts.W || 5, live);
    const exp = per.filter(m => m.proj && (d > 0 ? m.proj.k === "L" : m.proj.k === "H")).map(m => `${m.best.tf} ${m.proj.e} ~${f2(m.proj.p)}`);
    res.push({ ...c, exp });
  }
  const items = [];
  for (const c of res) {
    if (!c.exp.length && c.score < 3) continue;   // ha nincs ilyen várt esemény, csak az erős kombót írja ki
    const col = c.d > 0 ? "#2E7D32" : "#C62828";
    const lines = c.cats.map(k => `${c.have[k] ? "✓" : "–"} ${k}${c.have[k] ? ": " + c.have[k] : ""}`);
    const lvl = c.score >= 5 ? "erős kombó" : c.score >= 3 ? "közepes" : "gyenge";
    const head = `Wyckoff-jelkombó ${c.d > 0 ? "(alj / long)" : "(tető / short)"}${c.exp.length ? " · várt: " + c.exp.join(", ") : ""} → ${c.score}/${c.of}, ${lvl}`;
    items.push({ type: "label", t: b.t, p: c.d > 0 ? b.l : b.h, text: [head, ...lines, ...(c.contra.length ? ["⚠ ellenjel: " + c.contra.join("; ") + " – ez már másik forgatókönyv"] : [])].join("\n"),
      color: col, size: 10, align: "left", vAlign: c.d > 0 ? "below" : "above" });
  }
  return { items, res };
}
