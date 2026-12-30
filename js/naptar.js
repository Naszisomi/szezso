// Gazdasági naptár és figyelmeztetés (2026-12-15, Zsófi: „az eseménynaptárban legyen bent a várható eredmény is, minimum 2szer figyelmeztessen
//  az adatokkal egyetemben”). CSAK JELZÉS: a kereskedést nem változtatja (az eseménykereskedés a stratégia saját szabályai szerint fut).
// Figyelmeztetési szakaszok (eseményenként mindegyik egyszer): „holnap” (24 órán belül), „1 órán belül”, „most” (az esemény után 30 percig).
// Az app ezeket a Vészjelző sávban mutatja, és ha engedélyezted, rendszerértesítést is küld (csak amíg az app nyitva van – a Telegram-
//  figyelmeztetés a robotban fut, az a következő robot-újraindítással indul).
import { NAPTAR, VARHATO, JEGYZOKONYV } from "./naptar-adat.js";

const fmt = new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", month: "2-digit", day: "2-digit", weekday: "short", hour: "2-digit", minute: "2-digit" });
const kulcs = (t, nev) => `${new Date(t).toISOString().slice(0, 10)}|${nev}`;
export const reszlet = (t, nev) => VARHATO[kulcs(t, nev)] || null;

// a következő n esemény (az elmúlt 30 percben kezdődöttekkel együtt)
export function kovetkezo(n = 10, t = Date.now()) { return NAPTAR.filter(([x]) => x >= t - 1800000).slice(0, n).map(([x, nev]) => ({ t: x, nev, r: reszlet(x, nev) })); }

export function adatSzoveg(e) { const r = e.r; if (!r) return "várható / előző: –";
  return `${r.mi || e.nev}: várható ${r.varhato ?? "–"}, előző ${r.elozo ?? "–"}${r.mag ? " · " + r.mag : ""}`; }

// az aktuális figyelmeztetés: a legközelebbi esemény szakasza
export function naptarJel(t = Date.now()) {
  for (const e of kovetkezo(4, t)) { const d = e.t - t;
    if (d <= 0 && d > -1800000) return { ...e, szakasz: "most" };
    if (d > 0 && d <= 3600000) return { ...e, szakasz: "1 órán belül" };
    if (d > 3600000 && d <= 86400000) return { ...e, szakasz: "24 órán belül" }; }
  return null;
}
export function naptarSor(t = Date.now()) { const j = naptarJel(t); if (!j) return "";
  const ik = j.szakasz === "most" ? "🔴" : j.szakasz === "1 órán belül" ? "🟠" : "🟡";
  return `${ik} Esemény ${j.szakasz}: ${fmt.format(j.t)} · ${adatSzoveg(j)} – csak jelzés; a stratégia eseménykereskedése a saját szabályai szerint`; }

// rendszerértesítés szakaszonként egyszer (ha engedélyezve van)
export function naptarErtesit(t = Date.now()) { const j = naptarJel(t); if (!j) return;
  try { const k = "szezso.naptar.jelzett", L = JSON.parse(localStorage.getItem(k) || "{}"), id = `${j.t}|${j.nev}|${j.szakasz}`; if (L[id]) return;
    L[id] = Date.now(); for (const x of Object.keys(L)) if (Date.now() - L[x] > 7 * 86400000) delete L[x]; localStorage.setItem(k, JSON.stringify(L));
    if (typeof Notification !== "undefined" && Notification.permission === "granted") new Notification(`szezso – esemény ${j.szakasz}: ${j.nev}`, { body: `${fmt.format(j.t)}\n${adatSzoveg(j)}` }); } catch {} }
export function naptarFigyelo() { naptarErtesit(); return setInterval(naptarErtesit, 60000); }
export const datumSzoveg = t => fmt.format(t);

// HÍR ELŐTTI SÁV (2026-12-30; Reza Bagheri: Consolidation Raid on News; csak kijelzés): a hír előtti 4 óra teteje / alja, és hogy a hír után 2 órán belül melyiket szedte ki. bars: ≤15 perces {t,h,l,c}
//  Mért háttér (munka/hir-1230, két program): söprés, majd 5p szerkezetváltás vissza → a sáv túlsó végéig 72 esetből 42. A sávot a hír előtt élőben követi.
export function hirSav(bars, now = Date.now()) { if (!bars || bars.length < 20) return null;
  const E = [...NAPTAR, ...JEGYZOKONYV].filter(([t]) => t > now - 2 * 3600000 && t < now + 12 * 3600000).sort((a, b) => a[0] - b[0])[0]; if (!E) return null;
  const [t, nev] = E, v = Math.min(t, now), q = bars.filter(b => b.t >= v - 4 * 3600000 && b.t < v); if (q.length < 12) return null;
  const hi = Math.max(...q.map(b => b.h)), lo = Math.min(...q.map(b => b.l)), u = bars.filter(b => b.t >= t && b.t < t + 2 * 3600000), fel = u.find(b => b.h > hi), le = u.find(b => b.l < lo);
  return { t, nev, hi, lo, utana: now >= t, elso: fel && le ? (fel.t === le.t ? "mindkettőt" : fel.t < le.t ? "a tetejét, aztán az alját" : "az alját, aztán a tetejét") : fel ? "a tetejét" : le ? "az alját" : null }; }
