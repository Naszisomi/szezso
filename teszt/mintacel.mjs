// Mintacélok mérése (Zsófi, 2026-12-02): a mintából számolt cél (mért elmozdulás) belépő vagy kilépő szint?
// Használat: DATA=data/h24-hype.json node teszt/mintacel.mjs
// Idősíkok: 15m, 1h, 4h, 1D – a Minták v2 (js/engine/patterns2.js) jelei, a cél már a vonal ELŐTT (0,1 ATR).
// Minden jelnél 5m-en lefutva: előbb a cél vagy előbb a stop? Ha a cél teljesült (kt), onnan két kereskedés:
//   FORDULÓ: ellenirányú belépő a célon, stop 1 ATR-rel túl, cél 2 ATR (2R); TOVÁBBFUTÓ: ugyanaz a minta irányába.
//   ATR = a minta idősíkjáé a jelnél; horizont: 24 gyertya azon az idősíkon; gyertyán belül a stop előbb (óvatos); díj 0,1 %/kör.
//   Mellette: a horizonton belüli legnagyobb visszafordulás és továbbfutás ATR-ben.
// Kontroll: ugyanaz a kereskedés véletlen időpontban (ugyanaz az idősík, irány, távolságok ATR-ben), jelenként 5.
// Több idősík: a célhoz 0,3 × 1h ATR-en belül esik-e egy MÁSIK idősík még nyitott (el nem ért) mintacélja.
import fs from 'fs';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { patterns2 } = await import(path.join(ROOT, 'js/engine/patterns2.js'));
const D = JSON.parse(fs.readFileSync(path.join(ROOT, process.env.DATA || 'data/h24-hype.json')));
const dec = a => a.map(x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: x[5], done: true }));
const b5 = dec(D.b5), N5 = b5.length, SPLIT = Date.UTC(2025, 11, 1);
const agg = (a, ms) => { const m = []; for (const b of a) { const k = b.t - b.t % ms, g = m[m.length - 1]; if (!g || g.t !== k) m.push({ ...b, t: k }); else { g.h = Math.max(g.h, b.h); g.l = Math.min(g.l, b.l); g.c = b.c; g.v += b.v; } } return m; };
const TF = { '15m': [agg(b5, 900000), 900], '1h': [dec(D.b1h), 3600], '4h': [dec(D.b4h), 14400], '1D': [dec(D.d1), 86400] };
const wil = B => { const o = []; let a = null; for (let i = 0; i < B.length; i++) { const p = B[i - 1] || B[i], tr = Math.max(B[i].h - B[i].l, Math.abs(B[i].h - p.c), Math.abs(B[i].l - p.c)); a = a == null ? tr : a + (tr - a) / 14; o.push(a); } return o; };
const i5 = t => { let lo = 0, hi = N5 - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (b5[m].t < t) lo = m + 1; else hi = m; } return lo; };
const A1h = wil(TF['1h'][0]), t1h = TF['1h'][0].map(b => b.t);
const a1hAt = t => { let lo = 0, hi = t1h.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (t1h[m] <= t) lo = m; else hi = m - 1; } return A1h[lo]; };
let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
// kereskedés 5m-en a k. gyertya UTÁN: d irány, belépő e, stop távolság r (ár), cél 2r, hz 5m gyertya
const trade = (k, d, e, r, hz) => { const st = e - d * r, tg = e + d * 2 * r; for (let j = k + 1; j < Math.min(N5, k + 1 + hz); j++) { const b = b5[j]; if (d > 0 ? b.l <= st : b.h >= st) return -1 - 0.001 * e / r; if (d > 0 ? b.h >= tg : b.l <= tg) return 2 - 0.001 * e / r; }
  const j = Math.min(N5 - 1, k + hz); return d * (b5[j].c - e) / r - 0.001 * e / r; };
const sigs = [];
for (const [tf, [B, sec]] of Object.entries(TF)) {
  const A = wil(B), r = patterns2(B, sec, Infinity);
  for (const s of r.sig) { if (/CRT|Turtle/.test(s.name)) continue; const i = B.findIndex(b => b.t === s.t); if (i < 0) continue;
    sigs.push({ tf, sec, name: s.name, fam: s.name.replace(/ – .*/, '').replace(/ (Adam|Eve) & (Adam|Eve)/, '').replace(/ fül (alja|teteje) .*/, ''), d: s.dir, belepo: s.belepo, T: s.t + sec * 1000, entry: s.entry, stop: s.stop, tgt: s.target, A: A[i] }); }
}
// előbb a cél vagy a stop (a jel záró gyertyája utáni 5m-től, legfeljebb 100 gyertya az idősíkon)
for (const s of sigs) { s.k0 = i5(s.T); s.hit = null; s.stopFirst = false; const hz = Math.round(100 * s.sec / 300);
  for (let j = s.k0; j < Math.min(N5, s.k0 + hz); j++) { const b = b5[j]; if (s.d > 0 ? b.l <= s.stop : b.h >= s.stop) { s.stopFirst = true; s.endT = b.t; break; } if (s.d > 0 ? b.h >= s.tgt : b.l <= s.tgt) { s.hit = j; s.endT = b.t; break; } }
  if (s.endT == null) s.endT = b5[Math.min(N5 - 1, s.k0 + hz)].t; }
const rows = [];
for (const s of sigs) { if (s.hit == null) continue;
  const k = s.hit, P = s.tgt, r = s.A, hz = Math.round(24 * s.sec / 300);
  let mx = 0, mr = 0; for (let j = k + 1; j < Math.min(N5, k + 1 + hz); j++) { const b = b5[j]; mx = Math.max(mx, s.d * ((s.d > 0 ? b.h : b.l) - P)); mr = Math.max(mr, -s.d * ((s.d > 0 ? b.l : b.h) - P)); }
  const rev = trade(k, -s.d, P, r, hz), cont = trade(k, s.d, P, r, hz);
  let cr = 0, cc = 0, n = 0; for (let q = 0; q < 5; q++) { const j = 300 + Math.floor(rnd() * (N5 - 3000)); const rr = r / P * b5[j].c; cr += trade(j, -s.d, b5[j].c, rr, hz); cc += trade(j, s.d, b5[j].c, rr, hz); n++; }
  const tol = 0.3 * a1hAt(b5[k].t), tk = b5[k].t;
  const multi = sigs.some(o => o !== s && o.tf !== s.tf && o.T <= tk && o.endT >= tk && Math.abs(o.tgt - P) <= tol);
  const multiSame = sigs.some(o => o !== s && o.tf !== s.tf && o.T <= tk && o.endT >= tk && Math.abs(o.tgt - P) <= tol && o.d === s.d);
  rows.push({ ...s, rev, cont, cr: cr / n, cc: cc / n, mx: mx / r, mr: mr / r, multi, multiSame, h2: tk >= SPLIT });
}
const m = (a, f) => a.length ? a.reduce((x, y) => x + f(y), 0) / a.length : NaN, sg = x => isNaN(x) ? '  –  ' : (x >= 0 ? '+' : '') + x.toFixed(2);
const line = (nm, g) => `${nm.padEnd(40)} n ${String(g.length).padStart(4)} | FORDULÓ ${sg(m(g, x => x.rev))} R (kontroll ${sg(m(g, x => x.cr))}; félévek ${sg(m(g.filter(x => !x.h2), x => x.rev))} / ${sg(m(g.filter(x => x.h2), x => x.rev))}) | TOVÁBB ${sg(m(g, x => x.cont))} R (kontroll ${sg(m(g, x => x.cc))}) | max vissza ${m(g, x => x.mr).toFixed(1)} ATR, max tovább ${m(g, x => x.mx).toFixed(1)} ATR`;
console.log('A) a cél elérése: hányszor jön előbb a cél, mint a stop (a jelek közül)');
for (const tf of Object.keys(TF)) { const g = sigs.filter(s => s.tf === tf); console.log(`${tf.padEnd(4)} jelek ${g.length}, cél előbb ${g.filter(s => s.hit != null).length} (${(100 * g.filter(s => s.hit != null).length / g.length).toFixed(0)} %), stop előbb ${g.filter(s => s.stopFirst).length}`); }
console.log('\nB) a célnál: forduló vs továbbfutó kereskedés (2R, stop 1 ATR), idősíkonként');
for (const tf of Object.keys(TF)) console.log(line(tf, rows.filter(x => x.tf === tf)));
console.log(line('MIND', rows));
console.log('\nC) több idősík: a célhoz egy másik idősík még nyitott mintacélja is közel esik');
console.log(line('egybeesik (bármelyik irány)', rows.filter(x => x.multi)));
console.log(line('egybeesik (azonos irányú minta)', rows.filter(x => x.multiSame)));
console.log(line('nem esik egybe', rows.filter(x => !x.multi)));
for (const tf of Object.keys(TF)) { console.log(line(`  ${tf} egybeesik`, rows.filter(x => x.tf === tf && x.multi))); console.log(line(`  ${tf} nem`, rows.filter(x => x.tf === tf && !x.multi))); }
console.log('\nD) mintacsaládonként (n ≥ 15), idősík szerint');
const fams = {}; for (const x of rows) (fams[x.tf + ' · ' + x.fam + (x.d > 0 ? ' ▲' : ' ▼')] = fams[x.tf + ' · ' + x.fam + (x.d > 0 ? ' ▲' : ' ▼')] || []).push(x);
for (const [k, g] of Object.entries(fams).sort((a, b) => m(b[1], x => x.rev) - m(a[1], x => x.rev))) if (g.length >= 15) console.log(line(k, g));
// táblázat az appnak és a szimulátornak: „idősík|család|irány” → [n, forduló R, kontroll, 1. félév, 2. félév, tovább R, kontroll]
if (process.env.WRITE) {
  const T = {}, put = (k, g) => { T[k] = [g.length, ...[m(g, x => x.rev), m(g, x => x.cr), m(g.filter(x => !x.h2), x => x.rev), m(g.filter(x => x.h2), x => x.rev), m(g, x => x.cont), m(g, x => x.cc)].map(v => isNaN(v) ? null : +v.toFixed(2))]; };
  for (const [k, g] of Object.entries(fams)) { const [tf, rest] = k.split(' · '); put(`${tf}|${rest.slice(0, -2)}|${rest.endsWith('▲') ? 1 : -1}`, g); }
  for (const tf of Object.keys(TF)) put(`${tf}|*|0`, rows.filter(x => x.tf === tf));
  fs.writeFileSync(path.join(ROOT, 'js/engine/patcel.js'), `// A mintacélok mérése (teszt/mintacel.mjs, 2 év HYPE, ${new Date().toISOString().slice(0, 10)}): a cél elérése után ellenirányú (FORDULÓ) és\n// azonos irányú (TOVÁBB) kereskedés, stop 1 ATR, cél 2R, díj után. Kulcs: „idősík|minta család|irány (1 / −1; 0 = mind)” →\n// [n, forduló R, kontroll, forduló 1. félév, 2. félév, tovább R, kontroll].\nexport const PAT_CEL = ${JSON.stringify(T)};\n// fordulós belépő csak ott, ahol: n ≥ 15, a forduló a kontroll fölött ≥ 0,1 R-rel, és mindkét félévben pozitív (1D-n az összesített sor)\nexport const revOk = (tf, fam, d) => { const s = PAT_CEL[\`\${tf}|\${fam}|\${d}\`] || (tf === "1D" ? PAT_CEL["1D|*|0"] : null); return !!s && s[0] >= 15 && s[1] > s[2] + 0.1 && s[3] > 0 && s[4] > 0; };\n// a cél után inkább továbbfut (a mért továbbfutó R pozitív és jobb a fordulónál)\nexport const contOk = (tf, fam, d) => { const s = PAT_CEL[\`\${tf}|\${fam}|\${d}\`]; return !!s && s[0] >= 15 && s[5] > 0 && s[5] > s[1]; };\n`);
  fs.appendFileSync(path.join(ROOT, 'js/engine/patcel.js'), '// csak az 1. félév alapján választva (a 2. félév így „vak” próba): n ≥ 15 és az 1. félév fordulója a kontroll fölött ≥ 0,1 R-rel\nexport const revOk1 = (tf, fam, d) => { const s = PAT_CEL[`${tf}|${fam}|${d}`] || (tf === "1D" ? PAT_CEL["1D|*|0"] : null); return !!s && s[0] >= 15 && s[3] > s[2] + 0.1; };\n');
  console.log('írva: js/engine/patcel.js', Object.keys(T).length);
}
