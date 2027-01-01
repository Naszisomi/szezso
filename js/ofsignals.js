// Order flow jelek a rögzített 5 perces kötés- és könyvadatból (orderflow.js), a chart idősíkjára összevonva.
// Források (2026.12.01-i összefoglaló): NinjaTrader, NexusFi, ATAS, LuxAlgo, Bookmap, Coinglass, Cont–Kukanov–Stoikov (OFI).
//  • Delta = agresszív vétel − eladás; CVD = a delta futó összege, naponta (UTC éjfélkor) nullázva.
//  • Egygyertyás delta-divergencia: felfelé zár negatív deltával / lefelé pozitívval.
//  • CVD-divergencia: az ár új csúcsa (pivot), a CVD-é nem (medve) – és fordítva.
//  • Elnyelés: kiugró volumen (≥ 2× átlag), a delta a volumen ≤ 10 %-a, és az ár alig mozdul (test ≤ 0,3 ATR).
//  • Kifulladás: 3 egymás utáni erős, azonos előjelű delta (≥ 30 % a volumenből), de nincs új szélső ár.
//  • Diagonális imbalance: a vétel egy szinten ≥ 3× az eggyel alatta lévő szint eladásának (és fordítva);
//    stacked: legalább 3 egymás utáni ilyen szint – zóna, amíg az ár vissza nem ér.
//  • Befejezetlen aukció: a gyertya csúcsán/alján mindkét oldalon volt kötés – az árszint visszavonzhatja az árat (TP-jelölt).
//  • Kombinált jel: két különböző jel ugyanabban az irányban, 3 gyertyán belül, egymáshoz 0,3 ATR-en belül.
//  Visszamenőleges order flow adat nincs, ezért ezek most jelölők; a mérésük a rögzített adat gyűlésével jön.

const DAY = 86400000;

// 5 perces OF-gyertyák összevonása a chart idősíkjára (sec másodperc)
export function ofAggregate(of, sec, step) {
  const out = [], ms = sec * 1000;
  for (const x of of) {
    if (!x || !x.n) continue;
    const t = Math.floor(x.t / ms) * ms; let b = out[out.length - 1];
    if (!b || b.t !== t) { b = { t, o: x.o, h: x.h, l: x.l, c: x.c, buy: 0, sell: 0, fp: {}, ofi: 0, n: 0 }; out.push(b); }
    b.h = Math.max(b.h, x.h); b.l = Math.min(b.l, x.l); b.c = x.c; b.buy += x.buy; b.sell += x.sell; b.n += x.n; b.ofi += x.ofi || 0;
    for (const [k, [bu, se]] of Object.entries(x.fp || {})) { const lv = (Math.round(+k / step) * step).toFixed(step < 1 ? 2 : 0), f = b.fp[lv] || (b.fp[lv] = [0, 0]); f[0] += bu; f[1] += se; }
    if (x.wB && (!b.wB || x.wB[1] > b.wB[1])) b.wB = x.wB; if (x.wA && (!b.wA || x.wA[1] > b.wA[1])) b.wA = x.wA;
  }
  let cvd = 0, day = null;
  for (const b of out) {
    const d = Math.floor(b.t / DAY); if (d !== day) { cvd = 0; day = d; }
    b.v = b.buy + b.sell; b.delta = b.buy - b.sell; cvd += b.delta; b.cvd = cvd;
    const lv = Object.keys(b.fp).map(Number).sort((p, q) => p - q); b.levels = lv;
    let poc = null, pv = -1; for (const p of lv) { const [bu, se] = b.fp[p.toFixed(step < 1 ? 2 : 0)]; if (bu + se > pv) { pv = bu + se; poc = p; } } b.poc = poc;
  }
  return out;
}

// minv (v5.25): a footprint-túlsúly csak akkor számít, ha a túlsúlyos oldal legalább a gyertya volumenének minv-szerese (0 = nincs szűrő)
export function ofSignals(A, step, minv = 0) {
  const sig = [], zones = [], ua = [], key = p => p.toFixed(step < 1 ? 2 : 0);
  const atr = []; { let p = null; for (let i = 0; i < A.length; i++) { const b = A[i], tr = i ? Math.max(b.h - b.l, Math.abs(b.h - A[i - 1].c), Math.abs(b.l - A[i - 1].c)) : b.h - b.l; p = p == null ? tr : (p * 13 + tr) / 14; atr.push(p); } }
  const piv = [];
  for (let i = 0; i < A.length; i++) {
    const b = A[i], a = atr[i] || (b.h - b.l) || step;
    let av = 0, nv = 0; for (let k = Math.max(0, i - 20); k < i; k++) { av += A[k].v; nv++; } av = nv ? av / nv : b.v;
    // egygyertyás delta-divergencia (csak érdemi deltával)
    if (b.v > 0 && Math.abs(b.delta) >= 0.2 * b.v) { if (b.c > b.o && b.delta < 0) sig.push({ i, k: "delta-div ▼", dir: -1, p: b.h }); if (b.c < b.o && b.delta > 0) sig.push({ i, k: "delta-div ▲", dir: 1, p: b.l }); }
    // elnyelés
    if (nv >= 10 && b.v >= 2 * av && Math.abs(b.delta) <= 0.1 * b.v && Math.abs(b.c - b.o) <= 0.3 * a) sig.push({ i, k: "elnyelés", dir: b.c >= (b.h + b.l) / 2 ? 1 : -1, p: b.c >= (b.h + b.l) / 2 ? b.l : b.h });
    // kifulladás
    if (i >= 3) { const L = A.slice(i - 2, i + 1);
      if (L.every(x => x.v > 0 && x.delta >= 0.3 * x.v) && b.h <= Math.max(A[i - 3].h, A[i - 2].h, A[i - 1].h)) sig.push({ i, k: "vevők kifulladtak", dir: -1, p: b.h });
      if (L.every(x => x.v > 0 && -x.delta >= 0.3 * x.v) && b.l >= Math.min(A[i - 3].l, A[i - 2].l, A[i - 1].l)) sig.push({ i, k: "eladók kifulladtak", dir: 1, p: b.l }); }
    // diagonális / stacked imbalance
    const lv = b.levels, lim = minv * b.v; let run = { d: 0, n: 0, lo: null, hi: null };
    const close = () => { if (run.n >= 3) zones.push({ i, dir: run.d, lo: run.lo, hi: run.hi, t: b.t }); run = { d: 0, n: 0, lo: null, hi: null }; };
    for (let k = 1; k < lv.length; k++) {
      const up = b.fp[key(lv[k])], dn = b.fp[key(lv[k - 1])];
      const d = minv && lv[k] - lv[k - 1] > step * 1.5 ? 0 : up[0] >= 3 * Math.max(dn[1], 1e-9) && up[0] > 0 && up[0] >= lim ? 1 : dn[1] >= 3 * Math.max(up[0], 1e-9) && dn[1] > 0 && dn[1] >= lim ? -1 : 0;
      if (d && d === run.d && Math.abs(lv[k] - run.hi) <= step * 1.5) { run.n++; run.hi = lv[k]; } else { close(); if (d) run = { d, n: 1, lo: lv[k - 1], hi: lv[k] }; }
    }
    close();
    // befejezetlen aukció a gyertya szélén
    if (lv.length >= 3) { const top = b.fp[key(lv[lv.length - 1])], bot = b.fp[key(lv[0])];
      if (top[0] > 0 && top[1] > 0) ua.push({ i, p: lv[lv.length - 1], side: "csúcs" }); if (bot[0] > 0 && bot[1] > 0) ua.push({ i, p: lv[0], side: "alj" }); }
    // CVD-divergencia a pivotokon (3 gyertyás pivot, megerősítés után)
    const c = i - 3;
    if (c >= 3) { let H = true, L = true; for (let k = c - 3; k <= c + 3; k++) { if (k === c) continue; if (A[k].h >= A[c].h) H = false; if (A[k].l <= A[c].l) L = false; }
      if (H) { const pr = piv.filter(x => x.hi).pop(); if (pr && A[c].h > pr.p && A[c].cvd < pr.cvd && Math.floor(A[c].t / DAY) === Math.floor(pr.t / DAY)) sig.push({ i, k: "CVD-div ▼", dir: -1, p: A[c].h }); piv.push({ hi: true, p: A[c].h, cvd: A[c].cvd, t: A[c].t }); }
      if (L) { const pr = piv.filter(x => !x.hi).pop(); if (pr && A[c].l < pr.p && A[c].cvd > pr.cvd && Math.floor(A[c].t / DAY) === Math.floor(pr.t / DAY)) sig.push({ i, k: "CVD-div ▲", dir: 1, p: A[c].l }); piv.push({ hi: false, p: A[c].l, cvd: A[c].cvd, t: A[c].t }); } }
  }
  // kombinált jel
  const combo = [];
  for (const s of sig) { const o = sig.find(x => x !== s && x.dir === s.dir && x.k !== s.k && Math.abs(x.i - s.i) <= 3 && Math.abs(x.p - s.p) <= 0.3 * (atr[s.i] || step) && x.i <= s.i); if (o && !combo.some(c => c.i === s.i && c.dir === s.dir)) combo.push({ i: s.i, k: `KOMBINÁLT: ${o.k} + ${s.k}`, dir: s.dir, p: s.p }); }
  // a zónák és aukciószintek addig élnek, amíg az ár vissza nem ér
  const alive = (p, from, lo = p, hi = p) => { for (let k = from + 1; k < A.length; k++) if (A[k].l <= hi && A[k].h >= lo) return false; return true; };
  return { sig, combo, zall: zones, zones: zones.filter(z => alive(null, z.i, z.lo, z.hi)), ua: ua.filter(u => alive(u.p, u.i)) };
}

// rajzelemek: a fő ablakba a jelek, zónák, aukciószintek; a volumen-panelre a delta oszlopok és a (skálázott) CVD
export function ofItems(A, S, sec, maxKeep = 16) {
  const main = [], vol = [], n = A.length; if (!n) return { main, vol };
  const from = Math.max(0, n - 300), lastT = A[n - 1].t + sec * 1000;
  for (const s of [...S.sig.filter(x => x.i >= from).slice(-maxKeep), ...S.combo.filter(x => x.i >= from)]) {
    const b = A[s.i], col = s.dir > 0 ? "#089981" : "#F23645", combo = /KOMBIN/.test(s.k);
    main.push({ type: "label", t: b.t, p: s.p, text: "OF " + s.k, color: col, size: combo ? 12 : 10, align: "center", vAlign: s.dir > 0 ? "below" : "above", bold: combo });
  }
  // (2027-01-01) valódi adaton nézve a sok felirat egymásra csúszott: a jelekből az utolsó 16, a zónákból és a befejezetlen aukciókból oldalanként az árhoz legközelebbi 3, illetve 2
  const c0 = A[n - 1].c, kozel = (L, ar, db) => [1, -1].flatMap(o => { const ki = []; for (const z of [...L].filter(z => (ar(z) - c0) * o > 0).sort((a, b) => Math.abs(ar(a) - c0) - Math.abs(ar(b) - c0))) { if (ki.every(q => Math.abs(ar(q) / ar(z) - 1) > 0.002)) ki.push(z); if (ki.length >= db) break; } return ki; });
  for (const z of kozel(S.zones.slice(-12), z => (z.lo + z.hi) / 2, 3)) { const col = z.dir > 0 ? "#089981" : "#F23645";
    main.push({ type: "box", t1: A[z.i].t, t2: lastT, p1: z.lo, p2: z.hi, bg: col + "22", border: col, borderWidth: 1 });
    main.push({ type: "label", t: lastT, p: (z.lo + z.hi) / 2, text: `stacked ${z.dir > 0 ? "vétel" : "eladás"}`, color: col, size: 10, align: "left", vAlign: "middle" }); }
  for (const u of kozel(S.ua.slice(-10), u => u.p, 2)) { main.push({ type: "line", t1: A[u.i].t, p1: u.p, t2: lastT, p2: u.p, color: "#FF9800", width: 1, style: "dotted" });
    main.push({ type: "label", t: lastT, p: u.p, text: `befejezetlen aukció (${u.side})`, color: "#FF9800", size: 10, align: "left", vAlign: "middle" }); }
  // volumen-panel: delta oszlopok (0-tól a delta abszolút értékéig) és a CVD a volumen-skálára vetítve
  const vis = A.slice(from), mv = Math.max(1e-9, ...vis.map(b => b.v)), cv = vis.map(b => b.cvd), cmin = Math.min(...cv), cmax = Math.max(...cv), w = sec * 1000 * 0.35;
  for (const b of vis) vol.push({ type: "box", pane: "vol", t1: b.t - w, t2: b.t + w, p1: 0, p2: Math.abs(b.delta), bg: (b.delta >= 0 ? "#089981" : "#F23645") + "99", border: "transparent", borderWidth: 0 });
  for (let k = 1; k < vis.length; k++) { const y = c => cmax > cmin ? (c - cmin) / (cmax - cmin) * mv : mv / 2;
    vol.push({ type: "line", pane: "vol", t1: vis[k - 1].t, p1: y(vis[k - 1].cvd), t2: vis[k].t, p2: y(vis[k].cvd), color: "#2962FF", width: 1.5 }); }
  if (vis.length) vol.push({ type: "label", pane: "vol", t: vis[vis.length - 1].t, p: mv, text: `delta / CVD (napi, skálázva) · utolsó delta ${vis[vis.length - 1].delta >= 0 ? "+" : ""}${vis[vis.length - 1].delta.toFixed(0)}`, color: "#2962FF", size: 10, align: "right", vAlign: "below" });
  return { main, vol };
}
