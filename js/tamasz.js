// TÁMASZVONALAK Zsófi módján (2026-12-28 12:13–12:33: „nincsenek kilógicsáló gyertyavégek egy valid trendvonal elején" · „építsd be a robotba")
//  húzás: a vonal kanócvégen kezdődik és kanócvégen támaszkodik, a kezdete és a mostani gyertya közt semmi nem lóg ki alatta (az aljak alsó burka)
//  élet:  0 tart · 1 letört (a saját idősíkja gyertyája ZÁR alatta) · 2 visszateszt · 3 bukott visszateszt; ha az ár záróárral visszamegy fölé vagy lejár, kikerül
//  Csak lezárt gyertyából dolgozik; a visszajátszásban és a robotban ugyanez fut. A vonal önmagában nem nyit és nem zár semmit.
export const TALAP = { k: 3, N: 300, mb: 12 };   // k: ennyi átlagos gyertyányi visszapattanás igazolja az aljat · N: ennyi gyertyára néz vissza · mb: két támaszpont legkisebb távolsága (gyertya)
export class Tamasz { constructor(o = {}) { Object.assign(this, TALAP, o); this.G = []; this.A = 0; this.lo = 0; this.el = []; this.kesz = new Set(); this.ut = -99; this.tores = null; this.pv = []; }
  // g: lezárt gyertya {t,h,l,c}; visszaadja az új törést vagy null-t
  be(g) { const { G, k, N, mb } = this, i = G.length, p = i ? G[i - 1].c : g.c, tr = Math.max(g.h - g.l, Math.abs(g.h - p), Math.abs(g.l - p)); this.A = i ? this.A + (tr - this.A) / 14 : tr; G.push({ t: g.t, h: g.h, l: g.l, c: g.c }); if (i < 20) return null; const A = this.A; let uj = null;
    for (const v of this.el) { const L = v.p + v.s * (i - v.a); v.L = L;
      if (v.st === 0) { if (g.c < L - 0.1 * A) { v.st = 1; v.bi = i; v.bc = g.c; v.mn = g.l; if (!uj) uj = v; } else if (i - v.b > N) v.st = 9; }
      else if (v.st === 1) { v.mn = Math.min(v.mn, g.l); if (g.c > L + 0.25 * A || i - v.bi > Math.max(20, v.bi - v.a)) v.st = 9; else if (v.bc - v.mn >= A && g.h >= L - 0.5 * A && i > v.bi + 1) { v.st = 2; v.mx = g.h; } }
      else if (v.st === 2) { v.mx = Math.max(v.mx, g.h); if (g.c > L + 0.25 * A) v.st = 9; else if (g.c <= v.mx - A && g.c < L) { v.st = 3; v.fi = i; } }
      else if (g.h > v.mx || i - v.fi > 20) v.st = 9; }
    this.el = this.el.filter(v => v.st !== 9);
    let mn = Infinity; for (let j = Math.max(0, i - 3); j <= i; j++) mn = Math.min(mn, G[j].l); if (g.l <= mn) this.lo = i;
    const lo = this.lo; if (g.h - G[lo].l >= k * A && !this.kesz.has(lo)) { this.kesz.add(lo); for (const [x, y] of this.tobb ? this.sokBurok(i) : this.burok(i)) if (y - x >= mb && (this.tobb || G[y].l > G[x].l) && y <= lo && !this.kesz.has(x + "-" + y)) { this.kesz.add(x + "-" + y); const s = (G[y].l - G[x].l) / (y - x); this.el.push({ p: G[x].l, s, a: x, b: y, ta: G[x].t, tb: G[y].t, pb: G[y].l, st: 0, L: G[x].l + s * (i - x) }); } }
    if (!uj || i - this.ut <= 3) return null; this.ut = i; return this.tores = { t: g.t, L: uj.L, c: g.c, ta: uj.ta, tb: uj.tb }; }
  // az utolsó N gyertya legmélyebb pontjától az aljak alsó burka
  burok(i, s = null) { const { G, N } = this; if (s == null) { s = Math.max(0, i - N); for (let j = s; j <= i; j++) if (G[j].l < G[s].l) s = j; } const H = []; for (let j = s; j <= i; j++) { while (H.length > 1) { const a = H[H.length - 2], b = H[H.length - 1]; if ((G[b].l - G[a].l) * (j - a) >= (G[j].l - G[a].l) * (b - a)) H.pop(); else break; } H.push(j); } return H.slice(1).map((y, q) => [H[q], y]); }
  // tobb: minden forduló lehet kezdőpont (Zsófi a kisebb formák aljától is húz), nem csak az ablak legmélyebb pontja; onnan az első két él
  sokBurok(i) { const { G, N } = this, ki = []; for (let s = Math.max(3, i - N); s < i - 3; s++) { if (this.pv[s] == null) { let ok = 1; for (let u = Math.max(0, s - 3); u <= s + 3; u++) if (G[u].l < G[s].l) { ok = 0; break; } this.pv[s] = ok; } if (this.pv[s]) for (const e of this.burok(i, s).slice(0, 2)) if (!ki.some(q => q[0] === e[0] && q[1] === e[1])) ki.push(e); } return ki; }
  // a most érvényes vonalak kiírásra
  get vonalak() { return this.el.map(v => ({ ta: v.ta, pa: v.p, tb: v.tb, pb: v.pb, most: v.p + v.s * (this.G.length - 1 - v.a), st: v.st })); } }
export const SZAKASZ = ["tart", "letört", "visszateszt", "bukott visszateszt"];
