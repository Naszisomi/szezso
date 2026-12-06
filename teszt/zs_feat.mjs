// Zsófi kézi rácsa (2026-12-06) – 15m minták jelei a szezso motorból (Minták v2), óránként futtatva a t előtti 15m gyertyákon.
// Kimenet soronként: {t (észlelés ideje = a következő gyertya nyitása), name, dir, entry, stop, target, target2}.
// Használat: node teszt/zs_feat.mjs <adat.json> <kimenet.jsonl>
import fs from 'fs';
import { runEngine } from '../js/engine/index.js';
const [SRC, OUT] = process.argv.slice(2);
const D = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const agg = ms => { const o = []; for (const r of D.b5) { const t = r[0] - r[0] % ms, g = o[o.length - 1]; if (!g || g.t !== t) o.push({ t, o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] || 0 }); else { g.h = Math.max(g.h, r[2]); g.l = Math.min(g.l, r[3]); g.c = r[4]; g.v += r[5] || 0; } } return o; };
const M15 = agg(900000), D1 = agg(86400000), W = 400, out = fs.createWriteStream(OUT), seen = new Set();
for (let i = W; i < M15.length; i += 4) {
  const T = M15[i].t, bars = M15.slice(i - W, i), daily = D1.filter(x => x.t + 86400000 <= T);
  let ctx; try { ctx = runEngine({ bars, barSec: 900, daily, layers: {}, tick: 0.001 }).ctx; } catch (e) { continue; }
  const n = bars.length;
  for (const s of (ctx.pat2 && ctx.pat2.sig) || []) {
    if (s.i < n - 4 || s.target == null || !s.dir) continue;
    const k = s.name + '|' + bars[s.i].t; if (seen.has(k)) continue; seen.add(k);
    out.write(JSON.stringify({ t: T, sigT: bars[s.i].t, name: s.name, dir: s.dir, entry: s.entry, stop: s.stop, target: s.target, target2: s.target2 ?? null, c: bars[n - 1].c }) + '\n');
  }
}
out.end();
