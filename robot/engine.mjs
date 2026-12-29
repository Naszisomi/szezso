// A robot stratégiája: UGYANAZ a motor, mint a szezso app Papír / Élő nézete (js/plans.js + js/sb.js), Node-ban.
// A böngészős környezetet (localStorage, document, fetch helyi fájlra) itt pótoljuk; a gyertyák az OKX-ről jönnek, helyi
// gyorsítótárral (robot/data/candles-*.json), a 2024.12–2026.12.03 közötti előzmény a repó data/h24-hype.json fájljából.
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";
import { DATA_DIR } from "./keystore.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");   // Windowson is jó útvonal
const PREFS = path.join(DATA_DIR, "prefs.json");

// ── böngésző-pótlék ──
const st = (() => { try { return JSON.parse(fs.readFileSync(PREFS, "utf8")); } catch { return {}; } })();
globalThis.localStorage = { getItem: k => st[k] ?? null, setItem: (k, v) => { st[k] = String(v); try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(PREFS, JSON.stringify(st)); } catch {} },
  removeItem: k => { delete st[k]; }, key: i => Object.keys(st)[i], get length() { return Object.keys(st).length; } };
if (!globalThis.document) globalThis.document = { addEventListener() {}, dispatchEvent() {}, getElementById() { return null; }, hidden: false };
const realFetch = globalThis.fetch;
globalThis.fetch = async (u, o) => /^https?:/.test(String(u)) ? realFetch(u, o) : { ok: true, status: 200, json: async () => JSON.parse(fs.readFileSync(path.join(ROOT, String(u)), "utf8")) };

const { PlanManager, RULES, REAL_V } = await import(pathToFileURL(path.join(ROOT, "js/plans.js")).href);
const okx = await import(pathToFileURL(path.join(ROOT, "js/okx.js")).href);
const { merge } = await import(pathToFileURL(path.join(ROOT, "js/store.js")).href);
export { RULES, REAL_V };

const TFMS = { "5m": 300000, "15m": 900000, "1h": 3600000, "4h": 14400000, "1D": 86400000 };
const cacheFile = (instId, tf) => path.join(DATA_DIR, `candles-${instId}-${tf}.json`);
function loadCache(instId, tf) { try { return JSON.parse(fs.readFileSync(cacheFile(instId, tf), "utf8")); } catch { return []; } }
function saveCache(instId, tf, bars) { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(cacheFile(instId, tf), JSON.stringify(bars.filter(b => b.done !== false))); }

// gyertyák `from`-ig visszamenőleg (lapozva), a gyorsítótárral összefésülve
async function series(f, instId, tf, from) {
  let bars = merge(loadCache(instId, tf), await f.fetchLatest(instId, tf));
  for (let k = 0; k < 400 && bars.length && bars[0].t > from; k++) {
    // csak a hiányzó részt kérjük: a gyorsítótár és a friss adat közti rést is
    const older = await f.fetchOlder(instId, tf, bars[0].t); if (!older.length) break; bars = merge(older, bars);
  }
  // rés a gyorsítótár vége és a friss adat között
  for (let k = 0; k < 400; k++) { let gap = -1; for (let i = 1; i < bars.length; i++) if (bars[i].t - bars[i - 1].t > TFMS[tf] * 1.5 && bars[i - 1].t >= from) { gap = i; break; }
    if (gap < 0) break; const older = await f.fetchOlder(instId, tf, bars[gap].t); if (!older.length) break; const n0 = bars.length; bars = merge(bars, older); if (bars.length === n0) break; }
  saveCache(instId, tf, bars);
  return bars;
}

// a motor egy példánya; cfg: { instId, start (ms, új kör csak ettől), bal: { Fő: 51000, Al1: 51000, … } }
export async function makeEngine(cfg, f = okx) {
  localStorage.setItem("szezso.paper.liveStart", JSON.stringify(cfg.start));
  localStorage.setItem("szezso.paper.bal7", JSON.stringify(cfg.bal));
  const pm = Object.create(PlanManager.prototype);
  pm.insts = { HYPE: { instId: cfg.instId, tick: 0.001, short: "HYPE", key: "HYPE" } }; pm.sims = new Map(); pm.merge = merge;
  pm.fetchLatest = f.fetchLatest; pm.fetchOlder = f.fetchOlder;
  pm.data = new Map([["HYPE", { bars: [], bars4: [], bars15: [], bars5: [], daily: [] }]]);
  const base = JSON.parse(fs.readFileSync(path.join(ROOT, "data/h24-hype.json"), "utf8")), baseEnd = base.until || base.b5[base.b5.length - 1][0];
  return {
    pm,
    // (2026-12-05) be- és kifizetés: a stratégia a pénzmozgás pillanatától számol vele (paper.transfers, mint a Papír fülön)
    // (2026-12-10) kézi körzárás (Robot fül, PIN) – a stratégia is lezárja a kört, így nem nyitja újra
    setManual(list) { localStorage.setItem("szezso.paper.manualClose", JSON.stringify((list || []).map(m => ({ t0: m.t0, dir: m.dir, T: m.T, ...(m.p > 0 ? { p: m.p } : {}), ...(m.q > 0 ? { q: m.q } : {}) })))); },
    setManualTp(list) { localStorage.setItem("szezso.paper.manualTp", JSON.stringify((list || []).map(m => ({ t0: m.t0, dir: m.dir, p: m.p, T: m.T })))); },   // (v5.27) TP átállítása (Robot fül, PIN)
    // (2026-12-17, Zsófi: „a robotnak is látnia kellett”) az app Elemzés kártyái és rajzai – a Robot fülről PIN-nel küldve
    setAnalysis(list) { localStorage.setItem("szezso.elemzes.HYPE", JSON.stringify(list || [])); },
    // (v5.10) azonnali kártya: prev – a most érkezett, még gyertyazárás előtti kártya; run – a gyertya közben kitett kártyák tőzsdei töltései
    setCardLive(o) { localStorage.setItem("szezso.elemzes.HYPE.live", JSON.stringify(o || null)); },
    // (2026-12-17) a körök valódi tőzsdei átlagára (a pozitív stop ebből számol)
    setRealAvg(map) { localStorage.setItem("szezso.paper.realAvg", JSON.stringify(map || {})); },
    setDrawings(list) { localStorage.setItem("szezso.draw.HYPE", JSON.stringify(list || [])); },
    setFlows(list) { localStorage.setItem("szezso.paper.transfers", JSON.stringify((list || []).map(f => ({ t: f.t, from: f.from, to: f.to, amt: f.amt })))); },
    // (2026-12-18, Zsófi: „Ehhez gyorsaság kellene”) a gyors ághoz: csak az 5m gyertyák (a gyorsítótár + a legfrissebbek), a most zárult
    //  gyertyára legfeljebb 3 × 1 mp-et vár; lezárt = az ideje letelt (mint a rendes futásnál)
    async quick5(want) { const id = cfg.instId; let b = [];
      for (let k = 0; k < 4; k++) { if (k) await new Promise(r => setTimeout(r, 1000)); const now = Date.now(); b = merge(loadCache(id, "5m"), await f.fetchLatest(id, "5m"));
        for (const x of b) if (x.done === false && x.t + 300000 <= now) x.done = true; b = b.filter(x => x.done !== false); if (b.length && b[b.length - 1].t >= want) break; }
      return b; },
    // friss gyertyák és a stratégia futtatása; visszaadja a szimulációt (sim.sb.trades, events…) és az adat frissességét
    async run() {
      const d = pm.data.get("HYPE"), id = cfg.instId, tA = Date.now();
      // (2026-12-11, Zsófi: „mindent csinálj meg”) a négy idősík + a napi gyertya PÁRHUZAMOSAN jön (eddig egymás után) – a tartalom ugyanaz
      let load = async () => { [d.bars5, d.bars15, d.bars, d.bars4, d.daily] = await Promise.all([series(f, id, "5m", baseEnd - 86400000), series(f, id, "15m", baseEnd - 86400000),
        series(f, id, "1h", baseEnd - 7 * 86400000), series(f, id, "4h", baseEnd - 30 * 86400000), f.fetchLatest(id, "1D")]); };
      // (2026-12-11, Zsófi: „a tőzsde fix időben zárja a gyertyát”) – egy gyertya lezárt, ha az ideje letelt, akár jelölte már az OKX „confirm”-mal, akár nem
      //  (a jelölés 7–10 mp-et késett); a forduló után érkező kereskedések már a következő gyertyába kerülnek
      const markDone = () => { const now = Date.now(), M = { bars5: 300000, bars15: 900000, bars: 3600000, bars4: 14400000, daily: 86400000 };
        for (const k in M) for (const b of d[k] || []) if (b.done === false && b.t + M[k] <= now) b.done = true; };
      const load0 = load; load = async () => { await load0(); markDone(); };
      await load();
      // (2026-12-11 – a 11:05-ös „egy gyertyával lemaradt”): ha a most zárult 5m gyertya még nem jött meg lezártként, 1 mp-enként újrakéri
      //  (legfeljebb 3-szor, és csak a zárás utáni első 30 mp-ben) – a számolás csak utána indul
      const want = Math.floor(Date.now() / 300000) * 300000 - 300000; let retry = 0;
      const lastDone = () => { const x = d.bars5.filter(b => b.done !== false); return x.length ? x[x.length - 1].t : 0; };
      while (lastDone() < want && retry < 3 && Date.now() - (want + 300000) < 30000) { retry++; await new Promise(r => setTimeout(r, 1000)); await load(); }
      const tB = Date.now();
      // (2026-12-05) a stratégia CSAK lezárt gyertyákat lát – a backtest is gyertyazáráskor dönt. Korábban a futó (pár másodperces)
      //  5m gyertya is bekerült, így pl. 13:55:29-kor a 13:55-ös, 29 mp-es gyertyát a rendszer lezártnak vette, és az „1h záráskor”
      //  feltételt 4,5 perccel korábban, félkész adaton értékelte (a jel aztán eltűnhetett). Az aktuális ár a futó gyertyából marad.
      const live = d.bars5[d.bars5.length - 1];
      for (const k of ["bars5", "bars15", "bars", "bars4", "daily"]) d[k] = (d[k] || []).filter(b => b.done !== false);
      const last = d.bars5[d.bars5.length - 1];
      if (cfg.onBars) try { cfg.onBars(d, last ? last.t : 0); } catch (e) { /* a harmonikus figyelő hibája nem állíthatja meg a stratégiát */ }
      const sim = await pm._prepOssz("HYPE", "elo", true);
      return { sim, lastBar: last ? last.t : 0, price: live ? live.c : last ? last.c : null, ms: { load: tB - tA, retry, calc: Date.now() - tB } };
    },
  };
}
