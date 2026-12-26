// A trendvonal képe: egyetlen gyertya se bökje át HAMISAN (Zsófi, 2026-12-26 01:14: „ott is át fogja bökni a gyertya teteje, mert máshol van”).
//  Nagyobb idősíkon a gyertya csúcsa / alja a nyitó időnél látszik, nem ott, ahol tényleg volt; ezért egyenes vonallal a köztes kanócok átbökhetik,
//  pedig a valóságban nem érték át. Ahol az 5 perces adat szerint az ár végig a vonal egyik oldalán maradt, ott a vonal a kanóc hegyén megy át
//  (apró töréspont). Ahol az ár TÉNYLEG áttörte a vonalat, ott az áttörés látszik. A végpontok és minden tárolt adat változatlan.
import { lathato } from "./gyertyara.js";
export const TURES = 3e-4;
const ert = (a, b, t) => a.p + (b.p - a.p) * (t - a.t) / (b.t - a.t), rend = P => P[0].t <= P[1].t ? [P[0], P[1]] : [P[1], P[0]];
const itt = (N, t) => { let i = 1; while (i < N.length - 1 && N[i].t < t) i++; return ert(N[i - 1], N[i], t); };
// a gyertya a valóságban melyik oldalon volt: 1 = végig a vonal alatt, −1 = végig fölötte, 0 = áttörte vagy nem dönthető el; x: 5 perces gyertyák
export function oldal(P, b, x) {
  const [A, B] = rend(P); if (!x.length || Math.abs(Math.max(...x.map(y => y.h)) / b.h - 1) > 1e-4 || Math.abs(Math.min(...x.map(y => y.l)) / b.l - 1) > 1e-4) return 0;
  const y = x.filter(q => q.t >= A.t && q.t <= B.t); if (!y.length) return 0;
  const alatt = y.every(q => q.h <= ert(A, B, q.t) * (1 + TURES)), felett = y.every(q => q.l >= ert(A, B, q.t) * (1 - TURES)); return alatt === felett ? 0 : alatt ? 1 : -1;
}
// a vonal pontjai a képernyőn; kerdez(b) → 1 | −1 | 0; csak azt a gyertyát kérdezi, amelyik legfeljebb két gyertyányi meredekséggel bök át
export async function vonalPontok(P, bars, sec, kerdez) {
  const Q = lathato({ type: "trend", pts: P }, bars, sec); if (sec <= 300 || P[0].t === P[1].t) return Q;
  const [A, B] = rend(Q); let N = [A, B]; const ms = sec * 1000, m = 2 * Math.abs((B.p - A.p) / (B.t - A.t)) * ms + 2 * TURES * A.p, X = bars.filter(b => b.t > A.t && b.t < B.t), O = new Map(); if (B.t - A.t < 3 * ms) return Q;
  for (let k = 0; k < 60; k++) { let w = null, wd = 1e-5;
    for (const b of X) { const y = itt(N, b.t); for (const s of [1, -1]) { const p = s > 0 ? b.h : b.l, d = s * (p - y); if (d <= y * wd || d > m) continue;
      if (!O.has(b.t)) O.set(b.t, await kerdez(b)); if (O.get(b.t) === s) { wd = d / y; w = { t: b.t, p }; } } }
    if (!w) break; N = N.filter(n => n.t !== w.t).concat(w).sort((a, b) => a.t - b.t); }
  return N.length > 2 ? N : Q;
}
// gyorsítótár a rajzoláshoz: azonnal ad egy képet (amíg nincs meg az 5 perces adat, az egyenest), és szól, ha kész a pontos
export function vonalKep(getter, kesz) {
  const C = new Map(), O = new Map(); let sor = Promise.resolve();
  return (inst, d, bars, sec) => {
    if (!inst || !bars || bars.length < 3 || d.pts.length !== 2) return lathato(d, bars, sec);
    const l = bars[bars.length - 1], g = JSON.stringify(d.pts), k = inst.instId + "|" + d.id + "|" + sec, s = g + "|" + bars[0].t + "|" + bars.length + "|" + l.t + "|" + (Math.max(d.pts[0].t, d.pts[1].t) > l.t ? l.h + "|" + l.l : ""); let e = C.get(k);
    if (e && e.s === s) return e.N;
    e = { s, N: e && e.g === g && e.N.length > 2 ? e.N : lathato(d, bars, sec), g }; C.set(k, e);
    sor = sor.then(async () => { if (C.get(k) !== e) return; try {
      const N = await vonalPontok(d.pts, bars, sec, async b => { const q = g + "|" + sec + "|" + b.t + "|" + b.h + "|" + b.l; if (!O.has(q)) O.set(q, oldal(d.pts, b, await getter(inst)(300, b.t, b.t + sec * 1000 - 1))); return O.get(q); });
      if (C.get(k) === e) { const v = JSON.stringify(e.N) !== JSON.stringify(N); e.N = N; if (v) kesz(); } } catch { /* nincs hálózat: marad az egyenes */ } });
    return e.N; };
}
