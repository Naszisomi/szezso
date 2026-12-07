// Likvidációs térkép (js/engine/liqBands) – hely ÉS intenzitás (Zsófi, 2026-12-07: „a likviditászűrője … nem csak a helyet, hanem
//  az intenzitást is mutatja”). 6 óránként, csak az addigi 1h gyertyákból (előretekintés nélkül): a legsűrűbb sáv az ár fölött (short-
//  likvidációk) és alatta (long-likvidációk), ±2–20 %-on. Mérés 7 napra: (1) melyiket éri el előbb az ár – a sűrűbbet? (2) eléri-e a sávot
//  (vonzás) a véletlen, ugyanakkora távolságú szinthez képest; (3) a sáv érintése után fordul-e (≥ 2 % vissza 24 órán belül).
import fs from 'fs';
import { liqBands } from '../js/engine/liqmap.js';
const D = JSON.parse(fs.readFileSync(process.env.SRC || 'data/h24-hype.json', 'utf8'));
const B = D.b1h.map(r => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] })), N = B.length, H7 = 168;
const first = (k, up, dn) => { for (let q = k + 1; q < Math.min(N, k + H7); q++) { const u = B[q].h >= up, d = B[q].l <= dn; if (u && d) return 0; if (u) return 1; if (d) return -1; } return null; };
const hitAt = (k, p, dir) => { for (let q = k + 1; q < Math.min(N, k + H7); q++) if (dir > 0 ? B[q].h >= p : B[q].l <= p) return q; return -1; };
const rows = [];
for (let k = 1100; k < N - H7; k += 6) {
  const px = B[k].c, bands = liqBands(B.slice(0, k + 1), 1000).map(g => ({ p: g.p, w: g.long + g.short })).filter(g => Math.abs(g.p / px - 1) >= 0.02);
  const up = bands.filter(g => g.p > px).sort((a, b) => b.w - a.w)[0], dn = bands.filter(g => g.p < px).sort((a, b) => b.w - a.w)[0];
  if (!up || !dn) continue;
  const f = first(k, up.p, dn.p), denseUp = up.w > dn.w, ratio = Math.max(up.w, dn.w) / Math.min(up.w, dn.w);
  const du = up.p / px - 1, dd = 1 - dn.p / px;
  // reakció: az elsőként elért sávnál ≥ 2 % visszafordulás 24 órán belül
  let rev = null; if (f === 1 || f === -1) { const g = f === 1 ? up : dn, q = hitAt(k, g.p, f); if (q > 0) { rev = false; for (let z = q; z < Math.min(N, q + 24); z++) if (f === 1 ? B[z].l <= g.p * 0.98 : B[z].h >= g.p * 1.02) { rev = true; break; } } }
  // kontroll: egy ugyanabban az irányban, a sáv távolságának 70 %-án lévő tetszőleges szint – ott is fordul-e ugyanannyira
  let crev = null; if (f === 1 || f === -1) { const g = f === 1 ? up : dn, lvl = px * (1 + 0.7 * (g.p / px - 1)), q = hitAt(k, lvl, f); if (q > 0) { crev = false; for (let z = q; z < Math.min(N, q + 24); z++) if (f === 1 ? B[z].l <= lvl * 0.98 : B[z].h >= lvl * 1.02) { crev = true; break; } } }
  const gw = f === 1 ? up.w : f === -1 ? dn.w : null;
  rows.push({ t: B[k].t, f, denseUp, ratio, du, dd, rev, crev, gw });
}
const half = (B[1100].t + B[N - H7].t) / 2, pct = (a, b) => b ? (100 * a / b).toFixed(0) + '%' : '-';
// véletlen kontroll: ugyanakkora távolságok, de a „sűrűbb” oldal véletlen – a sűrűbb oldal elsőbbsége a távolsággal is összefügg, ezért
//  a kontroll: a KÖZELEBBI sáv elsőbbsége (a távolság hatása); az intenzitás akkor ér valamit, ha a sűrűbb oldal a távolságon túl is nyer
const S = (R, lab) => { const r = R.filter(x => x.f === 1 || x.f === -1), dense = r.filter(x => (x.f === 1) === x.denseUp).length, near = r.filter(x => (x.f === 1) === (x.du < x.dd)).length;
  const far = r.filter(x => (x.du < x.dd) !== x.denseUp), farW = far.filter(x => (x.f === 1) === x.denseUp).length;
  const rv = r.filter(x => x.rev != null);
  console.log(`${lab.padEnd(28)} n=${r.length}  a sűrűbb oldal előbb: ${pct(dense, r.length)}  a közelebbi előbb: ${pct(near, r.length)}  ha a sűrűbb a TÁVOLABBI: ${pct(farW, far.length)} (n=${far.length})  fordulás a sávnál: ${pct(rv.filter(x => x.rev).length, rv.length)}`); };
S(rows, 'mind'); S(rows.filter(x => x.t < half), '1. félév'); S(rows.filter(x => x.t >= half), '2. félév'); S(rows.filter(x => x.ratio >= 2), 'erős különbség (≥2×)'); S(rows.filter(x => x.ratio >= 3), 'nagy különbség (≥3×)');
{ const r = rows.filter(x => x.rev != null && x.crev != null), ws = r.map(x => x.gw).sort((a, b) => a - b), q1 = ws[Math.floor(ws.length / 3)], q2 = ws[Math.floor(2 * ws.length / 3)];
  const R = a => pct(a.filter(x => x.rev).length, a.length), C = a => pct(a.filter(x => x.crev).length, a.length);
  console.log(`fordulás a sávnál ${R(r)} – a tetszőleges, közelebbi szintnél ${C(r)} (n=${r.length})`);
  console.log(`intenzitás szerint: gyenge harmad ${R(r.filter(x => x.gw <= q1))} · közepes ${R(r.filter(x => x.gw > q1 && x.gw <= q2))} · erős harmad ${R(r.filter(x => x.gw > q2))}`); }
fs.writeFileSync('/tmp/likvintenz.json', JSON.stringify(rows));
