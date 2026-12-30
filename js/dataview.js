// Adatfül (HYPE / BTC / BNB adatok): a napi tervek számlánként, az előző napok, az ICT-forgatókönyvek és
// -értékelések, az indikátorok és a Gann-naptár – szövegesen, hogy a chart tiszta maradhasson.
import { arrowPlans } from "./drawings.js";
import { hetiTerv, tervMent, tervErtekel, tervHtml } from "./terv.js";
import { valasztasHtml, valasztasKot } from "./valasztas.js";
import { kovetkezo as NAPK, adatSzoveg as NAPA, datumSzoveg as NAPD, hirSav as NAPS } from "./naptar.js";
import { riskPerUnit } from "./grid.js"; import { idosikLap, lapHtml, smt, smtSzo } from "./engine/idosiklap.js";
import { SWAN, DEFAULT_BAL } from "./plans.js";
import { getPref, setPref } from "./store.js";
const fmtT = new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const fmtD = new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", month: "short", day: "numeric" });
const STATE = { "vár": "vár", "aktív": "aktív", "részben": "részben zárva", "védett": "pozitív stoppal", "lezárva": "lezárva", "lejárt": "lejárt" };
const ROLE = { full: "egyben zár (TP1)", split: "50/30/20 + SL+", swing: "swing (TP2/TP3/1D)" };
export const money = (x, sim) => x == null || !isFinite(x) ? "–" : `${x >= 0 ? "+" : ""}${x.toFixed(2)}${sim && sim.hype ? " $" : ""}`;
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const pct = x => x == null || isNaN(x) ? "–" : Math.round(x * 100) + "%";

export function biasText(info, f) {
  if (!info || !info.bias || !info.bias.dir) return "";
  const b = info.bias;
  return `${b.dir > 0 ? "Bull" : "Bear"} – célár: ${b.target != null ? f(b.target) : "–"}`;
}

export function renderData(el, key, inst, plans) {
  if (typeof document !== "undefined" && document.activeElement && el.contains(document.activeElement) && /^gann/.test(document.activeElement.id)) return;   // gépelés közben ne rajzolja újra
  const d = plans.data.get(key), info = d && d.info, hist = plans.history(key), sim = plans.sim(key);
  const dec = String(inst.tick).includes(".") ? String(inst.tick).split(".")[1].length : 0;
  const f = x => x == null || !isFinite(x) ? "–" : (+x).toFixed(dec);
  const out = [];
  const last = d && d.bars.length ? d.bars[d.bars.length - 1] : null;
  out.push(`<h2>${esc(inst.name)}</h2>`);
  out.push(`<p class="big">${last ? "Ár: <b>" + f(last.c) + "</b>" : "Adatok betöltése…"}${info && info.bias.dir ? ` · <b class="${info.bias.dir > 0 ? "up" : "dn"}">${esc(biasText(info, f))}</b> <span class="muted">(${esc(info.bias.src)})</span>` : ""}</p>`);

  // (2026-12-15) Heti terv: idő + ár + BTC előre, napokra bontva; naponta egyszer magától menti, a régieket kiértékeli
  let TERV = null;
  try { const bk = [...plans.data.keys()].find(k => /BTC/.test(k) && k !== key), bd = bk && plans.data.get(bk);
    TERV = info && d.bars.length ? hetiTerv(info, d.bars, bd && bd.bars) : null; if (TERV) tervMent(key, TERV);
    out.push(tervHtml(TERV, f, d && d.bars.length ? tervErtekel(key, d.bars) : [])); if (info && /HYPE/.test(key)) out.push(valasztasHtml(info, last && last.c, f)); } catch (e) { out.push(`<p class="muted">Heti terv: hiba – ${esc(e.message)}</p>`); }

  // napi tervek számlánként (a folyamatos rács kereskedései)
  const today = hist.length ? hist.filter(r => r.T === hist[0].T) : [];
  if (!hist.length) out.push(`<p class="muted">Még nincs rögzített terv (az Ázsia vége után, 06:00-kor készül).</p>`);
  for (const r of today) out.push(planTable(r, f, true, sim));
  const running = sim ? sim.trades.filter(t => t.day !== (hist[0] && hist[0].T) && ["aktív", "részben", "védett"].includes(t.state)) : [];
  if (running.length) out.push(`<h3>Korábbi napokról még futó kereskedések</h3>` + tradeTable(running, f, sim, true));
  const prev = hist.filter(r => !today.includes(r));
  if (prev.length) {
    // a nem HYPE eszközök méretezés nélkül (1 egység = 1 coin) futnak: összevethetőség kedvéért % és 17 000 $-os számlára
    // méretezve is (ugyanazzal a szabállyal, mint a HYPE: a teljes rács kibír egy SWAN-nyi – az árhoz mért – kedvezőtlen mozgást)
    const hy = plans.data.get("HYPE"), hyP = hy && hy.bars.length ? hy.bars[hy.bars.length - 1].c : null, swRel = hyP ? SWAN / hyP : 0.8;
    const bal = DEFAULT_BAL, cmp = sim && !sim.hype;
    out.push(`<h3>Előző napok</h3>${cmp ? `<p class="muted">Méretezés nélkül: 1 egység = 1 ${esc(inst.short || key)}. A % az egységnyi eredmény a belépő árához mérve; a „${Math.round(bal).toLocaleString("hu-HU")} $-os számlán” oszlop a HYPE-éval azonos méretezéssel (a rács ${Math.round(swRel * 100)} %-os kedvezőtlen mozgást is kibír), kereskedésenként.</p>` : ""}` +
      `<table><tr><th>Nap</th><th>Irány</th><th>Alap entry</th><th>Kereskedések</th><th>Nettó eredmény${cmp ? " (1 egység)" : ""}</th>${cmp ? `<th>%</th><th>${Math.round(bal).toLocaleString("hu-HU")} $-os számlán</th>` : ""}</tr>`);
    for (const r of prev) {
      const net = r.trades.reduce((s, t) => s + t.realized - t.fees, 0), cnt = {};
      for (const t of r.trades) cnt[t.state] = (cnt[t.state] || 0) + 1;
      let extra = "";
      if (cmp) {
        const scaled = r.trades.reduce((s, t) => s + (t.realized - t.fees) * (t.legs ? bal / 1.1 / riskPerUnit(t.dir, t.legs, t.legs[0].p * swRel) : 0), 0);
        const p0 = r.plan.entry.p;
        extra = `<td>${p0 ? (net >= 0 ? "+" : "") + (net / p0 * 100).toFixed(2) + "%" : "–"}</td><td>${scaled >= 0 ? "+" : ""}${scaled.toFixed(2)} $</td>`;
      }
      out.push(`<tr><td>${esc(r.day)}</td><td class="${r.plan.dir > 0 ? "up" : "dn"}">${r.plan.dir > 0 ? "LONG" : "SHORT"}</td><td>${f(r.plan.entry.p)}</td>` +
        `<td>${Object.entries(cnt).map(([k, v]) => `${v} ${esc(STATE[k] || k)}`).join(", ")}</td><td>${money(net, sim)}</td>${extra}</tr>`);
    }
    out.push(`</table>`);
  }

  // a rajzolt nyilak értelmezése (az elemzésed): 1. nyíl vége = entry, a többi = DCA
  const ap = arrowPlans(key, Date.now() - 4 * 86400000);
  if (ap.long.length || ap.short.length) {
    out.push(`<h3>A rajzod szerint (nyilak, utolsó 4 nap)</h3><p class="muted">A lefelé mutató nyíl vége long belépő, a felfelé mutatóé short; az első a belépő, a többi a DCA. Mellette a terv legközelebbi szintje (1%-on belül).</p>`);
    const lv = hist[0] ? [...(hist.find(r => r.plan.dir > 0) || hist[0]).plan.levels, ...(hist.find(r => r.plan.dir < 0) || hist[0]).plan.levels] : [];
    const near = x => { const l = lv.filter(v => Math.abs(v.p - x) <= x * 0.01).sort((a, b) => Math.abs(a.p - x) - Math.abs(b.p - x))[0]; return l ? `${f(l.p)} – ${esc(l.why)}` : "–"; };
    const rows = [];
    for (const [k, side, cls2] of [["long", "LONG", "up"], ["short", "SHORT", "dn"]]) ap[k].forEach((a, i) => rows.push(`<tr><td class="${cls2}">${side}</td><td>${i ? "DCA" + i : "entry"}</td><td>${f(a.p)}</td><td>${near(a.p)}</td></tr>`));
    out.push(`<table><tr><th>Irány</th><th>Láb</th><th>A nyíl vége</th><th>Legközelebbi szint</th></tr>${rows.join("")}</table>`);
  }

  // ICT
  if (info && info.nr && info.nr.scenarios && info.nr.scenarios.length) {
    out.push(`<h3>ICT-forgatókönyvek (ma, 1h)</h3><ol>`);
    for (const s of info.nr.scenarios) out.push(`<li><b>${esc(s.title)}</b> ${s.dir > 0 ? "↑" : s.dir < 0 ? "↓" : "↔"} · esély ${pct(s.prob)}` +
      `${s.target != null ? ` · cél ${f(s.target)}${s.tag ? " (" + esc(s.tag) + ")" : ""}` : ""}${s.votes ? " · " + esc(s.votes.text) + (s.votes.names ? " (" + esc(s.votes.names.join(", ")) + ")" : "") : ""}</li>`);
    out.push(`</ol>`);
  }
  // (2026-12-30) az értékelés 15 perces gyertyákból: 1 óráson a 9:30–11:00 NY-ablakba csak a 10 órás gyertya fért. A napi sablon iránya mérve önmagában nem jel (munka/ict-ertekeles-1230, két program).
  const nrP = d && d.info15 && d.info15.nrPast && d.info15.nrPast.length ? d.info15.nrPast : info && info.nrPast;
  if (nrP && nrP.length) {
    out.push(`<h3>ICT-értékelések (előző napok, ${nrP === (info && info.nrPast) ? "a chart gyertyáiból" : "15m"})</h3><p class="muted" style="margin:.2em 0">A napi sablon iránya önmagában nem jel: 514 napból 240-szer lett jó 22:00-ig (47 %). Többet mond, hogy a tegnapi aljat / csúcsot kisöpörte-e (New York-i forduló, lent).</p><ul>`);
    for (const p of nrP.slice().reverse()) out.push(`<li class="${p.ok ? "up" : "dn"}">${esc(fmtD.format(p.t))}: ${esc(p.text)}</li>`);
    out.push(`</ul>`);
  }

  // (2026-12-30) Idősíkok lapja: minden idősík a saját gyertyáiból, aztán egyeztetve – csak kijelzés
  if (d && d.bars5 && d.bars5.length && /HYPE/.test(key)) try { const now = Date.now(), z = (X, ms) => (X || []).filter(b => b.t + ms <= now), X = d.btc ? [["4h", "bars4", 144e5], ["1h", "bars", 36e5], ["15p", "bars15", 9e5]].map(([tf, k, ms]) => smtSzo(smt(z(d[k], ms), z(d.btc[tf], ms)), tf)) : [];
    out.push(lapHtml(idosikLap({ "1D": d.daily, "4h": d.bars4, "1h": d.bars, "15p": d.bars15, "5p": d.bars5 }, now), X)); } catch (e) { out.push(`<p class="muted">Idősíkok lapja: hiba – ${esc(e.message)}</p>`); }

  // indikátorok
  if (info) {
    const o = info.osc || {}, rows = [];
    if (o.rsi != null) rows.push(["RSI(14), 1h", `${o.rsi.toFixed(1)} ${esc(o.rsiState || "")}`]);
    if (o.k != null) rows.push(["KDJ", `K ${o.k.toFixed(1)} · D ${o.d.toFixed(1)} · J ${o.j.toFixed(1)}`]);
    if (o.ema) rows.push(["EMA 50 / 100 / 200", Object.values(o.ema).map(f).join(" / ")]);
    if (info.st) rows.push(["Supertrend", `${info.st.trend > 0 ? "emelkedő" : "eső"} · vonal ${f(info.st.line)}`]);
    if (info.pd) rows.push(["Premium / discount", `${info.pd.premium ? "premium" : "discount"} · egyensúly ${f(info.pd.eq)}`]);
    if (info.wy) rows.push(["Wyckoff, 1h", `${esc(info.wy.type)} · ${esc(info.wy.phase)} fázis${info.wy.events && info.wy.events.length ? " · " + esc(info.wy.events.join(", ")) : ""}${info.wy.target != null ? " · cél " + f(info.wy.target) : ""}`]);
    if (info.week && info.week.length) rows.push(["Heti ICT-profil", info.week.map(w => `<b>${esc(w.name)}</b>${w.text ? `<br><span class="muted">${esc(w.text)}</span>` : ""}`).join("<br>")]);
    { const N = info.profil && info.profil.nap, x = (a, b) => `${b.egy ? "<b>" : ""}${esc(b.text)}${b.egy ? " · egységes</b>" : ""} · ${f(b.p)}${b.meg ? " · ma már megvolt" : ""}`;
      if (N) { rows.push(["Napi ICT-profil", `<b>${esc(N.nev)}</b>${N.S && !N.kesz ? " (London még tart)" : ""}${N.sorok.length ? "<br>" + N.sorok.map(s => x(0, s)).join("<br>") + `<br><span class="muted">London végétől 23:00-ig (téli idő), a HYPE 419 napjából</span>` : ""}`]);
        if (N.ford) rows.push(["New York-i forduló", `<b${N.ford.sop ? ` class="${N.ford.dir > 0 ? "up" : "dn"}"` : ""}>${esc(N.ford.nev)}</b> · tegnapi ${N.ford.dir > 0 ? "alj" : "csúcs"} ${f(N.ford.pd)} · cél ${f(N.ford.cel)}, aztán ${f(N.ford.cs)}${N.ford.text ? `<br><span class="muted">${esc(N.ford.text)}</span>` : ""}`]);
        if (N.cel.length) rows.push(["Milána-célok", N.cel.map(s => x(0, s)).join("<br>") + `<br><span class="muted">visszatért-e ide az ár London vége után, ugyanekkora távolságból</span>`]); } }
    { const H = NAPS(d && d.bars15); if (H) rows.push(["Hír előtti sáv", `<b>${esc(H.nev)}</b> · ${NAPD(H.t)}<br>${H.utana ? "a hír előtti" : "az utolsó"} 4 óra: ${f(H.lo)} – ${f(H.hi)}${H.utana ? ` · a hír ${H.elso ? `kiszedte ${H.elso}` : "még egyik szélét sem szedte ki"}` : ""}<br><span class="muted">a hír gyakran előbb az egyik szélt szedi ki; söprés és 5p szerkezetváltás után 72 esetből 42-ben a túlsó szélig ment (csak kijelzés)</span>`]); }
    if (info.forecast && info.forecast.length) rows.push(["Várható ár", info.forecast.map(x => `${f(x.p)} (${esc(x.src)})`).join(", ")]);
    const nr = d && d.info15 && d.info15.nyrev;
    rows.push(["NY reversal jel (15m)", nr ? `<b class="${nr.dir > 0 ? "up" : "dn"}">${nr.dir > 0 ? "bull" : "bear"}</b> · ${fmtT.format(nr.t)} · kisöpört egyezésvonal ${f(nr.line)} (${esc(nr.codes.join("·"))}) · volumen ${nr.vol.toFixed(1)}×${nr.div ? " · volumen-divergencia megerősíti" : ""}` : "ma még nincs"]);
    if (info.voldiv && info.voldiv[0]) rows.push(["Volumen-divergencia (utolsó)", `${info.voldiv[0].bear ? "bear" : "bull"}${info.voldiv[0].t ? " · " + fmtT.format(info.voldiv[0].t) : ""}`]);
    if (rows.length) out.push(`<h3>Indikátorok</h3><table class="tor">${rows.map(([a, b]) => `<tr><th>${a}</th><td>${b}</td></tr>`).join("")}</table>`);
    const g = [], gn = info.gannNow;
    if (info.gannYear) g.push(`<li><b>Év:</b> ${esc(info.gannYear)}</li>`);
    if (gn) g.push(`<li><b>Most:</b> ${gn.strong ? `<b class="up">erős Gann-ablak</b> (súly ${gn.w})` : `súly ${gn.w}${gn.w ? " – gyenge, nem erős ablak" : ""}`}${gn.why && gn.why.length ? " · " + gn.why.map(esc).join("; ") : ""}</li>`);
    if (gn && gn.info && gn.info.length) g.push(`<li class="muted"><b>Info:</b> ${gn.info.map(esc).join("; ")}</li>`);
    const sd = info.gannDays || [], grp = [];
    for (const d of sd) { const l = grp[grp.length - 1]; if (l && d.t - l.t2 <= 86400000) { l.t2 = d.t; l.w = Math.max(l.w, d.w); for (const x of d.why) l.why.add(x); } else grp.push({ t1: d.t, t2: d.t, w: d.w, why: new Set(d.why) }); }
    if (grp.length) g.push(`<li><b>Erős Gann-ablakok (60 nap):</b><ul>${grp.slice(0, 8).map(x => `<li>${esc(fmtD.format(x.t1))}${x.t2 > x.t1 ? "–" + esc(fmtD.format(x.t2)) : ""} · súly ${x.w}: ${[...x.why].map(esc).join("; ")}</li>`).join("")}</ul></li>`);
    else g.push(`<li class="muted">A következő 60 napban nincs erős Gann-ablak.</li>`);
    if (info.gannInfo && info.gannInfo.length) g.push(`<li class="muted"><b>Hold / Merkúr (csak információ):</b> ${info.gannInfo.map(e => `${esc(fmtD.format(e.t1))}: ${esc(e.text.replace(" – csak információ", ""))}`).join("; ")}</li>`);
    out.push(`<h3>Gann-naptár</h3><ul>${g.join("")}</ul><p class="muted">Erős ablak = több Gann-vetítés egybeesése (súly ≥ 4): a nagy csúcsoktól/aljaktól számolt 90/180/270/360 nap (3), 120/144/240 (2), 30/45/60 (1), a hónap 2-a ±1 nap (2), évforduló és saját dátum (2), szezonális dátum (1). Csak az erős ablak számít IDŐ-tényezőnek az egyezésben. Mérés: a HYPE nagy fordulóinak 42 %-a esett erős ablakba (a napok 24 %-a erős), a BTC-n nem jött ki hatás.</p>` +
      `<p><b>Saját Gann-dátumok:</b> ${(getPref("gann.user", [])).map((u, i) => `<span class="chip">${esc(u.d)} ±${u.tol ?? 2}${u.note ? " " + esc(u.note) : ""} <button data-gdel="${i}">✕</button></span>`).join(" ") || "<span class='muted'>nincs</span>"}<br>` +
      `<input type="date" id="gannD"> ± <input type="number" id="gannT" value="2" min="0" max="5" style="width:3em"> nap <input id="gannN" placeholder="megjegyzés" style="width:9em"> <button id="gannAdd">Hozzáad</button></p>`);
  }
  // (2026-12-15) gazdasági naptár: a következő 12 esemény a várható és az előző értékkel; értesítés engedélyezése
  try { const ev = NAPK(12);
    out.push(`<h3>Gazdasági naptár</h3><ul>${ev.map(e => `<li><b>${esc(NAPD(e.t))}</b> · ${esc(NAPA(e))}${e.r && e.r.forras ? ` <span class="muted">(${esc(e.r.forras)})</span>` : ""}</li>`).join("")}</ul>` +
      `<p class="muted">Figyelmeztetés: a Papír fül vészjelző sávjában 24 órán belül, 1 órán belül és az eseménykor. Rendszerértesítés (amíg az app nyitva van): ` +
      (typeof Notification === "undefined" ? "ezen az eszközön nem elérhető." : Notification.permission === "granted" ? "<b>engedélyezve</b>." : `<button id="napErt">engedélyezés</button>`) +
      ` Csak jelzés – a stratégia eseménykereskedése a saját szabályai szerint fut.</p>`); } catch (e) { out.push(`<p class="muted">Naptár hiba: ${esc(String(e.message || e))}</p>`); }
  el.innerHTML = out.join("");
  if (info && /HYPE/.test(key)) try { valasztasKot(el, info, last && last.c); } catch (e) { /* nem baj */ }
  { const b = el.querySelector("#tervMent"); if (b) b.onclick = () => { b.textContent = tervMent(key, TERV, true) ? "elmentve" : "nem sikerült"; b.disabled = true; }; }
  { const b = el.querySelector("#napErt"); if (b) b.onclick = () => Notification.requestPermission().then(p => { b.textContent = p === "granted" ? "engedélyezve" : "nincs engedély"; b.disabled = true; }); }
  // saját Gann-dátumok: a motor a következő számolásnál (élő adatnál pár másodpercen belül) már figyelembe veszi
  const add = el.querySelector("#gannAdd");
  if (add) add.onclick = () => { const d0 = el.querySelector("#gannD").value; if (!d0) return;
    const list = getPref("gann.user", []); list.push({ d: d0, tol: Math.max(0, Math.min(5, +el.querySelector("#gannT").value || 0)), note: el.querySelector("#gannN").value.trim() });
    setPref("gann.user", list.sort((a, b) => a.d < b.d ? -1 : 1)); add.textContent = "Hozzáadva ✓ (a következő számolásnál él)"; };
  for (const b of el.querySelectorAll("[data-gdel]")) b.onclick = () => { const list = getPref("gann.user", []); list.splice(+b.dataset.gdel, 1); setPref("gann.user", list); b.parentElement.remove(); };
}

function planTable(r, f, full, sim) {
  const p = r.plan, side = p.dir > 0 ? "LONG" : "SHORT", cls = p.dir > 0 ? "up" : "dn";
  return `<h3 class="${cls}">${side} – ${esc(r.day)}${r.primary ? " · valószínűbb irány" : ""}${p.revised ? " · London után frissítve" : ""}</h3>` +
    `<p class="muted">Alap (entry 1) oka: ${esc(p.entry.why)}${p.why ? " · " + esc(p.why) : ""}${p.prob != null ? " · esély " + pct(p.prob) : ""}${p.votes ? " · " + esc(p.votes) : ""}</p>` +
    (r.trades.length ? tradeTable(r.trades.filter(t => t.state !== "lejárt" || t.filled), f, sim, false) : `<p class="muted">Nincs kereskedés.</p>`);
}

export function tradeTable(trades, f, sim, showDay) {
  const h = [`<table class="plan"><tr>${showDay ? "<th>Nap</th>" : ""}<th>Számla</th><th>Irány</th><th>Állapot</th><th>Szerep</th><th>Egység</th><th>Entry</th><th>DCA1</th><th>DCA2</th><th>DCA3</th><th>Átlag / menny.</th><th>TP1 (15m)</th><th>TP2 (1h)</th><th>TP3 (4h)</th><th>Swing (1D)</th><th>SL+</th><th>Nettó</th></tr>`];
  for (const t of trades) {
    const ok = (x, done) => `${f(x)}${done ? " ✓" : ""}`;
    h.push(`<tr>${showDay ? `<td>${esc(fmtD.format(t.day))}</td>` : ""}<td>${t.acc}</td><td class="${t.dir > 0 ? "up" : "dn"}">${t.dir > 0 ? "long" : "short"}</td><td>${esc(STATE[t.state] || t.state)}</td><td>${t.role ? esc(ROLE[t.role]) : "–"}</td>` +
      `<td>${sim && sim.hype ? t.unit + " HYPE" : "–"}</td>` +
      t.legs.map((l, i) => `<td>${ok(l.p, i < t.filled)}</td>`).join("") +
      `<td>${t.avg != null ? f(t.avg) + (sim && sim.hype ? " / " + t.qty.toFixed(1) : "") : "–"}</td>` +
      (t.tps || [null, null, null, null]).map((x, i) => `<td title="${esc(x && x.why)}">${x && t.shares[i] ? ok(x.p, t.tpHit.includes(i)) + ` <span class="muted">${Math.round(t.shares[i] * 100)}%</span>` : "–"}</td>`).join("") +
      `<td>${t.stop != null ? f(t.stop) : "–"}</td><td>${t.exits.length || t.fills.length ? money(t.realized - t.fees + (t.unreal || 0), sim) + (t.unreal ? ' <span class="muted">(nyitott)</span>' : "") : "–"}</td></tr>`);
  }
  h.push(`</table>`);
  return h.join("");
}
