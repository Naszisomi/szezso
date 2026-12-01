// Gann-időnaptár – v2 (2026-12-01), a szakirodalom alapján átírva és a HYPE/BTC napi adatain mérve.
// Források: W.D. Gann: On Tops and Bottoms (1950); Optuma – Gann Seasonal Dates; LuxAlgo – Gann Time Cycles /
// Square of 9; TradingView – Gann Solar Dates, Time Cycle; Zhou–Li–Wang, Mathematics 2021.
// Mérés (HYPE 550 nap, BTC 733 nap): a sok kis swingtől számolt ciklusok a napok ~90–100 %-át lefedték (nem
// különböztetnek meg semmit); a szezonális dátumok a véletlen szintjén voltak; a nagy csúcsoktól/aljaktól (±30 nap)
// számolt kerek ciklusok a HYPE-on ~1,65× gyakorisággal estek fordulóra (BTC-n nem); a hónap 2-a (±1 nap) mindkét
// eszközön ~1,5× – fordulópontot jelez, irányt nem. Ezért:
//  1) csak a NAGY csúcsoktól/aljaktól számolunk (Gann: „mindig a szélsőséges csúcstól és aljtól”),
//  2) a ciklusok súlyozva: 90/180/270/360 = 3, 120/144/240 = 2, 30/45/60 = 1,
//  3) a hónap 2-a ±1 nap = 2, szezonális dátumok ±2 nap = 1 (gyenge), évforduló = 2, saját dátum = 2,
//  4) „erős Gann-ablak”, ha az összsúly ≥ GANN_STRONG (több vetítés egybeesése) – csak ez számít IDŐ-tényezőnek,
//  5) holdfázis és Merkúr-retrográd: CSAK információ (súly 0, nem számít bele semmibe).
import { swings } from "./osc.js";

const DAY = 86400000;
export const GANN_STRONG = 4;
export const GANN_SEASONAL = [
  { deg: 0,   m: 3,  d: 21, major: true,  text: "Tavaszi napéjegyenlőség (Gann-év kezdete)" },
  { deg: 45,  m: 5,  d: 6,  major: false, text: "Tavaszi napéjegyenlőség – nyári napforduló felezője" },
  { deg: 90,  m: 6,  d: 22, major: true,  text: "Nyári napforduló" },
  { deg: 135, m: 8,  d: 8,  major: false, text: "Nyári napforduló – őszi napéjegyenlőség felezője" },
  { deg: 180, m: 9,  d: 23, major: true,  text: "Őszi napéjegyenlőség" },
  { deg: 225, m: 11, d: 7,  major: false, text: "Őszi napéjegyenlőség – téli napforduló felezője" },
  { deg: 270, m: 12, d: 22, major: true,  text: "Téli napforduló" },
  { deg: 315, m: 2,  d: 4,  major: false, text: "Téli napforduló – tavaszi napéjegyenlőség felezője" },
];
export const GANN_WINDOWS = [
  { m: 1, d1: 2,  d2: 7,  text: "Évnyitó pozícionálás" },
  { m: 1, d1: 15, d2: 21, text: "Első korrekciós ablak" },
  { m: 7, d1: 3,  d2: 7,  text: "Féléves forduló" },
  { m: 7, d1: 20, d2: 27, text: "Féléves forduló" },
];
export const GANN_CYCLES = [[30, 1], [45, 1], [60, 1], [90, 3], [120, 2], [144, 2], [180, 3], [240, 2], [270, 3], [360, 3]];
export const GANN_YEARS = {
  2026: "18,6 és 60 éves ciklus metszéspontja: pánik/esés vége, magas volatilitású trendváltó ablak",
  2027: "A 2027–2031-es ciklus kezdete (alacsony árak, mélypontok); a 7-re végződő évek éles korrekciókat hoznak",
};
// Merkúr-retrográd időszakok (UTC napok; Almanac, Farmers' Almanac, Chani) – csak információ
export const MERCURY_RX = [
  ["2025-03-15", "2025-04-07"], ["2025-07-18", "2025-08-11"], ["2025-11-09", "2025-11-29"],
  ["2026-02-26", "2026-03-20"], ["2026-06-29", "2026-07-23"], ["2026-10-24", "2026-11-13"],
  ["2027-02-09", "2027-03-03"], ["2027-06-11", "2027-07-05"], ["2027-10-07", "2027-10-28"],
];

// Holdfázisok (Meeus, Astronomical Algorithms 49. fejezet, a fő korrekciós tagokkal; pontosság ~1 óra) – UTC ms
export function moonPhases(fromMs, toMs) {
  const out = [], rad = Math.PI / 180, names = ["Újhold", "Első negyed", "Telihold", "Utolsó negyed"];
  const k0 = Math.floor(((fromMs / DAY + 2440587.5 - 2451550.09766) / 29.530588861)) - 1;
  for (let k4 = k0 * 4; ; k4++) {
    const k = k4 / 4, ph = ((k4 % 4) + 4) % 4, T = k / 1236.85;
    let jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T;
    const M = (2.5534 + 29.1053567 * k) * rad, Mp = (201.5643 + 385.81693528 * k) * rad, F = (160.7108 + 390.67050284 * k) * rad, E = 1 - 0.002516 * T;
    if (ph === 0) jde += -0.4072 * Math.sin(Mp) + 0.17241 * E * Math.sin(M) + 0.01608 * Math.sin(2 * Mp) + 0.01039 * Math.sin(2 * F) + 0.00739 * E * Math.sin(Mp - M) - 0.00514 * E * Math.sin(Mp + M);
    else if (ph === 2) jde += -0.40614 * Math.sin(Mp) + 0.17302 * E * Math.sin(M) + 0.01614 * Math.sin(2 * Mp) + 0.01043 * Math.sin(2 * F) + 0.00734 * E * Math.sin(Mp - M) - 0.00515 * E * Math.sin(Mp + M);
    else { jde += -0.62801 * Math.sin(Mp) + 0.17172 * E * Math.sin(M) - 0.01183 * E * Math.sin(Mp + M) + 0.00862 * Math.sin(2 * Mp) + 0.00804 * Math.sin(2 * F);
      const W = 0.00306 - 0.00038 * E * Math.cos(M) + 0.00026 * Math.cos(Mp); jde += ph === 1 ? W : -W; }
    const t = Math.round((jde - 0.0008 - 2440587.5) * DAY);   // TT → UTC (~70 s), elhanyagolható
    if (t > toMs) break;
    if (t >= fromMs) out.push({ t, phase: ph, name: names[ph] });
  }
  return out;
}

// A nagy fordulók (±30 nap) és a teljes időszak csúcsa/alja – ezekből számolunk
export function gannAnchors(daily, len = 30) {
  if (!daily || daily.length < 2 * len + 1) return [];
  const sw = swings(daily, len), out = [];
  for (const i of sw.hi) out.push({ t: daily[i].t, hi: true, p: daily[i].h });
  for (const i of sw.lo) out.push({ t: daily[i].t, hi: false, p: daily[i].l });
  let hiI = 0, loI = 0;
  daily.forEach((b, i) => { if (b.h > daily[hiI].h) hiI = i; if (b.l < daily[loI].l) loI = i; });
  for (const [i, hi] of [[hiI, true], [loI, false]]) if (!out.some(a => a.t === daily[i].t)) out.push({ t: daily[i].t, hi, p: hi ? daily[i].h : daily[i].l, ext: true });
  return out.sort((a, b) => a.t - b.t);
}

const fmt = t => new Date(t).toLocaleDateString("hu-HU", { timeZone: "UTC" });
const pDay = s => Date.parse(s + "T00:00:00Z");

// Események egy időablakban: { t1, t2, kind, weight, text } – weight 0 = csak információ
export function gannEvents(daily, fromMs, toMs, tol = 2, user = []) {
  const out = [], y0 = new Date(fromMs).getUTCFullYear(), y1 = new Date(toMs).getUTCFullYear();
  for (let y = y0 - 1; y <= y1; y++) {
    for (const s of GANN_SEASONAL) { const c = Date.UTC(y, s.m - 1, s.d);
      out.push({ t1: c - tol * DAY, t2: c + tol * DAY + DAY - 1, kind: "szezonális", weight: 1, text: `Gann ${s.deg}° – ${s.text}${s.major ? "" : " (mellék)"}` }); }
    for (const w of GANN_WINDOWS) out.push({ t1: Date.UTC(y, w.m - 1, w.d1), t2: Date.UTC(y, w.m - 1, w.d2) + DAY - 1, kind: "ablak", weight: 1, text: "Gann-ablak – " + w.text });
    for (let m = 0; m < 12; m++) { const c = Date.UTC(y, m, 2);
      out.push({ t1: c - DAY, t2: c + 2 * DAY - 1, kind: "havi", weight: 2, text: "A hónap 2-a (Gann): gyakori fordulónap – irányt nem mutat" }); }
  }
  for (const u of user || []) { const c = pDay(u.d), w = u.tol ?? 2; if (!isFinite(c)) continue;
    out.push({ t1: c - w * DAY, t2: c + w * DAY + DAY - 1, kind: "saját", weight: 2, text: `Saját Gann-dátum${u.note ? " – " + u.note : ""}` }); }
  for (const a of gannAnchors(daily)) {
    for (const [c, w] of GANN_CYCLES) {
      const t = a.t + c * DAY;
      if (t < fromMs - tol * DAY || t > toMs + tol * DAY) continue;
      out.push({ t1: t - tol * DAY, t2: t + tol * DAY + DAY - 1, kind: "ciklus", weight: w, text: `${c} nap a nagy ${a.hi ? "csúcstól" : "aljtól"} (${fmt(a.t)}, ${a.p})` });
    }
    const d = new Date(a.t);
    for (const yy of [1, 2]) { const t = Date.UTC(d.getUTCFullYear() + yy, d.getUTCMonth(), d.getUTCDate());
      if (t >= fromMs - tol * DAY && t <= toMs + tol * DAY)
        out.push({ t1: t - tol * DAY, t2: t + tol * DAY + DAY - 1, kind: "évforduló", weight: 2, text: `${yy} éves évforduló – nagy ${a.hi ? "csúcs" : "alj"} ${a.p} (${fmt(a.t)})` }); }
  }
  // csak információ: holdfázisok (±1 nap) és Merkúr-retrográd
  for (const m of moonPhases(fromMs - DAY, toMs + DAY)) if (m.phase === 0 || m.phase === 2)
    out.push({ t1: m.t - DAY, t2: m.t + DAY, kind: "hold", weight: 0, text: `${m.name} (${new Date(m.t).toLocaleString("hu-HU", { timeZone: "Europe/Budapest", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}) – csak információ` });
  for (const [a, b] of MERCURY_RX) { const t1 = pDay(a), t2 = pDay(b) + DAY - 1;
    out.push({ t1, t2, kind: "merkúr", weight: 0, text: `Merkúr retrográd (${a.slice(5).replace("-", ".")}–${b.slice(5).replace("-", ".")}) – csak információ` });
    for (const [t, lbl] of [[t1, "fordul hátra"], [pDay(b), "fordul előre"]]) out.push({ t1: t - DAY, t2: t + 2 * DAY - 1, kind: "merkúr", weight: 0, text: `Merkúr ${lbl} (állomás) – csak információ` }); }
  return out.filter(e => e.t2 >= fromMs && e.t1 <= toMs).sort((a, b) => a.t1 - b.t1);
}

// Az adott időpontra eső Gann-súly; strong = több vetítés egybeesése (ez az EGYEZÉS IDŐ-tényezője)
export function gannTimeScore(events, t) {
  let w = 0; const why = [], info = [];
  for (const e of events) if (t >= e.t1 && t <= e.t2) { if (e.weight > 0) { w += e.weight; why.push(e.text); } else info.push(e.text); }
  return { w, why, info, strong: w >= GANN_STRONG };
}

// Napi összesítés a következő napokra: a súlyos napok (erős ablakok) listája
export function gannDays(events, fromMs, days = 60) {
  const out = [];
  for (let i = 0; i < days; i++) { const t = Math.floor(fromMs / DAY) * DAY + i * DAY + DAY / 2, s = gannTimeScore(events, t);
    out.push({ t: t - DAY / 2, w: s.w, strong: s.strong, why: s.why, info: s.info }); }
  return out;
}
