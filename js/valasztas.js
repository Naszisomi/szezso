// Koppintásos mintakép-választás (2026-12-15, Zsófi: „Szuper, ez tetszik – a koppintásos.”): a program felkínálja a mostani 2–4 legvalószínűbb
//  mintaképet (idősík, irány, zónák), Zsófi egy koppintással kiválasztja a jót (vagy: egyik sem). A választás a „szezso.valasztas” kulcsba
//  kerül (a Teljes mentés része) – ebből tanulja meg a gép, hogy több lehetséges olvasat közül melyiket választaná ő. CSAK ADATGYŰJTÉS.
const LS = "szezso.valasztas", esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const HUT = new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
const load = () => { try { return JSON.parse(localStorage.getItem(LS) || "[]"); } catch { return []; } };
const store = a => { try { localStorage.setItem(LS, JSON.stringify(a.slice(-2000))); } catch {} };
const TFR = { "1D": 4, "4h": 3, "1h": 2, "15m": 1, "5m": 0 };

// a jelöltek: kész vagy egy pont híján kész minták, idősíkonként a legjobb kettő, a nagyobb idősík elöl, legfeljebb 4
export function jeloltek(info) { const C = [];
  for (const { tf, r } of info && info.mk || []) for (const m of r.filter(x => x.done || x.k >= x.K - 1).slice(0, 2)) C.push({ tf, ...m });
  C.sort((a, b) => (TFR[b.tf] ?? 0) - (TFR[a.tf] ?? 0) || b.sim - a.sim); return C.slice(0, 4); }
const kulcs = c => `${c.tf}|${c.id}|${c.t0}`;

export function valasztasHtml(info, P, f) {
  const C = jeloltek(info); if (!C.length) return `<h3>Melyik a jó olvasat?</h3><p class="muted">Most nincs felkínálható mintakép.</p>`;
  const L = load(), setKey = C.map(kulcs).sort().join(","), done = L.find(x => x.setKey === setKey);
  const o = [`<h3>Melyik a jó olvasat? <span class="muted">(egy koppintás – ebből tanul a gép)</span></h3>`];
  if (done) o.push(`<p class="muted">Erre a helyzetre már választottál (${esc(HUT.format(done.at))}): <b>${esc(done.pick ? `${done.pick.tf} ${done.pick.name}` : "egyik sem")}</b>. Új helyzetnél újra kérdez.</p>`);
  C.forEach((c, k) => o.push(`<p><button data-valaszt="${k}"${done && done.pick && kulcs(done.pick) === kulcs(c) ? ' style="font-weight:bold"' : ""}>Ez a jó</button> <b class="${c.dir > 0 ? "up" : "dn"}">${c.dir > 0 ? "↑" : "↓"} ${esc(c.tf)} ${esc(c.name)}</b> · ${Math.round(c.sim * 100)} % · ${c.done ? "kész" : "képződik"} · belépő ${f(c.zones.entry[0])}–${f(c.zones.entry[1])} · TP ${c.zones.tp.map(f).join(" / ")} · érvénytelen ${f(c.zones.inval)}</p>`));
  o.push(`<p><button data-valaszt="-1">Egyik sem</button> <span class="muted">Eddig ${L.length} választás.</span></p>`);
  return o.join(""); }

export function valasztasKot(el, info, P) {
  const C = jeloltek(info); if (!C.length) return;
  for (const b of el.querySelectorAll("button[data-valaszt]")) b.onclick = () => { const k = +b.dataset.valaszt, L = load();
    const setKey = C.map(kulcs).sort().join(","), pick = k >= 0 ? C[k] : null, rec = { at: Date.now(), P, setKey, pick, jeloltek: C };
    const i = L.findIndex(x => x.setKey === setKey); if (i >= 0) L[i] = rec; else L.push(rec); store(L);
    for (const x of el.querySelectorAll("button[data-valaszt]")) x.style.fontWeight = x === b ? "bold" : "";
    b.textContent = k >= 0 ? "✓ elmentve" : "✓ elmentve (egyik sem)"; }; }
