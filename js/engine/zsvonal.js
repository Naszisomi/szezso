// SAJÁT VONALAK ÉS NYILAK – Zsófi módján (2026-12-28 13:02: „Miért csak 4hn és miért csak alul húz vonalat? És miért nem tesz nyilakat? Ez mind matek, matematikai logika.”)
//  Vonal: kanócvégtől kanócvégig, a kezdete és a mostani gyertya közt semmi nem lóg ki (alul az aljak alsó, felül a csúcsok felső burka); 5p, 15p, 1h, 4h, 1D.
//  Nyíl: feltételes – akkor él, ha az ár a vonalon túl ZÁR. Hossza a forma átmérőjéből (a vonaltól mért legnagyobb távolság) 0,66× · 1× · 1,4×, a hegy szintre ugratása (ugr) kikapcsolva: Zsófi 273 nyílhegyéből 46 % esik szintre, eltolva 50 % – nem javított.
//  A vonal és a nyilai együtt élnek: ha az ár záróárral visszamegy a vonal mögé, vagy a cél megvolt, a nyíl eltűnik. A mostani ártól 20 %-nál messzebbi hegyet nem rajzol (irreális forgatókönyv ne legyen a képen). Csak rajz: nem nyit, nem zár, nem küld semmit.
import { Tamasz } from "../tamasz.js";
export const NYIL = [0.66, 1, 1.4], KAP = { ugr: 0, messze: 0.2 };
const tuk = g => ({ t: g.t, h: -g.l, l: -g.h, c: -g.c });
export class Rajzolo { constructor(o = {}) { this.o = { k: 2, N: 200, mb: 5, tobb: true, ...o }; this.S = [new Tamasz(this.o), new Tamasz(this.o)]; this.n = 0; this.G = []; this.piv = []; this.fvg = []; }
  be(g) { const { G } = this; G.push(g); const i = G.length - 1, r = [this.S[0].be(g), this.S[1].be(tuk(g))];
    this.piv = this.piv.filter(x => x.d > 0 ? g.h <= x.p : g.l >= x.p); this.fvg = this.fvg.filter(x => x.d > 0 ? g.l > x.p2 : g.h < x.p2);   // csak a még ki nem söpört szélső pont és a be nem töltött rés szint
    if (i > 5) { const j = i - 3, w = G.slice(j - 3, i + 1); if (w.every(x => x.h <= G[j].h)) this.piv.push({ d: 1, p: G[j].h, t: G[j].t }); if (w.every(x => x.l >= G[j].l)) this.piv.push({ d: -1, p: G[j].l, t: G[j].t }); if (this.piv.length > 80) this.piv.shift();
      const a = G[i - 2], A = this.S[0].A; if (g.l - a.h > 0.15 * A) this.fvg.push({ d: 1, p: g.l, p2: a.h, t: a.t }); if (a.l - g.h > 0.15 * A) this.fvg.push({ d: -1, p: g.h, p2: a.l, t: a.t }); if (this.fvg.length > 60) this.fvg.shift(); }
    return r; }
  // a legközelebbi valódi szint a hegynél: legfeljebb ugr × ATR távolságra, és nem a kezdet túloldalán
  szint(p, d, p0) { const m = KAP.ugr * this.S[0].A; let b = p, bd = m; for (const x of [...this.piv.map(q => q.p), ...this.fvg.map(q => q.p)]) { const e = Math.abs(x - p); if (e < bd && (x - p0) * d > 0.3 * m) { bd = e; b = x; } } return b; }
  // hány külön helyen támaszkodik a vonalra az ár (0,15 ATR-en belül, legalább 3 gyertya távolságra)
  erint(v, s) { const { G } = this, A = this.S[0].A, e = v.st > 0 ? v.bi : G.length - 1; let n = 0, ut = -9; for (let u = v.a; u < e; u++) { const y = s * (v.p + v.s * (u - v.a)), x = s > 0 ? G[u].l : G[u].h; if (Math.abs(x - y) < 0.15 * A) { if (u - ut >= 3) n++; ut = u; } } return n; }
  // vonalak és nyilak a mostani gyertyánál; s: 1 alsó vonal (törése lefelé visz), −1 felső (felfelé)
  kep({ max = 2, tav = 8, nyil = true, rend = "pont" } = {}) { const { G } = this, i = G.length - 1, ki = []; if (i < 25) return ki; const c = G[i].c, A = this.S[0].A;
    for (const [q, s] of [[0, 1], [1, -1]]) { const L = this.S[q].el.map(v => ({ v, most: s * (v.p + v.s * (i - v.a)) })).filter(x => Math.abs(x.most - c) < tav * A).map(x => ({ ...x, e: this.erint(x.v, s), tavol: Math.abs(x.most - c) / A })).sort((x, y) => rend === "kozel" ? x.tavol - y.tavol : (y.e * 1.5 - y.tavol * 0.7 - (i - y.v.b) / 40) - (x.e * 1.5 - x.tavol * 0.7 - (i - x.v.b) / 40)), jo = [];
      for (const x of L) if (!jo.some(y => Math.abs(y.most - x.most) < 0.35 * A) && jo.length < max) jo.push(x);
      for (const { v, most } of jo) { const e = v.st > 0 ? v.bi : i; let h = 0; for (let u = v.a; u <= e; u++) { const y = s * (v.p + v.s * (u - v.a)); h = Math.max(h, s > 0 ? G[u].h - y : y - G[u].l); }
        const d = -s, k0 = v.st > 0 ? v.bi : i, p0 = s * (v.p + v.s * (k0 - v.a)); let mx = 0; if (v.st > 0) for (let u = v.bi + 1; u <= i; u++) mx = Math.max(mx, d > 0 ? G[u].h - p0 : p0 - G[u].l);
        const ny = nyil ? NYIL.map((m, z) => ({ z: z + 1, p: this.szint(p0 + d * m * h, d, p0) })).filter((x, z, T) => (x.p - p0) * d > mx && Math.abs(x.p / c - 1) <= KAP.messze && (!z || Math.abs(x.p - T[z - 1].p) > 0.1 * A)) : [];
        ki.push({ s, t1: v.ta, p1: s * v.p, t2: v.tb, p2: s * v.pb, most, mered: s * v.s, st: v.st, h, d, p0, t0: G[k0].t, nyil: ny }); } }
    return ki; } }
