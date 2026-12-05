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
  ['tükrözött piac', { DATA: 'data/stressz/h24-tukor.json', BTCF: 'data/stressz/btc-mirror.json' }],
  ['A: a rajz', { DATA: 'data/stressz/fk-a.json', BTCF: 'data/stressz/fk-a-btc.json', KIND: 'elo', LIVE: NOW }],
  ['B: disztribúció, mosttól', { DATA: 'data/stressz/fk-b.json', BTCF: 'data/stressz/fk-b-btc.json', KIND: 'elo', LIVE: NOW }],
  ['B2: re-akkumuláció, mosttól', { DATA: 'data/stressz/fk-b2.json', BTCF: 'data/stressz/fk-b2-btc.json', KIND: 'elo', LIVE: NOW }],
  ['B: a SOW után (friss tőke)', { DATA: 'data/stressz/fk-b.json', BTCF: 'data/stressz/fk-b-btc.json', KIND: 'elo', LIVE: String(T('2027-08-28')) }],
  ['B: az UT után, disztribúció', { DATA: 'data/stressz/fk-b.json', BTCF: 'data/stressz/fk-b-btc.json', KIND: 'elo', LIVE: String(T('2028-01-02')) }],
  ['B2: az UT után, re-akkumuláció', { DATA: 'data/stressz/fk-b2.json', BTCF: 'data/stressz/fk-b2-btc.json', KIND: 'elo', LIVE: String(T('2028-01-02')) }],
];
const name = process.argv[2] || 'x', out = [];
const run = ([label, env]) => new Promise(res => { let o = ''; const dump = process.env.CSOMAG_DUMP ? { DUMP: `${process.env.CSOMAG_DUMP}/${label.replace(/[^A-Za-z0-9]+/g, '_')}.json` } : {}; const p = spawn('node', ['--max-old-space-size=3000', 'teszt/sim18.mjs'], { env: { ...process.env, ...env, ...dump } });
  p.stdout.on('data', d => o += d); p.stderr.on('data', d => o += d);
  p.on('close', () => { const g = re => (o.match(re) || [])[1];
    const r = { label, net: +g(/^nettó (-?\d+)/m), liqs: JSON.parse(g(/^likvidációk (.*)$/m) || '[]').length, floors: JSON.parse(g(/^vészfék (.*)$/m) || '[]'),
      minEq: g(/legkisebb tőkéje[^:]*: (.*)$/m), types: g(/^típusonként (.*)$/m) };
    out.push(r); console.log(`${label.padEnd(32)} nettó ${String(r.net).padStart(9)} $  likvidáció ${r.liqs}  vészfék ${r.floors.length}  ${r.minEq || o.slice(-300)}`); res(); }); });
const q = [...S]; await Promise.all([0, 1].map(async () => { while (q.length) await run(q.shift()); }));
fs.writeFileSync(`/tmp/csomag-${name}.json`, JSON.stringify(out, null, 1));
