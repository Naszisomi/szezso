// Mintás indikátorok optimalizálása (Zsófi, 2026-12-14: „Mindet optimalizáld, amit használni tudunk, az marad meg. Csak hogy ne legyen
//  akkora a zaj. Mindent tesztelj is.”)
// Minden mintás jelcsoportra (minta × idősík) szűrőket próbál: volumen, trendirány / trend ellen, magasabb idősík iránya, előtte
//  likviditás-söprés, kulcsszint (Volumatic S/R) közelében, RSI-kimerülés, killzone-idő, és fordított irány. Mérce ugyanaz, mint az
//  indikátor-értékelőlapon (teszt/indertekelo.mjs): előrehozam a jel irányában 1 / 4 / 24 óra múlva, a sodródáson felül (bp).
// Túltanulás ellen: a szűrőt és a horizontot az 1. évben választja (legjobb t), és csak akkor marad meg, ha a 2. évben (amit nem látott)
//  és a tükrözött piacon (a teljes időszakon, újraszámolt jelekkel) is ugyanabba az irányba mutat elég erősen.
// Futtatás: node teszt/mintaopt.mjs > /tmp/mo.json
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const E = f => import(path.join(ROOT, "js/engine", f + ".js"));
const H = JSON.parse(fs.readFileSync(path.join(ROOT, process.env.DATA || "data/h24-hype.json"), "utf8"));
const [P2, CRT, GAPS, OBBB, C2, EXTRA, WYR, IPA, PAT, OSC, VSR, NY] = await Promise.all(["patterns2", "crt3", "gaps", "obbb", "candles2", "extra", "wyrules", "ipa", "patterns", "osc", "vsr", "ny"].map(E));
const B5 = H.b5.map(x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: x[5] }));
function agg(B, ms) { const G = []; for (const x of B) { const k = Math.floor(x.t / ms) * ms, g = G[G.length - 1]; if (g && g.t === k) { g.h = Math.max(g.h, x.h); g.l = Math.min(g.l, x.l); g.c = x.c; g.v += x.v; } else G.push({ t: k, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v }); } return G; }
function mirror(B) { let mx = -Infinity, mn = Infinity; for (const x of B) { mx = Math.max(mx, x.h); mn = Math.min(mn, x.l); } const K = mx + mn; return B.map(x => ({ t: x.t, o: K - x.o, h: K - x.l, l: K - x.h, c: K - x.c, v: x.v })); }
const ema = (a, n) => { const o = []; let p = null; const k = 2 / (n + 1); for (const v of a) { p = p == null ? v : k * v + (1 - k) * p; o.push(p); } return o; };
const sma = (a, n) => { const o = new Array(a.length).fill(NaN); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) o[i] = s / n; } return o; };

// ---- jelek (i = a gyertya, amelynek zárásakor ismert) ----
function signals(B, ms) {
  const S = [], A = GAPS.atr(B), add = (i, d, g) => { if (i != null && i >= 0 && i < B.length && d) S.push({ i, d, g }); };
  const tIdx = new Map(B.map((x, i) => [x.t, i]));
  try { for (const x of P2.patterns2(B, ms / 1000, Infinity, {}).sig) { const i = tIdx.get(x.t); const fam = x.name.split(" – ")[0].replace(/\s*\(.*\)$/, ""); add(i, x.dir, `Minták v2: ${fam} · ${x.belepo || "?"}`); } } catch (e) { console.error("patterns2", e.message); }
  try { for (const x of CRT.crtSignals(B, A)) { if (x.kind === "CRT + szökő") x.i += 1; add(x.i, x.dir, `CRT: ${x.kind}${x.strong ? " (erős)" : ""}`); } } catch (e) { console.error("crt", e.message); }
  try { const ev = []; GAPS.computeGaps(B, ms / 1000, A, { ...GAPS.GAP_DEFAULTS, max: 1e9 }, ev); for (const e of ev) if (e.k === "wick") add(e.i, e.g.bull ? 1 : -1, "Rés: első érintés"); } catch (e) { console.error("gaps", e.message); }
  try { const r = OBBB.obbbScan(B); for (const o of r.ob || []) { if (o.kn != null) add(o.kn, o.dir, "OB: létrejött"); if (o.flip && o.flip.j != null) add(o.flip.j, -o.dir, `OB→${o.flip.kind}: átfordult`); }
    for (const f of r.fvg || []) if (f.kn != null) add(f.kn, f.dir, "FVG: létrejött"); } catch (e) { console.error("obbb", e.message); }
  try { for (const x of C2.candleScan(B)) add(x.i, x.dir, `Gyertyaminta: ${x.name}${x.strong ? " (erős)" : ""}`); } catch (e) { console.error("candles", e.message); }
  try { for (const x of EXTRA.volDivergence(B, 5, Infinity, null)) add(x.b + 5, x.bear ? -1 : 1, `Volumendivergencia: ${x.bear ? "medvés" : "bikás"}`); } catch (e) { console.error("voldiv", e.message); }
  try { for (const x of WYR.wyRules(B).tr) add(x.i, x.dir, `Wyckoff-belépő: ${x.e}`); } catch (e) { console.error("wyrules", e.message); }
  try { for (const x of IPA.ipaScan(B)) add(x.i, x.dir, `Intézményi: ${x.k}`); } catch (e) { console.error("ipa", e.message); }
  try { const seen = new Set(); // klasszikus chartminták és harmonikusok (patterns.js) – minden gyertyán az utolsó 300-on, az első megjelenéskor
    for (let i = 300; i < B.length; i++) { const r = PAT.allPatterns(B.slice(i - 299, i + 1)), a = A[i] || 1;
      for (const p of r.chart || []) { if (!p.dir) continue; const key = p.name + "|" + Math.round((p.neck ?? p.target ?? 0) / (0.5 * a)); if (seen.has(key)) continue; seen.add(key); add(i, p.dir, `Chartminta: ${p.name}`); }
      for (const p of r.harmonic || []) { const key = p.name + "|" + Math.round(p.prz / (0.5 * a)); if (seen.has(key)) continue; seen.add(key); add(i, p.dir, `Harmonikus: ${p.name.replace(/^(Bikás|Medvés)\s*/, "")}`); } } } catch (e) { console.error("patterns", e.message); }
  return S;
}

// ---- szűrők (a jel gyertyáján ismert adatokból) ----
function features(B, ms, Hb) {
  const C = B.map(x => x.c), V = B.map(x => x.v), e50 = ema(C, 50), v20 = sma(V, 20), A = GAPS.atr(B), R = OSC.rsi(C);
  const Hc = Hb.map(x => x.c), He = ema(Hc, 50), Ht = Hb.map(x => x.t), hms = Hb.length > 1 ? Hb[1].t - Hb[0].t : 0;
  const lv = VSR.vsrLevels(B); let li = 0; const live = [];
  const hIdx = i => { const T = B[i].t + ms; let lo = 0, hi = Ht.length; while (lo < hi) { const m = (lo + hi) >> 1; if (Ht[m] + hms <= T) lo = m + 1; else hi = m; } return lo - 1; };
  const F = [];
  for (let i = 0; i < B.length; i++) {
    while (li < lv.length && lv[li].i <= i) { live.push(lv[li].p); if (live.length > 10) live.shift(); li++; }
    const x = B[i], m = ((x.t + ms + NY.nyOffsetMin(x.t) * 60000) % 86400000) / 60000, j = hIdx(i);
    let lo25 = Infinity, hi25 = -Infinity, lo5 = Infinity, hi5 = -Infinity;
    for (let q = Math.max(0, i - 25); q <= i - 6; q++) { lo25 = Math.min(lo25, B[q].l); hi25 = Math.max(hi25, B[q].h); }
    for (let q = Math.max(0, i - 5); q <= i; q++) { lo5 = Math.min(lo5, B[q].l); hi5 = Math.max(hi5, B[q].h); }
    F.push({ vol: V[i] > 1.5 * v20[i], tr: i >= 10 ? Math.sign(e50[i] - e50[i - 10]) : 0, htf: j >= 0 ? Math.sign(Hc[j] - He[j]) : 0,
      swL: lo5 < lo25 && x.c > lo25, swH: hi5 > hi25 && x.c < hi25, rsi: R[i], A: A[i] || 0, l: x.l, h: x.h,
      kz: (m >= 120 && m < 300) || (m >= 480 && m < 660), lv: live.slice() });
  }
  return F;
}
const FILTERS = {
  "nincs": () => true,
  "volumen": f => f.vol,
  "trend irányában": (f, d) => f.tr === d,
  "trend ellen": (f, d) => f.tr === -d,
  "nagyobb idősík irányában": (f, d) => f.htf === d,
  "söprés után": (f, d) => d > 0 ? f.swL : f.swH,
  "kulcsszintnél (VSR)": (f, d) => f.lv.some(p => d > 0 ? Math.abs(f.l - p) <= 0.5 * f.A : Math.abs(f.h - p) <= 0.5 * f.A),
  "RSI-kimerülés": (f, d) => d > 0 ? f.rsi < 40 : f.rsi > 60,
  "killzone-időben": f => f.kz,
};

function run(B5x) {
  const T0 = B5x[0].t, C = B5x.map(x => x.c), tMid = B5x[Math.floor(B5x.length / 2)].t, HZ = [1, 4, 24];
  const drift = HZ.map(h => { const n = h * 12; let s = 0, k = 0; for (let i = 0; i + n < C.length; i++) { s += (C[i + n] / C[i] - 1) * 1e4; k++; } return s / k; });
  const out = [];
  for (const [tf, ms, hms] of [["15m", 900000, 14400000], ["1h", 3600000, 14400000], ["4h", 14400000, 86400000]]) {
    const B = agg(B5x, ms), Hb = agg(B5x, hms), S = signals(B, ms), F = features(B, ms, Hb);
    for (const s of S) { const T = B[s.i].t + ms, k5 = Math.round((T - T0) / 300000) - 1; if (k5 < 0) continue;
      const r = HZ.map((h, k) => { const j = k5 + h * 12; return j < C.length ? s.d * (C[j] / C[k5] - 1) * 1e4 - s.d * drift[k] : null; });
      const f = F[s.i], fl = Object.entries(FILTERS).filter(([, fn]) => fn(f, s.d)).map(([n]) => n);
      out.push({ tf, g: s.g, d: s.d, y: T < tMid ? 1 : 2, r, fl, T }); }
    console.error(tf, "jelek", S.length);
  }
  return out;
}
const real = run(B5), mir = run(mirror(B5));
fs.writeFileSync("/tmp/mo_raw.json", JSON.stringify({ real, mir }));
console.error("kész");
