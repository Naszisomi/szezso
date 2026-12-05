// Figyelő (2026-12-05): a start-robot.cmd ezt indítja. A PIN-t EGYSZER kéri, csak a memóriában tartja, és ezzel futtatja a robotot
//  (main.mjs). Ha a robot frissítést kér (75-ös kód): letölti (git pull --ff-only) és újraindítja. Ha az új verzió 2 percen belül
//  leáll: VISSZAÁLLÍTJA az előzőre, és azt a verziót kihagyja (javításig nem próbálja újra). Ha a robot magától leáll: 30 mp
//  múlva újraindítja; ha 3× egymás után 2 percen belül leáll, abbahagyja (ott valódi hiba van – ki kell javítani).
//  A Windows újraindítása után továbbra is be kell írni a PIN-t (szándékosan: a kulcsok titkosítva maradnak).
import { spawn, execFileSync } from "child_process";
import readline from "readline";
import path from "path";
import fs from "fs";
import { fileURLToPath } from "url";
import { loadKeys, hasKeys, DATA_DIR } from "./keystore.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, ".."), LOG_F = path.join(DATA_DIR, "log.jsonl");
const say = msg => { console.log(`[figyelő] ${msg}`); try { fs.appendFileSync(LOG_F, JSON.stringify({ t: Date.now(), kind: "figyelő", msg }) + "\n"); } catch {} };
const git = (...a) => execFileSync("git", ["-C", ROOT, ...a], { encoding: "utf8", windowsHide: true }).trim();
function ask(q) {
  return new Promise(res => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = s => rl.output.write(/\r|\n/.test(s) ? "\n" : s.startsWith(q) ? q : "•"); rl.question(q, a => { rl.close(); res(a.trim()); }); });
}

const pin = process.env.SZEZSO_PIN || await ask("PIN: ");
if (hasKeys()) { try { loadKeys(pin); } catch (e) { console.log(e.message); process.exit(1); } }   // rossz PIN-nel ne induljon újra meg újra

const SKIP_F = path.join(DATA_DIR, "update-skip.txt");   // a hibásnak bizonyult verzió – a figyelő újraindítása után is kimarad
let fails = 0, prev = null, skip = (() => { try { return fs.readFileSync(SKIP_F, "utf8").trim(); } catch { return ""; } })();
function start() {
  const t0 = Date.now(); let survived = false;
  const ch = spawn(process.execPath, [path.join(HERE, "main.mjs")], { stdio: "inherit", env: { ...process.env, SZEZSO_PIN: pin, SZEZSO_WATCHER: "1", SZEZSO_SKIP: skip } });
  const okTimer = setTimeout(() => { survived = true; if (prev) { say(`az új verzió rendben fut (${git("rev-parse", "--short", "HEAD")})`); prev = null; } fails = 0; }, 120000);
  ch.on("exit", code => {
    clearTimeout(okTimer);
    if (code === 75) {
      let before = "", after = "";
      try { before = git("rev-parse", "HEAD"); git("pull", "--ff-only", "-q"); after = git("rev-parse", "HEAD"); }
      catch (e) { say("a frissítés letöltése nem sikerült – marad a mostani verzió: " + String(e.message).split("\n")[0]); }
      if (after && after !== before) { prev = before; say(`frissítve: ${before.slice(0, 7)} → ${after.slice(0, 7)} – indítás`); }
      return setTimeout(start, 1000);
    }
    if (!survived && prev) {
      let bad = ""; try { bad = git("rev-parse", "HEAD"); git("reset", "--hard", "-q", prev); } catch (e) { say("VISSZAÁLLÍTÁS SIKERTELEN: " + e.message); }
      say(`az új verzió (${bad.slice(0, 7)}) nem indult el (kód ${code}) – VISSZAÁLLÍTVA erre: ${prev.slice(0, 7)}; ezt a verziót kihagyom, amíg nincs újabb`);
      skip = bad; try { fs.writeFileSync(SKIP_F, bad); } catch {} prev = null; return setTimeout(start, 1000);
    }
    fails = survived ? 1 : fails + 1;
    if (fails >= 3) { say(`a robot háromszor egymás után 2 percen belül leállt (utolsó kód ${code}) – nem indítom újra. Nézd meg a fenti hibát, javítsd, majd indítsd újra a start-robot.cmd-t.`); process.exit(1); }
    say(`a robot leállt (kód ${code}) – újraindítás 30 mp múlva`); setTimeout(start, 30000);
  });
}
say("indulás (a PIN csak a memóriában)");
start();
