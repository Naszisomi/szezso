// Papírkereskedés fül (a TradingView papírkereskedése mintájára), HYPE: a folyamatos rács végigjátszott
// kereskedései számlánként – pozíciók, megbízások, lezárt kereskedések, egyenlegtörténet, elemzés, egyenlegek.
import { ACC_NAMES } from "./grid.js";
import { getPref, setPref } from "./store.js";
import { downloadBackup, restore } from "./backup.js";
import { cloudState, signIn, signOut, syncNow, loadFromCloud, dismissOffer, onCloud, refreshRobot } from "./cloud.js";
import { DEFAULT_BAL, ALL_ACC, SWAN, RULES, RISK_DEF, DEF_ALLOC, CAND_NAME } from "./plans.js";
import { updateJournal, journalView, loadJournal } from "./journal.js";
import { mexcFutures, mexcSpot, binanceFutures, kucoinSpot, bitgetSpot, hyperliquidPerp, hlFunding } from "./hl.js";
import { okxDerivs } from "./okx.js";
import { ofContext, ofHint } from "./ofhint.js";
import { veszHtml } from "./vesz.js";
import { FIRST0 as FIRST0_, OPTC as OPTC_ } from "./optc.js";
import { VENUES, venue } from "./plans.js";
// (2026-12-17, Zsófi: „Állítsd.”) a papír K1 a Zsófirobothoz igazodik (összevetés, kézi zárások) – ha annak még nincs állapota a Drive-on, Soma robotjához
const myRobot = () => { const c = cloudState(); return c.robot2 && c.robot2.data ? c.robot2 : c.robot; };

const fmtT = new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
const fmtTY = new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
// a pozitív stop a kör típusától függően más mezőben van (SB-rács TP1 után: stop; DCA-s körök: be / be2 / rkBe) – a kijelzés mindet mutatja
const slOf = t => t.stop ?? t.be2 ?? t.rkBe ?? t.be ?? null;
const usd = (x, sign = true) => !isFinite(x) ? "–" : `${sign && x >= 0 ? "+" : ""}${x.toLocaleString("hu-HU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`;
const cls = x => x >= 0 ? "up" : "dn";
const OPEN = ["aktív", "részben", "védett"];
let acc = "Összes", sub = "pos", mode = "all", view = "naplo";
const KIND_OF = { ossz: "ossz", h18: "h18", h24: "h24", y1: "y1" }, KIND_TXT = { y1: "1 év – minden kereskedés (a mostani szabályokkal; új kör csak az utolsó 365 napban)", elo: "Élő, a teljes előzménnyel", eloB: "Élő (B)", ossz: "180 nap + élő", h18: "18 hónap + élő", h24: "2 év + élő", h18B: "18 hónap + élő (B)", h24B: "2 év + élő (B)", osszB: "180 nap + élő (B)" };

let PL = null, RR = null, fundHooked = false;
// v4.69 (Zsófi, 2026-12-04): a „Miért nyílt” oszlop az SB-rács köreinél is kiír indoklást (az ablak és a belépő szintje)
const whyOf = t => t.why || (t.legs && t.legs[0] && t.legs[0].why ? `${t.safe ? "Biztos kör" : t.ido ? "Gyors esés DCA" : t.hg ? "Kísérő short" : "SB-rács"}${t.window ? " (" + t.window + ")" : ""}: ${t.legs[0].why.replace(/^entry\b/, "belépő")}` : "–");
export function renderPaper(el, plans, key, rerender) {
  PL = plans; RR = rerender;
  if (!fundHooked && typeof document !== "undefined") { fundHooked = true; document.addEventListener("szezso:fund", () => { if (RR) RR(); }); }
  if (!globalThis.__abHooked && typeof document !== "undefined") { globalThis.__abHooked = true;
    document.addEventListener("click", e => { const r = e.target.closest && e.target.closest("[data-recalc]"); if (r && PL) { const k = r.dataset.recalc; r.disabled = true; r.textContent = "számol…";
      Promise.all([PL._prepOssz("HYPE", k, true), PL._prepOssz("HYPE", k + "B", true)]).catch(() => {}).then(() => { if (RR) RR(); }); } });
    document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-ab]"); if (b) { setPref("paper.abView", b.dataset.ab); if (RR) RR(); } });
    document.addEventListener("change", e => { const i = e.target.closest && e.target.closest("[data-livestart]"); if (i && i.value) { const t = new Date(i.value).getTime(); if (isFinite(t)) { setPref("paper.liveStart", t); if (PL) { PL.sims.clear(); PL.simBc = null; if (PL.osszSims) { delete PL.osszSims.elo; delete PL.osszSims.eloB; } } if (RR) RR(); } } }); }
  // 2026-12-08 (Zsófi: „a papírt időpontokban igazítsd Somáéhoz, és az árat is – így lesz pontos összehasonlítási alapunk”): ha a robot egy cross
  //  számlán fut, a papír ugyanazzal a virtuális tőkével számol, mint a robot motorja (Fő/Al1 = a robot átálláskori tőkéje fele-fele, a többi 0) –
  //  így a papír K1 köre ugyanakkora, mint a roboté; az eltérés csak a végrehajtás (időpont, ár, díj). Kikapcsolható: paper.robotAlign = 0.
  //  (2026-12-13, Zsófi: „valami az enyémnél összekeveredett”) CSAK a demó robothoz igazít: az éles robot (kis, valódi tőke) nem írja felül a papír
  //  tőkéjét. Ha a papír már az éles robothoz igazodott, visszaáll az igazítás előtti tőkére (ha nincs mentve: Fő 51 000 + Al1 51 000).
  { const R0 = myRobot(), rd0 = R0 && R0.data, ob = rd0 && rd0.oneBal, live = rd0 && rd0.mode === "live";
    const reset = nb => { setPref("paper.bal7", nb); plans.sims && plans.sims.clear && plans.sims.clear(); plans.osszSims = {}; setTimeout(() => { try { plans.runSim(key); } catch {} rerender(); }, 0); };
    if (ob && getPref("paper.robotAlign", 1)) { const cur = plans.balances(), want = Object.fromEntries(ALL_ACC.map(a => [a, ob[a] != null ? Math.round(ob[a] * 100) / 100 : 0])), same = ALL_ACC.every(a => Math.abs((cur[a] || 0) - want[a]) <= 0.5);
      if (live) { if (same) { const bk = getPref("paper.balPreAlign", null); reset(bk && typeof bk === "object" ? bk : { ...DEF_ALLOC }); } }
      else if (!same) { if (!getPref("paper.balPreAlign", null)) setPref("paper.balPreAlign", cur); reset(want); } } }
  // (2026-12-11, Zsófi: „kézi zárások szinkronja”) a robot „Kör zárása most” zárásait a papír is átveszi (ugyanaz a kör, ugyanakkor zár) – a robottal
  //  igazított papírnál; ha új tétel jön, a papír újraszámol
  { const R0 = myRobot(), mc = R0 && R0.data && R0.data.manualClose;
    if (Array.isArray(mc) && mc.length && getPref("paper.robotAlign", 1)) { const loc = getPref("paper.manualClose", []), L = Array.isArray(loc) ? loc : [];
      const add = mc.filter(m => !L.some(x => x.t0 === m.t0 && x.dir === m.dir));
      if (add.length) { setPref("paper.manualClose", L.concat(add.map(m => ({ ...m, from: "robot" })))); plans.sims && plans.sims.clear && plans.sims.clear(); plans.osszSims = {}; setTimeout(() => { try { plans.runSim(key); } catch {} rerender(); }, 0); } } }
  const live = plans.sim(key), bal = plans.balances(), f = x => (+x).toFixed(3);
  if (!live) { el.innerHTML = `<p class="muted">Adatok betöltése…</p>`; return; }
  // összimuláció: az 55 napos visszamérés + az élő adat (külön számolva, a mostani szabályokkal)
  if (!KIND_OF[view] && view !== "naplo") view = "naplo";
  const ELO = view === "naplo" && RULES.v >= 4.66, OS = !!KIND_OF[view] || ELO, KIND = ELO ? "elo" : KIND_OF[view];
  let sim = live;
  if (OS) {
    sim = plans.simOssz(key, KIND);
    if (!sim) {
      el.innerHTML = `<h2>Papírkereskedés – HYPE</h2>${viewTabs(view)}<p class="muted">Számolás (${KIND_TXT[KIND]})… <b id="ossz-prog-${KIND}">0 %</b> – közben a felület használható.</p>`;
      bindViews(el, rerender);
      plans.prepOssz(key, KIND).then(() => rerender()).catch(e => { el.insertAdjacentHTML("beforeend", `<p class="dn">Hiba: ${String(e.message || e)}</p>`); });
      return;
    }
  }
  // A / B: a teljes kijelzés a B változat szerint is megnézhető (Zsófi, 2026-12-03 – „a b legyen lebontva”)
  const AB = getPref("paper.abView", "B"), simA = sim, ALT = RULES.v >= 4.67 ? "A" : "B";   // v4.67-től élesben a B, az A az összehasonlítás
  if (AB === ALT) { const sb2 = OS ? plans.simOssz(key, KIND + "B") : plans.simB(key);
    if (sb2) sim = sb2;
    else if (OS) { el.innerHTML = `<h2>Papírkereskedés – HYPE (${RULES.v >= 4.69 ? "K2" : "B"} változat)</h2>${viewTabs(view)}<p class="muted">Az összehasonlító változat számolása (${KIND_TXT[KIND]})… 2–4 perc. <button data-ab="${ALT === "A" ? "B" : "A"}">Vissza</button></p>`; bindViews(el, rerender);
      if (!plans.abBusy) { plans.abBusy = true; plans.prepOssz(key, KIND + "B").then(() => { plans.abBusy = false; rerender(); }).catch(() => { plans.abBusy = false; }); } return; } }
  const V4 = RULES.v >= 4;
  if (V4 && !["all", "sb", "rk", "safe"].includes(mode)) mode = "all";
  const ext = !V4 && mode === "ext", sb = !V4 && (mode === "sb" || ext), all = mode === "all", sbs = sim.sb || { trades: [], events: [] };
  // élő napló (befagyasztott) vagy újraszámolt (a mostani szabályokkal az egész múlt)
  // v4.2: egy változat – az „Élő” a mostani szabályokkal a kezdettől újraszámolt; a napló csak a háttérben rögzít (exporthoz)
  const jv = journalView(updateJournal(live, bal, RULES), live), J = false;
  const rss = sim.rsi || { trades: [], events: [] }, rsiM = mode === "rsi";
  const isRsi = t => t.kind === "rsi" || t.window === "RSI", rsiE = e => /^RSI /.test(e.why || "");
  const gT = J ? jv.trades.filter(t => t.acc !== "SB" && !isRsi(t)) : sim.trades, sT = J ? jv.trades.filter(t => t.acc === "SB") : sbs.trades;
  const gE = J ? jv.events.filter(e => e.acc !== "SB" && !rsiE(e)) : sim.events, sE = J ? jv.events.filter(e => e.acc === "SB") : sbs.events;
  const rT = J ? jv.trades.filter(isRsi) : rss.trades, rE = J ? jv.events.filter(rsiE) : rss.events;
  const B = J ? { ...bal, ...jv.startBal } : (OS && sim.balUsed) || bal;
  const isExt = t => !!t.ext || t.window === "Extrém izo";
  const extE = e => /^Extrém izo/.test(e.why || "");
  const src = rsiM ? { trades: rT, events: rE } : ext ? { trades: sT.filter(isExt), events: sE.filter(extE) } : sb ? { trades: sT.filter(t => !isExt(t)), events: sE.filter(e => !extE(e)) } : all ? { trades: [...gT, ...rT, ...sT], events: [...gE, ...rE, ...sE].sort((a, b) => a.t - b.t) } : { trades: gT, events: gE };
  // v4: az SB-rács körei a saját számlájukon (sub) – SB nézetben számlánként is szűrhető
  const subOf = x => x.sub || x.acc;
  const mine = t => (sb && V4 && !ext) ? (acc === "Összes" || subOf(t) === acc) : (sb || all || rsiM || acc === "Összes" || t.acc === acc);
  // v4: minden kör az SB-motorból jön; fajta szerint (SB-rács / RSI-KDJ / biztos) és számlánként szűrhető
  if (V4) {
    const kindOf = t => t.rk || t.window === "RSI-KDJ + alakzat" ? "rk" : t.safe || /^Biztos/.test(t.window || "") ? "safe" : "sb";
    const T4 = J ? jv.trades : sbs.trades, E4 = J ? jv.events : sbs.events, ids = new Map(T4.map(t => [t.id, t]));
    const okT = t => (mode === "all" || kindOf(t) === mode) && (acc === "Összes" || subOf(t) === acc);
    const okE = e => { const t = ids.get(e.trade); return (mode === "all" || (t && kindOf(t) === mode)) && (acc === "Összes" || subOf(e) === acc); };
    src.trades = T4; src.events = E4; src.okT = okT; src.okE = okE; src.ord = sbs.trades.filter(okT);
  }
  const trades = V4 ? src.trades.filter(src.okT) : src.trades.filter(mine), events = V4 ? src.events.filter(src.okE) : src.events.filter(e => (sb && V4 && !ext) ? (acc === "Összes" || subOf(e) === acc) : (sb || all || rsiM || acc === "Összes" || e.acc === acc));
  const ordTrades = V4 ? src.ord : (rsiM ? rss.trades : ext ? sbs.trades.filter(isExt) : sb ? sbs.trades.filter(t => !isExt(t)) : all ? [...sim.trades, ...rss.trades, ...sbs.trades] : sim.trades).filter(mine);     // élő megbízások: mindig a mostani szabályokból
  const XFL = getPref("paper.transfers", []), xnet = a => (Array.isArray(XFL) ? XFL : []).reduce((x, f) => x + (f.to === a ? f.amt : f.from === a ? -f.amt : 0), 0);
  // v4.4: az „Összes” mindig a 6 számla együtt (102 000 $), a fajtaszűrő csak a köröket szűri
  const start = V4 ? (acc === "Összes" ? ALL_ACC.reduce((x, a) => x + B[a] + xnet(a), 0) : B[acc] + xnet(acc)) : rsiM ? B[ACC_NAMES[ACC_NAMES.length - 1]] : (sb && V4 && !ext) ? (acc === "Összes" ? ALL_ACC.reduce((x, a) => x + B[a], 0) : B[acc]) : sb ? B.SB : all ? ALL_ACC.reduce((s, a) => s + B[a], 0) : acc === "Összes" ? ACC_NAMES.reduce((s, a) => s + B[a], 0) : B[acc];
  const haltOn = [sim.halts, sbs.halts].some(h => h && h.length && h[h.length - 1].on);
  const realized = events.reduce((s, e) => s + e.pnl, 0);
  const open = trades.filter(t => OPEN.includes(t.state) && t.open > 0), last = sim.last ? sim.last.c : NaN;
  const unreal = open.reduce((s, t) => s + t.dir * (last - t.avg) * t.open, 0);
  const mg = t => t.iso && t.margin ? t.margin : t.avg * t.open / 10;      // izolált: a lekötött (kiegészített) margin
  const margin = open.reduce((s, t) => s + mg(t), 0);
  const o = [];
  o.push(cloudBar());
  o.push(robotBar());
  o.push(robotPnl());
  o.push(robotBar("robot2", "Zsófirobot (a te számládon)"));   // (2026-12-17) a második robot – csak ha már van állapota a Drive-on
  o.push(robotPnl("robot2"));
  o.push(`<p style="float:right"><button data-backup="1" title="Minden beállítás, rajz, napló és az order flow felvétel ezen az eszközön – ezzel egy másik eszközre vagy törlés után visszatölthető">⇩ Teljes mentés</button> <label style="display:inline-block;border:1px solid #ccc;border-radius:6px;padding:4px 10px;cursor:pointer" title="Teljes mentés vagy Adat export fájl visszatöltése: a rajzok és az order flow összefésülődik a meglévőkkel, a többi beállítás a fájlból jön">⇧ Visszatöltés<input type="file" accept=".json,application/json" data-restore="1" style="display:none"></label> <button data-export="1">⇩ Export (elemzéshez)</button> <button data-export-data="1" title="A gyertyák, tervek és beállítások – ezzel a valódi napokon tesztelhetők a szabályok">⇩ Adat export (teszthez)</button> <button data-export-long="1" title="A HYPE 5m/15m/1h/4h/napi gyertyái a HYPE indulásáig (2024. 11. 29.) visszamenőleg: OKX X-Perp, előtte OKX HYPE-USDT spot, előtte MEXC (futures, majd spot), utána Binance futures, KuCoin spot, Bitget spot és Hyperliquid (ahol a korábbi forrás nem ér vissza); mellé a BTC (OKX BTC-USDT-SWAP) ugyanettől a naptól. Két fájlba menti (régebbi rész + utolsó 365 nap). 10–20 percig is tarthat. A tárolóhoz és a naplóhoz nem nyúl.">${longStatus || "⇩ Hosszú adat export (HYPE + BTC, teljes előzmény)"}</button> <button data-export-inc="1" title="Csak az előző (hosszú vagy kiegészítő) export óta eltelt rész, 1 nap átfedéssel: HYPE és BTC gyertyák minden idősíkon, OI/funding, rajzok, napló, egyenlegek, order flow a mély könyvvel. Pár másodperc. Claude a meglévő adatsorhoz fűzi.">${incStatus || `⇩ Kiegészítő export (${new Date(incSince()).toLocaleDateString("hu-HU")} óta)`}</button></p>`);
  o.push(`<h2>Papírkereskedés – HYPE</h2>`);
  if (globalThis.szezsoFlow) { const fl = globalThis.szezsoFlow.summary();
    o.push(`<p class="muted">Order flow rögzítő: ${fl.map(x => `${x.instId.split("-")[0]} ${x.instId.includes("XPERP") ? "X-Perp" : "perp"}: ${x.err ? `<span style="color:#B71C1C">hiba – ${esc(String(x.err))}</span>` : x.live ? "<b style='color:#089981'>fut</b>" : "vár adatra"}, ${x.bars} × 5m${x.since ? ` (${fmtT.format(x.since)} óta)` : ""}${x.delta != null ? `, utolsó delta ${x.delta >= 0 ? "+" : ""}${x.delta.toFixed(1)}` : ""}`).join(" · ")}. Az „Adat export” gomb ezt is menti.</p>`);
    const F = globalThis.szezsoFlow, ids = F.insts.map(x => x.instId).filter(x => x.startsWith("HYPE")), wid = ids.find(x => F.walls && F.walls(x)), w = wid && F.walls(wid);
    o.push(`<p class="muted">Mély könyv (${w && w.full ? "teljes könyv, 5000 szint" : "400 szint"}, nyilvános${F.fullErr ? `; teljes könyv hiba: ${esc(F.fullErr)}` : ""}${F.oiErr ? `; OI hiba: ${esc(F.oiErr)}` : ""}): ${w ? `${wid.includes("XPERP") ? "X-Perp" : "perp"} – legnagyobb vételi falak ${w.B.slice(0, 3).map(([p, q]) => `${p.toFixed(2)} (${q})`).join(", ")}; eladási ${w.A.slice(0, 3).map(([p, q]) => `${p.toFixed(2)} (${q})`).join(", ")}; mélység ±1 % ${w.dB[0]} / ${w.dA[0]}, ±10 % ${w.dB[2]} / ${w.dA[2]} HYPE. Percenként mentve, a nyitott kamattal (OI) együtt.` : F.deepErr ? `<span style="color:#B71C1C">hiba – ${esc(String(F.deepErr))}</span>` : "vár adatra"}</p>`); }
  if (sim && sim.sb && sim.sb.fltNow) { const x = sim.sb.fltNow, c = v => v > 0 ? "pos" : v < 0 ? "neg" : "";
    o.push(`<p class="muted">Irányjelek (az utolsó lezárt 1h): relatív erő a BTC-hez <b class="${c(x.rs)}">${isFinite(x.rs) ? (x.rs > 0 ? "+" : "") + x.rs.toFixed(1) + "σ" : "–"}</b> · visszapattanás <b class="${c(x.vb)}">${x.vb > 0 ? "erős V (bikás)" : x.vb < 0 ? "gyenge / V-tető (medvés)" : "semleges"}</b> · többidősíkú együttállás (1h / 4h / 1D) <b class="${c(x.mtf)}">${x.mtf > 0 ? "+" : ""}${x.mtf} / ±6</b></p>`); }
  // A / B párhuzamosan (Zsófi, 2026-12-03): A = élesben (az új jelek fél mérettel), B = ugyanaz teljes mérettel
  { const sumOf = x => { if (!x || !x.sb) return null; const ev = x.sb.events || [], tr = x.sb.trades || []; const r = ev.reduce((a, e) => a + e.pnl, 0), u = tr.reduce((a, t) => a + (t.state === "aktív" ? (t.unreal || 0) : 0), 0);
      return { r, u, n: tr.filter(t => t.state === "aktív" && t.open > 0).length, c: tr.filter(t => t.state === "lezárva" && t.fills.length).length }; };
    let sB = null;
    if (OS) { sB = plans.simOssz(key, KIND + "B"); if (!sB && !plans.abBusy) { plans.abBusy = true; plans.prepOssz(key, KIND + "B").then(() => { plans.abBusy = false; rerender(); }).catch(() => { plans.abBusy = false; }); } }
    else sB = plans.simB(key);
    const a = ALT === "A" ? sumOf(sB) : sumOf(simA), b = ALT === "A" ? sumOf(simA) : sumOf(sB), row = (nm, x) => x ? `<td>${nm}</td><td class="${x.r >= 0 ? "pos" : "neg"}">${usd(x.r)}</td><td class="${x.u >= 0 ? "pos" : "neg"}">${usd(x.u)}</td><td>${usd(x.r + x.u)}</td><td>${x.c}</td><td>${x.n}</td>` : `<td>${nm}</td><td colspan="5" class="muted">számolás… (${OS ? "2–4 perc" : "pár másodperc"})</td>`;
    o.push(`<div class="card" style="padding:6px 10px;margin:6px 0"><b>${RULES.v >= 4.69 ? "K1 / K2" : "A / B"} párhuzamosan</b> <span class="muted">(${OS ? KIND_TXT[KIND] : "Élő"}; ${RULES.v >= 4.69 ? (RULES.v >= 4.76 ? `K1 = élesben (v${RULES.v.toFixed(2)}: egy cross számla, fix DCA-létra, 60 %-os közös krach-keret, kevert short-stressz, minta + rés belépő) · K2 = az előző szabály (v4.94) összehasonlításnak` : "K1 = élesben · K2 = az éjszakai nyertes (F9): mélyebb méretezés (long −75 %, short +100 %) + nincs short a nagy tartomány alsó 30 %-ában – a tíz piaci próbán likvidáció nélkül") : ALT === "A" ? "B = élesben (az új jelek teljes mérettel) · A = összehasonlítás (fél mérettel)" : "A = élesben, az új jelek fél mérettel · B = ugyanaz teljes mérettel"})</span>` +
      `<table style="margin-top:4px"><tr><th></th><th>Realizált</th><th>Nyitott</th><th>Összesen</th><th>Lezárt kör</th><th>Nyitott kör</th></tr><tr>${row(RULES.v >= 4.76 ? CAND_NAME : RULES.v >= 4.69 ? "K2" : "A", a)}</tr><tr>${row(RULES.v >= 4.76 ? `K1 (v${RULES.v.toFixed(2)})` : RULES.v >= 4.69 ? "K1" : "B", b)}</tr></table>` +
      `<div class="seg" style="margin-top:4px">Részletesen: <button data-ab="A" class="${AB === "A" ? "on" : ""}">${RULES.v >= 4.76 ? CAND_NAME : RULES.v >= 4.69 ? "K2" : "A"} ${ALT === "A" ? "(összehasonlítás)" : "(élesben)"}</button><button data-ab="B" class="${AB === "B" ? "on" : ""}">${RULES.v >= 4.76 ? `K1 v${RULES.v.toFixed(2)}` : RULES.v >= 4.69 ? "K1" : "B"} ${ALT === "A" ? "(élesben)" : "(kísérlet)"}</button>` +
      (KIND === "elo" || !OS ? ` · <span class="muted">Élő kezdete:</span> <input type="datetime-local" data-livestart value="${(() => { const t = new Date(+getPref("paper.liveStart", 1795647600000)), z = n => String(n).padStart(2, "0"); return `${t.getFullYear()}-${z(t.getMonth() + 1)}-${z(t.getDate())}T${z(t.getHours())}:${z(t.getMinutes())}`; })()}">` : "") + `</div></div>`);
    // papír K1 ↔ robot, ugyanattól az időponttól (a robot mostani mérési szakaszának kezdete): mindkettő tőkeváltozása (realizált + lebegő)
    { const R1 = myRobot(), rd = R1 && R1.data, K1s = ALT === "A" ? simA : sB, acc = rd && (rd.oneAccount || null), pr = acc && rd.accounts && rd.accounts[acc] && rd.accounts[acc].pnl;
      const cv = K1s && K1s.sb && K1s.sb.curve;
      if (pr && pr.since && cv && cv.length && cv[cv.length - 1][0] > pr.since) { const at = t => { let lo = 0, hi = cv.length - 1, r = cv[0][1]; while (lo <= hi) { const m = (lo + hi) >> 1; if (cv[m][0] <= t) { r = cv[m][1]; lo = m + 1; } else hi = m - 1; } return r; };
        const dR = pr.change != null ? pr.change : pr.eq - pr.eq0, rb0 = pr.eq0 != null ? pr.eq0 : pr.eq - dR, pb0 = at(pr.since), pe0 = (K1s.sb.start || 0) + pb0,   /* (2026-12-16 javítás) a curve EREDMÉNY, nem tőke – az arányosítás alapja a papír tőkéje (start + eredmény) */ kS = rd.mode === "live" && pe0 > 0 && rb0 > 0 ? rb0 / pe0 : 1,
          dS = (cv[cv.length - 1][1] - pb0) * kS,   /* (2026-12-13) éles robotnál a papír K1 a saját tőkéjével fut – a változása a robot tőkéjére arányosítva */ fmtd = x => new Date(x).toLocaleString("hu-HU", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
        const u = x => `<b class="${x >= 0 ? "pos" : "neg"}">${x >= 0 ? "+" : ""}${x.toLocaleString("hu-HU", { maximumFractionDigits: 2, minimumFractionDigits: 2 })} $</b>`;
        o.push(`<div class="card" style="padding:6px 10px;margin:6px 0;border-left:3px solid #2962FF"><b>Papír K1 ↔ robot</b> <span class="muted">(${fmtd(pr.since)} óta, ${kS !== 1 ? "a papír K1 a robot tőkéjére arányosítva" : "ugyanazzal a tőkével"})</span><br>papír K1: ${u(dS)} <span class="muted">(${fmtd(cv[cv.length - 1][0] + 300000)})</span> · robot: ${u(dR)} <span class="muted">(${fmtd(rd.last || rd.t)})</span> · eltérés: ${u(dR - dS)}<br><span class="muted">Az eltérés a végrehajtásé: a robot más időpontban és áron tölt (piaci igazítás, demó-könyv, díj), és a két kép más pillanatban készül. Ugyanazok a szabályok és ugyanaz a tőke.</span></div>`); } }
    if (AB === ALT) o.push(`<p style="background:#E3F2FD;padding:6px 10px;border-radius:6px">${RULES.v >= 4.69 ? (RULES.v >= 4.76 ? "<b>K2 változat (összehasonlítás)</b> – az alábbi számok, pozíciók és kereskedések a K2, az előző szabály (v4.94) szerint." : "<b>K2 változat (összehasonlítás)</b> – az alábbi számok, pozíciók és kereskedések a K2 szerint (K1 + meridián/fib méretezés); élesben a K1 fut.") : `<b>${ALT} változat (összehasonlítás)</b> – az alábbi számok, pozíciók és kereskedések a ${ALT} szerint (az új jelek ${ALT === "A" ? "fél" : "teljes"} mérettel); élesben a ${ALT === "A" ? "B" : "A"} fut.`}</p>`); }
  try { o.push(veszHtml()); } catch (e) { o.push(`<p class="muted">Vészjelző hiba: ${esc(String(e.message || e))}</p>`); }
  o.push(viewTabs(OS ? view : "naplo"));
  o.push(`<p class="muted">Szabályverzió: v${RULES.v.toFixed(2)}${RULES.name ? " – " + RULES.name : ""} (${RULES.date}). ${KIND === "elo" ? `Élő: a tényleges papír-kezdéstől (${fmtT.format(+getPref("paper.liveStart", 1795647600000))}) a mostani szabályokkal, a teljes előzménnyel (a jelzők a kezdés előtti 200 napból melegszenek be, új kör csak a kezdéstől); minden frissítéssel bővül.` : !OS ? `Élő: a mostani szabályokkal a kezdettől (${sim.days[0] ? fmtT.format(sim.days[0].T) : "–"}) teljesen újraszámolva, minden frissítéssel bővül.` : OS ? `${KIND_TXT[KIND]}: ${fmtT.format(sim.ossz.from)} – ${fmtT.format(sim.ossz.until)} a valódi gyertyákon (${KIND === "h24" ? "2025.05.30-ig Bitget spot, 2025.11.04-ig Binance futures, 2026.05.20-ig OKX spot, utána OKX X-Perp; a régi szakasz volumene becsült skálán" : KIND === "h18" ? "2025.11.04-ig Binance futures, 2026.05.20-ig OKX spot, utána OKX X-Perp" : "OKX X-Perp"}; a napi tervek úgy, ahogy a tablet elkészítette volna őket), utána az élő adat, a mostani szabályokkal végigjátszva, számlánkénti likvidációval. A számlák a beállított kezdőegyenlegről indulnak.${sim.ossz.synth ? ` Megjegyzés: ${esc(sim.ossz.synth)}.` : ""}` : ""}</p>`);
  if (OS) o.push(`<p class="muted">Az eredmény eltárolva – ${KIND === "elo" ? "óránként" : "naponta"} számol újra magától (az akadozás miatt, v4.68). <button data-recalc="${KIND}">Számold újra most</button>${(() => { const d = plans.data && plans.data.get(key), lb = d && d.bars5 && d.bars5.length ? d.bars5[d.bars5.length - 1].t : 0, f = t => t ? new Date(t).toLocaleString("hu-HU", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "–"; return ` <br>Utolsó élő gyertya: <b>${f(lb)}</b> · számolva: <b>${f(sim.calcT)}</b>`; })()}</p>`);
  if (sim.sb) o.push(`<p class="muted">Tőzsde: ${VENUES[venue()].name} · funding ebben az időszakban: ${sim.sb.fundSum ? `${sim.sb.fundSum > 0 ? "fizetett" : "kapott"} ${Math.abs(sim.sb.fundSum).toLocaleString("hu-HU", { maximumFractionDigits: 0 })} $` : (PL && PL.fundMaps && PL.fundMaps[venue()] ? "0 $" : "a ráták töltődnek…")} (a nyereségben már benne).</p>`);
  if (haltOn) o.push(`<p style="background:#FFEBEE;color:#B71C1C;padding:6px 10px;border-radius:6px"><b>VÉSZFÉK:</b> a fiók saját tőkéje 20 %-nál többet esett – új belépő nincs, csak a meglévők kezelése.</p>`);
  // a rács és a silver bullet külön: így a rácsos kereskedés statisztikája tiszta marad
  if (V4) {
    // átpakolási figyelmeztetés: ha egy számla a teljes kitöltést (10×) vagy az összeomlás-próbát (long −50 %, short +30 %) nem bírja
    // v4.81 (egy cross számla): a számlák nem külön fedezetek – átpakolás nem kell; a közös tőkét a 60 %-os közös krach-keret méretezi
    const ss = (sim.sb && sim.sb.subStat) || {}, need = sim.sb && sim.sb.oneAcct ? [] : Object.entries(ss).filter(([, x]) => x.need >= 100);
    for (const [a, x] of need) {
      const amt = Math.ceil(x.need / 100) * 100;
      // csak olyan forrás jöhet szóba, amelyik az átadás után is bírja a saját köreit (összeomlás-próba és 10× margin)
      const from = Object.entries(ss).filter(([b, y]) => b !== a && Math.min(y.spare, y.eq - y.full / 10) - amt >= 0).sort((p, q) => q[1].spare - p[1].spare)[0];
      o.push(`<p style="background:#FFF3E0;color:#E65100;padding:6px 10px;border-radius:6px"><b>Átpakolás kell:</b> a(z) ${a} számla nyitott köreit (a még ki nem töltött lábakkal) egy összeomlás (long −50 %, short +30 %) vagy a teljes kitöltés 10× marginja nem bírná – ${from
        ? `tegyél át legalább <b>${amt} $</b>-t a(z) ${from[0]} számláról, és rögzítsd itt: <button data-xf="${from[0]}|${a}|${amt}">Átpakolás rögzítése (${from[0]} → ${a}, ${amt} $)</button>`
        : `egyik számlán sincs elég szabad tartalék, ezért ne pakolj át; az app a következő köröket kisebbre méretezi, amíg a számla ismét bírja.`}</p>`);
    }
    const lq = (sim.sb && sim.sb.liqs) || [];
    if (lq.length) o.push(`<p style="background:#FFEBEE;color:#B71C1C;padding:6px 10px;border-radius:6px"><b>Likvidáció a szimulációban:</b> ${lq.map(x => `${x.sub} ${fmtT.format(x.t)}`).join(", ")}</p>`);
    o.push(`<div class="ptabs"><button data-mode="all" class="${all ? "on" : ""}">Összesen</button><button data-mode="rk" class="${mode === "rk" ? "on" : ""}">RSI-KDJ + alakzat</button></div>`);
    o.push(`<div class="ptabs">${["Összes", ...ALL_ACC.slice(0, 2)].map(a => `<button data-acc="${a}" class="${a === acc ? "on" : ""}">${a}</button>`).join("")}</div>`);
  } else
  o.push(`<div class="ptabs"><button data-mode="all" class="${all ? "on" : ""}">Összesen (rács + SB)</button><button data-mode="grid" class="${mode === "grid" ? "on" : ""}">Rács (cross)</button><button data-mode="sb" class="${sb && !ext ? "on" : ""}">Silver bullet (SB számla)</button><button data-mode="ext" class="${ext ? "on" : ""}">Extrém izo (SB számla)</button><button data-mode="rsi" class="${rsiM ? "on" : ""}">RSI (${ACC_NAMES[ACC_NAMES.length - 1]})</button></div>`);
  if (rsiM) o.push(`<p class="muted">RSI kereskedés (a legalsó rácsszámlán): long, ha a 15m RSI < 30, J < 15, az előző 4h alja áttörve és a 4h RSI < 35 (short fordítva: 70 / 85 / teteje / 65). Cél az előző 1h teteje → DCA után a közepe → az alja. DCA: 4h RSI/KDJ jel, majd az előző napi alj kivétele (1/1/2). Végső kilépés 5 $-ral a 2. DCA után.</p>`);
  if (ext) {
    const x = sbs.extNow, v = n => n == null || !isFinite(n) ? "–" : Math.round(n);
    const near = x && ((x.r15 < 30 && x.r1h < 45) || (x.r15 > 70 && x.r1h > 55));
    o.push(`<p class="muted">Jel (v2.9, lazítva): long, ha a 15m RSI < 25, az 1h RSI < 40 és a 15m J < 10; short, ha a 15m RSI > 75, az 1h RSI > 60 és a J > 90 (Ázsiában is). Izolált, a margin ≤ az SB tőke 10 %-a (+20 $ védelem), 2 DCA, zárás a vastag vonalnál vagy az RSI/KDJ megállításakor.</p>`);
    o.push(`<p>Most (utolsó lezárt gyertyák): 15m RSI <b>${v(x && x.r15)}</b> · 1h RSI <b>${v(x && x.r1h)}</b> · 15m J <b>${v(x && x.j15)}</b>${near ? " – <b>közel az extrém zónához</b>" : ""}</p>`);
  }
  if (false) o.push(`<div class="ptabs">${["Összes", ...ALL_ACC].map(a => `<button data-acc="${a}" class="${a === acc ? "on" : ""}">${a}</button>`).join("")}</div>`);
  if (!V4 && !sb && !all) o.push(`<div class="ptabs">${["Összes", ...ACC_NAMES].map(a => `<button data-acc="${a}" class="${a === acc ? "on" : ""}">${a}</button>`).join("")}</div>`);
  o.push(`<div class="cards">` + [
    ["Egyenleg", usd(start + realized, false)], ["Saját tőke (equity)", usd(start + realized + unreal, false)],
    ["Nem realizált PnL", `<span class="${cls(unreal)}">${usd(unreal)}</span>`], ["Realizált PnL", `<span class="${cls(realized)}">${usd(realized)}</span>`],
    ["Lekötött margin (10×)", usd(margin, false)], ["Margin-tartalék", `${start + realized + unreal > 0 ? (100 - margin / (start + realized + unreal) * 100).toFixed(2) : "–"}%`],
  ].map(([a, b]) => `<div class="card"><div class="muted">${a}</div><div class="v">${b}</div></div>`).join("") + `</div>`);
  const SUBS = [["pos", `Pozíciók ${open.length}`], ["ord", "Megbízások"], ["hist", "Kereskedések"], ["bal", "Egyenlegtörténet"], ["ana", "Elemzés"], ["set", "Egyenlegek"]];
  o.push(`<div class="ptabs">${SUBS.map(([k, l]) => `<button data-sub="${k}" class="${k === sub ? "on" : ""}">${l}</button>`).join("")}</div>`);

  if (sub === "pos") {
    const OFX = globalThis.szezsoFlow ? ofContext(globalThis.szezsoFlow.insts.map(x => x.instId).filter(x => x.startsWith("HYPE"))) : null;
    o.push(table(["Számla", "Irány", "Menny.", "Átlagár", "Utolsó ár", "Nem real. PnL", "%", "Érték", "Margin", "Szerep", "SL+", "Order flow (kilépés)", "Miért nyílt"], open.map(t => {
      const u = t.dir * (last - t.avg) * t.open;
      return [(t.sub ? t.sub + " · " : t.acc + " ") + (t.window || ""), side(t), t.open.toFixed(1), f(t.avg), f(last), `<span class="${cls(u)}">${usd(u)}</span>`, `${(u / mg(t) * 100).toFixed(2)}%`,
        usd(t.avg * t.open, false), usd(mg(t), false) + (t.iso ? " (izo)" : ""), t.acc === "SB" || isRsi(t) ? (t.tps && t.tps.length > 1 ? t.tps.map((x, i) => `TP${i + 1} ${f(x.p)}${t.tpHit.includes(i) ? " ✓" : ""}`).join(" · ") : t.tp ? "TP " + f(t.tp.p) : "–") : roleTxt(t), slOf(t) != null ? f(slOf(t)) : "–", t.tp ? ofHint(OFX, "tp", t.dir, t.tp.p) : "–", esc(t.why || t.window || "–")];
    }), "Nincs nyitott pozíció."));
  } else if (sub === "ord") {
    const rows = [], OFX = globalThis.szezsoFlow ? ofContext(globalThis.szezsoFlow.insts.map(x => x.instId).filter(x => x.startsWith("HYPE"))) : null;
    for (const t of ordTrades) {
      if (t.state === "vár" || (t.state === "aktív" && !t.exits.length)) t.legs.forEach((l, i) => { if (i >= t.filled && !l.off) rows.push([t.sub || t.acc, t.dir > 0 ? "Vétel" : "Eladás", "Limit", (l.units * t.unit).toFixed(1), f(l.p), i ? "DCA" + i : "entry", fmtT.format(t.from), ofHint(OFX, i ? "dca" : "entry", t.dir, l.p)]); });
      if (OPEN.includes(t.state) && t.tps) t.tps.forEach((x, i) => { if (t.shares[i] && !t.tpHit.includes(i)) rows.push([t.acc, t.dir > 0 ? "Eladás" : "Vétel", "Limit (TP)", (t.qty * t.shares[i]).toFixed(1), f(x.p), (i < 3 ? "TP" + (i + 1) : "swing") + " · " + esc(x.why), "–", ofHint(OFX, "tp", t.dir, x.p)]); });
      if (OPEN.includes(t.state) && slOf(t) != null) rows.push([t.sub || t.acc, t.dir > 0 ? "Eladás" : "Vétel", "Stop", t.open.toFixed(1), f(slOf(t)), "pozitív stop", fmtT.format(t.stopT || t.beT || t.be2T || t.rkBeT || t.from), ofHint(OFX, "stop", t.dir, slOf(t))]);
    }
    o.push(table(["Számla", "Oldal", "Típus", "Menny.", "Ár", "Mi", "Elhelyezve", "Order flow most (még nem mért)"], rows, "Nincs élő megbízás."));
  } else if (sub === "hist") {
    const done = trades.filter(t => t.state === "lezárva" && t.fills.length).sort((a, b) => b.closeT - a.closeT);
    o.push(table(["Számla", "Irány", "Nyitás", "Zárás", "Menny.", "Átlagár", "Miért nyílt", "Zárások", "Díj", "Nettó"], done.map(t => {
      const net = t.realized - t.fees;
      return [(t.sub ? t.sub + " · " : t.acc + " ") + (t.window || ""), side(t), (view === "y1" ? fmtTY : fmtT).format(t.fills[0].t), (view === "y1" ? fmtTY : fmtT).format(t.closeT), t.qty.toFixed(1), f(t.avg), esc(whyOf(t)),
        t.exits.map(e => `${esc(e.why)} ${f(e.p)} × ${e.qty.toFixed(1)}`).join("<br>"), usd(-t.fees), `<span class="${cls(net)}">${usd(net)}</span>`];
    }), "Még nincs lezárt kereskedés."));
  } else if (sub === "bal") {
    let b = start; const rows = events.map(e => { b += e.pnl; return [fmtT.format(e.t), e.sub || e.acc, esc(e.why), `<span class="${cls(e.pnl)}">${usd(e.pnl)}</span>`, usd(b, false)]; }).reverse();
    o.push(table(["Idő", "Számla", "Esemény", "Realizált", "Egyenleg utána"], rows, "Még nincs esemény."));
  } else if (sub === "ana") {
    if (V4) {
      // típusonként: mennyit hoz, mennyi pénzt köt le, és mennyit hoz a lekötött pénzre
      const END = sbs.last ? sbs.last.t : Date.now(), kindOf = t => t.rk || t.window === "RSI-KDJ + alakzat" ? "RSI-KDJ + alakzat" : t.safe || /^Biztos/.test(t.window || "") ? "Biztos (SB számla)" : "SB-rács";
      const all = sbs.trades.filter(t => t.fills.length && (acc === "Összes" || subOf(t) === acc)), G = {};
      const t0 = all.length ? Math.min(...all.map(t => t.fills[0].t)) : END, days = Math.max(1, (END - t0) / 86400000);
      for (const t of all) { const g = G[kindOf(t)] = G[kindOf(t)] || { n: 0, neg: 0, net: 0, hrs: 0, nh: 0, peak: 0, open: 0 }, t1 = t.closeT || END, net = t.realized - t.fees + (t.state === "aktív" ? t.dir * (sbs.last.c - t.avg) * t.open : 0);
        g.n++; g.net += net; if (net < 0) g.neg++; g.hrs += (t1 - t.fills[0].t) / 3600000; if (t.state === "aktív") g.open++;
        for (const f of t.fills) g.nh += f.qty * f.p * (t1 - f.t) / 3600000; g.peak = Math.max(g.peak, t.fills.reduce((x, f) => x + f.qty * f.p, 0)); }
      const cap = acc === "Összes" ? ALL_ACC.reduce((x, a) => x + B[a], 0) : B[acc];
      o.push(`<h3>Kereskedéstípusok (${acc === "Összes" ? "minden számla" : acc + " számla"}, ${days.toFixed(0)} nap)</h3>` + table(["Típus", "Körök", "Mínuszos", "Nettó", "Átl. kör", "Átl. tartás", "Átl. lekötött pozíció", "A tőke lekötve (10×)", "Hozam 1000 $ pozícióra / nap", "Legnagyobb pozíció"],
        Object.entries(G).sort((p, q) => q[1].net - p[1].net).map(([k, g]) => { const avgN = g.nh / (days * 24); return [k, g.n + (g.open ? ` (${g.open} nyitva)` : ""), g.neg, usd(g.net), usd(g.net / g.n), `${(g.hrs / g.n).toFixed(1)} óra`, usd(avgN, false), `${(avgN / 10 / cap * 100).toFixed(1)} %`, g.nh > 0 ? usd(g.net / (g.nh / 24) * 1000) : "–", usd(g.peak, false)]; }), "Még nincs kereskedés.") +
        `<p class="muted">A nettó a díjakkal és a nyitott körök lebegő eredményével együtt. „Átl. lekötött pozíció”: a nyitott pozíciók értéke átlagosan, a teljes időszakra elosztva. A pénz nagy része azért áll, mert a körök többsége már az első lábon TP-t ér, a méretezés viszont a teljes (4 lábas) kitöltésre és az összeomlás-próbára van szabva.</p>`);
      // 23/5 figyelő: az amerikai tőzsde 2026-12-06-tól 23/5-ben kereskedik – az SB-rács (NY-ülésre épülő ablakok) azóta is ugyanúgy hoz-e?
      if (RULES.v < 4.87) { const D235 = Date.UTC(2026, 11, 7, 2), DAY = 86400000, sbOnly = all.filter(t => kindOf(t) === "SB-rács"), rows = [];
        for (const [nm, a, b] of [["Előtte (60 nap)", D235 - 60 * DAY, D235], ["23/5 óta", D235, END]]) { const ts = sbOnly.filter(t => t.fills[0].t >= a && t.fills[0].t < b), d = Math.max(0, (Math.min(b, END) - a) / DAY);
          const net = ts.reduce((x, t) => x + t.realized - t.fees + (t.state === "aktív" ? t.dir * (sbs.last.c - t.avg) * t.open : 0), 0), neg = ts.filter(t => t.state === "lezárva" && t.realized - t.fees < 0).length;
          rows.push([nm, d >= 1 ? `${d.toFixed(0)} nap` : "még nincs", ts.length, d >= 1 ? (ts.length / d).toFixed(2) : "–", neg, usd(net), ts.length ? usd(net / ts.length) : "–", d >= 1 ? usd(net / d) : "–"]); }
        o.push(`<h3>SB-rács figyelő – 23/5 kereskedés (2026. dec. 6-tól)</h3>` + table(["Időszak", "Hossz", "Körök", "Kör / nap", "Mínuszos", "Nettó", "Átl. kör", "Nettó / nap"], rows, "") +
          `<p class="muted">Az amerikai tőzsde dec. 6-tól vasárnap 21:00-tól péntek 20:00-ig (ET) kereskedik, napi 1 óra szünettel; a rendes 9:30–16:00-s ülés nem változik. Ha 3–4 hét után a „23/5 óta” sorban a kör/nap vagy a nettó/nap érdemben gyengébb, át lehet állni a csak KDJ-csoportos változatra (mérve: 2 év alatt kb. 239–268 ezer $ a mostani kb. 536 ezer helyett, de a számla soha nem ment 80 % alá).</p>`); }
    }
    const done = trades.filter(t => t.state === "lezárva"), nets = done.map(t => t.realized - t.fees);
    const win = nets.filter(x => x > 0).length, gp = nets.filter(x => x > 0).reduce((s, x) => s + x, 0), gl = -nets.filter(x => x < 0).reduce((s, x) => s + x, 0);
    let cum = 0, peak = 0, dd = 0; const pts = events.map(e => { cum += e.pnl; peak = Math.max(peak, cum); dd = Math.max(dd, peak - cum); return [e.t, cum]; });
    o.push(`<div class="cards">` + [
      ["Nyereséges kereskedések", done.length ? `${(win / done.length * 100).toFixed(2)}% (${win}/${done.length})` : "–"],
      ["Profit factor", gl > 0 ? (gp / gl).toFixed(3) : gp > 0 ? "∞" : "–"],
      ["Összes nettó", usd(cum)], ["Legnagyobb visszaesés", usd(-dd)],
      ["Hozam a kezdőtőkére", `${(cum / start * 100).toFixed(2)}%`],
    ].map(([a, b]) => `<div class="card"><div class="muted">${a}</div><div class="v">${b}</div></div>`).join("") + `</div>`);
    // szakaszonként: melyik hozza a pénzt, melyik csak a kockázatot
    const secOf = t => isRsi(t) ? "RSI" : t.acc !== "SB" ? (t.window === "izo" ? "Rács izo" : "Rács") : (t.window || "SB").replace(/\s[\d:–]+$/, "");
    const secs = [...new Set(done.map(secOf))];
    const hrs = x => x >= 24 ? (x / 24).toFixed(1) + " nap" : x.toFixed(1) + " óra";
    o.push(`<h3>Szakaszonként</h3>` + table(["Szakasz", "Db", "Nyerő %", "Átl. nyerő", "Átl. vesztő", "Profit factor", "Nettó", "Átl. idő bent"], secs.map(k => {
      const ts = done.filter(t => secOf(t) === k), n = ts.map(t => t.realized - t.fees), w = n.filter(x => x > 0), l = n.filter(x => x <= 0);
      const sw = w.reduce((a, x) => a + x, 0), sl = -l.reduce((a, x) => a + x, 0), tm = ts.reduce((a, t) => a + (t.closeT - t.fills[0].t), 0) / ts.length / 3600000;
      return [k, ts.length, `${(w.length / ts.length * 100).toFixed(0)}%`, w.length ? usd(sw / w.length) : "–", l.length ? usd(-sl / l.length) : "–", sl > 0 ? (sw / sl).toFixed(2) : sw > 0 ? "∞" : "–", `<span class="${cls(sw - sl)}">${usd(sw - sl)}</span>`, hrs(tm)];
    }), "Még nincs lezárt kereskedés."));
    o.push(`<h3>Kumulált PnL</h3>` + spark(pts, start));
  } else if (sub === "set") {
    o.push(`<p>Számlánkénti kezdőegyenleg (alapból, v4.55-től: Fő és Al1 51 000–51 000 $ – ezek viszik az SB-rács, az RSI-KDJ és a gyors esés köröket –, az SB és az Al2–Al4 0 $; összesen 102 000 $. A 0 $-os számla nem kereskedik; ha az SB-re pénzt teszel, a biztos körök újra futnak). Ez a teljes múlt kiinduló egyenlege – ha pénzt pakolsz a számlák között, ne ezt írd át, hanem lent az „Átpakolás” részt használd.</p>`);
    o.push(`<table>${ALL_ACC.map(a => `<tr><th>${a}</th><td><input type="number" step="100" min="0" data-bal="${a}" value="${bal[a]}"> $</td></tr>`).join("")}</table>`);
    if (V4) { const rk = +getPref("paper.risk2", RISK_DEF);
      o.push(`<h3>Kör-kockázat (az SB-rács és az RSI-KDJ körök mérete)</h3><p class="muted">Egy kör mérete: ha mind a 4 láb kitelt és az ár még 3 $-t (RSI-KDJ: 4 $-t) megy, a veszteség a számla ennyi százaléka. Mellé az összeomlás-korlát: egy új kör csak akkora lehet, hogy a számla egyirányú körei együtt is túléljenek egy −50 %-os esést (long) / +30 %-os emelkedést (short), a tőke 90 %-áig. A 18 hónapos teszten a korláttal: 25 % → kb. +33 000 $, 35 % → kb. +40 000 $, 50 % → +47 900 $ – likvidáció és mínuszos hónap egyiknél sem (ezek az 5 rácsszámlás felállás számai; a mostani 2 × 42 500 $-ral 50 %-on +102 000 $).</p>` +
        [[0.25, "25 %"], [0.35, "35 %"], [0.5, "50 % (ajánlott)"]].map(([v, l]) => `<label style="display:block;margin:4px 0"><input type="radio" name="rk" value="${v}" ${Math.abs(rk - v) < 1e-9 ? "checked" : ""}> ${l}</label>`).join(""));
      const xs = getPref("paper.transfers", []), XS = Array.isArray(xs) ? xs : [], opt = ALL_ACC.map(a => `<option>${a}</option>`).join("") + `<option value="Külső">Külső (befizetés / kivét)</option>`;   // (2026-12-05) be- és kifizetés: Külső → számla = befizetés, számla → Külső = kivét
      o.push(`<h3>Átpakolás, befizetés, kivét</h3><p class="muted">A kezdőegyenleget ne írd át, ha pénzt pakolsz, teszel be vagy veszel ki – az visszamenőleg az egész múltat átméretezné. Itt rögzítsd: az app a rögzítés pillanatától számol vele (a nyitott körök változatlanok, az újak már az új tőkéhez méreteződnek). Befizetés: Külső → számla; kivét: számla → Külső.</p>
        <p>Honnan <select data-xf-from>${opt}</select> hová <select data-xf-to>${opt.replace("<option>Al1</option>", "<option selected>Al1</option>")}</select> mennyit <input data-xf-amt type="number" min="0" step="100" style="width:90px"> $ <button data-xf-add="1">Rögzítés (most)</button></p>` +
        (XS.length ? table(["Mikor", "Honnan", "Hová", "Összeg", ""], XS.map((f, k) => [fmtT.format(f.t), f.from, f.to, usd(f.amt, false), `<button data-xf-del="${k}">törlés</button>`]), "") : `<p class="muted">Még nincs rögzített átpakolás.</p>`)); }
    o.push(`<h3>Automatikus mentés</h3><label style="display:block;margin:4px 0"><input type="checkbox" data-autobk ${getPref("backup.auto", true) ? "checked" : ""}> Naponta egyszer (az app első megnyitásakor) letölti a teljes mentést ezen az eszközön</label><p class="muted">Utolsó mentés: ${getPref("backup.last", 0) ? fmtT.format(getPref("backup.last", 0)) : "még nem volt"}. A fájl a Letöltések mappába kerül; visszatölteni a Papír fül tetején a „⇧ Visszatöltés” gombbal lehet.</p>`);
    const rm = getPref("paper.remMode", "a");
    o.push(`<h3>Részben zárt kereskedés DCA-ja (a maradék kiegészítése)</h3>` + [["a", "a) az első DCA az eredeti entry + DCA1 méretére egészít ki"], ["b", "b) az első DCA az eredeti entry méretére egészít ki"], ["c", "c) az első DCA a maradék méretével, utána duplázva"]]
      .map(([k, l]) => `<label style="display:block;margin:4px 0"><input type="radio" name="rm" value="${k}" ${rm === k ? "checked" : ""}> ${l}</label>`).join("") + `<p class="muted">Utána mindhárom a szokásos duplázással megy: minden további DCA a nyitott mérettel egyenlő.</p>`);
    o.push(`<p><button data-save="1">Mentés</button></p>`);
  }
  el.innerHTML = o.join("");
  bindCloud(el, rerender);
  bindViews(el, rerender);
  el.querySelectorAll("[data-mode]").forEach(b => b.onclick = () => { mode = b.dataset.mode; rerender(); });
  el.querySelectorAll("[data-acc]").forEach(b => b.onclick = () => { acc = b.dataset.acc; rerender(); });
  el.querySelectorAll("[data-sub]").forEach(b => b.onclick = () => { sub = b.dataset.sub; rerender(); });
  const ex = el.querySelector("[data-export]");
  if (ex) ex.onclick = () => exportAll(plans);
  const bk = el.querySelector("[data-backup]");
  if (bk) bk.onclick = () => downloadBackup().catch(e => alert("A mentés nem sikerült: " + e.message));
  const rs = el.querySelector("[data-restore]");
  if (rs) rs.onchange = async () => {
    const f = rs.files && rs.files[0]; if (!f) return;
    try { const sum = await restore(JSON.parse(await f.text()));
      alert(`Visszatöltve: ${sum.rajz} új rajz, ${sum.beallitas} beállítás/napló, ${sum.orderflow} új order flow gyertya. Az oldal most újratölt.`); location.reload(); }
    catch (e) { alert("A visszatöltés nem sikerült: " + e.message); }
  };
  const exl = el.querySelector("[data-export-long]");
  if (exl) exl.onclick = () => exportLong(plans);
  const exi = el.querySelector("[data-export-inc]");
  if (exi) exi.onclick = () => exportInc(plans);
  const exd = el.querySelector("[data-export-data]");
  if (exd) exd.onclick = () => exportData(plans);
  // minden beállítás-változás után az élő ÉS a 180 napos / 18 hónapos szimuláció is újraszámol
  const redo = () => { plans.osszSims = {}; plans.runSim(key); rerender(); };
  const addXf = (from, to, amt) => { if (!(amt > 0) || from === to) return; const xs = getPref("paper.transfers", []); (Array.isArray(xs) ? xs : []);
    setPref("paper.transfers", [...(Array.isArray(xs) ? xs : []), { t: Date.now(), from, to, amt }]); redo(); };
  el.querySelectorAll("[data-xf]").forEach(b => b.onclick = () => { const [f, t, a] = b.dataset.xf.split("|"); addXf(f, t, +a); });
  const xa = el.querySelector("[data-xf-add]");
  if (xa) xa.onclick = () => addXf(el.querySelector("[data-xf-from]").value, el.querySelector("[data-xf-to]").value, +el.querySelector("[data-xf-amt]").value);
  el.querySelectorAll("[data-xf-del]").forEach(b => b.onclick = () => { const xs = getPref("paper.transfers", []); if (Array.isArray(xs)) { xs.splice(+b.dataset.xfDel, 1); setPref("paper.transfers", xs); } redo(); });
  const sv = el.querySelector("[data-save]");
  if (sv) sv.onclick = () => {
    const nb = {}; el.querySelectorAll("[data-bal]").forEach(i => nb[i.dataset.bal] = Math.max(0, isFinite(+i.value) && i.value !== "" ? +i.value : DEFAULT_BAL));
    setPref("paper.bal7", nb);
    const r = el.querySelector('input[name="rm"]:checked'); if (r) setPref("paper.remMode", r.value);
    const r2 = el.querySelector('input[name="rk"]:checked'); if (r2) setPref("paper.risk2", +r2.value);
    const ab = el.querySelector("[data-autobk]"); if (ab) setPref("backup.auto", ab.checked);
    redo();
  };
}

const viewTabs = v => `<div class="ptabs"><button data-view="naplo" class="${v === "naplo" ? "on" : ""}">Élő</button><button data-view="ossz" class="${v === "ossz" ? "on" : ""}">180 nap + élő</button><button data-view="h18" class="${v === "h18" ? "on" : ""}">18 hónap + élő</button><button data-view="h24" class="${v === "h24" ? "on" : ""}">2 év + élő</button><button data-view="y1" class="${v === "y1" ? "on" : ""}">1 év – kereskedések</button></div><div class="seg" style="margin-top:6px">Tőzsde: ${Object.entries(VENUES).map(([k, x]) => `<button data-venue="${k}" class="${venue() === k ? "on" : ""}">${x.name}</button>`).join("")} <span class="muted">díj: maker ${(VENUES[venue()].maker * 100).toFixed(3)} % / taker ${(VENUES[venue()].taker * 100).toFixed(3)} % · funding: ${esc((PL && PL.fundInfo && PL.fundInfo[venue()]) || "töltődik…")}</span></div>`;
function bindViews(el, rerender) { el.querySelectorAll("[data-view]").forEach(b => b.onclick = () => { view = b.dataset.view; if (view === "y1") { sub = "hist"; acc = "Összes"; mode = "all"; } rerender(); });
  el.querySelectorAll("[data-venue]").forEach(b => b.onclick = () => { setPref("paper.venue", b.dataset.venue); if (PL) { PL.sims.clear(); PL.osszSims = {}; PL.loadFund(); } rerender(); }); }
const side = t => `<span class="${t.dir > 0 ? "up" : "dn"}">${t.dir > 0 ? "Long" : "Short"}</span>`;
const roleTxt = t => ({ full: "egyben TP1", split: "50/30/20", swing: "swing" }[t.role] || "–");
function table(head, rows, empty) {
  if (!rows.length) return `<p class="muted">${empty}</p>`;
  return `<table class="plan"><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>`;
}
// egyszerű vonaldiagram (SVG) a kumulált PnL-ről
function spark(pts, start) {
  if (pts.length < 2) return `<p class="muted">Még kevés az adat.</p>`;
  const W = 640, Hh = 180, t0 = pts[0][0], t1 = pts[pts.length - 1][0] || t0 + 1;
  const ys = pts.map(p => p[1]), lo = Math.min(0, ...ys), hi = Math.max(0, ...ys) || 1;
  const X = t => 40 + (t - t0) / Math.max(1, t1 - t0) * (W - 50), Y = v => 10 + (hi - v) / (hi - lo || 1) * (Hh - 30);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join("");
  return `<svg viewBox="0 0 ${W} ${Hh}" style="max-width:${W}px;width:100%;background:#fafafa;border-radius:6px">
    <line x1="40" x2="${W - 10}" y1="${Y(0)}" y2="${Y(0)}" stroke="#ccc"/>
    <path d="${d}" fill="none" stroke="#2962FF" stroke-width="2"/>
    <text x="4" y="${Y(hi) + 4}" font-size="11" fill="#555">${hi.toFixed(0)} $</text>
    <text x="4" y="${Y(lo) + 4}" font-size="11" fill="#555">${lo.toFixed(0)} $</text>
    <text x="${W - 10}" y="${Hh - 4}" font-size="11" text-anchor="end" fill="#555">${(ys[ys.length - 1] / start * 100).toFixed(2)}%</text></svg>`;
}

// minden adat egy fájlba (ezt lehet csatolni a beszélgetésbe elemzéshez): tervek, kereskedések, események, rajzok
function exportAll(plans) {
  const out = { exported: new Date().toISOString(), app: "szezso", balances: plans.balances(), instruments: {} };
  for (const key of plans.data.keys()) {
    const s = plans.sim(key), st = plans.store(key);
    out.instruments[key] = {
      days: st.days,
      trades: s ? s.trades.map(t => { const { plan, ...rest } = t; return { ...rest, planDay: t.day, planDir: plan.dir }; }) : [],
      events: s ? s.events : [],
      journal: loadJournal(key),
      rules: RULES,
      rsi: s && s.rsi ? { trades: s.rsi.trades.map(({ h1, ...t }) => t), events: s.rsi.events } : null,
      silverBullet: s && s.sb ? { trades: s.sb.trades.map(({ L, ...t }) => t), events: s.sb.events, windows: s.sb.windows } : null,
      last: s && s.last,
      drawings: (() => { try { return JSON.parse(localStorage.getItem("szezso.draw." + key)) || []; } catch { return []; } })(),
    };
  }
  download(out, "szezso-export");
}
// tesztadat: a nyers gyertyák (5m, 15m, 1h, 4h, 1D), a tervek, beállítások és rajzok – ebből a szimuláció pontosan visszajátszható
function exportData(plans) {
  const out = { exported: new Date().toISOString(), app: "szezso", kind: "testdata", rules: RULES, balances: plans.balances(),
    prefs: { remMode: getPref("paper.remMode", "a") }, instruments: {} };
  for (const [key, d] of plans.data.entries()) {
    out.instruments[key] = { inst: plans.insts[key], days: plans.store(key).days, bars5: d.bars5 || [], bars15: d.bars15, bars1h: d.bars, bars4h: d.bars4, daily: d.daily,
      drawings: (() => { try { return JSON.parse(localStorage.getItem("szezso.draw." + key)) || []; } catch { return []; } })(), journal: loadJournal(key) };
  }
  if (globalThis.szezsoFlow) out.orderflow = globalThis.szezsoFlow.export();
  download(out, "szezso-tesztadat");
}
// hosszú visszaméréshez: 180 nap gyertyái közvetlenül az OKX-ről (100-asával, a kéréskorlát alatt), csak exportra
let longBusy = false, longStatus = "";
const SPOT_ID = "HYPE-USDT", TFMS = { "5m": 300000, "15m": 900000, "1h": 3600000, "4h": 14400000, "1D": 86400000 };
// a fül közben újrarajzolódhat: a felirat a modulban él, és mindig az aktuális gombra kerül
const say = t => {
  longStatus = t; const b = document.querySelector("[data-export-long]"); if (b) b.textContent = t || "⇩ Hosszú adat export (teljes előzmény)";
};
export async function exportLong(plans) {
  if (longBusy) return;
  longBusy = true;
  const key = "HYPE", inst = plans.insts[key], LAUNCH = Date.UTC(2024, 10, 29), from = LAUNCH, DAYS = Math.ceil((Date.now() - LAUNCH) / 86400000);
  const tfs = [["5m", "bars5"], ["15m", "bars15"], ["1h", "bars1h"], ["4h", "bars4h"], ["1D", "daily"]], got = {}, info = {};
  try {
    for (const [tf, name] of tfs) {
      let bars = await plans.fetchLatest(inst.instId, tf), n = 0;
      while (bars.length && bars[0].t > from) {
        say(`Letöltés: ${tf} · ${new Date(bars[0].t).toISOString().slice(0, 10)} (${bars.length} gyertya)…`);
        await new Promise(r => setTimeout(r, 120));                 // OKX: legfeljebb 20 kérés / 2 mp
        const older = await plans.fetchOlder(inst.instId, tf, bars[0].t);
        if (!older.length || older[0].t >= bars[0].t) break;      // elfogyott az előzmény
        bars = plans.merge(older, bars);
        if (++n > 2600) break;
      }
      // ha az X-Perp előzménye rövidebb (2026.05.20-án indult), a korábbi részt a HYPE/USDT spot gyertyáiból pótoljuk
      let spot = null;
      if (bars.length && bars[0].t > from + 86400000) {
        const first = bars[0].t, sp = [];
        let cur = await plans.fetchOlder(SPOT_ID, tf, first + 100 * TFMS[tf]), k = 0;   // az első lap az átfedést is tartalmazza
        while (cur.length) {
          sp.unshift(...cur);
          if (cur[0].t <= from || ++k > 4000) break;
          say(`Letöltés: ${tf} spot · ${new Date(cur[0].t).toISOString().slice(0, 10)}…`);
          await new Promise(r => setTimeout(r, 120));
          const older = await plans.fetchOlder(SPOT_ID, tf, cur[0].t);
          if (!older.length || older[0].t >= cur[0].t) break;
          cur = older;
        }
        // átfedés: árkülönbség és a forgalom aránya (a spot darabban, az X-Perp szerződésben számol)
        const xm = new Map(bars.map(b => [b.t, b])), ov = sp.filter(b => xm.has(b.t));
        const med = a => { const v = a.filter(x => x > 0).sort((p, q) => p - q); return v.length ? v[v.length >> 1] : 0; };
        const vs = med(ov.map(b => xm.get(b.t).v)) / (med(ov.map(b => b.v)) || 1) || 1;
        const diff = ov.length ? ov.reduce((x, b) => x + Math.abs(xm.get(b.t).c / b.c - 1), 0) / ov.length * 100 : null;
        const pre = sp.filter(b => b.t < first && b.t >= from - 86400000).map(b => ({ ...b, v: b.v * vs, src: "spot" }));
        bars = [...pre, ...bars];
        spot = { instId: SPOT_ID, n: pre.length, first: pre.length ? new Date(pre[0].t).toISOString() : null, until: new Date(first).toISOString(), overlap: ov.length, avgDiffPct: diff == null ? null : +diff.toFixed(4), volScale: +vs.toFixed(6) };
        // ha a spot előzmény is rövidebb: a még régebbi részt sorban a MEXC futures, a MEXC spot és a Binance futures gyertyáiból pótoljuk
        spot.older = [];
        for (const [name, fn] of [["MEXC futures", mexcFutures], ["MEXC spot", mexcSpot], ["Binance futures", binanceFutures], ["KuCoin spot", kucoinSpot], ["Bitget spot", bitgetSpot], ["Hyperliquid perp", hyperliquidPerp]]) {
          if (!bars.length || bars[0].t <= from + 86400000) break;
          try {
            const got2 = await fn(tf, from, bars[0].t, say);
            if (got2.length) { bars = [...got2.map(b => ({ ...b, src: name })), ...bars]; spot.older.push({ src: name, n: got2.length, first: new Date(got2[0].t).toISOString() }); }
            else spot.older.push({ src: name, n: 0 });
          } catch (e) { spot.older.push({ src: name, n: 0, error: String(e.message || e) }); }
        }
      }
      got[name] = bars.filter(b => b.t >= from - 86400000);
      info[tf] = { n: got[name].length, first: got[name].length ? new Date(got[name][0].t).toISOString() : null, ...(spot ? { spot } : {}) };
    }
    // v4.2: a BTC is (a HYPE–BTC együttmozgás vizsgálatához): az OKX BTC-USDT-SWAP gyertyái ugyanettől a naptól
    const btc = {}, BTC_ID = "BTC-USDT-SWAP";
    for (const [tf, name] of tfs) {
      let bars = await plans.fetchLatest(BTC_ID, tf), n = 0;
      while (bars.length && bars[0].t > from) {
        say(`Letöltés: BTC ${tf} · ${new Date(bars[0].t).toISOString().slice(0, 10)} (${bars.length} gyertya)…`);
        await new Promise(r => setTimeout(r, 120));
        const older = await plans.fetchOlder(BTC_ID, tf, bars[0].t);
        if (!older.length || older[0].t >= bars[0].t) break;
        bars = plans.merge(older, bars);
        if (++n > 2600) break;
      }
      btc[name] = bars.filter(b => b.t >= from - 86400000);
      info["BTC " + tf] = { n: btc[name].length, first: btc[name].length ? new Date(btc[name][0].t).toISOString() : null, instId: BTC_ID };
    }
    // v4.53: derivatív adatok a nagy esések előjeleinek méréséhez (open interest, funding, long/short, taker) – hiba esetén is megy tovább
    const derivs = { okx: await okxDerivs(say).catch(e => ({ errors: { all: String(e.message || e) } })) };
    try { derivs.hlFunding = await hlFunding("HYPE", from, Date.now(), say); } catch (e) { derivs.hlFundingError = String(e.message || e); }
    const hlBars = await hlCandles(from, say);
    info.derivs = { okxErrors: derivs.okx.errors, n: Object.fromEntries(Object.entries(derivs.okx).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.length])), hlFunding: (derivs.hlFunding || []).length };
    const out = { exported: new Date().toISOString(), app: "szezso", kind: DAYS > 365 ? "testdata-full" : "testdata-long", days: DAYS, info, rules: RULES, balances: plans.balances(),
      prefs: { remMode: getPref("paper.remMode", "a") }, instruments: { [key]: { inst, days: plans.store(key).days, ...got,
        drawings: (() => { try { return JSON.parse(localStorage.getItem("szezso.draw." + key)) || []; } catch { return []; } })(), journal: loadJournal(key) }, HYPE_HL: hlBars } };
    if (true) {
      // két fájl: a régebbi rész és az utolsó 365 nap (a feltöltési méretkorlát miatt)
      const cut = Date.now() - 365 * 86400000, part = (lo, hi) => { const I = out.instruments[key], o2 = { ...out, part: lo < cut ? "régebbi" : "utolsó 365 nap", instruments: { [key]: { ...I } } };
        for (const [, name] of tfs) o2.instruments[key][name] = (I[name] || []).filter(b => b.t >= lo - 86400000 && b.t < hi);
        o2.instruments.BTC = { inst: { instId: BTC_ID, short: "BTC", tick: 0.1 } }; for (const [, name] of tfs) o2.instruments.BTC[name] = (btc[name] || []).filter(b => b.t >= lo - 86400000 && b.t < hi);
        if (hi === Infinity) { o2.derivs = derivs; o2.instruments.HYPE_HL = out.instruments.HYPE_HL; }                     // a derivatív adatok a 2. (utolsó év) fájlba kerülnek, teljes hosszukban
        return o2; };
      download(part(0, cut), "szezso-teljes-1-regebbi");
      await new Promise(r => setTimeout(r, 1500));
      download(part(cut, Infinity), "szezso-teljes-2-utolso-ev");
    } else download(out, "szezso-hosszu-adat");
    localStorage.setItem("szezso.lastExport", String(Date.now()));
    say(`Kész – 5m ${info["5m"].first ? info["5m"].first.slice(0, 10) : "–"}-tól, 15m ${info["15m"].first ? info["15m"].first.slice(0, 10) : "–"}-tól`);
  } catch (e) {
    say("Hiba: " + String(e.message || e));
  } finally {
    longBusy = false;
    setTimeout(() => say(""), 15000);
  }
}
// ── Kiegészítő export (Zsófi, 2026-12-02): csak az előző export óta (1 nap átfedéssel) – a teljes előzményt nem tölti le újra ──
let incBusy = false, incStatus = "";
const INC_KEY = "szezso.lastExport", INC_FIRST = Date.UTC(2026, 11, 1);          // Claude adatsora 2026.12.01-ig megvan
function incSince() { const v = +localStorage.getItem(INC_KEY); return v > 0 ? v : INC_FIRST; }
const sayInc = t => { incStatus = t; const b = document.querySelector("[data-export-inc]"); if (b) b.textContent = t || `⇩ Kiegészítő export (${new Date(incSince()).toLocaleDateString("hu-HU")} óta)`; };
// a Hyperliquid saját HYPE perp gyertyái (a HL csak a legutóbbi kb. 5000 gyertyát adja idősíkonként: 5m ≈ 17 nap, 1h ≈ 208 nap, 4h ≈ 2,3 év)
async function hlCandles(from, say) { const o = {}, err = {};
  for (const [tf, nm] of [["5m", "bars5"], ["1h", "bars1h"], ["4h", "bars4h"], ["1D", "daily"]]) { try { o[nm] = await hyperliquidPerp(tf, from, Date.now(), say); } catch (e) { err[tf] = String(e.message || e); } }
  return { inst: { venue: "Hyperliquid", coin: "HYPE", tick: 0.001 }, ...o, errors: err }; }
export async function exportInc(plans) {
  if (incBusy) return; incBusy = true;
  const now = Date.now(), since = incSince(), from = since - 86400000, key = "HYPE", inst = plans.insts[key], BTC_ID = "BTC-USDT-SWAP";
  const tfs = [["5m", "bars5"], ["15m", "bars15"], ["1h", "bars1h"], ["4h", "bars4h"], ["1D", "daily"]], info = { since: new Date(since).toISOString(), from: new Date(from).toISOString() };
  const pull = async (id, tf) => { let bars = await plans.fetchLatest(id, tf), n = 0;
    while (bars.length && bars[0].t > from) { sayInc(`Kiegészítés: ${id.split("-")[0]} ${tf} · ${new Date(bars[0].t).toISOString().slice(0, 10)}…`); await new Promise(r => setTimeout(r, 120));
      const older = await plans.fetchOlder(id, tf, bars[0].t); if (!older.length || older[0].t >= bars[0].t) break; bars = plans.merge(older, bars); if (++n > 400) break; }
    return bars.filter(b => b.t >= from); };
  try {
    const H = {}, B = {};
    for (const [tf, name] of tfs) { H[name] = await pull(inst.instId, tf); B[name] = await pull(BTC_ID, tf); info[tf] = { n: H[name].length, first: H[name][0] ? new Date(H[name][0].t).toISOString() : null }; }
    const derivs = { okx: await okxDerivs(sayInc).catch(e => ({ errors: { all: String(e.message || e) } })) };
    try { derivs.hlFunding = await hlFunding("HYPE", from, now, sayInc); } catch (e) { derivs.hlFundingError = String(e.message || e); }
    const hlBars = await hlCandles(from, sayInc);
    let orderflow = null; if (globalThis.szezsoFlow) orderflow = Object.fromEntries(Object.entries(globalThis.szezsoFlow.export()).map(([k, a]) => [k, a.filter(b => b.t >= from)]));
    const out = { exported: new Date(now).toISOString(), app: "szezso", kind: "testdata-inc", info, rules: RULES, balances: plans.balances(), prefs: { remMode: getPref("paper.remMode", "a") },
      instruments: { [key]: { inst, days: plans.store(key).days, ...H, drawings: (() => { try { return JSON.parse(localStorage.getItem("szezso.draw." + key)) || []; } catch { return []; } })(), journal: loadJournal(key) },
        BTC: { inst: { instId: BTC_ID, short: "BTC", tick: 0.1 }, ...B }, HYPE_HL: hlBars }, derivs, orderflow };
    download(out, "szezso-kiegeszites");
    localStorage.setItem(INC_KEY, String(now));
    sayInc(`Kész – ${new Date(from).toLocaleDateString("hu-HU")} óta, 5m: ${info["5m"].n} gyertya`);
  } catch (e) { sayInc("Hiba: " + String(e.message || e)); }
  finally { incBusy = false; setTimeout(() => sayInc(""), 15000); }
}
function download(out, name) {
  const blob = new Blob([JSON.stringify(out)], { type: "application/json" });
  const a = document.createElement("a"), d = new Date();
  a.href = URL.createObjectURL(blob);
  const z = n => String(n).padStart(2, "0");                      // helyi idő: év-hó-nap_óra-perc (pl. 2026-11-29_13-24)
  a.download = `${name}-${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}-${z(d.getMinutes())}.json`;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}


// ——— a robot állapota (Soma gépe → Zsófi Drive-ja) – csak olvasható, a papírszámlától teljesen független ———
function robotBar(key = "robot", title = "Robot (Soma gépe)") {
  const c = cloudState(); if (!c.signedIn && !c[key]) return "";
  if (c.signedIn) refreshRobot();   // legfeljebb percenként kérdez le
  const R = c[key]; if (key !== "robot" && (!R || R.none)) return "";
  const n = x => x == null || !isFinite(x) ? "–" : (+x).toLocaleString("hu-HU", { maximumFractionDigits: 2 }), t = x => x ? fmtT.format(x) : "–";
  let h = `<div style="clear:both;border:1px solid #d8d2ee;background:#f7f5fd;border-radius:8px;padding:6px 10px;margin:4px 0 8px">🤖 <b>${esc(title)}</b> <span class="muted">– csak olvasható; a te papírszámládtól független</span> <button data-rb-ref="1">frissítés</button>`;
  if (!R) return h + `<br><span class="muted">Betöltés…</span></div>`;
  if (R.none) return h + `<br><span class="muted">Még nincs robot-állapot a Drive-on (a robot az első ciklus után tölti fel).</span></div>`;
  const d = R.data;
  if (!d) return h + `<br><span class="down">${esc(R.err || "nincs adat")}</span></div>`;
  const age = Math.round((Date.now() - d.t) / 60000), fresh = age <= 10;
  const mode = d.mode === "dry" ? "száraz futás (semmit nem küld)" : d.mode === "demo" ? "DEMÓ (játékpénz)" : "ÉLES";
  h += `<br><b style="color:${fresh ? "#089981" : "#F23645"}">● ${fresh ? "friss" : "nem frissül"}</b> · utolsó állapot: ${t(d.t)} (${age} perce)${fresh ? "" : " – Soma gépe ki van kapcsolva, vagy a robot áll"}
    · mód: <b>${esc(mode)}</b> · ár: ${n(d.price)}${d.paused ? ' · <b style="color:#e65100">SZÜNET</b>' : ""}${d.halt ? ' · <b style="color:#b71c1c">VÉSZLEÁLLÍTVA</b>' : ""}${d.errors ? ` · hibák: ${d.errors}` : ""}${d.update && d.update.available ? ` · 🔄 új verzió elérhető${d.update.auto ? " (magától települ)" : " (Robot oldal → Frissítés)"}` : ""}`;
  const accs = Object.entries(d.accounts || {});
  if (accs.length) h += `<div style="overflow-x:auto"><table><tr><th>Számla</th><th>Beállított tőke</th><th>Tőke most</th><th>Csúcs</th><th>Kívánt long / short (HYPE)</th><th>Valós long / short (HYPE)</th><th>Megbízás / stop</th></tr>` +
    accs.map(([a, x]) => `<tr><td>${esc(a)}</td><td>${n(d.capital && d.capital[a])}</td><td>${n(x.eq)}</td><td>${n(x.peak)}${x.eq && x.peak ? ` (${Math.round(x.eq / x.peak * 100)} %)` : ""}</td><td>${n(x.want && x.want.long)} / ${n(x.want && x.want.short)}</td><td>${x.haveHype ? `${n(x.haveHype.long)} / ${n(x.haveHype.short)}` : `${n(x.have && x.have.long)} / ${n(x.have && x.have.short)} kt`}</td><td>${x.orders ?? "–"} / ${x.algos ?? "–"}${x.note ? " · " + esc(x.note) : ""}</td></tr>`).join("") + `</table></div>`;
  if (d.mode === "dry") for (const a of d.actions || []) h += `<div class="muted"><b>${esc(a.sub)}</b> – kitenné: ${a.plan && a.plan.length ? a.plan.map(esc).join("<br>") : "semmit"}</div>`;
  if (d.log && d.log.length) h += `<details><summary class="muted">Robot napló (utolsó ${Math.min(15, d.log.length)})</summary><div style="font:12px monospace">${d.log.slice(-15).reverse().map(e => `<div>${t(e.t)} · ${esc(e.kind)} · ${esc(e.msg)}</div>`).join("")}</div></details>`;
  if (R.err) h += `<br><span class="muted">(frissítési hiba: ${esc(R.err)} – a legutóbbi ismert állapot látszik)</span>`;
  return h + `</div>`;
}

// ——— a robot eredménye (2026-12-05, Zsófi kérése) – külön, könnyen átlátható rész: számlánként a nyitott pozíció, a lebegő,
//  a realizált plusz/mínusz, díj, finanszírozás, tőke, élő megbízások. Az adat az OKX-ből jön (robot/pnl.mjs), nem visszaszámolt.
function robotPnl(key = "robot") {
  const R = cloudState()[key], d = R && R.data; if (!d || !d.accounts) return "";
  const accs = Object.entries(d.accounts).filter(([, x]) => x.pnl); if (!accs.length) return "";
  const n = (x, k = 2) => x == null || !isFinite(x) ? "–" : (+x).toLocaleString("hu-HU", { minimumFractionDigits: k, maximumFractionDigits: k });
  const usd = x => x == null || !isFinite(x) ? "–" : `<b style="color:${x > 0.005 ? "#089981" : x < -0.005 ? "#F23645" : "#555"}">${x > 0.005 ? "+" : ""}${n(x)} $</b>`;
  const tm = x => x ? fmtT.format(x) : "–", side = s => s === "long" ? '<b style="color:#089981">LONG</b>' : '<b style="color:#F23645">SHORT</b>';
  const row = (k, v) => `<tr><td class="muted" style="white-space:nowrap;padding-right:10px">${k}</td><td>${v}</td></tr>`;
  const tot = { upl: 0, real: 0, today: 0, value: 0 };
  let h = `<div style="clear:both;border:1px solid #bfe3d6;background:#f3fbf8;border-radius:8px;padding:6px 10px;margin:4px 0 8px">📊 <b>Robot – eredmény</b> <span class="muted">(${d.mode === "demo" ? "DEMÓ, játékpénz" : d.mode === "live" ? "ÉLES" : "száraz futás"} · az OKX adataiból · ${tm(d.t)})</span>`;
  // 2026-12-07 (Zsófi: „kiírnád ezt a papíron követhetőre?”): a TELJES eredmény a robot indulása óta, egy helyen – ez szabályváltáskor sem ugrik
  // A robot első mérési szakaszának kezdete (12.05. 18:09) – amíg a robot nem küldi a pnl.first-öt, ebből számolunk (a robot saját státuszából)
  const FIRST0 = key === "robot" ? FIRST0_ : {}, OPTC = key === "robot" ? OPTC_ : [];   // Soma robotjának korai szakaszai – a Zsófirobotra nem
  const ONEA = d.oneAccount || null, F0 = a => ONEA && a === ONEA ? { t: Math.min(...Object.values(FIRST0).map(f => f.t)), eq0: Object.values(FIRST0).reduce((x, f) => x + f.eq0, 0) } : FIRST0[a];
  { const F = accs.map(([a, x]) => [a, x.pnl.first || (F0(a) && { ...F0(a), flows: 0, change: x.pnl.eq - F0(a).eq0, realized: x.pnl.eq - F0(a).eq0 - x.pnl.upl, periods: 2, periodT: x.pnl.since }), x.pnl]).filter(([, f]) => f);
    if (F.length) { const T = F.reduce((o, [, f, p]) => ({ eq0: o.eq0 + f.eq0, eq: o.eq + p.eq, ch: o.ch + f.change, re: o.re + f.realized, up: o.up + p.upl }), { eq0: 0, eq: 0, ch: 0, re: 0, up: 0 });
      h += `<div style="background:#fff;border:2px solid #089981;border-radius:6px;padding:6px 8px;margin-top:4px"><b>Teljes eredmény a robot indulása óta</b> <span class="muted">(${tm(Math.min(...F.map(([, f]) => f.t)))})</span>`;
      h += `<div style="font-size:15px;margin:2px 0"><b>${usd(T.ch)}</b> <span class="muted">· ${ONEA ? `a közös cross számla (${esc(ONEA)})` : "a két számla együtt"}: ${n(T.eq0)} $ → ${n(T.eq)} $</span></div>`;
      h += `<div>ebből realizált ${usd(T.re)} · lebegő (nyitott pozíciók) ${usd(T.up)}</div>`;
      const t0 = Math.min(...F.map(([, f]) => f.t)), oc = OPTC.filter(c => (ONEA || F.some(([a]) => a === c.acc)) && d.mode !== "live" && c.t >= t0),   /* (2026-12-13) élesben a demó költségei nem */ ocS = oc.reduce((y, c) => y + c.amt, 0);
      if (oc.length) { h += `<div style="margin-top:4px"><b>ebből optimalizációs költség (új rendszer bevezetése): ${usd(ocS)}</b></div>`;
        h += `<div class="muted" style="font-size:12px">${oc.map(c => `· ${esc(c.acc)}: ${esc(c.text)}: ${usd(c.amt)}`).join("<br>")}</div>`;
        h += `<div style="margin-top:2px"><b>A stratégia eredménye a költség nélkül: ${usd(T.ch - ocS)}</b></div>`; }
      h += `<div class="muted" style="font-size:12px">${F.map(([a, f, p]) => `${esc(a)}: ${n(f.eq0)} → ${n(p.eq)} $ (${f.change >= 0 ? "+" : ""}${n(f.change)} $)`).join(" · ")}${F.some(([, f]) => f.flows) ? " · a be/kivett pénz nélkül" : ""}</div>`;
      const per = F.find(([, f]) => f.periods > 1);
      if (per) h += `<div class="muted" style="font-size:12px">Lent számlánként a mostani mérési szakasz látszik (kezdete: ${tm(per[1].periodT)}): szabályváltáskor új szakasz indul, ezért ott a realizált újraindul – a teljes eredmény ettől nem változik.</div>`;
      h += `</div>`; }
    else h += `<div class="muted" style="font-size:12px;margin-top:2px">(A teljes eredmény a robot indulása óta a robot következő frissítése után jelenik meg itt.)</div>`; }
  h += `<div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:4px">`;
  for (const [a, x] of accs) {
    const p = x.pnl; tot.upl += p.upl; tot.real += p.realized; tot.today += p.today.realized; tot.value += p.value;
    let b = `<div style="flex:1 1 300px;background:#fff;border:1px solid #e0ece7;border-radius:6px;padding:6px 8px"><b>${esc(a)}</b><table style="margin-top:2px">`;
    b += row("Nyitott pozíció", p.open.length ? p.open.map(o => `${side(o.side)} <b>${n(o.hype, 1)} HYPE</b> · átlagár ${n(o.avgPx, 4)} → most ${n(o.markPx, 3)} · érték ${n(o.value, 0)} $${o.liqPx ? ` <span class="muted">· likv. ${n(o.liqPx, 2)}</span>` : ""}`).join("<br>") : '<span class="muted">nincs</span>');
    b += row("Lebegő", p.open.length ? p.open.map(o => `${usd(o.upl)}${o.movePct != null ? ` <span class="muted">(ár ${o.movePct >= 0 ? "+" : ""}${n(o.movePct)} %)</span>` : ""}`).join("<br>") : usd(0));
    b += row("Realizált (nettó)", `${usd(p.realized)} <span class="muted">· plusz ${n(p.realizedPlus)} $ · mínusz ${n(p.realizedMinus)} $</span>`);
    b += row("&nbsp;&nbsp;ebből", `<span class="muted">díj ${n(p.fee)} $ · finanszírozás ${n(p.funding)} $</span>`);
    b += p.dayReal != null ? row("Ma realizált", `${usd(p.dayReal)} <span class="muted">(${p.daySrc === "kivonat" ? "az OKX számlakivonat mai tételei" : "az egyenleg változása 0:00 óta"} – díjjal, fundinggal, részzárásokkal; ma lezárt pozíció: ${p.today.n})</span>`)
      + (p.dayEq != null ? row("&nbsp;&nbsp;ma összesen", `${usd(p.dayEq)} <span class="muted">= realizált ${n(p.dayReal)} $ + a lebegő változása ${n(p.dayUpl)} $ – ez a tőke valódi mai változása</span>`) : "")
      + (d.stratDay ? row("&nbsp;&nbsp;stratégia szerint", `${usd(d.stratDay.sum)} <span class="muted">realizált ma${d.stratDay.full ? "" : " (a robot nem futott egész nap)"}. Ha a robot egyszerre több kört tart, az OKX egy összevont pozícióként, KÖZÖS átlagárral könyvel: egy kör nyereséges zárása is lehet nála „mínusz realizált”, cserébe a megmaradt pozíció átlaga javul (a lebegő jobb). A kettő együtt számít.</span>`) : "")
      : row("Ma zárt", p.today.n ? `${usd(p.today.realized)} <span class="muted">(${p.today.n} pozíció)</span>` : '<span class="muted">még semmi</span>');
    b += row("Lezárt pozíciók", p.closedN ? `${p.closedN} db · ${p.wins} nyerő, ${p.losses} vesztes` : '<span class="muted">még nincs</span>');
    b += row("Tőke", `${n(p.eq0)} $ → <b>${n(p.eq)} $</b>${p.change != null ? ` (${usd(p.change)})` : ""}${p.flowsNet ? ` <span class="muted">· be/ki: ${n(p.flowsNet)} $ külön</span>` : ""}`);
    b += `</table>`;
    if (p.orders && p.orders.length) b += `<div style="margin-top:4px"><span class="muted">Élő megbízások:</span><div style="font-size:12px">${p.orders.map(o => `${o.kind === "stop" ? "🛡 stop" : o.side === "buy" ? "🟢 vétel" : "🔴 eladás"} ${n(o.px, 4)} × ${n(o.hype, 1)} HYPE <span class="muted">– ${esc(o.why || o.posSide)}</span>`).join("<br>")}</div></div>`;
    if (p.closed && p.closed.length) b += `<details style="margin-top:4px"><summary class="muted">Utolsó lezárt pozíciók (${p.closed.length})</summary><div style="font-size:12px">${p.closed.map(c => `${tm(c.t)} · ${side(c.side)} ${n(c.hype, 1)} HYPE · ${n(c.openPx, 3)} → ${n(c.closePx, 3)} · ${usd(c.realized)}${c.liq ? " · <b>likvidálva</b>" : ""}`).join("<br>")}</div></details>`;
    if (p.histErr) b += `<div class="muted" style="font-size:12px">(a lezárt pozíciók most nem olvashatók – a realizált rész hiányos lehet)</div>`;
    h += b + `</div>`;
  }
  h += `</div>`;
  if (accs.length > 1) h += `<div style="margin-top:6px"><b>Összesen:</b> lebegő ${usd(tot.upl)} · realizált ${usd(tot.real)} · ma zárt ${usd(tot.today)} · nyitott érték ${n(tot.value, 0)} $</div>`;
  h += `<div class="muted" style="font-size:12px;margin-top:4px">Realizált = a lezárt (és a részben lezárt) pozíciók eredménye a követés indulása óta (${tm(accs[0][1].pnl.since)}), díjjal és finanszírozással együtt. A tőke változása = realizált + lebegő.</div>`;
  return h + `</div>`;
}

// ——— felhőszinkron (Google Drive) sáv ———
let cloudSub = null;
function cloudBar() {
  const c = cloudState(), t = x => fmtT.format(x);
  let h = `<div style="clear:both;border:1px solid #c9d7ee;background:#f3f7fd;border-radius:8px;padding:6px 10px;margin:4px 0 8px">☁ <b>Felhő (Google Drive)</b>: `;
  if (!c.on && !c.signedIn) h += `kikapcsolva. <button data-cl-in="1">☁ Belépés Google-fiókkal</button> <span class="muted">– a mentés a Drive-od „szezso” mappájába kerül (7 napi mentés + order flow); a rendszer csak a saját fájljait látja.</span>`;
  else if (!c.signedIn) h += `${c.email ? esc(c.email) + " · " : ""}belépés szükséges. <button data-cl-in="1">☁ Belépés</button> <span class="muted">${c.last ? "Utolsó feltöltés: " + t(c.last) : ""}</span>`;
  else h += `${esc(c.email)} · ${c.busy ? "szinkron…" : esc(c.msg || "")} <button data-cl-sync="1" ${c.busy ? "disabled" : ""}>Szinkron most</button> <button data-cl-out="1">Kilépés</button>`;
  if (c.err) h += `<br><span class="down">${esc(c.err)}</span>`;
  if (c.offer) h += `<br><b>A felhőben frissebb mentés van egy másik eszközről</b> (${esc(c.offer.devName || "eszköz")}, ${t(c.offer.t)}). <button data-cl-load="${esc(c.offer.id)}">Betöltés (összefésül)</button> <button data-cl-skip="1">Most nem</button>`;
  if (c.signedIn && c.files && c.files.length) h += `<details style="margin-top:4px"><summary class="muted">Mentések a felhőben (${c.files.length})</summary>${c.files.map(f => `<div>${esc(f.day)} · ${esc(f.devName || "")} · ${t(f.t)} · ${Math.round((+f.size || 0) / 1024)} kB <button data-cl-load="${esc(f.id)}">betöltés</button></div>`).join("")}</details>`;
  return h + `</div>`;
}
function bindCloud(el, rerender) {
  if (!cloudSub) cloudSub = onCloud(() => { try { rerender(); } catch {} });
  const q = s => el.querySelector(s);
  const bi = q("[data-cl-in]"); if (bi) bi.onclick = () => signIn().catch(() => {});
  const bs = q("[data-cl-sync]"); if (bs) bs.onclick = () => syncNow(true);
  const br = q("[data-rb-ref]"); if (br) br.onclick = () => refreshRobot(true);
  const bo = q("[data-cl-out]"); if (bo) bo.onclick = () => { if (confirm("Kilépsz a Google-fiókból? A felhőszinkron kikapcsol (a felhőben lévő mentések megmaradnak).")) signOut(); };
  const bk = q("[data-cl-skip]"); if (bk) bk.onclick = () => dismissOffer();
  el.querySelectorAll("[data-cl-load]").forEach(b => b.onclick = async () => {
    if (!confirm("Betöltöd ezt a felhőmentést? A rajzok és az order flow összefésülődik a meglévőkkel, a többi beállítás (napló, tervek, egyenlegek) a mentésből jön. Utána az oldal újratölt.")) return;
    b.disabled = true; b.textContent = "betöltés…";
    try { const sum = await loadFromCloud(b.dataset.clLoad); alert(`Betöltve: ${sum.rajz} új rajz, ${sum.beallitas} beállítás/napló, ${sum.orderflow} új order flow gyertya. Az oldal most újratölt.`); location.reload(); }
    catch (e) { alert("A betöltés nem sikerült: " + e.message); b.disabled = false; b.textContent = "betöltés"; }
  });
}
