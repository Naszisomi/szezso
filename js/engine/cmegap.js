// CME gap (Zsófi Pine scriptje alapján: „Gap Revisitation Lines / CME Gap Tracker”, 2026-12-03). A Pine a CME-gyertyák
// időrésénél (ülésszünet) a szünet előtti záróárat jelöli meg szintként, és addig húzza, amíg egy későbbi gyertya el nem éri
// (low ≤ szint ≤ high); a színe a kitöltésig eltelt időt mutatja (1 nap … > 6 hónap), a táblázat a kitöltési arányokat.
// Nálunk az OKX gyertyák folyamatosak (nincs időrés), ezért a CME Bitcoin-határidős ülésrendjét alkalmazzuk: napi szünet
// 16:00–17:00 CT (17:00–18:00 NY), hétvége péntek 16:00 CT – vasárnap 17:00 CT. Szint = a szünet előtti utolsó gyertya záróára;
// rés, ha az újranyitó gyertya nyitóára ettől eltér; kitöltés csak ülésidőben számít (a Pine is csak a CME-gyertyákat látja).
// Közelítés: az OKX ára nem azonos a CME határidős árával (bázis), a szintek ezért kissé eltérhetnek a TradingView-on látottaktól.
const DAYS = [1, 2, 7, 14, 30, 60, 180], LABELS = ["1 nap", "2 nap", "1 hét", "2 hét", "1 hónap", "2 hónap", "6 hónap", "> 6 hónap"];
const COLS = ["#FF6600", "#FFEE00", "#B3FF00", "#00FFBF", "#00A2FF", "#0059FF", "#5900FF", "#808080"];
const cat = d => { for (let j = 0; j < DAYS.length; j++) if (d <= DAYS[j]) return j; return 7; };
export function cmeGaps(bars, ny, tol = 0) {
  const inS = i => { const m = ny.min[i], wd = ny.wd[i]; return !((m >= 1020 && m < 1080) || wd === 6 || (wd === 5 && m >= 1020) || (wd === 0 && m < 1080)); };
  const gaps = []; let last = -1, wasOut = false;
  for (let i = 0; i < bars.length; i++) { const s = inS(i);
    if (!s) { wasOut = true; continue; }
    const b = bars[i];
    if (wasOut && last >= 0 && Math.abs(b.o - bars[last].c) > tol) gaps.push({ lvl: bars[last].c, t0: bars[last].t, tRes: b.t, fill: null });
    wasOut = false; last = i;
    for (const g of gaps) if (g.fill == null && b.t > g.tRes - 1 && b.l <= g.lvl && b.h >= g.lvl) g.fill = b.t;
  }
  const now = bars.length ? bars[bars.length - 1].t : 0;
  for (const g of gaps) { g.days = ((g.fill ?? now) - g.tRes) / 86400000; g.cat = cat(g.days); }
  const n = gaps.length, cnt = new Array(8).fill(0); for (const g of gaps) if (g.fill != null) cnt[g.cat]++;
  return { gaps, stats: cnt.map((c, j) => ({ label: LABELS[j], pct: n ? c / n * 100 : 0 })), open: gaps.filter(g => g.fill == null) };
}
export function cmeLayer(bars, ny, keep = 60) {
  const items = []; if (bars.length < 50) return items;
  const r = cmeGaps(bars, ny), lastT = bars[bars.length - 1].t, px = bars[bars.length - 1].c;
  for (const g of r.gaps.slice(-keep)) { const act = g.fill == null, col = COLS[g.cat];
    items.push({ type: "line", t1: g.t0, p1: g.lvl, t2: g.fill ?? lastT, p2: g.lvl, color: col, width: act ? 3 : 1, style: act ? "dotted" : "solid" }); }
  for (const g of r.open.slice(-6)) items.push({ type: "label", t: lastT, p: g.lvl, text: `CME gap ${g.lvl.toFixed(g.lvl > 1000 ? 0 : 3)} (${Math.round(g.days)} napja nyitott, ${g.lvl > px ? "fölötte" : "alatta"})`, color: COLS[g.cat], size: 10, align: "left", vAlign: "middle" });
  let cum = 0; const txt = r.stats.map(s => { cum += s.pct; return `${s.label}: ${s.pct.toFixed(1)} % (össz. ${cum.toFixed(1)} %)`; }).join(" · ");
  items.push({ type: "label", t: lastT, p: Math.max(...bars.slice(-200).map(b => b.h)), text: `CME gap kitöltés (${r.gaps.length} rés, a CME ülésrendje szerint, OKX áron): ${txt}`, color: "#B2B5BE", size: 10, align: "right", vAlign: "above" });
  return items;
}
