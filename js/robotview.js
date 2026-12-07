// Robot fül (2026-12-04): a tableten futó végrehajtó állapota (http://127.0.0.1:8787/status – csak ugyanazon az eszközön érhető el).
// Gombok: vészleállító és szünet azonnal; folytatás és „mindent lezár” csak PIN-nel (a lezárás dupla megerősítéssel).
// több robot (2026-12-04): „Saját” (ezen az eszközön) és távoliak – pl. Soma gépe Tailscale-en át (https://…ts.net, „tailscale serve”).
//  A lista és a hozzáférési kódok a „szezso.secret.robots” kulcson: a mentésből és a felhőből kimarad.
const RK = "szezso.secret.robots";
const robots = () => { try { const r = JSON.parse(localStorage.getItem(RK)); if (Array.isArray(r) && r.length) return r; } catch {} return [{ name: "Saját", url: "http://127.0.0.1:8787", token: "" }]; };
const saveRobots = r => { try { localStorage.setItem(RK, JSON.stringify(r)); } catch {} };
let cur = 0, timer = null, last = null, err = null;
const R = () => robots()[cur] || robots()[0];
const fmt = x => x == null ? "–" : Number(x).toLocaleString("hu-HU", { maximumFractionDigits: 2 });
const tm = t => t ? new Date(t).toLocaleString("hu-HU", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "–";
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const hdr = () => ({ "X-Szezso-Token": R().token || "" });
async function poll(el) { const rb = R(); try { const r = await fetch(rb.url.replace(/\/$/, "") + "/status", { cache: "no-store", headers: hdr() }); const j = await r.json(); if (r.status === 401) { last = null; err = "Hibás vagy hiányzó hozzáférési kód (a robot indításkor kiírja, és a robot/data/config.json-ban is megvan)."; } else { last = j; err = null; } }
  catch (e) { last = null; err = `A(z) „${rb.name}” robot nem érhető el (${rb.url}). Fut? Távoli gépnél: be van kapcsolva a Tailscale mindkét eszközön, és fut a „tailscale serve”?`; } draw(el); }
async function post(el, p, body) { try { const r = await fetch(R().url.replace(/\/$/, "") + p, { method: "POST", headers: hdr(), body: JSON.stringify(body || {}) }); const j = await r.json(); alert(j.msg); } catch (e) { alert("Nem sikerült: " + e.message); } poll(el); }
function draw(el) {
  const s = last, o = [];
  o.push(`<h2>Robot</h2><p>${robots().map((r, k) => `<button data-sel="${k}" ${k === cur ? 'style="background:#111;color:#fff"' : ""}>${esc(r.name)}</button>`).join(" ")} <button data-add>+ robot</button> ${robots().length > 1 ? `<button data-del>„${esc(R().name)}” törlése</button>` : ""} <button data-tok>kód</button></p>`);
  if (err) o.push(`<p style="color:#b71c1c">${esc(err)}</p>`);
  if (s) {
    const age = s.last ? Math.round((Date.now() - s.last) / 1000) : null, ok = age != null && age < 420;
    o.push(`<p><b style="color:${ok ? "#089981" : "#F23645"}">● ${ok ? "él" : "nincs friss ciklus"}</b> · mód: <b>${esc(s.mode === "dry" ? "száraz futás" : s.mode === "demo" ? "DEMÓ" : "ÉLES")}</b> · szabályok v${Number(s.rules).toFixed(2)}
      · utolsó ciklus: ${tm(s.last)} (${age ?? "–"} mp) · utolsó gyertya: ${tm(s.lastBar)} · ár: ${fmt(s.price)} · hibák: ${s.errors}
      ${s.paused ? ' · <b style="color:#e65100">SZÜNET</b>' : ""}${s.halt ? ' · <b style="color:#b71c1c">VÉSZLEÁLLÍTVA</b>' : ""}</p>`);
    if (s.why && s.why.text) o.push(`<p class="muted" style="margin:.3em 0">🔎 ${esc(s.why.text)}</p>`);   // „miért nincs belépő” (csak kijelzés)
    const u = s.update;   // frissítés (2026-12-05): a robot jelzi, ha a GitHubon újabb verzió van
    if (u && u.version) o.push(`<p class="muted">verzió: ${esc(u.version)}${u.checked ? ` · utolsó ellenőrzés: ${tm(u.checked)}` : ""}</p>`);
    if (u && u.available) o.push(`<div style="background:#fff8e1;border:1px solid #ffcc80;border-radius:6px;padding:6px 8px;margin:6px 0">🔄 <b>Új verzió elérhető</b> (${u.commits.length} változás)`
      + (u.auto && u.watched ? " – a robot a következő ciklus után magától telepíti." : ` <button data-r="update">Frissítés (PIN)</button>${u.watched ? "" : " <span class=\"muted\">(a figyelő nélkül csak kézi újraindítással)</span>"}`)
      + `<br><span class="muted" style="font-size:12px">${u.commits.map(esc).join("<br>")}</span></div>`);
    if (u && u.skipped) o.push(`<p style="color:#b71c1c">A legújabb verzió nem indult el, a robot visszaállt az előzőre, és azt futtatja – javítás kell.</p>`);
    o.push(`<p><button data-r="stop" style="background:#b71c1c;color:#fff">Vészleállító</button> <button data-r="pause">Szünet</button> <button data-r="resume">Folytatás (PIN)</button> <button data-r="closeall">Mindent lezár (PIN)</button></p>`);
    o.push(`<div style="overflow-x:auto"><table><tr><th>Számla</th><th>Tőke</th><th>Csúcs</th><th>Kívánt long / short (HYPE)</th><th>Valós long / short (HYPE)</th><th>Megbízás / stop</th><th>Biztonságosan kivehető</th></tr>`);
    for (const [a, x] of Object.entries(s.accounts || {})) o.push(`<tr><td>${esc(a)}</td><td>${fmt(x.eq)}</td><td>${fmt(x.peak)}${x.eq && x.peak ? ` (${Math.round(x.eq / x.peak * 100)} %)` : ""}</td><td>${fmt(x.want?.long)} / ${fmt(x.want?.short)}</td><td>${x.haveHype ? `${fmt(x.haveHype.long)} / ${fmt(x.haveHype.short)}` : `${fmt(x.have?.long)} / ${fmt(x.have?.short)} kt`}</td><td>${x.orders ?? "–"} / ${x.algos ?? "–"}${x.note ? " · " + esc(x.note) : ""}</td><td>${x.safeWd != null ? fmt(x.safeWd) + " $" : "–"}</td></tr>`);
    o.push(`</table></div>`);
    // eredmény röviden (2026-12-05) – a részletes nézet a Papír fülön („Robot – eredmény”)
    for (const [a, x] of Object.entries(s.accounts || {})) if (x.pnl) { const p = x.pnl, c = v => `<b style="color:${v > 0.005 ? "#089981" : v < -0.005 ? "#F23645" : "#555"}">${v > 0.005 ? "+" : ""}${fmt(v)} $</b>`;
      o.push(`<p style="margin:.2em 0"><b>${esc(a)}</b>: ${p.open.length ? p.open.map(q => `${q.side.toUpperCase()} ${fmt(q.hype)} HYPE @ ${fmt(q.avgPx)}`).join(", ") : "nincs pozíció"} · lebegő ${c(p.upl)} · realizált ${c(p.realized)} · ma zárt ${c(p.today.realized)}</p>`); }
    // be- és kifizetés (2026-12-05): a robot az OKX-kivonatból magától felismeri; ha nem, itt rögzíthető (PIN)
    { const F = s.flows || [];
      o.push(`<h3>Befizetés, kivét</h3><p class="muted" style="margin:.2em 0">A robot az OKX-számlakivonatból 5 percen belül magától felismeri, és innentől az új tőkével méretez (a nyitott körök változatlanok). „Biztonságosan kivehető”: ennyi vehető ki úgy, hogy a mostani pozíciók ${(s.rules || 0) >= 4.76 ? "a stratégia stresszárán (long −75 %, de legalább −50 % és legfeljebb a 25-ös szintig; short 60 alatt +150 %, fölötte 150, de legalább +100 %) a tőke 60 %-án belül maradjanak" : "egy összeomlást (−50 % / +30 %) a tőke 90 %-án belül átvészeljenek"}. Kivenni a lezárt nyereségből érdemes, amikor kevés a nyitott kör.</p>`
        + (F.length ? `<div style="overflow-x:auto"><table><tr><th>Mikor</th><th>Számla</th><th>Mozgás</th><th>Forrás</th><th></th></tr>${F.slice().reverse().map(f => `<tr><td>${tm(f.t)}</td><td>${esc(f.to === "Külső" ? f.from : f.to)}</td><td>${f.to === "Külső" ? "kivét −" : "befizetés +"}${fmt(f.amt)} $</td><td>${esc(f.src || "")}</td><td><button data-fdel="${f.idx}">törlés (PIN)</button></td></tr>`).join("")}</table></div>` : `<p class="muted">Még nincs rögzített pénzmozgás.</p>`)
        + `<p><button data-r="flow">Kézi rögzítés (PIN)</button> <span class="muted">csak ha 10 percen belül nem jelent meg magától</span></p>`); }
    if (s.mode === "dry") for (const a of s.actions || []) o.push(`<p class="muted"><b>${esc(a.sub)}</b> – kitenné: ${a.plan.length ? a.plan.map(esc).join("<br>") : "semmit"}</p>`);
    o.push(`<h3>Napló</h3><div style="font:12px monospace;max-height:50vh;overflow:auto">${(s.log || []).slice().reverse().map(e => `<div style="color:${/hiba|elutasítva|vész/.test(e.kind) ? "#b71c1c" : /figyelm|szünet/.test(e.kind) ? "#e65100" : "#333"}">${tm(e.t)} · ${esc(e.kind)} · ${esc(e.msg)}</div>`).join("")}</div>`);
  }
  el.innerHTML = o.join("");
  el.querySelectorAll("[data-sel]").forEach(b => b.onclick = () => { cur = +b.dataset.sel; last = null; err = null; draw(el); poll(el); });
  const add = el.querySelector("[data-add]"); if (add) add.onclick = () => { const name = prompt("A robot neve (pl. Soma):"); if (!name) return; const url = prompt("Cím (pl. https://soma-pc.xxxx.ts.net):"); if (!url) return; const token = prompt("Hozzáférési kód:") || "";
    const r = robots(); r.push({ name, url: url.trim(), token: token.trim() }); saveRobots(r); cur = r.length - 1; poll(el); };
  const del = el.querySelector("[data-del]"); if (del) del.onclick = () => { if (!confirm(`„${R().name}” törlése a listából?`)) return; const r = robots(); r.splice(cur, 1); saveRobots(r); cur = 0; poll(el); };
  const tk = el.querySelector("[data-tok]"); if (tk) tk.onclick = () => { const t = prompt(`Hozzáférési kód a(z) „${R().name}” robothoz:`, R().token || ""); if (t == null) return; const r = robots(); r[cur] = { ...R(), token: t.trim() }; saveRobots(r); poll(el); };
  el.querySelectorAll("[data-fdel]").forEach(b => b.onclick = () => { if (!confirm("Ez a pénzmozgás téves volt, törlöd?")) return; const pin = prompt("PIN:"); if (pin) post(el, "/flowdel", { pin, idx: +b.dataset.fdel }); });
  el.querySelectorAll("[data-r]").forEach(b => b.onclick = () => { const k = b.dataset.r;
    if (k === "stop") { if (confirm("Vészleállító: minden függő megbízás törlése, új nem nyílik (a pozíciók maradnak). Mehet?")) post(el, "/stop"); }
    else if (k === "pause") post(el, "/pause");
    else if (k === "update") { if (!confirm("Az új verzió telepítése: a robot a mostani ciklus után újraindul (kb. 1 perc). Mehet?")) return; const pin = prompt("PIN a frissítéshez:"); if (pin) post(el, "/update", { pin }); }
    else if (k === "flow") { const accs = Object.keys((last && last.accounts) || {}); const acc = prompt(`Melyik számla? (${accs.join(", ")})`, accs[0] || ""); if (!acc) return;
      const amt = prompt("Összeg dollárban – befizetés: pozitív (pl. 500), kivét: negatív (pl. -300):"); if (amt == null || !isFinite(+amt) || +amt === 0) return;
      if (!confirm(`${acc}: ${+amt > 0 ? "befizetés" : "kivét"} ${Math.abs(+amt)} $ rögzítése. Mehet?`)) return; const pin = prompt("PIN:"); if (pin) post(el, "/flow", { pin, acc: acc.trim(), amt: +amt }); }
    else if (k === "resume") { const pin = prompt("PIN a folytatáshoz:"); if (pin) post(el, "/resume", { pin }); }
    else if (k === "closeall") { if (!confirm("MINDEN pozíció piaci zárása és a robot leállítása. Biztos?")) return; if (!confirm("Tényleg? Ez nem vonható vissza.")) return; const pin = prompt("PIN:"); if (pin) post(el, "/closeall", { pin }); } });
}
export function renderRobot(el) { if (!timer) { timer = setInterval(() => { if (el.isConnected && el.offsetParent) poll(el); }, 10000); } draw(el); poll(el); }
