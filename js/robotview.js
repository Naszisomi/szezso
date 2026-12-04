// Robot fül (2026-12-04): a tableten futó végrehajtó állapota (http://127.0.0.1:8787/status – csak ugyanazon az eszközön érhető el).
// Gombok: vészleállító és szünet azonnal; folytatás és „mindent lezár” csak PIN-nel (a lezárás dupla megerősítéssel).
const URL0 = "http://127.0.0.1:8787";
let timer = null, last = null, err = null;
const fmt = x => x == null ? "–" : Number(x).toLocaleString("hu-HU", { maximumFractionDigits: 2 });
const tm = t => t ? new Date(t).toLocaleString("hu-HU", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "–";
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
async function poll(el) { try { const r = await fetch(URL0 + "/status", { cache: "no-store" }); last = await r.json(); err = null; } catch (e) { err = "A robot nem érhető el ezen az eszközön (fut a Termuxban? „node robot/main.mjs”)."; } draw(el); }
async function post(el, p, body) { try { const r = await fetch(URL0 + p, { method: "POST", body: JSON.stringify(body || {}) }); const j = await r.json(); alert(j.msg); } catch (e) { alert("Nem sikerült: " + e.message); } poll(el); }
function draw(el) {
  const s = last, o = [];
  o.push(`<h2>Robot</h2>`);
  if (err) o.push(`<p style="color:#b71c1c">${esc(err)}</p>`);
  if (s) {
    const age = s.last ? Math.round((Date.now() - s.last) / 1000) : null, ok = age != null && age < 420;
    o.push(`<p><b style="color:${ok ? "#089981" : "#F23645"}">● ${ok ? "él" : "nincs friss ciklus"}</b> · mód: <b>${esc(s.mode === "dry" ? "száraz futás" : s.mode === "demo" ? "DEMÓ" : "ÉLES")}</b> · szabályok v${Number(s.rules).toFixed(2)}
      · utolsó ciklus: ${tm(s.last)} (${age ?? "–"} mp) · utolsó gyertya: ${tm(s.lastBar)} · ár: ${fmt(s.price)} · hibák: ${s.errors}
      ${s.paused ? ' · <b style="color:#e65100">SZÜNET</b>' : ""}${s.halt ? ' · <b style="color:#b71c1c">VÉSZLEÁLLÍTVA</b>' : ""}</p>`);
    o.push(`<p><button data-r="stop" style="background:#b71c1c;color:#fff">Vészleállító</button> <button data-r="pause">Szünet</button> <button data-r="resume">Folytatás (PIN)</button> <button data-r="closeall">Mindent lezár (PIN)</button></p>`);
    o.push(`<div style="overflow-x:auto"><table><tr><th>Számla</th><th>Tőke</th><th>Csúcs</th><th>Kívánt long / short</th><th>Valós long / short</th><th>Megbízás / stop</th></tr>`);
    for (const [a, x] of Object.entries(s.accounts || {})) o.push(`<tr><td>${esc(a)}</td><td>${fmt(x.eq)}</td><td>${fmt(x.peak)}${x.eq && x.peak ? ` (${Math.round(x.eq / x.peak * 100)} %)` : ""}</td><td>${fmt(x.want?.long)} / ${fmt(x.want?.short)}</td><td>${fmt(x.have?.long)} / ${fmt(x.have?.short)}</td><td>${x.orders ?? "–"} / ${x.algos ?? "–"}${x.note ? " · " + esc(x.note) : ""}</td></tr>`);
    o.push(`</table></div>`);
    if (s.mode === "dry") for (const a of s.actions || []) o.push(`<p class="muted"><b>${esc(a.sub)}</b> – kitenné: ${a.plan.length ? a.plan.map(esc).join("<br>") : "semmit"}</p>`);
    o.push(`<h3>Napló</h3><div style="font:12px monospace;max-height:50vh;overflow:auto">${(s.log || []).slice().reverse().map(e => `<div style="color:${/hiba|elutasítva|vész/.test(e.kind) ? "#b71c1c" : /figyelm|szünet/.test(e.kind) ? "#e65100" : "#333"}">${tm(e.t)} · ${esc(e.kind)} · ${esc(e.msg)}</div>`).join("")}</div>`);
  }
  el.innerHTML = o.join("");
  el.querySelectorAll("[data-r]").forEach(b => b.onclick = () => { const k = b.dataset.r;
    if (k === "stop") { if (confirm("Vészleállító: minden függő megbízás törlése, új nem nyílik (a pozíciók maradnak). Mehet?")) post(el, "/stop"); }
    else if (k === "pause") post(el, "/pause");
    else if (k === "resume") { const pin = prompt("PIN a folytatáshoz:"); if (pin) post(el, "/resume", { pin }); }
    else if (k === "closeall") { if (!confirm("MINDEN pozíció piaci zárása és a robot leállítása. Biztos?")) return; if (!confirm("Tényleg? Ez nem vonható vissza.")) return; const pin = prompt("PIN:"); if (pin) post(el, "/closeall", { pin }); } });
}
export function renderRobot(el) { if (!timer) { timer = setInterval(() => { if (el.isConnected && el.offsetParent) poll(el); }, 10000); } draw(el); poll(el); }
