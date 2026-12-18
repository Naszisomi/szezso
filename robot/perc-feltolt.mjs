// A már letöltött 1 perces gyertyák (robot\data-1m) feltöltése a privát szezso-allapot tárolóba (munka/1m/) – újratöltés nélkül
// (2026-12-18: a HYPE-USDT-SWAP része nem ért fel, az ablak bezárult). A hónapokat egyenként tölti fel, és mindent a data-1m\feltoltes.log-ba is ír.
import fs from "fs";
import path from "path";
import readline from "readline";
import { fileURLToPath } from "url";
import { loadKeys } from "./keystore.mjs";
import { GhState } from "./ghstate.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url)), OUT = path.join(HERE, "data-1m"), LOG = path.join(OUT, "feltoltes.log");
const say = m => { console.log(m); try { fs.appendFileSync(LOG, new Date().toISOString() + " " + m + "\n"); } catch {} };
const ask = q => new Promise(res => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  rl._writeToOutput = s => rl.output.write(/\r|\n/.test(s) ? "\n" : s.startsWith(q) ? q : "•"); rl.question(q, a => { rl.close(); res(a.trim()); }); });
try {
  const k = loadKeys(await ask("PIN: ")); if (!k.github) throw new Error("nincs GitHub-beállítás a kulcsfájlban");
  const gh = new GhState(k.github); await gh.check();
  const insts = fs.readdirSync(OUT).filter(n => fs.statSync(path.join(OUT, n)).isDirectory());
  for (const inst of insts) for (const f of fs.readdirSync(path.join(OUT, inst)).filter(n => n.endsWith(".csv")).sort()) {
    const txt = fs.readFileSync(path.join(OUT, inst, f), "utf8");
    for (let k2 = 0; k2 < 3; k2++) { try { await gh.putText(`munka/1m/${inst}/${f}`, txt, `1 perces gyertyák ${inst} ${f}`); say(`feltöltve: ${inst}/${f}`); break; }
      catch (e) { say(`hiba (${k2 + 1}. próba): ${inst}/${f}: ${e.message}`); await new Promise(r => setTimeout(r, 3000)); } } }
  say("KÉSZ – minden fájl feltöltve (a hibás sorokat lásd fent).");
} catch (e) { say("HIBA: " + e.message); }
await ask("Nyomj Entert a bezáráshoz… ");
