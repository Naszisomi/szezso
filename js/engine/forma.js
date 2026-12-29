// FORMA + CRT → IRÁNY (Zsófi, 2026-12-28 13:11: „a minta adja az irányt, illetve a crt. A nyíl akarat, hogy meddig mehetnek.”)
//  1) a saját alsó és felső vonalakból forma; 2) a forma iránya; 3) a felette lévő idősík CRT-je (szélsöprés + visszazárás); 4) együtt: egyetért / vitatja / nincs CRT.
import { Rajzolo, NYIL } from "./zsvonal.js";
export const IRANY = { "emelkedő ék": -1, "ereszkedő ék": 1, "emelkedő háromszög": 1, "ereszkedő háromszög": -1, "medve zászló": -1, "bika zászló": 1, "medve pennant": -1, "bika pennant": 1, "emelkedő csatorna": 0, "ereszkedő csatorna": 0, "szimmetrikus háromszög": 0, "táguló": 0 };
export const FO = { lapos: 0.02, tart: 0.7, tag: 1.3, elo: 0.8, minGy: 10, minM: 2 };   // lapos: ATR/gyertya alatt vízszintes · tart: ennyi arány alatt összetart · tag: fölötte tágul · elo: az előző mozdulat a forma magasságához · minM: legkisebb magasság ATR-ben
export class FormaMotor extends Rajzolo {
  // a mostani legjobb forma: mindkét oldalon élő vonal, amelyek egy időben fogják közre az árat
  forma() { const { G } = this, i = G.length - 1, A = this.S[0].A; if (i < 40) return null; let jo = null; const al = this.S[0].el.filter(v => v.st === 0), fe = this.S[1].el.filter(v => v.st === 0), E = new Map(), er = (v, s) => { if (!E.has(v)) E.set(v, this.erint(v, s)); return E.get(v); };
    for (const a of al) for (const f of fe) { const s = Math.max(a.a, f.a); if (i - s < FO.minGy || a.b <= s || f.b <= s) continue; const ya = u => a.p + a.s * (u - a.a), yf = u => -(f.p + f.s * (u - f.a)), g0 = yf(s) - ya(s), g1 = yf(i) - ya(i); if (g1 <= 0 || Math.max(g0, g1) < FO.minM * A || G[i].c > yf(i) || G[i].c < ya(i)) continue;
      const n = er(a, 1) + er(f, -1), p = n * 1.5 - (i - Math.max(a.b, f.b)) / 15 + Math.log2((i - s) / 10) - (g1 / g0 > FO.tag ? 4 : 0); if (!jo || p > jo.pont) { const ma = a.s / A, mf = -f.s / A, ar = g1 / g0; jo = { a, f, s, g0, g1, ma, mf, ar, n, pont: p }; } }
    if (!jo) return null; const { a, f, s, g0, ma, mf, ar } = jo, L = FO.lapos, h = Math.max(g0, jo.g1); let ref = G[s].c, hossz = Math.max(8, Math.round((i - s) * 0.6)), mx = -Infinity, mn = Infinity; for (let u = Math.max(0, s - hossz); u <= s; u++) { mx = Math.max(mx, G[u].h); mn = Math.min(mn, G[u].l); } const fel = ref - mn, le = mx - ref, elo = Math.max(fel, le) < FO.elo * h ? 0 : fel > le ? 1 : -1; let nev;
    if (ar > FO.tag) nev = "táguló"; else if (Math.abs(mf) < L && ma >= L) nev = "emelkedő háromszög"; else if (Math.abs(ma) < L && mf <= -L) nev = "ereszkedő háromszög";
    else if (ma >= L && mf >= L) nev = ar < FO.tart ? "emelkedő ék" : elo < 0 ? "medve zászló" : "emelkedő csatorna"; else if (ma <= -L && mf <= -L) nev = ar < FO.tart ? "ereszkedő ék" : elo > 0 ? "bika zászló" : "ereszkedő csatorna";
    else if (ar < FO.tart + 0.15) nev = elo > 0 ? "bika pennant" : elo < 0 ? "medve pennant" : "szimmetrikus háromszög"; else nev = "oldalazó sáv";
    return { nev, d: IRANY[nev] ?? 0, elo, h, s, i, ts: G[s].t, a: { t1: a.ta, p1: a.p, t2: a.tb, p2: a.pb, m: a.s, i0: a.a }, f: { t1: f.ta, p1: -f.p, t2: f.tb, p2: -f.pb, m: -f.s, i0: f.a }, n: jo.n, alMost: a.p + a.s * (i - a.a), feMost: -(f.p + f.s * (i - f.a)), A }; } }
// CRT: egy lezárt gyertya szélét a következő (vagy az azt követő) kisöpri és a tartományba visszazár → cél az 50 %, majd a túlsó szél; megdől, ha a söprés szélén túl zár, vagy a túlsó szél megvolt
export class CrtMotor { constructor() { this.K = []; this.el = null; }
  be(g) { const K = this.K, e = this.el; if (e) { if (e.d > 0 ? g.c < e.szel : g.c > e.szel) this.el = null; else { if (e.d > 0 ? g.h >= e.fel : g.l <= e.fel) e.felV = 1; if (e.d > 0 ? g.h >= e.cel : g.l <= e.cel) this.el = null; } if (this.el && ++e.kor > 8) this.el = null; }
    for (const q of [1, 2]) { const r = K[K.length - q]; if (!r || r.h <= r.l) continue; const kozt = K.slice(K.length - q + 1); if (kozt.some(x => x.c > r.h || x.c < r.l)) continue; const mx = Math.max(g.h, ...kozt.map(x => x.h)), mn = Math.min(g.l, ...kozt.map(x => x.l)); if (g.c < r.l || g.c > r.h) continue;
      const le = mx > r.h, fe = mn < r.l; if (le === fe) continue; if (le && g.l <= r.l || fe && g.h >= r.h) continue; this.el = { d: le ? -1 : 1, t: g.t, fel: (r.h + r.l) / 2, cel: le ? r.l : r.h, szel: le ? mx : mn, kor: 0, felV: 0 }; break; }
    K.push(g); if (K.length > 5) K.shift(); return this.el; } }
export const FELETTE = { "5p": 36e5, "15p": 144e5, "1h": 864e5, "4h": 6048e5, "1D": 6048e5 };
export { NYIL };
