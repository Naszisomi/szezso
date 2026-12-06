// 1/d rész – Ék: Zsófi két átmérője (2026-12-06), csak HYPE.
// Felismerés: a Minták v2 indikátor (js/engine/patterns2.js) ék-jelei (emelkedő / eső ék, kitörés), 1h és 4h.
// Kitörés Zsófi szerint: az első gyertya az utolsó érintési pont után, amelynek KANÓCA átszúrja a kitörési oldal vonalát;
// a kitörési pont = a vonal értéke ott. (A motor jele záróárra jön – mi visszakeressük a korábbi kanócos átszúrást.)
// Célok a kitöréstől kivetítve:
//   TP1 (kisebb átmérő): az ellenkező oldali vonal UTOLSÓ érintése (pivot ára) és a kitörési pont közti árkülönbség
//   TP2 (nagyobb átmérő): az ék széles vége: az első csúcs- és az első alj-érintés árkülönbsége
// Mérés: eléri-e a célt, mielőtt az ár a motor stopján túlmenne (érvénytelenítés), legfeljebb 3×W gyertya (W = az ék hossza).
// Kontroll: véletlen időpont, ugyanaz az irány, ugyanaz a %-os cél- és stoptávolság, ugyanaz a horizont (célonként 5).
// Fordulás a célnál: f = 0,8 / 1,0 / 1,2-szeres távolságban 1,5% vissza, mielőtt 1,5%-kal továbbmenne (72 óra, 1h gyertyákon).
import fs from 'fs'; import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { patterns2 } = await import(path.join(ROOT, 'js/engine/patterns2.js'));
const D = JSON.parse(fs.readFileSync(process.env.SRC || path.join(ROOT, 'data/h24-hype.json')));
const dec = a => a.map(x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: x[5], done: true }));
const H1 = dec(D.b1h), MID = H1[Math.floor(H1.length / 2)].t;
const agg15 = a => { const m = []; for (const b of a) { const k = b.t - b.t % 900000, g = m[m.length - 1]; if (!g || g.t !== k) m.push({ ...b, t: k }); else { g.h = Math.max(g.h, b.h); g.l = Math.min(g.l, b.l); g.c = b.c; g.v += b.v; } } return m; };
const TF = { ...(process.env.TF15 ? { '15m': [agg15(dec(D.b5)), 900] } : {}), '1h': [H1, 3600], '4h': [dec(D.b4h), 14400] };
let seed = 11; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const i1h = t => { let lo = 0, hi = H1.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (H1[m].t < t) lo = m + 1; else hi = m; } return lo; };
// eléri-e a célt az érvénytelenítés előtt (1h gyertyákon, t0-tól, legfeljebb hz órán át)
const reach = (t0, d, tgt, inv, hz) => { for (let j = i1h(t0); j < Math.min(H1.length, i1h(t0) + hz); j++) { const b = H1[j];
  if (d > 0 ? b.l <= inv : b.h >= inv) return 0; if (d > 0 ? b.h >= tgt : b.l <= tgt) return 1; } return 0; };
const rev = (t0, d, lvl, inv, hz) => { for (let j = i1h(t0); j < Math.min(H1.length, i1h(t0) + hz); j++) { const b = H1[j];
  if (d > 0 ? b.l <= inv : b.h >= inv) return null;
  if (d > 0 ? b.h >= lvl : b.l <= lvl) { for (let k = j; k < Math.min(H1.length, j + 72); k++) { const c = H1[k];
      if (d > 0 ? c.h >= lvl * 1.015 : c.l <= lvl * 0.985) return 0; if (d > 0 ? c.l <= lvl * 0.985 : c.h >= lvl * 1.015) return 1; } return 0; } } return null; };
const rows = [];
for (const [tf, [B, sec]] of Object.entries(TF)) {
  const r = patterns2(B, sec, Infinity); const ms = sec * 1000;
  for (const s of r.sig) {
    if (!/ ék – kitörés/.test(s.name) || /táguló/.test(s.name) || s.belepo !== 'kitörés' || !s.piv) continue;
    const d = s.dir, ln = s.lines[0];                 // lines[0] = a kitörési oldal vonala (valós árban)
    const iA = B.findIndex(b => b.t === ln[0]), iB = B.findIndex(b => b.t === ln[2]); if (iA < 0 || iB <= iA) continue;
    const sl = (ln[3] - ln[1]) / (iB - iA), L = k => ln[1] + sl * (k - iA);
    const lastPiv = Math.max(...s.piv.map(p => p[1]));
    // ELŐRETEKINTÉS NÉLKÜL (javítva 2026-12-06): az utolsó érintési pont megerősítését nem ismerjük, ezért a kanócos
    // visszakeresés helyett a motor (záróáras) kitörési gyertyáját vesszük – a kitörési pont a vonal értéke ott
    const k = s.i;
    const BP = L(k);
    // pivotok valós árban: a tükrözött futásban a 'H' a valós mélypont – az irány szerint választjuk az ellenkező oldalt
    const opp = s.piv.filter(p => (d > 0 ? p[0] === 'L' : p[0] === 'L')).sort((a, b) => a[1] - b[1]);   // a transzformált térben mindig 'L' az ellenoldal
    const hs = s.piv.filter(p => p[0] === 'H').sort((a, b) => a[1] - b[1]);
    if (!opp.length || !hs.length) continue;
    const tp1 = Math.abs(BP - opp[opp.length - 1][2]), tp2 = Math.abs(hs[0][2] - opp[0][2]);
    const W = lastPiv - s.piv[0][1], hz = Math.max(sec < 3600 ? 6 : 24, Math.round(3 * W * sec / 3600)), t0 = B[k].t + ms, inv = s.stop;
    for (const [nm, dist] of [['TP1 kisebb átmérő', tp1], ['TP2 nagyobb átmérő', tp2]]) {
      if (!(dist > 0)) continue;
      const tgt = BP + d * dist, hit = reach(t0, d, tgt, inv, hz);
      const dt = dist / BP, di = Math.abs(inv / BP - 1); let cs = 0;
      for (let q = 0; q < 5; q++) { const j = 50 + Math.floor(rnd() * (H1.length - hz - 60)), ref = H1[j].c;
        cs += reach(H1[j].t + 3600000, d, ref * (1 + d * dt), ref * (1 - d * di), hz); }
      const rv = [0.8, 1.0, 1.2].map(f => rev(t0, d, BP + d * f * dist, inv, hz));
      rows.push({ tf, name: s.name, cel: nm, hit, d, inv, hz, t0, ctrl: cs / 5, dt, half: t0 >= MID ? 2 : 1, rv, t: B[k].t, BP, tgt });
    }
  }
}
fs.writeFileSync(process.env.OUT || '/tmp/ekcel.json', JSON.stringify(rows));
const pct = x => `${Math.round(100 * x)}%`.padStart(4);
console.log('HYPE ék – Zsófi két átmérője, kanócos kitörés (Minták v2 felismerés)');
for (const tf of ['15m', '1h', '4h']) for (const nm of ['TP1 kisebb átmérő', 'TP2 nagyobb átmérő']) {
  const v = rows.filter(r => r.tf === tf && r.cel === nm); if (!v.length) continue;
  const m = (a, f) => a.length ? a.reduce((s, r) => s + f(r), 0) / a.length : NaN;
  const h1 = v.filter(r => r.half === 1), h2 = v.filter(r => r.half === 2);
  const rvs = [0, 1, 2].map(i => { const z = v.map(r => r.rv[i]).filter(x => x != null); return z.length ? `${pct(z.reduce((a, b) => a + b, 0) / z.length)} (${z.length})` : '–'; });
  console.log(`${tf} ${nm.padEnd(20)} n=${String(v.length).padStart(3)}  teljesül ${pct(m(v, r => r.hit))}  véletlen ${pct(m(v, r => r.ctrl))}  | félévek ${pct(m(h1, r => r.hit))}/${pct(m(h1, r => r.ctrl))}  ${pct(m(h2, r => r.hit))}/${pct(m(h2, r => r.ctrl))}  | medián táv ${(100 * v.map(r => r.dt).sort((a, b) => a - b)[v.length >> 1]).toFixed(1)}%  | fordulás 0,8/1,0/1,2: ${rvs.join(' / ')}`);
}
