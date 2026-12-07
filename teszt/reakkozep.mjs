// Reakk-közép mérés (Zsófi, 2026-12-07 – „ennél a reakktípusnál a közép a biztos, középig vissza, aztán gapet zárhat, illetve
//  invalidálódhat”). Az app Wyckoff-indikátora (js/engine/wyckoff2.js) adja a tartományokat. Előretekintés nélkül: a tartomány
//  széleit az első két esemény (SC+AR, ill. BC+AR_lo) adja, az AR időpontjában ismert árakból. Utána az első érintés a tartomány
//  alsó negyedében (long) / felső negyedében (short) a belépő; kimenet 30 napon belül: a közép (50 %) vagy a túloldal (100 %)
//  előbb, mint az érvénytelenítés (a szél − 0,3 tartomány). Kontroll: véletlen órák ugyanazokkal a %-os távolságokkal.
import fs from 'fs';
import { wyckoffScan } from '../js/engine/wyckoff2.js';
const SRC = process.env.SRC || 'data/h24-hype.json';
const D = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const out = [];
function outcome(bars, i0, dir, e, tgt, inv, maxBars) { for (let k = i0 + 1; k < Math.min(bars.length, i0 + maxBars); k++) { const b = bars[k];
    const hitInv = dir > 0 ? b.l <= inv : b.h >= inv, hitT = dir > 0 ? b.h >= tgt : b.l <= tgt;
    if (hitInv && hitT) return 'mindkettő'; if (hitInv) return 'inv'; if (hitT) return 'cél'; } return 'nyitott'; }
for (const [tf, key, perDay] of [['1h', 'b1h', 24], ['4h', 'b4h', 6]]) {
  const bars = D[key].map(r => ({ t: r[0], o: r[1], h: r[2], l: r[3], c: r[4], v: r[5], done: true }));
  const W = wyckoffScan(bars); const ev = [];
  for (const R of W.ranges) { const e1 = R.events[0], e2 = R.events[1]; if (!e2) continue;
    const hi = Math.max(e1.p, e2.p), lo = Math.min(e1.p, e2.p), rg = hi - lo; if (rg <= 0) continue;
    const iA = bars.findIndex(b => b.t === e2.t); if (iA < 0) continue;
    for (const dir of [1, -1]) {
      const zone = dir > 0 ? lo + 0.25 * rg : hi - 0.25 * rg;
      for (let k = iA + 1; k < Math.min(bars.length, iA + 30 * perDay); k++) { const b = bars[k];
        if (dir > 0 ? b.l <= zone : b.h >= zone) { const inv = dir > 0 ? lo - 0.3 * rg : hi + 0.3 * rg;
          // ha a gyertya már az érvénytelenítést is átlépte, nem belépő
          if (dir > 0 ? b.l <= inv : b.h >= inv) break;
          const mid = (hi + lo) / 2, far = dir > 0 ? hi : lo;
          ev.push({ tf, t: b.t, dir, type: R.type, e: zone, mid: outcome(bars, k, dir, zone, mid, inv, 30 * perDay), far: outcome(bars, k, dir, zone, far, inv, 30 * perDay),
            dm: Math.abs(mid / zone - 1), df: Math.abs(far / zone - 1), di: Math.abs(inv / zone - 1), k });
          break; } } } }
  // kontroll: minden eseményhez 50 véletlen óra, ugyanazok a %-os távolságok
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const x of ev) { x.cm = 0; x.cf = 0; const n = 50;
    for (let j = 0; j < n; j++) { const k = 60 + Math.floor(rnd() * (bars.length - 60 - 30 * perDay)), e = bars[k].c, d = x.dir;
      const inv = e * (1 - d * x.di);
      if (outcome(bars, k, d, e, e * (1 + d * x.dm), inv, 30 * perDay) === 'cél') x.cm += 1 / n;
      if (outcome(bars, k, d, e, e * (1 + d * x.df), inv, 30 * perDay) === 'cél') x.cf += 1 / n; } }
  out.push(...ev);
}
const half = (D.b1h[0][0] + D.b1h.at(-1)[0]) / 2;
const S = (a, lab) => { if (!a.length) return console.log(lab, 'n=0'); const r = f => (100 * a.filter(f).length / a.length).toFixed(0) + '%';
  const cm = (100 * a.reduce((s, x) => s + x.cm, 0) / a.length).toFixed(0), cf = (100 * a.reduce((s, x) => s + x.cf, 0) / a.length).toFixed(0);
  console.log(`${lab.padEnd(34)} n=${String(a.length).padStart(3)}  közép ${r(x => x.mid === 'cél')} (véletlen ${cm}%)  túloldal ${r(x => x.far === 'cél')} (véletlen ${cf}%)  érvénytelen a közép előtt ${r(x => x.mid === 'inv')}`); };
for (const tf of ['1h', '4h']) for (const dir of [1, -1]) { const a = out.filter(x => x.tf === tf && x.dir === dir);
  S(a, `${tf} ${dir > 0 ? 'long (alsó negyed)' : 'short (felső negyed)'}`);
  S(a.filter(x => x.t < half), '   1. félév'); S(a.filter(x => x.t >= half), '   2. félév');
  S(a.filter(x => /^(akkumuláció|redisztribúció)/.test(x.type || '')), '   esés után kezdődő tartomány'); S(a.filter(x => /^(re-akkumuláció|disztribúció)/.test(x.type || '')), '   emelkedés után kezdődő tartomány'); }
fs.writeFileSync('/tmp/reakkozep.json', JSON.stringify(out));
