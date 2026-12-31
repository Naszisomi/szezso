// Mérés (HYPE 2025.05–2026.11, belépő a jel utáni nyitáskor, stop a Spring/UTAD/LPS szélén túl, cél a tartomány túloldala
//  vagy egy tartományszélesség): 15m és 1h-n díjak után mínuszos (főleg a UTAD-shortok); 4h-n a Spring (akkumuláció)
//  6-ból 5-ször célba ért, az LPSY (disztribúció) 7-ből 3-szor, +0,8 R átlaggal – kevés eset. Ezért jelölő és háttér, nem belépő.
// Wyckoff 2 – esemény-sorrendes (ok-okozati, előretekintés nélküli) felismerés Zsófi sémái alapján.
//  Tartomány: egy trendláb végén kifulladás (SC / BC: a láb szélső gyertyája nagy volumennel), utána AR (automatikus
//  visszapattanás), a kettő adja a tartományt. Fázisok: A (SC/BC, AR, ST), B (tartományon belül), C (Spring / UTAD),
//  D (SOS / SOW és LPS / LPSY), E (kilépés a tartományból).
//  Típus: lefelé jövő láb után felfelé kitörés = akkumuláció, lefelé = redisztribúció;
//         felfelé jövő láb után felfelé = re-akkumuláció, lefelé = disztribúció.
//  Jelek: long – Spring (C), LPS (D); short – UTAD (C), LPSY (D) – a shortolható szakaszok a disztribúció és a
//  redisztribúció C–D fázisa.
import { atr } from "./gaps.js";

const TYPE = (prior, out) => prior < 0 ? (out > 0 ? "akkumuláció" : "redisztribúció") : (out > 0 ? "re-akkumuláció" : "disztribúció");

export function wyckoffScan(bars, cfg = {}) {
  const N = bars.length, A = atr(bars, 14), LEG = cfg.leg ?? 40, out = { ranges: [], signals: [] };
  if (N < 80) return out;
  const vAvg = new Array(N).fill(0); { let s = 0; for (let i = 0; i < N; i++) { s += bars[i].v; if (i >= 50) s -= bars[i - 50].v; vAvg[i] = s / Math.min(i + 1, 50); } }
  let R = null;
  const ev = (k, i, extra = {}) => { R.events.push({ k, i, t: bars[i].t, p: extra.p ?? (/(SC|ST|Spring|LPS$|SOW|LPSY|AR_lo)/.test(k) ? bars[i].l : bars[i].h), ...extra }); };
  const sig = (k, i, dir, stop, target) => { const s = { k, i, t: bars[i].t, dir, stop, target, range: R.id, type: R.type, phase: R.phase }; out.signals.push(s); R.signals.push(s); };
  let id = 0;
  for (let i = 52; i < N; i++) {
    const b = bars[i], a = A[i] || (b.h - b.l);
    if (b.done === false) break;
    // 1) új tartomány: a 2 gyertyával korábbi gyertya a láb szélső pontja, nagy volumennel, és azóta nem lett újabb szélső pont
    const c = i - 2;
    if (!R || R.phase === "E" || R.dead) {
      for (const d of [-1, 1]) {                       // d = -1: lefelé jövő láb végén SC; +1: felfelé jövő láb végén BC
        const x = bars[c], from = Math.max(0, c - LEG);
        const ext = d < 0 ? x.l : x.h; let ok = x.v > 1.8 * vAvg[c - 1];
        for (let k = from; k < c && ok; k++) if (d < 0 ? bars[k].l < ext : bars[k].h > ext) ok = false;
        for (let k = c + 1; k <= i && ok; k++) if (d < 0 ? bars[k].l < ext : bars[k].h > ext) ok = false;
        const leg = d < 0 ? bars[from].c - ext : ext - bars[from].c;
        if (ok && leg > 4 * a) {
          if (R && !R.dead && R.phase !== "E") R.dead = true;
          R = { id: ++id, prior: d, start: c, lo: d < 0 ? ext : null, hi: d > 0 ? ext : null, arExt: d < 0 ? -Infinity : Infinity, arI: null, phase: "A", type: d < 0 ? "akkumuláció?" : "disztribúció?", events: [], signals: [] };
          out.ranges.push(R); ev(d < 0 ? "SC" : "BC", c);
          break;
        }
      }
      if (!R || R.dead || R.phase === "E") continue;
      if (R.start === c) continue;
    }
    // 2) AR: a visszapattanás csúcsa (SC után) / alja (BC után); akkor kész, ha az ár a pattanás felét visszaadta vagy 10 gyertya óta nincs új szélső
    if (R.phase === "A" && R.arI == null || (R.phase === "A" && R.arDone !== true)) {
      if (R.prior < 0 ? b.h > R.arExt : b.l < R.arExt) { R.arExt = R.prior < 0 ? b.h : b.l; R.arAt = i; }
      const climax = R.prior < 0 ? R.lo : R.hi, half = climax + (R.arExt - climax) / 2;
      if (R.arAt != null && (i - R.arAt >= 10 || (R.prior < 0 ? b.c < half : b.c > half))) {
        R.arDone = true; R.arI = R.arAt;
        if (R.prior < 0) R.hi = R.arExt; else R.lo = R.arExt;
        const w = R.hi - R.lo;
        if (!(w >= 2 * a && w <= 15 * a)) { R.dead = true; continue; }
        R.w = w; ev(R.prior < 0 ? "AR" : "AR_lo", R.arI);
      }
      continue;
    }
    if (R.dead) continue;
    const w = R.w, lo = R.lo, hi = R.hi;
    // 3) B fázis: ST-k (a kifulladás szintjének újratesztje kisebb volumennel)
    if (R.phase === "A" || R.phase === "B") {
      if (R.prior < 0 && b.l <= lo + 0.15 * w && b.l >= lo - 0.1 * a && b.v < bars[R.start].v && !R.events.some(e => e.k === "ST")) { ev("ST", i); R.phase = "B"; }
      if (R.prior > 0 && b.h >= hi - 0.15 * w && b.h <= hi + 0.1 * a && b.v < bars[R.start].v && !R.events.some(e => e.k === "ST")) { ev("ST", i, { p: b.h }); R.phase = "B"; }
      if (i - R.arI > 5 && R.phase === "A") R.phase = "B";
    }
    // 4) C fázis: Spring (kanóc a tartomány alá, visszazárás belülre) / UTAD (kanóc fölé, visszazárás belülre)
    if (R.phase === "B" || R.phase === "C") {
      if (b.l < lo - 0.1 * a && b.c > lo) { ev("Spring", i); R.phase = "C"; R.springLo = b.l; R.type = R.prior < 0 ? "akkumuláció?" : "re-akkumuláció?"; sig("Spring", i, 1, b.l - 0.1 * a, hi); }
      else if (b.h > hi + 0.1 * a && b.c < hi) { ev("UTAD", i); R.phase = "C"; R.utadHi = b.h; R.type = R.prior > 0 ? "disztribúció?" : "redisztribúció?"; sig("UTAD", i, -1, b.h + 0.1 * a, lo); }
    }
    // 5) D fázis: SOS / SOW – zárás a tartományon túl átlag feletti volumennel
    if (R.phase !== "D" && R.phase !== "E") {
      if (b.c > hi + 0.2 * a && b.v > 1.3 * vAvg[i - 1]) { ev("SOS", i); R.phase = "D"; R.out = 1; R.type = TYPE(R.prior, 1); R.dIdx = i; R.dExt = b.l; }
      else if (b.c < lo - 0.2 * a && b.v > 1.3 * vAvg[i - 1]) { ev("SOW", i); R.phase = "D"; R.out = -1; R.type = TYPE(R.prior, -1); R.dIdx = i; R.dExt = b.h; }
      else if (b.c > hi + 1 * a || b.c < lo - 1 * a) { R.dead = true; continue; }   // volumen nélküli kitörés: nem tekintjük Wyckoffnak
      continue;
    }
    // 6) LPS / LPSY: visszateszt a tartomány széléig, ami megtartja; E: az ár egy tartományszélességnél messzebb jár
    if (R.phase === "D") {
      if (R.out > 0) {
        R.dExt = Math.min(R.dExt, b.l);
        if (!R.lps && b.l <= hi + 0.3 * a && b.l >= hi - 0.35 * w && b.c > hi) { R.lps = i; ev("LPS", i); sig("LPS", i, 1, Math.min(R.dExt, b.l) - 0.3 * a, hi + w); }
        if (b.c < hi - 0.5 * w) R.dead = true;
        if (b.c > hi + w) { R.phase = "E"; ev("E", i, { p: b.c }); }
      } else {
        R.dExt = Math.max(R.dExt, b.h);
        if (!R.lpsy && b.h >= lo - 0.3 * a && b.h <= lo + 0.35 * w && b.c < lo) { R.lpsy = i; ev("LPSY", i); sig("LPSY", i, -1, Math.max(R.dExt, b.h) + 0.3 * a, lo - w); }
        if (b.c > lo + 0.5 * w) R.dead = true;
        if (b.c < lo - w) { R.phase = "E"; ev("E", i, { p: b.c }); }
      }
    }
    if (i - R.start > (cfg.maxLife ?? 400)) R.dead = true;
  }
  return out;
}

// a legutolsó élő tartomány (a chart és a szabályok számára)
export function wyckoffNow(bars) {
  const s = wyckoffScan(bars), R = s.ranges.filter(r => !r.dead).pop();
  if (!R || !R.w) return null;
  return { type: R.type, phase: R.phase, lo: R.lo, hi: R.hi, events: R.events.map(e => e.k), dir: R.out ?? (R.phase === "C" ? (R.events.at(-1).k === "Spring" ? 1 : -1) : 0), signals: R.signals };
}

const COL = { akk: "#089981", dis: "#F23645" };
export function wyckoffLayer(bars, scan, keep = 3) {
  const items = [], rs = scan.ranges.filter(r => r.w).slice(-keep), last = bars[bars.length - 1].t;
  for (const R of rs) {
    const up = /akkumul/.test(R.type), col = up ? COL.akk : COL.dis, t1 = R.events.length ? Math.max(R.events.at(-1).t, R.dead || R.phase === "E" ? R.events.at(-1).t : last) : last;
    items.push({ type: "box", t1: bars[R.start].t, t2: t1, p1: R.lo, p2: R.hi, bg: col + "18", border: col, borderWidth: 1 });
    items.push({ type: "label", t: bars[R.start].t, p: R.hi, text: `Wyckoff: ${R.type} · ${R.phase} fázis`, color: col, size: 11, align: "left", vAlign: "above", bold: true });
    // (2026-12-31) több UTAD / Spring ugyanazon a szélen: egy címke a legszélsőnél, ×n
    const E1 = []; for (const e of R.events) { const u = E1.find(x => x.k0 === e.k && /UTAD|Spring|LPSY|LPS|SOW|SOS/.test(e.k)); if (u) { u.db++; if (/UTAD|LPSY|SOS/.test(e.k) ? e.p > u.p : e.p < u.p) { u.p = e.p; u.t = e.t; } u.k = `${u.k0} ×${u.db}`; } else E1.push({ ...e, k0: e.k, db: 1 }); }
    for (const e of E1) if (e.k !== "E") items.push({ type: "label", t: e.t, p: e.p, text: e.k.replace("AR_lo", "AR"), color: /Spring|LPS$|SOS|SC/.test(e.k) ? COL.akk : /UTAD|LPSY|SOW|BC/.test(e.k) ? COL.dis : "#555", size: 11, align: "center", vAlign: /(SC|ST|Spring|LPS$|AR_lo)/.test(e.k) && !(R.prior > 0 && e.k === "ST") ? "below" : "above", bold: /Spring|UTAD|LPS/.test(e.k) });
  }
  return items;
}
