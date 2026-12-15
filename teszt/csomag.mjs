// Teljes tesztcsomag egy változatra (2026-12-05, Zsófi: „nem likvidálódhat semmi”): valós 18 hónap és 2 év, mélyebb zuhanás,
//  tükrözött piac, és a heti Wyckoff-rajz forgatókönyvei (A; B = SOW 25 / UT 150, az UT után disztribúció vagy re-akkumuláció).
// Használat: VJ='{"eqFloor":0.4}' node teszt/csomag.mjs [név]   – 2 párhuzamos futás; az eredmény: /tmp/csomag-<név>.json
// Előfeltétel: data/stressz/* (python3 teszt/stressz.py …, teszt/tukor.py …, teszt/forgatokonyv.py A|B|B2 …)
import { spawn } from 'child_process';
import fs from 'fs';
const T = s => Date.parse(s), NOW = String(JSON.parse(fs.readFileSync('data/h24-hype.json', 'utf8')).b5.at(-1)[0] + 300000);
const S = [
  ['valós 18 hó', { DATA: 'data/h18-hype.json' }],
  ['valós 2 év', { DATA: 'data/h24-hype.json' }],
  ['mélyebb zuhanás (−61 %)', { DATA: 'data/stressz/h24-m119.json' }],
  ['tükrözött piac', { DATA: 'data/stressz/h24-tukor.json', BTCF: 'data/stressz/btc-mirror.json', ZMIR: '1' }],
  ['A: a rajz', { DATA: 'data/stressz/fk-a.json', BTCF: 'data/stressz/fk-a-btc.json', KIND: 'elo', LIVE: NOW }],
  ['B: disztribúció, mosttól', { DATA: 'data/stressz/fk-b.json', BTCF: 'data/stressz/fk-b-btc.json', KIND: 'elo', LIVE: NOW }],
  ['B2: re-akkumuláció, mosttól', { DATA: 'data/stressz/fk-b2.json', BTCF: 'data/stressz/fk-b2-btc.json', KIND: 'elo', LIVE: NOW }],
  ['B: a SOW után (friss tőke)', { DATA: 'data/stressz/fk-b.json', BTCF: 'data/stressz/fk-b-btc.json', KIND: 'elo', LIVE: String(T('2027-08-28')) }],
  ['B: az UT után, disztribúció', { DATA: 'data/stressz/fk-b.json', BTCF: 'data/stressz/fk-b-btc.json', KIND: 'elo', LIVE: String(T('2028-01-02')) }],
  ['B2: az UT után, re-akkumuláció', { DATA: 'data/stressz/fk-b2.json', BTCF: 'data/stressz/fk-b2-btc.json', KIND: 'elo', LIVE: String(T('2028-01-02')) }],
  // C (Zsófi, 2026-12-07 – észszerű lefutás: VPOC 81 decemberben, januári SOW 38 / 54, Spring a febr. eleji Gann-ablakban; utána reakk vagy disztribúció)
  ...(process.env.CSOMAG_C === '0' ? [] : [
  ['C1R: SOW 38, reakk', { DATA: 'data/stressz/fk-c1r.json', BTCF: 'data/stressz/fk-c1r-btc.json', KIND: 'elo', LIVE: NOW }],
  ['C1D: SOW 38, disztribúció', { DATA: 'data/stressz/fk-c1d.json', BTCF: 'data/stressz/fk-c1d-btc.json', KIND: 'elo', LIVE: NOW }],
  ['C2R: SOW 54, reakk', { DATA: 'data/stressz/fk-c2r.json', BTCF: 'data/stressz/fk-c2r-btc.json', KIND: 'elo', LIVE: NOW }],
  ['C2D: SOW 54, disztribúció', { DATA: 'data/stressz/fk-c2d.json', BTCF: 'data/stressz/fk-c2d-btc.json', KIND: 'elo', LIVE: NOW }]]),
];
const name = process.argv[2] || 'x', out = [];
if (process.env.CSOMAG_ONLY) { const re = new RegExp(process.env.CSOMAG_ONLY); for (let i = S.length - 1; i >= 0; i--) if (!re.test(S[i][0])) S.splice(i, 1); }   // csak a megadott piacok
const run = ([label, env]) => new Promise(res => { let o = ''; const dump = process.env.CSOMAG_DUMP ? { DUMP: `${process.env.CSOMAG_DUMP}/${label.replace(/[^A-Za-z0-9]+/g, '_')}.json` } : {}; const p = spawn('node', ['--max-old-space-size=3000', 'teszt/sim18.mjs'], { env: { ...process.env, ...env, ...dump } });
  p.stdout.on('data', d => o += d); p.stderr.on('data', d => o += d);
  p.on('close', () => { const g = re => (o.match(re) || [])[1];
    const r = { label, net: +g(/^nettó (-?\d+)/m), liqs: JSON.parse(g(/^likvidációk (.*)$/m) || '[]').length, floors: JSON.parse(g(/^vészfék (.*)$/m) || '[]'),
      minEq: g(/legkisebb tőkéje[^:]*: (.*)$/m), dep: JSON.parse(g(/^befizetések (.*)$/m) || '[]'), types: g(/^típusonként (.*)$/m) };
    out.push(r); console.log(`${label.padEnd(32)} nettó ${String(r.net).padStart(9)} $  likvidáció ${r.liqs}  vészfék ${r.floors.length}  ${r.minEq || o.slice(-300)}`); res(); }); });
const q = [...S]; await Promise.all([0, 1].map(async () => { while (q.length) await run(q.shift()); }));
fs.writeFileSync(`/tmp/csomag-${name}.json`, JSON.stringify(out, null, 1));
