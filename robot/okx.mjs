// OKX v5 REST – aláírt kérések a robotnak (Node 18+, függőség nélkül).
// Biztonság (Zsófi szabályai): a kulcs csak „olvasás + kereskedés” lehet – induláskor ellenőrizzük, és ha kivonási (withdraw)
//  jog is van rajta, a robot NEM indul. Kivonási, átutalási végpontot ez a modul nem is ismer.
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

export class OkxError extends Error { constructor(msg, code, data) { super(msg); this.code = code; this.data = data; } }

export class Okx {
  // cred: { key, secret, pass }, demo: true → OKX demó-kereskedés (x-simulated-trading: 1, külön demó-kulcs kell hozzá)
  constructor(cred, { demo = false, name = "" } = {}) { this.cred = cred; this.demo = demo; this.name = name; }
  async req(method, path, body) {
    const ts = new Date().toISOString(), b = body ? JSON.stringify(body) : "";
    const sign = crypto.createHmac("sha256", this.cred.secret).update(ts + method + path + b).digest("base64");
    const h = { "OK-ACCESS-KEY": this.cred.key, "OK-ACCESS-SIGN": sign, "OK-ACCESS-TIMESTAMP": ts, "OK-ACCESS-PASSPHRASE": this.cred.pass, "Content-Type": "application/json" };
    if (this.demo) h["x-simulated-trading"] = "1";
    const r = await fetch(REST + path, { method, headers: h, body: b || undefined });
    const j = await r.json().catch(() => ({ code: String(r.status), msg: r.statusText }));
    if (j.code !== "0") throw new OkxError(`OKX ${method} ${path}: ${j.code} ${j.msg || ""} ${JSON.stringify(j.data || "").slice(0, 300)}`, j.code, j.data);
    return j.data;
  }
  get(path) { return this.req("GET", path); }
  post(path, body) { return this.req("POST", path, body); }

  // a kulcs jogai: "read_only,trade" kell; ha "withdraw" is van benne → hiba (a robot nem indul)
  async checkPerm() {
    const [c] = await this.get("/api/v5/account/config");
    const perm = String(c.perm || "");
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
  fills(instId, begin) { return this.get(`/api/v5/trade/fills?instId=${encodeURIComponent(instId)}&limit=100${begin ? "&begin=" + begin : ""}`); }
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
