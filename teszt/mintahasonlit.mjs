// A régi (patterns.js – a Pine-könyvtár szabályai alapján átírt) és az új (patterns2.js – Minták v2) mintafelismerő összevetése
// ugyanazzal a kereskedési szabállyal, 1h-n, 2 éven. Használat: DATA=data/h24-hype.json node teszt/mintahasonlit.mjs
//  Régi: minden lezárt 1h gyertyánál az utolsó 300 gyertyán futtatva (ahogy a chart is látja); egy minta az első megjelenésekor számít
//        (név + nyakvonal/cél szerint), iránya és célja a felismerőé. Új: a Minták v2 jelei (CRT/Turtle nélkül).
//  Szabály mindkettőre: belépő a jelgyertya záróárán, stop 1,5 ATR, kilépés a minta célján (ha az legalább 0,5 ATR-re van),
//  különben 2R; legfeljebb 120 óra; 5m-en lefutva, gyertyán belül a stop előbb; díj 0,1 %. Kontroll: véletlen időpont, ugyanaz.
import fs from 'fs';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { allPatterns } = await import(path.join(ROOT, 'js/engine/patterns.js'));
const { patterns2 } = await import(path.join(ROOT, 'js/engine/patterns2.js'));
const D = JSON.parse(fs.readFileSync(path.join(ROOT, process.env.DATA || 'data/h24-hype.json')));
const dec = a => a.map(x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: x[5], done: true }));
const b5 = dec(D.b5), N5 = b5.length, H = dec(D.b1h), N = H.length, SPLIT = Date.UTC(2025, 11, 1);
const A = (() => { const o = []; let a = null; for (let i = 0; i < N; i++) { const p = H[i - 1] || H[i], tr = Math.max(H[i].h - H[i].l, Math.abs(H[i].h - p.c), Math.abs(H[i].l - p.c)); a = a == null ? tr : a + (tr - a) / 14; o.push(a); } return o; })();
const i5 = t => { let lo = 0, hi = N5 - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (b5[m].t < t) lo = m + 1; else hi = m; } return lo; };
const trade = (T, d, e, a, tg) => { const r = 1.5 * a, st = e - d * r, tgt = tg != null && d * (tg - e) >= 0.5 * a ? tg : e + d * 2 * r, k0 = i5(T), fee = 0.001 * e / r;
  for (let j = k0; j < Math.min(N5, k0 + 1440); j++) { const y = b5[j]; if (d > 0 ? y.l <= st : y.h >= st) return -1 - fee; if (d > 0 ? y.h >= tgt : y.l <= tgt) return d * (tgt - e) / r - fee; }
  const j = Math.min(N5 - 1, k0 + 1439); return d * (b5[j].c - e) / r - fee; };
let seed = 3; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
const rows = [];
// régi
const seen = new Set(); let t0 = Date.now();
for (let i = 300; i < N - 2; i++) {
  const r = allPatterns(H.slice(i - 299, i + 1));
  for (const p of r.chart || []) { if (!p.dir || p.target == null || !isFinite(p.target)) continue;
    const key = p.name + '|' + Math.round((p.neck ?? p.target) / (0.5 * A[i])); if (seen.has(key)) continue; seen.add(key);
    rows.push({ k: 'régi', name: p.name, d: p.dir, T: H[i].t + 3600000, R: trade(H[i].t + 3600000, p.dir, H[i].c, A[i], p.target) }); }
}
console.error('régi kész', ((Date.now() - t0) / 1000).toFixed(0), 'mp');
// új
const r2 = patterns2(H, 3600, Infinity), idx = new Map(H.map((b, k) => [b.t, k]));
for (const s of r2.sig) { if (/CRT|Turtle/.test(s.name)) continue; const i = idx.get(s.t); if (i == null || i < 300 || i >= N - 2) continue;
  rows.push({ k: 'új', name: s.name, d: s.dir, T: H[i].t + 3600000, R: trade(H[i].t + 3600000, s.dir, H[i].c, A[i], s.target) }); }
// kontroll
for (const k of ['régi', 'új']) for (const x of rows.filter(r => r.k === k)) { const j = 300 + Math.floor(rnd() * (N - 400)); x.C = trade(H[j].t + 3600000, x.d, H[j].c, A[j], null); }
const m = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : NaN, f = x => (x >= 0 ? '+' : '') + x.toFixed(2);
for (const k of ['régi', 'új']) { const g = rows.filter(r => r.k === k);
  console.log(`${k.padEnd(5)} jelek ${String(g.length).padStart(5)} | átl ${f(m(g.map(x => x.R)))} R (kontroll ${f(m(g.map(x => x.C)))}) | 1. félév ${f(m(g.filter(x => x.T < SPLIT).map(x => x.R)))}, 2. félév ${f(m(g.filter(x => x.T >= SPLIT).map(x => x.R)))} | nyerő ${(100 * g.filter(x => x.R > 0).length / g.length).toFixed(0)} %`);
  const by = {}; for (const x of g) (by[x.name] = by[x.name] || []).push(x);
  for (const [nm, a] of Object.entries(by).sort((p, q) => m(q[1].map(x => x.R)) - m(p[1].map(x => x.R)))) if (a.length >= 15) console.log(`   ${nm.padEnd(44)} n ${String(a.length).padStart(4)}  ${f(m(a.map(x => x.R)))} R (kontroll ${f(m(a.map(x => x.C)))}; félévek ${f(m(a.filter(x => x.T < SPLIT).map(x => x.R)))} / ${f(m(a.filter(x => x.T >= SPLIT).map(x => x.R)))})`);
}
