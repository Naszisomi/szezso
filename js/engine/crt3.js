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
