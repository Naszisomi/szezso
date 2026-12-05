// CSAK OLVASÓ ellenőrzés a demó-fiókokról (demo-check.cmd): számlamód, a Trading-számla egyenlege és a fedezetként
//  beszámított érték, és hogy van-e Funding-számla a demóban. Semmit nem küld, nem változtat – kizárólag GET kérések.
import readline from "readline";
import { loadKeys, hasKeys } from "./keystore.mjs";
import { Okx, REST } from "./okx.mjs";
import fs from "fs";
import path from "path";
import { DATA_DIR } from "./keystore.mjs";

function ask(q) {
  return new Promise(res => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = s => rl.output.write(/\r|\n/.test(s) ? "\n" : s.startsWith(q) ? q : "•");
    rl.question(q, a => { rl.close(); res(a.trim()); }); });
}
const MODE = { 1: "egyszerű (spot)", 2: "egyvalutás fedezet (futures mode) – csak az elszámolási valuta fedez", 3: "TÖBBVALUTÁS fedezet – a többi coin is fedezet!", 4: "portfólió-fedezet – a többi coin is fedezet!" };
const INST = (() => { try { return JSON.parse(fs.readFileSync(path.join(DATA_DIR, "config.json"), "utf8")).instId; } catch { return null; } })() || "HYPE-USD_UM_XPERP-310523";
const n = x => x == null || x === "" ? "–" : (+x).toLocaleString("hu-HU", { maximumFractionDigits: 2 });

if (!hasKeys()) { console.log("Még nincs elmentett kulcs (keys.enc) – előbb add-demo-key.cmd."); process.exit(1); }
const keys = loadKeys(process.env.SZEZSO_PIN || await ask("PIN: "));
const demo = Object.entries(keys).filter(([k]) => k.endsWith(":demo"));
if (!demo.length) { console.log("Nincs elmentett DEMÓ kulcs – előbb add-demo-key.cmd (Fo, Al1)."); process.exit(1); }
console.log(`OKX: ${REST} (demó)\n`);
// a demóban a valós szerződés azonosítója nem létezik – az azonos családú demó-szerződéssel próbálunk (mint a robot)
let PROBE = INST;
try { const fam = INST.replace(/-\d+$/, ""), l = (await new Okx(demo[0][1], { demo: true }).get("/api/v5/public/instruments?instType=FUTURES")).filter(i => i.state === "live" && (i.instId === INST || i.instId.startsWith(fam + "-")));
  PROBE = (l.find(i => i.instId === INST) || l[0] || {}).instId || INST; if (PROBE !== INST) console.log(`Demó-szerződés a próbához: ${PROBE} (a valós: ${INST})\n`); } catch {}
for (const [name, cred] of demo) {
  const o = new Okx(cred, { demo: true, name });
  console.log(`=== ${name.replace(":demo", "")} ===`);
  try {
    const [c] = await o.get("/api/v5/account/config");
    console.log(`Számlamód: ${c.acctLv} = ${MODE[c.acctLv] || "?"} · pozíciómód: ${c.posMode} · jogok: ${c.perm}`);
    console.log(`Fiók: UID ${c.uid} · ${c.mainUid && c.uid !== c.mainUid ? "ALSZÁMLA (fő: " + c.mainUid + ")" : "FŐSZÁMLA"}`);
  } catch (e) { console.log("Számlamód: HIBA –", e.message); }
  try {
    const [b] = await o.get("/api/v5/account/balance");
    console.log(`Trading-számla: összesen ${n(b.totalEq)} $ · fedezetként beszámított (adjEq): ${b.adjEq ? n(b.adjEq) + " $" : "– (egyvalutás módban nincs)"}`);
    for (const d of (b.details || []).filter(d => +d.eqUsd > 1).sort((x, y) => y.eqUsd - x.eqUsd))
      console.log(`   ${d.ccy.padEnd(6)} ${n(d.eq).padStart(14)}  (~${n(d.eqUsd)} $)`);
  } catch (e) { console.log("Trading-számla: HIBA –", e.message); }
  // fedezet-próba (csak olvasás): mennyit nyithatna most ebből a szerződésből – ha 0, az OKX nem fogadja el a mostani fedezetet
  try {
    const [m] = await o.get(`/api/v5/account/max-avail-size?instId=${encodeURIComponent(PROBE)}&tdMode=cross`);
    const [z] = await o.get(`/api/v5/account/max-size?instId=${encodeURIComponent(PROBE)}&tdMode=cross`);
    const ok = +(m && m.availBuy) > 0 || +(m && m.availSell) > 0;
    console.log(`Fedezet-próba (${PROBE}): nyitható most: long ${n(m && m.availBuy)} / short ${n(m && m.availSell)} (USD) · max kontraktus: ${n(z && z.maxBuy)} / ${n(z && z.maxSell)} → ${ok ? "ELFOGADJA a mostani fedezetet" : "NEM fogad el fedezetet – nincs mivel kötni!"}`);
  } catch (e) { console.log("Fedezet-próba: HIBA –", e.message); }
  try {
    const f = await o.get("/api/v5/asset/balances");
    console.log(`Funding-számla: ${f.length ? f.filter(x => +x.bal > 0).map(x => `${x.ccy} ${n(x.bal)}`).join(", ") || "létezik, üres" : "létezik, üres"} → átvezetés valószínűleg működik`);
  } catch (e) { console.log(`Funding-számla: nem elérhető a demóban (${e.code || ""} ${String(e.message).slice(0, 120)}) → átvezetés NEM fog menni`); }
  console.log("");
}
// milyen HYPE-szerződések vannak a DEMÓBAN (nyilvános terméklista, demó-fejléccel) – ha a robot szerződése nincs köztük
{ const o = new Okx(demo[0][1], { demo: true, name: "lista" });
  console.log(`HYPE-szerződések a demóban (a robot szerződése: ${INST}):`);
  for (const t of ["SWAP", "FUTURES"]) {
    try { const l = (await o.get(`/api/v5/public/instruments?instType=${t}`)).filter(i => /^HYPE-/.test(i.instId));
      console.log(`  ${t}: ` + (l.length ? l.map(i => `${i.instId} (elszámolás ${i.settleCcy}, kontraktus ${i.ctVal} ${i.ctValCcy || ""}, ${i.state})`).join("; ") : "nincs"));
    } catch (e) { console.log(`  ${t}: HIBA – ${e.message}`); }
  }
  console.log(""); }
console.log("Kész – semmit nem változtattam. Küldd el Claude-nak ezt az ablakot (kulcs nincs benne).");
