// Google Drive a robotnak (2026-12-04): a robot állapotát Zsófi Drive-jára, a „szezso” mappába teszi, hogy az app Papír fülén
//  akkor is látszódjon, amikor Soma gépe ki van kapcsolva. Jogosultság: CSAK drive.file (a szezso alkalmazás saját fájljai –
//  ugyanaz, amit az app is használ). A Google-ügyfél (Desktop app) adatai: robot/data/google-client.json (a Google Cloud
//  konzolból letöltve, nem kerül a repóba); a hosszú lejáratú engedély (refresh token) a keys.enc-ben, PIN-nel titkosítva.
import fs from "fs";
import path from "path";
import { DATA_DIR } from "./keystore.mjs";

export const SCOPE = "https://www.googleapis.com/auth/drive.file";
const API = "https://www.googleapis.com/drive/v3", UP = "https://www.googleapis.com/upload/drive/v3", TOKEN = "https://oauth2.googleapis.com/token";
export const CLIENT_F = path.join(DATA_DIR, "google-client.json");
export const FOLDER_Q = "name='szezso' and mimeType='application/vnd.google-apps.folder' and trashed=false";

export function loadClient() {
  if (!fs.existsSync(CLIENT_F)) throw new Error(`Hiányzik a ${CLIENT_F} (a Google Cloud konzolból letöltött Desktop-ügyfél JSON).`);
  const j = JSON.parse(fs.readFileSync(CLIENT_F, "utf8")), c = j.installed || j.web || j;
  if (!c.client_id || !c.client_secret) throw new Error("A google-client.json-ban nincs client_id / client_secret.");
  return { id: c.client_id, secret: c.client_secret };
}

export class Drive {
  constructor(client, refresh) { this.client = client; this.refresh = refresh; this.token = null; this.exp = 0; this.folder = null; }
  async auth() {
    if (this.token && Date.now() < this.exp) return this.token;
    const r = await fetch(TOKEN, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: this.client.id, client_secret: this.client.secret, refresh_token: this.refresh, grant_type: "refresh_token" }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.access_token) throw new Error(`Google-engedély megújítása sikertelen (${r.status} ${j.error || ""}) – lehet, hogy újra be kell lépni (google-login.cmd).`);
    this.token = j.access_token; this.exp = Date.now() + ((+j.expires_in || 3600) - 60) * 1000; return this.token;
  }
  async api(p, opt = {}, base = API) {
    const r = await fetch(base + p, { ...opt, headers: { Authorization: "Bearer " + await this.auth(), ...(opt.headers || {}) } });
    if (!r.ok) throw new Error(`Drive ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return r.status === 204 ? null : r.json();
  }
  // (2026-12-18, Zsófi: „Mindkettő.”) az app legfrissebb felhős mentése (szezso-mentes-*.json, bármelyik eszközről) – a robot ebből veszi át
  //  a chartra rajzolt nyilakat és az Elemzés kártyákat; csak olvas
  async latestBackup() {
    this.folder = this.folder || await this.findFolder(); if (!this.folder) return null;
    const q = encodeURIComponent(`'${this.folder}' in parents and trashed=false and name contains 'szezso-mentes-'`);
    const l = await this.api(`/files?q=${q}&orderBy=modifiedTime desc&pageSize=1&fields=files(id,name,modifiedTime)`), f = l.files && l.files[0]; if (!f) return null;
    const r = await fetch(`${API}/files/${f.id}?alt=media`, { headers: { Authorization: "Bearer " + await this.auth() } });
    if (!r.ok) throw new Error(`Drive ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return { name: f.name, t: Date.parse(f.modifiedTime), data: await r.json() };
  }
  async email() { const j = await this.api("/about?fields=user(emailAddress)"); return j.user && j.user.emailAddress || "?"; }
  // az app által létrehozott „szezso” mappa – ha a robot látja, akkor az app is látja a robot fájljait (ugyanaz a Google-projekt)
  async findFolder() { const l = await this.api(`/files?q=${encodeURIComponent(FOLDER_Q)}&fields=files(id,name)&spaces=drive`); return (l.files && l.files[0] && l.files[0].id) || null; }
  // egy fájl felülírása név szerint a szezso mappában (ha nincs, létrehozza) – mindig ugyanaz az egy fájl, nem gyűlnek
  async put(name, obj) {
    this.folder = this.folder || await this.findFolder();
    if (!this.folder) throw new Error("Nem látom a „szezso” mappát a Drive-on.");
    const q = encodeURIComponent(`'${this.folder}' in parents and name='${name}' and trashed=false`);
    const l = await this.api(`/files?q=${q}&fields=files(id)`), id = l.files && l.files[0] && l.files[0].id;
    const body = JSON.stringify(obj);
    if (id) return this.api(`/files/${id}?uploadType=media`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body }, UP);
    const b = "szezso" + Date.now(), meta = { name, parents: [this.folder], mimeType: "application/json" };
    const multi = `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${b}--`;
    return this.api(`/files?uploadType=multipart&fields=id`, { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${b}` }, body: multi }, UP);
  }
}
