// CRT (Candle Range Theory) 3 gyertyás minták és a 3 gyertyás volumendivergencia – Zsófi leírása szerint:
//  klasszikus CRT: 1. tartomány, a 2. kanóccal kisöpri az 1. alját/tetejét és visszazár a tartományba, a 3. az indulás;
//  késleltetett CRT: a 2. törzzsel kint zár, a 3. húzza vissza a tartományba (magasabb idősíkon egy kanóc);
//  szökőgyertya (expansion / displacement): a 3. erős test (≥ 1 ATR) a jel irányába.
//  „A második gyertya volumennel esik → a harmadik plusz”: a 2. volumene nagyobb az 1.-nél és az átlag 1,5-szöröse → erős jel.
// Mérés (HYPE 2025.05–2026.11): önmagában gyenge – a 4h klasszikus CRT nagy volumenű 2. gyertyával 67 %-ban érte el
// az 1. gyertya túloldalát a 2. kanóca előtt (n 142), a többi változat díjak után mínuszos. Ezért csak jelölő, nem belépő.
export function crtSignals(bars, atrArr, from = 0) {
  const out = [], N = bars.length;
  for (let i = Math.max(from, 22); i < N - 1; i++) {
    const c1 = bars[i - 1], c2 = bars[i], c3 = bars[i + 1];
    if (c3.done === false) continue;
    let av = 0; for (let k = i - 20; k < i; k++) av += bars[k].v; av /= 20;
    const strong = c2.v > c1.v && c2.v > 1.5 * av;
    for (const d of [1, -1]) {
      const sweep = d > 0 ? c2.l < c1.l && c2.c > c1.l && c2.c < c1.h : c2.h > c1.h && c2.c < c1.h && c2.c > c1.l;
      const del = d > 0 ? c2.c < c1.l && c3.c > c1.l && c3.c < c1.h : c2.c > c1.h && c3.c < c1.h && c3.c > c1.l;
      const exp = d * (c3.c - c3.o) >= (atrArr[i] || Infinity);
      if (sweep && (strong || exp)) out.push({ i, dir: d, kind: exp ? "CRT + szökő" : "CRT", strong, target: d > 0 ? c1.h : c1.l, stop: d > 0 ? c2.l : c2.h });
      else if (del && strong) out.push({ i: i + 1, dir: d, kind: "késl. CRT", strong, target: d > 0 ? c1.h : c1.l, stop: d > 0 ? Math.min(c2.l, c3.l) : Math.max(c2.h, c3.h) });
    }
  }
  return out;
}
// 3 gyertyás volumendivergencia: 3 egymás utáni magasabb csúcs csökkenő volumennel (medve) / alacsonyabb mélypont (bika)
export function vol3(bars, from = 0) {
  const out = [];
  for (let i = Math.max(from, 2); i < bars.length; i++) {
    const x = bars[i - 2], y = bars[i - 1], z = bars[i]; if (z.done === false) continue;
    if (y.h > x.h && z.h > y.h && y.v < x.v && z.v < y.v) out.push({ a: i - 2, b: i, bear: true, three: true });
    if (y.l < x.l && z.l < y.l && y.v < x.v && z.v < y.v) out.push({ a: i - 2, b: i, bear: false, three: true });
  }
  return out;
}
export function crtLayer(bars, sigs) {
  return sigs.map(s => ({ type: "label", t: bars[s.i].t, p: s.dir > 0 ? bars[s.i].l : bars[s.i].h, text: (s.dir > 0 ? "▲ " : "▼ ") + s.kind + (s.strong ? " ·V" : ""),
    color: s.dir > 0 ? "#089981" : "#F23645", size: 11, align: "center", vAlign: s.dir > 0 ? "below" : "above", bold: s.strong }));
}

// ── CRT A LAP SZERINT (2026-12-31; rajzok/2026-12-14/kepek/098.jpg: 1. CRT-gyertyák, 2. kulcsszintek: OB · régi csúcs (OHP) · FVG · régi alj (OLP) · visszautasítás; Zsófi 12-14 11:51: „crt indikátornak is van hatóköre”, 12-28 14:11: „alatta, felette zár”)
//  1. a nagyobb idősík ELŐZŐ lezárt gyertyája a tartomány: CRT-csúcs, 50 %, CRT-alj, és mit tett vele a mostani: söpörte és visszazárt / fölötte / alatta zár / belül
//  2. a 3 gyertyás jel mellé kiírja, melyik kulcsszintnél volt; ami semelyiknél sem, az halvány
const CP = { 300: ["1h", 3600], 900: ["4h", 14400], 3600: ["1D", 86400], 14400: ["1W", 604800] }, f5 = x => (+x.toPrecision(5)).toString();
export function crtTart(bars, barSec, hist) { const p = CP[barSec]; if (!p) return null; const ms = p[1] * 1000, H = 2592e5, kz = t => ms === 6048e5 ? Math.floor((t + H) / ms) * ms - H : Math.floor(t / ms) * ms, G = []; const src = bars; for (const b of src) { const k = kz(b.t), g = G[G.length - 1]; if (!g || g.t !== k) G.push({ t: k, o: b.o, h: b.h, l: b.l, c: b.c }); else { g.h = Math.max(g.h, b.h); g.l = Math.min(g.l, b.l); g.c = b.c; } }
  if (G.length < 3) return null; const e = G[G.length - 2], m = G[G.length - 1], test = Math.abs(e.c - e.o), kan = e.h - e.l - test, fs = m.h > e.h, as = m.l < e.l, al = fs && as ? "mindkét oldalt kivitte" : fs ? (m.c < e.h ? "a csúcsát söpörte, most alatta → cél az 50 %, aztán az alja" : "a csúcsa fölött → folytatás, amíg nem zár vissza") : as ? (m.c > e.l ? "az alját söpörte, most fölötte → cél az 50 %, aztán a csúcsa" : "az alja alatt → folytatás, amíg nem zár vissza") : "még belül van";
  return { tf: p[0], h: e.h, l: e.l, k: (e.h + e.l) / 2, t: m.t, veg: m.t + ms, crt: test > kan, d: fs && !as && m.c < e.h ? -1 : as && !fs && m.c > e.l ? 1 : 0, fele: fs && !as ? m.l <= (e.h + e.l) / 2 : as && !fs ? m.h >= (e.h + e.l) / 2 : false, al }; }
export function crtHely(bars, s, szintek) { const b = bars[s.i], c = bars[Math.max(0, s.i - 1)], x = s.dir > 0 ? Math.min(b.l, c.l) : Math.max(b.h, c.h), o = []; for (const z of szintek) { if (z.t > b.t || (z.veg && z.veg < b.t) || (z.d && z.d !== s.dir)) continue; if (s.dir > 0 ? x <= z.hi && b.c > z.lo : x >= z.lo && b.c < z.hi) o.push(z.n); } return [...new Set(o)]; }
export function crtLapLayer(bars, barSec, sigs, szintek, hist) { const it = [], n = bars.length - 1; if (n < 30) return it; const T = crtTart(bars, barSec, hist); if (T) { const t2 = Math.max(T.veg, bars[n].t + 4 * barSec * 1000), c = T.d > 0 ? "#089981" : T.d < 0 ? "#F23645" : "#5C6BC0"; for (const [p, nv, st] of [[T.h, "csúcs", "solid"], [T.k, "50 %", "dotted"], [T.l, "alj", "solid"]]) it.push({ type: "line", t1: T.t, p1: p, t2, p2: p, color: c, width: st === "solid" ? 2 : 1, style: st }, { type: "label", t: t2, p, text: `CRT ${T.tf} ${nv} ${f5(p)}${nv === "50 %" && T.fele ? " ✓" : ""}`, color: c, size: 11, align: "left", vAlign: "middle" }); it.push({ type: "label", t: T.t, p: T.h, text: `CRT ${T.tf}: ${T.al}`, color: c, size: 11, align: "left", vAlign: "above", bold: true, prio: 1 }); }
  for (const s of sigs) { const h = crtHely(bars, s, szintek), b = bars[s.i]; it.push({ type: "label", t: b.t, p: s.dir > 0 ? b.l : b.h, text: `${s.dir > 0 ? "▲" : "▼"} ${s.kind}${s.strong ? " ·V" : ""}${h.length ? " @ " + h.slice(0, 2).join(", ") : ""}`, color: (s.dir > 0 ? "#089981" : "#F23645") + (h.length ? "" : "80"), size: h.length ? 11 : 9, align: "center", vAlign: s.dir > 0 ? "below" : "above", bold: h.length > 0 && s.strong }); } return it; }
