// OKX v5 REST – aláírt kérések a robotnak (Node 18+, függőség nélkül).
// Biztonság (Zsófi szabályai): a kulcs csak „olvasás + kereskedés” lehet – induláskor ellenőrizzük, és ha kivonási (withdraw)
//  jog is van rajta, a robot NEM indul. Kivonási végpontot ez a modul nem ismer; átvezetést csak a saját alszámlán belül, Fundingból Tradingbe (v4.95, löket).
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { DATA_DIR } from "./keystore.mjs";

// Kulcsos (aláírt) kérések címe a fiók régiója szerint: EU-s (EEA) fióknál (my.okx.com) a kulcs CSAK az eea.okx.com-on érvényes,
//  a www.okx.com „nem létező kulcs” hibát ad. Beállítás: robot/data/config.json → "rest": "https://eea.okx.com"
//  (vagy SZEZSO_OKX_REST környezeti változó). A nyilvános piaci adatok (termékadatok) maradnak a www.okx.com-on – az bevált.
const cfgRest = (() => { try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, "config.json"), "utf8")).rest; } catch { return null; } })();
export const REST = String(process.env.SZEZSO_OKX_REST || cfgRest || "https://www.okx.com").replace(/\/$/, "");
export const PUBLIC_REST = "https://www.okx.com";

export const okxHooks = { onAuth: null };
export class OkxError extends Error { constructor(msg, code, data) { super(msg); this.code = code; this.data = data; } }

// (2026-12-13) író kérések fehérlistája: csak megbízás, módosítás, törlés, feltételes megbízás, áttét és pozíció-mód. Minden más
//  (kivonás, átutalás, kölcsön, earn …) tiltott – élesben akkor is, ha a kulcs engedné. Kivétel: demóban a demo-trim.mjs belső átvezetése.
const POST_OK = new Set(["/api/v5/trade/order", "/api/v5/trade/amend-order", "/api/v5/trade/cancel-order", "/api/v5/trade/order-algo", "/api/v5/trade/cancel-algos",
  "/api/v5/trade/cancel-all-after", "/api/v5/account/set-leverage", "/api/v5/account/set-position-mode"]);
// v4.95 (Zsófi, 2026-12-15 – „ha éjjel kell a tőkeinjekció, és alszom”): az EGYETLEN kivétel élesben a saját alszámlán BELÜLI átvezetés
//  a finanszírozási (Funding, 6) számláról a kereskedésire (Trading, 18) – kivonás nem, másik számlára nem, legfeljebb a config.json „loket” összegéig.
//  Ezt az OKX a „Trade” jog alatt engedi (kivonási jog nem kell). Csak akkor él, ha a robot induláskor bekapcsolja (allowFundToTrade).
function xferOk(o, body) { const b = body || {}, keys = Object.keys(b).sort().join(",");
  return !!o.f2t && keys === "amt,ccy,from,to,type" && b.from === "6" && b.to === "18" && b.type === "0" && b.ccy === o.f2t.ccy && +b.amt > 0 && +b.amt <= o.f2t.max + 1e-9; }
function guardPost(o, path, body) {
  if (path === "/api/v5/asset/transfer" && !o.demo) { if (!xferOk(o, body)) throw new OkxError(`TILTOTT átvezetés (${JSON.stringify(body)}) – csak Funding → Trading, a saját alszámlán belül, a löket összegéig`, "GUARD"); return; }
  if (!POST_OK.has(path) && !(o.demo && path === "/api/v5/asset/transfer")) throw new OkxError(`TILTOTT kérés (${path}) – a robot csak kereskedhet`, "GUARD");
  if (!o.lock) return; const L = Array.isArray(body) ? body : [body || {}];
  for (const x of L) if (x && x.instId !== undefined && !o.lock.has(x.instId)) throw new OkxError(`TILTOTT termék (${x.instId}) – a robot csak ezzel kereskedhet: ${[...o.lock].join(", ")}`, "GUARD");
  if (path === "/api/v5/trade/order" || path === "/api/v5/trade/order-algo" || path === "/api/v5/account/set-leverage") for (const x of L) if (!x || x.instId === undefined) throw new OkxError(`TILTOTT kérés (${path} termék nélkül)`, "GUARD");
}

export class Okx {
  // cred: { key, secret, pass }, demo: true → OKX demó-kereskedés (x-simulated-trading: 1, külön demó-kulcs kell hozzá)
  constructor(cred, { demo = false, name = "" } = {}) { this.cred = cred; this.demo = demo; this.name = name; this.lock = null; }
  // (2026-12-13, Zsófi: „csak hypeusdc-vel kereskedhessen”) termékzár: induláskor a robot ide írja az egyetlen kereskedett terméket;
  //  ezután MINDEN író (POST) kérés, amelyben más instId van, kivételt dob – a tőzsdéhez el sem jut. (Az OKX-kulcs termékre nem korlátozható.)
  lockInst(ids) { this.lock = new Set(ids); }
  // v4.95: a Funding → Trading átvezetés engedélyezése (egyszer, induláskor) – ccy: a fedezet pénzneme, max: egy átvezetés legnagyobb összege
  allowFundToTrade(ccy, max) { this.f2t = { ccy: String(ccy), max: +max }; }
  fundingBal(ccy) { return this.get(`/api/v5/asset/balances?ccy=${encodeURIComponent(ccy)}`); }
  fundToTrade(ccy, amt) { return this.post("/api/v5/asset/transfer", { amt: String(amt), ccy: String(ccy), from: "6", to: "18", type: "0" }); }
  async req(method, path, body) {
    if (method !== "GET") guardPost(this, path, body);
    const ts = new Date().toISOString(), b = body ? JSON.stringify(body) : "";
    const sign = crypto.createHmac("sha256", this.cred.secret).update(ts + method + path + b).digest("base64");
    const h = { "OK-ACCESS-KEY": this.cred.key, "OK-ACCESS-SIGN": sign, "OK-ACCESS-TIMESTAMP": ts, "OK-ACCESS-PASSPHRASE": this.cred.pass, "Content-Type": "application/json" };
    if (this.demo) h["x-simulated-trading"] = "1";
    const r = await fetch(REST + path, { method, headers: h, body: b || undefined });
    const j = await r.json().catch(() => ({ code: String(r.status), msg: r.statusText }));
    // (2026-12-13) az OKX az API-kulcsot utasította el (501xx: kulcs, aláírás, jog, IP-cím) – a robot riaszt (main.mjs: okxHooks.onAuth)
    if (j.code !== "0" && (/^501\d\d$/.test(String(j.code)) || r.status === 401) && path !== "/api/v5/asset/transfer" && okxHooks.onAuth) { try { okxHooks.onAuth(this.name, j.code, j.msg || r.statusText || ""); } catch {} }
    if (j.code !== "0") throw new OkxError(`OKX ${method} ${path}: ${j.code} ${j.msg || ""} ${JSON.stringify(j.data || "").slice(0, 300)}`, j.code, j.data);
    return j.data;
  }
  get(path) { return this.req("GET", path); }
  post(path, body) { return this.req("POST", path, body); }

  // a kulcs jogai: "read_only,trade" kell; ha "withdraw" is van benne → hiba (a robot nem indul)
  async checkPerm() {
    const [c] = await this.get("/api/v5/account/config");
    const perm = String(c.perm || "");
    // (2026-12-13) élesben CSAK „read_only” és „trade” lehet a kulcson – minden más jog (withdraw, transfer, loan, earn …) esetén a robot nem indul
    if (!this.demo) { const bad = perm.split(/[,\s]+/).filter(x => x && !/^(read_only|trade)$/i.test(x)); if (bad.length) throw new OkxError(`A(z) ${this.name} kulcsán a kereskedésen túli jog is van (${bad.join(", ")}) – élesben a robot ezzel nem indul. Kapcsold ki a kulcson (csak Olvasás + Kereskedés maradjon).`, "PERM"); }
    if (/withdraw/i.test(perm)) throw new OkxError(`A(z) ${this.name} kulcsán KIVONÁSI jog is van – a robot ezzel nem indul. Hozz létre új kulcsot csak „olvasás + kereskedés” joggal.`, "PERM");
    if (!/trade/i.test(perm)) throw new OkxError(`A(z) ${this.name} kulcsán nincs kereskedési jog (${perm}).`, "PERM");
    return { perm, posMode: c.posMode, acctLv: c.acctLv, uid: c.uid, mainUid: c.mainUid };
  }
  balance() { return this.get("/api/v5/account/balance"); }
  // (2026-12-05) pénzmozgás: a kereskedési számla átvezetései (type=1: be a fundingból/alszámláról, ki oda) – csak olvasás
  bills(begin) { return this.get(`/api/v5/account/bills?type=1&limit=100${begin ? "&begin=" + begin : ""}`); }
  // (2026-12-11, Zsófi: „naplózhatná, csak számomra is érthetően”) a teljes számlakivonat (minden tétel: kereskedés, díj, funding, átvezetés…) – csak olvasás
  billsAll(begin, after) { return this.get(`/api/v5/account/bills?limit=100${begin ? "&begin=" + begin : ""}${after ? "&after=" + after : ""}`); }
  positions(instId) { return this.get(`/api/v5/account/positions?instId=${encodeURIComponent(instId)}`); }
  // (2026-12-05) lezárt pozíciók (eredmény-összesítőhöz, csak olvasás); after = ennél RÉGEBBI frissítésű sorok (lapozás)
  posHistory(instId, after) { return this.get(`/api/v5/account/positions-history?instId=${encodeURIComponent(instId)}&limit=100${after ? "&after=" + after : ""}`); }
  // (2026-12-10, Zsófi) kitöltések a tényleges árral és díjjal (utolsó 3 nap; csak olvasás); begin = ennél ÚJABBAK (ms)
  fills(instId, begin, after) { return this.get(`/api/v5/trade/fills?instId=${encodeURIComponent(instId)}&limit=100${begin ? "&begin=" + begin : ""}${after ? "&after=" + after : ""}`); }
  pending(instId) { return this.get(`/api/v5/trade/orders-pending?instId=${encodeURIComponent(instId)}`); }
  algoPending(instId) { return this.get(`/api/v5/trade/orders-algo-pending?ordType=conditional&instId=${encodeURIComponent(instId)}`); }
  setPosMode(mode = "long_short_mode") { return this.post("/api/v5/account/set-position-mode", { posMode: mode }); }
  setLeverage(instId, lever, posSide) { return this.post("/api/v5/account/set-leverage", { instId, lever: String(lever), mgnMode: "cross", ...(posSide ? { posSide } : {}) }); }
  order(o) { return this.post("/api/v5/trade/order", o); }
  amend(o) { return this.post("/api/v5/trade/amend-order", o); }
  cancel(instId, clOrdId) { return this.post("/api/v5/trade/cancel-order", { instId, clOrdId }); }
  algo(o) { return this.post("/api/v5/trade/order-algo", o); }
  cancelAlgo(list) { return this.post("/api/v5/trade/cancel-algos", list); }
  // „halott ember kapcsoló”: ha a robot ennyi másodpercig nem újítja meg, az OKX minden (sima) függő megbízást töröl
  cancelAllAfter(sec) { return this.post("/api/v5/trade/cancel-all-after", { timeOut: String(sec) }); }
}

// nyilvános adatok (kulcs nélkül)
export async function pub(path) {
  const r = await fetch(PUBLIC_REST + path); const j = await r.json();
  if (j.code !== "0") throw new OkxError(`OKX ${path}: ${j.code} ${j.msg}`, j.code); return j.data;
}
export async function instrument(instId) {
  for (const t of ["FUTURES", "SWAP"]) { const d = await pub(`/api/v5/public/instruments?instType=${t}&instId=${encodeURIComponent(instId)}`).catch(() => []); if (d && d.length) return d[0]; }
  throw new OkxError("Ismeretlen termék: " + instId, "INST");
}
