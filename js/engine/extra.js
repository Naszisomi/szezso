// TGIF-ár és volumendivergencia.
//  TGIF: a hét eddigi (hétfő 00:00 NY óta) tartományának 25%-os visszahúzódása a hét irányával szemben
//  (bikás hétnél a csúcstól lefelé, medvésnél az aljtól felfelé) – narancs vonal "TGIF" felirattal, minden napra.
//  Volumendivergencia: két egymást követő swing-csúcsnál magasabb ár, de kisebb volumen = medvés (piros);
//  két swing-aljnál alacsonyabb ár, de kisebb volumen = bikás (zöld, fogy az eladó). A volumen panelen,
//  szaggatott vonallal a volumenoszlopok fölött.
import { volTrend, volRovid } from "../ero.js";
import { swings } from "./osc.js";

export function tgif(bars, barSec, ny, pct = 0.25) {
  const days = [];
  let wkStart = -1, wkOpen = 0, hi = -Infinity, lo = Infinity, curDay = null;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (ny.wd[i] === 1 && (i === 0 || ny.wd[i - 1] !== 1)) { wkStart = i; wkOpen = b.o; hi = -Infinity; lo = Infinity; }
    if (wkStart < 0) continue;
    if (!curDay || curDay.day !== ny.day[i]) {
      if (curDay) days.push(curDay);
      curDay = { day: ny.day[i], i0: i, i1: i, level: NaN, bull: true };
    }
    hi = Math.max(hi, b.h); lo = Math.min(lo, b.l);
    const bull = b.c >= wkOpen;
    curDay.i1 = i; curDay.hi = hi; curDay.lo = lo; curDay.bull = bull; curDay.level = bull ? hi - (hi - lo) * pct : lo + (hi - lo) * pct; curDay.fri = ny.wd[i] === 5;
  }
  if (curDay) days.push(curDay);
  return days.slice(-5);
}

// (2026-12-31) a forrás-script szerinti 20–30 %-os sáv is látszik a legutóbbi napon; pénteken kiírja, megvolt-e („Megvolt a tgif”).
// Két év, péntek 15:30-tól 22:00-ig, ha az ár még nem ment át a szinten: 47 hétből 33-szor odaért; ugyanilyen messze a másik irányba 21-szer (Node = Python).
export const TGIF_STAT = { n: 47, oda: 33, masik: 21 };
export function tgifLayer(bars, barSec, days) {
  const items = [], last = bars.length - 1;
  days.forEach((d, k) => {
    if (isNaN(d.level)) return;
    const recent = k === days.length - 1;
    const t2 = recent ? bars[last].t + 5 * barSec * 1000 : bars[d.i1].t;
    let txt = "";
    if (recent && isFinite(d.hi)) {
      const R = d.hi - d.lo, a = d.bull ? d.hi - R * 0.2 : d.lo + R * 0.2, b = d.bull ? d.hi - R * 0.3 : d.lo + R * 0.3;
      items.push({ type: "box", t1: bars[d.i0].t, p1: Math.max(a, b), t2, p2: Math.min(a, b), bg: "#FF980018", border: "#FF980059", borderWidth: 1 });
      if (d.fri) { // megvolt: a pénteki szélső UTÁN ért a szintre (a szint maga is követi a friss heti szélsőt)
        let m = d.i0; for (let i = d.i0; i <= last; i++) if (d.bull ? bars[i].h > bars[m].h : bars[i].l < bars[m].l) m = i;
        const uj = d.bull ? bars[m].h >= d.hi : bars[m].l <= d.lo, tol = uj ? m + 1 : d.i0; let v = false; for (let i = tol; i <= last; i++) if (d.bull ? bars[i].l <= d.level : bars[i].h >= d.level) { v = true; break; }
        txt = v ? " ✓ megvolt" : ` · pénteken NY-tól ${TGIF_STAT.oda} / ${TGIF_STAT.n}, másik irány ${TGIF_STAT.masik}`; }
    }
    items.push({ type: "line", t1: bars[d.i0].t, p1: d.level, t2, p2: d.level, color: "#FF9800", width: d.fri ? 3 : 2, style: "solid" });
    items.push({ type: "label", t: t2, p: d.level, text: `TGIF ${+d.level.toPrecision(6)}${txt}`, color: "#FF9800", size: 13, align: "left", vAlign: "middle", bold: d.fri });
  });
  return items;
}

// Futó láb divergenciája (még meg nem erősített swinggel is), a klasszikus szabály szerint:
// medvés: az ár ÚJ csúcsot tesz (az utolsó 5 gyertyában), de a csúcs körüli volumen legalább 30%-kal kisebb,
// mint a láb előző csúcsánál, és a volumen most sem nő (utolsó 3 átlaga ≤ előző 3); bikás: ugyanez aljakkal.
// (Egy egyszeri, ellentétes irányú volumenkiugrás nem számít – a két árcsúcs/-alj körüli volument vetjük össze.)
function legDivergence(bars, atrArr, look = 40) {
  const N = bars.length;
  if (N < look + 10) return null;
  const s = N - look, a = atrArr[N - 1];
  let iLo = s, iHi = s;
  for (let i = s; i < N; i++) { if (bars[i].l < bars[iLo].l) iLo = i; if (bars[i].h > bars[iHi].h) iHi = i; }
  if (isNaN(a) || bars[iHi].h - bars[iLo].l < 2 * a) return null;
  const vAt = i => { let t = 0, n = 0; for (let k = Math.max(0, i - 2); k <= Math.min(N - 1, i + 2); k++) { t += bars[k].v; n++; } return t / n; };
  const avg = (x, y) => { let t = 0; for (let k = x; k <= y; k++) t += bars[k].v; return t / (y - x + 1); };
  const notRising = avg(N - 3, N - 1) <= avg(N - 6, N - 4);
  const bear = iLo < iHi && iHi >= N - 5, bull = iHi < iLo && iLo >= N - 5;
  if (!(bear || bull) || !notRising) return null;
  // a láb előző csúcsa / alja (a mostani lökés előtt)
  const from = bear ? iLo : iHi, to = N - 6;
  if (to - from < 3) return null;
  let j = from;
  for (let i = from; i <= to; i++) if (bear ? bars[i].h > bars[j].h : bars[i].l < bars[j].l) j = i;
  const k = bear ? iHi : iLo;
  if (k - j < 4) return null;
  if (bear ? bars[k].h <= bars[j].h : bars[k].l >= bars[j].l) return null;
  if (vAt(k) >= 0.7 * vAt(j)) return null;
  return { a: j, b: k, bear, live: true };
}

export function volDivergence(bars, len = 5, keep = 6, atrArr = null) {
  const sw = swings(bars, len), out = [];
  for (let k = 1; k < sw.hi.length; k++) {
    const a = sw.hi[k - 1], b = sw.hi[k];
    if (bars[b].h > bars[a].h && bars[b].v < bars[a].v) out.push({ a, b, bear: true });
  }
  for (let k = 1; k < sw.lo.length; k++) {
    const a = sw.lo[k - 1], b = sw.lo[k];
    if (bars[b].l < bars[a].l && bars[b].v < bars[a].v) out.push({ a, b, bear: false });
  }
  const res = out.sort((x, y) => x.b - y.b).slice(-keep);
  if (atrArr) { const lg = legDivergence(bars, atrArr); if (lg) res.push(lg); }
  return res;
}

export function volDivLayer(bars, divs) {
  return divs.map(d => ({ type: "line", pane: "vol", t1: bars[d.a].t, p1: bars[d.a].v * 1.08, t2: bars[d.b].t, p2: bars[d.b].v * 1.08,
    color: d.bear ? "#F23645" : "#089981", width: d.live ? 3 : 2, style: "dashed", arrow: !!d.live }));
}
// „Vol. div.” réteg Zsófi meghatározása szerint (2026-12-31 09:03, 14:30): az ár megy, a saját oszlopok fogynak. Vonal az áron és az oszlopok fölött, a kettő egy pár; a szűrőkhöz (ctx.voldiv) nem nyúl
// (2027-01-01) Zsófi 12-12 13:01 „az 5m medvés divergencia felesleges, 15m kellene, így csak szemetel”; 12-17 06:50 „a 15m csak megerősítésecske, az 1h érdekesebb, plusz 15mmel teleszemetel mindent”; 12-13 07:55 „az egynapos volumendivergencia is jelzett”; 12-29 20:47 „minden timeframehez a sajátját” → 5m / 15m charton csak a legutóbbi saját pár, mellette az 1h, 4h, 1D állása egy sorban
export function volDivSor(bars, barSec, hist, daily) { const W = bars.slice(-130), fe = Math.max(...W.map(b => b.h)), al = Math.min(...W.map(b => b.l)), o = []; for (const [k, s] of [["15m", 900], ["1h", 3600], ["4h", 14400], ["1D", 86400]]) { if (s < barSec) continue; const G = ((s === barSec ? bars : (hist && hist[k]) || (k === "1D" ? daily : null)) || []).filter(b => b.done !== false && b.v >= 0); if (G.length < 40) continue; let t = null; for (let i = G.length - 1; i > G.length - 7; i--) { const r = volRovid(G, i), d = r ? r.d : volTrend(G, i); if (d) { t = { d, n: G.length - 1 - i }; break; } } o.push(`${k} ${t ? (t.d < 0 ? "medvés ▼" : "bikás ▲") + (t.n ? ` (${t.n} gyertyája)` : " (most)") : "–"}`); } return o.length ? [{ type: "label", t: W[0].t, p: fe + 0.12 * (fe - al), text: `Volumendivergencia: ${o.join(" · ")}`, color: "#37474F", size: 11, align: "left", vAlign: "middle", bold: true }] : []; }
export function volDivUjLayer(bars, db = 300, max = 14) { const Z = bars.filter(b => b.done !== false && b.v >= 0), o = [], ki = []; let utolso = { "-1": -99, "1": -99 };
  for (let i = Math.max(20, Z.length - db); i < Z.length; i++) { const r = volRovid(Z, i), t = r ? 0 : volTrend(Z, i), d = r ? r.d : t; if (!d) continue; const a = r ? i - r.w + 1 : i - 7, u = o[o.length - 1]; if (u && u.d === d && a <= u.b) { u.b = i; continue; } o.push({ d, a, b: i }); }
  for (const x of o.slice(-max)) { const A = Z[x.a], B = Z[x.b], c = x.d < 0 ? "#F23645" : "#089981", q = b => x.d < 0 ? b.h : b.l; ki.push({ type: "line", t1: A.t, p1: q(A), t2: B.t, p2: q(B), color: c, width: 2, style: "solid" }, { type: "line", pane: "vol", t1: A.t, p1: A.v * 1.08, t2: B.t, p2: B.v * 1.08, color: c, width: 2, style: "dashed" }); }
  return ki; }
