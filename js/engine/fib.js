// AUTO FIB EVO (© Alpha_Wizard, MPL 2.0) – a chart-idősíkos swing-motor átirata:
//  megerősített pivotok (pivLen mindkét oldalon), A→B láb ≥ minLegAtr × ATR, automatikus irány,
//  C pont, retracement / extension szintek, golden pocket (0.618–0.65), OTE (0.62–0.79), ABC-vetítés,
//  élő retracement és zóna. Hozzá a Gann-doboz és -legyező ugyanabból a lábból.
import { atr } from "./gaps.js";
import { rgba } from "../draw.js";

export const FIB_DEFAULTS = { pivLen: 20, minLegAtr: 2.0, extendR: 30,
  ret: [0, 0.236, 0.382, 0.5, 0.618, 0.65, 0.705, 0.786, 1], ext: [1.272, 1.618, 2.0, 2.618],
  bull: "#6FAF9F", bear: "#B66A76", gold: "#C6A15B", gold2: "#A9884F", accent: "#7892AA", soft: "#667281" };

function pivots(bars, len) {
  const N = bars.length, ph = new Array(N).fill(null), pl = new Array(N).fill(null);
  for (let i = len; i < N - len; i++) {
    let isH = true, isL = true;
    for (let j = i - len; j <= i + len; j++) {
      if (j === i) continue;
      if (j < i ? bars[j].h >= bars[i].h : bars[j].h > bars[i].h) isH = false;
      if (j < i ? bars[j].l <= bars[i].l : bars[j].l < bars[i].l) isL = false;
      if (!isH && !isL) break;
    }
    if (isH) ph[i + len] = i;          // a megerősítés gyertyáján ismert
    if (isL) pl[i + len] = i;
  }
  return { ph, pl };
}

export function autoFib(bars, cfg = FIB_DEFAULTS) {
  const N = bars.length;
  if (N < cfg.pivLen * 2 + 20) return null;
  const a14 = atr(bars, 14), { ph, pl } = pivots(bars, cfg.pivLen);
  let lastPH = null, lastPL = null, leg = null;
  // (2026-12-31) cfg.szelso: a láb két vége a valódi szélső – A óta a legmélyebb alj / legmagasabb csúcs marad B, egy magasabban lévő második alj nem veszi át (Zsófi Fibjei is a szélsőktől indulnak: 63,471 → 71,7125)
  const kihagy = (d, p) => cfg.szelso && leg && leg.dir === d && (d > 0 ? p < leg.b.p && lastPL.p >= leg.a.p : p > leg.b.p && lastPH.p <= leg.a.p);
  for (let i = 0; i < N; i++) {
    if (!bars[i].done) break;
    const hNew = ph[i] !== null, lNew = pl[i] !== null;
    if (hNew) lastPH = { i: ph[i], p: bars[ph[i]].h, atr: a14[ph[i]] };
    if (lNew) lastPL = { i: pl[i], p: bars[pl[i]].l, atr: a14[pl[i]] };
    if (hNew && lastPL && lastPH.i > lastPL.i && !isNaN(lastPH.atr) && lastPH.p - lastPL.p >= cfg.minLegAtr * lastPH.atr && !kihagy(1, lastPH.p))
      leg = { a: lastPL, b: lastPH, dir: 1, c: null };
    if (lNew && lastPH && lastPL.i > lastPH.i && !isNaN(lastPL.atr) && lastPH.p - lastPL.p >= cfg.minLegAtr * lastPL.atr && !kihagy(-1, lastPL.p))
      leg = { a: lastPH, b: lastPL, dir: -1, c: null };
    if (leg) {
      if (leg.dir === 1 && lNew && pl[i] > leg.b.i) leg.c = { i: pl[i], p: bars[pl[i]].l };
      if (leg.dir === -1 && hNew && ph[i] > leg.b.i) leg.c = { i: ph[i], p: bars[ph[i]].h };
    }
  }
  if (!leg) return null;
  // cfg.elo: ha az ár már a láb KEZDETÉN is túlment, a láb befejeződött – az új láb B-től az azóta elért szélsőig fut (még alakul, minden új szélsővel nyúlik)
  if (cfg.elo) { const d = leg.dir; let m = leg.b.i; for (let i = leg.b.i + 1; i < N; i++) if (d > 0 ? bars[i].l < bars[m].l || m === leg.b.i : bars[i].h > bars[m].h || m === leg.b.i) m = i;
    const p = d > 0 ? bars[m].l : bars[m].h; if (m > leg.b.i && (d > 0 ? p < leg.a.p : p > leg.a.p)) leg = { a: leg.b, b: { i: m, p, atr: a14[m] }, dir: -d, c: null, elo: true }; }
  const A = leg.a.p, B = leg.b.p, retr = r => B - (B - A) * r, extd = e => A + (B - A) * e;
  const close = bars[N - 1].c, live = (B - close) / (B - A);
  const zone = live < 0 ? "EXTENSION" : live < 0.382 ? "SEKÉLY" : live < 0.485 ? "KÖZÉP" : live <= 0.515 ? "EGYENSÚLY"
    : live >= 0.618 && live <= 0.65 ? "GOLDEN POCKET" : live >= 0.62 && live <= 0.79 ? "OTE" : live < 1 ? "MÉLY" : "TELJES";
  const levels = cfg.ret.map(r => ({ r, p: retr(r), kind: "ret" })).concat(cfg.ext.map(e => ({ r: e, p: extd(e), kind: "ext" })));
  const mag = Math.abs(B - A), sgn = leg.dir;
  const abc = leg.c ? [{ r: 1, p: leg.c.p + sgn * mag }, { r: 1.618, p: leg.c.p + sgn * mag * 1.618 }] : [];
  return { leg, A, B, levels, pocket: [retr(0.618), retr(0.65)], ote: [retr(0.62), retr(0.79)], eq: retr(0.5),
    abc, live, zone, premium: leg.dir === 1 ? close > retr(0.5) : close < retr(0.5) };
}

// Gann-doboz és -legyező az A→B lábból: a doboz ár- és időszintjei (1/8-ok, 1/3-ok), a legyező szögei
// (1×1, 1×2, 2×1, 1×4, 4×1, 1×8, 8×1) az A pontból; a mai időpontra eső árszintek az igazoláshoz.
export function gann(bars, fib) {
  if (!fib) return null;
  const { a, b } = fib.leg, N = bars.length, dt = b.i - a.i, dp = b.p - a.p;
  if (dt <= 0) return null;
  const boxLv = [0, 1/8, 1/4, 1/3, 3/8, 1/2, 5/8, 2/3, 3/4, 7/8, 1].map(f => ({ f, p: a.p + dp * f }));
  const fanR = [[1, 1], [1, 2], [2, 1], [1, 4], [4, 1], [1, 8], [8, 1]];
  const now = N - 1, fan = fanR.map(([pr, ti]) => ({ name: `${pr}×${ti}`, p: a.p + dp * (pr / ti) * ((now - a.i) / dt) }));
  const timeLv = [1, 1.5, 2, 3, 4].map(m => a.i + Math.round(dt * m));   // időbeli dobozhatárok (gyertyaindex)
  return { boxLv, fan, timeLv };
}

export function fibLayer(bars, barSec, fib, cfg = FIB_DEFAULTS) {
  if (!fib) return [];
  const items = [], up = fib.leg.dir === 1, lastT = bars[bars.length - 1].t + cfg.extendR * barSec * 1000;
  const aT = bars[fib.leg.a.i].t, bT = bars[fib.leg.b.i].t;
  const col = r => [0.618, 0.65, 1.618].includes(r) ? cfg.gold : [0.5, 0.705, 1, 1.272].includes(r) ? cfg.gold2 : cfg.accent;
  const solid = r => [0.618, 1.618, 1, 0, 0.5, 0.705, 1.272].includes(r);
  items.push({ type: "line", t1: aT, p1: fib.A, t2: bT, p2: fib.B, color: rgba(up ? cfg.bull : cfg.bear, 20), width: 3 });
  items.push({ type: "label", t: aT, p: fib.A, text: "A", color: cfg.gold, size: 12, align: "center", vAlign: up ? "below" : "above", bold: true });
  items.push({ type: "label", t: bT, p: fib.B, text: "B", color: cfg.gold, size: 12, align: "center", vAlign: up ? "above" : "below", bold: true });
  items.push({ type: "box", t1: aT, p1: Math.max(...fib.pocket), t2: lastT, p2: Math.min(...fib.pocket), bg: rgba(cfg.gold, 84), border: "rgba(0,0,0,0)" });
  items.push({ type: "box", t1: aT, p1: Math.max(...fib.ote), t2: lastT, p2: Math.min(...fib.ote), bg: rgba(cfg.gold2, 93), border: rgba(cfg.gold2, 72) });
  // (2026-12-31) 1h-n a láb 1,25–1,30-szorosa az egyetlen Fib-hely, ahol két évben mindkét irányból többször fordult, mint ahányszor átment: 1,272-n 63 / 88 (2025: 70 %, 2026: 73 %; Node = Python); a többi szint 46–58 %
  if (fib.leg.elo) items.push({ type: "label", t: bT, p: fib.B, text: "alakuló láb", color: cfg.gold, size: 12, align: "left", vAlign: up ? "above" : "below" });
  if (barSec === 3600 && !fib.leg.elo) { const E = e => fib.A + (fib.B - fib.A) * e; items.push({ type: "box", t1: bT, p1: Math.max(E(1.25), E(1.3)), t2: lastT, p2: Math.min(E(1.25), E(1.3)), bg: rgba(cfg.gold, 70), border: cfg.gold, borderWidth: 1 }); items.push({ type: "label", t: bT, p: E(1.3), text: "fordulóhely: 88-ból 63 fordult", color: cfg.gold, size: 12, align: "left", vAlign: up ? "above" : "below", bold: true }); }
  const elert = l => { const f = l.kind === "ext" ? up : !up; for (let i = fib.leg.b.i + 1; i < bars.length; i++) if (f ? bars[i].h >= l.p : bars[i].l <= l.p) return true; return false; };
  for (const l of fib.levels) {
    const c = col(l.r);
    items.push({ type: "line", t1: aT, p1: l.p, t2: lastT, p2: l.p, color: rgba(c, 15), width: [0.618, 1.618, 0.5, 0.705, 1].includes(l.r) ? 2 : 1, style: solid(l.r) ? "solid" : "dashed" });
    items.push({ type: "label", t: lastT, p: l.p, text: `${l.r.toFixed(3)}${[0.618, 1.618].includes(l.r) ? " ★" : ""}  ${+l.p.toPrecision(6)}${l.r > 0 && elert(l) ? " ✓" : ""}`, color: c, size: 12, align: "left", vAlign: "above" });
  }
  if (fib.leg.c) {
    const cT = bars[fib.leg.c.i].t;
    for (const pr of fib.abc) {
      items.push({ type: "line", t1: cT, p1: fib.leg.c.p, t2: lastT, p2: pr.p, color: rgba(cfg.accent, 40), width: 1, style: pr.r === 1 ? "dotted" : "dashed" });
      items.push({ type: "label", t: lastT, p: pr.p, text: `ABC ${pr.r.toFixed(3)}  ${+pr.p.toPrecision(6)}`, color: cfg.accent, size: 12, align: "left", vAlign: "middle" });
    }
  }
  const last = bars[bars.length - 1];
  items.push({ type: "label", t: last.t + barSec * 1000, p: last.c, text: `◆ ${(fib.live * 100).toFixed(1)}% · ${fib.zone}`, color: fib.zone === "GOLDEN POCKET" ? cfg.gold : fib.zone === "OTE" ? cfg.gold2 : cfg.accent, size: 12, align: "left", vAlign: "middle", bg: "rgba(255,255,255,0.8)" });
  return items;
}

// KÉT FIB KÖZÖS PONTJA (Zsófi 12-26 07:29: „a 2 fibonacci közös pontját figyeld”; 07:32: ott a sokaság ugyanoda céloz) – az 1h, 4h, 1D láb és az élő mozdulatok (OB-ból mérve, 12-28 22:06: „Onnan lehet mérni fibet is”) szintjei; közös, ha két KÜLÖN láb szintje 0,1 %-on belül van
export function kozosFib(hist, extra = []) { const L = [], be = (A, B, n) => { if (Math.abs(A / B - 1) > 0.02 && !L.some(y => Math.abs(A / y.A - 1) < 0.004 && Math.abs(B / y.B - 1) < 0.004)) L.push({ A, B, n }); }, f = x => (+x.toPrecision(4)).toString();
  // a mozdulatok: az elmúlt 5 / 12 / 30 / 60 / 100 / 180 nap legmélyebb és legmagasabb pontja időrendben, és a 4h, 1D élő láb
  const G = hist && hist["4h"], D = hist && hist["1D"]; for (const [X, h] of [[G, 30], [G, 72], [G, 180], [G, 360], [D, 100], [D, 180]]) { if (!X || X.length < h * 0.8) continue; const W = X.slice(-h); let a = 0, b = 0; W.forEach((x, k) => { if (x.l < W[a].l) a = k; if (x.h > W[b].h) b = k; }); if (a < b) be(W[a].l, W[b].h, `${h}`); else be(W[b].h, W[a].l, `${h}`); let m = Math.max(a, b), u = m; for (let k = m; k < W.length; k++) if (a > b ? W[k].h > W[u].h || u === m : W[k].l < W[u].l || u === m) u = k; if (u > m) be(a > b ? W[a].l : W[b].h, a > b ? W[u].h : W[u].l, "u"); }
  for (const X of [G, D]) { const q = X && autoFib(X.slice(-300), { ...FIB_DEFAULTS, szelso: true, elo: true }); if (q) be(q.A, q.B, "láb"); } for (const x of extra) be(x.A, x.B, "OB");
  const R = [0, 0.382, 0.5, 0.618, 0.65, 0.786, 1], S = L.flatMap((l, k) => R.map(r => ({ k, r, l, p: l.B - (l.B - l.A) * r }))), o = [], nv = x => `${f(x.l.A)}→${f(x.l.B)} ${String(x.r).replace(".", ",")}`; for (const a of S) for (const b of S) if (a.k < b.k && !(a.r % 1 === 0 && b.r % 1 === 0) && Math.abs(a.p / b.p - 1) < 0.001) { const p = (a.p + b.p) / 2, z = o.find(z => Math.abs(z.p / p - 1) < 0.0015); if (z) z.db++; else o.push({ p, db: 2, n: `${nv(a)} = ${nv(b)}` }); } return o; }
export function kozosFibLayer(bars, barSec, hist, extra) { const n = bars.length - 1, c = bars[n].c, O = kozosFib(hist, extra).filter(z => Math.abs(z.p / c - 1) < 0.1), ki = [...O.filter(z => z.p > c).sort((a, b) => a.p - b.p).slice(0, 3), ...O.filter(z => z.p <= c).sort((a, b) => b.p - a.p).slice(0, 3)]; return ki.flatMap(z => [{ type: "line", t1: bars[Math.max(0, n - 60)].t, p1: z.p, t2: bars[n].t + 10 * barSec * 1000, p2: z.p, color: "#AD1457", width: 2, style: "dashed" }, { type: "label", t: bars[Math.max(0, n - 60)].t, p: z.p, text: `közös Fib ${(+z.p.toPrecision(5))} (${z.n})`, color: "#AD1457", size: 11, align: "left", vAlign: "above", bold: true }]); }
// NAGY LÁB (2027-01-01): az utolsó 45 nap szélsőitől. Zsófi négy saját Fibjéből három az 54,575-ös aljtól indult (12-26, 12-29), az Auto Fib viszont mindig a legutóbbi kis lábat vette. A = a két szélső közül a későbbi, B = az azóta elért másik szélső.
export function nagyLab(bars, barSec, hist, nap = 45) { const c0 = bars[bars.length - 1], H = barSec >= 14400 ? bars : (hist && (hist["4h"] || hist["1h"])) || null; if (!H) return null; const X = [...H.filter(b => b.t > c0.t - nap * 864e5), ...(H === bars ? [] : bars.filter(b => b.t > H[H.length - 1].t))]; if (X.length < 60) return null;
  let h = 0, l = 0; X.forEach((b, i) => { if (b.h > X[h].h) h = i; if (b.l < X[l].l) l = i; }); const d = l > h ? 1 : -1, a = d > 0 ? l : h; if (X.length - a < 6) return null; let b = a + 1; for (let i = a + 1; i < X.length; i++) if (d > 0 ? X[i].h > X[b].h : X[i].l < X[b].l) b = i;
  const A = d > 0 ? X[a].l : X[a].h, B = d > 0 ? X[b].h : X[b].l; if (Math.abs(B / A - 1) < 0.08) return null; return { d, A, B, tA: X[a].t, tB: X[b].t, sz: [...[0.236, 0.382, 0.5, 0.618, 0.786].map(r => ({ r, p: B - (B - A) * r })), ...[1.272, 1.618].map(r => ({ r, p: A + (B - A) * r }))] }; }
export function nagyLabLayer(bars, barSec, hist) { const q = nagyLab(bars, barSec, hist); if (!q) return []; const n = bars.length - 1, c = bars[n].c, t1 = bars[Math.max(0, n - 40)].t, t2 = bars[n].t + 10 * barSec * 1000, f = x => (+x.toPrecision(5)).toString(); return q.sz.filter(z => Math.abs(z.p / c - 1) < 0.14).flatMap(z => [{ type: "line", t1, p1: z.p, t2, p2: z.p, color: "#5D4037", width: z.r === 0.5 || z.r === 0.618 ? 2 : 1, style: "dotted" }, { type: "label", t: t1, p: z.p, text: `nagy láb ${f(q.A)}→${f(q.B)} · ${z.r} (${f(z.p)})`, color: "#5D4037", size: 10, align: "left", vAlign: "below" }]); }
// FIB-SÁVOK (2027-01-01): Zsófi 12-25 15:06-os beállítása (11594): 0,109–0,145 · 0,214–0,25 · 0,618–0,654 · 0,786–0,822, mindegyiknek a közepe is vonal; 12-23 21:36 „minden mozdulat korrekciós doboza a 0.6–0.7-es fib”; 12-27 06:05 „általában a fül a 0.382-es fib”
export const FIB_SAV = [[0.109, 0.127, 0.145], [0.214, 0.232, 0.25], [0.618, 0.636, 0.654], [0.786, 0.804, 0.822]];
export function fibSavLayer(bars, barSec, hist) { const q = nagyLab(bars, barSec, hist); if (!q) return []; const n = bars.length - 1, c = bars[n].c, t1 = bars[Math.max(0, n - 55)].t, t2 = bars[n].t + 10 * barSec * 1000, y = r => q.B - (q.B - q.A) * r, f = x => (+x.toPrecision(5)).toString(), o = []; for (const [a, k, b] of FIB_SAV) { if (Math.abs(y(k) / c - 1) > 0.14) continue; o.push({ type: "box", t1, t2, p1: y(a), p2: y(b), bg: "#C6A15B26", border: "#C6A15B", borderWidth: 0.5 }, { type: "line", t1, p1: y(k), t2, p2: y(k), color: "#A9884F", width: 1, style: "dotted" }, { type: "label", t: t1, p: y(k), text: `Fib-sáv ${a}–${b} (${f(y(b))}–${f(y(a))})`, color: "#8D6E2F", size: 11, align: "left", vAlign: "above" }); }
  if (Math.abs(y(0.65) / c - 1) < 0.14) o.push({ type: "box", t1, t2, p1: y(0.6), p2: y(0.7), bg: "rgba(0,0,0,0)", border: "#8D6E2F", borderWidth: 1.5, borderStyle: "dashed" }, { type: "label", t: t2, p: y(0.7), text: "korrekciós doboz 0,6–0,7", color: "#8D6E2F", size: 11, align: "left", vAlign: q.d > 0 ? "below" : "above" }); return o; }
