// Jelösszesítő mérése (Zsófi 3 shortja nyomán, 2026-12-02): több egyirányú tényező együtt jobb-e, mint egyenként?
// Használat: DATA=data/stressz/h24-pre.json node teszt/osszesito.mjs   (alapból data/h24-hype.json)
// Minden lezárt 1h gyertyánál, irányonként (short / long tükörben) a tényezők – csak az addig ismert adatból:
//  M  minta: patterns2 jel ebben az irányban az utolsó 3 gyertyán (1h vagy 4h), amelyiknek a mérése előnyt mutatott
//     (R díj után > kontroll + 0,1) – a jel saját indexén keletkezik (megerősített pivotok), előretekintés nélkül
//  S  likviditás-söprés: az utolsó 3 gyertya valamelyike átszúrta az előző 20 gyertya csúcsát (short) / alját (long), és vissza zárt
//  V  volumendivergencia: 3 gyertyás (emelkedő csúcsok csökkenő volumennel – short) az utolsó 3 gyertyán
//  C  cél: nyitott (ki nem töltött) 1h/4h testrés VAGY az utolsó lábemelkedés 0,382-es visszahúzódása 0,5–3 ATR-re az irányunkban
//  R  RSI-KDJ: 15m RSI > 70 és J > 85 (short) – a rendszer mostani jele
//  K  kézifék ELLENE: az utolsó 1h gyertya ≥ 3× medián volumennel ment ellenünk, rés nélkül (ez nem pont, hanem tiltó jel)
//  E  napi trendszűrő: az utolsó lezárt napi záró az EMA20 fölött (short tiltva a rendszerben) – külön mérve
// Kimenet: belépő a záróáron, stop az utolsó 3 gyertya szélén túl 0,1 ATR-rel, cél 2R; 5m-en lefutva (gyertyán belül a stop
// előbb), legfeljebb 48 óra; R díj után (0,1 % kör). Csoportok pontszám (M+S+V+C+R) szerint; mellette a félévek és a tiltók hatása.
import fs from 'fs';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const { patterns2 } = await import(path.join(ROOT, 'js/engine/patterns2.js'));
const { PAT_STATS } = await import(path.join(ROOT, 'js/engine/patstats.js'));
const D = JSON.parse(fs.readFileSync(path.join(ROOT, process.env.DATA || 'data/h24-hype.json')));
const dec = a => a.map(x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: x[5], done: true }));
const b5 = dec(D.b5), H1 = dec(D.b1h), H4 = dec(D.b4h), D1 = dec(D.d1);
const agg = (a, ms) => { const m = []; for (const b of a) { const k = b.t - b.t % ms, g = m[m.length - 1]; if (!g || g.t !== k) m.push({ ...b, t: k }); else { g.h = Math.max(g.h, b.h); g.l = Math.min(g.l, b.l); g.c = b.c; g.v += b.v; } } return m; };
const M15 = agg(b5, 900000), SPLIT = Date.UTC(2025, 11, 1);
const wil = B => { const o = []; let a = null; for (let i = 0; i < B.length; i++) { const p = B[i - 1] || B[i], tr = Math.max(B[i].h - B[i].l, Math.abs(B[i].h - p.c), Math.abs(B[i].l - p.c)); a = a == null ? tr : a + (tr - a) / 14; o.push(a); } return o; };
const rsi = (c, n = 14) => { let g = 0, l = 0; const o = [50]; for (let i = 1; i < c.length; i++) { const ch = c[i] - c[i - 1], u = Math.max(ch, 0), d = Math.max(-ch, 0); if (i <= n) { g += u / n; l += d / n; } else { g = (g * (n - 1) + u) / n; l = (l * (n - 1) + d) / n; } o.push(l ? 100 - 100 / (1 + g / l) : 100); } return o; };
const kdjJ = B => { const o = []; let K = 50, Dd = 50; for (let i = 0; i < B.length; i++) { let hh = -Infinity, ll = Infinity; for (let k = Math.max(0, i - 8); k <= i; k++) { hh = Math.max(hh, B[k].h); ll = Math.min(ll, B[k].l); } const rsv = hh > ll ? (B[i].c - ll) / (hh - ll) * 100 : 50; K = (2 * K + rsv) / 3; Dd = (2 * Dd + K) / 3; o.push(3 * K - 2 * Dd); } return o; };
const A1 = wil(H1), R15 = rsi(M15.map(b => b.c)), J15 = kdjJ(M15), DE = (() => { const k = 2 / 21; let e = D1[0].c; return D1.map(b => e = b.c * k + e * (1 - k)); })();
const i15 = new Map(M15.map((b, k) => [b.t, k])), iD = new Map(D1.map((b, k) => [b.t, k])), i5 = new Map(b5.map((b, k) => [b.t, k]));
const edge = (name, tf, bel) => { const s = PAT_STATS[`${name}|${tf}|${bel}`]; return s && s[0] >= 8 && s[1] > s[2] + 0.1; };
// minta-jelek (1h és 4h): [idő (a jelgyertya zárása), irány]
const pat = [];
for (const [B, sec, tf] of [[H1, 3600, '1h'], [H4, 14400, '4h']]) { const r = patterns2(B, sec, Infinity); for (const s of r.sig) if (edge(s.name, tf, s.belepo)) pat.push([s.t + sec * 1000, s.dir]); }
pat.sort((a, b) => a[0] - b[0]);
// nyitott testrések (1h, 4h): [létrejött (zárás), kitöltve (a kitöltő gyertya zárása), alsó, felső]
const gaps = [];
for (const [B, ms] of [[H1, 3600000], [H4, 14400000]]) for (let i = 1; i < B.length; i++) {
  const p = B[i - 1], c = B[i], pT = Math.max(p.o, p.c), pB = Math.min(p.o, p.c), cT = Math.max(c.o, c.c), cB = Math.min(c.o, c.c); let g = null;
  if (cB > pT) g = [pT, cB]; else if (cT < pB) g = [cT, pB]; if (!g) continue;
  let fill = Infinity; for (let k = i + 1; k < B.length; k++) if (B[k].l <= g[0] && B[k].h >= g[1] || (B[k].l <= g[0] && cB > pT) || (B[k].h >= g[1] && cT < pB)) { fill = B[k].t + ms; break; }
  gaps.push([c.t + ms, fill, g[0], g[1]]);
}
// lefutás 5m-en
const run = (k5, d, e, st, tg) => { for (let j = k5 + 1; j < Math.min(b5.length, k5 + 577); j++) { const b = b5[j]; if (d < 0 ? b.h >= st : b.l <= st) return -1; if (d < 0 ? b.l <= tg : b.h >= tg) return 2; } const j = Math.min(b5.length - 1, k5 + 576); return d * (b5[j].c - e) / Math.abs(e - st); };
const rows = [];
let zig = [];   // az utolsó lábemelkedés a 0,382-höz: egyszerű 2 ATR-es cikcakk menet közben
{ let d = 0, ext = H1[0].h, ei = 0; for (let i = 0; i < H1.length; i++) { const a = A1[i], b = H1[i];
  if (d >= 0) { if (b.h >= ext) { ext = b.h; ei = i; } if (ext - b.l >= 2 * a) { zig.push(['H', ei, ext, i]); d = -1; ext = b.l; ei = i; continue; } }
  if (d <= 0) { if (d === -1 && b.l <= ext) { ext = b.l; ei = i; } if (d === -1 && b.h - ext >= 2 * a) { zig.push(['L', ei, ext, i]); d = 1; ext = b.h; ei = i; } else if (d === 0 && b.l < ext) { ext = b.l; } } } }
let zp = 0, pp = 0;
for (let i = 30; i < H1.length - 2; i++) {
  const b = H1[i], T = b.t + 3600000, a = A1[i], k5 = i5.get(T - 300000); if (k5 == null) continue;
  while (zp < zig.length && zig[zp][3] <= i) zp++;
  const Z = zig.slice(Math.max(0, zp - 2), zp);
  const q = i15.get(T - 900000), dk = iD.get(T - T % 86400000 - 86400000);
  let medv = []; for (let k = i - 20; k < i; k++) medv.push(H1[k].v); medv.sort((x, y) => x - y); const med = medv[10];
  for (const d of [-1, 1]) {
    const L = H1.slice(i - 2, i + 1), prev = H1.slice(i - 22, i - 2);
    const pHi = Math.max(...prev.map(x => x.h)), pLo = Math.min(...prev.map(x => x.l));
    const S = d < 0 ? L.some(x => x.h > pHi && x.c < pHi) : L.some(x => x.l < pLo && x.c > pLo);
    let V = false; for (let k = i - 2; k <= i; k++) { const x = H1[k - 2], y = H1[k - 1], z = H1[k]; if (d < 0 ? (y.h > x.h && z.h > y.h && y.v < x.v && z.v < y.v) : (y.l < x.l && z.l < y.l && y.v < x.v && z.v < y.v)) V = true; }
    let M = false; while (pp < pat.length && pat[pp][0] < T - 3 * 3600000) pp++; for (let k = pp; k < pat.length && pat[k][0] <= T; k++) if (pat[k][1] === d) M = true;
    const near = p => d * (p - b.c) >= 0.5 * a && d * (p - b.c) <= 3 * a;
    let C = gaps.some(g => g[0] <= T && g[1] > T && near(d < 0 ? g[1] : g[0]));
    if (!C && Z.length === 2) { const [p1, p2] = Z; if (d < 0 && p1[0] === 'L' && p2[0] === 'H') C = near(p2[2] - 0.382 * (p2[2] - p1[2])); if (d > 0 && p1[0] === 'H' && p2[0] === 'L') C = near(p2[2] + 0.382 * (p1[2] - p2[2])); }
    const R = q != null && (d < 0 ? R15[q] > 70 && J15[q] > 85 : R15[q] < 30 && J15[q] < 15);
    const gU = Math.min(b.o, b.c) > Math.max(H1[i - 1].o, H1[i - 1].c), gD = Math.max(b.o, b.c) < Math.min(H1[i - 1].o, H1[i - 1].c);
    const K = b.v >= 3 * med && (d < 0 ? b.c > b.o && !gU : b.c < b.o && !gD);
    const E = dk != null && (D1[dk].c > DE[dk]);      // napi záró az EMA20 fölött
    const score = +M + +S + +V + +C + +R;
    if (!score && i % 7) continue;      // az üres (0 pontos) esetekből minden 7. óra – kontrollnak elég
    const ext = d < 0 ? Math.max(...L.map(x => x.h)) : Math.min(...L.map(x => x.l)), stop = d < 0 ? ext + 0.1 * a : ext - 0.1 * a;
    const r0 = Math.abs(b.c - stop); if (r0 < 0.2 * a || r0 > 4 * a) continue;
    const tg = b.c + d * 2 * r0, Rr = run(k5, d, b.c, stop, tg) - 0.001 * b.c / r0;
    rows.push({ T, d, M, S, V, C, R, K, E, score, Rr, h2: T >= SPLIT });
  }
}
const fmt = x => (x >= 0 ? '+' : '') + x.toFixed(2);
const grp = (name, f) => { const g = rows.filter(f); if (!g.length) return `${name}: –`; const m = a => a.length ? a.reduce((s, x) => s + x.Rr, 0) / a.length : NaN, w = g.filter(x => x.Rr > 0).length / g.length;
  return `${name.padEnd(46)} n ${String(g.length).padStart(5)}  nyerő ${(w * 100).toFixed(0).padStart(3)} %  átl ${fmt(m(g))} R  (1. félév ${fmt(m(g.filter(x => !x.h2)))}, 2. félév ${fmt(m(g.filter(x => x.h2)))})`; };
for (const d of [-1, 1]) {
  const nm = d < 0 ? 'SHORT' : 'LONG'; console.log(`\n=== ${nm} (cél 2R, stop az utolsó 3 gyertya szélén túl; díj után) ===`);
  for (let s = 0; s <= 4; s++) console.log(grp(`pontszám ${s}${s === 4 ? '+' : ''}`, x => x.d === d && (s === 4 ? x.score >= 4 : x.score === s)));
  console.log(grp('pontszám ≥ 3', x => x.d === d && x.score >= 3));
  console.log(grp('pontszám ≥ 3, kézifék NINCS', x => x.d === d && x.score >= 3 && !x.K));
  console.log(grp('pontszám ≥ 3, kézifék VAN', x => x.d === d && x.score >= 3 && x.K));
  console.log(grp(`pontszám ≥ 3, napi záró EMA20 ${d < 0 ? 'fölött' : 'alatt'} (a rendszer tiltaná)`, x => x.d === d && x.score >= 3 && (d < 0 ? x.E : !x.E)));
  console.log(grp(`pontszám ≥ 3, napi záró EMA20 ${d < 0 ? 'alatt' : 'fölött'}`, x => x.d === d && x.score >= 3 && (d < 0 ? !x.E : x.E)));
  for (const k of ['M', 'S', 'V', 'C', 'R']) console.log(grp(`csak ${k} (egyedül)`, x => x.d === d && x.score === 1 && x[k]));
  for (const k of ['M', 'S', 'V', 'C', 'R']) console.log(grp(`${k} + legalább 2 másik`, x => x.d === d && x.score >= 3 && x[k]));
}
// Zsófi 3 shortja (a belépő órájának zárásakor)
if (process.env.CHECK) for (const iso of process.env.CHECK.split(',')) { const T = Math.floor(Date.parse(iso) / 3600000) * 3600000; const x = rows.find(r => r.T === T && r.d < 0) || rows.find(r => r.T === T + 3600000 && r.d < 0);
  console.log(iso, x ? `pontszám ${x.score} (M ${+x.M} S ${+x.S} V ${+x.V} C ${+x.C} R ${+x.R}), kézifék ${x.K ? 'VAN' : 'nincs'}, EMA20 ${x.E ? 'fölött' : 'alatt'}, eredmény ${fmt(x.Rr)} R` : 'nincs sor (0 pont, kimaradt a mintából)'); }
