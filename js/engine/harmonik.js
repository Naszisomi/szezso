// Harmonikus formák – kiírás, rajz, riasztás (Zsófi, 2026-12-23: „meg jellene csinálni úgy, hogy írja ki és riasszon” – „Ne csak a
//  medvecápát, mindegyik harmonikus fornát, az a dolga.”). Az arányok a patterns.js HARM táblája (±5 %); itt a fordulópontok négy
//  érzékenységgel (3 / 5 / 8 / 13 gyertya), és a forma a D után is megmarad, amíg él.
// TP-k Zsófi szabálya szerint („Közepe, egyik alja, másik alja” – „a közepe a to1, a tp2 a rövidebb oldal ob törzse, aztán a forma alja”):
//  TP1 = a forma közepe (B), TP2 = a rövidebb oldal (a D-hez közelebbi szélső pont) order blockjának törzse, TP3 = a forma alja / teteje.
// CSAK RAJZ ÉS JELZÉS – a kereskedést nem változtatja.
import { zigzag, HARM } from "./patterns.js";
import { rsi, kdj } from "./osc.js";
import { ofAggregate, ofSignals } from "../ofsignals.js";
import { computeGaps, atr, GAP_DEFAULTS } from "./gaps.js";
import { vtMost, VT } from "./visszateszt.js";

export const LENS = [3, 5, 8, 13], TOL = 0.05;
const NEV = { Gartley: "Gartley", Bat: "Denevér (Bat)", Butterfly: "Pillangó (Butterfly)", Crab: "Rák (Crab)", "Deep Crab": "Mély rák (Deep Crab)", Shark: "Cápa (Shark)", Cypher: "Cypher", "AB=CD": "AB=CD", dupla: "Dupla (Zsófi)", "5-0": "5-0" };
const ok = (v, [lo, hi]) => v >= lo * (1 - TOL) && v <= hi * (1 + TOL);

// a szélső pont order blockja: az utolsó ellenirányú gyertya törzse a fordulónál (legfeljebb 3 gyertyával előtte)
function obTorzs(bars, i, alj) {
  for (let k = i; k >= Math.max(0, i - 3); k--) { const b = bars[k]; if (alj ? b.c < b.o : b.c > b.o) return { t: b.t, lo: Math.min(b.o, b.c), hi: Math.max(b.o, b.c) }; }
  const b = bars[i]; return { t: b.t, lo: Math.min(b.o, b.c), hi: Math.max(b.o, b.c) };
}

// egy X-A-B-C-D ötös vizsgálata; null, ha egyik formára sem illik
// zs (csak a rajzhoz, 2027-01-01): a táblán kívüli két forma – „dupla” (Zsófi 12-21 07:48-as saját harmonikusa: A és C egy magasságban, a D túllő az X-en; B–C / A–B 0,93–1,07) és az 5-0 (D a B–C felénél). A robot jelzéseibe nem kerül.
export function forma(bars, P, zs = false) {
  const [X, A, B, C, D] = P, XA = Math.abs(A.p - X.p), AB = Math.abs(B.p - A.p), BC = Math.abs(C.p - B.p), CD = Math.abs(D.p - C.p), AD = Math.abs(A.p - D.p);
  if (!XA || !AB || !BC) return null;
  const r = { ab: AB / XA, bc: BC / AB, cd: CD / BC, ad: AD / XA }, dir = D.hi ? -1 : 1, s = -dir, H = [];
  for (const h of HARM) if (ok(r.ab, h.ab) && ok(r.bc, h.bc) && ok(r.cd, h.cd) && ok(r.ad, h.ad)) {
    const lo = Math.max(XA * h.ad[0] * (1 - TOL) + s * (A.p - C.p), BC * h.cd[0] * (1 - TOL)), hi = Math.min(XA * h.ad[1] * (1 + TOL) + s * (A.p - C.p), BC * h.cd[1] * (1 + TOL));
    H.push({ id: h.name, z: [C.p + s * lo, C.p + s * hi] }); }
  if (zs && !H.length) { if (ok(r.ab, [0.382, 0.886]) && r.bc > 0.93 && r.bc < 1.0735 && r.ad >= 1 && r.ad <= 1.7) H.push({ id: "dupla", z: [X.p, A.p + s * 1.7 * XA] }); else if (ok(r.ab, [1.13, 1.618]) && ok(r.bc, [1.618, 2.24]) && ok(r.cd, [0.5, 0.5])) H.push({ id: "5-0", z: [C.p + s * BC * 0.45, C.p + s * BC * 0.618] }); }
  if (!H.length && ok(r.bc, [0.382, 0.886]) && CD / AB >= 0.9 && CD / AB <= 1.1) H.push({ id: "AB=CD", z: [C.p + s * AB * 0.9, C.p + s * AB * 1.1] });
  if (!H.length) return null;
  const kozel = dir < 0 ? (A.p > C.p ? A : C) : (A.p < C.p ? A : C), tavol = kozel === A ? C : A, ob = obTorzs(bars, kozel.i, dir < 0);
  const tp1 = B.p, tp3 = tavol.p; let tp2 = dir < 0 ? ob.hi : ob.lo;
  if (dir * (tp2 - tp1) <= 0) tp2 = kozel.p;                     // ha a törzs széle a közép előtt van: maga a szélső pont
  if (dir * (tp1 - D.p) <= 0 || dir * (tp3 - tp2) < 0) return null;
  const zar = H.map(h => h.z[1]), inval = dir < 0 ? Math.max(...zar) : Math.min(...zar);
  return { ids: H.map(h => h.id), nev: H.map(h => NEV[h.id]).join(" / "), dir, pts: P.map((q, k) => ({ n: "XABCD"[k], i: q.i, t: bars[q.i].t, p: q.p })), r, tps: [tp1, tp2, tp3], ob, inval, live: !!D.live,
    key: [dir, ...P.slice(0, 4).map(q => bars[q.i].t)].join("|") };
}

// minden forma az utolsó `look` gyertyában, állapottal: él / TP-k / érvénytelen
export function harmScan(all, { look = 300, lens = LENS, zs = false } = {}) {
  const bars = all.filter(b => b.done !== false).slice(-look), out = new Map(), n = bars.length; if (n < 40) return { bars, L: [] };
  for (const len of lens) { const z = zigzag(bars, len);
    for (let k = 4; k < z.length; k++) { const f = forma(bars, z.slice(k - 4, k + 1), zs); if (!f) continue; const o = out.get(f.key); if (!o || f.dir * (f.pts[4].p - o.pts[4].p) < 0) out.set(f.key, f); } }
  for (const f of out.values()) { const d = f.pts[4].i; f.hit = [null, null, null]; f.rossz = null; f.kor = n - 1 - d;
    for (let i = d + 1; i < n && !f.rossz; i++) { const b = bars[i]; f.tps.forEach((p, k) => { if (!f.hit[k] && (f.dir < 0 ? b.l <= p : b.h >= p)) f.hit[k] = b.t; });
      if (f.hit[2]) break; if (f.dir < 0 ? b.h > f.inval : b.l < f.inval) f.rossz = b.t; }
    const hossz = d - f.pts[0].i; f.el = !f.rossz && !f.hit[2] && f.kor <= Math.max(20, 1.5 * hossz); }
  return { bars, L: [...out.values()].sort((a, b) => b.pts[4].t - a.pts[4].t) };
}

// ── Megerősítés (Zsófi, 2026-12-23 21:52: „Ha jelez a kdjrsi, a harmonikus forma és az order flow, akkor az egy elég erős
//  jelzéskombináció ám.”) – mindkettő 15 percesen, a forma irányába ──
// RSI-KDJ: az utolsó 4 lezárt 15 perces gyertya valamelyikén RSI < 30 és J < 15 (fel), illetve RSI > 70 és J > 85 (le)
export function rkJel(b15) { const B = b15.filter(b => b.done !== false), R = rsi(B.map(b => b.c)), J = kdj(B).J, r = { 1: false, "-1": false };
  for (let i = Math.max(0, B.length - 4); i < B.length; i++) { if (R[i] == null || isNaN(R[i])) continue; if (R[i] < 30 && J[i] < 15) r[1] = true; if (R[i] > 70 && J[i] > 85) r[-1] = true; } return r; }
// order flow: az utolsó 2 lezárt 15 perces gyertyán egyirányú footprint-túlsúly (3 egymás utáni szint), vagy legalább 2 különböző fordulójel
// (v5.25, Zsófi 2026-12-24 14:12: „Igen.”) az ERŐS jelzés order flow-ja apró kötés nélkül (1 %) számol: 47 → 57 % (100 nap); a NAGYON ERŐS (ebből kereskedik) marad a régi
export const OF_ERO = 0.01;
const FORD = new Set(["elnyelés", "vevők kifulladtak", "eladók kifulladtak", "CVD-div ▲", "CVD-div ▼", "delta-div ▲", "delta-div ▼"]);
export function ofJel(of5, T, step = 0.01, minv = 0) { const r = { 1: false, "-1": false, van: false }, A = ofAggregate((of5 || []).filter(x => x.t < T), 900, step); if (A.length < 12) return r;
  const S = ofSignals(A, step, minv), f = new Set(A.map((b, i) => b.t + 900000 > T - 1800000 && b.t + 900000 <= T ? i : -1).filter(i => i >= 0)); r.van = f.size > 0;
  for (const d of [1, -1]) { const o = new Set(S.sig.filter(s => f.has(s.i) && s.dir === d && FORD.has(s.k)).map(s => s.k)); let fp = false;
    for (const i of f) { const b = A[i]; if (d > 0 ? b.buy >= 2 * b.sell : b.sell >= 2 * b.buy) o.add("delta2x"); const Z = S.zall.filter(z => z.i === i); if (Z.some(z => z.dir === d) && !Z.some(z => z.dir === -d)) fp = true; }
    r[d] = fp || o.size >= 2; } return r; }

// a tegnapi (UTC) napi gyertya kiszedése (Zsófi, 2026-12-23 23:48: „Az 1dt fogja kiszedni vagy alul, vagy felül.” – „Az order flowval és még
//  valami mással … összekötve igen erős jelet kaphatunk.”): az utolsó 4 órában túlment a tegnapi tetőn / aljon, és visszazárt
export function szedes1D(b15, T) { const B = b15.filter(b => b.done !== false && b.t < T), nap = Math.floor(T / 86400000), Y = B.filter(b => Math.floor(b.t / 86400000) === nap - 1), W = B.slice(-16), r = { 1: null, "-1": null };
  if (Y.length < 90 || !W.length) return r; const px = B[B.length - 1].c, yl = Math.min(...Y.map(b => b.l)), yh = Math.max(...Y.map(b => b.h));
  if (Math.min(...W.map(b => b.l)) < yl && px > yl) r[1] = yl; if (Math.max(...W.map(b => b.h)) > yh && px < yh) r[-1] = yh; return r; }
// melyik nyitott résnél fordult (az utolsó óra szélső ára ±0,1 %-on belül egy legalább 1 órája nyitott résnél) – 4h, 1h, 15m
function resek(sets, T) { const b15 = (sets["15m"] || []).filter(b => b.done !== false).slice(-4), r = { 1: [], "-1": [] }; if (!b15.length) return r; const px = b15[b15.length - 1].c;
  for (const [tf, sec] of [["4h", 14400], ["1h", 3600], ["15m", 900]]) { const B = (sets[tf] || []).filter(b => b.done !== false).slice(-600).map(b => b.done ? b : { ...b, done: true }); if (B.length < 20) continue; const G = computeGaps(B, sec, atr(B), { ...GAP_DEFAULTS, max: 1e9 });
    for (const d of [1, -1]) { const ex = d > 0 ? Math.min(...b15.map(b => b.l)) : Math.max(...b15.map(b => b.h)), g = G.filter(x => B[x.i].t + sec * 1000 <= T - 3600000 && ex >= x.bot * 0.999 && ex <= x.top * 1.001 && (d > 0 ? px > x.bot : px < x.top)).pop(); if (g) r[d].push(`${tf} ${f3(g.bot)}–${f3(g.top)}`); } } return r; }

// a harmonikus kör két DCA-szintje: az érvénytelen szint és a D + a C–D 27,2 %-a (a közelebbi az első)
export const harmDca = x => { const v = x.dir < 0 ? 1 : -1; return [x.inval, x.pts[4].p + v * 0.272 * Math.abs(x.pts[4].p - x.pts[3].p)].sort((a, b) => v * (a - b)); };
// TP1 a közép helyett a közép és az ár közti rés előtt (Zsófi, 2026-12-24 00:44: „lehet nem pont a közepe, ha van felette így rés, és megvan a kellő
//  ártávolság a nyereségesség miatt”): a középhez legközelebbi nyitott 4h / 1h / 15m rés, legfeljebb 1 %-ra a középtől, és az ártól legalább 1,2 %-ra
function tp1Res(sets, x) { const d = x.dir, B0 = x.tps[0]; let best = null;
  for (const [tf, sec] of [["4h", 14400], ["1h", 3600], ["15m", 900]]) { const B = (sets[tf] || []).filter(b => b.done !== false).slice(-600).map(b => b.done ? b : { ...b, done: true }); if (B.length < 20) continue;
    for (const g of computeGaps(B, sec, atr(B), { ...GAP_DEFAULTS, max: 1e9 })) { const e = d < 0 ? g.top : g.bot; if (d * (B0 - e) <= 0 || Math.abs(e / B0 - 1) > 0.01) continue; const p = e - d * 0.0002 * e; if (d * (p - x.px) < 0.012 * x.px) continue; if (best == null || d * (p - best) > 0) best = p; } }
  return best == null ? null : +best.toFixed(3); }
// (v5.16) a már jelzett forma követése: ha a teteje / alja vagy a szintjei változnak (továbbment a D, formaváltás), a nyitott kör célja is vele megy (sz = 0: csak szintfrissítés)
function kovet(st, uz, sets, x, k0, T) { const v = st.k[k0]; if (!v) return; const D = x.pts[4].p, tps = x.tps.map(z => +z.toFixed(3)); if (Math.abs(D - v.D) < 5e-4 && tps.every((z, q) => Math.abs(z - v.tps[q]) < 5e-4)) return;
  if (x.dir * (D - v.D) > 0) return; st.k[k0] = { ...v, D, tps }; uz.kov.push({ T, dir: x.dir, sz: 0, px: x.px, D, dcas: harmDca(x).map(z => +z.toFixed(3)), tps, nev: `${x.nev} ${x.tf}`, k: k0, tp1r: tp1Res(sets, x) }); }
const NEVH = { "-1": "medve", 1: "bika" }, f3 = x => x.toFixed(3).replace(".", ",");
// Telegram-figyelő: 15 percenként; `st` = { l: {kulcs: idő}, e: {kulcs: idő} } (a robot állapotában marad); visszaadja az üzeneteket
export function harmFigyelo(sets, of5, st, T, elso = false) {
  const uz = [], b15 = sets["15m"] || [], rk = rkJel(b15), of = ofJel(of5, T), ofE = ofJel(of5, T, 0.01, OF_ERO), sz = szedes1D(b15, T), rs = resek(sets, T), nagy = { 1: [], "-1": [] }, uj = { 1: [], "-1": [] }, er = { 1: [], "-1": [] }, elo = [];
  // (v5.16, Zsófi 2026-12-24 07:31: „A formaváltást a kereskedéses jelzéseknél is nézni kell.”) a kulcsban a forma neve is benne van: ha a csúcs / alj továbbmegy, és a
  //  Gartleyből AB=CD lesz, az új jelzés (üzenet és kereskedés egyaránt). regi: a v5.15 kulcsai (név nélkül) egyszer átíródnak, így a frissítés nem jelez újra
  const regi = st.v !== 2; st.v = 2; st.n = st.n || {}; st.f = st.f || {}; st.k = st.k || {}; uz.kov = [];
  const vElso = !st.vk; st.vk = st.vk || {}; st.vf = (st.vf || []).filter(x => T - x.T < VT.ora * 3600000);   // (v5.25) a friss formák a visszateszthez: az első érvényes észlelés szintjeivel
  for (const [tf, B] of Object.entries(sets)) { const { bars, L } = harmScan(B || []); if (!bars.length) continue;
    // (v5.24, Zsófi 2026-12-24 12:56: „hogyan olvassa a robot a jeleket … lehet, hogy azt is lehet pontosítani”) minden idősík formáját a VALÓDI, most zárt 15 perces ár és az azóta futott
    //  15 perces gyertyák ellenőrzik (eddig a 4h / 1h forma a saját utolsó zárt gyertyájáig látott): ami közben elérte a TP1-et vagy érvénytelen lett, vagy a TP1 0,3 %-on belül van, arra nincs jel
    const veg0 = bars[bars.length - 1].t + { "15m": 9e5, "1h": 36e5, "4h": 144e5, "1D": 864e5 }[tf], uj15 = b15.filter(b => b.t >= veg0 && b.t < T), px = b15.length ? b15[b15.length - 1].c : bars[bars.length - 1].c;
    for (const f of L) { if (!f.el) continue; for (const b of uj15) { if (f.dir < 0 ? b.h > f.inval : b.l < f.inval) f.el = false; if (f.dir < 0 ? b.l <= f.tps[0] : b.h >= f.tps[0]) f.hit[0] = f.hit[0] || b.t; }
      if (!f.hit[0] && f.dir * (f.tps[0] - px) < 0.003 * px) f.hit[0] = T; }
    for (const f of L) { const k0 = tf + "|" + f.key, k = k0 + "|" + f.ids.join("+"); for (const o of [st.l, st.e, st.n]) if (regi && o[k0] && !o[k]) o[k] = o[k0];
      kovet(st, uz, sets, { ...f, tf, px }, k0, T); if (!f.el || f.hit[0] || f.dir * (px - f.inval) <= 0) { if (!st.l[k]) st.l[k] = T; continue; }
      if (!st.vk[k]) { const t0 = vElso ? st.l[k] || 0 : T; st.vk[k] = t0 || T; if (t0 && T - t0 < VT.ora * 3600000) st.vf.push({ T: t0, dir: f.dir, tps: f.tps, inval: f.inval, D: f.pts[4].p, pts: [0, 0, 0, { p: f.pts[3].p }, { p: f.pts[4].p }], nev: f.nev, tf, k0 }); }
      const x = { ...f, tf, px, k0, volt: st.f[k0] && st.f[k0] !== f.nev ? st.f[k0] : null }; elo.push(x); const s = rk[f.dir] && ofE[f.dir]; if (st.f[k0] !== f.nev) st.f[k0] = f.nev;
      if (sz[f.dir] != null && of[f.dir] && !st.n[k]) { st.n[k] = st.l[k] = T; if (s) st.e[k] = T; nagy[f.dir].push(x); continue; }
      if (s && !st.e[k]) { st.e[k] = st.l[k] = T; er[f.dir].push(x); } else if (!st.l[k]) { st.l[k] = T; uj[f.dir].push(x); } } }
  for (const o of [st.l, st.e, st.n || {}, st.vk]) for (const k in o) if (T - o[k] > 90 * 86400000) delete o[k];
  for (const k in st.f) if (!Object.keys(st.l).some(z => z.startsWith(k + "|"))) delete st.f[k]; for (const k in st.k) if (T - st.k[k].T > 90 * 86400000) delete st.k[k];
  const sor = x => `${x.nev} · ${x.tf}${x.volt ? ` (formaváltás: eddig ${x.volt})` : ""}\nD ${x.dir < 0 ? "(tető)" : "(alj)"}: ${f3(x.pts[4].p)}\nTP1 közepe ${f3(x.tps[0])} · TP2 rövidebb oldal OB-törzse ${f3(x.tps[1])} · TP3 forma ${x.dir < 0 ? "alja" : "teteje"} ${f3(x.tps[2])}\nérvénytelen: ${f3(x.inval)} ${x.dir < 0 ? "fölött" : "alatt"}`;
  const jel = (d, F = of) => `RSI-KDJ (15m): ${rk[d] ? "✓" : "–"} · order flow (15m): ${F.van ? F[d] ? "✓" : "–" : "nincs adat"}\ntegnapi 1D ${d < 0 ? "tető" : "alj"} kiszedve: ${sz[d] != null ? "✓ " + f3(sz[d]) : "–"} · rés: ${rs[d].length ? "✓ " + rs[d].join(", ") : "–"}`,
    // kész terv (Zsófi, 2026-12-23 22:17: „simán be kehet tenni shortot dcaval, inverzben longot dcaval”): 1 : 1 : 2 arány; DCA1–2 = az érvénytelen szint és a D + a C–D 27,2 %-a
    terv = x => { const dc = harmDca(x); return `TERV (${x.tf}): ${x.dir < 0 ? "short" : "long"} ${f3(x.px)} · DCA1 ${f3(dc[0])} · DCA2 ${f3(dc[1])} (1 : 1 : 2)\nTP ${x.tps.map(f3).join(" / ")} · DCA után, TP nélkül: kiszállás a forma ${x.dir < 0 ? "tetejénél" : "aljánál"}, ${f3(x.pts[4].p)}`; },
    veg = "csak jelzés – a robot nem kereskedik belőle";
  // a kereskedéshez (kártya: harm): irányonként a legelső forma szintjei; sz = 2: NAGYON ERŐS, 1: ERŐS
  uz.jel = []; if (!elso) for (const d of [-1, 1]) for (const [L, z] of [[nagy[d], 2], [er[d], 1]]) if (L.length && !uz.jel.some(j => j.dir === d)) { const x = L[0]; uz.jel.push({ T, dir: d, sz: z, px: x.px, D: x.pts[4].p, dcas: harmDca(x).map(v => +v.toFixed(3)), tps: x.tps.map(v => +v.toFixed(3)), nev: `${x.nev} ${x.tf}`, k: x.k0, tp1r: tp1Res(sets, x) }); st.k[x.k0] = { T, dir: d, D: x.pts[4].p, tps: x.tps.map(v => +v.toFixed(3)) }; }
  // (v5.25, Zsófi 2026-12-24 14:14: „jó metódus a formák hangsúlyozásánál” · 14:40: „Építsd be.”) FORMA + VISSZATESZT: a letört vonal elutasítása 4 órán belüli formával egy irányba. A jel sz = 2
  //  (mint a NAGYON ERŐS), de vt = 1: csak az a kártya kereskedi, amelyiken harm.vt is van. Ha ugyanakkor NAGYON ERŐS jel is van arra, az az egy számít
  const vtj = []; if (!elso && b15.length) { const px = b15[b15.length - 1].c, V = vtMost(b15); for (const d of [-1, 1]) { const v = V.filter(x => x.dir === d); if (!v.length || nagy[d].length) continue;
    const x = st.vf.filter(q => q.dir === d).pop(); if (!x) continue; const dc = harmDca(x); if (d * (x.tps[0] - px) < 0.003 * px || d * (px - dc[0]) <= 0) continue;
    const j = { T, dir: d, sz: 2, vt: 1, px, D: x.D, dcas: dc.map(q => +q.toFixed(3)), tps: x.tps.map(q => +q.toFixed(3)), nev: `visszateszt + ${x.nev} ${x.tf}`, k: "v|" + x.k0, tp1r: tp1Res(sets, { ...x, px }) }; vtj.push({ j, x: { ...x, px }, v: v.sort((g, h) => h.db - g.db || h.t1 - g.t1)[0] }); } }
  uz.jel.push(...vtj.map(q => q.j));
  uz.jel.push(...uz.kov.filter(u => !uz.jel.some(j => j.k === u.k)));
  if (elso) { if (elo.length) uz.push({ t: "🔷 HARMONIKUS FORMÁK – most élnek", s: elo.map(x => `${NEVH[x.dir]} ${sor(x)}`).join("\n\n") + `\n\n${veg}` }); return uz; }
  for (const { j, x, v } of vtj) uz.push({ vt: 1, dir: j.dir, t: `🔶 FORMA + VISSZATESZT ${j.dir < 0 ? "LEFELÉ" : "FELFELÉ"} – a letört vonalat az ár visszatesztelte és elutasította`, s: `ár: ${f3(j.px)}\nvonal most: ${f3(v.p)} (${f3(v.p1)} → ${f3(v.p2)}) · ${v.db}. visszateszt\nforma: ${x.nev} · ${x.tf}, D ${f3(x.D)}\n\n${jel(j.dir)}\n\n${terv(x)}\nha a kártya engedi: ugyanúgy kezeli, mint a NAGYON ERŐS jelet (külön üzenettel)` });
  for (const d of [-1, 1]) { if (nagy[d].length) uz.push({ t: `🔥🔥 NAGYON ERŐS JELZÉS ${d < 0 ? "LEFELÉ" : "FELFELÉ"} – harmonikus + order flow + tegnapi 1D kiszedve`, s: `ár: ${f3(nagy[d][0].px)}\n${nagy[d].map(sor).join("\n\n")}\n\n${jel(d)}\n\n${terv(nagy[d][0])}\nha a kártya engedi: a bent lévő azonos irányú kört egészíti ki; ha nincs ilyen, itt nyit, és a legközelebbi limit lesz a DCA-ja (külön üzenettel)` });
    if (er[d].length) uz.push({ t: `🔥 ERŐS JELZÉS ${d < 0 ? "LEFELÉ" : "FELFELÉ"} – harmonikus + RSI-KDJ + order flow`, s: `ár: ${f3(er[d][0].px)}\n${er[d].map(sor).join("\n\n")}\n\n${jel(d, ofE)}\n\n${terv(er[d][0])}\n${veg}` });
    if (uj[d].length) uz.push({ t: `🔷 HARMONIKUS – ${NEVH[d]} ${[...new Set(uj[d].map(x => x.nev))].join(", ")}`, s: `ár: ${f3(uj[d][0].px)}\n${uj[d].map(sor).join("\n\n")}\n\n${jel(d)}\n${veg}` }); }
  return uz;
}

// mit jelent a jel a nyitott körökre – CSAK JAVASLAT a Telegram-üzenetben (Zsófi, 2026-12-24 00:44: „az ilyen jelzés hatással lehetne a bentlevő kereskedésre,
//  tpileg, dcailag is”). Az önműködő zárás ellenirányú jelre a mérésben rontott (100 nap: 439 $ az 1 243 $ helyett), ezért a robot magától nem nyúl a körhöz
export function harmHatas(j, trades) { const o = [];
  for (const t of trades || []) { const p0 = t.p0 || t.avg; if (!(t.open > 0) || !(p0 > 0)) continue; const n = t.dir > 0 ? "long" : "short", e = t.dir * (j.px - t.avg) * t.open;
    if (t.dir === j.dir) { if (Math.abs(p0 - j.px) < 5) o.push(`• a nyitott ${n} (${f3(p0)}) 5 $-on belül van: új kör nem nyílik. DCA-javaslat hozzá: ${j.dcas.map(f3).join(" / ")}`); }
    else o.push(e > 0 ? `• a nyitott ${n} (átlag ${f3(t.avg)}) nyereségben: +${Math.round(e)} $. TP-javaslat: egy rész most, vagy ha marad, DCA a forma TP-inél: ${j.tps.slice(1).map(f3).join(" / ")}` : `• a nyitott ${n} (átlag ${f3(t.avg)}) most mínuszban: a DCA-val érdemes megvárni a forma TP-it: ${j.tps.map(f3).join(" / ")}`); }
  return o.length ? `\n\nHatás a nyitott körökre (javaslat${j.sz === 2 ? "; amit a kártya enged, azt a robot külön üzenettel megteszi" : ", a robot magától nem nyúl hozzájuk"}):\n${o.join("\n")}` : ""; }

// chartréteg: a forma (X-A-B-C-D), a TP-k, az order block törzse és az érvénytelenítő szint; legfeljebb 3 élő és a legutóbb lezárult
export function harmLayer(all, barSec, of5 = null) {
  const items = [], { bars, L } = harmScan(all, { zs: true }); if (!bars.length) return items;
  const last = bars[bars.length - 1].t, veg = last + barSec * 1000 * 14, kesz = L.filter(f => !f.el && f.hit[0]).slice(0, 1), T = last + barSec * 1000;
  let rk = null, of = null; if (barSec === 900) { try { rk = rkJel(bars); of = of5 ? ofJel(of5, T, 0.01, OF_ERO) : null; } catch (e) { /* megerősítés nélkül is rajzol */ } }
  for (const f of [...L.filter(x => x.el).slice(0, 3), ...kesz]) { const col = !f.el ? "#787B86" : f.dir < 0 ? "#C2185B" : "#00897B", P = f.pts, D = P[4], fent = q => q.n === "X" || q.n === "B" || q.n === "D" ? f.dir < 0 : f.dir > 0;
    for (let k = 1; k < 5; k++) items.push({ type: "line", t1: P[k - 1].t, p1: P[k - 1].p, t2: P[k].t, p2: P[k].p, color: col, width: 2, style: "solid" });
    for (const [a, b] of [[0, 2], [2, 4]]) items.push({ type: "line", t1: P[a].t, p1: P[a].p, t2: P[b].t, p2: P[b].p, color: col, width: 1, style: "dotted" });
    for (const q of P.slice(0, 4)) items.push({ type: "label", t: q.t, p: q.p, text: q.n, color: col, size: 11, bold: true, align: "center", vAlign: fent(q) ? "above" : "below" });
    const eros = f.el && rk && of && rk[f.dir] && of[f.dir];
    items.push({ type: "label", t: D.t, p: D.p, text: `${eros ? "🔥 ERŐS · " : ""}${NEVH[f.dir]} ${f.nev}${f.el ? "" : f.hit[2] ? " – kész" : " – lezárult"}`, color: col, size: 12, bold: true, prio: 2, align: "center", vAlign: f.dir < 0 ? "above" : "below" });
    if (!f.el) continue;
    items.push({ type: "box", t1: f.ob.t, t2: veg, p1: f.ob.lo, p2: f.ob.hi, bg: col + "18", border: col + "66", borderWidth: 1 });
    ["közepe", "OB-törzs", f.dir < 0 ? "forma alja" : "forma teteje"].forEach((n, k) => { items.push({ type: "line", t1: D.t, p1: f.tps[k], t2: veg, p2: f.tps[k], color: "#2962FF", width: 1.5, style: "dashed" });
      items.push({ type: "label", t: veg, p: f.tps[k], text: `TP${k + 1} ${f3(f.tps[k])} ${n}${f.hit[k] ? " ✓" : ""}`, color: "#2962FF", bg: "rgba(255,255,255,0.85)", size: 11, prio: 1, align: "right", vAlign: "above" }); });
    items.push({ type: "line", t1: D.t, p1: f.inval, t2: veg, p2: f.inval, color: "#787B86", width: 1, style: "dotted" }); items.push({ type: "label", t: D.t, p: f.inval, text: `érvénytelen ${f3(f.inval)}`, color: "#787B86", size: 10, align: "right", vAlign: "middle" }); }
  return items;
}
