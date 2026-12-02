// „Sell the first bounce” és inverze („buy the first dip”) – Zsófi, 2026-12-02.
// Használat: DATA=data/h24-hype.json node teszt/bounce.mjs
// Nagy mozgás: 1h záráskor a 48 órás csúcstól ≥ 12 % esés 24 órán belül vagy ≥ 15 % 48 órán belül (inverz: emelkedés az aljtól);
// egy mozgásra egy jel (48 óra szünet). Utána 72 órán belül az ELSŐ visszapattanás:
//   A) Fib-visszapattanás: az ár eléri az L + f·(H − L) szintet (H = a mozgás előtti csúcs, L = az addigi alj, csak a már lezárt
//      órákból), f ∈ {0,236; 0,382; 0,5; 0,618} → short limit a szinten (a vonal előtt 0,1 %-kal);
//      stop: L + s·(H − L), s ∈ {0,786; 1,0 + 0,2 %}; cél: az alj újratesztje (L, a vonal előtt 0,1 %-kal).
//   B) elutasító gyertya: legalább 0,236-os visszapattanás után az első piros 1h gyertya zárásán short, stop a pattanás csúcsa fölött
//      0,2 %-kal, cél L.
// 5m-en lefutva (gyertyán belül a stop előbb), legfeljebb 120 óra, díj 0,1 %; R-ben. Kontroll: ugyanaz a kereskedés véletlen órában.
// Félévek: 2025.12.01 előtt / után (a 2. félév vak, ha az 1. alapján választunk).
import fs from 'fs';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const D = JSON.parse(fs.readFileSync(path.join(ROOT, process.env.DATA || 'data/h24-hype.json')));
const dec = a => a.map(x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: x[5] }));
const b5 = dec(D.b5), N5 = b5.length, H1 = dec(D.b1h), N = H1.length, SPLIT = Date.UTC(2025, 11, 1);
const i5 = t => { let lo = 0, hi = N5 - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (b5[m].t < t) lo = m + 1; else hi = m; } return lo; };
const trade = (T, d, e, st, tg) => { const r = Math.abs(e - st), k0 = i5(T), fee = 0.001 * e / r;
  for (let j = k0; j < Math.min(N5, k0 + 1440); j++) { const y = b5[j]; if (d > 0 ? y.l <= st : y.h >= st) return -1 - fee; if (d > 0 ? y.h >= tg : y.l <= tg) return d * (tg - e) / r - fee; }
  const j = Math.min(N5 - 1, k0 + 1439); return d * (b5[j].c - e) / r - fee; };
let seed = 11; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
// m = +1: nagy ESÉS után short a pattanáson; m = −1: nagy EMELKEDÉS után long a visszaesésen (tükör)
const P = (b, m) => m > 0 ? b : { t: b.t, o: -b.o, h: -b.l, l: -b.h, c: -b.c };
const rows = [];
for (const m of [1, -1]) {
  let last = -1e9;
  for (let i = 60; i < N - 80; i++) {
    const x = P(H1[i], m); let h24 = -Infinity, h48 = -Infinity; for (let k = i - 47; k <= i; k++) { const y = P(H1[k], m); h48 = Math.max(h48, y.h); if (k > i - 24) h24 = Math.max(h24, y.h); }
    const dd = (H, c) => (H - c) / Math.abs(H);      // esés aránya (a tükörben is)
    if (!(dd(h24, x.c) >= 0.12 || dd(h48, x.c) >= 0.15) || i - last < 48) continue; last = i;
    const Htop = h48; let L = Infinity; for (let k = i - 47; k <= i; k++) L = Math.min(L, P(H1[k], m).l);
    // A) Fib-visszapattanások
    for (const f of [0.236, 0.382, 0.5, 0.618]) for (const s of [0.786, 1.0]) {
      let Lr = L, done = false;
      for (let k = i + 1; k < Math.min(N, i + 73) && !done; k++) { const y = P(H1[k], m), R = Lr + f * (Htop - Lr), lvl = R - Math.abs(R) * 0.001;
        if (y.h >= lvl) { const st = s >= 1 ? Htop + Math.abs(Htop) * 0.002 : Lr + s * (Htop - Lr), tg = Lr + Math.abs(Lr) * 0.001; if (st <= lvl) break;
          const Tk = H1[k].t; // belépés a k. órában a szinten: a 5m útvonalat a k. óra elejétől futtatjuk (a szint érintésétől pontosan nem, óvatosan: a stop a gyertyán belül előbb)
          const Rr = trade(Tk, -m, m * lvl, m * st, m * tg);
          let cr = 0; for (let q = 0; q < 5; q++) { const j = 60 + Math.floor(rnd() * (N - 200)), c = H1[j].c, k2 = c / (m * lvl); cr += trade(H1[j].t + 3600000, -m, c, m * st * k2, m * tg * k2); }
          rows.push({ m, kind: `A f=${f} stop=${s >= 1 ? 'a csúcs fölött' : s}`, T: Tk, R: Rr, C: cr / 5 }); done = true; }
        Lr = Math.min(Lr, y.l); }
    }
    // B) elutasító gyertya
    { let Lr = L, hi = -Infinity;
      for (let k = i + 1; k < Math.min(N, i + 73); k++) { const y = P(H1[k], m); hi = Math.max(hi, y.h);
        if (hi >= Lr + 0.236 * (Htop - Lr) && y.c < y.o) { const e = y.c, st = hi + Math.abs(hi) * 0.002, tg = Lr + Math.abs(Lr) * 0.001; if (st > e && tg < e) {
          const Rr = trade(H1[k].t + 3600000, -m, m * e, m * st, m * tg);
          let cr = 0; for (let q = 0; q < 5; q++) { const j = 60 + Math.floor(rnd() * (N - 200)), c = H1[j].c, k2 = c / (m * e); cr += trade(H1[j].t + 3600000, -m, c, m * st * k2, m * tg * k2); }
          rows.push({ m, kind: 'B elutasító gyertya', T: H1[k].t, R: Rr, C: cr / 5 }); } break; }
        Lr = Math.min(Lr, y.l); } }
  }
}
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN, f = x => isNaN(x) ? '  –  ' : (x >= 0 ? '+' : '') + x.toFixed(2);
for (const m of [1, -1]) {
  console.log(`\n=== ${m > 0 ? 'SELL THE FIRST BOUNCE (nagy esés után short)' : 'BUY THE FIRST DIP (nagy emelkedés után long)'} ===`);
  const kinds = [...new Set(rows.filter(r => r.m === m).map(r => r.kind))];
  for (const k of kinds) { const g = rows.filter(r => r.m === m && r.kind === k), h1 = g.filter(r => r.T < SPLIT), h2 = g.filter(r => r.T >= SPLIT);
    console.log(`${k.padEnd(34)} n ${String(g.length).padStart(3)} | nyerő ${(100 * g.filter(r => r.R > 0).length / g.length).toFixed(0).padStart(3)} % | átl ${f(mean(g.map(r => r.R)))} R (kontroll ${f(mean(g.map(r => r.C)))}) | 1. félév ${h1.length}: ${f(mean(h1.map(r => r.R)))}  2. félév ${h2.length}: ${f(mean(h2.map(r => r.R)))}`); }
}
