// TBS / TWS – Turtle Body Soup / Turtle Wick Soup a CRT-n (Candle Range Theory), Zsófi képei szerint (2026-12-20 17:58: „ezekkel viszont
// kereskedtem, nagyon jó entry és exit”; 2026-12-24 12:12: „Majd a twst is építsd be.”).
//  Idősík-pár (a chart idősíkja a belépő): 5m → 1h CRT · 15m → 4h CRT · 1h → 1D CRT · 4h → 1W CRT.
//  1) régi csúcs (alj): egy gyertya kanóca, utána 2–6 gyertya BENT marad („2–6 candle inside – valid”);
//  2) söprés: a következő gyertya átmegy rajta – testtel zárva fölötte: TBS, csak kanóccal: TWS;
//  3) a söprés az előző HTF gyertya (CRT) csúcsát (alját) is kiviszi;
//  4) megerősítés: legfeljebb 8 gyertyán belül testtel zár vissza a régi csúcs ÉS a Model #1 alá (TBS: a söprő gyertya nyitója; TWS: a söprő gyertya alja).
//  TP1 = a CRT 50 %-a, TP2 = a CRT túlsó vége; érvénytelen a söprés kanócvégén túl. HTF gyertyánként és irányonként az első jel számít.
//  Csak lezárt gyertyákból számol, jövőbeli adat nélkül. ora: a jel a Quarterly Theory nyitói (01:30 / 07:30 / 13:30 / 19:30 NY) utáni 60 percben jött.
import { nyOffsetMin } from "./ny.js";
export const TBS_PAR = { 300: [3600, "1h", "5m"], 900: [14400, "4h", "15m"], 3600: [86400, "1D", "1h"], 14400: [604800, "1W", "4h"] };
export const QT_ORA = [90, 450, 810, 1170];
export function qtOra(t) { const m = (((Math.floor(t / 60000) + nyOffsetMin(t)) % 1440) + 1440) % 1440; return QT_ORA.some(q => (m - q + 1440) % 1440 < 60); }

export function tbsScan(bars, barSec, opt = {}) {
  const par = TBS_PAR[barSec]; if (!par) return { sig: [], alakul: [] };
  const B = bars.filter(b => b.done !== false), n = B.length, ms = barSec * 1000, hms = par[0] * 1000, sh = par[0] === 604800 ? 345600000 : 0, mx = opt.max ?? 8;
  const hk = t => Math.floor((t - sh) / hms) * hms + sh, H = [], hi0 = new Map(), futo = new Array(n);   // futo[i]: a futó HTF gyertya csúcsa / alja az i. gyertyáig
  for (let i = 0; i < n; i++) { const b = B[i], k = hk(b.t); let g = H[H.length - 1]; if (!g || g.t !== k) { g = { t: k, h: b.h, l: b.l }; hi0.set(k, H.length); H.push(g); } else { g.h = Math.max(g.h, b.h); g.l = Math.min(g.l, b.l); } futo[i] = { h: g.h, l: g.l }; }
  const C = [], alakul = [];
  for (const d of [-1, 1]) {
    const up = d < 0, hi = b => up ? b.h : -b.l, lo = b => up ? b.l : -b.h, op = b => up ? b.o : -b.o, cl = b => up ? b.c : -b.c, S = x => up ? x : -x;
    for (let s = Math.max(3, opt.from ?? 0); s < n; s++) {
      let r = -1; const x = B[s];
      let mxi = -Infinity; for (let q = s - 1; q >= Math.max(0, s - 7); q--) { if (s - q >= 3 && hi(B[q]) >= mxi) r = q; mxi = Math.max(mxi, hi(B[q])); }
      if (r < 0) continue; const ln = hi(B[r]); if (!(hi(x) > ln)) continue;
      const tbs = cl(x) > ln; if (!tbs && op(x) > ln) continue;
      let ext = hi(x), m1 = tbs ? op(x) : lo(x), kesz = -1, el = false, q = s + 1;
      for (; q < Math.min(n, s + 1 + mx); q++) { const y = B[q];
        if (!tbs) { if (cl(y) > ln) { el = true; break; } if (hi(y) > ext) { ext = hi(y); m1 = lo(y); continue; } } else ext = Math.max(ext, hi(y));
        if (cl(y) < m1 && cl(y) < ln) { kesz = q; break; } }
      const f = { d, ty: tbs ? "TBS" : "TWS", t0: B[r].t, ln: S(ln), ts: x.t, ext: S(ext), m1: S(m1), bent: s - r - 1 };
      const at = kesz >= 0 ? kesz : n - 1, k = hi0.get(hk(B[at].t)), P = k > 0 && H[k].t - H[k - 1].t === hms ? H[k - 1] : null; if (!P) continue;
      const F = futo[at], sop = up ? F.h > P.h && f.ext > P.h : F.l < P.l && f.ext < P.l; if (!sop) continue;
      Object.assign(f, { h: P.h, l: P.l, hT: P.t, tp1: (P.h + P.l) / 2, tp2: up ? P.l : P.h, htf: par[1], ltf: par[2] });
      if (kesz >= 0) C.push({ ...f, i: kesz, t: B[kesz].t, T: B[kesz].t + ms, px: B[kesz].c, hk: H[k].t, ora: qtOra(B[kesz].t + ms) });
      else if (!el && n - 1 - s < mx) alakul.push(f); } }
  C.sort((a, b) => a.i - b.i || a.d - b.d);
  const van = new Set(), sig = []; for (const f of C) { const k = f.hk + "|" + f.d; if (van.has(k)) continue; van.add(k); sig.push(f); }
  if (opt.kovet !== false) for (const f of sig) for (let q = f.i + 1; q < n; q++) { const b = B[q];
    if (f.d < 0 ? b.h > f.ext : b.l < f.ext) { f.vege = b.t; break; }
    if (!f.e1 && (f.d < 0 ? b.l <= f.tp1 : b.h >= f.tp1)) f.e1 = b.t;
    if (f.d < 0 ? b.l <= f.tp2 : b.h >= f.tp2) { f.e2 = b.t; break; } }
  return { sig, alakul: alakul.filter(f => !sig.some(g => g.hk === hk(B[n - 1].t) && g.d === f.d)) };
}

// rajz: a CRT sávja, a TBS/TWS vonal, a Model #1 és a célok; a kész, még élő jel vastag, a lezárult halvány
export function tbsLayer(bars, barSec, keep = 3) {
  const items = [], R = tbsScan(bars.slice(-1500), barSec), f2 = x => x.toFixed(2); if (!bars.length) return items; const last = bars[bars.length - 1].t, veg = last + barSec * 1000 * 8;
  const rajz = (f, elo) => { const col = f.d < 0 ? "#F23645" : "#089981", t2 = elo ? veg : (f.vege || f.e2 || last), ln = (t1, p, w, st, tt) => items.push({ type: "line", t1, p1: p, t2: tt ?? t2, p2: p, color: col, width: w, style: st });
    ln(f.t0, f.ln, elo ? 2 : 1, "solid");
    if (f.T && elo) { ln(f.ts, f.m1, 1, "dotted"); ln(f.T, f.tp1, 1, "dashed"); ln(f.T, f.tp2, 1, "dashed");
      items.push({ type: "label", t: veg, p: f.tp1, text: `TP1 ${f2(f.tp1)}${f.e1 ? " ✔" : ""}`, color: col, size: 10, align: "left", vAlign: "middle" }, { type: "label", t: veg, p: f.tp2, text: `TP2 ${f2(f.tp2)}`, color: col, size: 10, align: "left", vAlign: "middle" }); }
    items.push({ type: "label", t: f.ts, p: f.ext, text: `${f.ty} ${f.htf}${f.T ? (f.e2 ? " ✔✔" : f.vege ? " ✖" : f.e1 ? " ✔" : "") : " – alakul"}`, color: col, size: 11, bold: elo, align: "center", vAlign: f.d < 0 ? "above" : "below" }); };
  for (const f of R.sig.filter(f => f.vege || f.e2).slice(-keep)) rajz(f, false);
  for (const f of R.sig.filter(f => !f.vege && !f.e2 && last - f.T < 86400000 * (barSec >= 3600 ? 14 : 3)).slice(-keep)) rajz(f, true);
  for (const f of R.alakul) rajz(f, true);
  return items; }

// figyelő a robotnak: 15 perces záráskor a most megerősített 4h / 1D / 1W jelek (Telegram + napló). Az 5m → 1h pár csak a charton van (túl gyakori lenne).
//  TF: { "15m": gyertyák, "1h": …, "4h": … }, TH: a most zárult 15m gyertya vége. A cél nélkül maradt jel (a TP1-et már megerősítéskor elhagyta) nem kerül bele.
export function tbsFigyelo(TF, TH) { const out = [];
  for (const [k, s] of [["15m", 900], ["1h", 3600], ["4h", 14400]]) { if (TH % (s * 1000) || !TF[k]) continue; const B = TF[k].filter(b => b.t + s * 1000 <= TH).slice(-400).map(b => ({ ...b, done: true })); if (B.length < 60) continue;
    const { sig, alakul } = tbsScan(B, s); for (const x of sig) if (x.T === TH && x.d * (x.tp1 - x.px) >= 0.002 * x.px) out.push(x);
    if (s >= 3600 && alakul.length) { const e = new Set(tbsScan(B.slice(0, -1), s).alakul.map(x => x.hT + "|" + x.d)); for (const x of alakul) if (!e.has(x.hT + "|" + x.d) && x.d * (x.tp1 - x.m1) > 0) { e.add(x.hT + "|" + x.d); out.push({ ...x, T: 0 }); } } }
  return out; }
export function tbsSzoveg(x) { const f = p => (+p).toFixed(3).replace(".", ","), le = x.d < 0;
  return x.T ? { t: `🐢 ${x.ty} ${le ? "LEFELÉ" : "FELFELÉ"} – ${x.htf} CRT, megerősítve`, s: `ár ${f(x.px)}\n${x.ty === "TWS" ? "csak a kanóc" : "a test is"} kivitte: ${f(x.ln)} → ${f(x.ext)}, visszazárt a Model #1 (${f(x.m1)}) ${le ? "alá" : "fölé"}\nTP1 ${f(x.tp1)} (a CRT közepe) · TP2 ${f(x.tp2)} (a túlsó vég)\nérvénytelen: ${f(x.ext)} ${le ? "fölött" : "alatt"}${x.ora ? "\nQuarterly-óra: igen" : ""}` }
    : { t: `🐢 ${x.ty} alakul ${le ? "lefelé" : "felfelé"} – ${x.htf} CRT`, s: `söprés ${f(x.ext)}-ig · megerősítés: ${x.ltf} zárás ${f(x.m1)} ${le ? "alatt" : "fölött"}\nutána TP1 ${f(x.tp1)} · TP2 ${f(x.tp2)}` }; }
