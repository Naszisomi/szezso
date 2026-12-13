// Indikátor-értékelőlap (Zsófi, 2026-12-13: „Akkor indikátoroptimalizálunk innentől.” – „Igen.”)
// Minden indikátor jeleire ugyanazzal a mércével: darabszám, előrehozam a jel irányában 1 / 4 / 24 óra múlva (bp), kontroll (a sodródás
//  a jel irányában), előny = jel − kontroll, t-érték, az 1. és a 2. év külön, és a tükrözött piac (az indikátort a tükrözött gyertyákon újraszámolva).
// A jel ideje = amikor az indikátor a jelet már ismeri (gyertyazárás; pivot-alapúnál a megerősítés gyertyája) – nincs előretekintés.
// Futtatás: node teszt/indertekelo.mjs [DATA=data/h24-hype.json] > /tmp/ie.json
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const E = f => import(path.join(ROOT, "js/engine", f + ".js"));
const H = JSON.parse(fs.readFileSync(path.join(ROOT, process.env.DATA || "data/h24-hype.json"), "utf8"));
const [P2, CRT, GAPS, OBBB, C2, EXTRA, WYR, IPA, ST, OSC] = await Promise.all(["patterns2", "crt3", "gaps", "obbb", "candles2", "extra", "wyrules", "ipa", "st", "osc"].map(E));

const B5 = H.b5.map(x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: x[5] }));
function agg(B, ms) { const G = []; for (const x of B) { const k = Math.floor(x.t / ms) * ms, g = G[G.length - 1]; if (g && g.t === k) { g.h = Math.max(g.h, x.h); g.l = Math.min(g.l, x.l); g.c = x.c; g.v += x.v; } else G.push({ t: k, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v }); } return G; }
function mirror(B) { let mx = -Infinity, mn = Infinity; for (const x of B) { mx = Math.max(mx, x.h); mn = Math.min(mn, x.l); } const K = mx + mn; return B.map(x => ({ t: x.t, o: K - x.o, h: K - x.l, l: K - x.h, c: K - x.c, v: x.v })); }

// jelgyűjtés egy idősíkon: [{T (ismert, ms), d (+1/-1), g (csoport)}]
function signals(B, ms, tf) {
  const S = [], A = GAPS.atr(B), at = i => B[i] ? B[i].t + ms : null, add = (i, d, g) => { const T = at(i); if (T && d) S.push({ T, d, g }); };
  try { for (const x of P2.patterns2(B, ms / 1000, Infinity, {}).sig) { const i = B.findIndex(y => y.t === x.t); if (i < 0) continue; const fam = x.name.split(" – ")[0].replace(/\s*\(.*\)$/, ""); add(i, x.dir, `Minták v2: ${fam} · ${x.belepo || "?"}`); add(i, x.dir, `Minták v2 (összes)`); } } catch (e) { console.error(tf, "patterns2", e.message); }
  // „CRT + szökő”: a 3. gyertya testét is nézi → csak az i+1. gyertya zárásakor ismert (2026-12-13 javítás: előretekintés)
  try { for (const x of CRT.crtSignals(B, A)) { if (x.kind === "CRT + szökő") x.i += 1; add(x.i, x.dir, `CRT: ${x.kind}${x.strong ? " (erős)" : ""}`); add(x.i, x.dir, "CRT (összes)"); } } catch (e) { console.error(tf, "crt", e.message); }
  try { const ev = []; GAPS.computeGaps(B, ms / 1000, A, { ...GAPS.GAP_DEFAULTS, max: 1e9 }, ev); for (const e of ev) if (e.k === "wick") add(e.i, e.g.bull ? 1 : -1, "Rés: első érintés (visszapattanás)"); } catch (e) { console.error(tf, "gaps", e.message); }
  try { const r = OBBB.obbbScan(B); for (const o of r.ob || []) { if (o.kn != null) add(o.kn, o.dir, "OB: létrejött (irányában)"); if (o.flip && o.flip.j != null) add(o.flip.j, -o.dir, `OB→${o.flip.kind}: átfordult`); }
    for (const f of r.fvg || []) if (f.kn != null) add(f.kn, f.dir, "FVG: létrejött (irányában)"); } catch (e) { console.error(tf, "obbb", e.message); }
  try { for (const x of C2.candleScan(B)) { add(x.i, x.dir, `Gyertyaminta: ${x.name}${x.strong ? " (erős)" : ""}`); add(x.i, x.dir, "Gyertyaminta (összes)"); } } catch (e) { console.error(tf, "candles", e.message); }
  try { for (const x of EXTRA.volDivergence(B, 5, Infinity, null)) add(x.b + 5, x.bear ? -1 : 1, `Volumendivergencia: ${x.bear ? "medvés" : "bikás"}`); } catch (e) { console.error(tf, "voldiv", e.message); }
  try { const r = WYR.wyRules(B); for (const x of r.tr) add(x.i, x.dir, `Wyckoff-belépő: ${x.e}`); for (const x of r.tr) add(x.i, x.dir, "Wyckoff-belépő (összes)"); } catch (e) { console.error(tf, "wyrules", e.message); }
  try { for (const x of IPA.ipaScan(B)) add(x.i, x.dir, `Intézményi (IPA): ${x.k}`); } catch (e) { console.error(tf, "ipa", e.message); }
  try { const s = ST.supertrend(B); const tr = s.trend; for (let i = 1; i < B.length; i++) if (tr[i] && tr[i - 1] && tr[i] !== tr[i - 1]) add(i, tr[i] > 0 ? 1 : -1, "Supertrend: fordulás"); } catch (e) { console.error(tf, "st", e.message); }
  try { const R = OSC.rsi(B.map(x => x.c)), K = OSC.kdj(B), J = K.J; for (let i = 1; i < B.length; i++) { if (R[i] < 30 && J[i] < 15 && !(R[i - 1] < 30 && J[i - 1] < 15)) add(i, 1, "RSI-KDJ: túladott (RSI<30, J<15)"); if (R[i] > 70 && J[i] > 85 && !(R[i - 1] > 70 && J[i - 1] > 85)) add(i, -1, "RSI-KDJ: túlvett (RSI>70, J>85)"); } } catch (e) { console.error(tf, "osc", e.message); }
  return S;
}

// előrehozam: a jel ismert idejének záróárától h óra múlva (5m gyertyákból), bp
function evaluate(S, B5x) {
  const T0 = B5x[0].t, idx = T => Math.round((T - T0) / 300000), C = B5x.map(x => x.c), tMid = B5x[Math.floor(B5x.length / 2)].t, HZ = [1, 4, 24];
  const drift = HZ.map(h => { const n = h * 12; let s = 0, k = 0; for (let i = 0; i + n < C.length; i++) { s += (C[i + n] / C[i] - 1) * 1e4; k++; } return s / k; });
  const G = new Map();
  for (const s of S) { const i = idx(s.T) - 1; if (i < 0 || i >= C.length) continue; const o = G.get(s.g) || { n: 0, nL: 0, r: HZ.map(() => []), y: [HZ.map(() => []), HZ.map(() => [])] }; o.n++; if (s.d > 0) o.nL++;
    HZ.forEach((h, k) => { const j = i + h * 12; if (j < C.length) { const v = s.d * (C[j] / C[i] - 1) * 1e4 - s.d * drift[k]; o.r[k].push(v); o.y[s.T < tMid ? 0 : 1][k].push(v); } }); G.set(s.g, o); }
  const st = a => { if (!a.length) return null; const m = a.reduce((x, y) => x + y, 0) / a.length, sd = Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, a.length - 1)); return { m: +m.toFixed(1), t: +(m / (sd / Math.sqrt(a.length) || 1)).toFixed(2), hit: Math.round(a.filter(v => v > 0).length / a.length * 100) }; };
  const out = {}; for (const [g, o] of G) out[g] = { n: o.n, long: o.nL, h: HZ.map((h, k) => st(o.r[k])), y1: HZ.map((h, k) => st(o.y[0][k])), y2: HZ.map((h, k) => st(o.y[1][k])) };
  return out;
}

const TFS = [["15m", 900000], ["1h", 3600000], ["4h", 14400000]], res = { real: {}, mirror: {} };
for (const [mode, B5x] of [["real", B5], ["mirror", mirror(B5)]]) for (const [tf, ms] of TFS) { const B = agg(B5x, ms), S = signals(B, ms, tf); res[mode][tf] = evaluate(S, B5x); console.error(mode, tf, "bars", B.length, "jel", S.length); }
process.stdout.write(JSON.stringify(res));
