// Egyszeri Google-belépés a robotnak + próba (Soma gépén: google-login.cmd). Zsófi lép be a SAJÁT Google-fiókjával.
//   node robot/drive-auth.mjs        – belépés a böngészőben, majd próba: látja-e a robot az app „szezso” mappáját,
//                                      és tud-e oda írni (szezso-robot-teszt.json). Csak siker esetén menti az engedélyt.
import http from "http";
import crypto from "crypto";
import readline from "readline";
import { execFile } from "child_process";
import { saveKeys, loadKeys, hasKeys } from "./keystore.mjs";
import { SCOPE, loadClient, Drive } from "./drive.mjs";

function ask(q, hidden = false) {
  return new Promise(res => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) rl._writeToOutput = s => rl.output.write(/\r|\n/.test(s) ? "\n" : s.startsWith(q) ? q : "•");
    rl.question(q, a => { rl.close(); res(a.trim()); }); });
}
const b64u = b => b.toString("base64url");

const client = loadClient();
const pin = process.env.SZEZSO_PIN || await ask("PIN (ugyanaz, mint a robotnál): ", true);
let keys = {};
if (hasKeys()) keys = loadKeys(pin);
else if (!process.env.SZEZSO_PIN) { const p2 = await ask("PIN még egyszer (ez lesz a végleges PIN): ", true); if (p2 !== pin) { console.log("A két PIN nem egyezik."); process.exit(1); } }

// belépés: helyi visszahívás (127.0.0.1) + PKCE
const verifier = b64u(crypto.randomBytes(32)), challenge = b64u(crypto.createHash("sha256").update(verifier).digest()), state = b64u(crypto.randomBytes(12));
const { code, redirect } = await new Promise((res, rej) => {
  const srv = http.createServer((req, rsp) => {
    const u = new URL(req.url, "http://127.0.0.1"); if (u.pathname !== "/") { rsp.statusCode = 404; return rsp.end(); }
    const ok = u.searchParams.get("code") && u.searchParams.get("state") === state;
    rsp.setHeader("Content-Type", "text/html; charset=utf-8");
    rsp.end(ok ? "<h2>Kész – visszatérhetsz a robot ablakához.</h2>" : "<h2>A belépés nem sikerült: " + (u.searchParams.get("error") || "ismeretlen") + "</h2>");
    const port = srv.address().port; srv.close(); ok ? res({ code: u.searchParams.get("code"), redirect: `http://127.0.0.1:${port}` }) : rej(new Error("Belépés megszakítva: " + (u.searchParams.get("error") || "?")));
  }).listen(0, "127.0.0.1", () => {
    const redirect_uri = `http://127.0.0.1:${srv.address().port}`;
    const url = "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({ client_id: client.id, redirect_uri, response_type: "code", scope: SCOPE,
      access_type: "offline", prompt: "consent", code_challenge: challenge, code_challenge_method: "S256", state });
    console.log("\nMegnyitom a Google-belépést a böngészőben. ZSÓFI lépjen be a SAJÁT Google-fiókjával (ahol a szezso mentések vannak).");
    console.log("Ha nem nyílik meg, másold be ezt a címet a böngészőbe:\n" + url + "\n");
    if (process.platform === "win32") execFile("rundll32", ["url.dll,FileProtocolHandler", url], () => {});
  });
  setTimeout(() => { srv.close(); rej(new Error("Lejárt az idő (10 perc) – futtasd újra.")); }, 600000).unref();
});
const tr = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ client_id: client.id, client_secret: client.secret, code, code_verifier: verifier, redirect_uri: redirect, grant_type: "authorization_code" }) });
const tj = await tr.json().catch(() => ({}));
if (!tj.refresh_token) { console.log("Nem kaptam tartós engedélyt:", tr.status, tj.error || "", tj.error_description || ""); process.exit(1); }

const d = new Drive(client, tj.refresh_token);
const email = await d.email().catch(e => "? (" + e.message + ")");
console.log("Belépve:", email);
const folder = await d.findFolder();
if (!folder) {
  console.log("\nA PRÓBA NEM SIKERÜLT: a robot nem látja az app „szezso” mappáját ezen a fiókon.");
  console.log("Vagy nem Zsófi fiókjával történt a belépés, vagy a Google külön kezeli a robotot és az appot. Az engedélyt NEM mentettem. Szólj Claude-nak.");
  process.exit(2);
}
await d.put("szezso-robot-teszt.json", { teszt: true, ido: new Date().toISOString(), uzenet: "A robot tud írni a szezso mappába." });
keys.google = { refresh: tj.refresh_token, email }; saveKeys(pin, keys);
console.log("\nPRÓBA SIKERES: a robot látja a „szezso” mappát, és írt bele egy próbafájlt (szezso-robot-teszt.json).");
console.log("Az engedély elmentve, titkosítva (keys.enc). Szólj Claude-nak, hogy jöhet a következő lépés.");
