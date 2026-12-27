// kardinális szintek a körben DCA-hoz: 4h / 1D / 1W rések, OB-k, FVG-k, csak LEZÁRT gyertyákból; pont = a 0,8 %-on belül egybeeső fajták súlya
import { computeGaps, atr, GAP_DEFAULTS } from "./engine/gaps.js";
import { orderBlocks, volumaticFvg } from "./engine/struct.js";
import { volumaticOB } from "./engine/vob.js";
export function kardSzintek(D4, DD, now) { const A = D4.filter(b => b.t + 144e5 <= now).slice(-500), B = DD.filter(b => b.t + 864e5 <= now).slice(-250); if (A.length < 60) return []; const px = A[A.length - 1].c, C = [];
  const add = (d, p, w, k) => { if (p > 0 && d * (px - p) > -0.02 * px && d * (px - p) < 0.45 * px) C.push({ d, p, w, k }); };
  for (const [X, s, w, n] of [[A, 14400, 1, "4h"], [B, 86400, 2, "1D"]]) { if (X.length < 20) continue;
    for (const g of computeGaps(X, s, atr(X), { ...GAP_DEFAULTS, max: 1e9 })) if ((g.top - g.bot) / g.top > 0.0005) add(g.bull ? 1 : -1, g.bull ? g.top : g.bot, w, "rés " + n);
    const ob = orderBlocks(X); for (const o of ob.bulls || []) add(1, o.top, w, "OB " + n); for (const o of ob.bears || []) add(-1, o.bot, w, "OB " + n);
    for (const f of volumaticFvg(X)) add(f.bull ? 1 : -1, f.bull ? f.top : f.bot, w, "FVG " + n); }
  if (B.length >= 20) for (const [W, w, n] of [[864e5, 2, "1D"], [6048e5, 3, "1W"]]) for (const o of volumaticOB(B, W)) if (o.dead == null && o.known <= now) add(o.bull ? 1 : -1, o.bull ? o.top : o.bot, w, "vOB " + n);
  return C.map(c => { const S = new Map(); for (const q of C) if (q.d === c.d && Math.abs(q.p / c.p - 1) < 0.008) S.set(q.k, Math.max(S.get(q.k) || 0, q.w)); return { d: c.d, p: +c.p.toFixed(3), s: [...S.values()].reduce((a, b) => a + b, 0), k: [...S.keys()].join("+") }; }); }
