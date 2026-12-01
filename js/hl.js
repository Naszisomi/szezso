// Hyperliquid nyilvános adatok (kulcs nélkül) – csak a régi napi/heti/havi előzmény pótlására,
// az OKX UM X-Perp kezdete előtti időszakra. USDC-ben jegyzett párok.
//  HYPE: HYPE/USDC spot ("@107"), ha az üres, a HYPE-USDC perp; BTC, ETH: USDC perp.
//  BNB: a Binance BNB/USDT spot gyertyái (nyilvános, kulcs nélkül); ha a Binance nem érhető el, a Hyperliquid BNB perp.
import { loadCandles, saveCandles } from "./store.js";

const INFO = "https://api.hyperliquid.xyz/info";
const SOURCES = { HYPE: ["@107", "HYPE"], BTC: ["BTC"], ETH: ["ETH"], BNB: ["BINANCE:BNBUSDT", "BNB"] };
const BINANCE = ["https://data-api.binance.vision", "https://api.binance.com"];
const BN_IV = { "1d": "1d", "1D": "1d", "1h": "1h", "4h": "4h", "5m": "5m", "15m": "15m" };

// Binance klines: [nyitás, o, h, l, c, mennyiség, …] – 1000-es lapokban, a startTime-tól
async function binance(symbol, interval, startTime, endTime, maxPages = 20) {
  for (const host of BINANCE) {
    try {
      const out = [];
      let from = startTime;
      for (let k = 0; k < maxPages && from < endTime; k++) {
        const r = await fetch(`${host}/api/v3/klines?symbol=${symbol}&interval=${BN_IV[interval]}&startTime=${from}&endTime=${endTime}&limit=1000`);
        if (!r.ok) throw new Error("Binance HTTP " + r.status);
        const d = await r.json();
        if (!Array.isArray(d) || !d.length) break;
        for (const x of d) out.push({ t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[5] });
        from = +d[d.length - 1][0] + 1;
        if (d.length < 1000) break;
      }
      return out;
    } catch (e) { console.warn("[szezso] Binance:", host, e.message || e); }
  }
  return [];
}
const DAY = 86400000;
// a teljes előzmény exporthoz: nagy lapszámmal (5m-en 2 év ≈ 210 lap)
export const binanceKlines = (symbol, tf, start, end) => binance(symbol, tf, start, end, 400);

// ── régi HYPE-előzmény más tőzsdékről (a hosszú exporthoz): mindegyik a [start, end) szakaszt adja, időrendben ──
const TFMS_X = { "5m": 300000, "15m": 900000, "1h": 3600000, "4h": 14400000, "1D": 86400000 };
const sleep = ms => new Promise(r => setTimeout(r, ms));
// MEXC határidős (HYPE_USDT perp): contract.mexc.com, lapok legfeljebb 2000 gyertyával, másodpercben
const MX_F = { "5m": "Min5", "15m": "Min15", "1h": "Min60", "4h": "Hour4", "1D": "Day1" };
export async function mexcFutures(tf, start, end, say) {
  const out = [], step = 1900 * TFMS_X[tf];
  for (let a = start; a < end; a += step) {
    const b = Math.min(end, a + step);
    const r = await fetch(`https://contract.mexc.com/api/v1/contract/kline/HYPE_USDT?interval=${MX_F[tf]}&start=${Math.floor(a / 1000)}&end=${Math.floor(b / 1000)}`);
    if (!r.ok) throw new Error("MEXC futures HTTP " + r.status);
    const j = await r.json(), d = j && j.data;
    if (d && d.time) for (let i = 0; i < d.time.length; i++) out.push({ t: d.time[i] * 1000, o: +d.open[i], h: +d.high[i], l: +d.low[i], c: +d.close[i], v: +d.vol[i] });
    if (say) say(`MEXC futures ${tf} · ${new Date(b).toISOString().slice(0, 10)}…`);
    await sleep(150);
  }
  return dedupe(out, start, end);
}
// MEXC spot (HYPEUSDT): api.mexc.com, Binance-szerű klines, 1000-es lapok
const MX_S = { "5m": "5m", "15m": "15m", "1h": "60m", "4h": "4h", "1D": "1d" };
export async function mexcSpot(tf, start, end, say) {
  const out = []; let a = start;
  for (let k = 0; k < 400 && a < end; k++) {
    const r = await fetch(`https://api.mexc.com/api/v3/klines?symbol=HYPEUSDT&interval=${MX_S[tf]}&startTime=${a}&endTime=${end}&limit=1000`);
    if (!r.ok) throw new Error("MEXC spot HTTP " + r.status);
    const d = await r.json();
    if (!Array.isArray(d) || !d.length) { a += 1000 * TFMS_X[tf]; continue; }   // üres szakasz: továbblépünk
    for (const x of d) out.push({ t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[5] });
    a = +d[d.length - 1][0] + TFMS_X[tf];
    if (say) say(`MEXC spot ${tf} · ${new Date(a).toISOString().slice(0, 10)}…`);
    await sleep(120);
  }
  return dedupe(out, start, end);
}
// Binance határidős (HYPEUSDT perp, 2025-05-30-tól): fapi.binance.com
const BN_F = { "5m": "5m", "15m": "15m", "1h": "1h", "4h": "4h", "1D": "1d" };
export async function binanceFutures(tf, start, end, say) {
  const out = []; let a = start;
  for (let k = 0; k < 400 && a < end; k++) {
    const r = await fetch(`https://fapi.binance.com/fapi/v1/klines?symbol=HYPEUSDT&interval=${BN_F[tf]}&startTime=${a}&endTime=${end}&limit=1500`);
    if (!r.ok) throw new Error("Binance futures HTTP " + r.status);
    const d = await r.json();
    if (!Array.isArray(d) || !d.length) break;
    for (const x of d) out.push({ t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[5] });
    a = +d[d.length - 1][0] + TFMS_X[tf];
    if (say) say(`Binance futures ${tf} · ${new Date(a).toISOString().slice(0, 10)}…`);
    await sleep(120);
  }
  return dedupe(out, start, end);
}
// KuCoin spot (HYPE-USDT, 2024.12.07-től): api.kucoin.com, visszafelé lapozva, laponként legfeljebb 1500 gyertya, másodpercben
const KC = { "5m": "5min", "15m": "15min", "1h": "1hour", "4h": "4hour", "1D": "1day" };
export async function kucoinSpot(tf, start, end, say) {
  const out = [], step = 1400 * TFMS_X[tf];
  for (let b = end; b > start;) {
    const a = Math.max(start, b - step);
    const r = await fetch(`https://api.kucoin.com/api/v1/market/candles?type=${KC[tf]}&symbol=HYPE-USDT&startAt=${Math.floor(a / 1000)}&endAt=${Math.floor(b / 1000)}`);
    if (!r.ok) throw new Error("KuCoin HTTP " + r.status);
    const j = await r.json(), d = j && j.data;
    if (Array.isArray(d)) for (const x of d) out.push({ t: +x[0] * 1000, o: +x[1], c: +x[2], h: +x[3], l: +x[4], v: +x[5] });
    if (say) say(`KuCoin spot ${tf} · ${new Date(a).toISOString().slice(0, 10)}…`);
    if (Array.isArray(d) && !d.length && a < Date.UTC(2024, 11, 7)) break;     // a listázás előtt nincs adat
    b = a; await sleep(150);
  }
  return dedupe(out, start, end);
}
// Bitget spot (HYPEUSDT, 2024.12.18-tól): history-candles, endTime-tól visszafelé, lapok 200 gyertyával
const BG = { "5m": "5min", "15m": "15min", "1h": "1h", "4h": "4h", "1D": "1day" };
export async function bitgetSpot(tf, start, end, say) {
  const out = []; let b = end;
  for (let k = 0; k < 1500 && b > start; k++) {
    const r = await fetch(`https://api.bitget.com/api/v2/spot/market/history-candles?symbol=HYPEUSDT&granularity=${BG[tf]}&endTime=${b}&limit=200`);
    if (!r.ok) throw new Error("Bitget HTTP " + r.status);
    const j = await r.json(), d = j && j.data;
    if (!Array.isArray(d) || !d.length) break;
    for (const x of d) out.push({ t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[5] });
    const first = Math.min(...d.map(x => +x[0])); if (first >= b) break; b = first;
    if (say) say(`Bitget spot ${tf} · ${new Date(b).toISOString().slice(0, 10)}…`);
    await sleep(120);
  }
  return dedupe(out, start, end);
}
// Hyperliquid HYPE perp: csak a legutóbbi 5000 gyertya érhető el (4h-n és napin ez a teljes előzmény)
const HLI = { "5m": "5m", "15m": "15m", "1h": "1h", "4h": "4h", "1D": "1d" };
export async function hyperliquidPerp(tf, start, end, say) {
  const out = []; let a = start;
  for (let k = 0; k < 40 && a < end; k++) {
    const d = await snapshot("HYPE", HLI[tf], a, end);
    if (!d.length) break;
    for (const x of d) out.push({ t: +x.t, o: +x.o, h: +x.h, l: +x.l, c: +x.c, v: +x.v });
    const last = Math.max(...d.map(x => +x.t)); if (last <= a) break; a = last + TFMS_X[tf];
    if (say) say(`Hyperliquid ${tf} · ${new Date(a).toISOString().slice(0, 10)}…`);
    await sleep(200);
  }
  return dedupe(out, start, end);
}
function dedupe(arr, start, end) { const m = new Map(); for (const b of arr) if (b.t >= start && b.t < end && b.h > 0) m.set(b.t, b); return [...m.values()].sort((x, y) => x.t - y.t); }

async function snapshot(coin, interval, startTime, endTime) {
  if (coin.startsWith("BINANCE:")) return binance(coin.slice(8), interval, startTime, endTime);
  const r = await fetch(INFO, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "candleSnapshot", req: { coin, interval, startTime, endTime } }),
  });
  if (!r.ok) throw new Error("Hyperliquid HTTP " + r.status);
  const d = await r.json();
  return Array.isArray(d) ? d : [];
}

// Napi gyertyák (UTC), a legrégebbitől. A volumen USD-becslés (darab × záróár).
export async function hlDaily(key) {
  const coins = SOURCES[key];
  if (!coins) return [];
  const cacheKey = "HL:" + key;
  const cached = await loadCandles(cacheKey, "1D");
  // A régi szakasz nem változik; naponta legfeljebb egyszer frissítjük.
  if (cached.length && Date.now() - cached[cached.length - 1].t < 2 * DAY) return cached;
  for (const coin of coins) {
    const rows = await snapshot(coin, "1d", Date.now() - 4900 * DAY, Date.now());
    if (rows.length) {
      const out = rows.map(x => ({ t: +x.t, o: +x.o, h: +x.h, l: +x.l, c: +x.c, v: +x.v * +x.c, done: true, src: coin }))
        .sort((a, b) => a.t - b.t);
      saveCandles(cacheKey, "1D", out);
      return out;
    }
  }
  return cached;
}

// Napi gyertyákból heti (hétfő 00:00 UTC) vagy havi (hónap 1., 00:00 UTC) gyertya.
function bucketStart(t, tf) {
  const d = new Date(t);
  if (tf === "1M") return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
  if (tf === "1W") { const wd = (d.getUTCDay() + 6) % 7; return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - wd); }
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}
export function aggregate(days, tf) {
  if (tf === "1D") return days.map(b => ({ ...b }));
  const out = [];
  for (const b of days) {
    const t = bucketStart(b.t, tf);
    const cur = out[out.length - 1];
    if (cur && cur.t === t) { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; cur.v += b.v; }
    else out.push({ t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, done: true, src: b.src });
  }
  return out;
}

// A megadott idősíkhoz az előzmény a `beforeMs` előtti részre (ext: true jelöléssel).
export async function hlHistory(key, tf, beforeMs) {
  const days = await hlDaily(key);
  return aggregate(days, tf).filter(b => b.t < beforeMs).map(b => ({ ...b, ext: true }));
}

// 1h / 4h gyertyák egy időszakra (a régi szakasz nem változik, ezért a gyorsítótár elég, ha lefedi).
const HL_IV = { "1h": "1h", "4h": "4h" };
export async function hlRange(key, tf, start, end) {
  const iv = HL_IV[tf], coins = SOURCES[key];
  if (!iv || !coins || end <= start) return [];
  const cacheKey = "HL:" + key, sec = tf === "1h" ? 3600000 : 14400000;
  const cached = await loadCandles(cacheKey, tf);
  const covers = cached.length && cached[0].t <= start + sec && cached[cached.length - 1].t >= end - 2 * sec;
  let rows = cached;
  if (!covers) {
    for (const coin of coins) {
      const d = await snapshot(coin, iv, start, end);
      if (d.length) {
        rows = d.map(x => ({ t: +x.t, o: +x.o, h: +x.h, l: +x.l, c: +x.c, v: +x.v * +x.c, done: true, src: coin })).sort((a, b) => a.t - b.t);
        saveCandles(cacheKey, tf, rows);
        break;
      }
    }
  }
  return rows.filter(b => b.t >= start && b.t < end).map(b => ({ ...b, ext: true }));
}

// Hyperliquid funding-előzmény (óránként, a kezdetektől) a hosszú exporthoz – 500-as lapokban, időrendben
export async function hlFunding(coin, start, end, say) {
  const out = []; let a = start;
  for (let k = 0; k < 80 && a < end; k++) {
    const r = await fetch(INFO, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "fundingHistory", coin, startTime: a, endTime: end }) });
    if (!r.ok) throw new Error("Hyperliquid HTTP " + r.status);
    const d = await r.json(); if (!Array.isArray(d) || !d.length) break;
    for (const x of d) out.push({ t: +x.time, rate: +x.fundingRate, premium: +x.premium });
    const last = Math.max(...d.map(x => +x.time)); if (last < a) break; a = last + 1;
    if (say) say(`Letöltés: Hyperliquid funding · ${new Date(last).toISOString().slice(0, 10)}…`);
    await sleep(200);
  }
  const m = new Map(); for (const x of out) m.set(x.t, x); return [...m.values()].sort((p, q) => p.t - q.t);
}
