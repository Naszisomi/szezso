// Gazdasági naptár és figyelmeztetés (2026-12-15, Zsófi: „az eseménynaptárban legyen bent a várható eredmény is, minimum 2szer figyelmeztessen
//  az adatokkal egyetemben”). CSAK JELZÉS: a kereskedést nem változtatja (az eseménykereskedés a stratégia saját szabályai szerint fut).
// Figyelmeztetési szakaszok (eseményenként mindegyik egyszer): „holnap” (24 órán belül), „1 órán belül”, „most” (az esemény után 30 percig).
// Az app ezeket a Vészjelző sávban mutatja, és ha engedélyezted, rendszerértesítést is küld (csak amíg az app nyitva van – a Telegram-
//  figyelmeztetés a robotban fut, az a következő robot-újraindítással indul).
import { NAPTAR, VARHATO } from "./naptar-adat.js";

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
