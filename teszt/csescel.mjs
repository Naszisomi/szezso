// 1/e rész – Csésze füllel: Zsófi két átlója (2026-12-06), csak HYPE. Felismerés: Minták v2 (patterns2) „csésze füllel – fül alja” és
// „fordított csésze – fül teteje” jelei (belépő a fül alján, Fib 0,382/0,5/0,618 limit), 15m / 1h / 4h.
//   TP1 = a fül alja + (jobb perem − csésze alja)   → a motor 'target'-je (0,1 ATR-rel a vonal előtt)
//   TP2 = a fül alja + (bal perem − csésze alja)    → a motor 'target2'-je
// Mérés: eléri-e a célt, mielőtt a stop teljesülne (5m gyertyákon, legfeljebb 100 gyertya az idősíkon).
// Kontroll: véletlen időpont, ugyanaz az irány és %-os cél-/stoptávolság (jelenként 5).
import fs from 'fs'; import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { patterns2 } = await import(path.join(ROOT, 'js/engine/patterns2.js'));
const D = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/h24-hype.json')));
const dec = a => a.map(x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: x[5], done: true }));
const b5 = dec(D.b5), N5 = b5.length, MID = b5[N5 >> 1].t;
const agg = (a, ms) => { const m = []; for (const b of a) { const k = b.t - b.t % ms, g = m[m.length - 1]; if (!g || g.t !== k) m.push({ ...b, t: k }); else { g.h = Math.max(g.h, b.h); g.l = Math.min(g.l, b.l); g.c = b.c; g.v += b.v; } } return m; };
const TF = { '15m': [agg(b5, 900000), 900], '1h': [dec(D.b1h), 3600], '4h': [dec(D.b4h), 14400] };
const i5 = t => { let lo = 0, hi = N5 - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (b5[m].t < t) lo = m + 1; else hi = m; } return lo; };
let seed = 5; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const reach = (k0, d, tgt, stp, hz) => { for (let j = k0; j < Math.min(N5, k0 + hz); j++) { const b = b5[j];
  if (d > 0 ? b.l <= stp : b.h >= stp) return 0; if (d > 0 ? b.h >= tgt : b.l <= tgt) return 1; } return 0; };
const rows = [];
for (const [tf, [B, sec]] of Object.entries(TF)) {
  const r = patterns2(B, sec, Infinity);
  for (const s of r.sig) {
    if (!/csésze/.test(s.name) || !/fül/.test(s.belepo || '')) continue;
    const d = s.dir, k0 = i5(s.t + 1), hz = Math.round(100 * sec / 300);   // a limit a jel gyertyáján teljesült: utána indul
    // B változat (Zsófi DCA-s kezelése, szoros stop nélkül): érvénytelenítés a csésze alján = belépő − (1 − f) × mélység
    const f = +(s.name.match(/0\.\d+/) || [0.382])[0], depth = Math.abs(s.target - s.entry), cupLow = s.entry - d * (1 - f) * depth;
    for (const [nm, tgt, stp] of [['TP1 jobb perem–alj', s.target, s.stop], ['TP2 bal perem–alj', s.target2, s.stop], ['TP1, stop a csésze alján', s.target, cupLow], ['TP2, stop a csésze alján', s.target2, cupLow]]) {
      if (tgt == null) continue;
      const hit = reach(k0 + 1, d, tgt, stp, hz), dt = Math.abs(tgt / s.entry - 1), ds = Math.abs(stp / s.entry - 1); let cs = 0;
      for (let q = 0; q < 5; q++) { const j = 100 + Math.floor(rnd() * (N5 - hz - 200)), ref = b5[j].c; cs += reach(j + 1, d, ref * (1 + d * dt), ref * (1 - d * ds), hz); }
      rows.push({ tf, irany: d > 0 ? 'long (csésze)' : 'short (ford. csésze)', cel: nm, hit, ctrl: cs / 5, dt, half: s.t >= MID ? 2 : 1, d, k0, tgt, stp, hz });
    }
  }
}
fs.writeFileSync('/tmp/csescel.json', JSON.stringify(rows));
const pct = x => isNaN(x) ? '  – ' : `${Math.round(100 * x)}%`.padStart(4), m = (a, f) => a.length ? a.reduce((s, r) => s + f(r), 0) / a.length : NaN;
console.log('HYPE csésze füllel – Zsófi két átlója (belépő a fül alján, Minták v2)');
for (const tf of ['15m', '1h', '4h']) for (const ir of ['long (csésze)', 'short (ford. csésze)']) for (const nm of ['TP1 jobb perem–alj', 'TP2 bal perem–alj', 'TP1, stop a csésze alján', 'TP2, stop a csésze alján']) {
  const v = rows.filter(r => r.tf === tf && r.irany === ir && r.cel === nm); if (v.length < 5) continue;
  const h1 = v.filter(r => r.half === 1), h2 = v.filter(r => r.half === 2);
  console.log(`${tf.padEnd(3)} ${ir.padEnd(20)} ${nm.padEnd(25)} n=${String(v.length).padStart(3)}  teljesül ${pct(m(v, r => r.hit))}  véletlen ${pct(m(v, r => r.ctrl))}  | félévek ${pct(m(h1, r => r.hit))}/${pct(m(h1, r => r.ctrl))}  ${pct(m(h2, r => r.hit))}/${pct(m(h2, r => r.ctrl))}  | medián táv ${(100 * v.map(r => r.dt).sort((a, b) => a - b)[v.length >> 1]).toFixed(1)}%`);
}
