// Időalapú belépő (Zsófi, 2026-12-02): „ha 1–2 napon belül nagyot esik az ár, entry – a piac korrigál”.
// Használat: DATA=data/h24-hype.json node teszt/ido.mjs
// Minden lezárt 1h gyertyánál: az elmúlt W órában a csúcstól mért esés (long jel) / az aljtól mért emelkedés (short jel), %-ban.
// Rácskeresés: W ∈ {3, 6, 12, 24, 48, 72} óra, küszöb X ∈ {4, 6, 8, 10, 12, 15, 20, 25, 30} %; egy jel után 12 óráig nincs új
// (ugyanabból a mozgásból). Kimenet: a jel utáni H ∈ {6, 12, 24, 48, 72} óra hozama (díj nélkül, %), a nyerők aránya,
// és a legnagyobb ellenmozgás (MAE) a H alatt – kontroll: ugyanannak a félévnek az összes órájának átlaga ugyanarra a H-ra.
// Kiválasztás CSAK az 1. félévből (2024.12–2025.11), ellenőrzés vakon a 2. félévben (2025.12–2026.12).
import fs from 'fs';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const D = JSON.parse(fs.readFileSync(path.join(ROOT, process.env.DATA || 'data/h24-hype.json')));
const H = D.b1h.map(x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: x[5] })), N = H.length, SPLIT = Date.UTC(2025, 11, 1);
const Ws = [3, 6, 12, 24, 48, 72], Xs = [4, 6, 8, 10, 12, 15, 20, 25, 30], Hs = [6, 12, 24, 48, 72];
const fwd = (i, h, d) => { const j = Math.min(N - 1, i + h); let mae = 0; for (let k = i + 1; k <= j; k++) mae = Math.max(mae, d > 0 ? (H[i].c - H[k].l) / H[i].c : (H[k].h - H[i].c) / H[i].c); return { r: d * (H[j].c / H[i].c - 1) * 100, mae: mae * 100 }; };
// kontroll: az összes óra átlagos hozama félévenként, irányonként
const ctrl = {}; for (const h of Hs) for (const half of [1, 2]) for (const d of [1, -1]) { let s = 0, n = 0; for (let i = 100; i < N - h; i++) { if ((H[i].t >= SPLIT) !== (half === 2)) continue; s += fwd(i, h, d).r; n++; } ctrl[`${h}|${half}|${d}`] = s / n; }
const res = [];
for (const d of [1, -1]) for (const W of Ws) for (const X of Xs) {
  const ev = []; let last = -1e9;
  for (let i = 100; i < N - 1; i++) {
    let ext = d > 0 ? -Infinity : Infinity; for (let k = i - W + 1; k <= i; k++) ext = d > 0 ? Math.max(ext, H[k].h) : Math.min(ext, H[k].l);
    const mv = d > 0 ? (ext - H[i].c) / ext * 100 : (H[i].c - ext) / ext * 100;
    if (mv >= X && i - last >= 12) { ev.push(i); last = i; }
  }
  for (const h of Hs) for (const half of [1, 2]) {
    const g = ev.filter(i => (H[i].t >= SPLIT) === (half === 2) && i + h < N).map(i => fwd(i, h, d));
    if (!g.length) continue;
    res.push({ d, W, X, h, half, n: g.length, r: g.reduce((a, x) => a + x.r, 0) / g.length, win: g.filter(x => x.r > 0).length / g.length, mae: g.reduce((a, x) => a + x.mae, 0) / g.length, c: ctrl[`${h}|${half}|${d}`] });
  }
}
const key = x => `${x.d}|${x.W}|${x.X}|${x.h}`, byK = {}; for (const x of res) (byK[key(x)] = byK[key(x)] || {})[x.half] = x;
const f = x => (x >= 0 ? '+' : '') + x.toFixed(2);
for (const d of [1, -1]) {
  console.log(`\n=== ${d > 0 ? 'LONG gyors esés után' : 'SHORT gyors emelkedés után'} – a legjobb 15 az 1. félév alapján (n ≥ 15), mellette a VAK 2. félév ===`);
  console.log('ablak  küszöb  tartás |  1. félév: n, átl. hozam, kontroll, nyerő, MAE  |  2. félév (vak): n, átl. hozam, kontroll, nyerő, MAE');
  const c = Object.values(byK).filter(o => o[1] && o[1].d === d && o[1].n >= 15).sort((a, b) => (b[1].r - b[1].c) - (a[1].r - a[1].c)).slice(0, 15);
  for (const o of c) { const a = o[1], b = o[2];
    console.log(`${String(a.W).padStart(3)} ó  ${String(a.X).padStart(3)} %  ${String(a.h).padStart(3)} ó  |  ${String(a.n).padStart(3)}  ${f(a.r)} %  (${f(a.c)})  ${(a.win * 100).toFixed(0)} %  ${a.mae.toFixed(1)} %  |  ${b ? `${String(b.n).padStart(3)}  ${f(b.r)} %  (${f(b.c)})  ${(b.win * 100).toFixed(0)} %  ${b.mae.toFixed(1)} %` : 'nincs eset'}`); }
  console.log(`\n${d > 0 ? 'LONG' : 'SHORT'} – teljes rács, 24 órás tartás (mindkét félév)`);
  for (const W of Ws) console.log(`${String(W).padStart(3)} ó: ` + Xs.map(X => { const o = byK[`${d}|${W}|${X}|24`] || {}; return `${X}%: ${o[1] ? `${o[1].n}/${f(o[1].r - o[1].c)}` : '–'} ${o[2] ? `${o[2].n}/${f(o[2].r - o[2].c)}` : '–'}`; }).join(' · '));
}
console.log('\n(a teljes rácsnál: „n / többlethozam a kontrollhoz képest %” – első az 1. félév, második a 2. félév)');
