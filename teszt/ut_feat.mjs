// „Az út” (Zsófi, 2026-12-06: „szimultán nézek mindent, fib, rések, minták, crt, smc, elliott, gann – ezek együtt rajzolják meg az utat”).
// Minden lezárt 1h gyertyánál összegyűjti az összes eszköz árszintjét (a szezso motor Egyezés-tényezői + a szerkezetolvasó
// mintacéljai, fél hatótávjai, vonalai + CRT-célok), a t előtti gyertyákból. A teszt/ut.py ebből rajzolja az állomásokat és méri őket.
// Használat: node teszt/ut_feat.mjs <adat.json> <kimenet.jsonl>
import fs from 'fs';
import { runEngine } from '../js/engine/index.js';
import { collectFactors } from '../js/engine/confluence.js';
import { structsNow } from '../js/engine/structs.js';

const [SRC, OUT] = process.argv.slice(2);
const D = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const agg = ms => { const o = []; for (const r of D.b5) { const t = r[0] - r[0] % ms, g = o[o.length - 1]; if (!g || g.t !== t) o.push({ t, o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] || 0 }); else { g.h = Math.max(g.h, r[2]); g.l = Math.min(g.l, r[3]); g.c = r[4]; g.v += r[5] || 0; } } return o; };
const H1 = agg(3600000), H4 = agg(14400000), D1 = agg(86400000);
const W1 = 500, W4 = 300;
const r4 = x => Math.round(x * 1e4) / 1e4;
// CRT-cél Zsófi szerint: ha C záráskor kisöpri B mélyét (és B fölött/ belül zár), a cél A záróára; tükörben ugyanígy
function crtTargets(bars, tf) {
  const out = [], n = bars.length;
  for (let k = Math.max(2, n - 6); k < n; k++) {
    const A = bars[k - 2], B = bars[k - 1], C = bars[k];
    if (C.l < B.l && C.c > B.l) out.push({ p: A.c, k: 'CRT', tf, dir: 1 });
    if (C.h > B.h && C.c < B.h) out.push({ p: A.c, k: 'CRT', tf, dir: -1 });
  }
  return out;
}
const out = fs.createWriteStream(OUT); let i4 = 0, sCache = null, sDay = -1, f4 = [];
for (let i = W1; i < H1.length; i++) {
  const T = H1[i].t, bars = H1.slice(i - W1, i), daily = D1.filter(x => x.t + 86400000 <= T), c = bars[bars.length - 1].c;
  let ctx; try { ctx = runEngine({ bars, barSec: 3600, daily, layers: {}, tick: 0.001 }).ctx; } catch (e) { continue; }
  const { P, R } = collectFactors(bars, ctx, []);
  const L = P.map(x => [r4(x.p), x.k]); const Z = R.map(x => [r4(x.b), r4(x.t), x.k]);
  for (const x of crtTargets(bars, '1h')) L.push([r4(x.p), 'CRT']);
  while (i4 < H4.length && H4[i4].t + 14400000 <= T) i4++;
  if (T % 14400000 === 0 && i4 > 60) {
    const b4 = H4.slice(Math.max(0, i4 - W4), i4); f4 = crtTargets(b4, '4h').map(x => [r4(x.p), 'CRT']);
    try { const c4 = runEngine({ bars: b4, barSec: 14400, daily, layers: {}, tick: 0.001 }).ctx; const q = collectFactors(b4, c4, []);
      for (const x of q.P) f4.push([r4(x.p), x.k + '4']); } catch (e) { }
  }
  for (const x of f4) L.push(x);
  // szerkezetek (1h/4h/1D/1W mintái) – naponta és 4 óránként frissítve
  if (!sCache || T % 14400000 === 0) { try { sCache = structsNow(bars, 3600, daily); } catch (e) { sCache = null; } }
  const S = [];
  if (sCache) for (const h of sCache.hyps) {
    if (h.target != null) { L.push([r4(h.target), 'MINTA']); if (h.trigger != null) L.push([r4((h.trigger + h.target) / 2), 'MINTA½']); }
    if (h.target2 != null) L.push([r4(h.target2), 'MINTA']);
    if (h.trigger != null) L.push([r4(h.trigger), 'MINTAVONAL']);
    if (h.stop != null) L.push([r4(h.stop), 'MINTAVONAL']);
    S.push([h.tf, h.dir, h.state || '', h.name]);
  }
  const sum = sCache ? sCache.sum : null;
  out.write(JSON.stringify({ t: T, c, L, Z, gann: !!(ctx.gannNow && ctx.gannNow.strong), dir: sum ? sum.dir : 0, bull: sum ? sum.bull : 0, bear: sum ? sum.bear : 0, wy: ctx.wy ? ctx.wy.type : '', S: S.slice(0, 30) }) + '\n');
  if (i % 1000 === 0) process.stderr.write(`${i}/${H1.length}\n`);
}
out.end();
