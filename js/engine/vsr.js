// Volumatic S/R szintek (BigBeluga „Volumatic S/R Levels” mintájára; Zsófi, 2026-12-14 – a szintadó indikátorok méréséből a legerősebb):
//  ahol a normált gyertyatest ((test − 200-as átlag) / 200-as szórás) és a normált előjeles volumen egyszerre > 2,4 (vagy < −2,4),
//  ott szint a test közepén ((nyitó + záró) / 2). A legutóbbi 10 szint látszik, a gyertyától jobbra a mostani gyertyáig.
//  Mérés (HYPE 2 év, 15m, teszt: /home/claude/meres/lvl.py): az első érintés után 62–64 %-ban visszapattan (véletlen szintek: 54–55 %),
//  mindkét évben és a tükrözött piacon is. A rendszerben kísérletként: V.vsrTp (TP-jelölt), V.vsrDca (DCA1-igazítás) – js/sb.js.
export function vsrLevels(bars, K = 2.4, N = 200) {
  const n = bars.length, out = [];
  const nrm = a => { const o = new Array(n).fill(NaN); for (let i = N - 1; i < n; i++) { let m = 0; for (let q = i - N + 1; q <= i; q++) m += a[q]; m /= N;
    let v = 0; for (let q = i - N + 1; q <= i; q++) v += (a[q] - m) ** 2; o[i] = (a[i] - m) / (Math.sqrt(v / N) || Infinity); } return o; };
  const nb = nrm(bars.map(x => x.c - x.o)), nv = nrm(bars.map(x => (x.c > x.o ? x.v : -x.v) || 0));
  for (let i = 0; i < n; i++) { if (bars[i].done === false) continue;
    if ((nb[i] > K && nv[i] > K) || (nb[i] < -K && nv[i] < -K)) out.push({ i, p: (bars[i].o + bars[i].c) / 2, up: nb[i] > 0 }); }
  return out;
}
export function vsrLayer(bars, keep = 10) {
  const L = vsrLevels(bars).slice(-keep), tEnd = bars[bars.length - 1].t, items = [];
  for (const s of L) {
    // (2026-12-31) a mért 62–64 % csak az ELSŐ érintésre igaz: kiírja, hogy volt-e már (a születése után legalább 0,3 %-ra eltávolodott, és visszaért)
    let el = false, volt = 0; for (let i = s.i + 1; i < bars.length; i++) { const x = bars[i], be = x.l <= s.p && x.h >= s.p; if (el && be) { volt++; el = false; } else if (!be && Math.min(Math.abs(x.h - s.p), Math.abs(x.l - s.p)) > s.p * 0.003) el = true; }
    const col = s.up ? "#00E677" : "#F18A45";
    items.push({ type: "line", t1: bars[s.i].t, p1: s.p, t2: tEnd, p2: s.p, color: col, width: volt ? 1 : 2 });
    items.push({ type: "label", t: tEnd, p: s.p, text: "VSR " + s.p.toFixed(3) + (volt ? ` · ${volt}× érintve` : " · friss"), color: col, size: 10, align: "left", vAlign: "center" });
  }
  return items;
}
