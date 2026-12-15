// szezso adatgyűjtő (Zsófi, 2026-12-14: „Igen” – bálnapozíciók, OI, funding, hamis falak és jéghegyek gyűjtése a későbbi méréshez)
// KÜLÖN PROGRAM: az éles robothoz nem nyúl, nem kereskedik, kulcsot nem használ (csak nyilvános adatok). A fájlokat a robot adatmappájába
// írja „of-gy-…” néven – a futó robot óránkénti feltöltése ezeket is felviszi a privát tárolóba (naplo/), a robot kódjának módosítása nélkül.
//
// Indítás (Soma gépén, külön ablakban): robot\start-gyujto.cmd  – vagy: node robot\adatgyujto.mjs robot\data-eles
//
// Gyűjtött adatok (napi fájlok, UTC-nap; a tegnapelőttiek és régebbiek a <adatmappa>\gyujto\ almappába kerülnek, hogy a feltöltés kicsi maradjon):
//  of-gy-piac-NAP.jsonl   5 percenként: Hyperliquid HYPE funding, OI, prémium, jelölőár, napi forgalom; OKX OI és funding (az éles termék + HYPE-USDT-SWAP)
//  of-gy-balna-NAP.jsonl  15 percenként: a Hyperliquid ranglista legnagyobb számláinak HYPE-pozíciói (méret, belépő, likvidációs ár, áttét),
//                         összesítve (long / short névérték) és az 1 millió $ fölötti pozíciók egyenként (a cím csak rövidítve)
//  of-gy-konyv-NAP.jsonl  az OKX élő könyvéből (books, 400 szint) és kötéseiből: „eltűnt fal” (spoofing-gyanú: nagy fal, ami kötés nélkül
//                         tűnt el, mielőtt az ár elérte) és „jéghegy” (egy szinten a kötött mennyiség jóval több, mint a valaha látható)
import fs from "fs";
import path from "path";

const DIR = path.resolve(process.argv[2] || process.env.SZEZSO_ROBOT_DATA || "robot/data-eles");
if (!fs.existsSync(DIR)) { console.error("Nincs ilyen adatmappa: " + DIR); process.exit(1); }
let INST = "HYPE-USD_UM_XPERP-310523";
try { const c = JSON.parse(fs.readFileSync(path.join(DIR, "config.json"), "utf8")); if (c.instId) INST = c.instId; } catch {}
const OKX = "https://www.okx.com", HL = "https://api.hyperliquid.xyz/info", HL_LB = "https://stats-data.hyperliquid.xyz/Mainnet/leaderboard";
const WS = "wss://ws.okx.com:8443/ws/v5/public";
const log = (...a) => console.log(new Date().toISOString().slice(0, 19).replace("T", " "), ...a);
const day = t => new Date(t).toISOString().slice(0, 10);
function out(kind, rec) { const t = rec.t || Date.now(); fs.appendFileSync(path.join(DIR, `of-gy-${kind}-${day(t)}.jsonl`), JSON.stringify(rec) + "\n"); }
function rotate() { const keep = new Set([day(Date.now()), day(Date.now() - 86400000)]), A = path.join(DIR, "gyujto");
  for (const f of fs.readdirSync(DIR)) { const m = /^of-gy-\w+-(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(f); if (!m || keep.has(m[1])) continue;
    fs.mkdirSync(A, { recursive: true }); fs.renameSync(path.join(DIR, f), path.join(A, f)); } }
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getJ(u, opt, ms = 15000) { const ac = new AbortController(), to = setTimeout(() => ac.abort(), ms);
  try { const r = await fetch(u, { ...opt, signal: ac.signal }); if (!r.ok) throw new Error("HTTP " + r.status); return await r.json(); } finally { clearTimeout(to); } }
const hl = body => getJ(HL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const num = x => x == null || x === "" ? null : +x;

// 1) piac: 5 percenként
async function piac() { const rec = { t: Date.now() };
  try { const [meta, ctx] = await hl({ type: "metaAndAssetCtxs" }); const i = meta.universe.findIndex(u => u.name === "HYPE"), c = ctx[i];
    rec.hl = { f: num(c.funding), oi: num(c.openInterest), prem: num(c.premium), mark: num(c.markPx), orc: num(c.oraclePx), vol24: num(c.dayNtlVlm) }; } catch (e) { rec.hlHiba = e.message; }
  for (const id of [INST, "HYPE-USDT-SWAP"]) { const k = id === INST ? "okx" : "okxUsdt"; rec[k] = {};
    try { const j = await getJ(`${OKX}/api/v5/public/open-interest?instId=${id}`); const d = j.data && j.data[0]; if (d) Object.assign(rec[k], { oi: num(d.oi), oiCcy: num(d.oiCcy), oiUsd: num(d.oiUsd) }); } catch (e) { rec[k].oiHiba = e.message; }
    try { const j = await getJ(`${OKX}/api/v5/public/funding-rate?instId=${id}`); const d = j.data && j.data[0]; if (d) Object.assign(rec[k], { f: num(d.fundingRate), fNext: num(d.nextFundingRate) }); } catch (e) { rec[k].fHiba = e.message; } }
  out("piac", rec); }

// 2) bálnák: 15 percenként; a ranglista 6 óránként frissül
let LB = [], lbT = 0;
async function balna() { const t = Date.now();
  if (t - lbT > 6 * 3600000 || !LB.length) { try { const j = await getJ(HL_LB, {}, 60000); const rows = j.leaderboardRows || j;
      LB = rows.map(r => ({ a: r.ethAddress, v: +r.accountValue })).filter(r => r.a && r.v > 0).sort((x, y) => y.v - x.v).slice(0, 200).map(r => r.a); lbT = t; log(`ranglista: ${LB.length} számla`); }
    catch (e) { log("ranglista hiba: " + e.message); if (!LB.length) return; } }
  const pos = []; let L = 0, S = 0, n = 0, err = 0;
  for (const a of LB) { try { const st = await hl({ type: "clearinghouseState", user: a }); n++;
      for (const ap of st.assetPositions || []) { const p = ap.position; if (!p || p.coin !== "HYPE") continue; const sz = +p.szi, ntl = Math.abs(+p.positionValue);
        if (sz > 0) L += ntl; else S += ntl;
        if (ntl >= 1e6) pos.push({ a: a.slice(0, 6) + "…" + a.slice(-4), sz, e: num(p.entryPx), liq: num(p.liquidationPx), lev: p.leverage ? num(p.leverage.value) : null, ntl: Math.round(ntl), upnl: Math.round(+p.unrealizedPnl) }); } }
    catch { err++; } await sleep(250); }
  out("balna", { t, szamlak: n, hibak: err, long: Math.round(L), short: Math.round(S), nagy: pos.sort((x, y) => y.ntl - x.ntl) }); }

// 3) könyv: élő falak, eltűnt falak, jéghegyek
// (2026-12-15) szigorítás az első éjszaka után: 5 óra alatt 7219 „eltűnt fal” jött, a medián fal 7,8 HYPE (~470 $), élettartama 1,1 mp – ez a
//  piacjegyzők szokásos villogása, nem spoofing. Most: fal = a top-50 szint mediánjának legalább 10-szerese ÉS legalább MIN_USD névérték; eltűnt fal
//  csak akkor, ha legalább 3 mp-ig állt. Jéghegy: 60 mp-es ablakban az adott áron kötött mennyiség legalább 3-szorosa a valaha látható méretnek,
//  és legalább MIN_USD (előtte órákon át gyűlt, így bármi jéghegynek látszott).
const CT = 0.1, MIN_USD = 25000;   // HYPE-USD X-Perp: 1 szerződés = 0,1 HYPE
const B = { bid: new Map(), ask: new Map() }, WALL = new Map(), ICE = new Map(); let thr = Infinity, best = { bid: null, ask: null }, wsOk = 0;
function threshold() { const s = []; for (const side of ["bid", "ask"]) { const ks = [...B[side].keys()].sort((x, y) => side === "bid" ? y - x : x - y).slice(0, 50); for (const k of ks) s.push(B[side].get(k)); }
  if (s.length < 20) return; s.sort((x, y) => x - y); const mid = best.bid && best.ask ? (best.bid + best.ask) / 2 : null; thr = Math.max(10 * s[s.length >> 1], mid ? MIN_USD / (mid * CT) : Infinity); }
function bestPx() { let bb = -Infinity, aa = Infinity; for (const k of B.bid.keys()) if (k > bb) bb = k; for (const k of B.ask.keys()) if (k < aa) aa = k; best = { bid: isFinite(bb) ? bb : null, ask: isFinite(aa) ? aa : null }; }
function onLevel(side, px, sz, t) { const key = side + px, w = WALL.get(key);
  if (sz > 0) B[side].set(px, sz); else B[side].delete(px);
  if (sz >= thr) { if (!w) WALL.set(key, { side, px, t0: t, max: sz, traded: 0 }); else w.max = Math.max(w.max, sz); }
  else if (w && sz < 0.2 * w.max) { WALL.delete(key); const life = (t - w.t0) / 1000, ref = side === "bid" ? best.bid : best.ask, dist = ref ? Math.abs(px - ref) / ref : 1;
    if (w.traded < 0.2 * w.max && life >= 3 && life < 120 && dist < 0.003) out("konyv", { t, jel: "eltűnt fal", oldal: side === "bid" ? "vétel" : "eladás", ar: px, max: w.max, max_usd: Math.round(w.max * px * CT), kotott: +w.traded.toFixed(4), elettartam_s: +life.toFixed(1), tav_pct: +(dist * 100).toFixed(3) }); } }
function onTrade(px, sz, t) { for (const side of ["bid", "ask"]) { const w = WALL.get(side + px); if (w) w.traded += sz; }
  const k = String(px), vis = Math.max(B.bid.get(px) || 0, B.ask.get(px) || 0); let x = ICE.get(k);
  if (!x || t - x.t0 > 60000) x = { traded: 0, vmax: 0, t0: t, done: false };   // 60 mp-es ablak
  x.traded += sz; x.vmax = Math.max(x.vmax, vis); ICE.set(k, x);
  if (!x.done && vis > 0 && x.vmax > 0 && x.traded >= 3 * x.vmax && x.traded * px * CT >= MIN_USD) { x.done = true; out("konyv", { t, jel: "jéghegy", ar: px, kotott: +x.traded.toFixed(4), latszo_max: x.vmax, kotott_usd: Math.round(x.traded * px * CT), ido_s: +((t - x.t0) / 1000).toFixed(0) }); } }
function konyv() { let ws; try { ws = new WebSocket(WS); } catch (e) { log("WebSocket hiba: " + e.message); setTimeout(konyv, 30000); return; }
  let ping = null;
  ws.onopen = () => { ws.send(JSON.stringify({ op: "subscribe", args: [{ channel: "books", instId: INST }, { channel: "trades", instId: INST }] })); ping = setInterval(() => { try { ws.send("ping"); } catch {} }, 20000); log("könyv: kapcsolódva (" + INST + ")"); };
  ws.onmessage = ev => { if (ev.data === "pong") return; let m; try { m = JSON.parse(ev.data); } catch { return; } if (!m.arg || !m.data) return; wsOk = Date.now();
    if (m.arg.channel === "books") for (const d of m.data) { const t = +d.ts || Date.now(); if (m.action === "snapshot") { B.bid.clear(); B.ask.clear(); WALL.clear(); }
      for (const [p, s] of d.bids || []) onLevel("bid", +p, +s, t); for (const [p, s] of d.asks || []) onLevel("ask", +p, +s, t); bestPx(); }
    else if (m.arg.channel === "trades") for (const d of m.data) onTrade(+d.px, +d.sz, +d.ts || Date.now()); };
  ws.onclose = () => { clearInterval(ping); log("könyv: a kapcsolat megszakadt, újra 10 mp múlva"); setTimeout(konyv, 10000); };
  ws.onerror = () => {}; }
setInterval(() => { threshold(); if (ICE.size > 5000) ICE.clear(); }, 5000);

// ütemezés
async function loop(fn, ms, name) { for (;;) { const t0 = Date.now(); try { await fn(); } catch (e) { log(name + " hiba: " + e.message); } await sleep(Math.max(1000, ms - (Date.now() - t0))); } }
log(`szezso adatgyűjtő indul – adatmappa: ${DIR}, termék: ${INST}`);
log("Ez a program nem kereskedik és kulcsot nem használ. Leállítás: Ctrl+C vagy az ablak bezárása.");
rotate(); setInterval(rotate, 3600000);
if (typeof WebSocket === "undefined") log("figyelmeztetés: ebben a Node-ban nincs WebSocket (Node 22+ kell) – a könyvfigyelés kimarad"); else konyv();
loop(piac, 300000, "piac");
loop(balna, 900000, "bálnák");
setInterval(() => log(`él – könyv ${wsOk ? Math.round((Date.now() - wsOk) / 1000) + " mp-e frissült" : "még nincs adat"}, fal-küszöb ${isFinite(thr) ? thr.toFixed(1) : "–"}, élő falak ${WALL.size}`), 600000);
