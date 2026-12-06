// „Esőillat” (2026-12-06, Zsófi: „azt nézd meg, hogy bizonyos jelkombinációk jelen voltak-e bizonyos mozgásnál… itt az esőt keressük”).
// Minden lezárt 1h gyertyánál lefuttatja a szezso motort (ugyanazt, amit az app rajzol) az addigi gyertyákon, és kiírja az akkor
// élő jeleket egyszerű címkékként („1h:wy:fázis C”, „4h:minta:Bull flag:+” …). Jövőbe nem lát: minden számítás csak a t előtti
// gyertyákból. A kimenetet a teszt/eso.py elemzi (mely jelkombinációk voltak jelen a nagy mozgások előtt, és ha jelen voltak, jött-e mozgás).
// Használat: node teszt/eso_feat.mjs <adat.json> <kimenet.jsonl> [lépés órában = 1]
import fs from 'fs';
import { runEngine } from '../js/engine/index.js';
import { wyckoffScan } from '../js/engine/wyckoff2.js';
import { ipaScan } from '../js/engine/ipa.js';
import { structsNow } from '../js/engine/structs.js';
import { candleScan } from '../js/engine/candles2.js';

const [SRC, OUT, STEP0] = process.argv.slice(2); const STEP = +(STEP0 || 1);
const D = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const agg = ms => { const o = []; for (const r of D.b5) { const t = r[0] - r[0] % ms, g = o[o.length - 1]; if (!g || g.t !== t) o.push({ t, o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] || 0 }); else { g.h = Math.max(g.h, r[2]); g.l = Math.min(g.l, r[3]); g.c = r[4]; g.v += r[5] || 0; } } return o; };
const H1 = agg(3600000), H4 = agg(14400000), D1 = agg(86400000);
const sg = d => d > 0 ? '+' : d < 0 ? '-' : '0';
const W1 = 500, W4 = 300;

function feats(pre, bars, daily, rec, barSec) {
  const f = new Set(), n = bars.length, c = bars[n - 1].c, add = s => f.add(pre + ':' + s);
  let ctx = null;
  try { ctx = runEngine({ bars, barSec, daily, layers: {}, tick: 0.001 }).ctx; } catch (e) { add('motorhiba'); return f; }
  const o = ctx.osc || {};
  if (o.rsi != null) { if (o.rsi < 30) add('RSI<30'); else if (o.rsi < 40) add('RSI 30–40'); else if (o.rsi > 70) add('RSI>70'); else if (o.rsi > 60) add('RSI 60–70'); }
  if (o.j != null) { if (o.j < 0) add('J<0'); else if (o.j < 20) add('J 0–20'); else if (o.j > 100) add('J>100'); else if (o.j > 80) add('J 80–100'); }
  if (o.ema && o.ema[200]) { add(c > o.ema[200] ? 'ár > EMA200' : 'ár < EMA200'); if (o.ema[50]) add(o.ema[50] > o.ema[200] ? 'EMA50 > EMA200' : 'EMA50 < EMA200'); }
  if (ctx.st) { add('Supertrend ' + sg(ctx.st.trend)); if (ctx.st.flip && ctx.st.flip.i >= n - rec) add('Supertrend-fordulás ' + sg(ctx.st.flip.up ? 1 : -1)); }
  if (ctx.wy) { add('wy:' + ctx.wy.type); if (ctx.wy.phase) add('wy:fázis ' + ctx.wy.phase); for (const e of ctx.wy.events || []) add('wy:' + e); }
  for (const v of ctx.voldiv || []) if (v.b >= n - rec) add('voldiv ' + (v.bear ? '-' : '+'));
  for (const v of ctx.vol3 || []) if (v.b >= n - rec) add('vol3 ' + (v.bear ? '-' : '+'));
  for (const x of ctx.crt3 || []) if (x.i >= n - rec) add(`CRT:${x.kind}${x.strong ? ' erős' : ''} ${sg(x.dir)}`);
  if (ctx.pat2) { for (const x of ctx.pat2.sig || []) if (x.i >= n - rec) add(`jel:${x.name} ${sg(x.dir)}`); for (const x of ctx.pat2.forming || []) add(`alakul:${x.name}`); }
  if (ctx.pat) { for (const x of ctx.pat.chart || []) add(`minta:${x.name} ${sg(x.dir)}`); for (const x of ctx.pat.harmonic || []) add(`harmonikus:${x.name || '?'} ${sg(x.dir)}`); }
  if (ctx.pd) { if (ctx.pd.sr) add(ctx.pd.sr.premium ? 'PD prémium (kicsi)' : 'PD diszkont (kicsi)'); if (ctx.pd.macro) add(ctx.pd.macro.premium ? 'PD prémium (nagy)' : 'PD diszkont (nagy)'); }
  for (const z of ctx.vfvg || []) if (c >= z.bot && c <= z.top) add('FVG-ben ' + (z.bull ? '+' : '-'));
  if (ctx.ob) { for (const z of ctx.ob.bulls || []) if (c >= z.bot && c <= z.top * 1.005) add('OB-ben +'); for (const z of ctx.ob.bears || []) if (c <= z.top && c >= z.bot * 0.995) add('OB-ben -'); }
  if (ctx.cf && ctx.cf.lines) { const k = ctx.cf.lines.filter(x => Math.abs(x.p / c - 1) < 0.015).reduce((m, x) => Math.max(m, x.n), 0); if (k >= 7) add('egyezés ≥7 közel'); else if (k >= 5) add('egyezés 5–6 közel'); }
  if (ctx.gannNow && ctx.gannNow.strong) add('Gann-időablak erős');
  if (ctx.week && ctx.week.list && ctx.week.list[0]) add('heti profil ' + sg(ctx.week.list[0].dir));
  if (ctx.ew && ctx.ew.dir) add('Elliott ' + sg(ctx.ew.dir));
  try { const W = wyckoffScan(bars); const r = W.ranges && W.ranges[W.ranges.length - 1]; if (r) { add('wy2:' + r.type); add('wy2:fázis ' + r.phase); for (const e of r.events || []) if (e.i >= n - 3 * rec) add('wy2:' + e.k); }
    for (const s of W.signals || []) if (s.i >= n - rec) add(`wy2 jel:${s.k} ${sg(s.dir)}`); } catch (e) { }
  try { for (const x of ipaScan(bars)) if (x.i >= n - rec) add(`IPA:${x.k} ${sg(x.dir)}`); } catch (e) { }
  try { for (const x of candleScan(bars)) if (x.i >= n - Math.min(rec, 3) && x.dir) add(`gyertya:${x.name}${x.strong ? ' (erős)' : x.lvl ? ' (szinten)' : ''} ${sg(x.dir)}`); } catch (e) { }
  return f;
}

const out = fs.createWriteStream(OUT); let i4 = 0, last4 = [], lastD = [];
const t0 = Date.now();
for (let i = W1; i < H1.length; i += STEP) {
  const T = H1[i].t;                      // a t-ig lezárt gyertyák: H1[0..i-1]
  const bars = H1.slice(i - W1, i), daily = D1.filter(x => x.t + 86400000 <= T);
  const f = feats('1h', bars, daily, 6, 3600);
  while (i4 < H4.length && H4[i4].t + 14400000 <= T) i4++;
  if (T % 14400000 === 0 && i4 >= 60) last4 = [...feats('4h', H4.slice(Math.max(0, i4 - W4), i4), daily, 2, 14400)];
  if (T % 86400000 === 0) { try { lastD = structsNow(bars, 3600, daily).hyps.map(h => `szerkezet ${h.tf}:${h.name} ${sg(h.dir)} (${h.state})`); } catch (e) { lastD = []; } }
  out.write(JSON.stringify({ t: T, c: bars[bars.length - 1].c, f: [...f, ...last4, ...lastD] }) + '\n');
  if ((i - W1) % 500 === 0) process.stderr.write(`${i}/${H1.length} ${((Date.now() - t0) / 1000).toFixed(0)} s\n`);
}
out.end();
