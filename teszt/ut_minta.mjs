// A minták kezelési szabályainak mérése (Zsófi, 2026-12-06: 50 %-os résztp, törzszárás = érvénytelen, a teljes cél = fordítás).
// Minden órában lefuttatja a szerkezetolvasót (1h/4h/1D/1W) a t előtti gyertyákon, és kiírja minden kitört vagy vonalon lévő minta
// első megjelenését: idősík, név, irány, trigger (vonal), cél, stop. Használat: node teszt/ut_minta.mjs <adat.json> <kimenet.jsonl>
import fs from 'fs';
import { structsNow } from '../js/engine/structs.js';
const [SRC, OUT] = process.argv.slice(2);
const D = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const agg = ms => { const o = []; for (const r of D.b5) { const t = r[0] - r[0] % ms, g = o[o.length - 1]; if (!g || g.t !== t) o.push({ t, o: r[1], h: r[2], l: r[3], c: r[4], v: r[5] || 0 }); else { g.h = Math.max(g.h, r[2]); g.l = Math.min(g.l, r[3]); g.c = r[4]; g.v += r[5] || 0; } } return o; };
const H1 = agg(3600000), D1 = agg(86400000);
const seen = new Map(), out = fs.createWriteStream(OUT);
for (let i = 500; i < H1.length; i++) {
  const T = H1[i].t, bars = H1.slice(i - 500, i), daily = D1.filter(x => x.t + 86400000 <= T);
  let S; try { S = structsNow(bars, 3600, daily); } catch (e) { continue; }
  for (const h of S.hyps) {
    if (!(h.state === 'kitört' || h.state === 'a vonalon') || h.trigger == null || h.target == null) continue;
    const key = `${h.tf}|${h.name}|${h.dir}|${h.trigger.toFixed(1)}|${h.target.toFixed(1)}`;
    if (seen.has(key) && T - seen.get(key) < 3 * 86400000) { seen.set(key, T); continue; }
    seen.set(key, T);
    out.write(JSON.stringify({ t: T, c: bars[bars.length - 1].c, tf: h.tf, name: h.name, dir: h.dir, state: h.state, trig: h.trigger, tgt: h.target, tgt2: h.target2 ?? null, stop: h.stop ?? null }) + '\n');
  }
  if (i % 2000 === 0) process.stderr.write(`${i}\n`);
}
out.end();
