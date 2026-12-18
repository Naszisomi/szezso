// Hegyzóna + RSI-KDJ jel (Zsófi, 2026-12-18 14:06–14:33): ugyanaz a döntés, mint a stratégia V.hegyRk ága (js/sb.js rkStep), külön,
//  gyorsan számolható formában – a robot gyors ága ezzel nyit a 15m zárás után azonnal (a nagy számolás előtt), a stratégia pedig utána
//  ugyanezt a kört a sajátjának tekinti. A nyílhegy-találat (±0,5 %) és a „rajzolás idejétől él” szabály a js/plans.js-sel egyezik.
import { rsi, kdj } from "./osc.js";
export const kt = x => x.at ?? x.fin ?? Math.max(...x.pts.map(q => q.t));
export const arrowsOf = all => (all || []).filter(x => x && x.pts && x.pts.length >= 2 && (x.type === "arrow" || x.type === "path")).map(x => ({ ...x, fin: kt(x) }));
// a nyíl hegyét (±0,5 %) mikor érte el az ár először a rajzolás után (5m gyertyákból; a chart által jelölt hitAt is számít)
export function zHitOf(a, bars5) { const P = a.pts, q = P[P.length - 1], pr = P[P.length - 2], dr = Math.sign(q.p - pr.p); let h = a.hitAt ?? Infinity;
  if (dr) { const from = a.at ?? a.fin ?? P[0].t; for (const b of bars5 || []) { if (b.t + 1 < from || b.done === false || b.t >= h) continue; if (dr > 0 ? b.h >= q.p * 0.995 : b.l <= q.p * 1.005) { h = b.t; break; } } }
  return h; }
// azok a nyilak, amelyek hegyét az ár t előtt legfeljebb 4 órával érte el (a nyíl élete alatt)
export function zoneAt(arrows, t, zHit) { const out = []; for (const a of arrows) { const q = a.pts[a.pts.length - 1], p0 = a.pts[0]; if (kt(a) > t || q.p === p0.p) continue;
    const h = zHit(a); if (!(h <= t && t <= h + 4 * 3600000) || h > Math.max(...a.pts.map(z => z.t)) + 86400000) continue;
    out.push({ id: a.id, dir: q.p > p0.p ? 1 : -1, tip: q.p, o: p0.p, hit: h }); } return out; }
// a T-kor zárult 15m gyertyán: long (lefelé mutató nyíl hegyénél, RSI < 30 és J < 15) vagy short (felfelé mutató nyíl hegyénél, RSI > 70 és J > 85)
//  b15: lezárt 15m gyertyák {t,o,h,l,c} időrendben; bars5: lezárt 5m gyertyák; used: a stratégia által már felhasznált nyilak azonosítói
export function hegyJel({ drawings, bars5, b15, T, used }) {
  const k = b15.length - 1; if (k < 30 || b15[k].t !== T - 900000) return null;
  const R = rsi(b15.map(x => x.c)), J = kdj(b15).J, c = b15[k].c, arrows = arrowsOf(drawings), ZH = new Map(), zh = a => { if (!ZH.has(a)) ZH.set(a, zHitOf(a, bars5)); return ZH.get(a); };
  for (const dir of [1, -1]) {
    if (!(dir > 0 ? R[k] < 30 && J[k] < 15 : R[k] > 70 && J[k] > 85)) continue;
    const hz = zoneAt(arrows, T, zh).find(a => a.dir === -dir && !(used && used.has(a.id)) && (dir < 0 ? c >= a.tip * 0.995 : c <= a.tip * 1.005));
    if (hz) return { dir, id: hz.id, tip: hz.tip, close: c, rsi: R[k], j: J[k] };
  }
  return null;
}
