// Kulcskezelő parancssor (a tableten, Termuxban). A kulcsot a képernyőn sem írja vissza.
//   node robot/keys.mjs add Fő        – új kulcs egy (al)számlához (éles)
//   node robot/keys.mjs add Fő demo   – demó-kulcs (OKX demó-kereskedés)
//   node robot/keys.mjs list          – a tárolt kulcsok NEVEI (a kulcsot nem mutatja)
//   node robot/keys.mjs del Fő [demo] – törlés
//   node robot/keys.mjs telegram      – értesítés Telegramon (belépés, DCA, zárás, riasztás)
//   node robot/keys.mjs gephez        – a meglévő kulcsfájl géphez kötése (Windows DPAPI + PIN), biztonsági másolattal
//   node robot/keys.mjs elet          – külső életjel-figyelő csöngetési címe (pl. healthchecks.io) – külön csatornán szól, ha a robot elhallgat
//   node robot/keys.mjs github        – privát GitHub-tároló az állapot-tükörhöz (Claude óránkénti figyelése)
//   node robot/keys.mjs check         – minden kulcs jogainak ellenőrzése az OKX-en (kivonási jog esetén figyelmeztet)
import readline from "readline";
import { saveKeys, loadKeys, hasKeys } from "./keystore.mjs";
import { Okx } from "./okx.mjs";

function ask(q, hidden = false) {
  return new Promise(res => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) { rl._writeToOutput = s => { if (/\r|\n/.test(s)) rl.output.write("\n"); else rl.output.write(s.startsWith(q) ? q : "•"); }; }
    rl.question(q, a => { rl.close(); res(a.trim()); });
  });
}
const [cmd, name, mode] = process.argv.slice(2), slot = n => n + (mode === "demo" ? ":demo" : "");

const pin = await ask("PIN: ", true);
let keys = {};
if (hasKeys()) keys = loadKeys(pin);
else if (cmd === "add") { const p2 = await ask("PIN még egyszer: ", true); if (p2 !== pin) { console.log("A két PIN nem egyezik."); process.exit(1); } }

if (cmd === "add" && name) {
  console.log(`Kulcs a(z) ${slot(name)} számlához. Az OKX-en: API → új kulcs, jogok: CSAK „Olvasás” és „Kereskedés” (kivonás SOHA).`);
  const key = await ask("API key: ", true), secret = await ask("Secret key: ", true), pass = await ask("Passphrase: ", true);
  const o = new Okx({ key, secret, pass }, { demo: mode === "demo", name: slot(name) });
  try { const c = await o.checkPerm(); console.log(`Rendben: jogok ${c.perm}, pozíció-mód ${c.posMode}.`); }
  catch (e) { console.log("Nem mentettem: " + e.message); process.exit(1); }
  keys[slot(name)] = { key, secret, pass }; saveKeys(pin, keys); console.log("Elmentve, titkosítva.");
} else if (cmd === "gephez") {
  // (2026-12-13) a meglévő (csak PIN-es) kulcsfájl géphez kötése; előtte biztonsági másolat a régi fájlról (ugyanabban a mappában)
  const { keyFileVersion, DPAPI } = await import("./keystore.mjs"); const fsm = (await import("fs")).default, pth = (await import("path")).default, { DATA_DIR } = await import("./keystore.mjs");
  if (keyFileVersion() === 2) { console.log("A kulcsfájl már géphez kötött."); process.exit(0); }
  if (!DPAPI) console.log("Figyelem: ezen a rendszeren nincs Windows DPAPI – a gép titka védelem nélkül áll, csak a PIN véd.");
  const f = pth.join(DATA_DIR, "keys.enc"); fsm.copyFileSync(f, f + ".v1-mentes");
  saveKeys(pin, keys); const again = loadKeys(pin);
  if (JSON.stringify(again) !== JSON.stringify(keys)) { fsm.copyFileSync(f + ".v1-mentes", f); console.log("HIBA: az ellenőrzés nem egyezett – visszaállítottam a régi fájlt."); process.exit(1); }
  console.log("Kész: a kulcsfájl ehhez a géphez kötve, ellenőrizve. A régi (csak PIN-es) másolat: keys.enc.v1-mentes – ha a robot hibátlanul indul, töröld (az még más gépen is nyitható).");
} else if (cmd === "elet") {
  // (2026-12-13, Zsófi: „a külső lenne jó … nem keveredne a telegramosokkal”) külső életjel-figyelő (pl. healthchecks.io): a robot percenként
  //  „csönget” a megadott címre, ha az utolsó ciklusa 3 percen belül sikeres volt; ha a csöngetés elmarad, a szolgáltatás a SAJÁT csatornáján szól.
  //  A cím titkos (aki ismeri, „élőnek” mutathatná a robotot), ezért itt, a PIN-nel titkosított fájlban van – a config.json-ba és a repóba nem kerül.
  const url = await ask("A figyelő csöngetési címe (https://hc-ping.com/…): ", true);
  if (!/^https:\/\/[\w.-]+\/[\w/-]{8,}$/.test(url)) { console.log("Ez nem tűnik csöngetési címnek (https://…)."); process.exit(1); }
  try { const r = await fetch(url, { method: "POST", body: "próba – a robot beállítása" }); if (!r.ok) throw new Error("válasz: " + r.status); }
  catch (e) { console.log("Nem mentettem – a cím nem érhető el: " + e.message); process.exit(1); }
  keys.elet = { url }; saveKeys(pin, keys); console.log("Elmentve, titkosítva. A figyelőben most egy próbacsöngetésnek kell látszania.");
} else if (cmd === "github") {
  // 2026-12-07: az állapot-tükör privát GitHub-tárolóba (ghstate.mjs) – finomhangolt token, csak ehhez a tárolóhoz, csak Contents írás
  console.log("GitHub-állapot: PRIVÁT tároló + finomhangolt token (Repository access: csak ez a tároló; Permissions: Contents – Read and write).");
  const repo = await ask("Tároló (tulajdonos/név, pl. Naszisomi/szezso-allapot): "), token = await ask("Token: ", true);
  const { GhState } = await import("./ghstate.mjs");
  try { const g = new GhState({ token, repo }); const n = await g.check(); await g.put({ v: 1, t: Date.now(), proba: true }, "próba – a robot beállítása"); console.log(`Rendben: ${n} privát, az írás működik.`); }
  catch (e) { console.log("Nem mentettem: " + e.message); process.exit(1); }
  keys.github = { token, repo }; saveKeys(pin, keys); console.log("Elmentve, titkosítva. A robot a következő indulástól óránként ide írja az állapotot.");
} else if (cmd === "telegram") {
  // 2026-12-08: riasztás Telegramon – @BotFather → /newbot → a kapott token; utána a telefonon írj egy üzenetet (pl. „szia”) az új botnak
  console.log("Telegram-riasztás: 1) Telegramban @BotFather → /newbot → add meg a nevet → kapsz egy tokent. 2) Nyisd meg az új botot, és írj neki egy üzenetet. 3) Utána folytasd itt.");
  const token = await ask("Bot-token: ", true); const { Tg } = await import("./telegram.mjs");
  try { const probe = new Tg({ token, chat: "0" }); const chat = await probe.findChat(); if (!chat) throw new Error("nem találtam üzenetet – előbb írj a botnak a telefonról, aztán futtasd újra");
    const t = new Tg({ token, chat }); await t.send("szezso robot: a Telegram beállítva ✓ – írok belépésnél, DCA-nál, záráskor és riasztáskor (a robot következő indulásától)"); keys.telegram = { token, chat }; saveKeys(pin, keys); console.log("Elmentve, titkosítva. Kaptál egy próbaüzenetet a telefonodra."); }
  catch (e) { console.log("Nem mentettem: " + e.message); process.exit(1); }
} else if (cmd === "del" && name) { delete keys[slot(name)]; saveKeys(pin, keys); console.log("Törölve."); }
else if (cmd === "check") { for (const [n, c] of Object.entries(keys)) { if (n === "google") { console.log("google (Drive-engedély)", c.email || ""); continue; } if (n === "elet") { console.log("elet (külső életjel-figyelő)", c.url ? "beállítva" : "nincs cím"); continue; } if (n === "github") { console.log("github (állapot-tükör)", c.repo); continue; } if (n === "telegram") { console.log("telegram (riasztás)", "chat " + c.chat); continue; } try { const r = await new Okx(c, { demo: /:demo$/.test(n), name: n }).checkPerm(); console.log(n, "OK", r.perm); } catch (e) { console.log(n, "HIBA:", e.message); } } }
else console.log("Tárolt kulcsok:", Object.keys(keys).join(", ") || "(nincs)");
