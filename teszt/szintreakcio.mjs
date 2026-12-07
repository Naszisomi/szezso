// Kulcsszintek reakciója (2026-12-07, Zsófi: „csekkold az indikátoraink működési módjait a 2 éven, és az alapján használd őket”):
//  VPOC (vp.js, 1h, 100 gyertya), leggyakoribb ár (struct2.mostTouched, 1h, 200), RBME/POI (struct2.pois, az aktiválás után),
//  BigBeluga P&D egyensúly (struct2.premiumDiscount sr 50 / macro 200). 6 óránként, csak az addigi gyertyákból. Mérés: (1) vonzás – eléri-e
//  az ár 7 napon belül, a véletlen, ugyanakkora távolságú (ellenkező oldali) szinthez képest; (2) reakció – az első érintés után ≥ 1,5 %
//  visszafordulás 24 órán belül, a szint és az ár közti 70 %-os tetszőleges szinthez képest. Két félév.
import fs from 'fs';
import { volumeProfile } from '../js/engine/vp.js';
import { mostTouched, pois, premiumDiscount } from '../js/engine/struct2.js';
import { nyClock } from '../js/engine/ny.js';
const D = JSON.parse(fs.readFileSync(process.env.SRC || 'data/h24-hype.json', 'utf8'));
const TF = process.env.TF || '1h', KEY = { '1h': 'b1h', '4h': 'b4h', '1D': 'd1' }[TF], PER = { '1h': 1, '4h': 4, '1D': 24 }[TF];
const B = D[KEY].map(r => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5], done: true })), N = B.length, H7 = Math.round(168 * (process.env.DAYS ? +process.env.DAYS / 7 : 1) / PER);
// a pois() a végén csak a még meg nem érintetteket adja vissza (előretekintés) – itt az összes, az aktiválás és az első érintés idejével
const NY = nyClock(B), POI = []; { let h = null, l = null, prev = false; for (let i = 0; i < N; i++) { const b = B[i], m = NY.min[i], inS = m >= 660 && m < 810;
  if (inS && !prev) { h = b.h; l = b.l; } else if (inS) { h = Math.max(h, b.h); l = Math.min(l, b.l); }
  if (!inS && prev && h !== null) { POI.push({ lvl: (h + l) / 2, active: b.t + 870 * 60000 + (NY.wd[i] === 5 ? 2 * 86400000 : 0), hitT: Infinity }); h = l = null; }
  for (const p of POI) if (p.hitT === Infinity && b.t >= p.active && b.l <= p.lvl && b.h >= p.lvl) p.hitT = b.t;
  prev = inS; } }
const hitAt = (k, p) => { const up = p > B[k].c; for (let q = k + 1; q < Math.min(N, k + H7); q++) if (up ? B[q].h >= p : B[q].l <= p) return q; return -1; };
const react = (k, p, R = 0.015) => { const up = p > B[k].c, q = hitAt(k, p); if (q < 0) return null; for (let z = q; z < Math.min(N, q + Math.max(1, Math.round(24 / PER))); z++) if (up ? B[z].l <= p * (1 - R) : B[z].h >= p * (1 + R)) return true; return false; };
const rows = { VPOC: [], 'leggyakoribb ár': [], 'RBME/POI': [], 'P&D egyensúly 50': [], 'P&D egyensúly 200': [] };
for (let k = 200; k < N - H7; k += Math.max(1, Math.round(6 / PER))) {
  const px = B[k].c, W = B.slice(k - 199, k + 1), vp = volumeProfile(W.slice(-100), 0.001), pd = premiumDiscount(W), poi = POI.filter(p => p.active <= B[k].t + 3600000 && p.hitT > B[k].t).slice(-1)[0];
  const L = { VPOC: vp && vp.poc, 'leggyakoribb ár': mostTouched(W, 200), 'RBME/POI': poi && poi.lvl, 'P&D egyensúly 50': pd.sr && pd.sr.eq, 'P&D egyensúly 200': pd.macro && pd.macro.eq };
  for (const [n, p] of Object.entries(L)) { if (!(p > 0)) continue; const dist = p / px - 1; if (Math.abs(dist) < 0.01 || Math.abs(dist) > 0.15) continue;
    const opp = px * (1 - dist), ctl = px * (1 + 0.7 * dist);
    rows[n].push({ t: B[k].t, hit: hitAt(k, p) > 0, hitO: hitAt(k, opp) > 0, r: react(k, p), rc: react(k, ctl) }); } }
const half = (B[200].t + B[N - H7].t) / 2, pc = (a, b) => b ? Math.round(100 * a / b) + '%' : '-';
for (const [n, R] of Object.entries(rows)) for (const [lab, A] of [['mind', R], ['1. félév', R.filter(x => x.t < half)], ['2. félév', R.filter(x => x.t >= half)]]) {
  const rr = A.filter(x => x.r != null && x.rc != null);
  console.log(`${(n + ' – ' + lab).padEnd(30)} n=${String(A.length).padStart(4)}  eléri 7 napon belül ${pc(A.filter(x => x.hit).length, A.length)} (ellenkező oldal ${pc(A.filter(x => x.hitO).length, A.length)})  fordul ≥1,5 % ${pc(rr.filter(x => x.r).length, rr.length)} (tetszőleges ${pc(rr.filter(x => x.rc).length, rr.length)})`); }
