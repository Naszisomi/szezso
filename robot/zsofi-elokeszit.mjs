// ZSÓFI ROBOTJA (2026-12-17, Zsófi: „Nekem egy másik kell, Zsófirobot. 2 külön kereskedés.”) – külön adatmappa (robot\data-zsofi), saját név,
//  saját port (8788), saját hozzáférési kód, induló tőke 34 780,91 USDC + párna 63 764,18 USDC (a 98 545,09 USDC a terv arányaiban).
//   node robot\zsofi-elokeszit.mjs
// (Az eredeti leírás, a Soma-féle éles előkészítésé:) Éles indítás előkészítése (2026-12-13): külön adatmappa az éleshez (robot\data-eles),
//  hogy a demó állapota, naplója és kerete ne keveredjen az éles pénzzel. Átmásolja a géphez kötött kulcsfájlt (benne a Telegram, GitHub,
//  életjel – és a demó-kulcs, ami élesben nem használódik) és a beállításokat; az állapotot és a naplót NEM. A config-ban: mode "live",
//  egy cross számla (Fő), új kezdés. Utána az ÉLES OKX-kulcsot kell hozzáadni (lásd a kiírt lépéseket).
//   node robot\eles-elokeszit.mjs
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
const HERE = path.dirname(fileURLToPath(import.meta.url)), SRC = path.join(HERE, "data"), DST = path.join(HERE, "data-zsofi");
const die = m => { console.log("\nNEM CSINÁLTAM SEMMIT: " + m + "\n"); process.exit(1); };
if (fs.existsSync(path.join(DST, "config.json"))) die(`a ${DST} már létezik (benne config.json) – ha újra kell, előbb nevezd át a mappát.`);
const kf = path.join(SRC, "keys.enc"); if (!fs.existsSync(kf)) die("nincs kulcsfájl a robot\\data mappában.");
if (JSON.parse(fs.readFileSync(kf, "utf8")).v !== 2) die("a kulcsfájl még nincs géphez kötve – előbb: node robot\\keys.mjs gephez");
if (!fs.existsSync(path.join(SRC, "device.key"))) die("hiányzik a robot\\data\\device.key.");
let cfg = {}; try { cfg = JSON.parse(fs.readFileSync(path.join(SRC, "config.json"), "utf8")); } catch { die("a robot\\data\\config.json nem olvasható."); }
const INDULO = 34806.18, PARNA = 63810.51;   // 98 616,69 USDC a terv arányában (35 191 : 64 516)
const out = { ...cfg, robot: "Zsofirobot", mode: "live", oneAccount: "Fő", accounts: { "Fő": INDULO / 2, "Al1": INDULO / 2 }, indulo: INDULO, parna: PARNA, port: 8788, rest: "https://eea.okx.com",
  token: (await import("crypto")).randomBytes(18).toString("base64url"), start: Date.now() };
delete out.autoUpdate; delete out.locked;   // élesben nincs automatikus frissítés (a robot alapból így működik)
fs.mkdirSync(DST, { recursive: true });
for (const f of ["keys.enc", "device.key"]) fs.copyFileSync(path.join(SRC, f), path.join(DST, f));
fs.writeFileSync(path.join(DST, "config.json"), JSON.stringify(out, null, 1));
console.log(`\nKész: ${DST} (Zsófirobot)
 - név: Zsofirobot, port 8788, mód: live, egy cross számla (Fő; virtuálisan Fő + Al1), kezdés: most
 - induló tőke ${INDULO} USDC (méretezés × 23/12), párna ${PARNA} USDC – ha a Trading-egyenleg más, a config.json „parna” mezőjét írd át
 - új hozzáférési kód a Robot fülhöz: ${out.token}
 - átmásolva: kulcsfájl (géphez kötve) + beállítások; az állapot és a napló NEM (az éles tiszta lappal indul)
Következő lépés (ugyanebben a PowerShell-ablakban):
  $env:SZEZSO_ROBOT_DATA = "${DST}"
  node robot\\keys.mjs add Fő        (ZSÓFI Zsofirobot alszámlájának kulcsa: csak Olvasás + Kereskedés, KIVÉTEL SOHA)
  node robot\\keys.mjs check
`);
