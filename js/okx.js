// OKX nyilvános piaci adatok (kulcs nélkül): REST gyertyák + WebSocket élő gyertyák.
// A teszt szerint a globális cím (www.okx.com) a böngészőből közvetlenül elérhető,
// és ugyanazt az európai X-Perp adatot adja, mint a TradingView OKX:…UM… szimbólumai.

export const REST = "https://www.okx.com";
export const WS_BUSINESS = "wss://ws.okx.com:8443/ws/v5/business";

// Idősík -> OKX bar kód. A napi/heti/havi gyertya UTC szerint (mint a TradingView).
export const BARS = {
  "5m":  { okx: "5m",    sec: 300 },
  "15m": { okx: "15m",   sec: 900 },
  "1h":  { okx: "1H",    sec: 3600 },
  "4h":  { okx: "4H",    sec: 14400 },
  "1D":  { okx: "1Dutc", sec: 86400 },
  "1W":  { okx: "1Wutc", sec: 604800 },
  "1M":  { okx: "1Mutc", sec: 2592000 },   // a hónap hossza változó; csak a jövőbe rajzoláshoz közelítés
};

// OKX gyertya-sor: [ts, o, h, l, c, vol(szerz.), volCcy(coin), volCcyQuote(USD), confirm]
// Belső formátum: {t (ms, UTC), o, h, l, c, v (USD-volumen, mint a TradingView-n), done}
export function parseRow(r) {
  return { t: +r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4], v: +r[7], done: r[8] === "1" };
}

async function getJson(url) {
  const r = await fetch(url, { cache: "no-store" });
  if (r.status === 429) { await sleep(1200); return getJson(url); }
  if (!r.ok) throw new Error("HTTP " + r.status);
  const j = await r.json();
  if (j.code !== "0") throw new Error("OKX " + j.code + ": " + j.msg);
  return j.data;
}
const sleep = ms => new Promise(res => setTimeout(res, ms));

// Termék keresése a nyilvános terméklistában (ha a beírt azonosító nem él), pl. /^BNB-USD_UM_XPERP-3105/
export async function findInstId(re) {
  for (const t of ["FUTURES", "SWAP"]) {
    try { const d = await getJson(`${REST}/api/v5/public/instruments?instType=${t}`); const x = d.find(i => re.test(i.instId)); if (x) return x.instId; } catch {}
  }
  return null;
}
export async function instAlive(instId) {
  try { const d = await getJson(`${REST}/api/v5/market/candles?instId=${encodeURIComponent(instId)}&bar=1H&limit=1`); return d.length > 0; } catch { return false; }
}

// A legfrissebb (legfeljebb 300) gyertya, növekvő időrendben.
export async function fetchLatest(instId, tf) {
  const d = await getJson(`${REST}/api/v5/market/candles?instId=${encodeURIComponent(instId)}&bar=${BARS[tf].okx}&limit=300`);
  return d.map(parseRow).reverse();
}

// Régebbi gyertyák egy adott időpont (ms) előttről, legfeljebb 100, növekvő időrendben.
export async function fetchOlder(instId, tf, beforeMs) {
  const d = await getJson(`${REST}/api/v5/market/history-candles?instId=${encodeURIComponent(instId)}&bar=${BARS[tf].okx}&after=${beforeMs}&limit=100`);
  return d.map(parseRow).reverse();
}

// Élő gyertyák WebSocketen, automatikus újrakapcsolódással.
// onCandle(instId, tf, candle), onState("ok" | "connecting" | "down")
export class LiveFeed {
  constructor(onCandle, onState) {
    this.onCandle = onCandle;
    this.onState = onState || (() => {});
    this.subs = new Map();           // kulcs: instId|tf
    this.ws = null;
    this.retry = 0;
    this.pingTimer = null;
    this.closedByUser = false;
    this.onReconnect = null;         // hívódik újrakapcsolódás után (hézag pótlásához)
    this.connect();
  }
  key(instId, tf) { return instId + "|" + tf; }
  arg(instId, tf) { return { channel: "candle" + BARS[tf].okx, instId }; }

  connect() {
    this.onState("connecting");
    const ws = new WebSocket(WS_BUSINESS);
    this.ws = ws;
    ws.onopen = () => {
      const wasRetry = this.retry > 0;
      this.retry = 0;
      this.onState("ok");
      const args = [...this.subs.values()].map(s => this.arg(s.instId, s.tf));
      if (args.length) ws.send(JSON.stringify({ op: "subscribe", args }));
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => { if (ws.readyState === 1) ws.send("ping"); }, 25000);
      if (wasRetry && this.onReconnect) this.onReconnect();
    };
    ws.onmessage = ev => {
      if (ev.data === "pong") return;
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (!m.data || !m.arg) return;
      const ch = m.arg.channel;                        // pl. "candle15m"
      const tf = Object.keys(BARS).find(k => "candle" + BARS[k].okx === ch);
      if (!tf) return;
      for (const r of m.data) this.onCandle(m.arg.instId, tf, parseRow(r));
    };
    ws.onclose = () => {
      clearInterval(this.pingTimer);
      if (this.closedByUser) return;
      this.onState("down");
      this.retry++;
      setTimeout(() => this.connect(), Math.min(15000, 1000 * this.retry));
    };
    ws.onerror = () => { try { ws.close(); } catch {} };
  }

  subscribe(instId, tf) {
    const k = this.key(instId, tf);
    if (this.subs.has(k)) return;
    this.subs.set(k, { instId, tf });
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ op: "subscribe", args: [this.arg(instId, tf)] }));
  }
  unsubscribe(instId, tf) {
    const k = this.key(instId, tf);
    if (!this.subs.has(k)) return;
    this.subs.delete(k);
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify({ op: "unsubscribe", args: [this.arg(instId, tf)] }));
  }
}

// ── derivatív piaci adatok a hosszú exporthoz (v4.53): open interest, funding, long/short arány, taker-volumen ──
// Nyilvános végpontok, kulcs nélkül. Mindegyik visszafelé lapoz (end = a legrégebbi időbélyeg − 1), amíg ad adatot.
// Ha egy végpont nem válaszol vagy más paramétert vár, a hiba szövege bekerül az exportba (a többi ettől még megy).
async function rubikPages(path, say, label, maxPages = 30) {
  const rows = []; let end = "";
  for (let k = 0; k < maxPages; k++) {
    const d = await getJson(`${REST}${path}&limit=100${end ? "&end=" + end : ""}`);
    if (!d || !d.length) break;
    const oldest = Math.min(...d.map(r => +r[0]));
    rows.push(...d);
    if (say) say(`Letöltés: ${label} · ${new Date(oldest).toISOString().slice(0, 10)}…`);
    if (end && oldest >= +end) break;
    end = String(oldest - 1);
    await sleep(250);                                              // rubik: 5 kérés / 2 mp
  }
  const m = new Map(); for (const r of rows) m.set(+r[0], r);
  return [...m.values()].sort((a, b) => +a[0] - +b[0]);
}
export async function okxDerivs(say, instId = "HYPE-USDT-SWAP", ccy = "HYPE") {
  const out = { instId, errors: {} };
  const job = async (name, fn) => { try { out[name] = await fn(); } catch (e) { out.errors[name] = String(e.message || e); } };
  await job("oi1D", () => rubikPages(`/api/v5/rubik/stat/contracts/open-interest-history?instId=${instId}&period=1D`, say, "OI 1D"));          // [ts, oi, oiCcy, oiUsd]
  await job("oi1H", () => rubikPages(`/api/v5/rubik/stat/contracts/open-interest-history?instId=${instId}&period=1H`, say, "OI 1H", 15));
  await job("oiVol1D", async () => (await getJson(`${REST}/api/v5/rubik/stat/contracts/open-interest-volume?ccy=${ccy}&period=1D`)) || []);  // [ts, oi USD, vol USD]
  await job("lsRatio1D", () => rubikPages(`/api/v5/rubik/stat/contracts/long-short-account-ratio-contract?instId=${instId}&period=1D`, say, "long/short"));   // [ts, arány]
  await job("taker1D", () => rubikPages(`/api/v5/rubik/stat/taker-volume-contract?instId=${instId}&period=1D`, say, "taker"));                  // [ts, eladás, vétel]
  await job("funding", async () => {                                // ~3 hónap; 8 óránként
    const rows = []; let after = "";
    for (let k = 0; k < 20; k++) {
      const d = await getJson(`${REST}/api/v5/public/funding-rate-history?instId=${instId}&limit=100${after ? "&after=" + after : ""}`);
      if (!d || !d.length) break;
      rows.push(...d.map(x => ({ t: +x.fundingTime, rate: +x.fundingRate, real: x.realizedRate != null ? +x.realizedRate : null })));
      const oldest = Math.min(...d.map(x => +x.fundingTime)); if (after && oldest >= +after) break; after = String(oldest);
      if (say) say(`Letöltés: OKX funding · ${new Date(oldest).toISOString().slice(0, 10)}…`);
      await sleep(250);
    }
    return rows.sort((a, b) => a.t - b.t);
  });
  return out;
}

// Funding-előzmény (nyilvános, kulcs nélkül): az OKX kb. az utolsó 3 hónapot adja, 100-as lapokban; [{ t, rate }]
export async function okxFunding(instId, say) {
  const out = []; let after = "";
  for (let k = 0; k < 40; k++) {
    const r = await fetch(`${REST}/api/v5/public/funding-rate-history?instId=${encodeURIComponent(instId)}&limit=100${after ? "&after=" + after : ""}`);
    if (!r.ok) throw new Error("OKX HTTP " + r.status);
    const j = await r.json(); const d = j && j.data; if (!Array.isArray(d) || !d.length) break;
    for (const x of d) out.push({ t: +x.fundingTime, rate: +(x.realizedRate || x.fundingRate) });
    after = d[d.length - 1].fundingTime; if (say) say(`OKX funding · ${new Date(+after).toISOString().slice(0, 10)}…`);
    await new Promise(z => setTimeout(z, 150));
  }
  return out.sort((a, b) => a.t - b.t);
}
