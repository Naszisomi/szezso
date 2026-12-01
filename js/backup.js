// Teljes mentés és visszatöltés eszközönként: minden „szezso.” beállítás a böngészőből (rajzok, napi tervek, papírnapló,
// egyenlegek, átpakolások, rétegek…) + az order flow felvétel (IndexedDB). A gyertyákat nem menti – azok újra letöltődnek.
// Automatikus mentés: naponta egyszer (az app első megnyitásakor) letölt egy mentésfájlt, ha be van kapcsolva.
// Visszatöltés: a rajzokat azonosító szerint összefésüli (a meglévők megmaradnak), az order flow-t idő szerint,
// minden mást a mentésből vesz át; utána újratölti az oldalt. A régi „Adat export (teszthez)” fájlt is elfogadja.
import { loadCandles, saveCandles, getPref, setPref } from "./store.js";

// eszközhöz kötött vagy titkos kulcsok: nem kerülnek mentésbe, és visszatöltéskor sem íródnak felül (felhő-azonosító, API-kulcs)
const PRIVATE = /^szezso\.(cloud|okx|secret|apikey)\./;

const OF_IDS = ["HYPE-USD_UM_XPERP-310523", "HYPE-USDT-SWAP", "BTC-USD_UM_XPERP-310404"];

export async function makeBackup({ of: withOf = true } = {}) {
  const ls = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith("szezso.") && !PRIVATE.test(k)) ls[k] = localStorage.getItem(k); }
  if (globalThis.szezsoFlow) globalThis.szezsoFlow.flush();
  const of = {}; if (withOf) for (const id of OF_IDS) { const a = await loadCandles("OF:" + id, "5m"); if (a && a.length) of[id] = a; }
  return { app: "szezso", kind: "backup", v: 1, exported: new Date().toISOString(), device: navigator.userAgent, ls, orderflow: of };
}

function save(out, name) {
  const blob = new Blob([JSON.stringify(out)], { type: "application/json" }), a = document.createElement("a"), d = new Date(), z = n => String(n).padStart(2, "0");
  a.href = URL.createObjectURL(blob);
  a.download = `${name}-${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}-${z(d.getMinutes())}.json`;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
// az order flow egy napja (UTC nap kezdete ms) – a felhőszinkron naponként külön fájlba tölti
export async function orderflowDay(day0) {
  if (globalThis.szezsoFlow) globalThis.szezsoFlow.flush();
  const of = {}; for (const id of OF_IDS) { const a = (await loadCandles("OF:" + id, "5m")) || [], d = a.filter(x => x.t >= day0 && x.t < day0 + 86400000); if (d.length) of[id] = d; }
  return of;
}
export async function orderflowFirst() { let m = Infinity; for (const id of OF_IDS) { const a = await loadCandles("OF:" + id, "5m"); if (a && a.length) m = Math.min(m, a[0].t); } return m; }
export async function downloadBackup() { save(await makeBackup(), "szezso-mentes"); setPref("backup.last", Date.now()); }

const mergeById = (a, b) => { const m = new Map((a || []).map(x => [x.id, x])); for (const x of b || []) if (!m.has(x.id)) m.set(x.id, x); return [...m.values()]; };
const mergeByT = (a, b) => { const m = new Map((a || []).map(x => [x.t, x])); for (const x of b || []) if (!m.has(x.t) || (x.n || 0) > (m.get(x.t).n || 0)) m.set(x.t, x); return [...m.values()].sort((p, q) => p.t - q.t); };

// visszaad egy rövid összefoglalót arról, mi töltődött vissza
export async function restore(j) {
  const sum = { rajz: 0, beallitas: 0, orderflow: 0 };
  if (j && j.kind === "backup" && j.ls) {
    for (const [k, v] of Object.entries(j.ls)) {
      if (PRIVATE.test(k)) continue;
      if (k.startsWith("szezso.draw.") && k !== "szezso.draw.fin") {
        let cur = []; try { cur = JSON.parse(localStorage.getItem(k) || "[]"); } catch {}
        let inc = []; try { inc = JSON.parse(v); } catch {}
        if (Array.isArray(cur) && Array.isArray(inc)) { const m = mergeById(cur, inc); sum.rajz += m.length - cur.length; localStorage.setItem(k, JSON.stringify(m)); continue; }
      }
      localStorage.setItem(k, v); sum.beallitas++;
    }
    for (const [id, arr] of Object.entries(j.orderflow || {})) { const cur = await loadCandles("OF:" + id, "5m"), m = mergeByT(cur, arr); sum.orderflow += m.length - cur.length; await saveCandles("OF:" + id, "5m", m); }
    return sum;
  }
  // régi „Adat export (teszthez)”: rajzok, napi tervek, napló, egyenlegek
  if (j && j.app === "szezso" && j.instruments) {
    for (const [key, I] of Object.entries(j.instruments)) {
      if (Array.isArray(I.drawings)) { const k = "szezso.draw." + key; let cur = []; try { cur = JSON.parse(localStorage.getItem(k) || "[]"); } catch {} const m = mergeById(cur, I.drawings); sum.rajz += m.length - cur.length; localStorage.setItem(k, JSON.stringify(m)); }
      if (I.days && typeof I.days === "object") { const k = "szezso.plans." + key; let cur = {}; try { cur = JSON.parse(localStorage.getItem(k) || "{}"); } catch {} localStorage.setItem(k, JSON.stringify({ ...cur, days: { ...(I.days || {}), ...((cur && cur.days) || {}) } })); sum.beallitas++; }
      if (I.journal && typeof I.journal === "object" && !localStorage.getItem("szezso.journal." + key)) { localStorage.setItem("szezso.journal." + key, JSON.stringify(I.journal)); sum.beallitas++; }
    }
    for (const [id, arr] of Object.entries(j.orderflow || {})) { const cur = await loadCandles("OF:" + id, "5m"), m = mergeByT(cur, arr); sum.orderflow += m.length - cur.length; await saveCandles("OF:" + id, "5m", m); }
    return sum;
  }
  throw new Error("Ez nem szezso mentés vagy adat export fájl.");
}

// napi automatikus mentés (ha be van kapcsolva): az app első megnyitásakor aznap, 1 perc várakozás után
export function autoBackup() {
  if (!getPref("backup.auto", true)) return;
  const last = +getPref("backup.last", 0), today = new Date().toDateString();
  if (last && new Date(last).toDateString() === today) return;
  setTimeout(() => { downloadBackup().catch(e => console.warn("[szezso] automatikus mentés:", e)); }, 60000);
}
