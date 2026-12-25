// A rajzok igazításának app-oldala: gyertyák az OKX-ről (csak a szükséges ablakok), új rajz igazítása lezáráskor, a régiek egyszeri igazítása.
//  Az eredeti rajzlista a „szezso.rajzelott.<termék>” kulcson megmarad (visszaállítható), és a ↶ is visszavonja.
import { fetchLatest, fetchOlder } from "./okx.js";
import { igazit } from "./igazit.js";
import { getPref, setPref } from "./store.js";
const TF = { 300: "5m", 900: "15m", 3600: "1h", 14400: "4h", 86400: "1D" }, sleep = ms => new Promise(r => setTimeout(r, ms));
// get(sec, tól, ig): az első olyan terméken, amelyiken van gyertya (a régi HYPE-rajzok a SWAP adatán készültek)
export function gyertyak(ids, hiba = () => {}) {
  const C = new Map(), friss = new Map();
  const tolt = async (id, sec, a, z) => { const k = id + "|" + sec, tf = TF[sec], ms = sec * 1000; let m = C.get(k); if (!m) C.set(k, m = new Map());
    const tele = () => { const v = Math.min(z, Date.now()); for (let t = Math.ceil(a / ms) * ms; t <= v; t += ms) if (!m.has(t)) return false; return true; };
    const be = l => { for (const b of l) m.set(b.t, { t: b.t, h: b.h, l: b.l }); };
    if (!tele() && z > Date.now() - 280 * ms && !(Date.now() - (friss.get(k) || 0) < 10000)) { friss.set(k, Date.now()); be(await fetchLatest(id, tf)); }
    let e = Math.min(z, Date.now()) + ms, kesz = false;
    for (let n = 0; !tele() && n < 14; n++) { if (e <= a) { kesz = true; break; } await sleep(120); const l = await fetchOlder(id, tf, e); if (!l.length || l[0].t >= e) { kesz = true; break; } be(l); e = l[0].t; }
    if (kesz || e <= a) for (let t = Math.ceil(a / ms) * ms; t <= Math.min(z, Date.now() - ms); t += ms) if (!m.has(t)) m.set(t, null);   // adathiány: többször nem kérjük
    const o = []; for (let t = Math.ceil(a / ms) * ms; t <= Math.min(z, Date.now()); t += ms) { const b = m.get(t); if (b) o.push(b); } if (o.length) f.volt = true; return o; };
  const f = async (sec, a, z) => { const id = f.id || ids[0]; try { return await tolt(id, sec, a, z); } catch (e) { hiba(e); throw e; } };
  f.ids = ids; return f;
}
async function egy(d, get, sec) { for (const id of get.ids) { get.id = id; get.volt = false; const q = await igazit(d, get, sec); if (q) return q; if (get.volt) return null; } return null; }
export const idk = inst => inst.short === "HYPE" ? [inst.instId, "HYPE-USDT-SWAP"] : [inst.instId];
// egy most lezárt (vagy elhúzott) rajz: a pontok csak akkor cserélődnek, ha közben nem nyúltak hozzá
export async function igazitEgy(inst, d, sec, betolt, ment, kesz = () => {}) {
  if (!TF[sec] || sec < 300) return false; const elott = JSON.stringify(d.pts);
  try { const q = await egy(d, gyertyak(idk(inst)), sec); if (!q) return false;
    const l = betolt(), x = l.find(y => y.id === d.id); if (!x || JSON.stringify(x.pts) !== elott) return false; x.pts = q; ment(l); kesz(); return true; }
  catch (e) { return false; }   // nincs hálózat: a rajz úgy marad, ahogy lerakták
}
// az összes meglévő rajz egyszer; hálózati hibánál semmit nem ment, a következő indításkor újra próbálja
export async function igazitMind(key, inst, betolt, ment, elotte, kesz = () => {}) {
  const PR = "draw.igazitva." + key; if (getPref(PR, 0)) return null; const l0 = betolt(); if (!l0.length) return null;
  const get = gyertyak(idk(inst)), U = new Map();
  for (const d of l0) { const q = await egy(d, get, null); if (q) U.set(d.id, { e: JSON.stringify(d.pts), q }); }
  const l = betolt(); let n = 0; const eredeti = JSON.stringify(l);
  for (const d of l) { const u = U.get(d.id); if (u && JSON.stringify(d.pts) === u.e) { d.pts = u.q; n++; } }
  if (n) { try { localStorage.setItem("szezso.rajzelott." + key, eredeti); } catch (e) { return null; } elotte(); ment(l); }
  setPref(PR, Date.now()); if (n) kesz(n); return n;
}
