// Rajzpontok igazítása a kanóc VALÓDI idejére (Zsófi, 2026-12-25 22:55: „Nézd meg a különböző timeframeek trendvonalait, ezért írtam a csúszást.
//  Anno a trading view olyan szépen összeigazítatotta timeframenként” – 22:57: „szerintem hathat mindenre. Max átrajzolom.”).
//  A mágnes a pontot a gyertya NYITÓ idejére tette, ezért ugyanaz a vonal idősíkonként más árat adott. Itt a pont ideje az az 5 perces gyertya lesz,
//  amelyikben a csúcs / alj tényleg volt. Az ÁRHOZ nem nyúl. A vonal két kanócon megy át: az egyik a végpontja, a másikat megkeresi (a rajzolt
//  vonaltól legfeljebb TUR távolságra lévő kilengés), és a szabad végpont árát az új egyenesre teszi. Ha nincs meg mindkét kanóc, a vonal változatlan.
//  get(sec, tól, ig) → Promise<[{t,h,l}]> időrendben (sec: 300, 900, 3600, 14400, 86400)
export const TUR = 0.0003, SECS = [900, 3600, 14400, 86400];
const EP = 0.0006;
// a p árú csúcs / alj valódi ideje a t-kor nyíló gyertyában; sec: a gyertya hossza, ha ismert. Vissza: { t, sec, hi } vagy null
export async function pontIdo(t, p, get, sec = null) {
  if (t % 300000) return null;
  for (const s of sec ? [sec] : [300, ...SECS]) { const ms = s * 1000; if (t % ms) continue;
    const w = await get(300, t, t + ms - 1); if (!w.length || w[0].t !== t) continue;
    const H = Math.max(...w.map(b => b.h)), L = Math.min(...w.map(b => b.l));
    if (Math.abs(H - p) <= EP) return { t: w.find(b => b.h === H).t, sec: s, hi: true };
    if (Math.abs(L - p) <= EP) return { t: w.find(b => b.l === L).t, sec: s, hi: false }; }
  return null;
}
const ert = (a, b, t) => a.p + (b.p - a.p) * (t - a.t) / (b.t - a.t);
// a vonal másik kanóca: ugyanazon az idősíkon, ugyanazon az oldalon lévő kilengés, amely a rajzolt vonalon van
async function masik(a, b, f, get) {
  const ms = f.sec * 1000, t0 = Math.min(a.t, b.t), t1 = Math.min(Math.max(a.t, b.t), Date.now()), B = await get(f.sec, t0 - 2 * ms, t1 + 2 * ms); let best = null;
  for (let i = 0; i < B.length; i++) { const x = B[i]; if (x.t < t0 || x.t > t1 || Math.abs(x.t - a.t) < 2 * ms) continue;
    const v = f.hi ? x.h : x.l, d = Math.abs(ert(a, b, x.t) / v - 1); if (d > TUR) continue;
    let ok = true; for (let j = Math.max(0, i - 1); j <= Math.min(B.length - 1, i + 1); j++) if (j !== i && (f.hi ? B[j].h > v : B[j].l < v)) ok = false;
    if (ok && (!best || d < best.d)) best = { d, t: x.t, p: v }; }
  if (!best) return null; const q = await pontIdo(best.t, best.p, get, f.sec); return q ? { t: q.t, p: best.p } : null;
}
// egy rajz igazított pontjai, vagy null, ha nincs mit változtatni; sec: az az idősík, amelyen rajzolták (régi rajznál ismeretlen)
export async function igazit(d, get, sec = null) {
  const P = (d.pts || []).map(q => ({ t: q.t, p: q.p })), ki = JSON.stringify(P); if (!P.length) return null;
  if ((d.type === "trend" || d.type === "channel") && P.length >= 2 && P[0].t !== P[1].t) {
    const [a, b] = P, fa = await pontIdo(a.t, a.p, get, sec), fb = await pontIdo(b.t, b.p, get, sec), off = P[2] ? P[2].p - ert(a, b, P[2].t) : 0;
    let A = null, B = null;
    if (fa && fb && fa.t !== fb.t) { A = { t: fa.t, p: a.p }; B = { t: fb.t, p: b.p }; }
    else if (fa || fb) { const e = fa ? a : b, m = fa ? b : a, f = fa || fb, q = await masik(e, m, f, get);
      if (q) { const E = { t: f.t, p: e.p }; if (E.t !== q.t) { const M = { t: m.t, p: ert(E, q, m.t) }; if (Math.abs(M.p / m.p - 1) < 0.01) { A = fa ? E : M; B = fa ? M : E; } } } }
    if (!A || !B || (B.t - A.t) * (b.t - a.t) <= 0) return null;
    P[0] = A; P[1] = B; if (P[2]) P[2].p = ert(A, B, P[2].t) + off; }
  else if (d.type === "arrow" || d.type === "path" || d.type === "fib") { for (const q of P) { const f = await pontIdo(q.t, q.p, get, sec); if (f) q.t = f.t; }
    for (let i = 1; i < P.length; i++) if ((P[i].t - P[i - 1].t) * (d.pts[i].t - d.pts[i - 1].t) < 0) return null; }
  else return null;
  return JSON.stringify(P) === ki ? null : P;
}
