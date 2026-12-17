// Felhőszinkron – Google Drive (2026-12-01)
// A mentés feltöltődik a bejelentkezett Google-fiók Drive-jára, egy látható „szezso” mappába: a beállítások/rajzok/napló
// eszközönként naponta egy fájlba (a legutóbbi 7 nap marad meg), az order flow felvétel naponként külön fájlba
// (az megmarad – nagy, ezért nem töltjük fel újra és újra; a mai nap óránként frissül). Jogosultság: drive.file – a rendszer
// csak a saját maga által létrehozott fájlokat látja, a Drive többi részéhez nem fér hozzá.
// Mikor: belépés után azonnal, 15 percenként (ha változott valami), 2 perccel egy rajz változása után, és amikor az
// app a háttérbe kerül. Induláskor megnézi, van-e másik eszközről frissebb mentés – ha igen, felajánlja a betöltést
// (összefésül: rajzok azonosító szerint, order flow idő szerint, a többi beállítás a mentésből).
// API-kulcs, jelszó soha nem kerül fel (lásd backup.js – a szezso.cloud./okx./secret. kulcsok kimaradnak).
import { getPref, setPref } from "./store.js";
import { makeBackup, restore, orderflowDay, orderflowFirst } from "./backup.js";

export const CLIENT_ID = "502474100433-0kt5v13qn5piv4l1dj8uofl9mqcs1bm7.apps.googleusercontent.com";
const SCOPE = "https://www.googleapis.com/auth/drive.file", API = "https://www.googleapis.com/drive/v3", UP = "https://www.googleapis.com/upload/drive/v3";
const KEEP_DAYS = 7, EVERY = 15 * 60000, AFTER_DRAW = 2 * 60000;

const st = { token: null, exp: 0, email: getPref("cloud.email", ""), busy: false, msg: "", last: +getPref("cloud.last", 0), offer: null, files: [], err: "" };
let tokenClient = null, gisP = null, dirty = true, drawTimer = null, listeners = new Set(), pendingResolve = null;

export const cloudState = () => ({ ...st, on: !!getPref("cloud.on", false), signedIn: !!st.token && Date.now() < st.exp });
export const onCloud = f => { listeners.add(f); return () => listeners.delete(f); };
const emit = () => { for (const f of listeners) try { f(cloudState()); } catch {} };
const device = () => { let d = getPref("cloud.device", ""); if (!d) { d = Math.random().toString(36).slice(2, 8); setPref("cloud.device", d); } return d; };
const devName = () => /iPad|Tablet|SM-T|Tab/i.test(navigator.userAgent) ? "tablet" : /Mobi|Android|iPhone/i.test(navigator.userAgent) ? "telefon" : "gép";

function loadGis() {
  if (gisP) return gisP;
  gisP = new Promise((res, rej) => {
    if (globalThis.google && google.accounts && google.accounts.oauth2) return res();
    const s = document.createElement("script"); s.src = "https://accounts.google.com/gsi/client"; s.async = true;
    s.onload = () => res(); s.onerror = () => { gisP = null; rej(new Error("A Google belépés nem töltődött be (nincs internet?)")); };
    document.head.appendChild(s);
  });
  return gisP;
}

// belépés: a gombnyomásból hívd (a böngésző csak felhasználói műveletre enged felugró ablakot)
export async function signIn() {
  await loadGis();
  if (!tokenClient) tokenClient = google.accounts.oauth2.initTokenClient({ client_id: CLIENT_ID, scope: SCOPE, callback: () => {} });
  return new Promise((res, rej) => {
    tokenClient.callback = r => {
      if (r.error) { st.err = "Belépés sikertelen: " + r.error; emit(); return rej(new Error(st.err)); }
      st.token = r.access_token; st.exp = Date.now() + (+r.expires_in || 3600) * 1000 - 60000; st.err = "";
      setPref("cloud.on", true); emit(); res();
      whoAmI().then(() => syncNow(true)).catch(e => { st.err = e.message; emit(); });
    };
    tokenClient.error_callback = e => { st.err = "Belépés megszakadt" + (e && e.type ? ` (${e.type})` : ""); emit(); rej(new Error(st.err)); };
    tokenClient.requestAccessToken({ prompt: st.email ? "" : "consent", login_hint: st.email || undefined });
  });
}
export function signOut() {
  if (st.token && globalThis.google && google.accounts) try { google.accounts.oauth2.revoke(st.token, () => {}); } catch {}
  st.token = null; st.exp = 0; setPref("cloud.on", false); st.msg = "Kijelentkezve – a felhőszinkron ki van kapcsolva"; emit();
}

async function api(path, opt = {}, base = API) {
  if (!st.token || Date.now() >= st.exp) { st.token = null; emit(); throw new Error("A Google belépés lejárt – nyomd meg a „☁ Belépés” gombot"); }
  const r = await fetch(base + path, { ...opt, headers: { Authorization: "Bearer " + st.token, ...(opt.headers || {}) } });
  if (r.status === 401) { st.token = null; emit(); throw new Error("A Google belépés lejárt – nyomd meg a „☁ Belépés” gombot"); }
  if (!r.ok) throw new Error(`Drive hiba ${r.status}: ${(await r.text()).slice(0, 160)}`);
  return r.status === 204 ? null : r.json();
}
async function whoAmI() { const j = await api("/about?fields=user(emailAddress)"); st.email = j.user && j.user.emailAddress || ""; setPref("cloud.email", st.email); emit(); }

async function folderId() {
  const c = getPref("cloud.folder", "");
  if (c) { try { const f = await api(`/files/${c}?fields=id,trashed`); if (f && !f.trashed) return c; } catch {} }
  const q = encodeURIComponent("name='szezso' and mimeType='application/vnd.google-apps.folder' and trashed=false");
  const l = await api(`/files?q=${q}&fields=files(id)&spaces=drive`);
  let id = l.files && l.files[0] && l.files[0].id;
  if (!id) id = (await api("/files?fields=id", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "szezso", mimeType: "application/vnd.google-apps.folder" }) })).id;
  setPref("cloud.folder", id); return id;
}
async function listFiles(fid) {
  const q = encodeURIComponent(`'${fid}' in parents and trashed=false and name contains 'szezso-mentes-'`);
  const l = await api(`/files?q=${q}&orderBy=modifiedTime desc&pageSize=100&fields=files(id,name,modifiedTime,size,appProperties)`);
  return (l.files || []).map(f => ({ ...f, t: Date.parse(f.modifiedTime), day: (f.name.match(/(\d{4}-\d{2}-\d{2})/) || [])[1] || "", dev: f.appProperties && f.appProperties.device || "", devName: f.appProperties && f.appProperties.devName || "" }));
}
async function listOf(fid) {
  const q = encodeURIComponent(`'${fid}' in parents and trashed=false and name contains 'szezso-of-'`), out = [];
  let tok = ""; do { const l = await api(`/files?q=${q}&pageSize=200&fields=nextPageToken,files(id,name)${tok ? "&pageToken=" + tok : ""}`); out.push(...(l.files || [])); tok = l.nextPageToken || ""; } while (tok);
  return out;
}
const today = () => { const d = new Date(), z = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };

// order flow: napi fájlok; a lezárt napok egyszer, a mai nap legfeljebb óránként
async function uploadOf(fid, files) {
  const D = 86400000, now = Date.now(), t0 = Math.floor(now / D) * D;
  let from = +getPref("cloud.ofDone", 0);   // az első még fel nem töltött lezárt nap
  if (!from) { const f0 = await orderflowFirst(); if (!isFinite(f0)) return; from = Math.floor(f0 / D) * D; }
  const z = n => String(n).padStart(2, "0"), dn = t => { const d = new Date(t); return `${d.getUTCFullYear()}-${z(d.getUTCMonth() + 1)}-${z(d.getUTCDate())}`; };
  const put = async day => { const of = await orderflowDay(day); if (!Object.keys(of).length) return;
    const name = `szezso-of-${dn(day)}-${device()}.json`, ex = files.find(f => f.name === name), body = JSON.stringify({ app: "szezso", kind: "backup", v: 1, ls: {}, orderflow: of });
    const meta = { name, mimeType: "application/json", appProperties: { device: device(), devName: devName(), savedAt: String(Date.now()), of: "1" } };
    if (ex) await api(`/files/${ex.id}?uploadType=multipart&fields=id`, mp(meta, body, "PATCH"), UP); else await api(`/files?uploadType=multipart&fields=id`, mp({ ...meta, parents: [fid] }, body, "POST"), UP); };
  for (let d = from; d < t0; d += D) { await put(d); setPref("cloud.ofDone", d + D); }
  if (now - +getPref("cloud.ofToday", 0) >= 3600000) { await put(t0); setPref("cloud.ofToday", now); }
}

async function upload(fid, files) {
  const body = JSON.stringify(await makeBackup({ of: false })), name = `szezso-mentes-${today()}-${devName()}-${device()}.json`, ex = files.find(f => f.name === name);
  const meta = { name, mimeType: "application/json", appProperties: { device: device(), devName: devName(), savedAt: String(Date.now()) } };
  if (ex) await api(`/files/${ex.id}?uploadType=multipart&fields=id`, mp(meta, body, "PATCH"), UP);
  else await api(`/files?uploadType=multipart&fields=id`, mp({ ...meta, parents: [fid] }, body, "POST"), UP);
  st.last = Date.now(); setPref("cloud.last", st.last); dirty = false;
}
function mp(meta, body, method) {
  const b = "szezso" + Math.random().toString(36).slice(2);
  const m = JSON.parse(JSON.stringify(meta));
  return { method, headers: { "Content-Type": `multipart/related; boundary=${b}` },
    body: `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(m)}\r\n--${b}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${b}--` };
}
// a legutóbbi 7 nap marad meg (minden eszközé), a régebbiek törlődnek
async function prune(files) {
  const days = [...new Set(files.map(f => f.day).filter(Boolean))].sort().reverse(), keep = new Set(days.slice(0, KEEP_DAYS));
  for (const f of files) if (f.day && !keep.has(f.day)) await api(`/files/${f.id}`, { method: "DELETE" }).catch(() => {});
}

// szinkron: előbb megnézi a másik eszköz frissebb mentését (felajánlja), aztán feltölti a sajátot, ha változott
export async function syncNow(force = false) {
  if (st.busy || !getPref("cloud.on", false)) return;
  if (!st.token || Date.now() >= st.exp) { st.msg = "A Google belépés lejárt – a „☁ Belépés” gombbal folytatódik a szinkron"; emit(); return; }
  st.busy = true; st.msg = "Szinkron…"; emit();
  try {
    const fid = await folderId(); let files = await listFiles(fid);
    const seen = +getPref("cloud.seen", 0), other = files.find(f => f.dev && f.dev !== device() && f.t > seen);   // amíg be nem töltöd vagy el nem utasítod, megmarad
    st.offer = other || null;
    if (force || dirty) { await upload(fid, files); files = await listFiles(fid); }
    await uploadOf(fid, await listOf(fid)).catch(e => console.warn("[szezso] order flow feltöltés:", e));
    await prune(files); st.files = files.filter(f => !!f.day).slice(0, 30);
    st.msg = `Szinkronizálva ${new Date(st.last || Date.now()).toLocaleTimeString("hu-HU", { hour: "2-digit", minute: "2-digit" })}`; st.err = "";
  } catch (e) { st.err = e.message; st.msg = ""; }
  st.busy = false; emit();
}

// egy felhőben lévő mentés betöltése (összefésül, utána újratölt)
export async function loadFromCloud(id) {
  const r = await fetch(`${API}/files/${id}?alt=media`, { headers: { Authorization: "Bearer " + st.token } });
  if (!r.ok) throw new Error("A mentés letöltése nem sikerült (" + r.status + ")");
  const sum = await restore(await r.json());
  // az order flow napi fájljai (minden eszközé) – összefésülve, a már meglévő napok is biztonságosan
  try { const fid = await folderId(), ofs = await listOf(fid);
    for (const f of ofs) { const rr = await fetch(`${API}/files/${f.id}?alt=media`, { headers: { Authorization: "Bearer " + st.token } }); if (!rr.ok) continue;
      const s2 = await restore(await rr.json()); sum.orderflow += s2.orderflow; } } catch (e) { console.warn("[szezso] order flow betöltés:", e); }
  setPref("cloud.seen", Date.now()); st.offer = null; emit();
  return sum;
}
export function dismissOffer() { if (st.offer) setPref("cloud.seen", st.offer.t); st.offer = null; emit(); }

// a robot állapota (2026-12-04): Soma gépén futó robot minden ciklus után felülírja a szezso mappában a
//  „szezso-robot-allapot.json”-t (külön névvel, a mentés-betöltés nem keveri össze). Itt csak OLVASSUK – a Papír fül
//  „Robot (Soma gépe)” része mutatja; a papírszámlához és a mentésekhez nem nyúl. Legfeljebb percenként kérdezi le.
let robotAt = 0;
export async function refreshRobot(force = false) {
  if (!st.token || Date.now() >= st.exp || st.robotBusy) return;
  if (!force && Date.now() - robotAt < 60000) return;
  robotAt = Date.now(); st.robotBusy = true;
  try {
    const fid = await folderId();
    // (2026-12-17) két robot: Soma robotja (régi név) és a Zsófirobot (saját névvel) – mindkettő Zsófi Drive-jára ír
    for (const [k, nm] of [["robot", "szezso-robot-allapot.json"], ["robot2", "szezso-robot-allapot-Zsofirobot.json"]]) {
      try { const q = encodeURIComponent(`'${fid}' in parents and trashed=false and name='${nm}'`);
        const l = await api(`/files?q=${q}&fields=files(id,modifiedTime)`), f = l.files && l.files[0];
        if (!f) st[k] = { none: true, at: Date.now() };
        else { const r = await fetch(`${API}/files/${f.id}?alt=media`, { headers: { Authorization: "Bearer " + st.token } });
          if (!r.ok) throw new Error("letöltés " + r.status); st[k] = { data: await r.json(), mod: Date.parse(f.modifiedTime), at: Date.now() }; } }
      catch (e) { st[k] = { ...(st[k] || {}), err: e.message, at: Date.now() }; } }
  } catch (e) { st.robot = { ...(st.robot || {}), err: e.message, at: Date.now() }; }
  st.robotBusy = false; emit();
}

// indítás: ha korábban be volt kapcsolva, a belépéshez gombnyomás kell (a böngésző felugró-ablak szabálya miatt) –
// addig a változásokat jelöli, és belépés után azonnal feltölt
export function startCloud() {
  if (typeof window === "undefined") return;
  const markDirty = k => { if (typeof k === "string" && k.startsWith("szezso.") && !k.startsWith("szezso.cloud.")) { dirty = true;
    if (k.startsWith("szezso.draw.")) { clearTimeout(drawTimer); drawTimer = setTimeout(() => syncNow(), AFTER_DRAW); } } };
  const orig = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) { const r = orig.call(this, k, v); if (this === localStorage) markDirty(k); return r; };
  setInterval(() => { if (dirty) syncNow(); }, EVERY);
  setInterval(() => refreshRobot(), 2 * 60000);
  // ha lejárt a belépés (óránként) és van feltöltendő változás: a következő koppintáskor csendben újra belép
  let lastTry = 0;
  document.addEventListener("pointerdown", () => {
    if (!getPref("cloud.on", false) || !st.email || (st.token && Date.now() < st.exp) || !dirty || Date.now() - lastTry < 10 * 60000) return;
    lastTry = Date.now(); signIn().catch(() => {});
  }, true);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && dirty) syncNow(); });
  if (getPref("cloud.on", false)) { st.msg = "A felhőszinkron be van kapcsolva – nyomd meg a „☁ Belépés” gombot"; loadGis().catch(() => {}); }
}
