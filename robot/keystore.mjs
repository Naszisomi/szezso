// API-kulcsok tárolása CSAK az eszközön, PIN-nel titkosítva (scrypt + AES-256-GCM).
// A fájl (robot/data/keys.enc) soha nem kerül a repóba (robot/data/ a .gitignore-ban), a felhőbe sem.
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath, pathToFileURL } from "url";

export const DATA_DIR = process.env.SZEZSO_ROBOT_DATA || path.join(path.dirname(fileURLToPath(import.meta.url)), "data");
const FILE = path.join(DATA_DIR, "keys.enc");

const derive = (pin, salt) => crypto.scryptSync(String(pin), salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

export function saveKeys(pin, keys) {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const salt = crypto.randomBytes(16), iv = crypto.randomBytes(12), k = derive(pin, salt);
  const c = crypto.createCipheriv("aes-256-gcm", k, iv), enc = Buffer.concat([c.update(JSON.stringify(keys), "utf8"), c.final()]);
  fs.writeFileSync(FILE, JSON.stringify({ v: 1, salt: salt.toString("base64"), iv: iv.toString("base64"), tag: c.getAuthTag().toString("base64"), data: enc.toString("base64") }), { mode: 0o600 });
}
export function hasKeys() { return fs.existsSync(FILE); }
export function loadKeys(pin) {
  if (!fs.existsSync(FILE)) return {};
  const j = JSON.parse(fs.readFileSync(FILE, "utf8")), k = derive(pin, Buffer.from(j.salt, "base64"));
  const d = crypto.createDecipheriv("aes-256-gcm", k, Buffer.from(j.iv, "base64")); d.setAuthTag(Buffer.from(j.tag, "base64"));
  try { return JSON.parse(Buffer.concat([d.update(Buffer.from(j.data, "base64")), d.final()]).toString("utf8")); }
  catch { throw new Error("Hibás PIN (vagy sérült kulcsfájl)."); }
}
