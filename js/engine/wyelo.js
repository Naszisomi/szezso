// ALAKULÓ WYCKOFF-SÁV (2026-12-31 23:55). Zsófi 12-31 23:16–23:30: „Ez egy disztribúció lesz. Psy bc st van meg” · „Ha ez volt az st” (1h: PSY 70,40 · BC 71,73 · AR 69,18 · ST 71,50) – a meglévő motorok csak a kész sávot
//  látták, az épp épülőt nem. Lengésekből, csak lezárt gyertyákból, előretekintés nélkül. d = −1: disztribúció (felfelé jövő láb után), d = +1: akkumuláció; a tükrözött árral ugyanaz a szabály.
//  BC/SC: 50 gyertyás szélső, előtte legalább 3 ATR láb, és a szélső előtti 3 gyertyában klímax-volumen (≥ 1,8× az 50 gyertyás medián) · AR: az első visszahúzódás alja, a sáv legalább 2 ATR ·
//  ST: a sáv szélső harmadába visszatér (legfeljebb 5 %-kal megy túl), kisebb volumennel, és onnan legalább a sáv negyedével visszafordul · PSY: a BC előtti utolsó, legalább 0,8 ATR-es megállás csúcsa ·
//  UT/UTAD (Spring): kanóc a szélsőn túl, zárás vissza · LPSY (LPS): az ST / UT utáni alacsonyabb csúcs, kisebb volumennel · SOW (SOS): zárás az AR-en túl · ellenkező irányú kitörés: zárás a BC-n túl → a másik olvasat (reakkumuláció / redisztribúció)
import { atr } from "./gaps.js";
const N1 = { "-1": ["PSY", "BC", "AR", "ST", "UTAD", "LPSY", "SOW"], 1: ["PS", "SC", "AR", "ST", "Spring", "LPS", "SOS"] }, med = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
export function wyElo(bars, C = {}) { const B = bars.filter(b => b.done !== false), n = B.length, A = atr(B, 14), LEG = C.leg ?? 3, VX = C.vx ?? 1.8, HX = C.hx ?? 2, out = []; if (n < 90) return out;
  for (const d of [-1, 1]) { const hi = i => d < 0 ? B[i].h : -B[i].l, lo = i => d < 0 ? B[i].l : -B[i].h, cl = i => d < 0 ? B[i].c : -B[i].c, ar = p => d < 0 ? p : -p, V = i => B[i].v;
    // visszafelé: a legutóbbi BC, amelyből élő sáv épül (a sáv legfeljebb 120 gyertya)
    let jo = null; for (let c = n - 4; c >= Math.max(60, n - (C.max ?? 120)) && !jo; c--) { const a = A[c]; if (!(a > 0)) continue; let ok = true; for (let k = c - 50; k < c && ok; k++) if (hi(k) > hi(c)) ok = false; if (!ok || hi(c + 1) > hi(c)) continue;
      let mn = Infinity; for (let k = c - 30; k < c; k++) mn = Math.min(mn, lo(k)); if (hi(c) - mn < LEG * a) continue; let vk = c; for (let k = c - 3; k <= c; k++) if (V(k) > V(vk)) vk = k; const M = med(B.slice(vk - 50, vk).map(b => b.v)); if (V(vk) < VX * M) continue;
      // AR: a BC utáni mélypont, amíg az ár a visszahúzódás felét vissza nem adja
      let ai = c + 1, i = c + 1, kesz = false; for (; i < n; i++) { if (hi(i) > hi(c)) break; if (lo(i) < lo(ai)) ai = i; else if (hi(c) - lo(ai) >= HX * a && cl(i) > lo(ai) + (hi(c) - lo(ai)) * 0.5) { kesz = true; break; } } if (hi(c) - lo(ai) < HX * a) continue;
      const H = hi(c) - lo(ai), T = hi(c), L = lo(ai), E = [{ k: 1, i: c, p: T, v: V(vk) }, { k: 2, i: ai, p: L, v: V(ai) }]; let f = "A", st = null, ut = null, ls = null, sow = null, ell = null, fel = kesz ? i : ai + 1;
      if (kesz) for (let j = i, cs = i; j < n; j++) { if (hi(j) > hi(cs)) cs = j; if (cl(j) > T + 0.1 * a) { const t = j; if (!(j + 1 < n && cl(j + 1) < T && cl(j) < T + 0.25 * H)) { ell = t; break; } }
        if (cl(j) < L - 0.1 * a) { sow = j; break; } if (hi(j) > T + 0.05 * H && cl(j) < T) { if (!ut || hi(j) > hi(ut)) ut = j; cs = j; ls = null; continue; }
        if (!st && !ut && hi(cs) >= T - H / 3 && hi(cs) <= T + 0.05 * H && hi(cs) - lo(j) >= H / 4 && V(cs) < V(vk)) { st = cs; cs = j; continue; }
        if (st && !ut && hi(cs) > hi(st) && hi(cs) <= T + 0.05 * H && hi(cs) - lo(j) >= H / 4 && V(cs) < V(vk)) { st = cs; ls = null; cs = j; continue; }   // a sáv tetejének legmagasabb, kisebb volumenű tesztje az ST
        if ((st || ut) && j > (ut || st) && hi(cs) < hi(ut || st) && cs > (ut || st) + 1 && hi(cs) - lo(j) >= H / 6 && V(cs) < V(ut || st)) { if (!ls || hi(cs) !== hi(ls)) ls = cs; cs = j; } }
      // PSY: a BC előtti utolsó csúcs, amelyről legalább 0,8 ATR-t visszahúzódott
      let ps = null; { let m = c, al = lo(c); for (let k = c - 1; k > c - 30; k--) { if (lo(k) < al) { al = lo(k); m = k; } if (m < c && hi(k) - al >= 0.8 * a && hi(k) < T - 0.3 * a && hi(k) >= hi(k - 1) && hi(k) >= hi(k + 1)) { ps = k; break; } } }
      if (ps != null) E.unshift({ k: 0, i: ps, p: hi(ps), v: V(ps) }); if (st != null) E.push({ k: 3, i: st, p: hi(st), v: V(st) }); if (ut != null) E.push({ k: 4, i: ut, p: hi(ut), v: V(ut) }); if (ls != null) E.push({ k: 5, i: ls, p: hi(ls), v: V(ls) }); if (sow != null) E.push({ k: 6, i: sow, p: lo(sow), v: V(sow) });
      f = ell ? "ellen" : sow ? "D" : ut ? "C" : st ? "B" : "A"; const veg = ell || sow; if (veg && n - veg > (C.ut ?? 40)) continue;
      jo = { d, f, bc: ar(T), ar: ar(L), kozep: ar((T + L) / 2), cel: ar(L - H), ellen: ar(T + H), c, veg: veg ?? null, atr: a, ev: E.map(e => ({ n: N1[d][e.k], i: e.i, t: B[e.i].t, p: ar(e.p), v: e.v, va: e.k > 1 ? Math.round(100 * e.v / V(vk)) : 100 })) }; }
    if (jo) out.push(jo); }
  return out.sort((x, y) => y.c - x.c); }
const f2 = p => (+p).toFixed(2), FT = { A: "A fázis", B: "B fázis", C: "C fázis", D: "D fázis" };
export const wyEloSzo = (r, tf) => `${tf}: ${r.f === "ellen" ? (r.d < 0 ? "a sáv fölött zárt → reakkumuláció olvasat" : "a sáv alatt zárt → redisztribúció olvasat") : `${r.f === "D" ? "" : "alakuló "}${r.d < 0 ? "disztribúció" : "akkumuláció"} · ${FT[r.f]}`} (${r.ev.map(e => e.n).join(" · ")})`;
// kirajzolás: a chart idősíkjának (és ha ott nincs, a következő nagyobbnak) élő sávja: doboz, közép, események a volumenükkel, két út. Egyszerre egy sáv: a legfrissebb.
const TFS = [["5m", 300], ["15m", 900], ["1h", 3600], ["4h", 14400], ["1D", 86400]];
export function wyEloLayer(bars, barSec, hist, daily) { const n = bars.length - 1, it = []; if (n < 90) return it; const F = []; for (const [tf, s] of TFS) { if (s < barSec) continue; const G = s === barSec ? bars : (hist && hist[tf]) || (tf === "1D" ? daily : null); if (!G) continue; const L = wyElo(G.slice(-400)); for (const r of L) F.push({ tf, s, r }); }
  const W = bars.slice(-110), h = Math.max(...W.map(b => b.h)), l = Math.min(...W.map(b => b.l)), t0 = bars[0].t, te = bars[n].t + 12 * barSec * 1000; F.slice(0, 5).forEach((q, i) => it.push({ type: "label", t: W[0].t, p: l - (h - l) * 0.032 * (i + 1), text: `Élő sáv · ${wyEloSzo(q.r, q.tf)}`, color: q.r.d < 0 !== (q.r.f === "ellen") ? COLD : COLA, size: 12, align: "left", vAlign: "below", bold: i === 0 }));
  const q = F.find(x => x.s === barSec && x.r.f !== "D") || F.find(x => x.s === barSec) || F[0]; if (!q) return it; const { r, tf } = q, c = r.d < 0 ? COLD : COLA, ta = Math.max(t0, r.ev[0].t), hi = Math.max(r.bc, r.ar), lo = Math.min(r.bc, r.ar);
  it.push({ type: "box", t1: ta, t2: te, p1: lo, p2: hi, bg: c + "12", border: c, borderWidth: 1 }, { type: "line", t1: ta, p1: r.kozep, t2: te, p2: r.kozep, color: c, width: 1, style: "dashed" }, { type: "label", t: te, p: r.kozep, text: `közép ${f2(r.kozep)}`, color: c, size: 10, align: "right", vAlign: "above" });
  for (const e of r.ev) if (e.t >= t0) it.push({ type: "label", t: e.t, p: e.p, text: /BC|^SC/.test(e.n) ? e.n : `${e.n}${/PS/.test(e.n) ? "" : ` · vol. ${e.va} %`}`, color: c, size: 12, align: "center", vAlign: (r.d < 0) === !/AR|SOW|SOS/.test(e.n) ? "above" : "below", bold: true });
  if (r.f !== "D" && r.f !== "ellen") it.push({ type: "label", t: te, p: r.bc, text: r.d < 0 ? `UT / UTAD · zárás fölötte → ${f2(r.ellen)}` : `Spring · zárás alatta → ${f2(r.ellen)}`, color: c, size: 10, align: "right", vAlign: r.d < 0 ? "above" : "below" }, { type: "label", t: te, p: r.ar, text: `${r.d < 0 ? "SOW" : "SOS"} · zárás ${r.d < 0 ? "alatta" : "fölötte"} → ${f2(r.cel)}`, color: c, size: 10, align: "right", vAlign: r.d < 0 ? "below" : "above" });
  return it; }
const COLD = "#C62828", COLA = "#2E7D32";
