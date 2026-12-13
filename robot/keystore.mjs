// API-kulcsok tárolása CSAK az eszközön, PIN-nel titkosítva (scrypt + AES-256-GCM).
// A fájl (robot/data/keys.enc) soha nem kerül a repóba (robot/data/ a .gitignore-ban), a felhőbe sem.
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath, pathToFileURL } from "url";

export const DATA_DIR = process.env.SZEZSO_ROBOT_DATA || path.join(path.dirname(fileURLToPath(import.meta.url)), "data");
const FILE = path.join(DATA_DIR, "keys.enc");

const derive = (pin, salt) => crypto.scryptSync(String(pin), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

// (2026-12-13, Zsófi: „nem lehetne inkább eszközhöz kötni?”) eszközhöz kötés: a titkosítás kulcsa a PIN-ből ÉS egy gépspecifikus,
//  véletlen titokból (device.key) készül. A device.key-t Windowson a rendszer DPAPI-ja védi (CurrentUser): csak ugyanaz a Windows-fiók,
//  ugyanazon a gépen tudja kibontani – más gépre másolva a keys.enc a PIN-nel sem nyílik. Más rendszeren (pl. teszt) a DPAPI nincs:
//  ott a device.key védelem nélkül áll (csak a PIN véd) – erről a robot induláskor figyelmeztet. Tartalék gép (laptop): ott külön kell
//  beírni a kulcsot (node robot/keys.mjs add Fő) – a két gép kulcsfájlja egymáson nem nyílik.
const DEVF = path.join(DATA_DIR, "device.key");
export const DPAPI = process.platform === "win32" && !process.env.SZEZSO_NO_DPAPI;
// a titok a szabványos bemeneten megy a PowerShellnek (nem a parancssorban, ahol más folyamatok láthatnák)
const ps = (op, inp) => execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
  `Add-Type -AssemblyName System.Security; $i = [Console]::In.ReadToEnd().Trim(); [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::${op}([Convert]::FromBase64String($i), $null, 'CurrentUser'))`],
  { input: inp, encoding: "utf8", windowsHide: true }).trim();
const protect = buf => DPAPI ? ps("Protect", buf.toString("base64")) : buf.toString("base64");
const unprotect = b64 => Buffer.from(DPAPI ? ps("Unprotect", b64) : b64, "base64");
function devSecret(create) {
  if (fs.existsSync(DEVF)) { const j = JSON.parse(fs.readFileSync(DEVF, "utf8"));
    try { return unprotect(j.d); } catch { throw new Error("Ez a kulcsfájl egy MÁSIK géphez (vagy Windows-fiókhoz) kötött – itt nem nyitható. Ezen a gépen add hozzá újra a kulcsot: node robot/keys.mjs add Fő"); } }
  if (!create) return null; const r = crypto.randomBytes(32);
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 }); fs.writeFileSync(DEVF, JSON.stringify({ v: 1, dpapi: DPAPI, d: protect(r) }), { mode: 0o600 }); return r; }
const derive2 = (pin, salt, dev) => crypto.createHmac("sha256", dev).update(derive(pin, salt)).digest();

export function saveKeys(pin, keys) {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const dev = devSecret(true), salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), k = derive2(pin, salt, dev);
  const c = crypto.createCipheriv("aes-256-gcm", k, iv), enc = Buffer.concat([c.update(JSON.stringify(keys), "utf8"), c.final()]);
  const tmp = FILE + ".uj"; fs.writeFileSync(tmp, JSON.stringify({ v: 2, dev: 1, salt: salt.toString("base64"), iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: enc.toString("base64") }), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}
export function keyFileVersion() { try { return JSON.parse(fs.readFileSync(FILE, "utf8")).v || 1; } catch { return 0; } }
export function deviceBound() { try { return JSON.parse(fs.readFileSync(FILE, "utf8")).v === 2 && DPAPI; } catch { return false; } }
export function hasKeys() { return fs.existsSync(FILE); }
export function loadKeys(pin) {
  if (!fs.existsSync(FILE)) return {};
  const j = JSON.parse(fs.readFileSync(FILE, "utf8")), salt = Buffer.from(j.salt, "base64");
  const k = j.v === 2 ? derive2(pin, salt, devSecret(false) || (() => { throw new Error("Ez a kulcsfájl egy MÁSIK géphez kötött (nincs itt a gép titka) – ezen a gépen add hozzá újra a kulcsot: node robot/keys.mjs add Fő"); })()) : derive(pin, salt);
  const d = crypto.createDecipheriv("aes-256-gcm", k, Buffer.from(j.iv, "base64")); d.setAuthTag(Buffer.from(j.tag, "base64"));
  let keys; try { keys = JSON.parse(Buffer.concat([d.update(Buffer.from(j.data, "base64")), d.final()]).toString("utf8")); }
  catch { throw new Error("Hibás PIN (vagy sérült kulcsfájl, vagy másik géphez kötött)."); }
  // a régi (csak PIN-es, v1) fájl NEM íródik át magától (egy automatikus frissítés utáni visszaállás a régi verzióra ne zárja ki a robotot):
  //  az átírás kézi parancs – node robot/keys.mjs gephez – ami előtte biztonsági másolatot is készít (keys.enc.v1-mentes)
  return keys;
}
