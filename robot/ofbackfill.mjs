// Order flow visszatöltés (Zsófi, 2026-12-12: „Az of adatokat nem tudjuk lecsapolni valahonnan?” – „Írd meg a letöltő szkriptet.”)
// Az OKX nyilvános history-trades végpontjából (az utolsó ~3 hónap minden kötése, KULCS NÉLKÜL – nyilvános adat) ugyanolyan
//  5 perces footprint-vödröket épít, mint az élő napló (robot/oflog.mjs): OHLC, vétel/eladás (taker), kötésszám, footprint 1 tickes
//  szintenként. Az OFI-t (a könyv legjobb szintjének változása) visszamenőleg nem lehet előállítani: itt null.
// Kimenet: robot/data/ofbf/<instId>-ÉÉÉÉ-HH-NN.jsonl (UTC-nap, időrendben) – a futó robot óránként feltölti a privát állapot-tárolóba
//  (naplo/ofbf/…). Megszakítható (Ctrl+C) és újraindítható: ahol abbahagyta, onnan folytatja (robot/data/ofbf/<instId>.state.json).
// A robot kereskedését nem zavarja: külön folyamat, csak nyilvános piaci adatot kér, másodpercenként legfeljebb ~4 kérést.
// Használat (a szezso mappában, egy KÜLÖN PowerShell-ablakban, a robot mellett):  node robot\ofbackfill.mjs        (alap: 90 nap)
//                                                                                  node robot\ofbackfill.mjs 30     (csak 30 nap)
import fs from "fs";
import path from "path";
import { DATA_DIR } from "./keystore.mjs";

const DAYS = Math.min(92, Math.max(1, +(process.argv[2] || 90)));
const INSTS = (process.env.OFBF_INSTS || "HYPE-USD_UM_XPERP-310523,HYPE-USDT-SWAP").split(",");
const STEP = 0.01, BUCKET = 300000, DIR = path.join(DATA_DIR, "ofbf"), API = "https://www.okx.com/api/v5/market/history-trades";
const sleep = ms => new Promise(r => setTimeout(r, ms));
const day = t => new Date(t).toISOString().slice(0, 10);
fs.mkdirSync(DIR, { recursive: true });

async function page(instId, after) {
  const u = `${API}?instId=${encodeURIComponent(instId)}&type=1&limit=100${after ? "&after=" + after : ""}`;
  for (let k = 0; ; k++) {
    try {
      const r = await fetch(u), j = await r.json();
      if (j.code === "0") return j.data || [];
      if (j.code === "50011" || r.status === 429) { await sleep(2000 + 1000 * k); continue; }       // túl sok kérés: várunk
      throw new Error(`OKX ${j.code}: ${j.msg}`);
    } catch (e) { if (k >= 6) throw e; await sleep(3000 * (k + 1)); }                             // hálózati hiba: újrapróbálás
  }
}

async function run(instId) {
  const SF = path.join(DIR, `${instId}.state.json`), start = Date.now() - DAYS * 86400000;
  let st = { after: null, day: null, bk: [], n: 0, pages: 0, done: false };
  try { st = { ...st, ...JSON.parse(fs.readFileSync(SF, "utf8")) }; } catch { }
  if (st.done) { console.log(`${instId}: már kész (${st.n} kötés). Újrakezdéshez töröld: ${SF}`); return; }
  const save = () => fs.writeFileSync(SF, JSON.stringify(st));
  // egy nap vödrei: időrendben, egy fájlba (a nap végére érve – visszafelé haladunk, tehát a nap „eleje” a vége)
  const flush = () => { if (!st.day || !st.bk.length) return; const rows = st.bk.slice().sort((a, b) => a.t - b.t).filter(b => b.n > 0);
    fs.writeFileSync(path.join(DIR, `${instId}-${st.day}.jsonl`), rows.map(b => JSON.stringify(b)).join("\n") + "\n"); };
  const t0 = Date.now(); let last = 0;
  console.log(`${instId}: visszatöltés ${DAYS} napra (${day(start)} óta)${st.after ? " – folytatás " + (st.day || "") : ""}`);
  for (;;) {
    let rows;
    try { rows = await page(instId, st.after); }
    catch (e) { console.log(`${instId}: hiba – ${e.message}. Az eddigiek megvannak; újraindításkor innen folytatja.`); flush(); save(); return; }
    if (!rows.length) break;
    let stop = false;
    for (const r of rows) {                                   // újabbtól a régebbi felé
      const ts = +r.ts, px = +r.px, sz = +r.sz; if (ts < start) { stop = true; break; }
      const d = day(ts); if (d !== st.day) { flush(); st.day = d; st.bk = []; }
      const t = Math.floor(ts / BUCKET) * BUCKET; let b = st.bk[st.bk.length - 1];
      if (!b || b.t !== t) { b = { t, o: px, h: px, l: px, c: px, buy: 0, sell: 0, n: 0, fp: {}, ofi: null, src: "okx-history" }; st.bk.push(b); }
      b.o = px; b.h = Math.max(b.h, px); b.l = Math.min(b.l, px); b.n++;   // visszafelé: az első kötés a záró, az utolsó a nyitó
      const lv = (Math.round(px / STEP) * STEP).toFixed(2), f = b.fp[lv] || (b.fp[lv] = [0, 0]);
      if (r.side === "buy") { b.buy += sz; f[0] += sz; } else { b.sell += sz; f[1] += sz; }
      st.n++;
    }
    st.after = rows[rows.length - 1].tradeId; st.pages++;
    if (st.pages % 25 === 0) save();
    if (Date.now() - last > 30000) { last = Date.now(); const pct = Math.min(100, Math.round((Date.now() - +rows[rows.length - 1].ts) / (DAYS * 86400000) * 100));
      console.log(`${instId}: ${st.day} · ${st.n} kötés · ${Math.round((Date.now() - t0) / 60000)} perc · kb. ${pct} %`); }
    if (stop || rows.length < 100) break;
    await sleep(250);                                         // ≤ 4 kérés / mp (az OKX korlátja 10 / 2 mp)
  }
  flush(); st.done = true; save();
  console.log(`${instId}: KÉSZ – ${st.n} kötés, ${Math.round((Date.now() - t0) / 60000)} perc. A robot óránként feltölti (naplo/ofbf/).`);
}

for (const id of INSTS) await run(id);
console.log("Minden kész. Ez az ablak bezárható.");
