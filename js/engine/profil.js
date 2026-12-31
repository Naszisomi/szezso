// ICT-PROFILOK SZABÁLYBÓL (2026-12-24 11:02, Zsófi: „fent van nálad minden ict profil, ha jobban meg tudod írni a mostaninál, az nagy előny. Plusz
//  használnia kellene milána indikátorát is a profilozáshoz.”). A régi (weekly.js) alak-hasonlóságot szorzott a múltbeli gyakorisággal, és a gyakoriság
//  elnyomta az alakot: 88 lezárt hétből 88-at „Consolidation Midweek Rally”-nek nevezett. Itt a NÉV a szabályból jön:
//  – HÉT: melyik New York-i napon (H–P) készült a hét alja és csúcsa (a 12 sablon névadója ez a nap);
//  – NAP: Dangstrat / O'Reilly lapja: az ázsiai sáv, és hogy London hogyan bánt vele (manipuláció, expanzió, mindkét szél, bent maradt);
//  – MILÁNA: a TDO / TLO / TWO nyitóvonal és az első FVG-k mint célok, a London végi távolságuk szerint.
//  Mellé a HYPE saját múltja kerül (profil-adat.js – ugyanezekkel a függvényekkel számolva: munka/profil/tabla.mjs), esetszámmal. Csak kijelzés.
import { milana, MILANA_DEFAULTS } from "../ind/milana.js";
import { nyClock } from "./ny.js";
import { PROFIL_ADAT as AD } from "./profil-adat.js";

const NAP = ["hétfő", "kedd", "szerda", "csütörtök", "péntek"], mx = q => Math.max(...q.map(x => x.h)), mn = q => Math.min(...q.map(x => x.l));

// ── HÉT ──
export function hetNapok(bars, ny) {      // [[{wd 1–5, o, h, l, c, n}], …] hetente, hétvége nélkül
  const W = [];
  for (let i = 0; i < bars.length; i++) { const wd = ny.wd[i], b = bars[i]; if (wd === 0 || wd === 6) continue;
    let w = W[W.length - 1]; if (!w || wd < w[w.length - 1].wd || b.t - w[0].t > 6 * 86400000) W.push(w = []);
    let d = w[w.length - 1]; if (!d || d.wd !== wd) w.push(d = { wd, t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, n: 0 });
    d.h = Math.max(d.h, b.h); d.l = Math.min(d.l, b.l); d.c = b.c; d.n++; }
  return W; }
export function hetAllas(w) {             // w: az eddigi napok (H-tól); alj / csúcs napja (0 = hétfő)
  let lo = 0, hi = 0; w.forEach((d, i) => { if (d.l < w[lo].l) lo = i; if (d.h > w[hi].h) hi = i; });
  const L = w[lo], H = w[hi], C = w[w.length - 1].c, dir = lo < hi ? 1 : lo > hi ? -1 : C >= (L.l + H.h) / 2 ? 1 : -1; return { lo, hi, dir, key: `${w.length}|${lo}|${hi}` }; }
export function hetNev(w, a = hetAllas(w)) {
  const d = a.dir, k = d > 0 ? a.lo : a.hi, B = d > 0 ? "Bullish" : "Bearish", s = d > 0 ? "Low" : "High", ext = x => d > 0 ? x.l : x.h, both = i => i > 0 && w[i].h > w[i - 1].h && w[i].l < w[i - 1].l;
  if (k === 1) return `Classic Tuesday ${s} of the Week`;
  if (k === 2) { const e = w[1].c - w[0].o, f = d * (ext(w[1]) - ext(w[0])) < 0 && d * e < 0; return f ? `Wednesday Weekly Reversal ${B}` : `Wednesday ${s} of the Week`; }   // két nap ellentétes menet után fordul
  if (k === 3) return both(1) || both(2) ? `Seek & Destroy ${B} Friday` : `Consolidation Thursday Reversal ${B}`;                                      // a hét közepén mindkét szélt kiszedték
  if (k === 4) return `pénteki ${d > 0 ? "alj" : "csúcs"} – nincs rá sablon`;
  const o = d > 0 ? a.hi : a.lo; return o >= 3 && w.length > 3 && d * ((d > 0 ? w[2].h : w[2].l) - (d > 0 ? mx(w.slice(0, 2)) : mn(w.slice(0, 2)))) <= 0 ? `Consolidation Midweek Rally ${B}` : `hétfői ${d > 0 ? "alj" : "csúcs"} – a hétnek ez a széle már hétfőn megvolt`; }

// ── NAP ── (NY idő: Ázsia 20–24, London 02–05; a mérés London végétől 17:00-ig, magyar idő szerint télen 11:00–23:00)
export const AZS = 1200, LK = 120, LV = 300, VEG = 1020;
export function to15(bars, barSec) { if (barSec === 900 || barSec > 900 || 900 % barSec) return bars;
  const o = []; for (const b of bars) { const t = Math.floor(b.t / 900000) * 900000, l = o[o.length - 1]; if (l && l.t === t) { l.h = Math.max(l.h, b.h); l.l = Math.min(l.l, b.l); l.c = b.c; l.done = b.done; } else o.push({ t, o: b.o, h: b.h, l: b.l, c: b.c, done: b.done }); }
  return o; }
export function napAllasok(bars, ny) {    // naponként: Ázsia és London sávja, állapota; az utolsó lehet félkész
  const D = [], ra = [], av = a => a.reduce((x, y) => x + y, 0) / a.length; let a = null, d = null;
  for (let i = 0; i < bars.length; i++) { const b = bars[i], m = ny.min[i];
    if (m >= AZS) { if (!a || b.t - a[0].t > 5 * 3600000) a = []; a.push(b); continue; }
    if (a && a.length && (!d || d.key !== ny.day[i]) && b.t - a[0].t < 6 * 3600000) { const h = mx(a), l = mn(a), r = h - l, q = ra.length > 5 ? r / av(ra.slice(-20)) : 1, k = (a[a.length - 1].c - a[0].o) / (r || 1); ra.push(r);
      d = { key: ny.day[i], t: b.t, i, aH: h, aL: l, A: q >= 1.3 && Math.abs(k) >= 0.5 ? (k > 0 ? "XU" : "XD") : "R", L: [], S: null, kesz: false, N: [] }; D.push(d); a = null; }
    if (!d || d.key !== ny.day[i]) continue;
    if (m >= LK && m < LV) { d.L.push(b); const lH = mx(d.L), lL = mn(d.L), c = b.c, u = lH > d.aH, n = lL < d.aL; Object.assign(d, { lH, lL, px: c, S: u && n ? "SD" : u ? (c > d.aH ? "EU" : "MH") : n ? (c < d.aL ? "ED" : "ML") : "C" }); }
    if (m >= LV && d.L.length) { d.kesz = true; if (d.tv == null) d.tv = b.t; if (m < VEG) d.N.push(b); else d.vege = true; } }
  return D; }
export function napNev(d) { const A = d.A === "R" ? "Ázsia sáv" : `Ázsia expanzió ${d.A === "XU" ? "fel" : "le"}`, S = d.S, f = S === "EU" || S === "MH" ? "fel" : "le";
  if (!S) return `${A} → London még nem kezdődött`;
  if (S === "SD") return `${A} → London mindkét szélt kiszedte → Search & Destroy`;
  if (S === "ML" || S === "MH") return `${A} → London manipuláció ${f} → New York-i fordulás ${S === "ML" ? "fel" : "le"}`;
  if (S === "C") return d.A === "R" ? `${A} → London a sávon belül → New York söpör, aztán indul` : `${A} → London konszolidáció → New York-i folytatás ${d.A === "XU" ? "fel" : "le"}`;
  return `${A} → London expanzió ${f} → New York-i konszolidáció`; }

// ── KIVETÍTÉS LONDON UTÁN ── (Zsófi 2026-12-31 20:03–20:04: „Azt is megmutatja, hogy mi a táv fel.” · „A különböző verziók. És mindig new yorkot kell lekereskedni.” · „a london utáni kivetítések mindent megmutatnak”)
//  TAV: a két év napjain London zárásától 23:00-ig megtett út föl és le, az ázsiai + londoni sáv arányában: [eset, föl közép, föl felső negyed, le közép, le felső negyed]
//  lap: a Dangstrat-lap (077.png) kivetítése, a londoni / ázsiai sáv magasságában kimérve; d: a rajzolt New York-i irány. Csak kijelzés és üzenet
export const TAV = { MH: [96, 0.59, 1.14, 0.61, 1.09], ML: [117, 0.77, 1.27, 0.73, 1.21], EU: [191, 0.44, 0.88, 0.56, 0.91], ED: [151, 0.41, 0.77, 0.48, 0.82], C: [150, 0.62, 1.04, 0.72, 1.30], SD: [36, 0.63, 1.28, 0.56, 0.95] };
// lapKi: a lap kivetítése a mért sávokra. id: 1 fordulás, 2 folytatás, 3 konszolidáció, 4 Search & Destroy, 5 Ázsia sáv + London bent (O'Reilly); d: New York iránya (0: attól függ, melyik szélt söpri előbb)
//  p: a cél (d = 0-nál [fent, lent]); el: a megelőző ellenirányú szúrás; szel: a söprendő szélek [fent, lent] (d = 0). A számok a lapokról képpontban mérve (munka/ny-profil-1231/SZABALY.md)
export function lapKi({ A, S, aH, aL, lH, lL }) { const L = lH - lL, Q = aH - aL; if (!(L >= 0) || !S) return null;
  if (S === "MH") return { id: 1, d: -1, p: [lL - 1.3 * L] }; if (S === "ML") return { id: 1, d: 1, p: [lH + 1.3 * L] };
  if (S === "EU") return { id: 3, d: -1, p: [lH - 0.38 * L] }; if (S === "ED") return { id: 3, d: 1, p: [lL + 0.5 * L] };
  if (S === "SD") return { id: 4, d: 0, p: [lH + 0.25 * L, lL - 0.25 * L], szel: [lH, lL] };
  if (A === "XU") return { id: 2, d: 1, p: [lH + 0.68 * L], el: lL - 0.68 * L }; if (A === "XD") return { id: 2, d: -1, p: [lL - 0.87 * L], el: lH + 0.71 * L };
  return { id: 5, d: 0, p: [aH + 0.24 * Q, aL - 0.24 * Q], szel: [aH, aL] }; }
// a többi anyag (Reza Bagheri: Daily / Session Profiles) neve ugyanarra a változatra
export const MASNEV = { MH: "Classic Sell Day", ML: "Classic Buy Day", EU: "London Swing (fel), NY-ban kifullad", ED: "London Swing (le), NY-ban kifullad", SD: "Seek & Destroy", C: "Range to NY / hírre söprés" };
export function napTav(d) { const T = TAV[d.S], px = d.px, lap = T && lapKi(d); if (!lap || !(d.lH > 0)) return null; const R = Math.max(d.aH, d.lH) - Math.min(d.aL, d.lL);
  return { n: T[0], fel: px + T[1] * R, felS: px + T[2] * R, le: px - T[3] * R, leS: px - T[4] * R, lap }; }

// ── NEW YORK-I FORDULÓ ── (2026-12-30, Zsófi: „Aztán MINDENT összegezz, építsd be.”; Reza Bagheri, ICT Trend Reversal 7. pont) – csak kijelzés
//  fel (dir 1): 00:00–02:30 NY-ig az ár az ázsiai csúcs fölé szúr, London (02–05) az ázsiai alj alá viszi, és 03:00 után nincs új csúcs; tükre lefelé (dir -1).
//  sop: 07:00 NY-ig a tegnapi (20–20 NY) aljat / csúcsot is kiszedte. A 07–16 NY közti kimenet a kész napoknál: vissza (Ázsia túlsó széléig), tul (a reggeli szélsőn túl), uj (előbb új szélső), jo (07:00-hoz képest a forduló irányába zárt).
export function nyFordulok(bars, ny) { const D = [], add = (o, b) => { if (!o) return { h: b.h, l: b.l, c: b.c }; o.h = Math.max(o.h, b.h); o.l = Math.min(o.l, b.l); o.c = b.c; return o; }; let d = null;
  for (let i = 0; i < bars.length; i++) { const b = bars[i], m = ny.min[i]; if (!d || (m >= AZS && b.t - d.t > 5 * 3600000)) { D.push(d = { t: b.t, n: 0, teli: m === AZS }); }
    d.n++; d.v = b.t; d.E = add(d.E, b); const z = m >= AZS ? "A" : m < 150 ? "F" : null; if (z) d[z] = add(d[z], b);
    if (m >= LK && m < LV) { d.L = add(d.L, b); if (m >= 180) d.K = add(d.K, b); } if (m >= LK && m < 420) d.S = add(d.S, b); if (m >= 420 && m < 960) d.N = add(d.N, b); if (m >= 420 && m < AZS) d.ny = true; if (m >= LV && m < AZS) d.lv = true; }
  D.forEach((d, i) => { const e = D[i - 1], { A, F, L, K, S, N } = d; d.dir = 0; if (!d.teli || !A || !F || !L || !K || !e || !e.teli || d.t - e.t > 26 * 3600000) return;
    d.dir = F.h > A.h && L.l < A.l && K.h < F.h ? 1 : F.l < A.l && L.h > A.h && K.l > F.l ? -1 : 0; const u = d.dir > 0; if (!d.dir) return;
    Object.assign(d, { pd: u ? e.E.l : e.E.h, sz: u ? S.l : S.h, cel: u ? A.h : A.l, cs: u ? F.h : F.l }); d.sop = u ? d.sz <= d.pd : d.sz >= d.pd;
    if (N) Object.assign(d, { vissza: u ? N.h >= d.cel : N.l <= d.cel, tul: u ? N.h >= d.cs : N.l <= d.cs, uj: u ? N.l < d.sz : N.h > d.sz, jo: u ? N.c > S.c : N.c < S.c }); });
  return D; }

export function fordSzoveg(g, F = AD.ford) { const u = g.dir > 0, w = u ? "aljat" : "csúcsot", q = F && F[(u ? "fel" : "le") + (g.sop ? "S" : "N")];
  return { dir: g.dir, sop: g.sop, kesz: !!g.ny, pd: g.pd, cel: g.cel, cs: g.cs, sz: g.sz, vissza: !!g.vissza, tul: !!g.tul, nev: `New York-i forduló ${u ? "fel" : "le"} – ${g.sop ? `a tegnapi ${w} kiszedte` : `a tegnapi ${w} ${g.ny ? "13:00-ig" : "még"} nem szedte ki`}`,
    text: q ? `${q[0]} ilyen napból ${u ? "feljebb" : "lejjebb"} zárt ${q[1]}, visszaért az ázsiai ${u ? "csúcsig" : "aljig"} ${q[2]}, előbb új ${u ? "aljat" : "csúcsot"} csinált ${q[3]} (13–22 óra${g.ny ? "" : ", ha 13-ig így marad"})${q[0] < 30 ? " – kevés eset" : ""}` : "" }; }

// ── MILÁNA ── a nyitóvonalak és az első FVG-k a t időpontban ismert állapotban; az FVG-nek az árhoz közelebbi széle a cél
export function milSzintek(bars15) { const it = milana(bars15, 900, { ...MILANA_DEFAULTS, days: 5000, labels: false }).items, nev = Object.fromEntries(MILANA_DEFAULTS.opens.map(o => [o.color, o.name])), O = [];
  for (const x of it) { if (x.type === "line") O.push({ n: nev[x.color], t: x.t1, p1: x.p1, p2: x.p1 }); else if (x.type === "box") O.push({ n: x.text, t: x.t1 + 3 * 900000, p1: x.p1, p2: x.p2 }); }
  return O.filter(x => /^(TDO|TLO|TWO)/.test(x.n)).sort((x, y) => x.t - y.t); }
export function milCelok(O, t, px) { const L = {}; for (const x of O) { if (x.t > t) break; L[x.n] = x; }
  return Object.values(L).filter(x => /^TWO/.test(x.n) || t - x.t < 20 * 3600000).map(x => { const p = px > x.p1 ? x.p1 : px < x.p2 ? x.p2 : null; return p && { n: x.n, p, e: Math.abs(p / px - 1) * 100 }; }).filter(x => x && x.e > 0); }
export const milSav = e => e <= 0.5 ? 0 : e <= 1 ? 1 : e <= 2 ? 2 : e <= 4 ? 3 : -1;

// ── a futó hét és nap ──
const ar = x => x && x[1] ? `${x[0]} / ${x[1]} nap (${Math.round(100 * x[0] / x[1])} %)` : "–", egys = x => !!x && x[1] >= 30 && x[2] != null && Math.abs(x[2] - x[3]) <= 12 && (Math.min(x[2], x[3]) >= 65 || Math.max(x[2], x[3]) <= 35);
export function profil(bars, barSec, ny) {
  if (barSec > 3600 || bars.length < 100) return null; const now = bars[bars.length - 1].t + barSec * 1000, R = { nap: null, het: null };
  const W = hetNapok(bars, ny), w = W[W.length - 1];
  // hétfői kezdet nélküli (levágott) hétre nincs név; hétvégén a lezárt H–P hét marad
  if (w && w[0].wd === 1 && w.every((d, i) => d.wd === i + 1)) { const a = hetAllas(w), s = AD.het[a.key], u = w[w.length - 1], full = u.n >= Math.floor(23 * 3600 / barSec), jo = a.dir > 0 ? s && s[1] : s && s[2];
    const up = s && s[0] >= 10 ? s[3] / s[0] : 0.5, ir = w.length < 5 && up >= 0.7 ? 1 : w.length < 5 && up <= 0.3 ? -1 : 0;
    R.het = { days: w.length, nev: hetNev(w, a), dir: ir, alap: a.dir, felkesz: !full, lo: { nap: NAP[a.lo], p: w[a.lo].l }, hi: { nap: NAP[a.hi], p: w[a.hi].h }, n: s ? s[0] : 0, p: s ? jo / s[0] : 0,
      text: s && w.length < 5 ? `${s[0]} ilyen hétből az alj ${s[1]}, a csúcs ${s[2]} hétben maradt meg péntekig; a péntek ${s[3]} hétben zárt feljebb${s[0] < 10 ? " – kevés eset" : ""}` : w.length < 5 ? "ilyen hét még nem volt a mérésben" : "a hét öt napja megvan" }; }
  const B = to15(bars, barSec), n15 = B === bars ? ny : nyClock(B), D = napAllasok(B, n15), d = D[D.length - 1];
  if (d && now - d.t < 30 * 3600000) { const s = d.S && AD.nap[d.S], N = { nev: napNev(d), S: d.S, A: d.A, kesz: d.kesz, aH: d.aH, aL: d.aL, lH: d.lH, lL: d.lL, sorok: [], cel: [] };
    if (s && d.kesz) { const hit = (f) => d.N.some(f), sor = (nev, p, x, m) => N.sorok.push({ nev, p, x, meg: m, egy: egys(x), text: `${nev} ${ar(x)}` });
      sor("új csúcs a londoni fölött", d.lH, s.uH, hit(b => b.h > d.lH)); sor("a londoni alj alá", d.lL, s.uL, hit(b => b.l < d.lL));
      if (d.S === "EU") sor("vissza az ázsiai csúcsig", d.aH, s.az, hit(b => b.l <= d.aH)); if (d.S === "ED") sor("vissza az ázsiai aljig", d.aL, s.az, hit(b => b.h >= d.aL));
      if (barSec <= 900) for (const c of milCelok(milSzintek(B), d.tv - 1, d.px)) { const k = milSav(c.e), x = k >= 0 && AD.mil[c.n] && AD.mil[c.n][k]; if (x) N.cel.push({ ...c, x, egy: egys(x), meg: hit(b => b.l <= c.p && b.h >= c.p), text: `${c.n} ${ar(x)}` }); } }
    { const F = nyFordulok(B, n15), g = F[F.length - 1]; if (g && g.dir && now - g.t < 24 * 3600000 && g.lv) N.ford = fordSzoveg(g); }
    R.nap = N; }
  return R; }

// a régi heti hívás felülete (ctx.week): lista egy névvel; dir csak ott, ahol a múlt egységes (különben 0)
export function weeklyProfile(bars, barSec, ny, R = profil(bars, barSec, ny)) { const h = R && R.het; if (!h) return null;
  return { days: h.days, list: [{ name: h.nev + (h.felkesz ? " (a mai nap még félkész)" : ""), dir: h.dir, alap: h.alap, p: h.p, text: h.text }], dir: h.dir, restPath: [] }; }
