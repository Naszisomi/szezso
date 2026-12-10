// OB · BB · FVG – gyertyatörzs szerint (Zsófi, 2026-12-10: „Én törzsnél szoktam nyitni, zárni.” – „az ob teteje mindig a
//  gyertyatörzs teteje az adott timeframe-en”). Szakirodalom (ICT / SMC; TradingView ICT Order Block, LuxAlgo Library, TMGM,
//  NinjaTrader, FxPro, IQ Option): a zóna törzstől törzsig a pontos belépő, kanóctól kanócig az érvénytelenítés (stop); a törzs
//  50 %-a a „mean threshold” (OB), az FVG közepe a „consequent encroachment” (CE).
//  • OB: az utolsó ellenirányú gyertya egy erős elmozdulás (törzs ≥ cfg.disp × ATR) előtt, ha 3 gyertyán belül szerkezettörés
//    (záró a megelőző 10 gyertya csúcsa fölött / alja alatt) követi. Bikás OB: törzs-alja … törzs-teteje (a teteje fogja meg a
//    lefelé jövő árat); medvés OB: tükrözve (az alja fogja meg a felfelé jövőt).
//  • BB (breaker block) / MB (mitigation block): ha egy OB-n TÖRZZSEL átzár az ár (zárás a törzs túloldalán), a zóna szerepet
//    cserél. BB, ha előtte likviditás-söprés volt (az OB után az ár túllépett a megelőző csúcson / aljon), különben MB.
//  • FVG: háromgyertyás rés. Törzs szerinti (az 1. és a 3. gyertya törzse nem fed át) – kitöltött doboz; ha a kanócok sem
//    fednek át, a kanóc szerinti rés szaggatott vonallal. Érvénytelen, ha zárás a túlsó szélén túl.
//  Csak megjelenítés (a kereskedést nem befolyásolja); mérés előtt.
import { atr } from "./gaps.js";

const bt = b => Math.max(b.o, b.c), bb = b => Math.min(b.o, b.c);

export function obbbScan(bars, cfg = {}) {
  const B = bars.filter(b => b.done !== false), N = B.length, A = atr(B, 14), DISP = cfg.disp ?? 1.2, MINF = cfg.minFvg ?? 0.15;
  const ob = [], fvg = [];
  for (let j = 12; j < N; j++) {
    const b = B[j], a = A[j] || (b.h - b.l), body = Math.abs(b.c - b.o);
    // OB: elmozdulás a j. gyertyán
    if (body >= DISP * a) { const d = b.c > b.o ? 1 : -1;
      let k = -1; for (let q = j - 1; q >= Math.max(0, j - 5); q--) { const x = B[q]; if (d > 0 ? x.c < x.o : x.c > x.o) { k = q; break; } }
      if (k > 10 && !ob.some(o => o.k === k)) { let ext = d > 0 ? -Infinity : Infinity; for (let q = k - 10; q < k; q++) ext = d > 0 ? Math.max(ext, B[q].h) : Math.min(ext, B[q].l);
        let bos = -1; for (let q = j; q <= Math.min(N - 1, j + 3); q++) if (d > 0 ? B[q].c > ext : B[q].c < ext) { bos = q; break; }
        if (bos >= 0) { const x = B[k]; ob.push({ k, t: x.t, dir: d, top: bt(x), bot: bb(x), wTop: x.h, wBot: x.l, known: B[bos].t, kn: bos, ext, swept: false, dead: null, flip: null }); } } }
    // FVG (az 1–2–3 gyertya: j-2, j-1, j)
    const c1 = B[j - 2], c3 = b;
    for (const d of [1, -1]) {
      const lo = d > 0 ? bt(c1) : bt(c3), hi = d > 0 ? bb(c3) : bb(c1);
      if (hi - lo >= MINF * a && (d > 0 ? B[j - 1].c > B[j - 1].o : B[j - 1].c < B[j - 1].o)) {
        const wLo = d > 0 ? c1.h : c3.h, wHi = d > 0 ? c3.l : c1.l;
        fvg.push({ k: j - 1, t: B[j - 1].t, dir: d, top: hi, bot: lo, wick: wHi > wLo ? { top: wHi, bot: wLo } : null, known: b.t, kn: j, dead: null }); } }
    // életciklus: OB → söprés / letörés (BB, MB); FVG érvénytelenítése
    for (const o of ob) { if (o.dead != null || j <= o.kn) continue;
      if (!o.flip) { if (o.dir > 0 ? b.h > o.ext : b.l < o.ext) o.swept = true;
        if (o.dir > 0 ? b.c < o.bot : b.c > o.top) o.flip = { t: b.t, j, kind: o.swept ? "BB" : "MB" }; }
      else if (j > o.flip.j && (o.dir > 0 ? b.c > o.top : b.c < o.bot)) o.dead = b.t; }   // a BB/MB-t a túloldali törzs-zárás érvényteleníti
    for (const f of fvg) { if (f.dead != null || j <= f.kn) continue; if (f.dir > 0 ? b.c < f.bot : b.c > f.top) f.dead = b.t; }
  }
  return { ob, fvg, B };
}

export function obbbLayer(bars, keep = 4) {
  const items = []; const { ob, fvg, B } = obbbScan(bars); if (B.length < 20) return items;
  const lastT = B[B.length - 1].t, endT = lastT + (lastT - B[Math.max(0, B.length - 9)].t), px = B[B.length - 1].c;
  const near = L => L.filter(o => o.dead == null).sort((x, y) => Math.abs((x.top + x.bot) / 2 - px) - Math.abs((y.top + y.bot) / 2 - px)).slice(0, keep);
  const G = "#089981", R = "#F23645";
  const zone = (o, t1, col, txt) => {
    items.push({ type: "box", t1, t2: endT, p1: o.bot, p2: o.top, bg: col + "1c", border: col, borderWidth: 1 });
    const mid = (o.top + o.bot) / 2; items.push({ type: "line", t1, p1: mid, t2: endT, p2: mid, color: col, width: 1, style: "dotted" });
    items.push({ type: "label", t: endT, p: mid, text: txt, color: col, size: 10, align: "left", vAlign: "middle" }); };
  // élő OB-k (még nem törtek le)
  for (const o of near(ob.filter(o => !o.flip))) { const col = o.dir > 0 ? G : R;
    zone(o, o.t, col, `OB ${o.dir > 0 ? "bika" : "medve"} · törzs ${o.bot.toFixed(3)}–${o.top.toFixed(3)} · 50 % ${((o.top + o.bot) / 2).toFixed(3)}`);
    for (const p of [o.dir > 0 ? o.wBot : o.wTop]) items.push({ type: "line", t1: o.t, p1: p, t2: endT, p2: p, color: col, width: 1, style: "dashed" }); }
  // BB / MB: a letört OB fordított szerepben
  for (const o of near(ob.filter(o => o.flip))) { const col = o.dir > 0 ? R : G;
    zone(o, o.flip.t, col, `${o.flip.kind} ${o.dir > 0 ? "medve" : "bika"} · törzs ${o.bot.toFixed(3)}–${o.top.toFixed(3)}`); }
  // FVG
  for (const f of near(fvg)) { const col = f.dir > 0 ? G : R;
    zone(f, f.t, col, `FVG ${f.dir > 0 ? "bika" : "medve"} (törzs) · CE ${((f.top + f.bot) / 2).toFixed(3)}`);
    if (f.wick) for (const p of [f.wick.top, f.wick.bot]) items.push({ type: "line", t1: f.t, p1: p, t2: endT, p2: p, color: col, width: 1, style: "dashed" }); }
  return items;
}
