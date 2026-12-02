// Stopos, DCA nélküli rendszer – jelkönyvtár, kombók, helyzetek, gördülő vak próba (Zsófi, 2026-12-02).
// Használat: DATA=data/h24-hype.json node teszt/stopos.mjs
// 1) JELKÖNYVTÁR: minden lezárt 1h gyertyánál, irányonként (long / short) a jelek – csak az addig ismert adatból:
//    IDO  gyors mozgás: 24 h-n belül ≥ 12 % vagy 48 h-n belül ≥ 15 % esés (long) / emelkedés (short)   [teszt/ido.mjs]
//    MIN  minta: Minták v2 jel (15m/1h/4h/1D) az utolsó órában, a mért előnyű fajtákból (patstats)
//    WY   Wyckoff (1h és 4h): Spring / LPS (long), UTAD / LPSY (short) az utolsó órában
//    VD   3 gyertyás volumendivergencia (az utolsó 3 gyertyán)
//    SW   likviditás-söprés: 20 gyertyás csúcs/alj átszúrva és vissza zárva (az utolsó 3 gyertyán)
//    LIQ  kaszkád: a legsűrűbb becsült likvidációs sáv (10/25/50/100×) az irányunkkal szemben az utolsó 3 gyertyában letisztítva
//    RES  nyitott 1h/4h testrés 0,5–3 ATR-re az irányunkban (cél)
//    RK   15m RSI < 30 és J < 15 (long) / > 70 és > 85 (short)
//    tiltó: KF kézifék (az utolsó 1h gyertya ≥ 3× medián volumennel ellenünk, rés nélkül)
//    helyzet: TREND (1h záró az EMA200 fölött / alatt), VOL (1h ATR% a 30 napos medián fölött / alatt), NAGYVOL (≥ 3× medián volumen)
// 2) KIMENETEK (5m-en, a stop a gyertyán belül előbb; díj 0,1 % kör + 2 tick csúszás a stopon; 72 órás időstop):
//    S2R / S3R  szerkezeti stop (az utolsó 3 gyertya szélén túl 0,1 ATR), cél 2R / 3R
//    A1-2R, A15-2R, A25-2R  k × ATR stop (1 / 1,5 / 2,5), cél 2R
//    BE3R  szerkezeti stop, +1R-nél pozitív stop (nullszaldó + díj), cél 3R
//    CH    1,5 ATR stop, +1R után 3 ATR-es követő (chandelier) stop, cél nélkül
// 3) STRATÉGIA = irány + 1–3 kötelező jel (+ helyzet) + kimenet. GÖRDÜLŐ VAK PRÓBA: minden hónapra az előző 6 hónap alapján
//    választ (legalább 12 eset, átlag R díj után a legjobbak közül 5, egymástól eltérőek), és csak a következő hónapban kereskedik.
//    Méretezés: a tőke r %-a kockázat kereskedésenként (a stop távolságából), legfeljebb 10× tőkeáttét, egyszerre legfeljebb 3
//    nyitott; vészfék: a hónapban −10 %-nál leáll a hónap végéig, 5 vesztes egymás után → 24 óra szünet.
import fs from 'fs';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { patterns2 } = await import(path.join(ROOT, 'js/engine/patterns2.js'));
const { PAT_STATS } = await import(path.join(ROOT, 'js/engine/patstats.js'));
const { wyckoffScan } = await import(path.join(ROOT, 'js/engine/wyckoff2.js'));
const D = JSON.parse(fs.readFileSync(path.join(ROOT, process.env.DATA || 'data/h24-hype.json')));
const dec = a => a.map(x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: x[5], done: true }));
const b5 = dec(D.b5), N5 = b5.length, H1 = dec(D.b1h), H4 = dec(D.b4h), D1 = dec(D.d1), N = H1.length;
const agg = (a, ms) => { const m = []; for (const b of a) { const k = b.t - b.t % ms, g = m[m.length - 1]; if (!g || g.t !== k) m.push({ ...b, t: k }); else { g.h = Math.max(g.h, b.h); g.l = Math.min(g.l, b.l); g.c = b.c; g.v += b.v; } } return m; };
const M15 = agg(b5, 900000);
const wil = B => { const o = []; let a = null; for (let i = 0; i < B.length; i++) { const p = B[i - 1] || B[i], tr = Math.max(B[i].h - B[i].l, Math.abs(B[i].h - p.c), Math.abs(B[i].l - p.c)); a = a == null ? tr : a + (tr - a) / 14; o.push(a); } return o; };
const rsi = (c, n = 14) => { let g = 0, l = 0; const o = [50]; for (let i = 1; i < c.length; i++) { const ch = c[i] - c[i - 1], u = Math.max(ch, 0), d = Math.max(-ch, 0); if (i <= n) { g += u / n; l += d / n; } else { g = (g * (n - 1) + u) / n; l = (l * (n - 1) + d) / n; } o.push(l ? 100 - 100 / (1 + g / l) : 100); } return o; };
const kdjJ = B => { const o = []; let K = 50, Dd = 50; for (let i = 0; i < B.length; i++) { let hh = -Infinity, ll = Infinity; for (let k = Math.max(0, i - 8); k <= i; k++) { hh = Math.max(hh, B[k].h); ll = Math.min(ll, B[k].l); } const rsv = hh > ll ? (B[i].c - ll) / (hh - ll) * 100 : 50; K = (2 * K + rsv) / 3; Dd = (2 * Dd + K) / 3; o.push(3 * K - 2 * Dd); } return o; };
const A1 = wil(H1), R15 = rsi(M15.map(b => b.c)), J15 = kdjJ(M15), i15 = new Map(M15.map((b, k) => [b.t, k]));
const E200 = (() => { const k = 2 / 201; let e = H1[0].c; return H1.map(b => e = b.c * k + e * (1 - k)); })();
const i5 = t => { let lo = 0, hi = N5 - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (b5[m].t < t) lo = m + 1; else hi = m; } return lo; };
const T0 = Date.now(), log = s => console.error(`[${((Date.now() - T0) / 1000).toFixed(0)} mp] ${s}`);
// ── eseménylisták (elérhetőség ideje: a jelgyertya zárása) ──
const evAt = new Map(), mark = (T, d, k) => { const key = T + '|' + d; let s = evAt.get(key); if (!s) evAt.set(key, s = new Set()); s.add(k); };
const hourOf = t => Math.ceil(t / 3600000) * 3600000;       // a következő egész óra (az 1h döntési pont)
const edge = (name, tf, bel) => { const s = PAT_STATS[`${name}|${tf}|${bel}`]; return s && s[0] >= 8 && s[1] > s[2] + 0.1; };
for (const [B, sec, tf] of [[M15, 900, '15m'], [H1, 3600, '1h'], [H4, 14400, '4h'], [D1, 86400, '1D']]) {
  const r = patterns2(B, sec, Infinity); for (const s of r.sig) if (!/CRT|Turtle/.test(s.name) && edge(s.name, tf, s.belepo)) mark(hourOf(s.t + sec * 1000), s.dir, 'MIN');
}
log('minták kész');
for (const [B, sec] of [[H1, 3600], [H4, 14400]]) { const w = wyckoffScan(B); for (const s of w.signals) mark(hourOf(B[s.i].t + sec * 1000), s.dir, 'WY'); }
log('Wyckoff kész');
// nyitott testrések (1h, 4h)
const gaps = [];
for (const [B, ms] of [[H1, 3600000], [H4, 14400000]]) for (let i = 1; i < B.length; i++) {
  const p = B[i - 1], c = B[i], pT = Math.max(p.o, p.c), pB = Math.min(p.o, p.c), cT = Math.max(c.o, c.c), cB = Math.min(c.o, c.c); let g = null, up = false;
  if (cB > pT) { g = [pT, cB]; up = true; } else if (cT < pB) g = [cT, pB]; if (!g) continue;
  let fill = Infinity; for (let k = i + 1; k < B.length; k++) if (up ? B[k].l <= g[0] : B[k].h >= g[1]) { fill = B[k].t + ms; break; }
  gaps.push([c.t + ms, fill, g[0], g[1]]);
}
// becsült likvidációs sávok: az elmúlt 1000 órából, 10/25/50/100×, a már elért szintek nélkül – óránként frissítve (gyorsítva: 6 óránként)
const LEVS = [10, 25, 50, 100], MMR = 0.005, liqTop = new Array(N).fill(null);
for (let i = 1000; i < N; i += 6) {
  const px = H1[i].c, st = px * 0.003, m = new Map(); let mn = Infinity, mx = -Infinity; const sMin = [], sMax = [];
  for (let k = i; k >= i - 1000; k--) { mn = Math.min(mn, H1[k].l); mx = Math.max(mx, H1[k].h); sMin[k] = mn; sMax[k] = mx; }
  for (let k = i - 1000; k < i; k++) { const b = H1[k], e = (b.h + b.l + b.c) / 3, v = b.v / 8;
    for (const lev of LEVS) for (const d of [1, -1]) { const lp = d > 0 ? e * (1 - 1 / lev + MMR) : e * (1 + 1 / lev - MMR);
      if (d > 0 ? sMin[k + 1] <= lp : sMax[k + 1] >= lp) continue; if (Math.abs(lp / px - 1) > 0.15) continue;
      const key = Math.round(lp / st) * 10 + (d > 0 ? 1 : 2), g = m.get(key) || { p: Math.round(lp / st) * st, v: 0, d }; g.v += v; m.set(key, g); } }
  const L = [...m.values()].filter(g => g.d > 0 && g.p < px).sort((a, b) => b.v - a.v)[0], S = [...m.values()].filter(g => g.d < 0 && g.p > px).sort((a, b) => b.v - a.v)[0];
  for (let q = i; q < Math.min(N, i + 6); q++) liqTop[q] = { L: L ? L.p : null, S: S ? S.p : null };
}
log('likvidációs sávok kész');
// ── események ──
const ev = [];
for (let i = 1100; i < N - 2; i++) {
  const b = H1[i], T = b.t + 3600000, a = A1[i]; if (!a) continue;
  const med = (() => { const v = []; for (let k = i - 20; k < i; k++) v.push(H1[k].v); v.sort((x, y) => x - y); return v[10]; })();
  const q = i15.get(T - 900000), lt = liqTop[i - 3];
  const atrPct = a / b.c; let am = []; for (let k = i - 720; k < i; k += 24) am.push(A1[k] / H1[k].c); am.sort((x, y) => x - y); const volHi = atrPct > am[am.length >> 1];
  for (const d of [1, -1]) {
    const F = new Set(evAt.get(T + '|' + d) || []);
    let ext24 = d > 0 ? -Infinity : Infinity, ext48 = ext24; for (let k = i - 47; k <= i; k++) { const x = d > 0 ? H1[k].h : H1[k].l; if (k > i - 24) ext24 = d > 0 ? Math.max(ext24, x) : Math.min(ext24, x); ext48 = d > 0 ? Math.max(ext48, x) : Math.min(ext48, x); }
    const mv = e => d > 0 ? (e - b.c) / e : (b.c - e) / e; if (mv(ext24) >= 0.12 || mv(ext48) >= 0.15) F.add('IDO');
    const L = H1.slice(i - 2, i + 1), prev = H1.slice(i - 22, i - 2), pHi = Math.max(...prev.map(x => x.h)), pLo = Math.min(...prev.map(x => x.l));
    if (d > 0 ? L.some(x => x.l < pLo && x.c > pLo) : L.some(x => x.h > pHi && x.c < pHi)) F.add('SW');
    for (let k = i - 2; k <= i; k++) { const x = H1[k - 2], y = H1[k - 1], z = H1[k]; if (d > 0 ? (y.l < x.l && z.l < y.l && y.v < x.v && z.v < y.v) : (y.h > x.h && z.h > y.h && y.v < x.v && z.v < y.v)) F.add('VD'); }
    if (lt && (d > 0 ? lt.L != null && L.some(x => x.l <= lt.L) : lt.S != null && L.some(x => x.h >= lt.S))) F.add('LIQ');
    if (gaps.some(g => g[0] <= T && g[1] > T && (d > 0 ? g[0] - b.c >= 0.5 * a && g[0] - b.c <= 3 * a : b.c - g[1] >= 0.5 * a && b.c - g[1] <= 3 * a))) F.add('RES');
    if (q != null && (d > 0 ? R15[q] < 30 && J15[q] < 15 : R15[q] > 70 && J15[q] > 85)) F.add('RK');
    const gU = Math.min(b.o, b.c) > Math.max(H1[i - 1].o, H1[i - 1].c), gD = Math.max(b.o, b.c) < Math.min(H1[i - 1].o, H1[i - 1].c);
    const KF = b.v >= 3 * med && (d > 0 ? b.c < b.o && !gD : b.c > b.o && !gU);
    const sig = [...F].filter(k => k !== 'MIN' || true); if (!sig.length) continue;
    ev.push({ i, T, d, F: sig.sort(), KF, trend: b.c > E200[i] ? 1 : -1, volHi, big: b.v >= 3 * med, a, c: b.c, ext: d > 0 ? Math.min(...L.map(x => x.l)) : Math.max(...L.map(x => x.h)) });
  }
}
log(`események: ${ev.length}`);
// ── kimenetek 5m-en ──
const EXITS = ['S2R', 'S3R', 'A1-2R', 'A15-2R', 'A25-2R', 'BE3R', 'CH'];
const run = (e, x) => {
  const d = e.d, k0 = i5(e.T), E = e.c, a = e.a, tk = 0.002;
  let stop = x[0] === 'S' || x === 'BE3R' ? e.ext - d * 0.1 * a : E - d * (x === 'A1-2R' ? 1 : x === 'A15-2R' || x === 'CH' ? 1.5 : 2.5) * a;
  const r = Math.abs(E - stop); if (!(r > 0.05 * a) || r > 5 * a) return null;
  const tgt = x === 'CH' ? null : E + d * (x === 'S3R' || x === 'BE3R' ? 3 : 2) * r; let best = E, be = false;
  const fee = 0.001 * E / r;
  for (let j = k0; j < Math.min(N5, k0 + 864); j++) { const y = b5[j];
    const hitS = d > 0 ? y.l <= stop : y.h >= stop;
    if (hitS) { const px = d > 0 ? Math.min(y.o, stop) - tk : Math.max(y.o, stop) + tk; return { R: d * (px - E) / r - fee, end: y.t + 300000 }; }
    if (tgt != null && (d > 0 ? y.h >= tgt : y.l <= tgt)) return { R: d * (tgt - E) / r - fee, end: y.t + 300000 };
    best = d > 0 ? Math.max(best, y.h) : Math.min(best, y.l);
    if (x === 'BE3R' && !be && d * (best - E) >= r) { be = true; stop = E + d * (0.002 * E); }
    if (x === 'CH' && d * (best - E) >= r) { const ns = best - d * 3 * a; if (d * (ns - stop) > 0) stop = ns; }
  }
  const j = Math.min(N5 - 1, k0 + 863); return { R: d * (b5[j].c - E) / r - fee, end: b5[j].t + 300000 };
};
for (const e of ev) { e.out = {}; for (const x of EXITS) e.out[x] = run(e, x); }
log('kimenetek kész');
// ── stratégiák: irány × 1–3 kötelező jel × helyzet × kimenet ──
const SIG = ['IDO', 'MIN', 'WY', 'VD', 'SW', 'LIQ', 'RES', 'RK'], REG = ['mind', 'trend+', 'trend-', 'volHi', 'volLo', 'nagyvol', 'kf-nélkül'];
const regOk = (e, g) => g === 'mind' || (g === 'trend+' && e.trend > 0) || (g === 'trend-' && e.trend < 0) || (g === 'volHi' && e.volHi) || (g === 'volLo' && !e.volHi) || (g === 'nagyvol' && e.big) || (g === 'kf-nélkül' && !e.KF);
const combos = []; for (let a = 0; a < SIG.length; a++) { combos.push([SIG[a]]); for (let b = a + 1; b < SIG.length; b++) { combos.push([SIG[a], SIG[b]]); for (let c = b + 1; c < SIG.length; c++) combos.push([SIG[a], SIG[b], SIG[c]]); } }
const strats = []; for (const d of [1, -1]) for (const cb of combos) for (const g of REG) for (const x of EXITS) strats.push({ d, cb, g, x, id: `${d > 0 ? 'L' : 'S'} ${cb.join('+')} [${g}] ${x}` });
for (const s of strats) s.ev = ev.filter(e => e.d === s.d && s.cb.every(k => e.F.includes(k)) && regOk(e, s.g) && e.out[s.x]);
log(`stratégiák: ${strats.length}`);
// ── gördülő vak próba ──
const M = t => { const z = new Date(t); return z.getUTCFullYear() * 12 + z.getUTCMonth(); }, m0 = M(H1[1100].t) + 6, m1 = M(H1[N - 1].t);
const RISK = +(process.env.RISK || 0.01), START = 102000, K = +(process.env.K || 5), TRAIN = +(process.env.TRAIN || 6);
let eq = START, peak = START, mdd = 0; const trades = [], monthly = [];
for (let m = m0; m <= m1; m++) {
  const tr0 = s => s.ev.filter(e => M(e.T) >= m - TRAIN && M(e.T) < m && e.out[s.x].end <= Date.UTC(Math.floor(m / 12), m % 12, 1));
  const MINN = +(process.env.MINN || 12), LB = process.env.SCORE === 'lb';
  const cand = strats.map(s => { const g = tr0(s), n = g.length, R = n ? g.reduce((a, e) => a + e.out[s.x].R, 0) / n : -9, sd = n > 1 ? Math.sqrt(g.reduce((a, e) => a + (e.out[s.x].R - R) ** 2, 0) / (n - 1)) : 9;
    return { s, n, R, sc: LB ? R - sd / Math.sqrt(Math.max(n, 1)) : R }; }).filter(z => z.n >= MINN && z.sc > (LB ? 0 : 0.15)).sort((a, b) => b.sc - a.sc);
  const pick = []; for (const z of cand) { if (pick.length >= K) break; if (pick.some(p => p.s.d === z.s.d && p.s.x === z.s.x && p.s.cb.join() === z.s.cb.join())) continue; pick.push(z); }
  // a hónap eseményei a kiválasztott stratégiákból (egy eseményre egy kereskedés: az első kiválasztott stratégia kimenetével)
  const mev = []; for (const z of pick) for (const e of z.s.ev) if (M(e.T) === m && !mev.some(q => q.e === e)) mev.push({ e, x: z.s.x, s: z.s.id });
  mev.sort((p, q) => p.e.T - q.e.T);
  const mStart = eq; let open = [], lossRun = 0, pauseTo = 0, halted = false;
  for (const q of mev) { const e = q.e, o = e.out[q.x];
    open = open.filter(z => z.end > e.T); if (halted || open.length >= 3 || e.T < pauseTo) continue;
    if (open.some(z => z.e.d === e.d && Math.abs(z.e.T - e.T) < 3600000 * 4)) continue;          // ugyanabból a mozgásból ne halmozzon
    const r = Math.abs(e.c - (q.x[0] === 'S' || q.x === 'BE3R' ? e.ext - e.d * 0.1 * e.a : e.c - e.d * (q.x === 'A1-2R' ? 1 : q.x === 'A15-2R' || q.x === 'CH' ? 1.5 : 2.5) * e.a));
    const risk = Math.min(RISK * eq, (10 * eq / e.c) * r), pnl = risk * o.R; eq += pnl; peak = Math.max(peak, eq); mdd = Math.max(mdd, 1 - eq / peak);
    trades.push({ T: e.T, d: e.d, s: q.s, R: o.R, pnl }); open.push({ e, end: o.end });
    lossRun = o.R < 0 ? lossRun + 1 : 0; if (lossRun >= 5) { pauseTo = o.end + 86400000; lossRun = 0; }
    if (eq < mStart * 0.9) halted = true;
  }
  monthly.push({ m: `${Math.floor(m / 12)}-${String(m % 12 + 1).padStart(2, '0')}`, n: mev.length, eq, ret: eq / mStart - 1, pick: pick.map(z => `${z.s.id} (${z.n}/${z.R.toFixed(2)})`) });
}
const f = x => (x >= 0 ? '+' : '') + x.toFixed(2);
console.log(`GÖRDÜLŐ VAK PRÓBA – tanuló ablak ${TRAIN} hó, ${K} stratégia/hó, min. ${process.env.MINN || 12} eset, rangsor: ${process.env.SCORE === 'lb' ? 'alsó becslés (átlag − szórás/√n)' : 'átlag R'}, kockázat ${RISK * 100} %/kereskedés, kezdőtőke ${START} $`);
for (const z of monthly) console.log(`${z.m}  ${f(z.ret * 100).padStart(7)} %  tőke ${Math.round(z.eq).toLocaleString('hu-HU').padStart(10)} $  | ${z.pick.slice(0, 3).join(' ; ')}`);
const w = trades.filter(t => t.R > 0);
console.log(`\nÖSSZESEN: ${trades.length} kereskedés, nyerő ${(w.length / trades.length * 100).toFixed(0)} %, átlag ${f(trades.reduce((a, t) => a + t.R, 0) / trades.length)} R, átlag nyerő ${f(w.reduce((a, t) => a + t.R, 0) / w.length)} R, átlag vesztes ${f(trades.filter(t => t.R <= 0).reduce((a, t) => a + t.R, 0) / (trades.length - w.length))} R`);
console.log(`tőke ${START} → ${Math.round(eq)} $ (${f((eq / START - 1) * 100)} %), legnagyobb visszaesés ${(mdd * 100).toFixed(1)} %, időszak ${monthly[0].m} – ${monthly[monthly.length - 1].m}`);
// tájékoztató: a legjobb stratégiák a TELJES időszakon (nem vak! csak hogy lássuk, mi működik)
console.log('\nTájékoztató (a teljes időszakon, NEM vak): a legjobb 20 stratégia (n ≥ 30), félévenként');
const SPL = Date.UTC(2025, 11, 1);
const all = strats.map(s => { const g = s.ev, h1 = g.filter(e => e.T < SPL), h2 = g.filter(e => e.T >= SPL), mR = a => a.length ? a.reduce((x, e) => x + e.out[s.x].R, 0) / a.length : NaN; return { s, n: g.length, R: mR(g), R1: mR(h1), R2: mR(h2), n2: h2.length }; })
  .filter(z => z.n >= 30 && z.R1 > 0 && z.R2 > 0).sort((a, b) => b.R - a.R).slice(0, 20);
for (const z of all) console.log(`${z.s.id.padEnd(46)} n ${String(z.n).padStart(4)}  átl ${f(z.R)} R  (1. félév ${f(z.R1)}, 2. félév ${f(z.R2)}, n2 ${z.n2})`);
if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify({ monthly, trades }));
// RÖGZÍTETT szabályok (előre megadva, nem a teljes időszakon kiválogatva): FIXED="L IDO [mind] A1-2R;L IDO [trend+] A1-2R" – végigjátszva
if (process.env.FIXED) for (const id of process.env.FIXED.split(';')) {
  const s = strats.find(z => z.id === id.trim()); if (!s) { console.log('nincs ilyen:', id); continue; }
  let e2 = START, pk = START, dd = 0, open = [], n = 0, w = 0, sumR = 0; const half = [[0, 0], [0, 0]];
  for (const e of s.ev) { const o = e.out[s.x]; open = open.filter(z => z > e.T); if (open.length >= 3) continue;
    const r = Math.abs(e.c - (s.x[0] === 'S' || s.x === 'BE3R' ? e.ext - e.d * 0.1 * e.a : e.c - e.d * (s.x === 'A1-2R' ? 1 : s.x === 'A15-2R' || s.x === 'CH' ? 1.5 : 2.5) * e.a));
    const risk = Math.min(RISK * e2, (10 * e2 / e.c) * r); e2 += risk * o.R; pk = Math.max(pk, e2); dd = Math.max(dd, 1 - e2 / pk); open.push(o.end); n++; sumR += o.R; if (o.R > 0) w++;
    const h = e.T >= Date.UTC(2025, 11, 1) ? 1 : 0; half[h][0]++; half[h][1] += o.R; }
  console.log(`RÖGZÍTETT ${id.padEnd(30)} ${n} keresk., nyerő ${(100 * w / n).toFixed(0)} %, átl ${f(sumR / n)} R (1. félév ${half[0][0]}: ${f(half[0][1] / half[0][0])}, 2. félév ${half[1][0]}: ${f(half[1][1] / half[1][0])}), tőke ${START} → ${Math.round(e2)} $ (${f((e2 / START - 1) * 100)} %), max visszaesés ${(dd * 100).toFixed(1)} %`);
}
