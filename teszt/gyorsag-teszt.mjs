// A robot gyors ágának (js/engine/hegy.js) tesztje: minden 15m záráskor ugyanazt dönti-e, mint a stratégia (V.hegyRk), és a
//  előre számolt méret mennyire tér el a stratégia méretétől. Használat: node teszt/gyorsag-teszt.mjs <adat.json> <rajzok.json> <DUMP.json> <kezdet ms>
import fs from "fs"; import { hegyJel } from "../js/engine/hegy.js"; import { to15 } from "../js/filters.js";
const [, , DATA, DRAW, DUMP, START] = process.argv;
const H = JSON.parse(fs.readFileSync(DATA, "utf8")), dr = JSON.parse(fs.readFileSync(DRAW, "utf8")), D = JSON.parse(fs.readFileSync(DUMP, "utf8"));
const b5 = H.b5.map(x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: x[5] })), LOG = D.hegyLog || {};
const strat = new Map(); for (const t of D.trades) if (t.window === "Hegy + RSI-KDJ") strat.set(t.fills[0].t + 300000, t);
const hu = t => new Date(t + 3600000).toISOString().slice(5, 16).replace("T", " ");
let n = 0, egyezik = 0, csakGyors = [], csakStrat = [], meret = [];
for (let i = 0; i < b5.length; i++) { const T = b5[i].t + 300000; if (T % 900000 !== 0 || T < +START) continue; n++;
  const B5 = b5.slice(0, i + 1), B15 = to15(B5), P = LOG[T]; if (!P) { if (strat.has(T)) csakStrat.push(hu(T) + " (nincs előre számolt méret)"); continue; }
  const sig = hegyJel({ drawings: dr, bars5: B5, b15: B15, T, used: new Set(P.used) }), st = strat.get(T);
  const ok = sig && P[sig.dir];
  if (ok && st && st.dir === sig.dir) { egyezik++; const q = P[sig.dir], mult = sig.dir > 0 && q.L != null && sig.close >= q.L && sig.close <= q.L * 1.03 ? q.lgB : 1, qf = q.unit * q.u0 * mult * q.e / sig.close, qs = st.unit * (st.legs[0].units || 1);
    meret.push({ T: hu(T), dir: sig.dir, sub: q.sub + (q.sub === st.sub ? "" : "≠" + st.sub), gyors: +qf.toFixed(1), strat: +qs.toFixed(1), elteres: +((qf / qs - 1) * 100).toFixed(2) }); }
  else if (ok) csakGyors.push(`${hu(T)} ${sig.dir > 0 ? "long" : "short"} (a stratégia nem nyitott)`);
  else if (st) csakStrat.push(`${hu(T)} ${st.dir > 0 ? "long" : "short"} (a gyors ág nem jelzett${sig && !P[sig.dir] ? " – nincs méret" : ""})`); }
console.log(`15m zárások: ${n}; mindkettő nyitott, ugyanabba az irányba: ${egyezik}; csak a gyors ág: ${csakGyors.length}; csak a stratégia: ${csakStrat.length}`);
for (const x of csakGyors) console.log("  CSAK GYORS:", x); for (const x of csakStrat) console.log("  CSAK STRATÉGIA:", x);
for (const m of meret) console.log("  ", m.T, m.dir > 0 ? "long " : "short", m.sub, "gyors", m.gyors, "HYPE · stratégia", m.strat, "HYPE · eltérés", m.elteres, "%");
