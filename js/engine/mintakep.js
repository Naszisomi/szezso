// Képi mintakönyvtár és alakillesztés (2026-12-15, Zsófi: „Képileg kell nézni. Ezt kell a programnál is elérni. A neten így fent van minden
//  mintának az ilyen ábrázolása … Ugyanígy kell nézni a wyckoffokat is, némi torzulás lehet … A minták adják meg a belépő, dca, tp zónáját,
//  a többi … pontosítja. Az ictt is jelzi a minták mintája előre, ami szintén mintává válik.”)
//
// MINTAKÖNYVTÁR: minden minta a szemléltető ábrák (tankönyvi rajzok: emelkedő ék letörés-visszateszt, fej-váll, dupla/tripla csúcs, zászló,
//  háromszög, csatorna, Quasimodo, három hajtás, Wyckoff-sémák, ICT AMD, harmonikusok, csésze, Ádám & Éva) jellemző fordulópontjainak sora,
//  időben és árban 0–1 közé méretezve (x: idő, y: ár), feliratokkal. Mellé a képen jelölt zónák ugyanabban a mértékben: belépő, DCA, TP1/TP2,
//  érvénytelenítés – és a tipikus következő minta („a minták mintája”). Minden minta tükörképe (az ellenirányú változat) automatikusan készül.
// ILLESZTÉS: az ár cikkcakk-fordulópontjai (több érzékenységgel, minden idősíkon) az utolsó k pontig; a minta első k pontjához legkisebb
//  négyzetes illesztés árban (eltolás + nagyítás) és időben; a hasonlóság a maradék eltérésből. k = a minta összes pontja → KÉSZ minta
//  (a zónák élnek); k < összes → KÉPZŐDIK (a hátralévő pontok előrevetítve: ez az előre látott útvonal).
// CSAK RAJZ ÉS JELZÉS – a kereskedést nem változtatja.

import { zigzag } from "./elliott2.js";

// [x, y, felirat] – a zónák y-ban; dir: a minta utáni várt irány
const LIB = [
  { id: "ekle", name: "emelkedő ék – letörés, visszateszt", dir: -1, mirror: "eső ék – kitörés, visszateszt",
    v: [[[0, 0, "Low"], [0.18, 0.62, "High"], [0.3, 0.42, "HL"], [0.48, 0.8, "HH"], [0.58, 0.6, "HL"], [0.7, 0.9, "HH"], [0.8, 0.25, "LL – szintsértés"], [0.9, 0.72, "LH – visszateszt"]],
        [[0, 0, "Low"], [0.25, 0.65, "HH"], [0.4, 0.45, "HL"], [0.6, 0.9, "HH"], [0.75, 0.3, "LL – szintsértés"], [0.88, 0.7, "LH – visszateszt"]]],
    z: { entry: [0.62, 0.76], dca: [0.8, 0.88], tp: [0.25, 0.0], inval: 0.93 }, next: "lefelé: medve zászló vagy eső csatorna, a cél az ék eredete" },
  { id: "fv", name: "fej-váll", dir: -1, mirror: "fordított fej-váll",
    v: [[[0, 0.15, ""], [0.15, 0.68, "bal váll"], [0.3, 0.42, "nyak"], [0.5, 1, "fej"], [0.68, 0.45, "nyak"], [0.82, 0.7, "jobb váll"], [0.92, 0.28, "nyakvonal-törés"], [0.97, 0.44, "visszateszt"]],
        [[0, 0.15, ""], [0.15, 0.68, "bal váll"], [0.3, 0.42, "nyak"], [0.5, 1, "fej"], [0.68, 0.45, "nyak"], [0.82, 0.7, "jobb váll"], [0.92, 0.28, "nyakvonal-törés"]]],
    z: { entry: [0.38, 0.48], dca: [0.6, 0.7], tp: [0.0, -0.12], inval: 0.74 }, next: "lefelé: a nyakvonal visszatesztje után medve zászló" },
  { id: "dt", name: "dupla csúcs", dir: -1, mirror: "dupla alj",
    v: [[[0, 0.1, ""], [0.3, 1, "1. csúcs"], [0.5, 0.5, "nyak"], [0.7, 0.98, "2. csúcs"], [0.85, 0.42, "törés"], [0.93, 0.52, "visszateszt"]],
        [[0, 0.1, ""], [0.3, 1, "1. csúcs"], [0.5, 0.5, "nyak"], [0.7, 0.98, "2. csúcs"], [0.85, 0.42, "törés"]]],
    z: { entry: [0.46, 0.56], dca: [0.7, 0.8], tp: [0.1, 0.0], inval: 1.04 }, next: "lefelé, a mért cél a nyak alatt a csúcsmagassággal" },
  { id: "tt", name: "tripla csúcs", dir: -1, mirror: "tripla alj",
    v: [[[0, 0.1, ""], [0.2, 1, "1."], [0.33, 0.55, ""], [0.5, 0.98, "2."], [0.63, 0.53, ""], [0.8, 1, "3."], [0.9, 0.45, "törés"], [0.96, 0.55, "visszateszt"]]],
    z: { entry: [0.5, 0.58], dca: [0.72, 0.82], tp: [0.1, 0.0], inval: 1.05 }, next: "lefelé" },
  { id: "mz", name: "medve zászló", dir: -1, mirror: "bika zászló",
    v: [[[0, 1, ""], [0.3, 0.2, "rúd alja"], [0.42, 0.45, ""], [0.52, 0.33, ""], [0.62, 0.55, ""], [0.72, 0.42, ""], [0.8, 0.62, "zászló teteje"]],
        [[0, 1, ""], [0.3, 0.2, "rúd alja"], [0.42, 0.55, ""], [0.52, 0.3, ""], [0.62, 0.48, "zászlócska"], [0.72, 0.35, ""], [0.78, 0.43, ""]]],
    z: { entry: [0.48, 0.62], dca: [0.66, 0.74], tp: [0.2, -0.38], inval: 0.78 }, next: "folytatás lefelé a rúd hosszával" },
  { id: "eh", name: "eső háromszög", dir: -1, mirror: "emelkedő háromszög",
    v: [[[0, 1, ""], [0.2, 0.2, "támasz"], [0.35, 0.78, ""], [0.52, 0.2, "támasz"], [0.66, 0.58, ""], [0.8, 0.2, "támasz"], [0.9, 0.4, "alacsonyabb csúcs"]]],
    z: { entry: [0.3, 0.42], dca: [0.5, 0.58], tp: [-0.2, -0.4], inval: 0.62 }, next: "lefelé a háromszög magasságával" },
  { id: "csle", name: "emelkedő csatorna – letörés, visszateszt", dir: -1, mirror: "eső csatorna – kitörés, visszateszt",
    v: [[[0, 0, ""], [0.18, 0.45, ""], [0.3, 0.3, ""], [0.5, 0.75, ""], [0.62, 0.6, ""], [0.8, 1, ""], [0.88, 0.55, "letörés"], [0.95, 0.75, "visszateszt"]]],
    z: { entry: [0.68, 0.8], dca: [0.84, 0.92], tp: [0.55, 0.3], inval: 0.96 }, next: "lefelé a csatorna szélességével" },
  { id: "qm", name: "Quasimodo (QM)", dir: -1, mirror: "fordított Quasimodo",
    v: [[[0, 0, ""], [0.2, 0.7, "H"], [0.35, 0.35, "L"], [0.55, 1, "HH"], [0.72, 0.18, "LL"], [0.88, 0.68, "QM-szint visszateszt"]]],
    z: { entry: [0.62, 0.75], dca: [0.8, 0.9], tp: [0.18, 0.0], inval: 1.02 }, next: "lefelé az LL alá" },
  { id: "3h", name: "három hajtás (felfelé kifulladó)", dir: -1, mirror: "három hajtás (lefelé kifulladó)",
    v: [[[0, 0, ""], [0.2, 0.55, "1. hajtás"], [0.3, 0.35, ""], [0.5, 0.78, "2. hajtás"], [0.6, 0.58, ""], [0.82, 1, "3. hajtás"]]],
    z: { entry: [0.94, 1.04], dca: [1.08, 1.15], tp: [0.58, 0.35], inval: 1.2 }, next: "fordulat lefelé a 2. hajtás aljáig" },
  { id: "wd1", name: "Wyckoff disztribúció (1. séma, UTAD)", dir: -1, mirror: "Wyckoff akkumuláció (1. séma, Spring)",
    v: [[[0, 0, "felfutás"], [0.2, 1, "BC (A)"], [0.35, 0.35, "AR (A)"], [0.5, 0.9, "ST (B)"], [0.6, 0.4, "B fázis"], [0.75, 1.06, "UTAD (C)"], [0.85, 0.25, "SOW (D)"], [0.93, 0.55, "LPSY (D)"]],
        [[0, 0, "felfutás"], [0.2, 1, "BC"], [0.35, 0.35, "AR"], [0.48, 0.92, "ST"], [0.58, 0.42, ""], [0.66, 0.88, "ST"], [0.74, 0.38, ""], [0.82, 1.05, "UTAD"], [0.9, 0.22, "SOW"], [0.96, 0.52, "LPSY"]]],
    z: { entry: [0.48, 0.62], dca: [0.72, 0.84], tp: [0.0, -0.3], inval: 1.1 }, proj: [[1.0, 0.18, "E: a tartomány alja"], [1.08, 0.4, "visszateszt (LPSY)"], [1.2, -0.3, "markdown cél"]], next: "markdown (lefelé), útközben medve zászlók" },
  { id: "wd2", name: "Wyckoff disztribúció (2. séma, UTAD nélkül)", dir: -1, mirror: "Wyckoff akkumuláció (2. séma, Spring nélkül)",
    v: [[[0, 0, "felfutás"], [0.2, 1, "BC"], [0.35, 0.35, "AR"], [0.5, 0.95, "ST"], [0.65, 0.4, ""], [0.75, 0.82, "LPSY (alacsonyabb csúcs)"], [0.85, 0.2, "SOW"], [0.93, 0.48, "LPSY"]]],
    z: { entry: [0.42, 0.55], dca: [0.66, 0.78], tp: [0.0, -0.3], inval: 0.9 }, proj: [[1.0, 0.15, "E: a tartomány alja"], [1.08, 0.35, "visszateszt"], [1.2, -0.3, "markdown cél"]], next: "markdown (lefelé)" },
  { id: "rd", name: "redisztribúció", dir: -1, mirror: "re-akkumuláció",
    v: [[[0, 1, ""], [0.2, 0.15, "esés alja"], [0.32, 0.6, "AR"], [0.48, 0.2, "ST"], [0.62, 0.68, "UT"], [0.75, 0.1, "SOW"], [0.85, 0.4, "LPSY"]]],
    z: { entry: [0.35, 0.48], dca: [0.55, 0.65], tp: [0.0, -0.3], inval: 0.72 }, proj: [[1.0, 0.05, "a tartomány alja"], [1.1, 0.3, "visszateszt"], [1.25, -0.3, "cél"]], next: "a lefelé tartó trend folytatása" },
  { id: "amd", name: "ICT AMD (power of 3) – lefelé", dir: -1, mirror: "ICT AMD (power of 3) – felfelé",
    v: [[[0, 0.62, "nyitás"], [0.12, 0.74, "akkumuláció"], [0.25, 0.55, ""], [0.38, 0.95, "manipuláció (söprés)"], [0.55, 0.4, "elosztás indul"]]],
    z: { entry: [0.55, 0.7], dca: [0.75, 0.85], tp: [0.2, 0.0], inval: 1.0 }, next: "kiterjedés lefelé (elosztás), a nap / hét alja felé" },
  { id: "hg", name: "Gartley (bika)", dir: 1, mirror: "Gartley (medve)",
    v: [[[0, 0, "X"], [0.25, 1, "A"], [0.45, 0.382, "B"], [0.6, 0.75, "C"], [0.85, 0.214, "D"]]],
    z: { entry: [0.17, 0.25], dca: [0.1, 0.15], tp: [0.51, 0.7], inval: -0.03 }, next: "fel az A–D 38,2–61,8 %-ig" },
  { id: "hb", name: "Bat (bika)", dir: 1, mirror: "Bat (medve)",
    v: [[[0, 0, "X"], [0.25, 1, "A"], [0.45, 0.5, "B"], [0.6, 0.8, "C"], [0.85, 0.114, "D"]]],
    z: { entry: [0.08, 0.14], dca: [0.03, 0.07], tp: [0.45, 0.65], inval: -0.03 }, next: "fel az A–D 38,2–61,8 %-ig" },
  { id: "hbf", name: "Butterfly (bika)", dir: 1, mirror: "Butterfly (medve)",
    v: [[[0, 0.212, "X"], [0.25, 1, "A"], [0.45, 0.381, "B"], [0.6, 0.75, "C"], [0.85, 0, "D"]]],
    z: { entry: [0, 0.06], dca: [-0.06, -0.02], tp: [0.3, 0.5], inval: -0.1 }, next: "fel az A–D 38,2–61,8 %-ig" },
  { id: "hc", name: "Crab (bika)", dir: 1, mirror: "Crab (medve)",
    v: [[[0, 0.382, "X"], [0.25, 1, "A"], [0.45, 0.69, "B"], [0.6, 0.9, "C"], [0.85, 0, "D"]]],
    z: { entry: [0, 0.05], dca: [-0.06, -0.02], tp: [0.38, 0.6], inval: -0.1 }, next: "fel az A–D 38,2–61,8 %-ig" },
  { id: "cs", name: "csésze füllel", dir: 1, mirror: "fordított csésze füllel",
    v: [[[0, 1, "bal perem"], [0.4, 0, "csésze alja"], [0.75, 0.97, "jobb perem"], [0.86, 0.72, "fül"]]],
    z: { entry: [0.72, 0.85], dca: [0.6, 0.68], tp: [1.5, 1.97], inval: 0.55 }, next: "fel a csésze mélységével" },
  { id: "ae", name: "Ádám és Éva (dupla alj)", dir: 1, mirror: "Ádám és Éva (dupla csúcs)",
    v: [[[0, 1, ""], [0.25, 0.0, "Ádám (V)"], [0.42, 0.62, "nyak"], [0.62, 0.05, "Éva (U)"], [0.8, 0.66, "kitörés"], [0.88, 0.56, "visszateszt"]]],
    z: { entry: [0.52, 0.62], dca: [0.3, 0.4], tp: [1.2, 1.62], inval: -0.03 }, next: "fel a mélységgel" },
];
const MIRL = { HH: "LL", LL: "HH", HL: "LH", LH: "HL", High: "Low", Low: "High", H: "L", L: "H", BC: "SC", SC: "BC", UTAD: "Spring", SOW: "SOS", LPSY: "LPS", UT: "Spring",
  "LL – szintsértés": "HH – szintsértés", "LH – visszateszt": "HL – visszateszt", "rúd alja": "rúd teteje", "zászló teteje": "zászló alja", "felfutás": "esés", "esés alja": "felfutás teteje",
  "LPSY (alacsonyabb csúcs)": "LPS (magasabb alj)", "csésze alja": "csésze teteje", "Ádám (V)": "Ádám (Λ)", "Éva (U)": "Éva (∩)", "támasz": "ellenállás", "alacsonyabb csúcs": "magasabb alj",
  "manipuláció (söprés)": "manipuláció (söprés)", "elosztás indul": "elosztás indul", "BC (A)": "SC (A)", "AR (A)": "AR (A)", "ST (B)": "ST (B)", "UTAD (C)": "Spring (C)", "SOW (D)": "SOS (D)", "LPSY (D)": "LPS (D)", "E: a tartomány alja": "E: a tartomány teteje", "visszateszt (LPSY)": "visszateszt (BU / LPS)", "markdown cél": "markup cél", "a tartomány alja": "a tartomány teteje" };
const mirLbl = s => MIRL[s] ?? s;
export const MINTAK = (() => { const out = [];
  for (const m of LIB) { out.push({ ...m, mir: false });
    const zz = m.z, f = y => 1 - y;
    out.push({ id: m.id + "_t", name: m.mirror, dir: -m.dir, mir: true, next: m.next.replace(/lefelé/g, "§").replace(/felfelé|fel /g, "lefelé ").replace(/§/g, "felfelé"),
      v: m.v.map(V => V.map(([x, y, l]) => [x, f(y), mirLbl(l)])),
      proj: m.proj ? m.proj.map(([x, y, l]) => [x, f(y), mirLbl(l)]) : null,
      z: { entry: [f(zz.entry[1]), f(zz.entry[0])], dca: zz.dca ? [f(zz.dca[1]), f(zz.dca[0])] : null, tp: zz.tp.map(f), inval: f(zz.inval) } }); }
  return out; })();

// legkisebb négyzetes egyenes (y = a + b·x) és az eltérés négyzetes közepe
function fit(X, Y) { const n = X.length; let sx = 0, sy = 0, sxx = 0, sxy = 0; for (let i = 0; i < n; i++) { sx += X[i]; sy += Y[i]; sxx += X[i] * X[i]; sxy += X[i] * Y[i]; }
  const d = n * sxx - sx * sx; if (!(Math.abs(d) > 1e-12)) return null; const b = (n * sxy - sx * sy) / d, a = (sy - b * sx) / n;
  let e = 0; for (let i = 0; i < n; i++) e += (a + b * X[i] - Y[i]) ** 2; return { a, b, rms: Math.sqrt(e / n) }; }

// egy idősíkon: a minták illesztése az utolsó fordulópontokra
export function matchShapes(B, barSec, opts = {}) {
  const n = B.length; if (n < 60) return [];
  const out = [], minSim = opts.minSim ?? 0.8;
  for (const m of opts.ms || [1.5, 2, 3]) {
    const P = zigzag(B, m, Math.max(0, n - (opts.look ?? 400))); if (P.length < 4) continue;
    for (const M of MINTAK) for (const [vi, V] of M.v.entries()) {
      const K = V.length, typ = V.map((p, k) => k === 0 ? (V[1][1] < p[1]) : (V[k - 1][1] < p[1]));   // true = csúcs
      for (let k = Math.max(K >= 6 ? 5 : 4, K - 1); k <= K; k++) { if (P.length < k) continue;   // képződő minta: legfeljebb 1 pont hiányozhat, és legalább 5 pont (4 pontos mintánál 4)
        const Q = P.slice(P.length - k); if (Q.some((q, j) => q.hi !== typ[j])) continue;
        const Vy = V.slice(0, k).map(p => p[1]), Vx = V.slice(0, k).map(p => p[0]);
        const fy = fit(Q.map(q => q.p), Vy); if (!fy || !(fy.b > 0)) continue;           // ár → minta-y
        const fx = fit(Q.map(q => B[q.i].t), Vx); if (!fx || !(fx.b > 0)) continue;     // idő → minta-x
        const sim = 1 - (2 * fy.rms + 1 * fx.rms); if (sim < minSim) continue;
        const toP = y => (y - fy.a) / fy.b, toT = x => (x - fx.a) / fx.b, lastT = B[Q[k - 1].i].t;
        const z = M.z, done = k === K, em = (toP(z.entry[0]) + toP(z.entry[1])) / 2; if (!(em > 0) || Math.abs(em / B[n - 1].c - 1) > (opts.maxDist ?? 0.2)) continue;   // a mai árhoz túl messzi zóna nem kell
        out.push({ id: M.id, name: M.name, dir: M.dir, next: M.next, sim, done, k, K, m, var: vi,
          pts: Q.map((q, j) => ({ t: B[q.i].t, p: q.p, lbl: V[j][2] })),
          rest: [...V.slice(k), ...(M.proj || [])].map(p => ({ t: Math.max(lastT, toT(p[0])), p: toP(p[1]), lbl: p[2] })), wy: /^(wd|rd)/.test(M.id),
          zones: { entry: z.entry.map(toP).sort((a, b) => a - b), dca: z.dca ? z.dca.map(toP).sort((a, b) => a - b) : null, tp: z.tp.map(toP), inval: toP(z.inval) },
          tEnd: toT(1) }); } } }
  // mintánként a legjobb (azonos minta több érzékenységen / változaton ne ismétlődjön)
  out.sort((a, b) => (b.done - a.done) || b.sim - a.sim); const seen = new Set(), U = [];
  for (const r of out) { if (seen.has(r.id)) continue; seen.add(r.id); U.push(r); }
  U.sort((a, b) => b.sim + (b.done ? 0.03 : 0) - a.sim - (a.done ? 0.03 : 0));
  const top = U.slice(0, opts.max ?? 6), wy = U.find(x => x.wy && x.sim >= 0.78);   // a legjobb Wyckoff-séma mindig látszik (Zsófi: „tessék rávetíteni a wyckoffokat”)
  if (wy && !top.includes(wy)) top.push(wy); return top; }

// a minták mintája (előre): a kész minták „következő” mintája és a képződő minták hátralévő útja
export function shapeLayer(bars, barSec, rs) {
  const items = []; if (!bars.length) return items; const f2 = x => x.toFixed(2), last = bars[bars.length - 1].t, ext = last + barSec * 1000 * 16;
  let shown = 0;
  for (const { tf, r } of rs) for (const s of [...r.slice(0, 2), ...r.slice(2).filter(x => x.wy).slice(0, 1)]) { if (shown >= 6) break; shown++;
    const col = s.dir > 0 ? "#00897B" : "#C2185B";
    for (let j = 1; j < s.pts.length; j++) items.push({ type: "line", t1: s.pts[j - 1].t, p1: s.pts[j - 1].p, t2: s.pts[j].t, p2: s.pts[j].p, color: col, width: 2, style: "solid" });
    for (const q of s.pts) if (q.lbl) items.push({ type: "label", t: q.t, p: q.p, text: q.lbl, color: col, size: 10, align: "center", vAlign: "middle" });
    let prev = s.pts[s.pts.length - 1];
    for (const q of s.rest) { items.push({ type: "line", t1: prev.t, p1: prev.p, t2: q.t, p2: q.p, color: col, width: 1.5, style: "dashed", arrow: true }); if (q.lbl) items.push({ type: "label", t: q.t, p: q.p, text: q.lbl + "?", color: col, size: 10, align: "center", vAlign: "middle" }); prev = q; }
    const t0 = s.pts[s.pts.length - 1].t, t1 = Math.max(ext, s.tEnd || ext);
    items.push({ type: "box", t1: t0, p1: s.zones.entry[1], t2: t1, p2: s.zones.entry[0], bg: s.dir > 0 ? "rgba(0,137,123,0.16)" : "rgba(194,24,91,0.16)", border: col });
    items.push({ type: "label", t: t1, p: s.zones.entry[s.dir > 0 ? 0 : 1], text: `belépő zóna ${f2(s.zones.entry[0])}–${f2(s.zones.entry[1])}`, color: col, size: 10, align: "right", vAlign: s.dir > 0 ? "below" : "above" });
    if (s.zones.dca) items.push({ type: "box", t1: t0, p1: s.zones.dca[1], t2: t1, p2: s.zones.dca[0], bg: "rgba(255,152,0,0.13)", border: "rgba(255,152,0,0.7)" });
    s.zones.tp.forEach((p, k) => { items.push({ type: "line", t1: t0, p1: p, t2: t1, p2: p, color: "#2962FF", width: 1.5, style: "dashed" }); items.push({ type: "label", t: t1, p, text: `TP${k + 1} ${f2(p)}`, color: "#2962FF", size: 10, align: "left", vAlign: "middle" }); });
    items.push({ type: "line", t1: t0, p1: s.zones.inval, t2: t1, p2: s.zones.inval, color: "#787B86", width: 1, style: "dotted" });
    items.push({ type: "label", t: s.pts[0].t, p: s.pts[0].p, text: `Mintakép (${tf}): ${s.name} · hasonlóság ${Math.round(s.sim * 100)} % · ${s.done ? "kész – a zónák élnek" : `képződik (${s.k}/${s.K} pont) – a szaggatott út az előre látott folytatás`} · utána: ${s.next} · érvénytelen: ${f2(s.zones.inval)}`, color: col, size: 10, align: "left", vAlign: s.dir > 0 ? "below" : "above" }); }
  return items; }
