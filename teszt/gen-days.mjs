// Napi tervek újragenerálása a történeti gyertyákból, pontosan úgy, ahogy a tablet (PlanManager.tick) készítené:
// a NY-nap kezdetén terv, London végén (05:00 NY) átdolgozás, ha a belépő addig nem teljesült.
// Használat:  node teszt/gen-days.mjs <gyertyafájl.json> <tól ÉÉÉÉ-HH-NN> <ig ÉÉÉÉ-HH-NN> <kimenet.json>
//   WN={"h1":1500}  idősíkonkénti ablak (gyertyaszám); alapból 1h = 1500 (a h18-cal ellenőrizve), a többi teljes előzmény
import fs from 'fs';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const [, , inF, fromS, toS, outF] = process.argv;
const st = {}; globalThis.localStorage = { getItem: k => st[k] ?? null, setItem: (k, v) => st[k] = String(v), removeItem: k => delete st[k], key: i => Object.keys(st)[i], get length() { return Object.keys(st).length; } };
globalThis.document = { addEventListener() {} };
const { PlanManager, asiaClose, slim, londonClose } = await import(path.join(ROOT, 'js/plans.js'));
const { runEngine, ctxInfo } = await import(path.join(ROOT, 'js/engine/index.js'));
const J = JSON.parse(fs.readFileSync(inF, 'utf8'));
const dec = a => a.map(x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: x[5], done: true }));
const agg = (a, ms) => { const m = []; for (const b of a) { const k = b.t - b.t % ms, g = m[m.length - 1]; if (!g || g.t !== k) m.push({ ...b, t: k }); else { g.h = Math.max(g.h, b.h); g.l = Math.min(g.l, b.l); g.c = b.c; g.v += b.v; } } return m; };
const b5 = dec(J.b5), ALL = { bars: dec(J.b1h), bars4: dec(J.b4h), bars15: agg(b5, 900000), daily: dec(J.d1) };
const WIN = !!process.env.WIN, WN = { h1: 1500, ...JSON.parse(process.env.WN || "{}") };   // az 1h ablak 1500 gyertya: így a h18 tervei bitre egyeznek (6 időszakon, 84 terv ellenőrizve)
const engine = { send(m, cb) { const r = runEngine({ bars: m.bars, barSec: m.barSec, daily: m.daily, layers: m.layers, tick: m.tick, plan: m.plan, minGap: m.minGap, gannUser: m.gannUser });
  cb({ plans: m.plan ? r.ctx && r.ctx.plans : null, info: m.info ? ctxInfo(r.ctx, m.bars) : null }); }, drop() {} };
const pm = Object.create(PlanManager.prototype);
Object.assign(pm, { engine, seq: 0, insts: { HYPE: { tick: 0.001, short: 'HYPE', key: 'HYPE' } }, data: new Map() });
const upto = (a, T, sec, n, w) => { let k = a.length; while (k > 0 && a[k - 1].t + sec * 1000 > T) k--; n = w || (WIN ? n : 0); return n ? a.slice(Math.max(0, k - n), k) : a.slice(0, k); };
// a tablet a T időpontban ennyit lát (a nem lezárt gyertyákat a run/cfAt amúgy is kiszűri)
// a napi gyertya a T pillanatában csonka (mint élőben): a lezárt napik + a mai nap az 5m-ből T-ig
const dailyAt = T => { const k0 = T - T % 86400000, d = ALL.daily.filter(x => x.t < k0), part = b5.filter(b => b.t >= k0 && b.t + 300000 <= T);
  if (part.length) d.push({ t: k0, o: part[0].o, h: Math.max(...part.map(b => b.h)), l: Math.min(...part.map(b => b.l)), c: part.at(-1).c, v: part.reduce((x, b) => x + b.v, 0), done: false });
  return WN.d1 ? d.slice(-WN.d1) : WIN ? d.slice(-300) : d; };
const view = T => ({ bars: upto(ALL.bars, T, 3600, 900, WN.h1), bars4: upto(ALL.bars4, T, 14400, 600, WN.h4), bars15: upto(ALL.bars15, T, 900, 700, WN.m15), daily: dailyAt(T) });
const D0 = asiaClose(Date.parse(fromS + 'T12:00:00Z')), D1 = asiaClose(Date.parse(toS + 'T12:00:00Z'));
const days = {}; let n = 0; const t0 = Date.now();
for (let T = D0; T <= D1; T = asiaClose(T + 36 * 3600000)) {
  const L = londonClose(T);
  pm.data.set('HYPE', view(T));
  const p = await pm.run('HYPE', T); if (!p) continue;
  const day = { T, ...slim(p), rev: false };
  pm.data.set('HYPE', view(L));
  const p2 = slim(await pm.run('HYPE', L));
  if (p2) { const b15 = pm.data.get('HYPE').bars15, hit = q => b15.some(b => b.t >= T && b.t < L && (q.dir > 0 ? b.l <= q.entry.p : b.h >= q.entry.p));
    for (const k of ['long', 'short']) if (day[k] && p2[k] && !hit(day[k])) day[k] = { ...p2[k], revised: true, from: L };
    day.primary = p2.primary || day.primary; }
  day.rev = true; days[T] = day; n++;
  if (n % 10 === 0) process.stderr.write(`${new Date(T).toISOString().slice(0, 10)} (${n} nap, ${Math.round((Date.now() - t0) / 1000)} mp)\n`);
}
fs.writeFileSync(outF, JSON.stringify(days));
console.log('kész:', n, 'nap ->', outF);
