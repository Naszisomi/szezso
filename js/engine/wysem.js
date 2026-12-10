// Wyckoff-sémakövető (Zsófi, 2026-12-10): „ezek minták – nem csak árban van egy minta”; „minta a mintában”; „így voltaképpen
//  együttműködhet a mintafelismerővel”. A sémák (Pruden–Bogomazov akkumuláció/disztribúció #1–#2, a négyféle re-akkumuláció,
//  redisztribúció, és Zsófi rajzai) ESEMÉNYSORKÉNT vannak itt: időben 0–1, árban a tartományhoz mérve (0 = támasz, 1 = ellenállás),
//  a jellemző volumennel. Az illesztés alak-alapú: a legutóbbi cikcakk-csúcsok/-aljak sorát a saját min–max tartományára és
//  idejére normálja, és rugalmas időnyújtással (DTW) összeveti minden séma minden kezdőszakaszával – így bármilyen árszinten és
//  időtávon felismeri ugyanazt az alakot. A tartományon belüli klasszikus alakzatok (a szerkezetolvasó értelmezései: ék, csatorna,
//  fej-váll, csésze, dupla alj/csúcs …) szerepet kapnak: egyirányú belső minta erősíti a séma-csoportot.
//  CSAK KIJELZÉS – a robot nem ebből kereskedik, amíg mérés nem igazolja.
import { atrW, zigPivots, aggregate } from "./structs.js";

// [esemény, idő 0–1, ár (tartomány-egység), "H"/"L", volumen: "h" nagy / "l" kicsi / ""]
const P = (...a) => a.map(([e, x, y, k, v = ""]) => ({ e, x, y, k, v }));
const AKK1 = P(["PS", 0.00, 1.9, "L", "h"], ["", 0.04, 2.3, "H"], ["SC", 0.10, 0.0, "L", "h"], ["AR", 0.16, 1.0, "H"], ["ST", 0.21, 0.25, "L", "l"], ["", 0.25, 1.15, "H"],
  ["", 0.30, 0.45, "L"], ["", 0.36, 0.75, "H"], ["ST B", 0.42, -0.1, "L", "l"], ["", 0.52, 0.85, "H"], ["", 0.58, 0.45, "L"], ["", 0.63, 0.95, "H"], ["", 0.72, 0.15, "L"],
  ["", 0.76, 0.35, "H"], ["Spring", 0.80, -0.25, "L"], ["", 0.83, 0.35, "H"], ["Test", 0.86, 0.05, "L", "l"], ["", 0.89, 0.6, "H"], ["LPS", 0.91, 0.45, "L", "l"],
  ["SOS", 0.95, 1.3, "H", "h"], ["BU/LPS", 0.97, 1.05, "L", "l"], ["markup", 1.0, 1.9, "H", "h"]);
const AKK2 = P(["PS", 0.00, 1.9, "L", "h"], ["", 0.04, 2.3, "H"], ["SC", 0.10, 0.0, "L", "h"], ["AR", 0.16, 1.0, "H"], ["ST", 0.21, 0.2, "L", "l"], ["", 0.25, 1.15, "H"],
  ["", 0.30, 0.45, "L"], ["", 0.36, 0.75, "H"], ["ST B", 0.42, -0.1, "L", "l"], ["", 0.52, 0.85, "H"], ["", 0.58, 0.45, "L"], ["", 0.66, 0.9, "H"], ["LPS", 0.76, 0.25, "L", "l"],
  ["", 0.82, 0.75, "H"], ["LPS", 0.87, 0.45, "L", "l"], ["SOS", 0.93, 1.3, "H", "h"], ["BU/LPS", 0.96, 1.05, "L", "l"], ["markup", 1.0, 1.9, "H", "h"]);
const mir = (S, map) => S.map(p => ({ ...p, y: 1 - p.y, k: p.k === "H" ? "L" : "H", e: map[p.e] ?? p.e }));
const DMAP = { PS: "PSY", SC: "BC", ST: "ST", "ST B": "UT (B)", Spring: "UTAD", Test: "Test", LPS: "LPSY", SOS: "SOW", "BU/LPS": "LPSY", markup: "markdown" };
const RE1 = P(["", 0.00, -1.3, "L"], ["PSY", 0.04, 0.6, "H"], ["", 0.06, 0.3, "L"], ["BC", 0.10, 1.1, "H", "h"], ["SC", 0.15, 0.0, "L", "h"], ["AR", 0.20, 0.95, "H"],
  ["ST", 0.26, 0.1, "L", "l"], ["", 0.32, 0.95, "H"], ["ST", 0.38, 0.15, "L", "l"], ["", 0.46, 1.0, "H"], ["", 0.54, 0.35, "L"], ["", 0.62, 0.85, "H"], ["Spring", 0.70, -0.35, "L"],
  ["", 0.74, 0.25, "H"], ["Test", 0.77, -0.1, "L", "l"], ["JAC", 0.82, 0.75, "H", "h"], ["LPS", 0.85, 0.45, "L", "l"], ["SOS", 0.90, 1.35, "H", "h"], ["LPS", 0.94, 1.05, "L", "l"], ["markup", 1.0, 2.2, "H"]);
const RE_UP = P(["", 0.00, -1.3, "L"], ["PSY", 0.05, 0.5, "H"], ["", 0.08, 0.2, "L"], ["BC", 0.13, 1.0, "H", "h"], ["AR", 0.19, 0.0, "L"], ["", 0.27, 1.05, "H"],
  ["ST", 0.35, 0.2, "L", "l"], ["", 0.45, 1.1, "H"], ["", 0.55, 0.4, "L", "l"], ["", 0.65, 1.15, "H"], ["LPS", 0.75, 0.6, "L", "l"], ["SOS", 0.85, 1.5, "H", "h"], ["LPS", 0.92, 1.2, "L", "l"], ["markup", 1.0, 2.3, "H"]);
const RE_SHK = P(["", 0.00, -1.3, "L"], ["PSY", 0.04, 0.6, "H"], ["BC", 0.10, 1.1, "H", "h"], ["AR", 0.16, 0.0, "L", "h"], ["", 0.24, 1.0, "H"], ["ST", 0.32, 0.05, "L", "l"],
  ["", 0.42, 0.8, "H"], ["", 0.52, 0.1, "L", "l"], ["", 0.62, 0.7, "H"], ["LPS", 0.72, 0.15, "L", "l"], ["JAC", 0.82, 1.0, "H", "h"], ["LPS", 0.87, 0.7, "L", "l"], ["SOS", 0.93, 1.4, "H", "h"], ["markup", 1.0, 2.1, "H"]);
const RE_DEC = P(["", 0.00, 0.5, "L"], ["BC", 0.06, 2.6, "H", "h"], ["", 0.10, 1.6, "L"], ["UT", 0.13, 2.6, "H"], ["SC", 0.20, 0.0, "L", "h"], ["AR", 0.26, 1.0, "H"], ["ST", 0.33, 0.1, "L", "l"],
  ["", 0.42, 0.9, "H"], ["", 0.52, 0.3, "L", "l"], ["", 0.62, 0.7, "H"], ["LPS", 0.72, 0.25, "L", "l"], ["JAC", 0.82, 1.05, "H", "h"], ["LPS", 0.88, 0.75, "L", "l"], ["SOS", 0.94, 1.5, "H", "h"], ["markup", 1.0, 2.2, "H"]);
// Zsófi heti disztribúciós rajza (BC 101,6 … markdown 23,9; támasz = AR 47,9, ellenállás = BC 101,6) és a C-terv (SC 55,7, AR 72,1)
const zs = (pts, lo, hi) => { const t0 = Date.parse(pts[0][0]), t1 = Date.parse(pts[pts.length - 1][0]);
  return pts.map(([d, p, e, k, v = ""]) => ({ e, x: (Date.parse(d) - t0) / (t1 - t0), y: (p - lo) / (hi - lo), k, v })); };
const ZS_D = zs([["2026-09-22", 101.6, "BC", "H", "h"], ["2026-12-20", 47.9, "AR", "L", "h"], ["2027-01-01", 73.0, "", "H"], ["2027-02-12", 54.1, "", "L"], ["2027-05-14", 108.2, "ST", "H"],
  ["2027-06-04", 79.1, "", "L"], ["2027-07-01", 96.1, "", "H"], ["2027-08-27", 59.2, "SOW", "L", "h"], ["2027-09-25", 76.8, "", "H"], ["2027-10-16", 63.8, "", "L"], ["2027-11-14", 102.5, "", "H"],
  ["2027-12-19", 85.3, "", "L"], ["2028-01-01", 116.7, "UT", "H"], ["2028-03-12", 58.9, "LPSY", "L"], ["2028-04-24", 90.7, "LPSY", "H"], ["2028-07-25", 47.3, "", "L"], ["2028-09-04", 74.4, "LPSY", "H"],
  ["2028-10-07", 23.9, "markdown", "L", "h"]], 47.9, 101.6);
const ZS_CR = zs([["2026-09-22", 101.6, "BC", "H", "h"], ["2026-11-21", 55.7, "SC", "L", "h"], ["2026-12-01", 72.1, "AR", "H"], ["2026-12-05", 57.7, "ST", "L", "l"], ["2026-12-23", 81.3, "VPOC", "H"],
  ["2027-01-15", 66.0, "", "L"], ["2027-01-21", 72.0, "", "H"], ["2027-01-31", 54.0, "Spring", "L"], ["2027-02-10", 58.0, "Test", "L", "l"], ["2027-03-22", 90.0, "SOS", "H", "h"],
  ["2027-04-08", 78.0, "LPS", "L", "l"], ["2027-04-29", 108.0, "ST", "H"], ["2027-06-18", 82.0, "", "L"], ["2027-07-26", 118.0, "", "H"], ["2027-09-18", 88.0, "LPS", "L"], ["2028-02-02", 135.0, "", "H"],
  ["2028-05-01", 110.0, "LPS", "L"], ["2028-10-07", 150.0, "markup", "H"]].filter(x => x[2] !== "Test"), 55.7, 72.1);
export const SCHEMAS = [
  { id: "akk1", name: "akkumuláció #1 (Springgel)", grp: "akkumuláció", dir: 1, pts: AKK1 },
  { id: "akk2", name: "akkumuláció #2 (Spring nélkül)", grp: "akkumuláció", dir: 1, pts: AKK2 },
  { id: "dis1", name: "disztribúció #1 (UTAD-dal)", grp: "disztribúció", dir: -1, pts: mir(AKK1, DMAP) },
  { id: "dis2", name: "disztribúció #2 (UTAD nélkül)", grp: "disztribúció", dir: -1, pts: mir(AKK2, DMAP) },
  { id: "re1", name: "re-akkumuláció Springgel", grp: "re-akkumuláció", dir: 1, pts: RE1 },
  { id: "reUp", name: "re-akkumuláció emelkedéssel (legerősebb)", grp: "re-akkumuláció", dir: 1, pts: RE_UP },
  { id: "reShk", name: "re-akkumuláció shakeout után", grp: "re-akkumuláció", dir: 1, pts: RE_SHK },
  { id: "reDec", name: "re-akkumuláció esés után (leggyengébb)", grp: "re-akkumuláció", dir: 1, pts: RE_DEC },
  { id: "rd1", name: "redisztribúció (UTAD-dal)", grp: "redisztribúció", dir: -1, pts: mir(RE1, { ...DMAP, PSY: "PS", BC: "SC", SC: "BC", JAC: "ICE" }) },
  { id: "rdDn", name: "redisztribúció eséssel", grp: "redisztribúció", dir: -1, pts: mir(RE_UP, { ...DMAP, PSY: "PS", BC: "SC", AR: "AR" }) },
  { id: "zsD", name: "Zsófi heti disztribúciós rajza", grp: "disztribúció", dir: -1, pts: ZS_D },
  { id: "zsCR", name: "Zsófi C-terve (re-akkumuláció)", grp: "re-akkumuláció", dir: 1, pts: ZS_CR },
];

// cikcakk-pontok a gyertyákból (váltakozó csúcs/alj, a láb volumene az átlaghoz mérve)
function swings(B, k) {
  const A = atrW(B), piv = zigPivots(B, A, k), out = [];
  const vAll = B.reduce((x, b) => x + (b.v || 0), 0) / B.length || 1;
  for (let j = 0; j < piv.length; j++) { const q = piv[j], i0 = j ? piv[j - 1].i : Math.max(0, q.i - 10);
    let v = 0; for (let i = i0 + 1; i <= q.i; i++) v += B[i].v || 0; v /= Math.max(1, q.i - i0) * vAll;
    out.push({ i: q.i, t: B[q.i].t, p: q.p, k: q.hi ? "H" : "L", v }); }
  // a futó (még meg nem erősített) szélső pont is, ha az utolsó pivot óta van ellenirányú szélső
  const L = out[out.length - 1];
  if (L) { let ei = L.i, ep = L.p; for (let i = L.i + 1; i < B.length; i++) { const p = L.k === "H" ? B[i].l : B[i].h; if (L.k === "H" ? p < ep : p > ep) { ep = p; ei = i; } }
    if (ei > L.i) out.push({ i: ei, t: B[ei].t, p: ep, k: L.k === "H" ? "L" : "H", v: 1, open: true }); }
  return out;
}
const norm = pts => { const ys = pts.map(p => p.y), lo = Math.min(...ys), hi = Math.max(...ys), x0 = pts[0].x, x1 = pts[pts.length - 1].x;
  return { lo, hi, x0, x1, q: pts.map(p => ({ ...p, nx: (p.x - x0) / ((x1 - x0) || 1), ny: (p.y - lo) / ((hi - lo) || 1) })) }; };
// DTW két normált pontsor között: ár-eltérés + 0,3 × idő-eltérés + 0,6 büntetés, ha csúcs áll szemben alj­jal; volumen-egyezés kis jutalom
export function dtw(a, b) {
  const n = a.length, m = b.length, D = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(Infinity)); D[0][0] = 0;
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) { const p = a[i - 1], s = b[j - 1];
    let c = Math.abs(p.ny - s.ny) + 0.3 * Math.abs(p.nx - s.nx) + (p.k !== s.k ? 0.6 : 0);
    if (s.v === "h" && p.v != null) c += p.v >= 1.3 ? -0.05 : 0.05; if (s.v === "l" && p.v != null) c += p.v <= 1.0 ? -0.03 : 0.03;
    D[i][j] = c + Math.min(D[i - 1][j], D[i][j - 1], D[i - 1][j - 1]); }
  return D[n][m] / Math.max(n, m);
}
// a tartományon belüli klasszikus alakzat szerepe (Zsófi: „minta a mintában”)
const ROLE = [
  [/eső ék|eső táguló ék/i, 1, "eső ék → Spring a vonal alján, kitörés = SOS"], [/emelkedő ék/i, -1, "emelkedő ék → UTAD a tetején, letörés = SOW"],
  [/emelkedő csatorna|emelkedő folyosó/i, 1, "emelkedő csatorna → „extra erős” akkumuláció / re-akkumuláció"], [/eső csatorna|eső folyosó/i, -1, "eső csatorna → gyenge szerkezet"],
  [/fordított fej-váll|inverz fej-váll/i, 1, "fordított fej-váll: fej = Spring, jobb váll = LPS"], [/fej-váll/i, -1, "fej-váll: fej = UTAD, jobb váll = LPSY"],
  [/dupla alj|tripla alj|Ádám & Éva \(alj\)/i, 1, "dupla/tripla alj → akkumulációs alj (Spring/Test)"], [/dupla csúcs|tripla csúcs|Ádám & Éva \(tető\)/i, -1, "dupla/tripla csúcs → disztribúciós tető (UTAD/LPSY)"],
  [/csésze/i, 1, "csésze-fül → akkumuláció (a fül a Test/LPS)"], [/reakkumuláció/i, 1, "re-akkumulációs sáv"], [/redisztribúció/i, -1, "redisztribúciós sáv"],
];
// bars: tetszőleges idősík (a modul 4h és 1D gyertyákat képez belőle); hyps: a szerkezetolvasó értelmezései (structsNow().hyps), ha vannak
// Zsófi (2026-12-10): „nem csak 1D timeframe-en van, hanem miniben megjelenik kisebbeken is” – minden idősík külön, és együtt is
export const WY_TFS = [["15m", 900, 2.5], ["1h", 3600, 2.5], ["4h", 14400, 2.5], ["1D", 86400, 2.5]];
export function wyckoffSchemaAll(bars, hyps = [], barSec = 300) {
  const per = [];
  for (const tf of WY_TFS) { if (tf[1] < barSec) continue; const m = wyckoffSchema(bars, hyps.filter(h => !h.tf || h.tf === tf[0] || h.tf === "1W"), [tf]); if (m) per.push(m); }
  if (!per.length) return null;
  // összesítés: a nagyobb idősík nagyobb súllyal (15m 1, 1h 1,5, 4h 2, 1D 3)
  const W = { "15m": 1, "1h": 1.5, "4h": 2, "1D": 3 }, G = {}; let tot = 0;
  for (const m of per) { const w = W[m.best.tf] || 1; for (const [g, v] of Object.entries(m.groups)) { G[g] = (G[g] || 0) + w * v; tot += w * v; } }
  for (const g in G) G[g] /= tot || 1;
  return { per, groups: G };
}
export function wyckoffSchema(bars, hyps = [], tfs = [["4h", 14400, 2.5], ["1D", 86400, 2.5]]) {
  const res = [];
  for (const [tf, sec, k] of tfs) {
    const X = aggregate(bars.filter(b => b.done !== false), sec); if (X.length < 60) continue;
    const S = swings(X, k); if (S.length < 7) continue;
    for (let n = 6; n <= Math.min(18, S.length); n++) {
      const W = S.slice(-n), w = norm(W.map(s => ({ x: s.t, y: Math.log(s.p), k: s.k, v: s.v })));
      for (const sc of SCHEMAS) for (let e = 5; e < sc.pts.length; e++) {
        const pre = sc.pts.slice(0, e + 1); if (Math.abs(pre.length - n) > Math.max(3, n * 0.5)) continue;
        const ps = norm(pre), d = dtw(w.q, ps.q), nx = sc.pts[e + 1];
        res.push({ tf, n, sc, e, d, w, ps, W, next: nx || null });
      } } }
  if (!res.length) return null;
  res.sort((a, b) => a.d - b.d);
  // csoport-súly: exp(−d / 0,08) a legjobb illeszkedésekből (csoportonként a legjobb 3), szorozva a belső minták megerősítésével
  const grp = {}, inner = [];
  for (const r of res) { const g = (grp[r.sc.grp] = grp[r.sc.grp] || []); if (g.length < 3) g.push(r); }
  const t0 = Math.min(...Object.values(grp).map(g => g[0].W[0].t));
  for (const h of hyps || []) { const role = ROLE.find(([re]) => re.test(h.name)); if (!role) continue;
    const ts = (h.lines || []).flatMap(l => [l[0], l[2]]); if (ts.length && Math.max(...ts) < t0) continue;
    inner.push({ tf: h.tf, name: h.name, dir: role[1] === 1 ? (h.dir ?? 1) : (h.dir ?? -1), role: role[2], state: h.state }); }
  const W8 = {}; let tot = 0;
  for (const [g, rs] of Object.entries(grp)) { const dir = rs[0].sc.dir; let w = rs.reduce((x, r) => x + Math.exp(-r.d / 0.08), 0);
    for (const m of inner) if (m.dir === dir) w *= 1.15; else w /= 1.15;
    W8[g] = w; tot += w; }
  for (const g in W8) W8[g] /= tot || 1;
  const best = res[0], ev = best.sc.pts[best.e], nx = best.next;
  // a következő esemény ára és ideje a legjobb illesztés léptékében (log-ár, idő a kezdőszakasz arányában)
  let proj = null;
  if (nx) { const { w, ps } = best, ny = (nx.y - ps.lo) / ((ps.hi - ps.lo) || 1), nxx = (nx.x - ps.x0) / ((ps.x1 - ps.x0) || 1);
    proj = { e: nx.e || (nx.k === "H" ? "csúcs" : "alj"), k: nx.k, p: Math.exp(w.lo + ny * (w.hi - w.lo)), t: w.x0 + nxx * (w.x1 - w.x0) }; }
  const lastNamed = best.sc.pts.slice(0, best.e + 1).filter(p => p.e).pop();
  return { best: { tf: best.tf, name: best.sc.name, grp: best.sc.grp, dir: best.sc.dir, d: best.d, at: lastNamed ? lastNamed.e : ev.e, cur: { e: ev.e, k: ev.k }, swings: best.n }, proj, groups: W8, inner,
    top: res.slice(0, 5).map(r => ({ tf: r.tf, name: r.sc.name, at: (r.sc.pts.slice(0, r.e + 1).filter(p => p.e).pop() || {}).e, d: +r.d.toFixed(3), n: r.n })) };
}
export function wyckoffSchemaLayer(bars, M) {
  if (!M || !bars.length) return [];
  const L = bars[bars.length - 1], pct = x => Math.round((x || 0) * 100), G = M.groups;
  const up = (G["akkumuláció"] || 0) + (G["re-akkumuláció"] || 0), col = up >= 0.5 ? "#089981" : "#9C27B0";
  const lines = [`Wyckoff-séma, összesítve: akkumuláció ${pct(G["akkumuláció"])} % · re-akk. ${pct(G["re-akkumuláció"])} % · disztribúció ${pct(G["disztribúció"])} % · redisztr. ${pct(G["redisztribúció"])} %`];
  const items = [];
  for (const m of M.per) { lines.push(`${m.best.tf}: ${m.best.name} · most: ${m.best.at || "–"}` + (m.proj ? ` → következő: ${m.proj.e} ~${m.proj.p.toFixed(2)}` : "") + ` (eltérés ${(m.best.d * 100).toFixed(0)} %)`);
    if (m.proj && (m.best.tf === "4h" || m.best.tf === "1h")) items.push({ type: "hline", p: m.proj.p, color: col, style: "dashed", width: 1, t1: L.t,
      text: `Wyckoff-séma ${m.best.tf} – következő: ${m.proj.e} ~${m.proj.p.toFixed(2)} (${m.proj.t <= L.t ? "most esedékes" : "~" + new Date(m.proj.t).toISOString().slice(0, 10)})` }); }
  const inner = M.per.flatMap(m => m.inner).filter((x, k, a) => a.findIndex(y => y.tf === x.tf && y.name === x.name) === k);
  if (inner.length) lines.push("belső minta: " + inner.slice(0, 3).map(i => `${i.tf} ${i.name} (${i.role})`).join(" · "));
  items.unshift({ type: "label", t: L.t, p: L.h, text: lines.join("\n"), color: col, size: 11 });
  return items;
}
