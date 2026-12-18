// 1 perces HYPE-gyertyák letöltése az OKX nyilvános adataiból (2026-12-18, Zsófi: „Az egyperces adatokat hol tudjuk leszedni és hogyan?” –
//  a gyertyán belüli jelek méréséhez). Csak NYILVÁNOS piaci adat: OKX-kulcs nem kell és nem is használja. A kész havi fájlokat a gépre
//  (robot\data-1m) és a privát szezso-allapot tárolóba (munka/1m/) is menti – utóbbihoz a robot GitHub-tokenje kell, ezért kéri a PIN-t.
// Indítás: robot\perc-letolt.cmd (Soma gépén), vagy: node robot/perc-letolt.mjs [kezdő dátum, pl. 2024-12-01]
import fs from "fs";
import path from "path";
import readline from "readline";
import { fileURLToPath } from "url";
import { loadKeys, hasKeys } from "./keystore.mjs";
import { GhState } from "./ghstate.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)), OUT = path.join(HERE, "data-1m");
const REST = "https://eea.okx.com", INST = process.argv[3] ? process.argv[3].split(",") : ["HYPE-USD_UM_XPERP-310523", "HYPE-USDT-SWAP"];   // (2026-12-18) 3. paraméter: termékek vesszővel (pl. a BTC-hez)
const FROM = Date.parse((process.argv[2] || "2024-12-01") + "T00:00:00Z");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ask = q => new Promise(res => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  rl._writeToOutput = s => rl.output.write(/\r|\n/.test(s) ? "\n" : s.startsWith(q) ? q : "•"); rl.question(q, a => { rl.close(); res(a.trim()); }); });

let gh = null;
if (hasKeys()) { try { const k = loadKeys(await ask("PIN (a feltöltéshez a GitHubra; üresen hagyva csak a gépre ment): ")); if (k.github) { gh = new GhState(k.github); await gh.check(); } } catch (e) { console.log("GitHub-feltöltés nélkül megy tovább: " + e.message); gh = null; } }

async function get(url) {
  for (let k = 0; k < 8; k++) { try { const r = await fetch(url); const j = await r.json(); if (j.code === "0") return j.data; if (j.code === "50011") { await sleep(2000); continue; } throw new Error(j.code + " " + j.msg); }
    catch (e) { if (k === 7) throw e; await sleep(1500 * (k + 1)); } }
}
for (const inst of INST) {
  const dir = path.join(OUT, inst); fs.mkdirSync(dir, { recursive: true });
  const rows = new Map(); let after = Date.now(), n = 0;
  console.log(`${inst}: letöltés ${new Date(FROM).toISOString().slice(0, 10)}-tól…`);
  while (after > FROM) {
    const d = await get(`${REST}/api/v5/market/history-candles?instId=${inst}&bar=1m&limit=100&after=${after}`);
    if (!d || !d.length) break;
    for (const x of d) if (x[8] === "1" && +x[0] >= FROM) rows.set(+x[0], [+x[0], x[1], x[2], x[3], x[4], x[5]]);
    after = Math.min(...d.map(x => +x[0])); n++;
    if (n % 200 === 0) console.log(`  ${new Date(after).toISOString().slice(0, 16)} (${rows.size} gyertya)`);
    await sleep(120);   // az OKX korlátja: 20 kérés / 2 mp
  }
  const byM = new Map(); for (const r of [...rows.values()].sort((a, b) => a[0] - b[0])) { const m = new Date(r[0]).toISOString().slice(0, 7); if (!byM.has(m)) byM.set(m, []); byM.get(m).push(r.join(",")); }
  for (const [m, L] of byM) { const txt = "t,o,h,l,c,v\n" + L.join("\n") + "\n"; fs.writeFileSync(path.join(dir, m + ".csv"), txt);
    if (gh) { try { await gh.putText(`munka/1m/${inst}/${m}.csv`, txt, `1 perces gyertyák ${inst} ${m}`); } catch (e) { console.log(`  feltöltési hiba ${m}: ${e.message}`); } } }
  console.log(`${inst}: kész – ${rows.size} gyertya, ${byM.size} hónap → ${dir}${gh ? " és a szezso-allapot tároló (munka/1m)" : ""}`);
}
console.log("Kész. Ezt az ablakot be lehet zárni.");
