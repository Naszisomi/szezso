// 18 hónapos papír-szimuláció a repóban lévő data/h18-hype.json-ből (Node 20+, függőség nélkül)
// Használat (a repó gyökeréből):  node teszt/sim18.mjs
//   VJ='{"dcaGuard":0.06}'   változat-kapcsolók (js/sb.js V.*: dcaGuard, crashDn, crashUp, crashEq, minFrac, subBals, safeAcc, sbAccs …)
//   DUMP=/tmp/tr.json        a kereskedések kiírása további elemzéshez
// Kiírja: nettó, körök típusonként, likvidációk, számlák, legrosszabb nyitott mínusz (1h kanócon), 2025.10.10-i tartalék.
import fs from 'fs';
import path from 'path';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const DATA = process.env.DATA || 'data/h18-hype.json';   // DATA=data/h24-hype.json: a 2 éves adat
const H = JSON.parse(fs.readFileSync(path.join(ROOT, DATA), 'utf8'));
const st = {}; globalThis.localStorage = { getItem: k => st[k] ?? null, setItem: (k, v) => st[k] = String(v), removeItem: k => delete st[k], key: i => Object.keys(st)[i], get length() { return Object.keys(st).length; } };
globalThis.document = { addEventListener() {} };
const BTCF = process.env.BTCF || 'data/h24-btc.json';   // BTCF=data/stressz/btc-mirror.json: a tükrözött piachoz a BTC is tükrözve (a BTC-alapú jelek így ott is fordítva jeleznek)
globalThis.fetch = async u => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(ROOT, /h18-hype|h24-hype/.test(u) ? DATA : /h24-btc/.test(u) ? BTCF : u), 'utf8')) });
const dec = a => a.map(x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: x[5], done: true }));
const b5 = dec(H.b5), agg = (a, ms) => { const m = new Map(); for (const b of a) { const k = b.t - b.t % ms, g = m.get(k); if (!g) m.set(k, { ...b, t: k }); else { g.h = Math.max(g.h, b.h); g.l = Math.min(g.l, b.l); g.c = b.c; g.v += b.v; } } return [...m.values()]; };
const cut = b5.at(-1).t - 4 * 86400000, f = a => a.filter(b => b.t >= cut);
const days = Object.fromEntries(Object.entries(H.days).sort((a, b) => a[1].T - b[1].T).slice(-3));
st["szezso.plans.HYPE"] = JSON.stringify({ days }); if (process.env.ELEM) st["szezso.elemzes.HYPE"] = fs.readFileSync(process.env.ELEM, "utf8"); if (process.env.DRAW) st["szezso.draw.HYPE"] = fs.readFileSync(process.env.DRAW, 'utf8');  if (process.env.RAVG) st["szezso.paper.realAvg"] = fs.readFileSync(process.env.RAVG, "utf8");   // (2026-12-18) a robot valódi átlagárai (mérés)   // a rajzok is (jelként számítanak) const NOW = b5.at(-1).t + 300000; Date.now = () => NOW;
if (process.env.LIVE) st['szezso.paper.liveStart'] = String(+process.env.LIVE);   // KIND=elo: új kör csak ettől (ms), előtte 200 nap bemelegítés (forgatókönyv-teszt)
if (process.env.BAL) { st['szezso.paper.bal7'] = process.env.BAL; st['szezso.paper.alloc455'] = '1'; }   // BAL='{"Fő":3050,"Al1":3050,"Al2":0,"Al3":0,"Al4":0,"SB":0}'
if (process.env.FUND) globalThis.szezsoFund = JSON.parse(fs.readFileSync(process.env.FUND, 'utf8'));
{ const Bt = JSON.parse(fs.readFileSync(path.join(ROOT, BTCF), 'utf8')); globalThis.szezsoBtc1h = Bt.b1h.map(x => ({ t: x[0], c: x[4] })); }
if (process.env.CME) globalThis.szezsoCme = JSON.parse(fs.readFileSync(process.env.CME, 'utf8'));   // a BTC CME-rései (teszt/cme: a BTC 1h gyertyákból)
// (2026-12-21) OFAT=<mappa>: az order flow 5 perces vödrei (napi .jsonl) – a kártyás söprés-megerősítés (u.kind = "sopres") teszteléséhez
if (process.env.OFAT) { const M = new Map(); for (const f of fs.readdirSync(process.env.OFAT).filter(f => f.endsWith('.jsonl')).sort()) for (const l of fs.readFileSync(path.join(process.env.OFAT, f), 'utf8').split('\n')) if (l.trim()) { const x = JSON.parse(l); M.set(x.t, x); } globalThis.szezsoOfAt = t => M.get(t) || null; }
const { PlanManager, REAL_V, NEW_V_476 } = await import(path.join(ROOT, 'js/plans.js'));
// v4.76-tól a REAL_V már az új szabályokat tartalmazza; a mérések (VJ) a régi alapra (v4.75) épülnek, hacsak NEWV=1 nincs megadva
if (NEW_V_476 && process.env.NEWV !== '1') for (const k of Object.keys(NEW_V_476)) delete REAL_V[k];
// céllétra-események a V.letraTp / V.letraFlt kísérlethez (teszt/gen_letra_ev.py): LETRA_DIR/<adatfájl neve>.json
if (process.env.ZMIR) { const Dz = JSON.parse(fs.readFileSync(process.env.DATA, 'utf8')), bz = Dz.b5 || Dz.b1h; globalThis.SZ_ZMIR = bz.reduce((m, x) => Math.min(m, x[3]), Infinity) * bz.reduce((m, x) => Math.max(m, x[2]), -Infinity); }   // tükrözött piac: a zónák is tükrözve
if (process.env.OF) globalThis.SZ_OF = JSON.parse(fs.readFileSync(process.env.OF, 'utf8'));   // order flow 5m [vétel, eladás] a V.sigExit "of" kísérlethez
if (process.env.LETRA_DIR) globalThis.SZ_LETRA = JSON.parse(fs.readFileSync(path.join(process.env.LETRA_DIR, path.basename(process.env.DATA || 'data/h18-hype.json', '.json') + '.json'), 'utf8'));
// (2026-12-12, Zsófi: „Igen”) alapértelmezett mérés REÁLIS költséggel: limit (DCA, TP) maker 0,02 %, piaci kitöltés 0,05 % díj + 0,02 % csúszás
//  = 0,07 % (a demón mért csúszás alapján). A régi, optimista költség: KOLTSEG=regi (a bájtra azonos alapnapló-ellenőrzéshez).
if (process.env.KOLTSEG !== 'regi') REAL_V.taker = Math.max(REAL_V.taker ?? 0, 0.0007);   // v4.99-től a szabály maga 0,09 %-kal számol (valódi költség) – ezt nem csökkenti
Object.assign(REAL_V, JSON.parse(process.env.VJ || '{}'));
const pm = Object.create(PlanManager.prototype);
pm.data = new Map([["HYPE", { bars: f(dec(H.b1h)), bars4: f(dec(H.b4h)), bars15: f(agg(b5, 900000)), bars5: f(b5), daily: dec(H.d1) }]]);
pm.insts = { HYPE: { tick: 0.001, short: 'HYPE', key: 'HYPE' } }; pm.sims = new Map();
pm.merge = (a, b) => { const m = new Map(a.map(x => [x.t, x])); for (const x of b) m.set(x.t, x); return [...m.values()].sort((p, q) => p.t - q.t); };
const SIM = await pm.prepOssz('HYPE', process.env.KIND || 'h18'); if (process.env.SCLONE) { try { const t0 = Date.now(), c = structuredClone(SIM); console.log('structuredClone ok', JSON.stringify(c).length, 'byte', Date.now() - t0, 'ms'); } catch (e) { console.log('structuredClone HIBA', e.message); } }
const s = SIM.sb, tr = s.trades.filter(t => t.fills.length);
const net = s.events.reduce((x, e) => x + e.pnl, 0), by = {};
for (const t of tr) { const k = (t.hg ? 'kísérő short' : t.rec ? 'tripla long' : t.pt ? 'Mintacél-forduló' : t.ido ? 'Gyors esés long' : t.idoD ? 'Gyors esés DCA' : t.pe ? 'Minta-belépő' : t.bnc ? (t.dir < 0 ? 'Sell the first bounce' : 'Buy the first dip') : t.rk ? 'RSI-KDJ' : t.safe ? 'Biztos' : 'SB-rács') + '@' + t.sub, g = by[k] = by[k] || { n: 0, net: 0, vesztes: 0 }, p = t.realized - t.fees + (t.unreal || 0); g.n++; g.net += p; if (p < 0) g.vesztes++; }
for (const g of Object.values(by)) g.net = Math.round(g.net);
console.log('nettó', Math.round(net), '$'); if (globalThis.__tg) console.log('célőr', JSON.stringify(globalThis.__tg)); if (globalThis.__aw) console.log('nyíl-szabály', JSON.stringify(globalThis.__aw)); if (globalThis.__msc) console.log('tömeges skalp', JSON.stringify(globalThis.__msc)); if (globalThis.__res) console.log('ellenállás-szűrő', JSON.stringify(globalThis.__res)); if (globalThis.__rs) console.log('relatív erő tiltás', JSON.stringify(globalThis.__rs)); if (globalThis.__bst) console.log('erős belépők', globalThis.__bst.length); if (globalThis.__sz) console.log('shortzóna', JSON.stringify(globalThis.__sz)); if (globalThis.__ret) console.log('visszatérés-szűrő', JSON.stringify(globalThis.__ret)); if (globalThis.__dep) console.log('befizetések', JSON.stringify(globalThis.__dep.map(x => ({ t: new Date(x.t).toISOString().slice(0, 16), px: x.px, amt: x.amt, before: Math.round(x.before), after: Math.round(x.after), pos: Math.round(x.pos), why: x.why })))); if (globalThis.__mnt) console.log('mentés', JSON.stringify(globalThis.__mnt.map(x => ({ t: new Date(x.t).toISOString().slice(0, 16), ev: x.ev, px: +x.px.toFixed(2), amt: x.amt, tot: x.tot != null ? Math.round(x.tot) : undefined, back: x.back, stuck: x.stuck && x.stuck.map(s => `${s.dir > 0 ? 'L' : 'S'} ${Math.round(s.open)}@${s.avg.toFixed(2)}`) })))); if (globalThis.__rsc) console.log('mentő', JSON.stringify(globalThis.__rsc.map(x => ({ t: new Date(x.t).toISOString().slice(0, 16), d: x.d, p: +x.p.toFixed(2), q: x.q, avg: +x.avg.toFixed(2), src: x.src, dep: x.dep })))); console.log('típusonként', JSON.stringify(by)); console.log('likvidációk', JSON.stringify(s.liqs || [])); console.log('vészfék', JSON.stringify((s.floorHits || []).map(x => ({ t: new Date(x.t).toISOString().slice(0, 16), sub: x.sub, eq: Math.round(x.eq), eq0: Math.round(x.eq0), px: +x.px.toFixed(2) }))));
if (s.wob) console.log('1W OB', JSON.stringify(s.wob));
const cr = tr.filter(t => (t.legs || []).some(l => l.crash)); console.log('zuhanás-módú körök', cr.length, 'nettó', Math.round(cr.reduce((x, t) => x + t.realized - t.fees + (t.unreal || 0), 0)));
if (s.fundSum) console.log('funding összesen (fizetett +):', Math.round(s.fundSum));
if (s.ido) { const L = s.ido.list.filter(x => x.R != null); console.log('gyors esés long:', s.ido.n, 'kör, nyerő', L.filter(x => x.R > 0).length, 'átl R', (L.reduce((a, x) => a + x.R, 0) / (L.length || 1)).toFixed(2)); }
if (s.hstat) console.log('20$-esés', JSON.stringify(s.hstat));
if (s.wdSum) console.log('kivett összesen', Math.round(s.wdSum), '$ (a nettóban benne van)');
console.log('számlák legkisebb tőkéje (5m, a saját tőke %-ában):', Object.entries(s.minEq || {}).map(([k, v]) => `${k} ${Math.round(v.r * 100)} % (${Math.round(v.eq)} $, ${new Date(v.t).toISOString().slice(0, 16)})`).join(' · '));
// legrosszabb nyitott mínusz (1h gyertya legrosszabb árán, minden nyitott kör együtt)
const B = dec(H.b1h), ev = s.events.slice().sort((a, b) => a.t - b.t); let j = 0, real = 0, worst = { u: 0 };
for (const b of B) { while (j < ev.length && ev[j].t <= b.t + 3599999) real += ev[j++].pnl; let u = 0;
  for (const t of tr) { if (t.fills[0].t > b.t + 3599999 || (t.closeT && t.closeT < b.t)) continue; const fs_ = t.fills.filter(x => x.t <= b.t + 3599999), q = fs_.reduce((a, x) => a + x.qty, 0) - t.exits.filter(x => x.t < b.t).reduce((a, x) => a + x.qty, 0); if (q <= 0) continue;
    const avg = fs_.reduce((a, x) => a + x.qty * x.p, 0) / fs_.reduce((a, x) => a + x.qty, 0); u += t.dir * ((t.dir > 0 ? b.l : b.h) - avg) * q; }
  if (u < worst.u) worst = { u, t: b.t }; }
console.log('legrosszabb nyitott mínusz', Math.round(worst.u), '$', worst.t ? new Date(worst.t).toISOString() : '');
if (process.env.DUMP) fs.writeFileSync(process.env.DUMP, JSON.stringify({ trades: tr, events: s.events, liqs: s.liqs, wdLog: s.wdLog || undefined, hegyLog: s.hegyLog || undefined }));
if (globalThis.__etapDiag) console.log('etap-diag ' + JSON.stringify(globalThis.__etapDiag));
