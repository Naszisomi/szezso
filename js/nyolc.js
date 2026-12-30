// 8 jeles rendszer (12-26/27, Zsófi: „Építsd be.") – PRÓBAVÁLTOZAT, alapból KI. Csak lezárt 5 perces gyertyákból dolgozik.
// Jelek → mikor / hol nyílna kör; Kor → egy kör rendelései (DCA, TP, záró); meretSzorzo → a számla szabályai.
import { IVADAT } from "./nyolc-iv.js";
export const M5 = 3e5, H1 = 36e5, H4 = 144e5, DAY = 864e5;
const abs = Math.abs, L3 = [73, 179, 438];
export const ALAP = { e0: 99060, szorzo: 1.5, suly: { D2: 2, st3: 2, st30: 2, racs: 3, UTAD: 2, EGY1h: 2, EGY2h: 2, u1: 2 }, maxb: 300, maxl: 4500, maxt: 7000, minb: 30, plafon: 0.3, le: 0.9, fel: 1.7, lev: 2.5, racs: true, utolso: 1, neg: 0, negTp: 0.05, negMin: 0.5, negMely: 0 };   // neg: a 3 napos esésvétel mínuszos zárása helyett 4. DCA (a kör méretének ennyiszerese; 0 = nincs), negTp: a kiszállás az új átlagtól; negMin alatt inkább zár; negMely: eddig az esésig kell a tartaléknak kitartania
// racs: nyithat-e új rácsláb; utolso: az utolsó DCA szorzója (a dinamikus keret ezzel arányosan nő)
export const letra = u => ({ l3: [L3[0], L3[1], L3[2] * u], maxu: 1 + 15 * (0.5 + 0.5 * u) });
export const JELNEV = { D2: "20 napos sáv széle", st3: "3 napos esés vétele", st30: "30 napos esés vétele", racs: "rács", UTAD: "csúcs fölé szúrás", EGY1h: "1 órás forduló", EGY2h: "2 órás forduló", u1: "4 órás csésze" };
const DIN = { maxu: 16, minq: 1, lep: 3, pot: 0.06, reszek: [0.2, 0.3, 0.5] };
export const FAJTA = {
  st3: { tav: [0.05, 0.1, 0.15], tp: 0.12, limit: true, iv: true, etap: 0.12 },
  st30: { tav: [0.1, 0.22, 0.4], tp: [0.3, 0.6, 0.9], limit: true },
  D2: { limit: true, din: 0.0105 },
  racs: { limit: true },
  UTAD: { tav: [0.03, 0.07, 0.13], tp: 0.05 },
  EGY1h: { tav: [0.05, 0.11, 0.2], tp: 0.05 },
  EGY2h: { tav: [0.05, 0.11, 0.2], tp: 0.05, din: 0.05 },
  u1: { tav: [0.05, 0.11, 0.2], tp: 0.12 } };
const RW = [39, 39, 100, 150, 125], RG = [0.02, 0.02, 0.0325, 0.055, 0.08], RTP = 0.04;

// ── gyertya-összevonó: a zárás pillanatában adja a kész gyertyát ──
class Ossz { constructor(ms) { this.ms = ms; this.g = null; }
  be(b) { const k = Math.floor(b[0] / this.ms) * this.ms; let g = this.g; if (!g || g.t !== k) g = this.g = { t: k, o: b[1], h: b[2], l: b[3], c: b[4], v: b[5] || 0, n: 1 }; else { g.h = Math.max(g.h, b[2]); g.l = Math.min(g.l, b[3]); g.c = b[4]; g.v += b[5] || 0; g.n++; } return b[0] + M5 === k + this.ms ? g : null; } }
class Szelso { constructor(n, d) { this.n = n; this.d = d; this.q = []; this.i = 0; this.a = 0; } // utolsó n gyertya csúcsa / alja
  be(v) { const q = this.q; while (q.length > this.a && this.d * (q[q.length - 1][1] - v) <= 0) q.pop(); q.push([this.i, v]); while (q[this.a][0] <= this.i - this.n) this.a++; if (this.a > 2000) { this.q = q.slice(this.a); this.a = 0; } this.i++; }
  get x() { return this.i >= this.n ? this.q[this.a][1] : null; } }

// ── forduló-együttes (6 feltételből legalább 4), a gyertya zárása előtt 5 perccel ──
class Egyuttes { constructor(ms) { this.ms = ms; this.G = []; this.C = []; this.e = []; this.u = 0; this.d = 0; this.K = 50; this.D = 50; this.J = 50; this.o = new Ossz(ms); }
  wma(f, i, m) { let s = 0, w = 0; for (let q = 0; q < m; q++) { const y = f(i - q); if (y == null) return null; s += y * (m - q); w += m - q; } return s / w; }
  hull(i) { const C = this.C, c = j => j < 0 ? null : C[j], h = j => { if (j < 0) return null; const a = this.wma(c, j, 10), b = this.wma(c, j, 21); return b == null ? C[j] : 2 * a - b; }; return this.wma(h, i, 4) ?? 0; }
  jel(g) { const { G, C } = this, i = G.length, N = this.ms / M5; if (i < 60) return 0; const v = g.v * N / (N - 1), c = g.c;
    let R = 50; { const x = c - C[i - 1], a = (this.u * 13 + Math.max(x, 0)) / 14, b = (this.d * 13 + Math.max(-x, 0)) / 14; R = b ? 100 - 100 / (1 + a / b) : 100; }
    let hh = g.h, ll = g.l; for (let q = i - 8; q < i; q++) { hh = Math.max(hh, G[q].h); ll = Math.min(ll, G[q].l); } const rs = hh > ll ? (c - ll) / (hh - ll) * 100 : 50, k = this.K * 2 / 3 + rs / 3, dd = this.D * 2 / 3 + k / 3, J = 3 * k - 2 * dd;
    let s = c; for (let q = i - 19; q < i; q++) s += C[q]; s /= 20; let sd = (c - s) ** 2; for (let q = i - 19; q < i; q++) sd += (C[q] - s) ** 2; sd = Math.sqrt(sd / 20);
    let v5 = 0, at = 0, s50 = 0; for (let q = i - 5; q < i; q++) v5 += G[q].v / 5; for (let q = i - 14; q < i; q++) at += (G[q].h - G[q].l) / 14; for (let q = i - 50; q < i; q++) s50 += C[q] / 50;
    const vf = (v < G[i - 1].v && G[i - 1].v < G[i - 2].v) || v < 0.7 * v5, e = this.e[i - 1] + (c - this.e[i - 1]) * 2 / 21, hd = this.hull(i - 1) - this.hull(i - 2);
    const P = q => [vf, q * (R - 50) < -15, q * (J - 50) < -20 && q * (J - this.J) > 0, q * ((q > 0 ? g.l : g.h) - (s - q * 2 * sd)) <= 0, q * (c - e) < -1.5 * at, q * hd > 0 || q * (c - s50) > 0].filter(Boolean).length, a = P(1), b = P(-1);
    return a >= 4 && b < 4 ? 1 : b >= 4 && a < 4 ? -1 : 0; }
  zar(g) { const { G, C } = this, i = G.length; G.push({ h: g.h, l: g.l, v: g.v }); C.push(g.c); if (!i) { this.e.push(g.c); return; } this.e.push(this.e[i - 1] + (g.c - this.e[i - 1]) * 2 / 21);
    const x = C[i] - C[i - 1]; if (i <= 14) { this.u += Math.max(x, 0) / 14; this.d += Math.max(-x, 0) / 14; } else { this.u = (this.u * 13 + Math.max(x, 0)) / 14; this.d = (this.d * 13 + Math.max(-x, 0)) / 14; }
    let hh = g.h, ll = g.l; for (let q = Math.max(0, i - 8); q < i; q++) { hh = Math.max(hh, G[q].h); ll = Math.min(ll, G[q].l); } const r = hh > ll ? (g.c - ll) / (hh - ll) * 100 : 50; this.K = this.K * 2 / 3 + r / 3; this.D = this.D * 2 / 3 + this.K / 3; this.J = 3 * this.K - 2 * this.D; }
  be(b) { const kesz = this.o.be(b); if (kesz) { this.zar(kesz); return 0; } return b[0] + 2 * M5 === this.o.g.t + this.ms ? this.jel(this.o.g) : 0; } }

// ── 4 órás csésze ──
class Csesze { constructor() { this.g = []; this.A = []; this.last = { 1: -1, "-1": -1 }; }
  be(x) { const g = this.g, j = g.length, tr = j ? Math.max(x.h - x.l, abs(x.h - g[j - 1].c), abs(x.l - g[j - 1].c)) : x.h - x.l; g.push({ h: x.h, l: x.l, c: x.c }); this.A.push(j ? this.A[j - 1] + (tr - this.A[j - 1]) / 14 : tr); if (j < 80) return 0; let ki = 0;
    for (const d of [1, -1]) { const h = i => d > 0 ? g[i].h : -g[i].l, l = i => d > 0 ? g[i].l : -g[i].h, c = i => d * g[i].c, a = j - 60; let m = a; for (let i = a; i <= j; i++) if (l(i) < l(m)) m = i; if (j - m < 3 || m <= this.last[d] || m - a < 3) continue;
      let b = a; for (let i = a; i < m; i++) if (h(i) > h(b)) b = i; if (m - b < 3 || j - b < 8) continue; const per = h(b), al = l(m), D = per - al; if (D < 3 * this.A[j] || c(j) < al + 0.75 * D || c(j - 1) >= al + 0.75 * D) continue;
      let mx = -1e18; for (let i = m; i < j; i++) mx = Math.max(mx, h(i)); if (mx > per) continue; let n = 0; for (let i = b; i <= j; i++) if (l(i) <= al + 0.3 * D) n++; if (n / (j - b + 1) < 0.2) continue; this.last[d] = m; ki = d; }
    return ki; } }

// ── ív (90 %-os állapot, 15 perces gyertyától fölfelé), csak az egyértelműbb olvasatok ──
const NI = IVADAT.n, siz = (x, n) => { const y = new Float64Array(n); for (let i = 0; i < n; i++) { const a = i ? i - 1 : 0, b = i < n - 1 ? i + 1 : n - 1; y[i] = (x[a] + 2 * x[i] + x[b]) / 4; } let m = 0, s = 0; for (const v of y) m += v; m /= n; for (const v of y) s += (v - m) ** 2; s = Math.sqrt(s / n) + 1e-12; for (let i = 0; i < n; i++) y[i] = (y[i] - m) / s; return y; };
const SAB = IVADAT.tm.map(s => ({ ...s, v: siz(s.g.slice(0, NI).map(x => x[3]), NI), fd: IVADAT.FD.findIndex(f => f[0] === s.f && f[1] === s.d) })), IVX = IVADAT.FD.map((f, i) => f[0] === "ív" ? i : -1).filter(i => i >= 0);
const DM = Array.from({ length: NI + 1 }, () => new Float64Array(NI + 1));
function dtw(v, t) { const n = NI; for (let i = 0; i <= n; i++) for (let j = Math.max(0, i - 4); j <= Math.min(n, i + 4); j++) DM[i][j] = 1e9; DM[0][0] = 0; for (let i = 1; i <= n; i++) for (let j = Math.max(1, i - 3); j <= Math.min(n, i + 3); j++) { const x = v[i - 1] - t[j - 1]; DM[i][j] = Math.min(DM[i - 1][j - 1], DM[i - 1][j], DM[i][j - 1]) + x * x; } return 1 - DM[n][n] / n / 2; }
const perc = (a, x) => { const Q = IVADAT.Q[a], K = IVADAT.KV; if (x <= Q[0]) return K[0]; const n = Q.length; if (x >= Q[n - 1]) return K[n - 1]; let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; Q[m] <= x ? lo = m : hi = m; } return Q[hi] === Q[lo] ? K[hi] : K[lo] + (K[hi] - K[lo]) * (x - Q[lo]) / (Q[hi] - Q[lo]); };
class Ivek { constructor() { this.m = IVADAT.ME.filter(m => m >= 3).map(m => ({ m, g: [], cur: null, last: -99 })); this.elo = []; }
  be(b) { const idx = Math.round((b[0] - IVADAT.T0) / M5), uj = [];
    for (const M of this.m) { const j = Math.floor(idx / M.m); let c = M.cur; if (!c || c.j !== j) c = M.cur = { j, o: b[1], h: b[2], l: b[3], c: b[4] }; else { c.h = Math.max(c.h, b[2]); c.l = Math.min(c.l, b[3]); c.c = b[4]; } if ((idx + 1) % M.m) continue; M.g.push(c); if (M.g.length > 24) M.g.shift(); if (M.g.length < 24 || j < 24) continue;
      const g = M.g; let H = -1, L = 1e18, av = 0; for (const x of g) { H = Math.max(H, x.h); L = Math.min(L, x.l); av += x.h - x.l; } if ((H - L) / (av / 24 + 1e-12) < 4) continue; const now = b[0] + M5, v = siz(g.slice(24 - NI).map(x => x.c), NI);
      const S = new Float64Array(IVADAT.FD.length).fill(-9), sim = s => s.a && now > s.a - 2 * DAY && now < s.z + 2 * DAY ? -9 : dtw(v, s.v); for (const s of SAB) if (IVX.includes(s.fd)) S[s.fd] = Math.max(S[s.fd], sim(s)); let a = IVX[0]; for (const i of IVX) if (S[i] > S[a]) a = i; if (S[a] < IVADAT.th[M.m] || j - M.last < 8) continue; M.last = j; // sorrend: a formák többi része csak itt kell
      for (const s of SAB) if (!IVX.includes(s.fd)) S[s.fd] = Math.max(S[s.fd], sim(s)); let mas = 0; for (let i = 0; i < S.length; i++) if (i !== a) mas = Math.max(mas, perc(i, S[i])); const e1 = perc(a, S[a]) - mas; if (e1 < IVADAT.e1) continue;
      let h = -1, l = 1e18; for (const x of g.slice(24 - NI)) { h = Math.max(h, x.h); l = Math.min(l, x.l); } const d = IVADAT.FD[a][1], e = c.c; let s = d > 0 ? l : h; if (d * (e - s) <= 0) s = e - d * (h - l) * 0.1; uj.push({ t: now, tf: M.m * 300, d, c: e + d * (h - l), s, e, p: e1 }); }
    this.elo = this.elo.filter(x => !((x.d > 0 ? b[2] >= x.c : b[3] <= x.c) || (x.d > 0 ? b[4] < x.s : b[4] > x.s) || b[0] - x.t > 60 * x.tf * 1000)); this.elo.push(...uj); return uj; }
  get leg() { let r = null; for (const x of this.elo) if (!r || x.p > r.p || (x.p === r.p && x.t >= r.t)) r = x; return r; } }

// ── az összes jel ──
export class Jelek { constructor({ d1 = [], h4 = [], szintek = null } = {}) { this.nap = new Map(d1.map(x => [x[0], [x[2], x[3]]])); this.szf = szintek; this.D1 = d1.map(x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: x[5], done: true })); this.D4 = h4.map(x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: x[5], done: true }));
    this.o1 = new Ossz(H1); this.o4 = new Ossz(H4); this.od = new Ossz(DAY); this.hi3 = new Szelso(864, 1); this.lo3 = new Szelso(864, -1); this.hi30 = new Szelso(8640, 1); this.lo30 = new Szelso(8640, -1);
    this.E1 = new Egyuttes(H1); this.E2 = new Egyuttes(2 * H1); this.cs = new Csesze(); this.iv = new Ivek(); this.cst = null; this.sw = null; this.csucs = []; this.ut = 0; this.uc = 0; this.un = 0; this.n1 = 0; this.sav20 = null; this.b365 = null; this.V = []; this.jel = []; this.u = null; this.ath = 0; this.nm = []; }
  napok(k) { let h = -1, l = 1e9, n = 0; for (const [a, y] of this.nap) if (a < k && a >= k - 365 * DAY) { h = Math.max(h, y[0]); l = Math.min(l, y[1]); n++; } this.b365 = n ? { h, l, n, e80: l + 0.8 * (h - l) } : null; const v = [...this.nap.keys()].filter(a => a < k).sort((a, b) => a - b).slice(-20); this.sav20 = v.length === 20 ? { lo: Math.min(...v.map(a => this.nap.get(a)[1])), hi: Math.max(...v.map(a => this.nap.get(a)[0])) } : null; }
  be(b) { const jel = []; this.u = b; this.ath = Math.max(this.ath, b[2]); const t = b[0] + M5;
    this.hi3.be(b[2]); this.lo3.be(b[3]); this.hi30.be(b[2]); this.lo30.be(b[3]); this.iv.be(b);
    { const k = Math.floor(b[0] / DAY) * DAY, y = this.nap.get(k); if (y && this.sajat === k) { y[0] = Math.max(y[0], b[2]); y[1] = Math.min(y[1], b[3]); } else if (!y) { this.nap.set(k, [b[2], b[3]]); this.sajat = k; } else { this.sajat = k; y[0] = Math.max(y[0], b[2]); y[1] = Math.min(y[1], b[3]); } }
    if (!this.b365 || t % DAY === 0) this.napok(Math.floor(t / DAY) * DAY);
    const g1 = this.o1.be(b); if (g1) { if (this.n1++ > 0) { const c = this.csucs.filter(x => x[0] <= g1.t).pop()?.[1] || 0; if (!this.ut && c > 0 && g1.h > c) { this.ut = 1; this.uc = c; this.un = this.n1; } if (this.ut) { if (g1.c < this.uc) { jel.push({ nm: "UTAD", d: -1 }); this.ut = 0; } else if (this.n1 - this.un > 12) this.ut = 0; } } }
    for (const [nm, E] of [["EGY1h", this.E1], ["EGY2h", this.E2]]) { const d = E.be(b); if (d) jel.push({ nm, d }); }
    const gd = this.od.be(b); if (gd && !this.D1.some(x => x.t === gd.t)) this.D1.push({ ...gd, done: true });
    const g4 = this.o4.be(b); if (g4) { const s = this.sw; if (!s) this.sw = { ir: 0, H: g4.h, L: g4.l, ih: 0, il: 0, i: 0 }; else { const i = ++s.i; let ki = 0; if (s.ir >= 0) { if (g4.h > s.H) { s.H = g4.h; s.ih = i; } if (g4.l < s.H * 0.88 && i > s.ih) { this.csucs.push([t, s.H]); if (this.csucs.length > 4) this.csucs.shift(); s.ir = -1; s.L = g4.l; s.il = i; ki = 1; } } if (!ki && s.ir <= 0) { if (g4.l < s.L) { s.L = g4.l; s.il = i; } if (g4.h > s.L * 1.12 && i > s.il) { s.ir = 1; s.H = g4.h; s.ih = i; } } }
      const d = this.cs.be(g4); if (d) jel.push({ nm: "u1", d }); if (!this.D4.some(x => x.t === g4.t)) this.D4.push({ ...g4, done: true }); if (this.D4.length > 520) this.D4.shift(); if (this.szf) this.V = this.szf(this.D4, this.D1, t) || []; }
    this.jel = jel; return jel; }
  felso(p) { return !!this.b365 && p >= this.b365.e80; }
  szintek(d) { return this.V.filter(x => x.d === -d).map(x => d * x.p).sort((a, b) => a - b); }
  // a nyugvó limites belépők helye (long / short), o: a mostani ár
  belepok() { const r = [], e8 = this.b365?.e80 ?? 1e18; for (const [nm, x, h, l] of [["st3", 0.12, this.hi3.x, this.lo3.x], ["st30", 0.2, this.hi30.x, this.lo30.x]]) { if (h != null) r.push({ nm, d: 1, p: h * (1 - x) }); if (l != null && l * (1 + x) >= e8) r.push({ nm, d: -1, p: l * (1 + x) }); }
    const s = this.sav20; if (s) { r.push({ nm: "D2", d: 1, p: s.lo }); if (s.hi >= e8) r.push({ nm: "D2", d: -1, p: s.hi }); } return r; }
  lab(nm, d, p) { let tav = FAJTA[nm].tav; if (nm === "D2") { const s = this.sav20, st = Math.max((s.hi - s.lo) / 2 / p, 0.05); return [1, 2, 3].map(x => Math.max(p * (1 - d * x * st), p * 0.02)); } return tav ? tav.map(x => p * (1 - d * x)) : []; }
}

// ── dinamikus DCA-méret: az átlag a legközelebbi elérhető ellenszint elé kerüljön, a rosszabbik esetre is maradjon ──
export function dcaMeret(d, Q, C, p, veg, V, tp, o = DIN) { const P = d * p, K = d * C, ker = o.maxu - Q, m = o.minq; if (ker < m) return 0; const f = (x, y) => x + abs(x) * y, kell = (q, k, P, A) => A >= k / q ? 0 : q * (k / q - A) / (A - P);
  const cel = P => { const r = []; for (const X of V) { if (X < f(P, 0.01)) continue; const A = X / (1 + d * tp); if (A > f(P, 0.002)) r.push(A); } return r.length ? r : [f(P, o.pot)]; }, ce = cel(P);
  if (veg == null) { for (const A of ce) { const y = kell(Q, K, P, A); if (y <= ker) return Math.max(y, m); } return ker; }
  const w = d * veg, cw = cel(w).slice(0, o.lep), jo = y => cw.some(A => kell(Q + y, K + y * P, w, A) <= ker - y); let y0 = null; for (const A of ce) { const y = kell(Q, K, P, A); if (y <= ker - m) { y0 = y; break; } } y0 = Math.max(m, Math.min(ker - m, y0 ?? ker - m));
  for (let y = y0; y >= m - 1e-9; y -= 0.05) if (jo(y)) return y; for (let y = y0; y <= ker - m; y += 0.05) if (jo(y)) return y; return m; }

// ── egy kör ── (egység: a belépő = 1; hype = egység × e, ahol e a belépő mérete)
export class Kor { constructor(x) { Object.assign(this, x); } // {nm,d,t,p,e(HYPE),lab,Q,C,n,s,qe,tpar}
  static nyit(nm, d, t, p, e, lab, u = 1) { return new Kor({ ...letra(u), nm, d, t, p, e, lab, Q: e, C: e * p, n: 0, s: 0, qe: e, st: false, tpar: null, zart: 0 }); }
  get atl() { return this.C / this.Q; }
  // let (2026-12-30 09:23 · 09:35, Zsófi: „vegye a mostani méretet egy egységnek” · „lemehet 38ig az ár” · „oldjuk meg a mostani long dcazását”): PIN-nel megadott DCA-létra csak ezen a körön.
  //  egység = a kör nyitott mérete, amíg a létrából nem töltődik (részzárás után a maradék); az első töltéskor rögzül. sulyok: 1–2–4–8, n0: innentől számol
  letQ(n) { const L = this.let; return (L.e > 0 ? L.e : this.Q) * L.w[n - L.n0]; }
  // más jelek új belépőinek méretezésénél a kör eredeti létrája is lefoglal helyet: a kézi (kisebb) létra így nem enged ki új megbízást
  jelLab() { const L = this.let, x = FAJTA[this.nm]; return L.regi.map((p, j) => { const q = this.e * (x.din ? (this.maxu - 1) * DIN.reszek[j] : this.l3[j] / 30); return [p, j < this.n && L.w[j - L.n0] ? Math.max(0, q - this.letQ(j)) : q]; }).slice(L.n0); }
  tervLab() { if (this.let) return this.lab.map((p, j) => [p, j < this.let.n0 ? 0 : this.letQ(j)]); const x = FAJTA[this.nm]; return this.lab.map((p, j) => [p, this.e * (x.din ? (this.maxu - 1) * DIN.reszek[j] : this.l3[j] / 30)]); }
  dcaK(V) { if (this.let) return this.lab.slice(this.n).map((p, i) => ({ k: "dca", n: this.n + i, p, q: this.letQ(this.n + i) })); const r = [], x = FAJTA[this.nm]; let Q = this.Q, C = this.C; for (let n = this.n; n < this.lab.length; n++) { const p = this.lab[n], q = x.din ? this.e * dcaMeret(this.d, Q / this.e, C / this.e, p, n < 2 ? this.lab[2] : null, V, x.din, { ...DIN, maxu: this.maxu }) : this.e * this.l3[n] / 30; r.push({ k: "dca", n, p, q }); Q += q; C += p * q; } return r; }
  // érvényes ív csak a st3-nál; mid: a 20 napos sáv közepe (D2)
  // ktp (2026-12-30 07:25, Zsófi: „A maradèk tpje 81.3”): PIN-nel megadott TP a kör egész maradékára; a jel TP-je helyett áll, a záró szintek maradnak. Ha DCA töltődik, lekerül, és újra a jel TP-je él
  kilepok(iv, mid) { const r = this.kilepokJel(iv, mid); return this.ktp > 0 ? [...r.filter(x => x.k !== "tp"), { k: "tp", p: this.ktp, q: this.Q, kezi: true }] : r; }
  kilepokJel(iv, mid) { const { d, nm } = this, a = this.atl, x = FAJTA[nm]; if (nm === "racs") return [{ k: "tp", p: this.p * (1 + RTP), q: this.Q }];
    if (nm === "D2") { if (this.tpar == null) this.tpar = d > 0 ? Math.max(mid, a * 1.005) : Math.min(mid, a * 0.995); return [{ k: "tp", p: this.tpar, q: this.Q }]; }
    const r = []; if (x.etap && d > 0 && this.n === 3 && !this.van4) r.push({ k: "minusz", p: this.lab[2] * (1 - d * x.etap), q: this.Q });
    if (Array.isArray(x.tp)) { if (this.s) r.push({ k: "stop", p: a * (1 + d * 0.002), q: this.Q }); const V = [0.6, 0.25, 1]; r.push({ k: "tp", p: a * (1 + d * x.tp[this.s]), q: this.s === 2 ? this.Q : Math.min(this.Q, V[this.s] * this.qe) }); return r; }
    let tp = a * (1 + d * (this.n > 3 && !this.let ? this.tp4 : x.tp)); if (x.iv && iv && iv.d === d && d * (iv.c - a) > a * 0.006) tp = iv.c; r.push({ k: "tp", p: tp, q: this.Q, iv: x.iv && tp === iv?.c }); return r; }
  dca(p, q) { if (this.let && !(this.let.e > 0)) this.let.e = this.Q; this.n++; if (this.ktp) { this.ktpR = this.ktp; this.ktp = null; } if (q > 0) { this.Q += q; this.C += p * q; } this.s = 0; this.qe = this.Q; this.tpar = null; }
  ki(p, q) { const a = this.atl, z = Math.min(q, this.Q), h = this.d * (p - a) * z; this.Q -= z; this.C = a * this.Q; this.s++; if (this.Q < 1e-9) this.Q = this.C = 0; return h; }
  legrosszabb(p, T = this.tervLab().slice(this.n)) { if (this.let && arguments.length < 2) return Math.min(this.legrosszabb(p, T), this.legrosszabb(p, this.jelLab())); if (!this.Q) return 0; if (this.d < 0) return Math.min(0, this.C - p * this.Q); let q = this.Q, c = this.C; const a = c / q; for (const [lp, lq] of T) if (lp >= p && lp < a * 0.9999) { q += lq; c += lq * lp; } return p * q - c; }
  felfele(p, T = this.tervLab().slice(this.n)) { if (this.let && arguments.length < 2) return Math.min(this.felfele(p, T), this.felfele(p, this.jelLab())); if (!this.Q || this.d > 0) return 0; let q = this.Q, c = this.C; const a = c / q; for (const [lp, lq] of T) if (lp <= p && lp > a * 1.0001) { q += lq; c += lq * lp; } return Math.min(0, c - p * q); }
  teljes(T = this.tervLab().slice(this.n)) { if (this.let && arguments.length < 1) return Math.max(this.teljes(T), this.teljes(this.jelLab())); let c = this.C; const a = this.atl; for (const [lp, lq] of T) if (this.d * (a - lp) > a * 1e-4) c += lq * lp; return c; }
  lebego(ar) { return this.d * (ar * this.Q - this.C); } }

// ── mekkora legyen az új kör belépője HYPE-ban ── szl: {penz, leb, ath}; q0: a jel saját alapmérete (30; rácsnál a láb súlya)
export function belepoMeret(nm, d, p, lab, korok, szl, o = ALAP, q0 = 30) { const eq = Math.max(0, szl.penz + Math.min(0, szl.leb)), din = FAJTA[nm].din, LT = letra(o.utolso ?? 1), legs = lab.map((x, j) => [x, q0 * (din ? (LT.maxu - 1) * DIN.reszek[j] : LT.l3[j] / 30)]); let m = o.suly[nm] * o.szorzo * eq / o.e0 * 40 / p, ok = "";
  const ker = (x, B, sz) => { let q = q0, c = q0 * p; for (const [lp, lq] of legs) if (d > 0 ? lp >= x && lp < p : lp <= x && lp > p) { q += lq; c += lq * lp; } const v = d * (c - x * q), sza = szl.penz * (1 - o.plafon) + B; if (v > 0 && v * m > sza) { m = Math.max(0, sza / v); ok = sz; } };
  if (d > 0) { const x = Math.min(p, szl.ath * (1 - o.le)); ker(x, korok.reduce((s, k) => s + k.legrosszabb(x), 0), "esés-plafon"); } else { const x = p * o.fel; ker(x, korok.reduce((s, k) => s + k.felfele(x), 0), "emelkedés-plafon"); }
  { const c = q0 * p + legs.reduce((s, [a, b]) => s + a * b, 0), sz = o.lev * eq - korok.reduce((s, k) => s + (k.Q ? k.teljes() : 0), 0); if (c * m > sz) { m = Math.max(0, sz / c); ok = "tőkeáttétel-plafon"; } }
  const H = q0 + legs.reduce((s, x) => s + x[1], 0), bent = korok.reduce((s, k) => s + k.Q, 0), be = (x, sz) => { if (x < m) { m = Math.max(0, x); ok = sz; } }; be(o.maxb / q0, "legnagyobb belépő"); be(o.maxl / H, "legnagyobb kör"); be((o.maxt - bent) / q0, "összes HYPE"); if (q0 * m < o.minb) return { q: 0, ok: ok || "kisebb a legkisebb belépőnél" }; return { q: q0 * m, ok }; }

// ── nyilvántartó: gyertyánként lép, a körök állapotát őrzi. Visszajátszásban és a robotban UGYANEZ fut. ──
//  egy gyertya menete: elokeszit (a nyitás pillanata: a jelre nyíló körök, a rács helye) → rendel (a kint nyugvó limitek) → lep (a lezárt gyertya: töltések)
//  valodi: a tőzsdén ténylegesen teljesült saját megbízások kulcsai – ezek akkor is teljesültek, ha az ár csak épp megérintette a szintet
const r1 = (x, k) => k ? Math.round(x / k) * k : x, PIACI = nm => nm === "u1" || nm === "UTAD" || nm.startsWith("EGY");
export class Nyolc { constructor({ jelek, o = ALAP, penz = ALAP.e0, meret = true, naplo = null, kerek = 0 }) { this.J = jelek; this.o = o; this.penz = penz; this.leb = 0; this.meret = meret; this.korok = []; this.utolso = {}; this.od = null; this.nap = naplo; this.b = 0; this.kerek = kerek; this.sorsz = 0; this.elT = 0; this.kint = null; this.valodi = null; this.kihagy = []; }
  kul(nm, d) { return nm + (d > 0 ? "+" : "-"); }
  nyitva(nm, d) { return this.korok.find(k => k.nm === nm && k.d === d); }
  get ath() { return Math.max(this.J.ath, this.mx || 0); }
  szl() { return { penz: this.penz, leb: this.leb, ath: this.ath }; }
  elo() { return this.korok.filter(k => !k.ures); }
  mehet(nm, d, t) { return !this.nyitva(nm, d) && t - (this.utolso[this.kul(nm, d)] ?? -1e18) >= H1; }
  mekkora(nm, d, p, q0, korok = this.elo()) { const lab = nm === "racs" ? [] : this.J.lab(nm, d, p), r = this.meret ? belepoMeret(nm, d, p, lab, korok, this.szl(), this.o, q0) : { q: q0, ok: "" }; return { ...r, q: r1(r.q, this.kerek), lab }; }
  nyit(nm, d, t, p, q0 = 30) { const K = this.kint?.[this.kul(nm, d)], r = K && abs(K.p / p - 1) < 1e-3 ? { q: K.q, ok: K.ok, lab: nm === "racs" ? [] : this.J.lab(nm, d, p) } : this.mekkora(nm, d, p, q0), k = Kor.nyit(nm, d, t, p, r.q, r.lab, this.o.utolso ?? 1); k.id = ++this.sorsz; k.ures = r.q <= 0;
    if (k.ures) { k.e = q0; k.Q = k.qe = q0; k.C = q0 * p; } else this.penz -= p * r.q * 0.0005; k.log = { id: k.id, nm, d, f: [[t, p, k.e]], e: [], legs: k.tervLab(), rend: 1, ok: r.ok, ures: k.ures }; this.nap?.push(k.log); this.me?.push([nm, t, p, r.q, 0, this.penz + Math.min(0, this.leb), d, r.ok]); this.korok.push(k); return k; }
  racsRend(c) { if (this.o.racs === false) return null; const L = this.korok.filter(k => k.nm === "racs"), n = L.length; return n >= 5 ? null : Math.min((n ? L[n - 1].p : c) * (1 - RG[n]), 0.998 * c); }
  racsN() { return this.korok.filter(k => k.nm === "racs").length; }
  zar(k, t, p, q, mi) { const z = Math.min(q, k.Q), h = k.ki(p, q), dij = p * z * 0.0005; if (!k.ures) this.penz += h - dij; k.log.e.push([t, p, z, mi, h, dij]); if (k.Q <= 0) { this.korok = this.korok.filter(x => x !== k); this.utolso[this.kul(k.nm, k.d)] = t; } }
  get mid() { const s = this.J.sav20; return s ? (s.lo + s.hi) / 2 : null; }
  // t: a most induló gyertya kezdete, o: az ára, pc: az előző záró
  elokeszit(t, o, pc) { if (this.elT === t) return; this.elT = t; if (this.o.racs === false) this.od = null; if (t % H4 === 0 || (this.od == null && this.racsN() < 5)) this.od = this.racsRend(pc);
    if (!this.nemNyit) for (const x of this.J.jel) if (this.mehet(x.nm, x.d, t) && (x.d > 0 || this.J.felso(o))) this.nyit(x.nm, x.d, t, x.nm === "u1" ? o : o * (1 + x.d * 2e-4)); }
  // a nyitáskor kint lévő belépő limitek mérettel; a távolabbi a közelebbivel már bent számol. A méret csak 3 %-nál nagyobb változásra módosul (ne cserélődjön ötpercenként)
  belepokMerettel(t, ar) { const uj = {}, V = this.elo(), L = this.J.belepok().filter(x => this.mehet(x.nm, x.d, t) && x.d * (ar - x.p) > 0).map(x => ({ ...x, q0: 30 })); if (this.od != null && this.od < ar) L.push({ nm: "racs", d: 1, p: this.od, q0: 30 * RW[this.racsN()] / 39 }); L.sort((a, b) => abs(a.p - ar) - abs(b.p - ar));
    for (const x of L) { const m = this.mekkora(x.nm, x.d, x.p, x.q0, V), regi = this.kint?.[this.kul(x.nm, x.d)]; let q = m.q; if (regi && regi.q > 0 && q > 0 && abs(regi.p / x.p - 1) < 1e-9 && abs(q / regi.q - 1) < 0.03) q = regi.q; uj[this.kul(x.nm, x.d)] = { nm: x.nm, d: x.d, p: x.p, q, ok: m.ok }; if (q > 0) V.push(Kor.nyit(x.nm, x.d, t, x.p, q, m.lab, this.o.utolso ?? 1)); } this.kint = uj; return Object.values(uj); }
  szabad() { return Math.max(0, this.o.maxt - this.elo().reduce((s, y) => s + y.Q, 0)); }
  // 4. DCA: csak ha a tőkeáttétel, az összes-HYPE korlát és a tartalék engedi; különben marad a mínuszos zárás
  negyedik(k) { const o = this.o, e = FAJTA[k.nm].etap; if (!(o.neg > 0) || !e || k.d < 0 || k.n !== 3) return null; const p = k.lab[2] * (1 - e), teljes = o.neg * k.Q; if (k.ures) return { k: "dca", n: 3, p, q: teljes }; const eq = Math.max(0, this.penz + Math.min(0, this.leb)), E = this.elo(); let q = Math.min(teljes, this.szabad(), Math.max(0, o.lev * eq - E.reduce((s, y) => s + y.teljes(), 0)) / p);
    if (o.negMely > 0) { const x = Math.min(p, this.ath * (1 - o.negMely)); q = Math.min(q, Math.max(0, this.penz * (1 - o.plafon) + E.reduce((s, y) => s + y.legrosszabb(x), 0)) / Math.max(1e-9, p - x)); } return q >= o.negMin * k.Q ? { k: "dca", n: 3, p, q } : null; }
  dcaK(k) { const n4 = this.negyedik(k); k.van4 = !!n4; k.tp4 = this.o.negTp; if (n4) return [{ ...n4, q: k.ures ? n4.q : r1(n4.q, this.kerek) }]; return k.dcaK(this.J.szintek(k.d)).map(x => ({ ...x, q: r1(this.meret && !k.ures ? Math.min(x.q, this.szabad()) : x.q, k.ures ? 0 : this.kerek) })); }
  kiK(k) { this.dcaK(k); return k.kilepok(this.J.iv.leg, this.mid).map(x => ({ ...x, q: x.q === k.Q || k.ures ? x.q : r1(x.q, this.kerek) })); }
  lep(b, pc) { const [t, o, h, l, c] = b, J = this.J, W = this.valodi, van = x => !!W && W.has(x), HO = !!this.holt, tul = (d, p, e = 2e-4) => HO ? false : d > 0 ? l <= p * (1 - e) : h >= p * (1 + e), cel = (d, p) => HO ? false : d > 0 ? h >= p * 1.0002 : l <= p * 0.9998; this.mx = Math.max(this.mx || 0, h); if (!HO) this.elokeszit(t, o, pc);
    // nyugvó belépők
    for (const x of J.belepok()) if ((!this.nemNyit || van("E" + this.kul(x.nm, x.d))) && this.mehet(x.nm, x.d, t) && (van("E" + this.kul(x.nm, x.d)) || (tul(x.d, x.p) && x.d * (o - x.p) > 0))) this.nyit(x.nm, x.d, t, x.p);
    // rács: egy láb gyertyánként, kiszállás csak ha nem volt vétel
    { const od = this.od; let volt = false; if (od != null && ((!this.nemNyit && tul(1, od)) || van("Eracs+"))) { const p = Math.min(od, o); this.nyit("racs", 1, t, p, 30 * RW[this.racsN()] / 39); this.od = this.racsRend(Math.min(p, c)); volt = true; }
      let z = false; for (;;) { const L = this.korok.filter(k => k.nm === "racs" && k.t !== t), k = L[L.length - 1]; if (!k || !(van("T" + k.id) || (!volt && cel(1, k.p * (1 + RTP))))) break; this.zar(k, t, Math.max(k.p * (1 + RTP), o), k.Q, "TP +4 %"); z = true; } if (z) this.od = this.racsRend(c); }
    for (const k of [...this.korok]) { if (k.nm === "racs") continue; const { d, nm } = k, belep = k.t === t, st = nm === "st3" || nm === "st30", ma = PIACI(nm); if (belep && !ma) continue; let volt = false;
      for (;;) { const x = this.dcaK(k)[0]; if (!x || !(van("L" + k.id + ":" + x.n) || tul(d, x.p, ma ? 0 : 2e-4))) break; k.dca(x.p, x.q); if (!k.ures) this.penz -= x.p * x.q * 0.0005; if (x.q > 0) k.log.f.push([t, x.p, x.q]); volt = true; }
      if (volt || belep) continue;
      for (const x of this.kiK(k)) { if (!k.Q) break; if (x.k === "tp") { if (cel(d, x.p) || van("T" + k.id)) this.zar(k, t, st || ma ? (nm === "st30" ? Math.max(x.p, d > 0 ? o : 0) : d > 0 ? Math.max(x.p, o) : Math.min(x.p, o)) : x.p, x.q, x.kezi ? "kézi TP" : x.iv ? "TP a tiszta ív céljánál" : nm === "st30" ? `TP${k.s + 1}` : "TP"); } else if (d > 0 ? l <= x.p : h >= x.p) this.zar(k, t, d > 0 ? Math.min(o, x.p) : Math.max(o, x.p), k.Q, x.k === "minusz" ? "mínuszos zárás: 12 %-kal az utolsó DCA alatt" : "maradék zár az átlagnál"); } }
    if (this.b++ % 96 === 0) this.penz -= 0.0001 * c * this.elo().reduce((s, k) => s + k.d * k.Q, 0);
    this.leb = this.elo().reduce((s, k) => s + k.lebego(k.d > 0 ? l : h), 0); this.valodi = null; }
  // mentés / visszatöltés (újraindulás): a jelek a gyertyákból újraszámolódnak, csak a körök és a számlálók mentődnek
  ment() { return { korok: this.korok, utolso: this.utolso, od: this.od, sorsz: this.sorsz, elT: this.elT, kint: this.kint, b: this.b, mx: this.mx }; }
  tolt(x) { Object.assign(this, x); this.korok = (x.korok || []).map(k => new Kor(k)); } }
