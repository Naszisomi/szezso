// Robot fül (2026-12-04): a tableten futó végrehajtó állapota (http://127.0.0.1:8787/status – csak ugyanazon az eszközön érhető el).
// Gombok: vészleállító és szünet azonnal; folytatás és „mindent lezár” csak PIN-nel (a lezárás dupla megerősítéssel).
// több robot (2026-12-04): „Saját” (ezen az eszközön) és távoliak – pl. Soma gépe Tailscale-en át (https://…ts.net, „tailscale serve”).
//  A lista és a hozzáférési kódok a „szezso.secret.robots” kulcson: a mentésből és a felhőből kimarad.
import { FIRST0, OPTC } from "./optc.js";
import { elemzesHtml, bindElemzes } from "./elemzes.js";
import { kepSzo, hianySzo } from "./engine/egeszkep.js";
const RK = "szezso.secret.robots";
const robots = () => { try { const r = JSON.parse(localStorage.getItem(RK)); if (Array.isArray(r) && r.length) return r; } catch {} return [{ name: "Saját", url: "http://127.0.0.1:8787", token: "" }]; };
const saveRobots = r => { try { localStorage.setItem(RK, JSON.stringify(r)); } catch {} };
let cur = 0, timer = null, last = null, err = null, rtab = "esem", rnap = "ma", racc = null, ro = false, fb = null;
// 2026-12-08 (Zsófi: az appomban a Robot fül „nem érhető el”): ha a választott robot nem elérhető, és az app megadott tartalékot
//  (a Drive-ra feltöltött állapot), azt mutatja – csak olvasva, gombok nélkül. A robot saját oldala ezt nem használja.
export const setFallback = f => { fb = f; };
const R = () => robots()[cur] || robots()[0];
const fmt = x => x == null ? "–" : Number(x).toLocaleString("hu-HU", { maximumFractionDigits: 2 });
const tm = t => t ? new Date(t).toLocaleString("hu-HU", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "–";
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const hdr = () => ({ "X-Szezso-Token": R().token || "" });
async function poll(el) { const rb = R(); try { const r = await fetch(rb.url.replace(/\/$/, "") + "/status", { cache: "no-store", headers: hdr() }); const j = await r.json(); if (r.status === 401) { last = null; err = "Hibás vagy hiányzó hozzáférési kód (a robot indításkor kiírja, és a robot/data/config.json-ban is megvan)."; } else { last = j; err = null; ro = false; } }
  catch (e) { const d = fb && fb(); if (d && d.data && d.data.accounts) { last = d.data; ro = true; err = null; draw(el); return; } last = null; err = `A(z) „${rb.name}” robot nem érhető el (${rb.url}). Fut? Távoli gépnél: be van kapcsolva a Tailscale mindkét eszközön, és fut a „tailscale serve”?`; } draw(el); }
async function post(el, p, body) { try { const r = await fetch(R().url.replace(/\/$/, "") + p, { method: "POST", headers: hdr(), body: JSON.stringify(body || {}) }); const j = await r.json(); alert(j.msg); } catch (e) { alert("Nem sikerült: " + e.message); } poll(el); }
// 2026-12-08 (Zsófi: „Somáét úgy mutatni, ahogy az enyémet a papíron, plusz az OKX-kapcsolat adatai” – „ebben a másikban is”): részletes nézet –
//  ugyanaz az appban (Robot fül) és a robot saját oldalán (Soma, barát): kártyák, teljes eredmény, fülek (körök, megbízások, kereskedések,
//  egyenlegtörténet, OKX-kapcsolat). Minden szám a robot állapotából (OKX-adatok + a stratégia körei).
const N8N = { ki: "KI", proba: "PRÓBA – papíron fut, megbízás nélkül", el: "ÉL", kifut: "KIFUT – új kör nem nyílik" };
function n8Html(n) { const g = (m, t) => `<button data-n8="${m}">${t}</button>`, so = d => d > 0 ? "LONG" : "SHORT"; return `<h3>8 jeles rendszer: ${N8N[n.mod] || esc(n.mod)}</h3>${(n.korok || []).map(k => `<p style="margin:.2em 0">${esc(k.nm)} <b>${so(k.d)}</b> ${fmt(k.q)} HYPE · átlag ${fmt(k.a)} · DCA ${k.n} · lebegő ${fmt(k.leb)} $</p>`).join("")}${(n.belepok || []).length ? `<p class="muted" style="margin:.2em 0">belépők: ${n.belepok.map(b => `${esc(b.nm)} ${so(b.d)} ${fmt(b.p)} × ${fmt(b.q)}${b.ok ? ` (${esc(b.ok)})` : ""}`).join(" · ")}</p>` : ""}<p>${n.mod === "ki" ? g("proba", "Próba papíron (PIN)") + " " + g("el", "Élesítés (PIN)") : n.mod === "proba" ? g("el", "Élesítés (PIN)") + " " + g("ki", "Kikapcsolás (PIN)") : n.mod === "el" ? g("kifut", "Kifuttatás (PIN)") + " " + g("ki", "Kikapcsolás (PIN)") : g("el", "Vissza élesbe (PIN)") + " " + g("ki", "Kikapcsolás (PIN)")}</p>${n.beall ? `<p class="muted" style="margin:.2em 0">rács ${n.beall.racs ? "be" : "ki"} · utolsó DCA ×${fmt(n.beall.utolso)} · legkisebb belépő ${fmt(n.beall.minb)} HYPE · méret ×${fmt(n.beall.szorzo)} · 4. DCA ${n.beall.neg ? "×" + fmt(n.beall.neg) : "nincs"} <button data-n8b>Beállítás (PIN)</button></p>` : ""}${n8Kep(n)}`; }
let kepNyit = false;   // a részletek nyitva maradnak frissítéskor is (Zsófi 2026-12-29 19:44: „Miért így néz ki?”)
function n8Kep(n) { const k = n.formak && n.formak.kep, L = kepSzo(k), rov = L.filter((x, i) => i === 0 || /^(↑|↓) ha |^»/.test(x)), hos = L.filter(x => !rov.includes(x)), P = x => `<p style="margin:.15em 0">${x[0] === "»" ? `<b>${esc(x)}</b>` : esc(x)}</p>`; const fo = n8Forma(n.formak);
  return `${L.length ? `<p style="margin:.4em 0 .2em"><b>Az egész kép</b></p>${rov.map(P).join("")}${n.ero && n.ero.ok ? `<p style="margin:.15em 0;color:#7b1fa2"><b>${n.ero.d < 0 ? "🪫 fent fogy az erő" : "🔋 lent fogy az eladó"}</b>: ${n.ero.mi.map(esc).join(" · ")}</p>` : ""}${n.idosik && n.idosik.W.length ? `<p style="margin:.15em 0${n.idosik.d ? ";font-weight:700" : ""}">⏱ ${esc(n.idosik.W[0])}</p>` : ""}${n.olv && n.olv.W.length ? n.olv.W.map(x => `<p style="margin:.15em 0;color:#0f5c8c">📄 olvasó (papír): ${esc(x)}</p>`).join("") : ""}${(n.hianyzo || []).map(h => `<p style="margin:.15em 0;color:#c2410c"><b>${esc(hianySzo(h))}</b></p>`).join("")}` : ""}${hos.length || fo || n.idosik ? `<details data-kep${kepNyit ? " open" : ""}><summary style="cursor:pointer;padding:.4em 0">Részletek: nyilak, rések, formák</summary>${n.idosik ? n.idosik.W.slice(1).map(P).join("") : ""}${hos.map(P).join("")}${fo}</details>` : ""}`; }
function n8Forma(w) { if (!w || !w.most) return ""; const ny = d => d > 0 ? "↑" : d < 0 ? "↓" : "–"; return `<p class="muted" style="margin:.2em 0">formák: ${w.most.map(x => x.nev ? `<b>${x.tf} ${esc(x.nev)} ${ny(x.d)}</b> ${fmt(x.al)}–${fmt(x.fe)} (${esc(x.ok)}${x.ny.length ? ` · nyilak ${x.ny.map(fmt).join(" / ")}` : ""})` : `${x.tf}: nincs forma`).join(" · ")}</p>${(w.ossz || []).map(q => `<p class="muted" style="margin:.2em 0"><b>${q.tf} ${esc(q.nev)}: ${esc(q.k)} ${ny(q.s)}</b> ${fmt(q.L)}${q.hang ? ` (${esc(q.hang)})` : ""} · mellette ${q.mellette.length}: ${esc(q.mellette.join(", ") || "–")} · ellene ${q.ellene.length}: ${esc(q.ellene.join(", ") || "–")}${q.gyertya ? ` · gyertya: ${esc(q.gyertya)}` : ""}${q.ules ? ` · ${esc(q.ules)}` : ""}${q.wy ? ` · ${esc(q.wy)}` : ""}</p>`).join("")}`; }
const usd = v => v == null || !isFinite(v) ? "–" : `<b style="color:${v > 0.005 ? "#089981" : v < -0.005 ? "#F23645" : "#555"}">${v > 0.005 ? "+" : ""}${fmt(v)} $</b>`;
const card = (k, v) => `<div style="border:1px solid #ddd;border-radius:6px;padding:4px 8px;min-width:120px"><div class="muted">${k}</div><div style="font-size:17px;font-weight:600">${v}</div></div>`;
const tbl = (head, rows) => rows.length ? `<div style="overflow-x:auto"><table><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</table></div>` : `<p class="muted">nincs</p>`;
const side = d => d > 0 || d === "long" ? '<b style="color:#089981">Long</b>' : '<b style="color:#F23645">Short</b>';
function spark(H) { if (!H || H.length < 2) return '<p class="muted">Az egyenlegtörténet óránként gyűlik – még kevés a pont.</p>'; const W = 640, Hh = 120, xs = H.map(p => p.t), ys = H.map(p => p.eq), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), dy = (y1 - y0) || 1;
  const pts = H.map(p => `${((p.t - x0) / ((x1 - x0) || 1) * W).toFixed(1)},${(Hh - (p.eq - y0) / dy * (Hh - 10) - 5).toFixed(1)}`).join(" ");
  return `<svg viewBox="0 0 ${W} ${Hh}" style="width:100%;max-width:${W}px;height:${Hh}px;border:1px solid #eee"><polyline fill="none" stroke="#2962FF" stroke-width="2" points="${pts}"/></svg><p class="muted" style="margin:0">${fmt(y0)} – ${fmt(y1)} $ · ${tm(x0)} – ${tm(x1)}</p>`; }
function fullView(s) {
  const accs = Object.entries(s.accounts || {}).filter(([, x]) => x && x.pnl); if (!accs.length) return "";
  if (!racc || !accs.some(([a]) => a === racc)) racc = accs[0][0];
  const [an, x] = accs.find(([a]) => a === racc), p = x.pnl, o = [];
  o.push(`<h3>Részletesen${s.oneAccount ? ` – egy cross számla (${esc(s.oneAccount)})` : ""}</h3>`);
  if (accs.length > 1) o.push(`<p>${accs.map(([a]) => `<button data-racc="${esc(a)}" ${a === racc ? 'style="background:#111;color:#fff"' : ""}>${esc(a)}</button>`).join(" ")}</p>`);
  const imr = x.imr || 0;
  o.push(`<div style="display:flex;flex-wrap:wrap;gap:6px;margin:4px 0">${card("Egyenleg", fmt(x.eq - (p.upl || 0)) + " $")}${card("Saját tőke (equity)", fmt(x.eq) + " $")}${card("Nem realizált PnL", usd(p.upl))}${card("Realizált PnL (szakasz)", usd(p.realized))}${card("Lekötött margin", fmt(imr) + " $")}${card("Margin-tartalék", x.eq > 0 ? fmt((1 - imr / x.eq) * 100) + " %" : "–")}</div>`);
  // teljes eredmény a robot indulása óta (+ optimalizációs költség)
  const f = p.first || (s.oneAccount && an === s.oneAccount ? { t: Math.min(...Object.values(FIRST0).map(z => z.t)), eq0: Object.values(FIRST0).reduce((y, z) => y + z.eq0, 0) } : FIRST0[an]);
  if (f) { const ch = p.first ? p.first.change : x.eq - f.eq0, re = p.first ? p.first.realized : ch - (p.upl || 0), oc = OPTC.filter(c => (s.oneAccount || c.acc === an) && s.mode !== "live" && c.t >= f.t)   /* (2026-12-13) a demó átállási költségei az élesben nem jelennek meg */, ocS = oc.reduce((y, c) => y + c.amt, 0);
    o.push(`<div style="border:2px solid #089981;border-radius:6px;padding:6px 8px;margin:6px 0"><b>Teljes eredmény a robot indulása óta</b> <span class="muted">(${tm(f.t)})</span><div style="font-size:16px">${usd(ch)} <span class="muted">· ${fmt(f.eq0)} $ → ${fmt(x.eq)} $</span></div><div>ebből realizált ${usd(re)} · lebegő ${usd(p.upl)}</div>`
      + (oc.length ? `<div style="margin-top:3px"><b>ebből optimalizációs költség (új rendszer bevezetése): ${usd(ocS)}</b></div><div class="muted" style="font-size:12px">${oc.map(c => `· ${esc(c.acc)}: ${esc(c.text)}: ${usd(c.amt)}`).join("<br>")}</div><div><b>A stratégia eredménye a költség nélkül: ${usd(ch - ocS)}</b></div>` : "") + `</div>`); }
  // (2026-12-18, Zsófi: „Így sem látom át jól szerintem.” – „igen”) MAI NAP: egy sor egy tőzsdei töltés, emberi nyelven, a VALÓDI (OKX, díjjal)
  //  eredménnyel; jelölve, ahol a tőzsde és a stratégia eltért (hibás töltés, amit a robot lezárt; TP, amit a robot később visszavett)
  { const now = Date.now(), bp = new Date(new Date(now).toLocaleString("en-US", { timeZone: "Europe/Budapest" })), off = Math.round((bp.getTime() - now) / 60000) * 60000,
      dm = new Date(bp.getFullYear(), bp.getMonth(), bp.getDate()).getTime() - off, d0 = rnap === "ossz" && f ? f.t : dm;   // „Mai nap” vagy „Indulás óta” (Zsófi: „És összesen ugyanez felírva?”)
    const F = (s.events || []).filter(e => e.kind === "töltés" && e.t >= d0 && (!s.oneAccount || an === s.oneAccount || e.sub === an)).sort((a, b) => a.t - b.t);
    const isOpen = e => (e.posSide === "long") === (e.side === "buy"), adj = e => /pozíció-igazítás/.test(e.why || ""), same = (x, y) => Math.abs(x.hype - y.hype) <= 0.15;
    const mark = new Map();
    for (const e of F) { if (isOpen(e) && /maker/.test(e.exec || "")) { const c = F.find(x => x.t > e.t && x.t <= e.t + 900000 && x.posSide === e.posSide && !isOpen(x) && adj(x) && /→ 0 /.test(x.why || "") && same(x, e));
        if (c) { mark.set(e, "⚠️ hibás töltés: a függő limit teljesült, a stratégia nem vette át"); mark.set(c, "⚠️ a hibás töltés lezárása (a robot, piaci áron)"); } }
      if (!isOpen(e) && /maker/.test(e.exec || "")) { const r = F.find(x => x.t > e.t && x.posSide === e.posSide && isOpen(x) && adj(x) && same(x, e));
        if (r) { mark.set(e, "⚠️ a tőzsdén TP-limit teljesült, a stratégia viszont nem zárt"); mark.set(r, "⚠️ a robot visszavette, mert a stratégia szerint a kör teljes méretű"); } } }
    const what = e => mark.get(e) || (/^kézi zárás/.test(e.why || "") ? "kézi zárás (Robot fül)" : !isOpen(e) && /taker/.test(e.exec || "") && !e.why ? "kézi zárás (Robot fül vagy OKX)" : null) || (isOpen(e) ? (adj(e) ? "nyitás / növelés a stratégia szerint (piaci)" : /maker/.test(e.exec || "") ? "belépő limit teljesült" : "nyitás (piaci)")
      : /stop/.test(e.why || "") ? "stop" : /maker/.test(e.exec || "") ? "TP (limit) teljesült" : adj(e) ? "zárás a stratégia szerint (piaci)" : "zárás (piaci)");
    const net = e => (e.pnl || 0) - (e.fee || 0), sum = F.reduce((y, e) => y + net(e), 0), dr = rnap === "ossz" ? (p.first ? p.first.realized : f ? x.eq - f.eq0 - (p.upl || 0) : sum) : p.dayReal != null ? p.dayReal : sum;
    const rows = F.slice().reverse().map(e => [rnap === "ossz" ? tm(e.t) : new Date(e.t).toLocaleTimeString("hu-HU", { timeZone: "Europe/Budapest", hour: "2-digit", minute: "2-digit" }), `${isOpen(e) ? "nyit" : "zár"} ${side(e.posSide)}`, fmt(e.hype), Number(e.px).toFixed(3).replace(".", ","), esc(what(e)), usd(net(e))]);
    o.push(`<div style="border:2px solid #2962ff;border-radius:6px;padding:6px 8px;margin:6px 0">${[["ma", "Mai nap"], ["ossz", "Indulás óta"]].map(([k, l]) => `<button data-rnap="${k}" ${k === rnap ? 'style="background:#111;color:#fff"' : ""}>${l}</button>`).join(" ")} <span class="muted">(${rnap === "ossz" && f ? tm(f.t) + " óta" : "magyar idő szerint éjfél óta"}, a tőzsde szerint, díjjal)</span>`
      + `<div style="font-size:16px">lebegő nélkül (realizált): ${usd(dr)} · lebegővel: ${usd(dr + (p.upl || 0))}</div><div class="muted">lebegő most: ${usd(p.upl)}${p.open && p.open.length ? " · nyitva: " + p.open.map(q => `${q.side} ${fmt(q.hype)} HYPE @ ${fmt(q.avgPx)}`).join(", ") : " · nincs nyitott pozíció"}</div>`
      + (rows.length ? tbl(["Idő", "Mi", "HYPE", "Ár", "Mi történt", "Eredmény"], rows) : '<p class="muted">Ebben az időszakban még nem volt tőzsdei töltés.</p>') + `</div>`); }
  const T = [["esem", "Események"], ["kiv", "Számlakivonat"], ["poz", "Pozíciók"], ["megb", "Megbízások"], ["ker", "Kereskedések"], ["egy", "Egyenlegtörténet"], ["okx", "OKX-kapcsolat"]];
  o.push(`<p>${T.map(([k, l]) => `<button data-rtab="${k}" ${k === rtab ? 'style="background:#111;color:#fff"' : ""}>${l}</button>`).join(" ")}</p>`);
  if (rtab === "esem") {
    // (2026-12-11, Zsófi: „parancssorokat írnak ki … nem látom át”) emberi nyelvű lista: a stratégia körei (belépés, DCA, zárás) és a tőzsdei
    //  töltések egy-egy sorba összevonva – a legfrissebb felül
    // (2026-12-15, Zsófi) a csak papíron lezárt kör (a tőzsdén nem volt pozíció – pl. szabályváltáskor kézzel zárt, sosem nyitott kör) nem látszik:
    //  új robotnál e.paper; a régieknél: kézi zárás, és utána 10 percen belül nincs tőzsdei töltés ugyanazon a számlán
    const papir = e => e.paper || ((e.kind === "zárás" || e.kind === "részzárás") && /kézi zárás/.test(e.why || "") && !(s.events || []).some(x => x.kind === "töltés" && x.sub === e.sub && x.t >= e.t - 60000 && x.t <= e.t + 600000));
    const E = (s.events || []).filter(e => !papir(e)).filter(e => !(e.kind === "of" && /\(5m\)/.test(e.w || ""))).filter(e => !s.oneAccount || an === s.oneAccount || e.sub === an).slice().sort((a, b) => b.t - a.t);
    const sd = (d, ps) => side(ps ? ps : d), hu = v => v == null || !isFinite(v) ? "–" : fmt(v), p3 = v => v == null || !isFinite(v) ? "–" : Number(v).toFixed(3).replace(".", ",");
    const rows = E.map(e => {
      if (e.kind === "belépés") return [tm(e.t), esc(e.sub || ""), `🟢 <b>Belépés</b> – ${esc(e.w)} ${sd(e.dir)}`, p3(e.px), hu(e.hype), "", `<span class="muted">${esc(e.why || "")}</span>`];
      if (e.kind === "dca") return [tm(e.t), esc(e.sub || ""), `🟠 <b>DCA${e.n || ""}</b> – ${esc(e.w)} ${sd(e.dir)}`, p3(e.px), hu(e.hype), "", ""];
      if (e.kind === "of") return [tm(e.t), "", `🟣 <b>Jelecske</b> – ${esc(e.w)}`, p3(e.px), "", "", `<span class="muted">${esc(e.why || "")}</span>`];
      if (e.kind === "részzárás") return [tm(e.t), esc(e.sub || ""), `🔵 <b>Részzárás</b> – ${esc(e.w)} ${sd(e.dir)}`, p3(e.px), hu(e.hype), usd(e.pnl), `<span class="muted">${esc(e.why || "")} · a stratégia szerint, díjjal; a maradék fut</span>`];
      // (2026-12-17, Zsófi: „És ezt miért nem most tetted meg?”) a Zárás sor a VALÓDI (OKX-töltések, díjjal) eredményt mutatja; a régebbi (v4.99 előtti)
      //  zárásoknál a kör belépése és zárása közti tőzsdei töltésekből számolja, ha a pozíció nem volt közös más, azonos irányú körrel
      if (e.kind === "zárás") { let R = e.real ? { px: e.px, net: e.pnl, st: e.strat } : null;
        if (!R) { const E = s.events || [], b = E.filter(x => x.kind === "belépés" && x.w === e.w && x.sub === e.sub && x.dir === e.dir && x.t <= e.t).pop();
          const ovl = b && E.some(x => x !== b && x.kind === "belépés" && x.dir === e.dir && x.t > b.t - 120000 && x.t < e.t);
          if (b && !ovl) { const ps = e.dir > 0 ? "long" : "short", F = E.filter(x => x.kind === "töltés" && x.posSide === ps && x.t >= b.t - 120000 && x.t <= e.t + 300000),
              op = F.filter(x => (x.side === "buy") === (e.dir > 0)), cl = F.filter(x => (x.side === "buy") !== (e.dir > 0)), qi = op.reduce((a, x) => a + x.hype, 0), qo = cl.reduce((a, x) => a + x.hype, 0);
            if (qi > 0 && Math.abs(qi - qo) <= 0.15) R = { px: cl.reduce((a, x) => a + x.px * x.hype, 0) / qo, net: F.reduce((a, x) => a + (x.pnl || 0) - (x.fee || 0), 0), st: e.pnl }; } }
        if (R) return [tm(e.t), esc(e.sub || ""), `${R.net >= 0 ? "✅" : "❌"} <b>Zárás</b> – ${esc(e.w)} ${sd(e.dir)}`, p3(R.px), hu(e.hype), usd(R.net), `<span class="muted">${esc(e.why || "")} · valódi (OKX, díjjal) · stratégia szerint ${usd(R.st)}</span>`];
        return [tm(e.t), esc(e.sub || ""), `${e.pnl >= 0 ? "✅" : "❌"} <b>Zárás</b> – ${esc(e.w)} ${sd(e.dir)}`, p3(e.px), hu(e.hype), usd(e.pnl), `<span class="muted">${esc(e.why || "")} · a stratégia szerint, díjjal (a valódi a tőzsdei töltés sorokban)</span>`]; }
      if (e.kind === "töltés") return [tm(e.t), esc(e.sub || ""), `<span class="muted">tőzsdei töltés:</span> ${e.side === "buy" ? "vétel" : "eladás"} ${sd(null, e.posSide)} <span class="muted">(${esc(e.exec || "")})</span>`, p3(e.px), hu(e.hype),
        (e.pnl ? usd(e.pnl - e.fee) : usd(-e.fee)), `<span class="muted">díj ${fmt(e.fee)} $${e.pnl ? ` · eredmény díj nélkül ${fmt(e.pnl)} $` : ""}${e.ref != null ? ` · a stratégia ára ${p3(e.ref)}, eltérés ${e.slip >= 0 ? "+" : ""}${fmt(e.slip)} $` : ""}${e.why ? " · " + esc(e.why) : ""}</span>`];
      return null; }).filter(Boolean);
    o.push(`<p class="muted" style="margin:.2em 0">A robot eseményei: a stratégia körei (belépés, DCA, zárás) és a tőzsdei töltések, egy-egy sorban összevonva. A „tőzsdei töltés” sor eredménye díjjal együtt értendő.</p>` + (rows.length ? tbl(["Idő", "Számla", "Esemény", "Ár", "Menny. (HYPE)", "Eredmény", "Részletek"], rows) : '<p class="muted">Még nincs esemény – a lista a frissítés után az első belépéstől/töltéstől gyűlik.</p>'));
  } else if (rtab === "kiv") {
    // (2026-12-11, Zsófi: „naplózhatná, csak számomra is érthetően”) az OKX számlakivonata tételesen + a mai nap összesítése
    const B = (s.bills || []).slice().sort((a, b) => b.t - a.t), D = s.billDay, p4 = v => v ? Number(v).toFixed(3).replace(".", ",") : "";
    if (D && D.sum) { const S0 = Object.entries(D.sum), tot = S0.reduce((x, [, z]) => x + z.chg, 0);
      o.push(`<p style="margin:.3em 0"><b>Ma (0:00 óta) az egyenleg így változott:</b> ${usd(tot)}</p>` + tbl(["Tétel", "Darab", "Eredmény (díj nélkül)", "Díj", "Egyenleg-változás"],
        S0.map(([k, z]) => [esc(k), String(z.n), z.pnl ? usd(z.pnl) : "", z.fee ? usd(z.fee) : "", usd(z.chg)]))); }
    o.push(`<p class="muted" style="margin:.4em 0 .2em">Az OKX könyvelési tételei egyenként (a legfrissebb felül). „Egyenleg-változás” = eredmény + díj (+ funding / átvezetés).</p>` + (B.length ? tbl(["Idő", "Tétel", "Menny. (szerz.)", "Ár", "Eredmény", "Díj", "Egyenleg-változás", "Egyenleg utána"],
      B.map(b => [tm(b.t), `${esc(b.tn)}${b.sn ? " – " + esc(b.sn) : ""}`, b.sz ? fmt(b.sz) : "", p4(b.px), b.pnl ? usd(b.pnl) : "", b.fee ? usd(b.fee) : "", usd(b.chg), fmt(b.bal) + " $"])) : '<p class="muted">Még nincs tétel – a robot a frissítés után tölti be (az elmúlt 2 nap tételeivel).</p>'));
  } else if (rtab === "poz") {
    o.push(`<p style="margin:.2em 0"><b>Az OKX-en (összevont pozíció):</b> ${p.open.length ? p.open.map(q => `${side(q.side)} ${fmt(q.hype)} HYPE @ ${fmt(q.avgPx)} · lebegő ${usd(q.upl)}`).join(" · ") : "nincs pozíció"}</p>`);
    const TR = (s.trades || []).filter(t => !s.oneAccount || an === s.oneAccount || t.sub === an);
    o.push(`<p class="muted" style="margin:.2em 0">A stratégia körei (a robot ezeket vezeti; az átlagár a stratégiáé, a tőzsdei átlag fent):</p>` + tbl(["Számla · kör", "Irány", "Menny. (HYPE)", "Átlagár", "TP", "Következő láb", "Nyitva"], TR.map(t => [`${esc(t.sub)} · ${esc(t.w)}`, side(t.dir), fmt(t.open), fmt(t.avg), t.tp ? `${fmt(t.tp)}<br><span class="muted" style="font-size:11px">${esc(t.tpWhy)}</span>` : "–", t.next ? `${fmt(t.next.p)} × ${fmt(t.next.q)}<br><span class="muted" style="font-size:11px">${esc(t.next.why)}</span>` : "–", tm(t.t0)])));
  } else if (rtab === "megb") {
    o.push(tbl(["Típus", "Oldal", "Ár", "Menny. (HYPE)", "Kör / ok"], (p.orders || []).map(q => [esc(q.kind), `${esc(q.side)} ${esc(q.posSide || "")}`, fmt(q.px), fmt(q.hype), esc(q.why || "")])));
  } else if (rtab === "ker") {
    o.push(`<p class="muted" style="margin:.2em 0">A lezárt pozíciók az OKX előzményéből (a mostani mérési szakasz: ${tm(p.since)} óta), díjjal és fundinggal.</p>` + tbl(["Zárva", "Irány", "Menny.", "Nyitó ár", "Záró ár", "Realizált", "Likv."], (p.closed || []).slice().reverse().map(c => [tm(c.t), side(c.side), fmt(c.hype), fmt(c.openPx), fmt(c.closePx), usd(c.realized), c.liq ? '<b style="color:#F23645">IGEN</b>' : "–"])));
  } else if (rtab === "egy") {
    const H = x.eqHist || []; o.push(spark(H)); o.push(tbl(["Idő", "Tőke", "Lebegő"], H.slice(-24).reverse().map(h => [tm(h.t), fmt(h.eq) + " $", usd(h.upl)])));
  } else if (rtab === "okx") {
    const u = s.update || {}, chk = (s.log || []).filter(e => /teljesülés|elutasítva|figyelmeztetés|hiba/.test(e.kind)).slice(-10).reverse();
    o.push(tbl(["Adat", "Érték"], [["Mód", s.mode === "demo" ? "DEMÓ (játékpénz)" : s.mode === "live" ? "ÉLES" : esc(s.mode)], ["Szerződés", esc(s.instId || "–")], ["Számla", s.oneAccount ? `egy cross számla: ${esc(s.oneAccount)}` : "számlánként"],
      ["Virtuális számlák", s.oneBal ? Object.entries(s.oneBal).map(([k, v]) => `${esc(k)} ${fmt(v)} $`).join(", ") : "–"], ["Szabályverzió", `v${Number(s.rules).toFixed(2)}`], ["Robotverzió", esc(u.version || "–")],
      ["Utolsó ciklus", `${tm(s.last)}${s.ms ? ` (${fmt(s.ms / 1000)} mp)` : ""}`], ["Utolsó gyertya", tm(s.lastBar)], ["Hibák", String(s.errors ?? 0)], ["Állapot", s.halt ? '<b style="color:#b71c1c">VÉSZLEÁLLÍTVA</b>' : s.paused ? '<b style="color:#e65100">SZÜNET</b>' : '<b style="color:#089981">fut</b>'],
      ["Frissítés", u.available ? `új verzió elérhető${u.deferred ? ` – ${esc(u.deferred)}` : ""}` : "naprakész"], ["Biztonságosan kivehető", x.safeWd != null ? fmt(x.safeWd) + " $" : "–"], ["Stresszveszteség (a mostani pozíciókkal)", x.crashLoss != null ? fmt(x.crashLoss) + " $" : "–"]]));
    o.push(`<p class="muted" style="margin:.3em 0">Utolsó figyelmeztetések, teljesülés-ellenőrzések, elutasítások:</p>` + (chk.length ? `<div style="font:12px monospace">${chk.map(e => `<div>${tm(e.t)} · ${esc(e.kind)} · ${esc(e.msg)}</div>`).join("")}</div>` : '<p class="muted">nincs</p>'));
  }
  return o.join("");
}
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
    if (ro) o.push(`<p style="background:#f7f5fd;border:1px solid #d8d2ee;border-radius:6px;padding:5px 8px">☁️ <b>Soma gépe – a Drive-on lévő állapot</b> (csak olvasható; a robot minden ciklus után, kb. 5 percenként frissíti). A gombok itt nem működnek – azokhoz a robot közvetlen elérése kell.</p>`);
    if (!ro) o.push(`<p><button data-r="stop" style="background:#b71c1c;color:#fff">Vészleállító</button> <button data-r="pause">Szünet</button> <button data-r="resume">Folytatás (PIN)</button> <button data-r="closeall">Mindent lezár (PIN)</button></p>`);
    o.push(`<div style="overflow-x:auto"><table><tr><th>Számla</th><th>Tőke</th><th>Csúcs</th><th>Kívánt long / short (HYPE)</th><th>Valós long / short (HYPE)</th><th>Megbízás / stop</th><th>Biztonságosan kivehető</th></tr>`);
    for (const [a, x] of Object.entries(s.accounts || {})) o.push(`<tr><td>${esc(a)}</td><td>${fmt(x.eq)}</td><td>${fmt(x.peak)}${x.eq && x.peak ? ` (${Math.round(x.eq / x.peak * 100)} %)` : ""}</td><td>${fmt(x.want?.long)} / ${fmt(x.want?.short)}</td><td>${x.haveHype ? `${fmt(x.haveHype.long)} / ${fmt(x.haveHype.short)}` : `${fmt(x.have?.long)} / ${fmt(x.have?.short)} kt`}</td><td>${x.orders ?? "–"} / ${x.algos ?? "–"}${x.note ? " · " + esc(x.note) : ""}</td><td>${x.safeWd != null ? fmt(x.safeWd) + " $" : "–"}</td></tr>`);
    o.push(`</table></div>`);
    // eredmény röviden (2026-12-05) – a részletes nézet a Papír fülön („Robot – eredmény”)
    for (const [a, x] of Object.entries(s.accounts || {})) if (x.pnl) { const p = x.pnl, c = v => `<b style="color:${v > 0.005 ? "#089981" : v < -0.005 ? "#F23645" : "#555"}">${v > 0.005 ? "+" : ""}${fmt(v)} $</b>`;
      o.push(`<p style="margin:.2em 0"><b>${esc(a)}</b>: ${p.open.length ? p.open.map(q => `${q.side.toUpperCase()} ${fmt(q.hype)} HYPE @ ${fmt(q.avgPx)}`).join(", ") : "nincs pozíció"} · lebegő ${c(p.upl)} · realizált ${c(p.realized)} · ${p.dayReal != null ? `ma realizált ${c(p.dayReal)}${p.dayEq != null ? ` · ma összesen (realizált + lebegő változása) ${c(p.dayEq)}` : ""}${s.stratDay ? ` · stratégia szerint ma ${c(s.stratDay.sum)}` : ""}` : `ma zárt ${c(p.today.realized)}`}</p>`); }
    // (v5.30–5.32) kártyatervek: nem élnek, csak PIN-re indulnak. Egy terv több részből is állhat (short + long); minden DCA, TP és a várható átlag látszik
    if (!ro) for (const d of s.terv || []) o.push(tervHtml(s, d, tm));
    if (!ro && s.n8) o.push(n8Html(s.n8));   // (2026-12-27) 8 jeles rendszer: állapot, belépők, kapcsoló (PIN)
    // (2026-12-10) nyitott körök, egyenként zárható (PIN)
    { const TR = (s.trades || []).filter(t => t.open > 0); if (TR.length) o.push(`<h3>Nyitott körök</h3>${TR.map(t => `<p style="margin:.2em 0">${esc(t.w)} <b>${t.dir > 0 ? "LONG" : "SHORT"}</b> ${fmt(t.open)} HYPE · átlag ${fmt(t.avg)} · TP ${fmt(t.tp)}${ro ? "" : ` <button data-cr="${t.id}">Kör zárása most (PIN)</button> <button data-crp="${t.id}">Egy részének zárása most (PIN)</button> <button data-crx="${t.id}">Egy részének zárása egy áron (PIN)</button>${t.tpk ? ` <button data-tpr="${t.id}">TP átállítása (PIN)</button>` : ""}${t.id > 900000 && t.next ? ` <button data-dcr="${t.id}">DCA áthelyezése (PIN)</button>` : ""}`}${(s.reszAr || []).filter(m => m.t0 === t.t0 && m.dir === t.dir).map(m => `<br>🎯 <b>${m.pct} %</b> zár ezen az áron: <b>${fmt(m.p)}</b> (${fmt(m.q > 0 ? m.q : Math.round(t.open * m.pct / 10) / 10)} HYPE, limit)${ro ? "" : ` <button data-crt="${t.id}">Törlés (PIN)</button>`}`).join("")}</p>`).join("")}`); }
    o.push(fullView(s));
    o.push(elemzesHtml(s, ro));   // (2026-12-17) Elemzés kártya
    // be- és kifizetés (2026-12-05): a robot az OKX-kivonatból magától felismeri; ha nem, itt rögzíthető (PIN)
    { const F = s.flows || [];
      o.push(`<h3>Befizetés, kivét</h3><p class="muted" style="margin:.2em 0">A robot az OKX-számlakivonatból 5 percen belül magától felismeri, és innentől az új tőkével méretez (a nyitott körök változatlanok). „Biztonságosan kivehető”: ennyi vehető ki úgy, hogy a mostani pozíciók ${(s.rules || 0) >= 4.76 ? "a stratégia stresszárán (long −75 %, de legalább −50 % és legfeljebb a 25-ös szintig; short 60 alatt +150 %, fölötte 150, de legalább +100 %) a tőke 60 %-án belül maradjanak" : "egy összeomlást (−50 % / +30 %) a tőke 90 %-án belül átvészeljenek"}. Kivenni a lezárt nyereségből érdemes, amikor kevés a nyitott kör.</p>`
        + (F.length ? `<div style="overflow-x:auto"><table><tr><th>Mikor</th><th>Számla</th><th>Mozgás</th><th>Forrás</th><th></th></tr>${F.slice().reverse().map(f => `<tr><td>${tm(f.t)}</td><td>${esc(f.to === "Külső" ? f.from : f.to)}</td><td>${f.to === "Külső" ? "kivét −" : "befizetés +"}${fmt(f.amt)} $</td><td>${esc(f.src || "")}</td><td><button data-fdel="${f.idx}">törlés (PIN)</button></td></tr>`).join("")}</table></div>` : `<p class="muted">Még nincs rögzített pénzmozgás.</p>`)
        + (ro ? "" : `<p><button data-r="flow">Kézi rögzítés (PIN)</button> <span class="muted">csak ha 10 percen belül nem jelent meg magától</span></p>`)); }
    if (s.mode === "dry") for (const a of s.actions || []) o.push(`<p class="muted"><b>${esc(a.sub)}</b> – kitenné: ${a.plan.length ? a.plan.map(esc).join("<br>") : "semmit"}</p>`);
    o.push(`<details><summary><b>Technikai napló</b> <span class="muted">(a robot nyers sorai – hibakereséshez)</span></summary><div style="font:12px monospace;max-height:50vh;overflow:auto">${(s.log || []).slice().reverse().map(e => `<div style="color:${/hiba|elutasítva|vész/.test(e.kind) ? "#b71c1c" : /figyelm|szünet/.test(e.kind) ? "#e65100" : "#333"}">${tm(e.t)} · ${esc(e.kind)} · ${esc(e.msg)}</div></details>`).join("")}</div>`);
  }
  el.innerHTML = o.join("");
  el.querySelectorAll("[data-sel]").forEach(b => b.onclick = () => { cur = +b.dataset.sel; last = null; err = null; draw(el); poll(el); });
  const add = el.querySelector("[data-add]"); if (add) add.onclick = () => { const name = prompt("A robot neve (pl. Soma):"); if (!name) return; const url = prompt("Cím (pl. https://soma-pc.xxxx.ts.net):"); if (!url) return; const token = prompt("Hozzáférési kód:") || "";
    const r = robots(); r.push({ name, url: url.trim(), token: token.trim() }); saveRobots(r); cur = r.length - 1; poll(el); };
  const del = el.querySelector("[data-del]"); if (del) del.onclick = () => { if (!confirm(`„${R().name}” törlése a listából?`)) return; const r = robots(); r.splice(cur, 1); saveRobots(r); cur = 0; poll(el); };
  const tk = el.querySelector("[data-tok]"); if (tk) tk.onclick = () => { const t = prompt(`Hozzáférési kód a(z) „${R().name}” robothoz:`, R().token || ""); if (t == null) return; const r = robots(); r[cur] = { ...R(), token: t.trim() }; saveRobots(r); poll(el); };
  bindElemzes(el, post); el.onelemzes = null; el.addEventListener("elemzes", () => draw(el), { once: true });
  el.querySelectorAll("[data-rtab]").forEach(b => b.onclick = () => { rtab = b.dataset.rtab; draw(el); });
  el.querySelectorAll("[data-rnap]").forEach(b => b.onclick = () => { rnap = b.dataset.rnap; draw(el); });
  el.querySelectorAll("[data-racc]").forEach(b => b.onclick = () => { racc = b.dataset.racc; draw(el); });
  el.querySelectorAll("[data-fdel]").forEach(b => b.onclick = () => { if (!confirm("Ez a pénzmozgás téves volt, törlöd?")) return; const pin = prompt("PIN:"); if (pin) post(el, "/flowdel", { pin, idx: +b.dataset.fdel }); });
  el.querySelectorAll("[data-cr]").forEach(b => b.onclick = () => { const t = ((last && last.trades) || []).find(x => x.id === +b.dataset.cr); if (!t) return;
    if (!confirm(`${t.w} ${t.dir > 0 ? "LONG" : "SHORT"} ${t.open} HYPE zárása piaci áron (a következő 5 perces gyertya után). Mehet?`)) return; const pin = prompt("PIN:"); if (pin) post(el, "/closeround", { pin, id: t.id }); });
  el.querySelectorAll("[data-crp]").forEach(b => b.onclick = () => { const t = ((last && last.trades) || []).find(x => x.id === +b.dataset.crp); if (!t) return;   // részzárás (2026-12-29)
    const x = prompt(`${t.w} ${t.dir > 0 ? "LONG" : "SHORT"} ${t.open} HYPE.\nHány százalékát zárjam most, piaci áron?`, "60"); if (!x) return; const pct = +x.trim().replace(",", ".").replace("%", ""); if (!(pct >= 5 && pct < 100)) return alert("5 és 99 közötti szám kell. Az egészhez a „Kör zárása most” gomb való.");
    const q = Math.round(t.open * pct / 10) / 10, p = last && +last.price, e = p > 0 ? (p - t.avg) * t.dir * q : null; if (!confirm(`${t.dir > 0 ? "LONG" : "SHORT"}: ${q} HYPE zárása MOST, piaci áron${e == null ? "" : ` (kb. ${e >= 0 ? "+" : ""}${e.toFixed(2)} $ díjak előtt)`}. Marad ${(t.open - q).toFixed(1)} HYPE, ugyanazzal a TP-szinttel és DCA-kkal. Mehet?`)) return; const pin = prompt("PIN:"); if (pin) post(el, "/closeround", { pin, id: t.id, pct }); });
  el.querySelectorAll("details[data-kep]").forEach(d => d.ontoggle = () => { kepNyit = d.open; });
  el.querySelectorAll("[data-crx]").forEach(b => b.onclick = () => { const t = ((last && last.trades) || []).find(x => x.id === +b.dataset.crx); if (!t) return;   // részzárás előre megadott áron (2026-12-29 19:16)
    const a = prompt(`${t.w} ${t.dir > 0 ? "LONG" : "SHORT"} ${t.open} HYPE, átlag ${t.avg}, TP ${t.tp ?? "–"}.\nMilyen áron zárjak belőle egy részt?`); if (!a) return; const px = +a.trim().replace(",", "."); if (!(px > 0)) return alert("Hibás ár."); const x = prompt("Hány százalékát?", "60"); if (!x) return; const pct = +x.trim().replace(",", ".").replace("%", ""); if (!(pct >= 5 && pct <= 95)) return alert("5 és 95 közötti szám kell.");
    const q = Math.round(t.open * pct / 10) / 10, e = (px - t.avg) * t.dir * q; if (!confirm(`${t.dir > 0 ? "LONG" : "SHORT"}: ${q} HYPE záró limit megy ki ${px}-on (kb. ${e >= 0 ? "+" : ""}${e.toFixed(2)} $ díjak előtt). Marad ${(t.open - q).toFixed(1)} HYPE, ugyanazzal a TP-szinttel és DCA-kkal. Ha előbb DCA töltődik, az akkori kör ${pct} %-a zár. Mehet?`)) return; const pin = prompt("PIN:"); if (pin) post(el, "/reszar", { pin, id: t.id, px, pct }); });
  el.querySelectorAll("[data-crt]").forEach(b => b.onclick = () => { if (!confirm("A beállított részzárás törlése. Mehet?")) return; const pin = prompt("PIN:"); if (pin) post(el, "/reszar", { pin, id: +b.dataset.crt, torol: true }); });
  el.querySelectorAll("[data-arm]").forEach(b => b.onclick = () => { const d = ((last && last.terv) || []).find(x => x.id === b.dataset.arm); if (!d) return; const P = d.reszek || [d];   // (v5.30–5.32) kártyaterv élesítése
    if (P.some(p => p.upd && !tervKor(last, p))) return alert("A módosítandó kör már nincs nyitva.");
    if (!confirm(`VALÓDI megbízások:\n\n${P.map(p => tervSzoveg(last, p)).join("\n\n")}${d.ki ? `\n\nKikerül: ${d.ki}` : ""}\n\nMehet?`)) return; const pin = prompt("PIN:"); if (pin) post(el, "/cardarm", { pin, id: d.id, h: d.h, reszek: P.length }); });
  el.querySelectorAll("[data-tpr]").forEach(b => b.onclick = () => { const t = ((last && last.trades) || []).find(x => x.id === +b.dataset.tpr); if (!t) return;   // (v5.27) TP átállítása
    const x = prompt(`${t.dir > 0 ? "LONG" : "SHORT"} ${t.open} HYPE, átlag ${t.avg}, mostani TP ${t.tp ?? "–"}.\nÚj TP az EGÉSZ maradékra:`); if (!x) return; const px = +x.trim().replace(",", "."); if (!(px > 0)) return alert("Hibás ár.");
    if (!confirm(`${t.dir > 0 ? "LONG" : "SHORT"} ${t.open} HYPE: TP ${px}, az egész kör itt zár (kb. +${((px - t.avg) * t.dir * t.open).toFixed(2)} $ díjak előtt). A többi TP törlődik, a DCA marad; ha közben DCA töltődik, a TP a kártya szabálya szerint változik. Mehet?`)) return; const pin = prompt("PIN:"); if (pin) post(el, "/tpround", { pin, id: t.id, px }); });
  el.querySelectorAll("[data-dcr]").forEach(b => b.onclick = () => { const t = ((last && last.trades) || []).find(x => x.id === +b.dataset.dcr); if (!t || !t.next) return;   // (2026-12-29) a következő DCA áthelyezése
    const x = prompt(`${t.dir > 0 ? "LONG" : "SHORT"} ${t.open} HYPE, átlag ${t.avg}.\nA következő DCA most: ${t.next.p} × ${t.next.q} HYPE.\nÚj ár:`); if (!x) return; const px = +x.trim().replace(",", "."); if (!(px > 0)) return alert("Hibás ár.");
    const Q = t.open + t.next.q, at = (t.open * t.avg + t.next.q * px) / Q; if (!confirm(`VALÓDI megbízás: a ${t.next.p} DCA helyett ${px} × ${t.next.q} HYPE. Ha teljesül: ${Q.toFixed(1)} HYPE, átlag ${at.toFixed(3)}. A mélyebb DCA-k és a TP szabálya nem változik. Mehet?`)) return; const pin = prompt("PIN:"); if (pin) post(el, "/dcaround", { pin, id: t.id, px }); });
  el.querySelectorAll("[data-n8b]").forEach(b => b.onclick = () => { const v = last && last.n8 && last.n8.beall; if (!v) return; const sz = (t, x) => { const s = prompt(t, String(x).replace(".", ",")); return s == null ? null : +s.trim().replace(",", "."); };
    const r = prompt("Rács: be vagy ki?", v.racs ? "be" : "ki"); if (r == null) return; if (!/^(be|ki)$/i.test(r.trim())) return alert("Csak be vagy ki."); const u = sz("Utolsó DCA szorzója (1–2):", v.utolso); if (u == null) return; const m = sz("Legkisebb belépő HYPE-ban (5–60):", v.minb); if (m == null) return; const s = sz("Méret szorzója (0,5–2):", v.szorzo); if (s == null) return; const g = sz("4. DCA a mínuszos zárás helyett, a kör méretének szorzója (0 = nincs, legfeljebb 2):", v.neg || 0); if (g == null) return;
    if (!confirm(`Rács: ${r.trim()}\nUtolsó DCA: ×${u}\nLegkisebb belépő: ${m} HYPE\nMéret: ×${s}\n4. DCA: ${g ? "×" + g : "nincs"}\n\nCsak az új körökre hat. Mehet?`)) return; const pin = prompt("PIN:"); if (pin) post(el, "/nyolc", { pin, beall: { racs: /^be$/i.test(r.trim()), utolso: u, minb: m, szorzo: s, neg: g } }); });
  el.querySelectorAll("[data-n8]").forEach(b => b.onclick = () => { const m = b.dataset.n8, T = { proba: "PRÓBA: a 8 jeles rendszer papíron fut, a tőzsdére semmit nem küld.", el: "ÉLESÍTÉS: a robot mostantól a 8 jeles rendszerrel, VALÓDI megbízásokkal kereskedik; a régi limitek kikerülnek.", kifut: "KIFUTTATÁS: új kör nem nyílik, a nyitott körök a szabályaik szerint zárnak.", ki: "KIKAPCSOLÁS: csak akkor lehet, ha nincs nyitott köre." };
    if (!confirm(T[m] + "\n\nMehet?")) return; const pin = prompt("PIN:"); if (pin) post(el, "/nyolc", { pin, mod: m }); });
  el.querySelectorAll("[data-r]").forEach(b => b.onclick = () => { const k = b.dataset.r;
    if (k === "stop") { if (confirm("Vészleállító: minden függő megbízás törlése, új nem nyílik (a pozíciók maradnak). Mehet?")) post(el, "/stop"); }
    else if (k === "pause") post(el, "/pause");
    else if (k === "update") { if (!confirm("Az új verzió telepítése: a robot a mostani ciklus után újraindul (kb. 1 perc). Mehet?")) return; const pin = prompt("PIN a frissítéshez:"); if (pin) post(el, "/update", { pin }); }
    else if (k === "flow") { const accs = Object.keys((last && last.accounts) || {}); const acc = prompt(`Melyik számla? (${accs.join(", ")})`, accs[0] || ""); if (!acc) return;
      const amt = prompt("Összeg dollárban – befizetés: pozitív (pl. 500), kivét: negatív (pl. -300):"); if (amt == null || !isFinite(+amt) || +amt === 0) return;
      if (!confirm(`${acc}: ${+amt > 0 ? "befizetés" : "kivét"} ${Math.abs(+amt)} $ rögzítése. Mehet?`)) return; const pin = prompt("PIN:"); if (pin) post(el, "/flow", { pin, acc: acc.trim(), amt: +amt }); }
    // (2026-12-18) Folytatás: ha a stratégia nagyobb pozíciót akar, mint ami a tőzsdén van (papíron nyílt kör), a robot előbb rákérdez
    else if (k === "resume") { const pin = prompt("PIN a folytatáshoz:"); if (!pin) return;
      (async () => { try { const r = await fetch(R().url.replace(/\/$/, "") + "/resume", { method: "POST", headers: hdr(), body: JSON.stringify({ pin }) }); const j = await r.json();
        if (r.status !== 409 || !j.paper) { alert(j.msg); return; }
        const L = j.paper.map(t => `• ${t.w} ${t.dir > 0 ? "LONG" : "SHORT"} ${t.open} HYPE (átlag ${t.avg})`).join("\n");
        if (confirm(`Szünet alatt papíron nyílt kör(ök) – a tőzsdén NINCS meg:\n${L}\n\nHa most folytatod, a robot ezeket PIACI ÁRON megnyitja.\n\nOK = előbb LEZÁROM őket, aztán folytat (ajánlott)\nMégse = nem zárom le`)) post(el, "/resume", { pin, closeFirst: true });
        else if (confirm("Biztosan folytatod lezárás nélkül? A robot a fenti köröket PIACI ÁRON megnyitja.")) post(el, "/resume", { pin, force: true });
      } catch (e) { alert("Nem sikerült: " + e.message); } })(); }
    else if (k === "closeall") { if (!confirm("MINDEN pozíció piaci zárása és a robot leállítása. Biztos?")) return; if (!confirm("Tényleg? Ez nem vonható vissza.")) return; const pin = prompt("PIN:"); if (pin) post(el, "/closeall", { pin }); } });
}
export function renderRobot(el) { if (!timer) { timer = setInterval(() => { if (el.isConnected && el.offsetParent) poll(el); }, 10000); } draw(el); poll(el); }

// ── KÁRTYATERV KIÍRÁSA (v5.32) ──
const tervKor = (s, p) => ((s && s.trades) || []).find(t => t.open > 0 && t.ck === p.upd);
function tervLabak(s, p) { const t = p.upd ? tervKor(s, p) : null; let q = t ? t.open : 0, c = t ? (t.ra || t.avg) * q : 0; const L = p.upd ? p.labak.slice(p.tolt || 1) : p.labak;
  return { t, L: L.map((l, i) => { q += l.q; c += l.p * l.q; const k = (p.upd ? (p.tolt || 1) + i : i); return { ...l, k, s: q, a: c / q, tps: k ? ((p.tpDca || []).filter(z => z.k <= k).sort((x, y) => y.k - x.k)[0] || { tps: p.tps }).tps : p.tps }; }) }; }
const tpSor = L => (L || []).map(z => `${fmt(z.p)} (${z.pct} %)`).join(" / ");
function tervResz(s, p) { const { t, L } = tervLabak(s, p), nev = `<b style="color:${p.dir > 0 ? "#089981" : "#F23645"}">${p.dir > 0 ? "LONG" : "SHORT"}</b>`;
  if (p.upd && !t) return `${nev}: a kör már nincs nyitva – ez a terv nem élesíthető`;
  return `${nev}${p.upd ? ` – a nyitott kör módosítása: ${fmt(t.open)} HYPE, átlag ${fmt(t.ra || t.avg)}; új belépő nincs<br>most kint: DCA ${(t.lab || []).map(l => `${fmt(l.p)} · ${fmt(l.q)}`).join(" / ") || "nincs"}, TP ${fmt(t.tp)}<br><b>TP:</b> ${p.tps.length ? tpSor(p.tps) : "változatlan"}` : ""}<br>${L.map(l => `<b>${l.k ? "DCA" + l.k : p.most ? "most, piaci áron" : "belépő (limit)"}</b> ${l.k || !p.most ? fmt(l.p) : ""} · ${fmt(l.q)} HYPE → ${fmt(+l.s.toFixed(1))} HYPE, átlag ${fmt(+l.a.toFixed(3))}<br><span class="muted">TP innen: ${tpSor(l.tps) || "változatlan"}</span>`).join("<br>")}${p.kieg ? `<br>részzárás után visszatöltés ${fmt(p.kieg.q)} HYPE-ra: ${fmt(p.kieg.p)}` : ""}${p.inval ? `<br>érvénytelen: 1 órás zárás ${fmt(p.inval)} ${p.dir > 0 ? "alatt" : "fölött"} (nem stop)` : ""}`; }
function tervHtml(s, d, tm) { const P = d.reszek || [d], jo = P.every(p => !p.upd || tervKor(s, p));
  return `<div style="background:#fff8e1;border:1px solid #ffb300;border-radius:6px;padding:6px 8px;margin:6px 0"><b>📝 Kártyaterv – NEM él</b> <span class="muted">(${tm(d.at)}, ${fmt(d.px)} $-os árnál)</span><br>${P.map(p => tervResz(s, p)).join(`<hr style="border:0;border-top:1px solid #ffb300;margin:6px 0">`)}${d.ki ? `<br><b>Kikerül helyette:</b> ${esc(d.ki)}` : ""}${d.note ? `<br><span class="muted">${esc(d.note)}</span>` : ""}${jo ? `<br><button data-arm="${esc(d.id)}">Kártya élesítése (PIN)</button>` : ""}</div>`; }
function tervSzoveg(s, p) { const { t, L } = tervLabak(s, p), n = L.length ? L[L.length - 1].s : t ? t.open : 0;
  return `${p.dir > 0 ? "LONG" : "SHORT"} ${p.upd ? `– a nyitott ${t.open} HYPE módosítása, új belépő nincs` : p.most ? "– most, piaci áron" : "– limit"}\n${L.map(l => `${l.k ? "DCA" + l.k : "belépő"}: ${l.k || !p.most ? l.p : "piaci"} · ${l.q} HYPE`).join("\n")}\nTP: ${p.tps.length ? p.tps.map(z => z.p).join(" / ") : "változatlan"}${p.kieg ? `\nrészzárás után visszatöltés ${p.kieg.q} HYPE-ra: ${p.kieg.p}` : ""}\nteljes kör legfeljebb ${+Math.max(n, p.kieg ? n - (t ? t.open : p.labak[0].q) + p.kieg.q : 0).toFixed(1)} HYPE`; }
