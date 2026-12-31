// Volumatic order block (BigBeluga „Volumatic Order Blocks” mintájára, Zsófi kérésére, 2026-12-03): 1W és 1D blokkok a napi
// gyertyákból. Bika blokk: két gyertyával korábbi gyertya csúcsa a mostani alja alatt (rés felfelé, > 0,5 %), a blokk a csúcstól
// 1 ATR-rel lefelé; medve blokk tükrözve. A blokkon belüli volumen (napi gyertyák tipikus ára szerint): a delta (bika − medve
// gyertyák volumene) és a legnagyobb volumenű ár (POC). Érvénytelen, ha azóta egy lezárt gyertya teljesen túlment rajta.
// A szimuláció (sb.js, V.crashDca) ugyanezt a heti blokkot használja; ez a chart-réteg.
const DAY = 86400000, WEEK = 7 * DAY;
function bucket(daily, W) {
  const out = [];
  for (const x of daily) { const k = W === WEEK ? Math.floor((x.t + 3 * DAY) / WEEK) * WEEK - 3 * DAY : x.t, y = out[out.length - 1];
    if (!y || y.t !== k) out.push({ t: k, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v || 0, src: [x] }); else { y.h = Math.max(y.h, x.h); y.l = Math.min(y.l, x.l); y.c = x.c; y.v += x.v || 0; y.src.push(x); } }
  let a = 0; out.forEach((y, k) => { const p = out[k - 1] || y, tr = Math.max(y.h - y.l, Math.abs(y.h - p.c), Math.abs(y.l - p.c)); a = k < 14 ? (a * k + tr) / (k + 1) : (a * 13 + tr) / 14; y.atr = a; });
  return out;
}
export function volumaticOB(daily, W) {
  const B = bucket(daily.filter(x => x.done !== false), W), blocks = [], now = daily.length ? daily[daily.length - 1].t : 0;
  for (let k = 4; k < B.length; k++) {
    const b0 = B[k], b1 = B[k - 1], b2 = B[k - 2];
    const mk = (bull, top, bot) => { const src = [...b2.src, ...b1.src, ...b0.src], bin = Math.max(0.01, top * 0.001), prof = new Map(); let dl = 0, vol = 0;
      for (const x of src) { const tp = (x.h + x.l + x.c) / 3; if (tp < bot || tp > top) continue; const v = x.v || 0, key = Math.round(tp / bin); prof.set(key, (prof.get(key) || 0) + v); vol += v; dl += x.c >= x.o ? v : -v; }
      let pk = null, pv = -1; for (const [kk, v] of prof) if (v > pv) { pv = v; pk = kk; }
      blocks.push({ bull, top, bot, poc: pk != null ? pk * bin : (top + bot) / 2, delta: vol ? dl / vol : 0, vol, from: b2.t, known: b0.t + W, k, dead: null }); };
    if (b2.h < b0.l && b2.h < b1.h && b2.l < b0.l && (b0.l - b2.h) / b0.l > 0.005) mk(true, b2.h, b2.h - b0.atr);
    if (b2.l > b0.h && b2.l > b1.l && b2.h > b0.h && (b2.l - b0.h) / b2.l > 0.005) mk(false, b2.l + b0.atr, b2.l);
  }
  for (const o of blocks) for (let k = o.k + 1; k < B.length; k++) { const y = B[k]; if (y.t + W > now + DAY) break; if (o.bull ? y.h < o.bot : y.l > o.top) { o.dead = y.t + W; break; } }
  return blocks;
}
export function vobLayer(bars, daily, keep = 4) {
  const items = []; if (!bars.length || !daily || daily.length < 30) return items;
  const lastT = bars[bars.length - 1].t, endT = lastT + (lastT - bars[Math.max(0, bars.length - 9)].t), px = bars[bars.length - 1].c;
  for (const [W, nm] of [[WEEK, "1W"], [DAY, "1D"]]) {
    const alive = volumaticOB(daily, W).filter(o => o.dead == null).sort((a, b) => Math.abs((a.top + a.bot) / 2 - px) - Math.abs((b.top + b.bot) / 2 - px)).slice(0, keep);
    for (const o of alive) { const col = o.bull ? "#089981" : "#F23645", t1 = Math.max(o.from, bars[0].t);
      items.push({ type: "box", t1, t2: endT, p1: o.bot, p2: o.top, bg: col + (nm === "1W" ? "22" : "14"), border: col, borderWidth: nm === "1W" ? 1.5 : 1 });
      items.push({ type: "line", t1, p1: o.poc, t2: endT, p2: o.poc, color: col, width: 1, style: "dashed" });
      const ert = bars.some(b => b.t >= o.known && (o.bull ? b.l <= o.top : b.h >= o.bot));   // (2026-12-31) a születése óta visszaért-e (a betöltött gyertyákon)
      items.push({ type: "label", t: endT, p: o.poc, text: `VOB ${nm} ${o.bull ? "bika" : "medve"} · ${ert ? "beleért" : "friss"} · POC ${o.poc.toFixed(2)} · delta ${o.delta >= 0 ? "+" : ""}${Math.round(o.delta * 100)} %`, color: col, size: 10, align: "left", vAlign: "middle" }); }
  }
  return items;
}
