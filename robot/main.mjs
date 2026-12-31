// szezso robot – végrehajtó (a tableten Termuxban, éjjel-nappal). Lásd docs/ROBOT.md és robot/README.md.
//   node robot/main.mjs            – indítás (PIN-t kér; a beállítás: robot/data/config.json)
// Üzemmód (config.mode): "dry" = száraz futás (csak számol és naplóz, semmit nem küld), "demo" = OKX demó-kereskedés
//  (demó-kulcsokkal), "live" = éles. A mód csak a config fájlban, PIN-nel indított robotnál változtatható.
// 5 percenként (a gyertyazárás után ~20 mp-cel): friss gyertyák → stratégia (ugyanaz a motor, mint a Papír) → kívánt állapot
//  számlánként → egyeztetés az OKX-szel → csak a különbség megy ki. Közben: életjel (cancel-all-after), védőkorlátok, napló,
//  állapot a Robot fülnek (http://127.0.0.1:8787/status).
import fs from "fs";
import path from "path";
import http from "http";
import crypto from "crypto";
import readline from "readline";
import { execFile } from "child_process";
import { fileURLToPath } from "url";
import { DATA_DIR, loadKeys, deviceBound, DPAPI } from "./keystore.mjs";
import { Okx, instrument, REST, okxHooks } from "./okx.mjs";
import { makeEngine, RULES, REAL_V } from "./engine.mjs";
import { desiredState, reszLimit, reszQ } from "./desired.mjs";
import { plan, execute, readActual, idOf, fmt, toltesUtan } from "./reconcile.mjs";
import { NyolcRobot, N8ALAP, N8ID } from "./nyolc-robot.mjs"; import { HirRobot, HIRMERET } from "./hir-robot.mjs";
import { kepRov, hianyzoZaro, hianySzo, ofOlvas, karikaMegb } from "../js/engine/egeszkep.js"; import { gpSzo } from "../js/engine/karika.js"; import { tpRes, tpResSzo } from "../js/engine/tpres.js";
import { olvaso, olvSzo, olvKor } from "../js/olvaso.js"; import { korSzavazat, szavFej } from "../js/korszav.js"; import { eroFogy, eroSzo, divRendnel, nagyPiac, NAGY, cvdDivek, volRovid } from "../js/ero.js"; import { wyckoffScan } from "../js/engine/wyckoff2.js"; import { osszesseg, osszSzo, footprintek, egyuttallas } from "../js/engine/osszesseg.js";
import { pnlSummary, dayStartBudapest } from "./pnl.mjs";
// (2026-12-19, Zsófi: „csinálj meg minden mást” – Zsofirobot 00:35 után hiba nélkül megfagyott, a port foglalt maradt): belső életjel-fájl
//  a figyelőnek – 15 mp-enként a mostani idő; ha a robot programja megfagy, ez sem frissül, és a figyelő (run.mjs) újraindítja.
//  Csak fájlírás: a kereskedést nem érinti. (A fájl a program legelején indul, hogy a lassú induló adatletöltés alatt se tűnjön megfagyottnak.)
const ELET_F = path.join(DATA_DIR, "elet-belso.txt"), eletIr = () => { try { fs.writeFileSync(ELET_F, String(Date.now())); } catch {} };
eletIr(); setInterval(eletIr, 15000);
import { Drive, loadClient } from "./drive.mjs";
import { GhState } from "./ghstate.mjs";
import { whyNot } from "./why.mjs";
import { hegyJel } from "../js/engine/hegy.js";
import { harmFigyelo, harmHatas } from "../js/engine/harmonik.js";
import { tbsFigyelo, tbsSzoveg } from "../js/engine/tbs.js";
import { napAllasok, napNev, napTav } from "../js/engine/profil.js";
import { obErkezes, obRiaszt } from "../js/engine/obreteg.js"; import { hetiKep, hetiSzo } from "../js/engine/heti.js";
import { nyClock } from "../js/engine/ny.js";
import { to15 } from "../js/filters.js";

const HERE = path.dirname(fileURLToPath(import.meta.url)), ICONS = path.join(HERE, "..", "icons");
// a robot saját Robot-oldalának fájljai (kód nélkül is elérhetők, csak ezek a rögzített fájlok): oldal, Robot fül, telepíthetőség
const PUBLIC = { "/": [path.join(HERE, "panel.html"), "text/html; charset=utf-8"], "/robotview.js": [path.join(HERE, "..", "js", "robotview.js"), "text/javascript; charset=utf-8"], "/optc.js": [path.join(HERE, "..", "js", "optc.js"), "text/javascript; charset=utf-8"], "/elemzes.js": [path.join(HERE, "..", "js", "elemzes.js"), "text/javascript; charset=utf-8"],   // (2026-12-17) a Robot fül elemzéskártyája – nélküle a panel „Betöltés…”-nél elakadt
  "/manifest.webmanifest": [path.join(HERE, "panel.webmanifest"), "application/manifest+json"], "/sw.js": [path.join(HERE, "panel-sw.js"), "text/javascript; charset=utf-8"],
  "/icon-192.png": [path.join(ICONS, "icon-192.png"), "image/png"], "/icon-512.png": [path.join(ICONS, "icon-512.png"), "image/png"] };
// (2026-12-29) a lap moduljai (a robotview.js 12-29 óta a js/engine-ből is tölt): csak a js mappa .js fájljai, almappából csak az engine; adat nincs bennük, a gombokhoz továbbra is kód és PIN kell
const modul = pk => { const m = /^\/((?:engine\/)?[A-Za-z0-9_-]+\.js)$/.exec(pk); if (!m) return null; const f = path.join(HERE, "..", "js", ...m[1].split("/")); return fs.existsSync(f) ? [f, "text/javascript; charset=utf-8"] : null; };
const CFG_F = path.join(DATA_DIR, "config.json"), STATE_F = path.join(DATA_DIR, "state.json"), LOG_F = path.join(DATA_DIR, "log.jsonl");
const DEF = { mode: "dry", instId: "HYPE-USD_UM_XPERP-310523", start: Date.now(), accounts: { "Fő": 51000, "Al1": 51000 }, lever: 10,
  warnPct: 0.70, pausePct: 0.50, staleMs: 120000, port: 8787, deadman: 120, marginCcy: ["USDC", "USD"], autoUpdate: "demo", locked: false, token: null };
const cfg = { ...DEF, ...(() => { try { return JSON.parse(fs.readFileSync(CFG_F, "utf8")); } catch { return {}; } })() };
// (2026-12-17, Zsófi: „Nekem egy másik kell, Zsófirobot. 2 külön kereskedés.”) több robot egymás mellett: a config.json „robot” mezője a robot neve
//  (pl. "Zsofirobot"). Ha meg van adva, a példányzár (peldany-<név>.json), a GitHub-állapot (allapot-<név>.json), a Drive-állapot és a Telegram-üzenetek
//  a saját nevén mennek – így a két robot nem zárja ki és nem írja felül egymást. Név nélkül minden a régi (Soma robotja változatlan).
// „cimke”: csak a Telegram-címke, a fájlokhoz nem nyúl (Soma robotjánál: "Somarobot")
const RID = String(cfg.robot || "").replace(/[^A-Za-z0-9_-]/g, ""), LOCKF = RID ? `peldany-${RID}.json` : "peldany.json";
fs.mkdirSync(DATA_DIR, { recursive: true });
// hozzáférési kód a távoli nézéshez (Zsófi tabletje → Soma gépe, Tailscale-en): nélküle az állapot sem látszik
if (!cfg.token) cfg.token = (await import("crypto")).randomBytes(18).toString("base64url");
fs.writeFileSync(CFG_F, JSON.stringify(cfg, null, 2));
const S = (() => { try { return JSON.parse(fs.readFileSync(STATE_F, "utf8")); } catch { return {}; } })();
S.peak = S.peak || {}; S.warned = S.warned || {}; S.paused = !!S.paused; S.halt = !!S.halt;
// tőke-alap (2026-12-05): a tőke = csak a fedezetként beszámító valuták (marginCcy, alap USDC + USD) értéke – a nem fedező
//  coinok (pl. a demó USDG-je) nélkül. A régi alap (az egész számla, totalEq) csúcsai ehhez képest túl magasak lennének → a
//  váltáskor EGYSZER töröljük a csúcsokat, különben a robot azonnal „visszaesést” látna és szünetet tartana.
const EQ_BASIS = "margin-v1:" + [].concat(cfg.marginCcy || ["USDC", "USD"]).join(",");
let PEAK_RESET = false;
if (S.eqBasis !== EQ_BASIS) { PEAK_RESET = Object.keys(S.peak).length > 0; S.peak = {}; S.warned = {}; S.eqBasis = EQ_BASIS; }
// be- és kifizetés (2026-12-05): a felismert / kézzel rögzített pénzmozgások. A stratégia a mozgás pillanatától számol vele
//  (a nyitott körök változatlanok, az újak az új tőkéhez méreteződnek); a csúcs is igazodik, így egy kivét nem „visszaesés”.
//  Csak a funkció bekapcsolása UTÁNI mozgás számít (a kezdőtőke a beállításban van) → flowSince.
S.flows = S.flows || []; S.flowSince = S.flowSince || Date.now(); S.billSeen = S.billSeen || [];
const saveState = () => fs.writeFileSync(STATE_F, JSON.stringify(S));
const recent = [];
// (2026-12-11, Zsófi: „a részletező parancssorokat ír ki … nem látom át”) emberi nyelvű eseménylista a Robot fülnek: belépés / DCA / zárás
//  (a stratégia szerint) és a tőzsdei töltések egy sorba összevonva (ár, menny., díj, eredmény, a stratégia árától való eltérés). Csak kijelzés.
// friss (≤ 60 perces) medvés delta-divergencia a belépő üzenetébe – csak szöveg
function ofNote(dir) { try { const L = (OFL && OFL.summary().bdd) || [], TF = { "5m": 300000, "15m": 900000, "1h": 3600000 }, now = Date.now();
    const x = L.filter(e => e.tf !== "5m").map(e => ({ ...e, end: e.t + (TF[e.tf] || 300000) })).filter(e => now - e.end <= 3600000).sort((a, b) => (TF[b.tf] || 0) - (TF[a.tf] || 0) || b.end - a.end)[0];
    if (!x) return ""; const m = Math.max(0, Math.round((now - x.end) / 60000));
    return dir < 0 ? `order flow: medvés delta-div ${x.tf} (${m} perce) – megerősíti a shortot (csak jelzés)` : `⚠ order flow: medvés delta-div ${x.tf} (${m} perce) – ellentmond a longnak (csak jelzés)`; } catch { return ""; } }
function evt(e) { S.events = S.events || []; S.events.push({ t: Date.now(), ...e }); if (S.events.length > 250) S.events.splice(0, S.events.length - 250); }
function log(kind, msg, extra = {}) { const e = { t: Date.now(), kind, msg, ...extra }; recent.push(e); if (recent.length > 300) recent.shift(); fs.appendFileSync(LOG_F, JSON.stringify(e) + "\n"); console.log(new Date(e.t).toLocaleString("hu-HU"), kind, msg); }
if (PEAK_RESET) log("beállítás", `tőke-alap: csak ${EQ_BASIS.split(":")[1]} (a fedezet) – a csúcsok újraindulnak`);
// értesítés CSAK ezen az eszközön (Termux:API, ha telepítve van)
let tg = null;   // Telegram-riasztás (2026-12-08) – a keys betöltése után jön létre
const NOTI = {}, MISM = {}; let ERRN = 0;  // ugyanaz a riasztás legfeljebb óránként egyszer
function notify(title, text, key) { const k = key || title + text; if (NOTI[k] && Date.now() - NOTI[k] < 3600000) return; NOTI[k] = Date.now();
  execFile("termux-notification", ["--title", title, "--content", text, "--priority", "high"], () => {}); log("értesítés", title + ": " + text);
  if (tg) tg.send(`${title}\n${text}`).catch(e => log("figyelmeztetés", "Telegram: " + e.message)); }

// kör-értesítések (2026-12-09): S.tn = { id: { f: teljesült lábak, z: zárva } }; a kulcsok egyediek, így a notify óránkénti szűrője nem nyel el semmit
const f4 = x => x == null ? "–" : (+x).toFixed(3), sideHu = d => d > 0 ? "LONG" : "SHORT";
// 2026-12-10 (Zsófi): tartalmas üzenetek – belépés: ár, méret, TP1, következő DCA helye és mérete; DCA: melyik belépőhöz, méret, átlag,
//  TP1, következő DCA; zárás: ár, méret, profit, várható új belépő. Az árak a stratégia árai (a robot ugyanazt tölti az OKX-en, piacinál pár centtel eltérhet).
const hu = (x, d = 2) => x == null || !isFinite(x) ? "–" : (+x).toLocaleString("hu-HU", { minimumFractionDigits: d, maximumFractionDigits: d });
const tpTxt = t => { if (t.card && t.cTp > 0) return (t.cTps || []).slice(t.cTpI || 0).map((z, i) => `${i ? "TP" + ((t.cTpI || 0) + i + 1) + " " : ""}${hu(z.p, 3)}${z.pct < 100 && i < (t.cTps.length - (t.cTpI || 0) - 1) ? ` (${z.pct} %)` : ""}`).join(" · ") + " (Elemzés-kártya)";   // (2026-12-20) a kártyás kör saját TP-lépcsője
  const a = t.tp1 && t.tp1.p ? t.tp1 : t.tp; return a && a.p ? `${hu(a.p, 3)}${a.why ? " (" + String(a.why).slice(0, 60) + ")" : ""}${t.tp1 && t.tp2 && t.tp2.p && t.tp2 !== t.tp1 ? ` · TP2 ${hu(t.tp2.p, 3)}` : ""}` : "–"; };
// (2026-12-15, Zsófi: „0,0 HYPE” félrevezető) ha a krach-keret miatt a láb mérete 0, azt írja ki, hogy nincs DCA
const nextDca = t => { const f = t.filled || 0, L = t.legs && t.legs[f]; if (L && L.p > 0 && !L.off && !((L.units || 1) * (t.unit || 0) >= 0.05)) return "nincs DCA (a krach-keret nem enged több lábat)"; return L && L.p > 0 && !L.off ? `${hu(L.p, 3)} · ${hu((L.units || 1) * (t.unit || 0), 1)} HYPE (${String(L.why || "").replace(/\s*\(.*$/, "").slice(0, 40)})` : "nincs több DCA-láb"; };
let NEXTIN = [], STARTMSG = false, NEWSARGS = null, LASTSIM = null, PENDLIM = [];
// (2026-12-18, Zsófi: „Ehhez gyorsaság kellene” – „Kezelhetné … külön kereskedésként (ugyanott úgysem nyithat másikat)” – „B válasz.” – „Csinálhatod.”)
//  GYORS ÁG a hegy + RSI-KDJ belépőhöz: a 15m zárás után, az 5m adat letöltése után AZONNAL (a stratégia ~8 mp-es számolása előtt) dönt a
//  js/engine/hegy.js-sel – ugyanaz a döntés, mint a stratégiáé –, és az előző ciklusban előre kiszámolt mérettel (sim.sb.hegyPrep) piaci áron nyit.
//  Utána a stratégia ugyanezt a kört a sajátjának veszi; a méret apró eltérését (pl. az erős támasznál járó × 1,5-öt) a rendes pozíció-igazítás pótolja.
let FASTPREP = null;
async function fastPath(TT) {
  const P = FASTPREP, want = TT.turn - 300000; if (!P || P.T !== TT.turn) return null;
  const b5 = await eng.quick5(want); if (!b5.length || b5[b5.length - 1].t !== want) { log("figyelmeztetés", "gyors ág: a most zárult gyertya még nem jött meg – a rendes ciklus dönt"); return null; }
  const sig = hegyJel({ drawings: S.rajzok || [], bars5: b5, b15: to15(b5), T: TT.turn, used: new Set([...(P.used || []), ...(S.fastSkip || [])]) }); if (!sig) return null;
  const q = P[sig.dir], side = sig.dir > 0 ? "long" : "short";
  if (!q) { log("gyors ág", `hegy + RSI-KDJ ${side} jel, de a stratégia szerint most nincs rá szabad hely / méret – a rendes ciklus dönt`); return null; }
  const mult = sig.dir > 0 && q.L != null && sig.close >= q.L && sig.close <= q.L * 1.03 ? q.lgB : 1;
  const acc = ONE || q.sub, o = ex[acc]; if (!o || !(inst.ctVal > 0)) return null;
  const sz = Math.floor(q.unit * q.u0 * mult * q.e / sig.close / inst.ctVal / inst.lotSz) * inst.lotSz; if (!(sz >= inst.minSz)) return null;
  const why = `GYORS ÁG – Hegy + RSI-KDJ ${side} (nyílhegy ${sig.tip.toFixed(3)}, 15m RSI ${sig.rsi.toFixed(1)}, J ${sig.j.toFixed(1)}, záróár ${sig.close})`;
  const res = await execute(o, TRADE_ID, [{ type: "market", posSide: side, side: sig.dir > 0 ? "buy" : "sell", reduceOnly: false, sz, why }], inst), sec = ((Date.now() - TT.turn) / 1000).toFixed(1);
  for (const r of res) log(r.ok ? "megbízás" : "elutasítva", `${acc}: ${r.type} ${r.side || ""} ${r.posSide || ""} × ${r.sz || ""} – ${r.why}${r.ok ? "" : " – " + r.err}`);
  log("időzítés", `gyors ág: piaci megbízás kint +${sec} mp-cel a gyertyazárás után`);
  if (!res.some(r => r.ok)) return null;
  { const R = (S.reo || {})[acc]; if (R && R[side]) R[side].have = (R[side].have || 0) + sz; }   // a saját piaci megbízásunk – nem tőzsdei zárás
  S.fast = { T: TT.turn, dir: sig.dir, acc, sub: q.sub, sz, id: sig.id }; saveState();
  notify(`⚡ GYORS BELÉPŐ – Hegy + RSI-KDJ ${side}`, `számla: ${q.sub}${ONE ? ` (${ONE})` : ""}
${(sz * inst.ctVal).toFixed(1)} HYPE piaci áron, +${sec} mp-cel a 15m zárás után
a rajzolt nyíl hegye ${sig.tip.toFixed(3)} · 15m RSI ${sig.rsi.toFixed(1)}, J ${sig.j.toFixed(1)}`);
  return S.fast; }
// (2026-12-10, Zsófi: „Igen”) az induló üzenet csak valódi újraindulásnál vagy szabályverzió-váltásnál jön, sima automatikus kódfrissítés után nem
{ const U = S.updRestart; S.updRestart = null; if (U && Date.now() - U.t < 15 * 60000 && U.v === RULES.v) STARTMSG = true; }   // a még nem töltött (várakozó) belépők a legutóbbi ciklusból – a zárásüzenet „várható új belépő” sorához
// (2026-12-17) egy lezárt kör VALÓDI eredménye a tőzsdei töltésekből (S.events „töltés”): a kör első töltése előtti 2 perctől a zárásig (+5 perc),
//  az irányának megfelelő (long/short) töltések – csak ha a kör élete alatt nem futott vele azonos irányú másik kör (különben közös a pozíció: amb)
// (2026-12-17, Zsófi: „Dca igen meg pozitív stop, tp nem”) a stratégia futó köreinek VALÓDI tőzsdei átlagára a saját nyitó töltéseikből
//  (a kör első töltése előtti 2 perctől most-ig, az iránynak megfelelő vételek/eladások). Csak ha a kör egyedül futott az irányában – közös
//  pozíciónál a töltés nem rendelhető egy körhöz, ott a stratégia átlagára marad (ezt a robot naplózza).
// (2026-12-18) a stratégia futó körei, amelyek nagyobb pozíciót kérnek, mint ami a tőzsdén van (pl. szünet alatt papíron nyíltak) – Folytatás előtti ellenőrzés
function paperMismatch() { if (!LASTSIM) return []; const W = desiredState(LASTSIM, { rkSplit: 0.5, noPend: true });
  const wl = Object.values(W).reduce((a, x) => a + (x.pos.long || 0), 0), ws = Object.values(W).reduce((a, x) => a + (x.pos.short || 0), 0);
  const hl = Object.values(status.accounts).reduce((a, x) => a + ((x.haveHype && x.haveHype.long) || 0), 0), hs = Object.values(status.accounts).reduce((a, x) => a + ((x.haveHype && x.haveHype.short) || 0), 0);
  const dl = wl - hl, ds = ws - hs; return (status.trades || []).filter(t => t.open > 0 && ((t.dir > 0 && dl > 0.05) || (t.dir < 0 && ds > 0.05))); }
const FUNDP = {};
// (2026-12-21) a kör valódi átlagára a FUNDINGGAL eltolva (mint az OKX breakeven ára): long: átlag − funding / HYPE (fizetett funding → feljebb),
//  short: átlag + funding / HYPE (fizetett → lejjebb). Csak ha a tőzsdei pozíció a kör első töltése körül nyílt (egy kör egy pozíció), és legfeljebb ±2 %.
function fundAdj(t, a) { const ps = t.dir > 0 ? "long" : "short", F = FUNDP[ps];
  if (!F || !(F.hype > 0) || !F.f || !(a > 0) || (F.cT && F.cT < t.fills[0].t - 600000)) return { a, f: 0 };
  const d = -t.dir * F.f / F.hype; return Math.abs(d) <= a * 0.02 ? { a: +(a + d).toFixed(4), f: +F.f.toFixed(4) } : { a, f: 0 }; }
function realAvgMap() { const all = (NEWSARGS && NEWSARGS[2]) || [], out = {};
  const act = all.filter(t => t.state === "aktív" && t.open > 0 && t.fills && t.fills.length);
  for (const t of act) { const ps = t.dir > 0 ? "long" : "short", t0 = t.fills[0].t - 120000;
    if (act.some(x => x !== t && x.dir === t.dir)) { log("valódi átlagár", `${t.window || "kör"}: azonos irányú másik kör is fut – a pozitív stop a stratégia átlagárából számol`); continue; }
    const F = (S.events || []).filter(e => e.kind === "töltés" && e.posSide === ps && (e.side === "buy") === (t.dir > 0) && e.t >= t0), q = F.reduce((a, e) => a + e.hype, 0);
    const E0 = F.filter(e => e.t <= t.fills[0].t + 600000), qe = E0.reduce((a, e) => a + e.hype, 0);   // a belépő (első) töltései: a DCA-igazításhoz
    // t: az első valódi töltés ideje – a stratégia csak az ezután záruló gyertyákra használja a valódi átlagot (2026-12-18 este)
    const a0 = q > 0 ? +(F.reduce((a, e) => a + e.px * e.hype, 0) / q).toFixed(4) : 0, FA = fundAdj(t, a0);
    if (FA.f && S.fundLog !== `${t.fills[0].t}|${FA.f}`) { S.fundLog = `${t.fills[0].t}|${FA.f}`; log("valódi átlagár", `${t.window || "kör"} ${t.dir > 0 ? "long" : "short"}: funding eddig ${FA.f.toFixed(2)} $ → a nyereségességi ár ${a0} → ${FA.a} (a TP / pluszban zárás ehhez mér)${FUNDP[t.dir > 0 ? "long" : "short"] && FUNDP[t.dir > 0 ? "long" : "short"].be ? ` · az OKX breakeven ára: ${FUNDP[t.dir > 0 ? "long" : "short"].be} (összevetéshez)` : ""}`); }
    if (q > 0) out[`${t.window || ""}|${t.dir}|${t.fills[0].t}|${t.sub || ""}`] = { a: FA.a, a0, fund: FA.f, e: qe > 0 ? +(E0.reduce((a, e) => a + e.px * e.hype, 0) / qe).toFixed(4) : null, t: Math.min(...F.map(e => e.t)) }; }
  return out; }
function realIn(t) { const ps = t.dir > 0 ? "long" : "short", t0 = t.fills[0].t - 120000, t1 = t.fills[0].t + 600000;
  const F = (S.events || []).filter(e => e.kind === "töltés" && e.posSide === ps && (e.side === "buy") === (t.dir > 0) && e.t >= t0 && e.t <= t1), q = F.reduce((a, e) => a + e.hype, 0);
  return q > 0 ? { q, px: F.reduce((a, e) => a + e.px * e.hype, 0) / q, slip: F.some(e => e.slip != null) ? F.reduce((a, e) => a + (e.slip || 0), 0) : null } : null; }
function realOf(t, all, lastT) { const ps = t.dir > 0 ? "long" : "short", t0 = t.fills[0].t - 120000, t1 = Math.max(lastT || 0, Date.now() - 1) + 300000;
  const amb = (all || []).some(x => x !== t && x.dir === t.dir && x.fills && x.fills.length && x.fills[0].t < (lastT || Date.now()) && (x.state === "aktív" ? x.open > 0 : Math.max(x.fills[x.fills.length - 1].t, ...(x.exits || []).map(e => e.t), 0) > t.fills[0].t));
  if (amb) return { amb: true };
  const F = (S.events || []).filter(e => e.kind === "töltés" && e.posSide === ps && e.t >= t0 && e.t <= t1), opn = F.filter(e => (e.side === "buy") === (t.dir > 0)), cls = F.filter(e => (e.side === "buy") !== (t.dir > 0));
  const qi = opn.reduce((a, e) => a + e.hype, 0), qo = cls.reduce((a, e) => a + e.hype, 0); if (!(qi > 0) || Math.abs(qi - qo) > 0.15) return { ok: false };
  const fee = F.reduce((a, e) => a + (e.fee || 0), 0), pnl = F.reduce((a, e) => a + (e.pnl || 0), 0);
  return { ok: true, q: qi, inPx: opn.reduce((a, e) => a + e.px * e.hype, 0) / qi, outPx: cls.reduce((a, e) => a + e.px * e.hype, 0) / qo, fee, net: pnl - fee }; }
function tradeNews(trades, price, all) {
  // (2026-12-10) szabályváltáskor a stratégia a múltat újraszámolja – a régi körök új kulccsal jöhetnek: ilyenkor csendben megjelöli őket
  const first = !S.tn || S.tnV !== RULES.v; if (S.tnV !== RULES.v) { S.tnV = RULES.v; S.tn = {}; } S.tn = S.tn || {}; let ch = false; const old = Date.now() - 30 * 60000;
  try { NEXTIN = (all || []).filter(t => t.state === "aktív" && !(t.filled > 0) && t.legs && t.legs[0] && t.legs[0].p > 0).slice(-4).map(t => `${/\b(long|short)\b/i.test(t.window || "") ? t.window : (t.window || "kör") + " " + sideHu(t.dir)} @ ${hu(t.legs[0].p, 3)}`)
    .concat((S.paused || S.halt) ? [] : (PENDLIM || []).map(p => `${p.why ? String(p.why).replace(/ – függő limit.*$/, "") : "Nyílhegy " + (p.dir > 0 ? "long" : "short")} – függő limit @ ${hu(p.px, 3)} · ${hu(p.qty, 1)} HYPE`)   /* (2026-12-21) a függő belépő saját neve (pl. Elemzés short), nem mindig „Nyílhegy” */); } catch { NEXTIN = []; }   // (2026-12-18) a tőzsdére kitett függő nyílhegy-limitek is
  // JAVÍTVA 2026-12-15: a kulcsban a számla és a belépő oka is benne van – két azonos nevű, azonos idejű kör (pl. 03:30-kor a 15m eső csatorna a Fő-n és
  //  a 15m eső ék az Al1-en) eddig egy kulcsot kapott, így a második BELÉPÉS (és később a ZÁRÁS-a) elmaradt
  // (v5.13) a kártya köre dinamikus TP-re váltott (1 / 4 órás vagy napi zárás a szint túloldalán): egyszer szól róla
  for (const t of trades) if (t.card && t.cInvHit && t.cDyn && t.state === "aktív" && t.open > 0 && !(S.invN = S.invN || {})[t.cardKey]) { S.invN[t.cardKey] = Date.now(); ch = true;
    if (!first) notify(`🟠 DINAMIKUS TP – Elemzés ${t.dir > 0 ? "LONG" : "SHORT"}`, `${t.cInvW || "zárás a szint túloldalán"}\n${t.cAnch > 0 ? `amíg ez a ${t.dir > 0 ? "legalsó long" : "legfelső short"}, ${hu(Math.min(t.open, t.cAnch), 1)} HYPE horgony bent marad, a többi` : `a fix TP-k lekerültek, ${hu(t.open, 1)} HYPE`} az első 15 perces RSI-KDJ ellenjelre zár, csak nyereségben\nátlagár: ${hu(t.avg, 3)}`); }
  for (const t of trades) { const k = `${t.window || ""}|${t.dir}|${t.fills[0].t}|${t.sub || ""}|${String(t.why || "").slice(0, 40)}`, was = S.tn[k], closed = t.state !== "aktív" && t.state !== "vár", f = t.filled || 0;
    const lastT = Math.max(t.fills[t.fills.length - 1].t, ...(t.exits || []).map(e => e.t), 0);
    // JAVÍTVA 2026-12-11: ha egy kör először csak utólag jelenik meg (a belépője 20 percnél régebbi – pl. a CME-rés későn látszott), a robot élőben nem
    //  nyitotta meg: nem küld róla BELÉPÉS-t (a 01:00-s üzenet ilyen volt)
    // (2026-12-15, Zsófi: „a kijelzésből és az összegből kiszednéd?”) csak-papír kör: vészleállítva vagy szünetben jelent meg, és élesben (leállítás
    //  nélkül) sosem futott – a robot nem nyitotta meg a tőzsdén; a zárása nem esemény és nem Telegram-üzenet (csak a naplóba kerül)
    if (S.tn[k] && !closed) { if (S.halt || S.paused) S.tn[k].h = true; else S.tn[k].live = true; }
    // (2026-12-18 este, Zsófi: „2 hiba javítása”) KÉSVE PÓTOLT kör: a stratégia régebbi körét a robot csak most nyitja meg a tőzsdén (12-18 18:00: a 17:40-es
    //  hegy kört a visszajött rajzok után pótolta – a belépésről nem jött üzenet). Az észlelés után 30 percig figyeli: ha a tőzsdén ehhez nyitó töltés jön, BELÉPÉS-t küld
    if (was && was.late) { const ps = t.dir > 0 ? "long" : "short", F = closed ? [] : (S.events || []).filter(e => e.kind === "töltés" && e.posSide === ps && (e.side === "buy") === (t.dir > 0) && e.t >= was.late - 60000), q = F.reduce((a, e) => a + e.hype, 0);
      if (q > 0) { const px = F.reduce((a, e) => a + e.px * e.hype, 0) / q, f0 = t.fills[0], w2 = /\b(long|short)\b/i.test(t.window || "") ? (t.window || "kör") : `${t.window || "kör"} ${sideHu(t.dir)}`; was.late = null; ch = true;
        evt({ kind: "belépés", sub: t.sub, w: w2, dir: t.dir, px, hype: q, why: "késve pótolva – " + (t.why ? String(t.why).slice(0, 140) : "") });
        notify(`🟢 BELÉPÉS (késve pótolva) – ${w2}`, `számla: ${t.sub}\nvalódi töltés (OKX): ${hu(px, 3)} · ${hu(q, 1)} HYPE\na stratégia ezt a kört ${new Date(f0.t).toLocaleString("hu-HU", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}-kor nyitotta ${hu(f0.p, 3)}-en – a robot csak most pótolta (pl. szünet, újraindulás vagy hiányzó rajzok miatt)\nméret a stratégiában: ${hu(t.open, 1)} HYPE${t.why ? `\nok: ${String(t.why).slice(0, 120)}` : ""}`, "tn-late:" + k); }
      else if (closed || Date.now() - was.late > 30 * 60000) { was.late = null; ch = true; } }
    if (first || (was && was.z) || (!was && (lastT < old || t.fills[0].t < Date.now() - 20 * 60000))) { if (!was) { S.tn[k] = { f, z: closed }; if (!first && !closed && !S.halt && !S.paused) S.tn[k].late = Date.now(); ch = true; } continue; }   // múltbeli (30 percnél régebbi) kör: nem üzen – de ha a robot most pótolja, a fenti „késve pótolva” üzen
    const net = (t.realized || 0) - (t.fees || 0), f0 = t.fills[0], w = /\b(long|short)\b/i.test(t.window || "") ? (t.window || "kör") : `${t.window || "kör"} ${sideHu(t.dir)}`;
    // (2026-12-17) a BELÉPÉS-üzenet a VALÓDI tőzsdei töltést is mutatja: ha a nyitó töltés még nem látszik, legfeljebb ~4 percig vár vele
    const RI = !was ? realIn(t) : null; if (!was && !RI && !closed && !S.halt && !S.paused) { S.tnW = S.tnW || {}; S.tnW[k] = S.tnW[k] || Date.now(); if (Date.now() - S.tnW[k] < 240000) continue; }   // JAVÍTVA (2026-12-17 este): a várakozás az észleléstől számít, nem a stratégia gyertyájától
    if (!was) { S.tn[k] = { f, z: closed }; ch = true;
      evt({ kind: "belépés", sub: t.sub, w, dir: t.dir, px: f0.p, hype: f0.qty, why: t.why ? String(t.why).slice(0, 160) : "" });
      const ofl = ofNote(t.dir);
      if (S.halt || S.paused) { notify(`📝 PAPÍR – ${w} (szünetben, a tőzsdén NEM nyílt)`, `számla: ${t.sub}\na stratégia belépője: ${hu(f0.p, 3)} · ${hu(f0.qty, 1)} HYPE\nFolytatás előtt: Robot fül → Nyitott körök → „Kör zárása most (PIN)”, különben a robot piaci áron megveszi`, "tn-open:" + k); if (!closed) continue; }
      else notify(`🟢 BELÉPÉS – ${w}`, `számla: ${t.sub}\n${RI ? `valódi töltés (OKX): ${hu(RI.px, 3)} · ${hu(RI.q, 1)} HYPE${RI.slip != null ? ` · csúszás ${RI.slip >= 0 ? "+" : ""}${hu(RI.slip)} $` : ""}\nstratégia belépője: ${hu(f0.p, 3)}` : `belépési ár (stratégia): ${hu(f0.p, 3)} – a tőzsdei töltés még nem látszik`}\nméret: ${hu(f0.qty, 1)} HYPE (~${hu(f0.qty * f0.p, 0)} $)\nTP1: ${tpTxt(t)}\nkövetkező DCA: ${nextDca(t)}${t.why ? "\nmiért: " + String(t.why).slice(0, 160) : ""}${ofl ? "\n" + ofl : ""}`, "tn-open:" + k);
      if (!closed) continue; }
    else if (f > was.f && !closed) { was.f = f; ch = true; const lf = t.fills[t.fills.length - 1];
      evt({ kind: "dca", sub: t.sub, w, dir: t.dir, n: f - 1, px: lf.p, hype: lf.qty });
      if ((lf.qty || 0) >= 0.05) notify(`🟠 DCA${f - 1} – ${w}`, `számla: ${t.sub}\na kör belépője: ${hu(f0.p, 3)} (${new Date(f0.t).toLocaleString("hu-HU", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })})\nmost töltött (stratégia): ${hu(lf.p, 3)} · ${hu(lf.qty, 1)} HYPE\na kör mérete: ${hu(t.open, 1)} HYPE · átlagár: ${hu(t.avg, 3)}\nTP1: ${tpTxt(t)}\nkövetkező DCA: ${nextDca(t)}`, "tn-dca:" + k + ":" + f); }
    // (2026-12-11, Zsófi: „a tp is megvolt elvileg, … most jött meg”) rész-zárás (rész-TP, tehercsökkentés…) – a kör még fut: külön üzenet
    if (!closed && S.tn[k]) { const X = t.exits || [], nx = X.length; if (S.tn[k].x == null) S.tn[k].x = nx;
      else if (nx > S.tn[k].x) { const news = X.slice(S.tn[k].x); S.tn[k].x = nx; ch = true;
        for (const e of news) { const pn = (e.pnl || 0) - (e.fee || 0);
          evt({ kind: "részzárás", sub: t.sub, w, dir: t.dir, px: e.p, hype: e.qty, pnl: pn, why: e.why ? String(e.why).slice(0, 100) : "" });
          notify(`🔵 RÉSZZÁRÁS – ${w}: ${pn >= 0 ? "+" : ""}${hu(pn)} $ (stratégia)`, `számla: ${t.sub}
ár: ${hu(e.p, 3)}${e.why ? " (" + String(e.why).slice(0, 80) + ")" : ""}
lezárva: ${hu(e.qty, 1)} HYPE · átlagár: ${hu(t.avg, 3)}
profit: ${pn >= 0 ? "+" : ""}${hu(pn)} $ (díjjal, a stratégia szerint – a valódi az Események fülön, a tőzsdei töltés soraiban)
a maradék fut: ${hu(t.open, 1)} HYPE · TP: ${tpTxt(t)}${t.be2 != null || t.stop != null ? `
stop: ${hu(t.be2 ?? t.stop, 3)}` : ""}`); } } }
    if (closed && !S.tn[k].z) { const ex = t.exits && t.exits[t.exits.length - 1], q = (t.exits || []).reduce((a, e) => a + (e.qty || 0), 0);
      if (S.tn[k].h && !S.tn[k].live) { S.tn[k].z = true; ch = true; log("kör (csak papír)", `${w} lezárva a stratégiában – a tőzsdén nem volt pozíció, nem esemény (${hu(net)} $ csak papíron)`); continue; }
      // (2026-12-17, Zsófi: „Akkor ez is hülyeséget ír ki.”) a zárásüzenet a VALÓDI (OKX-töltések, díjjal) eredményt mutatja elöl; ha a tőzsdei
      //  zárótöltés még nem érkezett meg, legfeljebb ~4 percig vár vele (a következő ciklusok újra próbálják)
      const R = realOf(t, all, lastT); if (!R.ok && !R.amb && Date.now() - (S.tn[k].zw = S.tn[k].zw || Date.now()) < 240000) continue;
      S.tn[k].z = true; ch = true;
      evt({ kind: "zárás", sub: t.sub, w, dir: t.dir, px: R.ok ? +R.outPx.toFixed(4) : ex && ex.p, hype: q, pnl: R.ok ? +R.net.toFixed(2) : net, strat: +net.toFixed(2), real: !!R.ok, why: ex && ex.why ? String(ex.why).slice(0, 100) : "" });   // (2026-12-17) az Események sora is a valódi eredményt mutatja
      const sg = x => (x >= 0 ? "+" : "") + hu(x), why = ex && ex.why ? " (" + String(ex.why).slice(0, 80) + ")" : "";
      // (2026-12-18, Zsófi: „A telegramost is csináld meg.”) a kör zárásai részenként (rész-TP, pozitív stop, fordulógyertya…), a stratégia árain, díjjal
      const parts = (t.exits || []).length > 1 ? "\nrészek (stratégia):\n" + t.exits.map(e => `• ${new Date(e.t + 300000).toLocaleTimeString("hu-HU", { timeZone: "Europe/Budapest", hour: "2-digit", minute: "2-digit" })} ${hu(e.qty, 1)} HYPE @ ${hu(e.p, 3)} → ${sg((e.pnl || 0) - (e.fee || 0))} $${e.why ? " – " + String(e.why).slice(0, 50) : ""}`).join("\n") : "";
      if (R.ok) notify(`${R.net >= 0 ? "✅" : "❌"} ZÁRÁS – ${w}: ${sg(R.net)} $ (valódi, OKX)`, `számla: ${t.sub}\nvalódi átlagár: ${hu(R.inPx, 3)} · valódi záró ár: ${hu(R.outPx, 3)}${why}\nméret: ${hu(R.q, 1)} HYPE · díj: ${hu(R.fee)} $\nstratégia szerint: ${sg(net)} $ (${hu(t.avg, 3)} → ${hu(ex && ex.p, 3)}) · eltérés: ${sg(R.net - net)} $ (csúszás + díj)${parts}\nvárható új belépő: ${NEXTIN.length ? NEXTIN.join("; ") : "most nincs kint – a következő a napi terv / jel szerint"}`, "tn-close:" + k);
      else notify(`${net >= 0 ? "✅" : "❌"} ZÁRÁS – ${w}: ${sg(net)} $ (stratégia szerint)`, `számla: ${t.sub}\nzáró ár: ${hu(ex && ex.p, 3)}${why}\nméret: ${hu(q, 1)} HYPE · átlagár volt: ${hu(t.avg, 3)}\nprofit: ${sg(net)} $ (díjjal, a stratégia árain)\nvalódi eredmény: ${R.amb ? "a tőzsdei pozíció több körrel közös – lásd Robot fül, Események" : "a tőzsdei zárótöltés még nem látszik – lásd Robot fül, Események"}${parts}\nvárható új belépő: ${NEXTIN.length ? NEXTIN.join("; ") : "most nincs kint – a következő a napi terv / jel szerint"}`, "tn-close:" + k); } }
  if (ch) saveState(); }

// baj esetén: a baj neve + a körök lebegője + az összes lebegő + megoldási javaslat
function lebego() { try { const tr = (status.trades || []).filter(t => t.open > 0 && t.avg), p = +status.price;
    const per = tr.map(t => `${/\b(long|short)\b/i.test(t.w) ? t.w : t.w + " " + sideHu(t.dir)} ${hu(t.dir * (p - t.avg) * t.open, 0)} $`).join(" · ");
    const tot = Object.values(status.accounts || {}).reduce((a, x) => a + ((x.pnl && x.pnl.upl) || 0), 0);
    return `körök lebegője: ${per || "nincs nyitott kör"}\nösszes lebegő (OKX): ${hu(tot, 0)} $`; } catch { return ""; } }
function baj(title, text, key, fix) { notify(title, `${text}\n${lebego()}\njavaslat: ${fix}`, key); }
// (2026-12-13, Zsófi: „a tabletemre kérek minden infót”) ha az OKX a kulcsot utasítja el (rossz kulcs, aláírás, jog, IP-cím), azonnali Telegram
okxHooks.onAuth = (sub, code, msg) => baj("🔑 szezso – az OKX elutasította a robot kulcsát", `${sub}: ${code} ${String(msg).slice(0, 160)} – amíg ez tart, a robot NEM tud megbízást adni (a nyitott pozíciók a tőzsdén maradnak)`, "auth:" + sub + ":" + code,
  "nézd meg az OKX-en a kulcsot (törölték? jogok? IP-cím változott?); szükség esetén az OKX alkalmazásban kézzel zárhatsz vagy tehetsz TP-t");

function ask(q) { return new Promise(res => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  rl._writeToOutput = s => rl.output.write(/\r|\n/.test(s) ? "\n" : s.startsWith(q) ? q : "•"); rl.question(q, a => { rl.close(); res(a.trim()); }); }); }

const pin = process.env.SZEZSO_PIN || await ask("PIN: ");
const keys = loadKeys(pin), demo = cfg.mode === "demo";
log("indulás", deviceBound() ? "kulcsfájl: ehhez a géphez kötve (Windows DPAPI + PIN)" : `figyelmeztetés: a kulcsfájl NINCS géphez kötve${DPAPI ? "" : " (ezen a rendszeren nincs Windows DPAPI)"} – csak a PIN védi`);
// (2026-12-13) a Telegram már itt indul, hogy az induláskori kulcs-elutasításról is szóljon
if (keys.telegram) { try { const { Tg } = await import("./telegram.mjs"); tg = new Tg(keys.telegram); const TAG = String(cfg.cimke || RID || ""); if (TAG) { const s0 = tg.send.bind(tg); tg.send = (m, ...a) => s0(`[${TAG}] ${m}`, ...a); } log("indulás", "Telegram: be (belépés, DCA, zárás, riasztás)"); } catch (e) { log("figyelmeztetés", "Telegram: " + e.message); } }
const ex = {}; for (const sub of Object.keys(cfg.accounts)) { const k = keys[sub + (demo ? ":demo" : "")]; if (k) ex[sub] = new Okx(k, { demo, name: sub }); }
// 2026-12-08 (Zsófi: „a valóságban egy számlán, virtuálisan az eredeti koncepció szerint” – „maradjon a 60 %”): cfg.oneAccount = a valós
//  OKX-számla neve (pl. "Fő"). A stratégia a cfg.accounts virtuális számláival számol (a v4.81 közös krach-kerettel), a robot MINDEN kört
//  ezen az egy cross számlán vezet: a pozíció oldalanként összeadódik, minden TP / láb / stop körönként külön (csökkentő) megbízás.
const ONE = cfg.oneAccount && cfg.accounts[cfg.oneAccount] ? cfg.oneAccount : null, VIRT = Object.keys(cfg.accounts);
if (ONE) for (const k of Object.keys(ex)) if (k !== ONE) delete ex[k];
// biztonság: ha a szabályok közös (egy számlás) krach-kerettel méreteznek, de a robot több külön számlán fut, a közös keret túlméretezne
//  (a számlák nem fedezik egymást) – ilyenkor a robot számlánkénti kerettel számol
if (!ONE && REAL_V.oneAcct) { REAL_V.oneAcct = 0; console.error("figyelmeztetés: a szabályok egy cross számlára szólnak, de nincs oneAccount a config.json-ban – számlánkénti kerettel futok"); }
// a virtuális számlák kezdőtőkéje az átálláskor: a valós tőke egyenlő része; az átállás előtti pénzmozgások nem számítanak (a pénz már mind itt van)
if (ONE && ex[ONE] && !S.oneBal) { try { const [b0] = await ex[ONE].balance(), MC0 = [].concat(cfg.marginCcy || ["USDC", "USD"]);
    const e0 = (b0.details || []).filter(d => MC0.includes(d.ccy)).reduce((t, d) => t + (+d.eqUsd || +d.eq || 0), 0);
    if (e0 > 0) { S.oneBal = Object.fromEntries(VIRT.map(v => [v, e0 / VIRT.length])); S.oneSince = Date.now(); saveState(); } } catch (e) { console.error("egy számla: tőke nem olvasható – " + e.message); } }
// v4.95: automatikus tőkeinjekció – a löket a robot alszámláján belül a Funding részben vár (nem fedezet, nem likvidálható); ha a likvidáció 15 %-on belül van,
//  a robot átvezeti a Tradingbe (egyszer; a config.json „loket” összegéig). Az átvezetést a számlakivonat (scanFlows) könyveli befizetésként.
const LOKET_CCY = [].concat(cfg.marginCcy || ["USDC"])[0];
if (ONE && ex[ONE] && +cfg.loket > 0 && cfg.loketAuto !== false) ex[ONE].allowFundToTrade(LOKET_CCY, +cfg.loket);
// v4.98 (Zsófi, 2026-12-17 – „a puffert sem kellene ki és bepakolászni, egyszerűen külön virtuális számlaként kellene kezelnie mindkettőt”): a párnaszámla.
//  A config.json „parna” mezője = az induláskor már a Tradingben lévő párna (USDC); minden későbbi be- és kifizetés is a párnát (P) módosítja, nem a
//  kereskedő virtuális számlákat. A méretezés így csak az induló tőkéből megy (× 23/12), a párna a cross számlán fedezet.
const CUSH = REAL_V.cushP && ONE ? "P" : null;
// (2026-12-17) a kijelzett „beállított tőke”: egy cross számlánál az induló tőke (a virtuális számlák összege), nem a config.json régi „accounts” értéke
const capShown = () => ONE && S.oneBal ? { [ONE]: Math.round(Object.values(S.oneBal).reduce((x, y) => x + y, 0) * 100) / 100 } : cfg.accounts;
const engFlows = () => { if (!ONE) return S.flows; const L = S.flows.filter(f => f.t >= (S.oneSince || 0));
  if (CUSH) return [...(+cfg.parna > 0 ? [{ t: S.oneSince || 0, from: "Külső", to: CUSH, amt: +cfg.parna }] : []), ...L.map(f => ({ ...f, from: f.from === ONE ? CUSH : f.from, to: f.to === ONE ? CUSH : f.to }))];
  return L.flatMap(f => VIRT.map(v => ({ ...f, from: f.from === ONE ? v : f.from, to: f.to === ONE ? v : f.to, amt: f.amt / VIRT.length }))); };
// a kereskedett szerződés (2026-12-05): élesben a beállított (cfg.instId). DEMÓBAN az OKX demó saját, AZONOS CSALÁDÚ
//  szerződése – a demóban más a lejárati kód (pl. HYPE-USD_UM_XPERP-310801 a valós …-310523 helyett), a valós azonosító ott
//  „nem létezik”. A gyertyák/árak továbbra is a valós szerződésről jönnek. Ha nincs egyező demó-szerződés: a robot NEM indul.
let TRADE_ID = cfg.instId, demoInst = null;
if (demo && Object.keys(ex).length) {
  const fam = cfg.instId.replace(/-\d+$/, "");
  let list = [];
  try { list = (await Object.values(ex)[0].get("/api/v5/public/instruments?instType=FUTURES")).filter(i => i.instId === cfg.instId || i.instId.startsWith(fam + "-")); }
  catch (e) { log("hiba", "demó-terméklista: " + e.message); }
  const live = list.filter(i => i.state === "live"), pick = live.find(i => i.instId === cfg.instId) || live[0];
  if (!pick) { log("hiba", `A demóban nincs ${fam} családú szerződés – a robot demó módban NEM indul.`); process.exit(1); }
  if (live.length > 1 && pick.instId !== cfg.instId) log("figyelmeztetés", `több demó-szerződés is van (${live.map(i => i.instId).join(", ")}) – ezt használom: ${pick.instId}`);
  TRADE_ID = pick.instId; demoInst = { ctVal: +pick.ctVal, lotSz: +pick.lotSz, minSz: +pick.minSz, tickSz: +pick.tickSz, maxMktSz: +pick.maxMktSz || 0 };
  log("indulás", `demó-szerződés: ${TRADE_ID} (a valós: ${cfg.instId}; árak a valósról)`);
}
for (const o of Object.values(ex)) o.lockInst([TRADE_ID]);   // (2026-12-13) termékzár: csak ezzel az egy termékkel kereskedhet
log("indulás", `termékzár: csak ${TRADE_ID} – minden más termékre szóló megbízást a robot maga utasít el`);
if (cfg.mode !== "dry") for (const [sub, o] of Object.entries(ex)) { const c = await o.checkPerm(); log("indulás", `${sub}: jogok ${c.perm}, pozíció-mód ${c.posMode}`);
  if (c.posMode !== "long_short_mode") { await o.setPosMode("long_short_mode"); log("beállítás", `${sub}: pozíció-mód → long/short`); }
  for (const ps of ["long", "short"]) await o.setLeverage(TRADE_ID, cfg.lever, ps).catch(e => log("figyelmeztetés", `${sub} tőkeáttétel: ${e.message}`)); }
if (cfg.mode !== "dry" && !Object.keys(ex).length) { console.log("Nincs kulcs a számlákhoz – node robot/keys.mjs add Fő" + (demo ? " demo" : "")); process.exit(1); }
// termékadatok (kontraktusméret, lépésköz) – NEM találgatunk: régen hiba esetén ctVal = 1 lett (a valós 0.1 helyett → 10× méret).
//  5 próbálkozás; ha nincs érvényes adat, demó/éles módban a robot NEM indul, száraz futásban megy tovább (ott nem használja).
async function loadInst() {
  for (let k = 1; k <= 5; k++) {
    try { const i = demoInst || await instrument(cfg.instId), v = { ctVal: +i.ctVal, lotSz: +i.lotSz, minSz: +i.minSz, tickSz: +i.tickSz };
      if (Object.values(v).every(x => Number.isFinite(x) && x > 0)) return { ...v, maxMktSz: +i.maxMktSz || 0 }; throw new Error("hiányos termékadat: " + JSON.stringify(v)); }
    catch (e) { log("figyelmeztetés", `termékadat ${cfg.instId} (${k}/5): ${e.message}`); if (k < 5) await new Promise(r => setTimeout(r, 5000)); }
  }
  return null;
}
let inst = await loadInst();
if (!inst) {
  if (cfg.mode !== "dry") { log("hiba", `Nincs érvényes termékadat (${cfg.instId}) – a robot NEM indul, mert nem tudja biztosan a kontraktusméretet. Ellenőrizd az internetet, és indítsd újra.`); process.exit(1); }
  inst = { ctVal: NaN, lotSz: NaN, minSz: NaN, tickSz: NaN }; log("figyelmeztetés", "száraz futás termékadat nélkül (megbízás úgysem megy ki)");
}
log("indulás", `szezso robot, mód: ${cfg.mode}, OKX: ${REST}, szabályok v${RULES.v.toFixed(2)}${RULES.name ? " – " + RULES.name : ""}, számlák: ${Object.keys(cfg.accounts).join(", ")}, termék ${TRADE_ID}${TRADE_ID !== cfg.instId ? ` (árak: ${cfg.instId})` : ""} (kontraktus ${inst.ctVal} HYPE)`);

// v4.95 (tőketerv): a config.json „indulo” mezője = az induló tőke USDC-ben (a méretezés ennek a 23/12-szerese). Ha meg van adva, és eltér a tárolt
//  induló tőkétől, a robot átveszi (új mérési szakasz indul). A löket UTÁN ne írd át – a befizetés a fedezetet növeli, a méretet nem.
if (ONE && +cfg.indulo > 0) { const cur = S.oneBal ? Object.values(S.oneBal).reduce((x, y) => x + y, 0) : 0;
  if (Math.abs(cur - +cfg.indulo) > 1) { S.oneBal = Object.fromEntries(VIRT.map(v => [v, +cfg.indulo / VIRT.length])); S.oneSince = Date.now(); saveState();
    log("indulás", `új induló tőke a config.json-ból: ${(+cfg.indulo).toFixed(2)} USDC (eddig ${cur.toFixed(2)}) – a méretezés alapja ${(+cfg.indulo * (REAL_V.tkX || 1)).toFixed(0)} USDC`); } }
// v4.95 (Zsófi: „Igen”): egyszeri próba-átvezetés induláskor – 1 USDC Funding → Trading a saját alszámlán belül, hogy már most kiderüljön,
//  engedi-e az OKX a kulccsal (a löketnél ugyanez a kérés megy ki). Siker után többet nem próbálja; hiba esetén minden indításkor szól.
if (ONE && ex[ONE] && ex[ONE].f2t && !(S.loketTeszt && S.loketTeszt.ok)) {
  try { await ex[ONE].fundToTrade(LOKET_CCY, 1); S.loketTeszt = { ok: true, t: Date.now() }; saveState();
    log("tőkeinjekció", `próba-átvezetés sikerült: 1 ${LOKET_CCY} Funding → Trading – az automatikus löket működni fog`);
    notify("✅ szezso – a löket próbája sikerült", `${ONE}: 1 ${LOKET_CCY} átvezetve a Funding részből a cross számlára. Az automatikus tőkeinjekció működni fog.`, "lokettesztok"); }
  catch (e) { S.loketTeszt = { ok: false, t: Date.now(), err: e.message }; saveState();
    log("figyelmeztetés", `a löket próba-átvezetése NEM sikerült: ${e.message}`);
    notify("⚠️ szezso – a löket próbája nem sikerült", `${ONE}: az 1 ${LOKET_CCY}-s Funding → Trading átvezetés hibát adott (${e.message}). Ha a likvidáció közel kerül, a robot csak szólni tud – a löketet kézzel kell áttenni.`, "loketteszthiba"); } }
const HARMU = [];   // a harmonikus figyelő kiküldésre váró üzenetei (a megbízások után mennek)
const eng = await makeEngine({ instId: cfg.instId, start: cfg.start, bal: ONE && S.oneBal ? S.oneBal : cfg.accounts,
  // (v5.14) harmonikus figyelő: a friss, lezárt gyertyákon, a stratégia számolása ELŐTT – így az erős jelzésből a kártya engedélyével (C.harm) rögtön kör nyílhat.
  //  A jel az állapotfájlban marad (S.harmJel), ezért újraszámoláskor / újraindítás után is ugyanaz. Csak az épp most zárult 15m gyertya jele kereskedhető.
  onBars: (d, lb) => { try { const TH = Math.floor((lb + 300000) / 900000) * 900000; S.harm = S.harm || { T: 0, l: {}, e: {} }; if (!lb || TH <= S.harm.T) return; const elso = !S.harm.T; S.harm.T = TH;
      const U = harmFigyelo({ "15m": d.bars15, "1h": d.bars, "4h": d.bars4, "1D": d.daily }, OFL && OFL.hist ? OFL.hist(cfg.instId) : null, S.harm, TH, elso);
      if (TH === lb + 300000) S.harmJel = [...(S.harmJel || []), ...U.jel].filter(j => TH - j.T < 90 * 86400000);
      U.forEach((u, q) => HARMU.push({ ...u, k: `harm:${TH}:${q}`, j: u.vt ? U.jel.find(j => j.vt && j.dir === u.dir) : /ERŐS/.test(u.t) ? U.jel.find(j => !j.vt && j.dir === (/LEFELÉ/.test(u.t) ? -1 : 1)) : null })); saveState(); } catch (e) { log("figyelmeztetés", "harmonikus figyelő: " + e.message); }
    // (v5.23, Zsófi 2026-12-24 12:12: „Majd a twst is építsd be.”) TBS / TWS figyelő: 15 perces záráskor a friss 4h / 1D / 1W jel Telegramon és naplóban – a kereskedést nem változtatja
    try { const TH = Math.floor((lb + 300000) / 900000) * 900000; if (lb && TH > (S.tbsT || 0)) { const elso = !S.tbsT; S.tbsT = TH; if (!elso) for (const x of tbsFigyelo({ "15m": d.bars15, "1h": d.bars, "4h": d.bars4 }, TH)) { const z = tbsSzoveg(x); HARMU.push({ ...z, k: `tbs:${TH}:${x.htf}:${x.d}:${x.T ? 1 : 0}` }); S.tbsJel = [...(S.tbsJel || []), { ...x, TH }].slice(-200); log("elemzés", `${z.t} · ${z.s.replace(/\n/g, " · ")}`); } saveState(); } }
    catch (e) { log("figyelmeztetés", "TBS / TWS figyelő: " + e.message); }
    // (v5.22, Zsófi 2026-12-24 11:09–11:11) ICT-PROFIL: London vége után (NY 05:00) a nap megnevezése; az egyértelmű cél (London felfelé tört, az ázsiai csúcs fölött zárt → londoni csúcs) a kártya
    //  engedélyével (harm.prof) a bent lévő long közeli TP-jét igazítja. Az állapotfájlban marad (S.profil), így az újraszámolás is ugyanazt adja; csak a megállapítás utáni gyertyákra él
    try { const b15 = d.bars15.filter(b => b.t < Math.floor((lb + 300000) / 900000) * 900000).slice(-2400), D = napAllasok(b15, nyClock(b15)), x = D[D.length - 1];
      if (x && x.L.length === 12 && !x.vege && lb + 300000 - x.L[11].t >= 900000 && lb + 300000 < x.L[11].t + 900000 + 12 * 3600000 && !(S.profil || []).some(p => p.nap === x.key)) {
        const p = { nap: x.key, from: lb + 300000, until: x.L[11].t + 900000 + 12 * 3600000, S: x.S, A: x.A, nev: napNev(x), dir: x.S === "EU" ? 1 : 0, p: x.S === "EU" ? x.lH : 0, aH: x.aH, aL: x.aL, lH: x.lH, lL: x.lL };
        S.profil = [...(S.profil || []), p].slice(-120); saveState(); log("elemzés", `ICT-profil: ${p.nev} · Ázsia ${p.aL}–${p.aH} · London ${p.lL}–${p.lH}${p.dir ? ` · egyértelmű cél: ${p.p}` : " · nincs mért előnyű cél"}`);
        // (Zsófi 2026-12-31 19:41 „eleve kellene használni” · 20:03 „a táv fel”) London zárása után Telegramon a profil, a távok és a lap kivetítése. Csak üzenet; frissítés után a már megállapított napról nem szól
        let H = null; try { H = hetiSzo(hetiKep(b15, 900, nyClock(b15))); } catch {} const v = napTav(x), h = z => z.toFixed(2).replace(".", ","), k = v && v.lap; if (v) notify("🗽 a mai ICT-profil", `${p.nev}\nÁzsia ${h(p.aL)}–${h(p.aH)} · London ${h(p.lL)}–${h(p.lH)} · London zárása ${h(x.px)}\ntáv fel: ${h(v.fel)} (nagy napon ${h(v.felS)})\ntáv le: ${h(v.le)} (nagy napon ${h(v.leS)})\na lap kivetítése New Yorkra: ${k.d ? `${k.d > 0 ? "fel" : "le"}, cél ${h(k.p[0])}` : `előbb az egyik szélt söpri, aztán a másik oldal: fent ${h(k.p[0])}, lent ${h(k.p[1])}`}\n${v.n} ilyen nap két évből${H ? "\n\n" + H : ""}\ncsak jelzés`, "prof:" + x.key); } }
    catch (e) { log("figyelmeztetés", "ICT-profil: " + e.message); } } });
globalThis.szezsoProf = t => (S.profil || []).find(p => p.dir && t >= p.from && t < p.until) || null;
globalThis.szezsoHarm = T => (S.harmJel || []).filter(j => j.T === T);
// order flow napló (2026-12-10, Zsófi: „Naplózd”): a jelek 0–24-ben a robot gépén, nyers 5 perces adattal – csak napló, nem kereskedik belőle
let OFL = null; try { const { startOfLog } = await import("./oflog.mjs"); OFL = await startOfLog({ dataDir: DATA_DIR, root: path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), log, onBdd: e => { if (e.tf === "5m") return;   // Zsófi (2026-12-12): „az 5m medvés divergencia felesleges, 15m kellene. Így csak szemetel.”
    const TF = { "5m": 300000, "15m": 900000, "1h": 3600000 }[e.tf] || 300000;
    if (e.k !== "delta-div ▼") { evt({ kind: "of", t: e.t + TF, sub: "", w: `bikás delta-divergencia (${e.tf})`, px: e.px, why: `order flow jelecske – csak jelzés, a kereskedést nem változtatja (delta ${e.delta}, volumen ${e.v})` }); return; }   // (2026-12-29 20:44) eddig csak a medvés látszott
    evt({ kind: "of", t: e.t + TF, sub: "", w: `medvés delta-divergencia (${e.tf})`, px: e.px, why: `order flow jelecske – csak jelzés, a kereskedést nem változtatja (delta ${e.delta}, volumen ${e.v})` });
    if (e.tf === "1h") notify(`🟣 jelecske – medvés delta-divergencia (${e.tf})`, `ár: ${hu(e.px, 3)}\n${e.tf === "1h" ? "az órás" : "a 15 perces"} gyertya felfelé zárt, de az eladók voltak többen (delta ${e.delta} / volumen ${e.v})\ncsak jelzés – a robot kereskedését nem változtatja`); },
  insts: [...[...new Set([cfg.instId, "HYPE-USDT-SWAP"])].map(instId => ({ instId, step: 0.01 })), { instId: "HYPE-USDT", step: 0.01, raw: true }] }); } catch (e) { log("figyelmeztetés", "order flow napló: " + e.message); }
// (2026-12-21, Zsófi: „Főméret short söprés utános.” · „Kódváltoztatás.”) a kártyás söprés-megerősítés az éles termék (cfg.instId) order flow-ját nézi
if (OFL && OFL.at) globalThis.szezsoOfAt = t => OFL.at(cfg.instId, t);
if (ONE) log("indulás", `EGY CROSS SZÁMLA: ${ONE} – virtuális számlák: ${VIRT.map(v => `${v} ${Math.round((S.oneBal || cfg.accounts)[v])} $`).join(", ")}`);
const status = { mode: cfg.mode, rules: RULES.v, instId: TRADE_ID, started: Date.now(), last: null, lastBar: null, price: null, accounts: {}, actions: [], paused: S.paused, halt: S.halt, errors: 0 };

// ── védőkorlátok (Zsófi döntései) ──
// figyelmeztetés a csúcs 70 %-ánál, utána minden további 1 %-nál; szünet 50 %-nál (új kör csak gyors esés long, V-visszapattanás
//  long, buy the first dip); a meglévő körök kezelése szünetben is megy
const PAUSE_OK = /Gyors esés|V-visszapattanás|first dip/i;
function guard(sub, eq) {
  // (2026-12-19 javítás – Soma robotja: tőke 6352 $, „csúcs 8352 $ (76 %)”): a befizetés kétszer emelte a csúcsot – egyszer a ciklus, amikor a
  //  tőke már a befizetéssel együtt jött (max), egyszer a kivonat-tétel (+összeg). Most a csúcs ciklusonként naplózva van (S.peakLog), és a
  //  pénzmozgás a tétel IDEJE ELŐTTI csúcshoz adódik. Egyszeri javítás a már elrontott csúcsra: az utolsó 24 óra befizetéseinél, ha a csúcs
  //  a befizetés nélkül sem lenne több a mostani tőkénél (+0,5 %), a csúcs = max(csúcs − befizetés, tőke).
  S.pkFix = S.pkFix || {};
  if (!S.pkFix[sub] && S.peak[sub] != null) { S.pkFix[sub] = 1;
    for (const f of (S.flows || []).filter(f => f.to === sub && f.from === "Külső" && f.t > Date.now() - 86400000 && f.src === "OKX-kivonat"))
      if (S.peak[sub] - f.amt <= eq * 1.005) { const was = S.peak[sub]; S.peak[sub] = Math.max(S.peak[sub] - f.amt, eq); log("beállítás", `${sub}: csúcs javítva ${was.toFixed(2)} → ${S.peak[sub].toFixed(2)} $ (a ${f.amt} $-os befizetés kétszer számított)`); } }
  S.peak[sub] = Math.max(S.peak[sub] || 0, eq);
  S.peakLog = S.peakLog || {}; const L = S.peakLog[sub] = S.peakLog[sub] || []; L.push({ t: Date.now(), pk: S.peak[sub], eq }); if (L.length > 48) L.splice(0, L.length - 48);
  const r = eq / S.peak[sub];
  if (r <= cfg.warnPct) { const lvl = Math.floor(r * 100); if (S.warned[sub] == null || lvl < S.warned[sub]) { S.warned[sub] = lvl; baj("⚠️ szezso – visszaesés", `${sub}: a tőke a csúcs ${lvl} %-a (${Math.round(eq)} $)`, null, "ne nyiss kézzel új kört; a DCA-létra és a krach-keret kitart – ha a lebegő 55 % fölé megy, fontold meg a Szünetet"); } }
  else S.warned[sub] = null;
  if (r <= cfg.pausePct && !S.paused) { S.paused = true; S.pausedAt = Date.now(); baj("⏸ szezso – SZÜNET", `${sub}: a tőke a csúcs ${Math.round(r * 100)} %-a – új kör csak esés-alji longra`, null, "nézd át a nyitott köröket; ha rendben vannak, a Robot fülön Folytatás (PIN)"); }
  saveState();
}

// Drive (2026-12-04): minden ciklus után az állapot Zsófi Drive-jára, a „szezso” mappába (szezso-robot-allapot.json) –
//  az app Papír fülén a „Robot (Soma gépe)” rész ebből olvas, akkor is, ha ez a gép ki van kapcsolva. Csak olvasásra; a hiba
//  a kereskedést nem érinti (csak naplózza, egyszer). Engedély: drive-auth.mjs (google-login.cmd), a keys.enc-ben.
let drive = null, driveErr = null;
if (keys.google) { try { drive = new Drive(loadClient(), keys.google.refresh); log("indulás", `Drive: az állapot ide megy: ${keys.google.email || "?"} – szezso mappa`); }
  catch (e) { log("figyelmeztetés", "Drive: " + e.message); } }
// GitHub-állapot (2026-12-07): óránként (és szünetnél) a privát tárolóba – Claude óránkénti figyelése ebből olvas. Kulcs nincs benne.
let gh = null, ghErr = null;
if (keys.github) { try { gh = new GhState(RID ? { ...keys.github, path: `allapot-${RID}.json` } : keys.github); log("indulás", `GitHub-állapot: ${keys.github.repo} (óránként)`); } catch (e) { log("figyelmeztetés", "GitHub-állapot: " + e.message); } }
// (2026-12-13, Zsófi: „ha Soma gépe tönkre menne … a laptop lesz a tartalék”) EGY PÉLDÁNY: a futó robot 2 percenként életjelet ír a privát
//  tárolóba (peldany.json: melyik gép, mikor). Induláskor, ha egy MÁSIK gép 6 percen belül jelzett, ez a példány NEM indul (a két robot
//  kétszer adna megbízást). Ha a másik gép 6 percnél régebben hallgat (kiesett), ez átveszi és szól. A futó példány minden életjelnél
//  megnézi, nem vette-e át közben más gép – ha igen, vészleállít (nem ad több megbízást) és riaszt. Kulcs nincs a fájlban, csak a gép neve.
const HOST = (await import("os")).hostname() + ":" + (await import("crypto")).createHash("sha1").update(DATA_DIR).digest("hex").slice(0, 6);
let peerLock = null;
if (cfg.mode !== "dry") {
  if (!gh) log("figyelmeztetés", "nincs GitHub-állapot beállítva – az „egy példány” védelem és a külső életjel-figyelés NEM működik (node robot/keys.mjs github)");
  else { let j = null; try { const t = await gh.getText(LOCKF); j = t ? JSON.parse(t) : null; } catch (e) { log("figyelmeztetés", "példány-ellenőrzés: " + e.message); }
    if (j && j.host !== HOST && Date.now() - j.t < 6 * 60000) { const m = `egy MÁSIK gép (${j.host}) ${Math.round((Date.now() - j.t) / 1000)} mp-e még futtatta a robotot – ez a példány nem indul, nehogy kétszer adjon megbízást. Ha a másik gép tényleg leállt, 6 perc múlva próbáld újra.`;
      log("vészleállító", m); console.log("\n" + m + "\n"); if (tg) await tg.send("⛔ szezso – a tartalék gép NEM indult: " + m).catch(() => {}); process.exit(2); }
    if (j && j.host !== HOST) { log("indulás", `átvétel: az előző gép (${j.host}) ${Math.round((Date.now() - j.t) / 60000)} perce hallgat – ez a gép (${HOST}) viszi tovább`); if (tg) tg.send(`🔁 szezso – ÁTVÉTEL: a robot mostantól ezen a gépen fut (${HOST}); az előző (${j.host}) ${Math.round((Date.now() - j.t) / 60000)} perce nem jelzett.`).catch(() => {}); }
    const beat = async () => { try { const t = await gh.getText(LOCKF), o = t ? JSON.parse(t) : null;
        if (o && o.host !== HOST && o.t > (peerLock || 0)) { const m = `egy másik gép (${o.host}) vette át a robotot – ez a gép (${HOST}) kilép, nem ad több megbízást (a függő megbízásokat a másik gép kezeli)`;
          log("vészleállító", m); if (tg) await tg.send("🛑 szezso – KÉT ROBOT: " + m).catch(() => {}); process.exit(2); }
        peerLock = Date.now(); await gh.putText(LOCKF, JSON.stringify({ host: HOST, t: peerLock, mode: cfg.mode, v: RULES.v }), "életjel"); }
      catch (e) { log("figyelmeztetés", "életjel (GitHub): " + e.message); } };
    peerLock = Date.now();   // ami most a fájlban van, az ennél régebbi – csak az ezután más gép által írt bejegyzés számít átvételnek
    await beat(); setInterval(beat, 120000); } }
// (2026-12-10, Zsófi) a napló (log.jsonl) óránként a privát tárolóba is: naplo/log-ÉÉÉÉ-HH-NN.jsonl (UTC-nap), így Somának nem kell
//  külön elküldenie. Csak a log.jsonl sorai (config.json és keys.enc SOHA), tokenszűréssel; nap váltásakor az előző nap egyszer még véglegesítve.
// (2026-12-18, Zsófi: „Igen.” – a 16:13-as GitHub 409) a két robot eddig UGYANABBA a naplo/… fájlba töltött, felülírták egymást és ütköztek:
//  a névvel futó robot (pl. Zsofirobot) a saját alkönyvtárába tölt (naplo/Zsofirobot/…), Soma robotja (név nélkül) a régi helyre
const NDIR = RID ? `naplo/${RID}` : "naplo";
async function pushLogGh() {
  try {
    const st = fs.statSync(LOG_F), n = Math.min(st.size, 4e6), fd = fs.openSync(LOG_F, "r"), buf = Buffer.alloc(n);
    fs.readSync(fd, buf, 0, n, st.size - n); fs.closeSync(fd);
    const lines = buf.toString("utf8").split("\n").filter(l => l.startsWith("{")), byDay = {};
    for (const l of lines) { let t; try { t = JSON.parse(l).t; } catch { continue; } const d = new Date(t).toISOString().slice(0, 10); (byDay[d] = byDay[d] || []).push(l); }
    const today = new Date().toISOString().slice(0, 10), days = Object.keys(byDay).sort();
    const todo = [today, ...days.filter(d => d < today && !(S.logDone || []).includes(d)).slice(-2)];
    for (const d of todo) { if (!byDay[d]) continue; let txt = byDay[d].join("\n") + "\n"; if (txt.length > 9e5) txt = txt.slice(-9e5).replace(/^[^\n]*\n/, "");
      await gh.putText(`${NDIR}/log-${d}.jsonl`, txt, `napló ${d} (${byDay[d].length} sor)`);
      if (d < today) { S.logDone = [...(S.logDone || []), d].slice(-30); saveState(); } }
    // (2026-12-10, Zsófi: „nézd meg, milyen jelzéseket adott az order flow”) az order flow napló is (jelek + 5 perces vödrök), a vége ≤ 900 kB
    for (const fn of fs.readdirSync(DATA_DIR).filter(f => /^of-.*\.jsonl$/.test(f))) { const fp = path.join(DATA_DIR, fn), sz = fs.statSync(fp).size, n2 = Math.min(sz, 9e5);
      const b2 = Buffer.alloc(n2), fd2 = fs.openSync(fp, "r"); fs.readSync(fd2, b2, 0, n2, sz - n2); fs.closeSync(fd2);
      let txt = b2.toString("utf8"); if (sz > n2) txt = txt.replace(/^[^\n]*\n/, ""); if (txt.trim()) await gh.putText(`${NDIR}/${fn}`, txt, `order flow ${fn}`); }
    // (2026-12-12, Zsófi: „Írd meg a letöltő szkriptet”) a robot/ofbackfill.mjs visszatöltött napi fájljai (robot/data/ofbf/), egyszer
    //  feltöltve (újra csak ha a fájl megváltozott); óránként legfeljebb 30 fájl, hogy a GitHub-korlát alatt maradjon
    // (2026-12-20, Zsófi: „Hol tudom megmutatni neked? Most újra kellett rajzolnom.” · „Igen.”) a rajzok (S.rajzok – amit a robot az appból átvett)
    //  óránként a privát tárolóba: naplo/<robot>/rajzok/rajzok-<nap>.json (a nap utolsó változata, így a később letörölt rajz is megmarad
    //  az aznapi fájlban) – csak ha változott. Kulcs, PIN nincs benne: pontok (idő, ár), típus, szín, rajzolás ideje.
    { const R = S.rajzok || [], js = JSON.stringify({ t: Date.now(), at: S.elemzesAt || null, who: S.elemzesWho || null, n: R.length, rajzok: R }),
        sig = R.length + ":" + JSON.stringify(R).length + ":" + (S.elemzesAt || 0), day = new Date(Date.now() + 3600000).toISOString().slice(0, 10);
      if (R.length && S.rajzUp !== day + "|" + sig) { await gh.putText(`${NDIR}/rajzok/rajzok-${day}.json`, js, `rajzok ${day} (${R.length})`); S.rajzUp = day + "|" + sig; saveState(); } }
    // (2026-12-21, Zsófi: „bizonyos nagyobb megbízásokra is … az ár azokat a helyeket keresi meg” – „Igen.”) a mély könyv napló napi fájljai
    //  (robot/data/konyv/, oflog.mjs) óránként a privát tárolóba: naplo/<robot>/konyv/… – csak a megváltozott fájl, óránként legfeljebb 6
    { const KD = path.join(DATA_DIR, "konyv"); if (fs.existsSync(KD)) { S.konyvUp = S.konyvUp || {}; let k = 0;
      for (const fn of fs.readdirSync(KD).filter(f => /^konyv-[\w.-]+-\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort().reverse()) { const sz = fs.statSync(path.join(KD, fn)).size;
        if (S.konyvUp[fn] === sz || k >= 6) continue; await gh.putText(`${NDIR}/konyv/${fn}`, fs.readFileSync(path.join(KD, fn), "utf8"), `mély könyv ${fn}`); S.konyvUp[fn] = sz; k++; }
      if (k) saveState(); } }
    const BF = path.join(DATA_DIR, "ofbf"); if (fs.existsSync(BF)) { S.ofbfUp = S.ofbfUp || {}; let k = 0;
      for (const fn of fs.readdirSync(BF).filter(f => /^[\w.-]+-\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort().reverse()) { const sz = fs.statSync(path.join(BF, fn)).size;
        if (S.ofbfUp[fn] === sz || k >= 30) continue; await gh.putText(`${NDIR}/ofbf/${fn}`, fs.readFileSync(path.join(BF, fn), "utf8"), `order flow visszatöltés ${fn}`); S.ofbfUp[fn] = sz; k++; }
      if (k) saveState(); }
  } catch (e) { if (!ghErr) log("figyelmeztetés", "napló-feltöltés (GitHub) sikertelen (a kereskedést nem érinti): " + e.message); }
}
async function pushGh(force) {
  if (!gh || (!force && Date.now() - gh.last < 3600000)) return;
  try { if (!gh.checked) { await gh.check(); gh.checked = true; }
    await gh.put({ v: 1, t: Date.now(), ...status, capital: capShown(), start: cfg.start, instId: TRADE_ID, log: recent.slice(-80) });
    await pushLogGh();
    if (ghErr) { log("GitHub", "az állapot-feltöltés újra működik"); ghErr = null; } }
  catch (e) { gh.last = Date.now(); if (!ghErr) log("figyelmeztetés", "GitHub-állapot sikertelen (a kereskedést nem érinti): " + e.message); ghErr = e.message; }
}
// (2026-12-18, Zsófi: „Mindkettő.”) a rajzok és az Elemzés kártyák automatikus átvétele az app felhős (Drive) mentéséből, 10 percenként –
//  a „Küldés a robotnak (PIN)” gomb mellett. Csak akkor vesz át, ha a mentés frissebb az utolsó átvételnél, és a tartalom változott.
let anaT = 0;
// (2026-12-18 este, Zsófi: „Mindent csinálj meg”) automatikus átvételnél (app-küldés, Drive) a robot nem fogad el kevesebb rajzot, mint a nála lévők FELE –
//  így egy rajz nélküli vagy régi app egy-két rajzzal sem írhatja felül a 180-at; a kézi „Küldés a robotnak (PIN)” ettől függetlenül átmegy (csak a 0 tilos)
const keves = dr => { const n = (S.rajzok || []).length; return Array.isArray(dr) && n > 0 && dr.length < n / 2; };
const ZERO_RAJZ = "Elutasítva: 0 rajz jött, a robotnál viszont vannak rajzok – nem írom felül őket. A rajzok a „szezso” appban vannak: ott a Papír fülön a „Szinkron most” juttatja el őket.";
// (v5.04, Zsófi 2026-12-20 07:39: „oldd meg, hogy te meg tudd mondani neki”) Claude-kártyák: Claude a privát tárolóba írja a te kérésedre megfogalmazott
//  Elemzés kártyákat (kartyak/<robot>.json: { cards: [...] }); a robot 5 percenként átveszi, ellenőrzi (irány, árak a mostani ár fele és kétszerese között – v5.09, méret ≤ 1),
//  és Telegramon elküldi, mit vett át. Az app saját kártyái (S.elemzes) mellett élnek; a legutóbb rögzített élő kártya számít (a régi szabály).
let gcT = 0;
function cardOk(c, px) { const okP = v => v > 0 && (!px || (v / px >= 0.5 && v / px <= 2));   // (v5.09, Zsófi 2026-12-21 22:07–22:09: „Igen.”) minden kártyaár a mostani ár fele és kétszerese között (a rács mély long körei és a magas short együtt: pl. 44 és 82,31 a 41,2–88 közötti árnál is; az elírást – pl. 6,5 a 65 helyett – így is megfogja)
  const okW = okP;   // (2026-12-20) a rács alja / körönkénti érvénytelenítés – v5.09: ugyanígy
  if (!c || !c.id || !(c.at > 0) || ![1, -1].includes(c.dir) || !okW(c.inval) || !(!c.days || (c.days > 0 && c.days <= 30))) return false;
  if (c.harm != null && !(+c.harm.qty > 0 && +c.harm.qty <= 100 && Array.isArray(c.harm.dirs) && c.harm.dirs.every(d => d === 1 || d === -1) && [1, 2].includes(c.harm.sz) && [undefined, 0, 1, 2].includes(c.harm.dyn) && [undefined, 0, 1].includes(c.harm.vt) && (c.harm.vs == null || okP(+c.harm.vs)) && [c.harm.min, c.harm.minL, c.harm.re].every(v => v == null || (v >= 1 && v <= 20)))) return false;   // (v5.14) harmonikus kör engedélye
  if (c.meret != null && !(Array.isArray(c.meret) && c.meret.length && c.meret.every(m => m && [1, -1].includes(m.dir) && m.q > 0 && m.q <= 400))) return false;   // (v5.19) méret csökkentése kérésre
  if (c.sajat != null && !(+c.sajat.k > 0 && +c.sajat.k <= 1)) return false;   // (v5.17) a robot saját körei a kártya mellett: méretszorzó
  for (const u of c.setups || []) { if (![1, -1].includes(u.dir) || !okW(u.entry) || (u.stop && !okP(u.stop)) || !(u.qty ? +u.qty > 0 && +u.qty <= 400 : +u.x > 0 && +u.x <= 1)) return false;
    if (u.inval != null && !okW(u.inval)) return false;
    if (u.kieg != null && !(okP(u.kieg.p) && u.dir * (u.entry - u.kieg.p) > 0 && +u.kieg.q > 0 && +u.kieg.q <= 400 && (u.tps || []).length > 1 && (u.dcas || []).every(v => u.dir * (u.kieg.p - v) > 0))) return false;   // (v5.31) visszatöltő DCA: a belépő és az első rendes DCA között
    if (u.tpmin != null && !(okP(u.tpmin) && u.dir * (u.tpmin - u.entry) > 0)) return false;   // (v5.16) TP1 jelre csak e szint fölött (shortnál alatta)
    if (u.anch != null && !(u.anch > 0 && u.qty > 0 && u.anch < u.qty && u.dyn)) return false;   // (v5.13) horgony rész: a belépőnél kisebb
    if (u.invs != null && (!Array.isArray(u.invs) || !u.invs.length || u.invs.some(z => !z || ![1, 4, 24].includes(z.h) || !okP(z.p) || u.dir * (u.entry - z.p) <= 0))) return false;   // (v5.13) 4 órás / napi érvénytelenítő zárás: a belépő rossz oldalán lehet csak
    if (u.tpDca != null && !(Array.isArray(u.tpDca) && u.tpDca.length && u.tpDca.every(z => z && z.k >= 1 && z.k <= (u.dcas || []).length && Array.isArray(z.tps) && z.tps.length && z.tps.every(x => okP(x.p) && x.pct > 0 && x.pct <= 100)))) return false;   // (v5.22) TP a k-adik DCA után
    if (u.w && (!Array.isArray(u.w) || u.w.some(v => !(v > 0 && v <= 8)))) return false;
    if ((u.dcas || []).some(v => !okP(v)) ||   // (2026-12-20) a mély DCA (pl. 51 a 66-os árnál) – v5.09: fele–kétszerese
        (u.tps || []).some(z => !okP(z.p) || !(z.pct > 0 && z.pct <= 100))) return false; }
  return true; }
// ── AZONNALI KÁRTYA (v5.10, Zsófi 2026-12-22 17:35, 21:29–21:31: „Csak ilyen lassússággal ezt nem lehet.” · „Olyan későn teszi ki?” · „Most írd meg.”) ──
//  Eddig: a kártya csak a következő 5 perces záráskor élt, az új TP pedig még egy gyertyával később került a tőzsdére. Most az átvétel után azonnal egy
//  külön „kártya-ciklus” fut: csak limiteket cserél (piaci igazítás ilyenkor nincs), a stratégia könyvelése a záráskor, a VALÓS töltések szerint történik.
//  S.cardQ: kitételre váró kártyák · S.cardAt: mikortól él (id → idő) · S.cardRun: a gyertya közben kitett kártya megbízásai és töltései · S.cardOpen: a nyitott körök nyitó kártyái
//  Biztosítékok: 1) (v5.12) egy gyertyán belül több kártya is mehet, egymás után; 2) ha a gyertyán belül volt töltés, azt az OKX töltéseiből előbb elkönyveli, és csak akkor teszi ki
//  a kártyát, ha a stratégia mérete PONTOSAN egyezik a tőzsdeivel – különben (3 próba után) a kártya a zárásig vár;
//  3) szünetben, vészleállítva, esemény-szünetben a régi út (gyertyazárás).
const M5 = 300000, KCOK = !!ONE || Object.keys(cfg.accounts).length === 1, KCFAIL = {};
const cardsNow = () => (S.elemzesC || []).map(c => (S.cardAt || {})[c.id] ? { ...c, at: S.cardAt[c.id] } : c);
const kcAllowed = () => KCOK && cfg.mode !== "dry" && !S.halt && !S.paused && !EV_PAUSE.some(e => Date.now() >= e.from && Date.now() < e.to);
// a várakozó kártyák egymás utáni gyertyákba kerülnek (e: az ez előtti idő foglalt)
function cardQNorm(e) { const A = S.cardAt = S.cardAt || {}; for (const id of S.cardQ || []) { const c = (S.elemzesC || []).find(x => x.id === id); if (!c) continue; A[id] = Math.max(A[id] || c.at, e + 1); e = A[id]; } }   // (v5.12) már ugyanabban a gyertyában is, sorban egymás után
function cardQAdd(uj, regi) { if (!uj.length || !regi.length || !kcAllowed()) return; const A = S.cardAt || {};
  S.cardQ = [...(S.cardQ || []), ...uj.sort((a, b) => a.at - b.at).map(c => c.id)];
  const elo = Math.max(0, ...regi.filter(c => !S.cardQ.includes(c.id)).map(c => A[c.id] || c.at)); cardQNorm(Math.max(Math.floor(Date.now() / M5) * M5, Math.min(elo, Date.now()))); }
const korMap = s => new Map(((s && s.sb && s.sb.trades) || []).filter(t => t.fills && t.fills.length).map(t => [t.id, t.fills[0].t]));   // sorszám → a kör első töltésének ideje
function kcTry(n = 0) { const now = Date.now(), T0 = Math.floor(now / M5) * M5; if (KCRE && KCRE.bar !== T0) KCRE = null; const id = KCRE ? KCRE.id : (S.cardQ || [])[0]; if (!id) return;
  if (Object.values(S.cardRun || {}).some(r => r.v !== 2 && r.bar === T0)) return;   // frissítés közben: a régi módon kitett kártya gyertyáját előbb lezárjuk
  if (!kcAllowed()) return; const at = (S.cardAt || {})[id]; if (!KCRE && !(at > T0 && at <= now)) return;   // a zárás utáni gyertyára váró kártyát a rendes ciklus vége indítja
  if (now > T0 + M5 - 15000) return;   // 15 mp-cel a zárás előtt már nem: a rendes ciklus után rögtön kimegy
  if (running) { if (n < 60) setTimeout(() => kcTry(n + 1), 1000); return; }
  cycle(id); }
// a gyertya közben kitett kártya megbízásainak valós töltései (a zárás utáni első ciklus elején, a stratégia számolása ELŐTT)
// (v5.12, Zsófi 2026-12-23 06:31: „És ezt miért nem lehetett azonnal?” · 06:41: „Igen, írd meg.”) a gyertya töltései → szakaszok. S.ordTab: mely megbízások voltak kint
//  (minden ciklus menti a küldés ELŐTT), így minden töltésről tudjuk, melyik kör melyik lába / TP-je, és melyik kártya alatt történt
const ckMap = s => new Map(((s && s.sb && s.sb.trades) || []).filter(t => t.cardKey).map(t => [t.id, t.cardKey]));
const liveRuns = bar => Object.entries(S.cardRun || {}).filter(([, r]) => r.v === 2 && r.bar === bar && !r.done).sort((a, b) => a[1].t - b[1].t);
async function barFills(o, bar) { const rows = []; let after = null; for (let k = 0, hiba = 0; k < 10; k++) { let x; try { x = await o.fills(TRADE_ID, bar, after); } catch (e) { if (++hiba > 3) throw new Error("a gyertya töltéseinek lekérése: " + e.message); k--; await new Promise(z => setTimeout(z, 1000)); continue; }
    rows.push(...(x || [])); if (!x || x.length < 100) break; after = x[x.length - 1].billId; if (!after) break; } return rows; }
function segFills(rows, bar) { const R = liveRuns(bar), by = new Map(), out = { pre: [], runs: R.map(() => []) };
  for (const f of rows) if (+f.ts >= bar && +f.ts < bar + M5 && +f.fillSz > 0 && /^sz/.test(f.clOrdId || "")) { const c = f.clOrdId, z = by.get(c); if (z) { z.ts = Math.min(z.ts, +f.ts); z.sz += +f.fillSz; } else by.set(c, { ts: +f.ts, sz: +f.fillSz }); }
  const TB = (S.ordTab || []).slice().sort((a, b) => b.t - a.t), van = (L, id) => (L || []).find(x => x.id === id), G = [];
  for (const [id, z] of [...by].sort((a, b) => a[1].ts - b[1].ts)) { let i = -1; for (let j = R.length - 1; j >= 0; j--) if (R[j][1].t <= z.ts && van(R[j][1].orders, id)) { i = j; break; }
    let x = i >= 0 ? van(R[i][1].orders, id) : null; if (!x) { const t = TB.find(t => t.t <= z.ts && van(t.o, id)) || TB.find(t => van(t.o, id)); if (t) x = van(t.o, id); else { i = R.findIndex(r => van(r[1].orders, id)); if (i >= 0) x = van(R[i][1].orders, id); else { const j = R.findIndex(r => van(r[1].old, id)); if (j >= 0) { x = van(R[j][1].old, id); i = j - 1; } } } }
    if (!x || x.kind === "P") continue; const e = { kind: x.kind, dir: x.dir, kor: x.kor, ck: x.ck || null, k: x.k, p: x.p, q: x.q, qf: +(z.sz * inst.ctVal).toFixed(4), ts: z.ts }; G.push({ i, e }); }
  // (2026-12-29) zuhanásnál a belépő és több DCA ugyanabban az ezredmásodpercben is teljesülhet, és az OKX listája fordított: egy körön belül a sorrend mindig belépő → DCA1 → DCA2
  const rang = e => e.kind === "E" ? 0 : e.kind === "L" ? e.k : 99; for (const g of G) g.t = g.e.kind === "L" && g.e.ck ? Math.max(g.e.ts, ...G.filter(h => h.e.ck === g.e.ck && rang(h.e) < g.e.k).map(h => h.e.ts)) : g.e.ts;
  for (const g of G.sort((a, b) => a.t - b.t || rang(a.e) - rang(b.e))) (g.i >= 0 ? out.runs[g.i] : out.pre).push(g.e);
  return out; }
let KCRE = null, KCREN = 0; const KCM = {};   // KCRE: a kitétel közben egy régi limit még teljesült – ugyanaz a kártya rögtön újra lefut, már ezzel a töltéssel
async function cardResolve(T0) {
  for (const bar of [...new Set(Object.values(S.cardRun || {}).filter(r => r.v === 2 && !r.done && r.bar + M5 <= T0).map(r => r.bar))]) { const R = liveRuns(bar), X = segFills(await barFills(ex[R[0][1].sub], bar), bar);
    R.forEach(([, r], i) => { r.fills = X.runs[i]; if (!i) r.pre = X.pre; r.done = true; delete r.orders; delete r.old; }); saveState(); const F = [...X.pre, ...X.runs.flat()];
    log("elemzés", `azonnali kártyák elszámolva (${R.length} db a gyertyában): ${F.length ? F.map(f => `${f.kind === "T" ? "TP" : f.kind === "E" ? "belépő" : "DCA" + f.k} ${f.p}`).join(", ") + " töltött a gyertya közben" : "a gyertya közben nem volt töltés"}`); } for (const [id, r] of Object.entries(S.cardRun || {})) { if (r.v === 2 || r.done || !(r.bar + M5 <= T0)) continue; const o = ex[r.sub]; let rows = [], after = null;
    for (let k = 0, hiba = 0; k < 10; k++) { let x; try { x = await o.fills(TRADE_ID, r.t - 1, after); } catch (e) { if (++hiba > 3) throw new Error("azonnali kártya elszámolása: " + e.message); k--; await new Promise(z => setTimeout(z, 1500)); continue; } rows.push(...(x || [])); if (!x || x.length < 100) break; after = x[x.length - 1].billId; if (!after) break; }
    const first = new Map(); for (const f of rows) if (+f.ts >= r.t && +f.ts < r.bar + M5 && +f.fillSz > 0) { const c = f.clOrdId || ""; if (!first.has(c) || first.get(c) > +f.ts) first.set(c, +f.ts); }
    r.fills = r.orders.filter(x => first.has(x.id)).sort((a, b) => first.get(a.id) - first.get(b.id)).map(({ kind, dir, kor, k, p, q }) => ({ kind, dir, kor, k, p, q })); r.done = true; delete r.orders; saveState();
    log("elemzés", `azonnali kártya elszámolva: ${r.fills.length ? r.fills.map(f => `${f.kind === "T" ? "TP" : f.kind === "E" ? "belépő" : "DCA" + f.k} ${f.p}`).join(", ") + " töltött a gyertya közben" : "a gyertya közben nem volt töltés"}`); } }
// (v5.28) ha az azonnal kitett TP még ugyanabban az 5 perces gyertyában teljesült, a stratégia a tényleges áron lezártnak könyveli a kört – így a robot nem nyitja vissza
async function tpGombToltes() {
  for (const m of (S.manualTp || []).filter(m => m.imm && m.cid && !m.done)) { const veg = Math.floor(m.T / M5) * M5 + M5; if (Date.now() < veg) continue;
    try { const o = Object.values(ex)[0], R = (await o.fills(TRADE_ID, m.T - 1000)) || [], F = R.filter(f => f.clOrdId === m.cid && +f.ts < veg), q = F.reduce((x, f) => x + +f.fillSz * inst.ctVal, 0);
      if (q > 0 && q >= m.q - inst.lotSz * inst.ctVal / 2) { const p = F.reduce((x, f) => x + +f.fillPx * +f.fillSz * inst.ctVal, 0) / q; S.manualClose = (S.manualClose || []).concat({ t0: m.t0, dir: m.dir, T: m.T, w: m.w, who: m.who, p: +p.toFixed(4) }); log("TP átállítása", `a ${m.p} TP a gyertya közben teljesült (${+q.toFixed(1)} HYPE @ ${+p.toFixed(3)}) – a kör lezárva`); }
      m.done = true; saveState(); }
    catch (e) { log("figyelmeztetés", "TP átállítása – a gyertya közbeni töltés ellenőrzése: " + e.message); throw e; } } }
// (2026-12-29 21:15) az előre beállított részzárás limitjének töltései: a lezárt gyertyákban teljesült rész a TÉNYLEGES áron könyvelődik (részteljesülésnél is), a maradék kint marad.
//  Ha a lekérés nem sikerül, ebben a ciklusban azon az oldalon semmi nem változik (KIMAR): így nem nyithatja vissza a robot, ami már zárt.
let RESZHIBA = false;
async function reszToltes(T0) { RESZHIBA = false; const L = (S.reszAr || []).filter(m => (m.ids || []).length); if (!L.length || cfg.mode === "dry") return; const o = Object.values(ex)[0]; let F;
  try { F = await barFills(o, Math.max(Math.min(...L.map(m => m.T1 || m.T)) - 1000, Date.now() - 2.5 * 86400000)); } catch (e) { RESZHIBA = true; log("figyelmeztetés", "részzárás-limit – a töltések lekérése: " + e.message); return; }
  for (const m of L) { const U = F.filter(f => m.ids.includes(f.clOrdId) && +f.fillSz > 0 && +f.ts < T0 && !(m.kf || []).includes(String(f.tradeId))); if (U.length) { const q = +(U.reduce((x, f) => x + +f.fillSz, 0) * inst.ctVal).toFixed(4), p = +(U.reduce((x, f) => x + +f.fillPx * +f.fillSz, 0) * inst.ctVal / q).toFixed(4), T = Math.max(...U.map(f => +f.ts));
      const t = (status.trades || []).find(t => t.open > 0 && t.t0 === m.t0 && t.dir === m.dir), ossz = m.q > 0 ? m.q : t ? reszQ(m, t.open) : q; m.kf = [...(m.kf || []), ...U.map(f => String(f.tradeId))].slice(-200); m.q = +(ossz - q).toFixed(4);
      S.manualClose = [...(S.manualClose || []).filter(x => Date.now() - x.T < 90 * 86400000), { t0: m.t0, dir: m.dir, T, w: m.w, who: "részzárás limiten", imm: true, lim: 1, q, p }]; if (!(m.q >= 0.05)) m.vege = 1;
      log("részzárás limiten", `${m.w}: ${q} HYPE @ ${p} teljesült${m.vege ? "" : `, még ${m.q} HYPE kint`}`); }
    if (m.le && m.le < T0) m.vege = 1; }
  S.reszAr = (S.reszAr || []).filter(m => !m.vege); status.reszAr = S.reszAr.filter(m => !m.le); saveState(); }
// (v5.30, Zsófi 2026-12-24 19:16 · 2026-12-25 04:24: „Kártya 30 dolláros entryvel.”) KÁRTYATERV + ÉLESÍTÉS (PIN): a kartyak/<robot>.json „tervezet” listája
//  SOHA nem él magától – csak a Robot fülön látszik, minden árával. Élő kártya csak a /cardarm gombbal (PIN) lesz belőle. Biztosítékok: a látott terv ujjlenyomata
//  egyezzen; legfeljebb 24 órás; a lap (alap) az a kártya legyen, amelyik most él; az ár legfeljebb 1 %-ra legyen a tervezettől; a DCA-k és TP-k a jó oldalon.
let ARMING = false;
const tervUj = c => crypto.createHash("sha1").update(JSON.stringify(c)).digest("hex").slice(0, 10);
// (v5.32, Zsófi 2026-12-25 08:54: „mutasd meg, hogy így hogyan vannak a dcak, tpk, short és long”) egy terv több részből is állhat (uj: [short, long]); mind látszik, egy PIN élesíti
const tervK = d => [].concat(d.uj ?? -1);
const tervKi = () => { status.terv = (S.terv || []).map(d => { const R = tervK(d).map(k => { const u = d.setups[k] || {}; return { dir: u.dir, most: !!u.most, entry: u.entry, inval: u.inval ?? null, labak: [u.entry, ...(u.dcas || [])].map((p, i) => ({ p, q: +(u.qty * (u.w ? u.w[i] : 1)).toFixed(1) })), tps: u.tps || [], tpDca: u.tpDca || [], kieg: u.kieg || null, upd: u.upd || null, tolt: u.upd ? d.tolt ?? null : null }; });
  return { id: d.id, h: tervUj(d), at: d.at, px: d.px, note: d.note || "", ki: d.ki || null, ...R[0], reszek: R }; }); };
const tervElo = () => { const L = cardsNow().slice().sort((a, b) => a.at - b.at); return L.length ? L[L.length - 1].id : null; };
function tervBaj(d, px) { const K = tervK(d), U = K.map(k => (d.setups || [])[k]);
  if (S.halt) return "a robot vészleállítva"; if (S.paused) return "a robot szünetel"; if (!(px > 0)) return "nincs friss ár";
  if (!(Date.now() - d.at < 86400000)) return "a terv 24 óránál régebbi"; if ((S.armedC || []).some(c => c.id === d.id)) return "ezt a tervet már élesítetted";
  if (d.alap !== tervElo()) return "közben másik kártya lett az élő – új terv kell"; if (!U.length || U.length > 2 || U.some(u => !u) || !(d.px > 0) || new Set(K).size !== K.length || U.filter(u => u.upd).length > 1 || (U.length > 1 && (U.some(u => u.most) || U[0].dir === U[1].dir))) return "hiányos vagy hibás terv";
  if (Math.abs(px / d.px - 1) > 0.01) return `az ár (${px}) 1 %-nál messzebb van a tervezettől (${d.px})`;
  for (const u of U) { const b = tervReszBaj(d, u, px); if (b) return U.length > 1 ? `${u.dir > 0 ? "long" : "short"}: ${b}` : b; } return null; }
function tervReszBaj(d, u, px) {
  // (v5.31, Zsófi 2026-12-25 08:00–08:07: „71,8 környékén … jöhet a következő dca” · „írd meg, próbáld ki, töltsd fel”) terv, ami egy NYITOTT kör DCA-létráját / TP-jét írja át.
  //  Csak ha a kör pontosan olyan, mint a terv írásakor: ugyanaz a kör (upd), ugyanannyi nyitott HYPE (nyit), ugyanannyi töltött láb (tolt). Belépőt nem küld.
  if (u.upd) { const t = (status.trades || []).find(t => t.open > 0 && t.dir === u.dir && t.ck === u.upd); if (!t) return "a módosítandó kör már nincs nyitva";
    if (!(d.nyit > 0) || !(d.tolt >= 1) || Math.abs(t.open - d.nyit) > 0.051 || t.tolt !== d.tolt) return `a kör közben változott (most ${t.open} HYPE, ${t.tolt} töltött láb) – új terv kell`;
    if (!Array.isArray(u.w) || Math.abs(+u.qty - t.un) > 0.051 || Math.abs(+u.qty * u.w[0] - t.q0) > 0.051 || u.w.length !== (u.dcas || []).length + 1) return "a terv méretei nem illenek a körhöz";
    const av = t.ra > 0 ? (u.dir > 0 ? Math.max(t.avg, t.ra) : Math.min(t.avg, t.ra)) : t.avg;
    const L = (u.dcas || []).slice(d.tolt - 1); if (L.some((v, i) => !(u.dir * ((i ? L[i - 1] : px) - v) > px * 0.002))) return "egy DCA túl közel van, rossz oldalon vagy rossz sorrendben van";
    if ((u.tps || []).some(z => !(t.hit || []).some(p => Math.abs(p - z.p) < 1e-6) && (!(u.dir * (z.p - av) > av * 0.0037) || !(u.dir * (z.p - px) > 0)))) return "egy TP túl közel van az átlagárhoz (a motor 0,36 % alatt kihagyja), vagy az ár már túl van rajta";
    if (u.kieg && !(u.dir * (px - u.kieg.p) > px * 0.002)) return "a visszatöltő DCA túl közel van vagy rossz oldalon"; return null; }
  const e = u.most ? px : u.entry; if ((u.dcas || []).some(v => !(u.dir * (e - v) > e * 0.005))) return "egy DCA túl közel van vagy rossz oldalon"; if (!(u.tps || []).length || u.tps.some(z => !(u.dir * (z.p - e) > e * 0.002))) return "egy TP már nem nyereséges a mostani árhoz";
  if (u.kieg && !(u.dir * (e - u.kieg.p) > e * 0.002)) return "a visszatöltő DCA túl közel van vagy rossz oldalon";
  if (((status.trades || []).some(t => t.open > 0 && t.dir === u.dir && !(t.id > N8ID)))) return "ebben az irányban már van nyitott kézi kör";   // (2026-12-29) a 8 jeles rendszer köre mellett új kézi kör élhet
   return null; }
async function pullCardsGh() {
  if (!gh || Date.now() - gcT < 9000) return; gcT = Date.now(); // (2026-12-20) 20 mp-enként, nem 5 percenként: a kártya azonnal éljen
  try { const tx = await gh.getText(`kartyak/${RID || "robot"}.json`); if (tx == null) return; const j = JSON.parse(tx), AL = Array.isArray(j.cards) ? j.cards : [],
      // (v5.10) az utolsó 20 kártya, DE a nyitott kör nyitó kártyájától mindenképp (2026-12-22 15:35: a nyitó kártya kicsúszott a 20-ból, a stratégia nem látta a kört, és a robot lezárta a longot)
      // (v5.11) és a már ismert kártyák sem esnek ki, amikor új jön: különben a robot utólag „elfelejtené”, hogy akkor kártya élt, és egy régi, saját kör
      //  nyitottnak látszana (piaci áron megnyitná). Legfeljebb 300 kártya.
      tart = new Set([...(S.cardOpen || []), ...(S.elemzesC || []).map(c => c.id)]), i0 = AL.findIndex(c => c && tart.has(c.id)), L = AL.slice(i0 >= 0 ? Math.max(AL.length - 300, Math.min(i0, Math.max(0, AL.length - 20))) : -20);
    const ok0 = L.filter(c => cardOk(c, status.price)).map(c => ({ ...c, src: "claude" })), bad = L.length - ok0.length, ok = (S.armedC || []).length ? [...ok0, ...S.armedC.filter(c => !ok0.some(x => x.id === c.id))].sort((a, b) => a.at - b.at) : ok0;
    { const tv = (Array.isArray(j.tervezet) ? j.tervezet : []).slice(-3).filter(d => cardOk(d, status.price) && Date.now() - d.at < 86400000 && !(S.armedC || []).some(c => c.id === d.id)); if (JSON.stringify(tv) !== JSON.stringify(S.terv || [])) { S.terv = tv; tervKi(); saveState(); log("elemzés", `kártyaterv: ${tv.length} db a Robot fülön (nem él, PIN-re vár)`); } }
    if (JSON.stringify(ok) === JSON.stringify(S.elemzesC || [])) return;
    { const regi = S.elemzesC || [], ids = new Set(ok.map(c => c.id)), rg = new Set(regi.map(c => c.id)); S.elemzesC = ok; S.elemzesCAt = Date.now(); S.cardQ = (S.cardQ || []).filter(id => ids.has(id));
      for (const k of ["cardAt", "cardRun"]) for (const id of Object.keys(S[k] || {})) if (!ids.has(id)) delete S[k][id];
      cardQAdd(ok.filter(c => !rg.has(c.id)), regi.filter(c => ids.has(c.id))); saveState(); }   // (2026-12-21) cAt: a Claude-kártya átvételének ideje (az app eddig csak a rajzokét mutatta)
    const last = ok[ok.length - 1], f = v => (+v).toLocaleString("hu-HU", { maximumFractionDigits: 3 });
    const desc = last ? (last.setups || []).map(u => `${u.upd ? "MÓDOSÍTÁS a nyitott körön: " : ""}${u.dir > 0 ? "long" : "short"}${u.kind === "kitores" ? " kitörés" : u.kind === "sopres" ? ` SÖPRÉS UTÁN (zóna ${f(u.zlo || Math.min(u.entry, ...(u.dcas || [])))}–${f(u.zhi || Math.max(u.entry, ...(u.dcas || [])))}; nem limit)` : ""} ${u.upd ? "" : f(u.entry)}${(u.dcas || []).length ? " · DCA " + u.dcas.map(f).join(" / ") + (u.w ? ` (arány ${u.w.join(":")})` : "") : ""}${(u.tps || []).length ? " · TP " + u.tps.map(z => f(z.p) + (z.pct < 100 ? ` (${z.pct} %)` : "")).join(" / ") : ""}${(u.tpDca || []).map(z => ` · a ${z.k}. DCA után TP ${z.tps.map(x => f(x.p) + (x.pct < 100 ? ` (${x.pct} %)` : "")).join(" / ")}`).join("")}${u.stop ? " · stop " + f(u.stop) : ""}${(u.invs || []).length ? " · érvénytelen: " + u.invs.map(z => `${z.h === 24 ? "napi" : z.h + " órás"} zárás ${f(z.p)} ${u.dir > 0 ? "alatt" : "fölött"}`).join(" vagy ") : ""}${u.dyn ? " · érvénytelenedés után dinamikus TP (RSI-KDJ, csak pluszban)" : ""}${u.anch > 0 ? ` · horgony ${f(Math.min(u.anch, Math.floor((+u.qty || 0) * 4 + 1e-6) / 10))} HYPE: a dinamikus TP nem zárja, amíg ez a ${u.dir > 0 ? "legalsó long" : "legfelső short"}` : ""}${u.dynLeg > 0 ? ` · a ${u.dynLeg}. DCA töltése után dinamikus TP is (RSI-KDJ, csak pluszban)` : ""} · ${u.upd ? "a töltött lábak változatlanok" : u.qty ? "első láb " + f(u.qty) + " HYPE" : "méret " + f(u.x || 1) + "×"}`).join("\n") : "";
    log("elemzés", `Claude-kártyák átvéve a tárolóból: ${ok.length} db${bad ? ` (${bad} hibás, elutasítva)` : ""}${last ? ` – az utolsó: ${last.dir > 0 ? "fel" : "le"}, érvénytelen ${last.inval}` : ""}`);
    notify("🗂 szezso – Claude-kártya átvéve", last ? `irány: ${last.dir > 0 ? "fel" : "le"} · érvénytelen: ${f(last.inval)} · ${last.days || 3} napig${last.note ? "\n" + last.note : ""}\n${desc}${last.harm ? `\nNAGYON ERŐS${last.harm.vt ? " és FORMA + VISSZATESZT" : ""} jelre${last.harm.vt && last.harm.vs > 0 ? ` (FORMA + VISSZATESZT jelre új short csak ${f(last.harm.vs)} $ fölött)` : ""}: ${last.harm.kb ? `belépő ${f(last.harm.qty)} HYPE, a függő limit a DCA-ja` : "a függő limit a DCA-ja, annak a méretével nyit"}${last.harm.egy ? ` · a bent lévő kört egészíti ki, részzárás után legalább ${f(last.harm.re || 3)} %-kal jobb áron visszatölt` : ""}${(last.setups || []).filter(u => u.tpmin > 0).map(u => ` · ${u.dir > 0 ? "long" : "short"} TP1 jelre is, ${f(u.tpmin)} ${u.dir > 0 ? "fölött" : "alatt"}`).join("")}${last.harm.prof ? " · ICT-profil: egyértelmű napon a bent lévő long közeli TP-je a londoni csúcs elé" : ""}` : ""}${last.meret ? `\nMÉRET CSÖKKENTÉSE: ${last.meret.map(m => `${m.dir > 0 ? "long" : "short"} → ${f(m.q)} HYPE`).join(", ")}` : ""}${last.sajat ? `\na robot saját körei a kártya mellett: ${f(last.sajat.k)}× méret` : ""}${bad ? `\n(${bad} hibás kártya elutasítva)` : ""}` : `a kártyák törölve${bad ? ` (${bad} hibás elutasítva)` : ""}`, "gc:" + Date.now()); kcTry(); }
  catch (e) { log("figyelmeztetés", "Claude-kártyák (GitHub): " + e.message); }
}
async function pullAnalysis() {
  if (!drive || Date.now() - anaT < 600000) return; anaT = Date.now();
  try { const b = await drive.latestBackup(); if (!b || !b.data || !b.data.ls || !(b.t > (S.elemzesAt || 0))) return;
    const P = k => { try { const v = b.data.ls[k]; return v == null ? null : JSON.parse(v); } catch { return null; } };
    const cards = P("szezso.elemzes.HYPE"), dr = P("szezso.draw.HYPE");
    // (2026-12-18) ha az app az utolsó 6 órában közvetlenül küldött rajzot, a Drive-mentésből csak a kártyák jönnek (egy régebbi eszköz mentése ne írja felül)
    // (2026-12-18) egy rajz nélküli mentés (pl. a „szezso robot” appé) nem törli a robot rajzait
    const c2 = Array.isArray(cards) ? cards.slice(-50) : null, d2 = Array.isArray(dr) && !(Date.now() - (S.rajzAuto || 0) < 6 * 3600000) && !(!dr.length && (S.rajzok || []).length) && !keves(dr) ? dr.slice(-500) : null;
    const ch = (c2 && JSON.stringify(c2) !== JSON.stringify(S.elemzes || [])) || (d2 && JSON.stringify(d2) !== JSON.stringify(S.rajzok || []));
    if (!ch) return;
    if (c2) S.elemzes = c2; if (d2) S.rajzok = d2; S.elemzesAt = b.t; S.elemzesWho = "Drive-mentés: " + b.name; saveState();
    log("elemzés", `átvéve az app felhős mentéséből (${b.name}): ${c2 ? c2.length : 0} kártya, ${d2 ? d2.length : 0} rajz – a következő ciklustól ezekkel számol`); }
  catch (e) { log("figyelmeztetés", "rajzok átvétele a Drive-ról: " + e.message); }
}
async function pushDrive() {
  pushGh();
  if (!drive) return;
  try { await drive.put(RID ? `szezso-robot-allapot-${RID}.json` : "szezso-robot-allapot.json", { v: 1, t: Date.now(), ...status, capital: capShown(), start: cfg.start, instId: TRADE_ID, log: recent.slice(-40) });
    if (driveErr) { log("Drive", "a feltöltés újra működik"); driveErr = null; } }
  catch (e) { if (!driveErr) log("figyelmeztetés", "Drive-feltöltés sikertelen (a kereskedést nem érinti): " + e.message); driveErr = e.message; }
}

// egy pénzmozgás rögzítése: a stratégia (Külső → számla = befizetés, számla → Külső = kivét) és a csúcs igazítása
function addFlow(sub, amt, src, t = Date.now(), billId = null) {
  if (!(Math.abs(amt) > 0.005)) return;
  const f = amt > 0 ? { t, from: "Külső", to: sub, amt: +amt.toFixed(2) } : { t, from: sub, to: "Külső", amt: +(-amt).toFixed(2) };
  S.flows.push({ ...f, src, billId }); if (billId) S.billSeen = [...S.billSeen, billId].slice(-500);
  if (S.peak[sub] != null) { const L = ((S.peakLog || {})[sub] || []), pre = L.filter(e => e.t < t), post = L.filter(e => e.t >= t);
    // (2026-12-19 javítás) a tétel ideje előtti csúcshoz adjuk; ha a tőke a tétel után már (a befizetéssel együtt) feljebb járt, az a csúcs
    S.peak[sub] = pre.length && src !== "kézi" ? Math.max(0, pre[pre.length - 1].pk + amt, ...post.map(e => e.eq)) : Math.max(0, S.peak[sub] + amt);
    if (pre.length && src !== "kézi") for (const e of post) e.pk = S.peak[sub]; }
  saveState(); eng.setFlows(engFlows());
  log("pénzmozgás", `${sub}: ${amt > 0 ? "befizetés" : "kivét"} ${Math.abs(amt).toFixed(2)} $ (${src}) – a stratégia innentől ezzel számol, a nyitott körök változatlanok`);
}
// a kereskedési számla átvezetései (OKX bills, type=1) a megfigyelés kezdete óta
let billErr = {};
async function scanFlows(sub, o, MC) {
  try { const rows = await o.bills(S.flowSince); billErr[sub] = null;
    for (const b of [...rows].sort((x, y) => +x.ts - +y.ts)) {
      if (!MC.includes(b.ccy) || +b.ts < S.flowSince || S.billSeen.includes(b.billId)) continue;
      addFlow(sub, +b.balChg, "OKX-kivonat", +b.ts, b.billId); }
  } catch (e) { if (!billErr[sub]) log("figyelmeztetés", `${sub}: a számlakivonat (pénzmozgás) nem olvasható – ${e.message}. Kézzel a Robot fülön rögzíthető.`); billErr[sub] = e.message; }
}
// biztonságosan kivehető összeg: a mostani pozíciók + a kitett ellenirányú-töltő megbízások a stratégia stresszárán is a tőke
//  keretén belül maradjanak. v4.76 (Zsófi, 2026-12-07): ugyanaz a próba, amivel a stratégia méretez – long: −75 %, de legalább −50 %
//  és legfeljebb a 25-ös szintig; short kevert: 60 alatt +150 %, fölötte 150, de legalább +100 %; keret: a tőke 60 %-a (a régi:
//  long −50 % / short +30 %, 90 %). A stresszár a pozíció átlagárához (megbízásnál a limitárhoz) mérve.
const RV = REAL_V || {}, NEWR = RULES.v >= 4.76 && RV.crashEq;
const stressPx = (side, r0) => { if (!NEWR) return side === "long" ? r0 * 0.5 : r0 * 1.3;
  if (side === "long") { let cp = r0 * (1 - (RV.crashDn ?? 0.5)); if (RV.crashAbsL) cp = Math.max(cp, Math.min(RV.crashAbsL, r0 * 0.5)); return cp; }
  if (RV.sClamp === "mix" && RV.crashAbsS) return r0 < 60 ? r0 * 2.5 : Math.max(RV.crashAbsS, r0 * 2);
  return r0 * (1 + (RV.crashUp ?? 0.3)); };
const EQF = NEWR ? RV.crashEq : 0.9;
function safeWithdraw(eq, act, price, ctVal) {
  if (!(price > 0)) return null;
  const avgOf = ps => { const x = (act.raw.pos || []).find(p => p.posSide === ps); return x && +x.avgPx > 0 ? +x.avgPx : price; };
  const aL = avgOf("long"), aS = avgOf("short");
  // JAVÍTVA 2026-12-11 (Zsófi: „utolsó üzenet miért?”): irányonként külön (összeomlás VAGY kilövés – a kettő egyszerre nem lehet), és a rosszabb számít,
  //  ugyanúgy, mint a stratégia kerete (sb.js: Math.max a két irányra); eddig a kettő összeadódott, és fölöslegesen riasztott
  let lossL = act.pos.long * ctVal * Math.max(0, aL - stressPx("long", aL)), lossS = act.pos.short * ctVal * Math.max(0, stressPx("short", aS) - aS);
  for (const o of act.orders) { if (o.posSide === "long" && o.side === "buy" && o.px < price) { const cp = stressPx("long", act.pos.long > 0 ? aL : o.px); if (o.px > cp) lossL += o.sz * ctVal * (o.px - cp); }
    if (o.posSide === "short" && o.side === "sell" && o.px > price) { const cp = stressPx("short", act.pos.short > 0 ? aS : o.px); if (o.px < cp) lossS += o.sz * ctVal * (cp - o.px); } }
  const loss = Math.max(lossL, lossS);
  return { safe: Math.max(0, eq - loss / EQF), crashLoss: loss, lossL, lossS, eqF: EQF };
}
// eredmény-összesítő (2026-12-05): nyitott pozíció, lebegő, realizált plusz/mínusz, díj, finanszírozás – az OKX saját adataiból
//  (pnl.mjs). Az „indulás” üzemmódonként és szerződésenként egyszer rögzül (S.pnl0): a tőke akkor, a már nyitott pozíció
//  eredménye nélkül, így a „tőke változása” = realizált + lebegő (+ befizetés/kivét külön). Csak kijelzés, a kereskedéshez nem nyúl.
const PNL_KEY = cfg.mode + ":" + TRADE_ID; S.pnl0 = S.pnl0 || {}; S.pnl0[PNL_KEY] = S.pnl0[PNL_KEY] || {};
// 2026-12-07 (Zsófi: „le kellene nullázni a demót is ilyenkor?”): szabályváltáskor új eredmény-követési szakasz indul – a régi szakasz
//  (kezdőtőke, kezdés) megmarad az S.pnlArch-ban, a demó egyenlege nem változik; így a robot és az app élő eredménye újra összevethető
if (S.pnlRulesV !== RULES.v) { if (Object.keys(S.pnl0[PNL_KEY]).length) { S.pnlArch = S.pnlArch || []; S.pnlArch.push({ v: S.pnlRulesV ?? null, until: Date.now(), key: PNL_KEY, p0: S.pnl0[PNL_KEY] }); }
  S.pnl0[PNL_KEY] = {}; S.pnlRulesV = RULES.v; saveState(); }
const histCache = {}, histErr = {};
// (2026-12-11) számlakivonat emberi nyelven: minden OKX könyvelési tétel (S.bills, a legutóbbi 400), és a mai nap összesítése tételtípusonként.
//  Ebből látszik, mi mozgatja az egyenleget (kereskedés eredménye, díj, funding, átvezetés, egyéb). Csak olvasás és kijelzés.
const BT = { 1: "átvezetés", 2: "kereskedés", 3: "lejárati elszámolás", 4: "automatikus átváltás", 5: "likvidáció", 6: "margin-átvezetés", 7: "kamat", 8: "funding", 9: "ADL (automatikus csökkentés)", 10: "clawback", 11: "rendszer-átváltás", 12: "stratégia-átvezetés", 13: "ddh", 14: "blokk-kereskedés", 15: "gyors kölcsön", 22: "visszafizetés" };
const BST = { 1: "vétel", 2: "eladás", 3: "nyitás long", 4: "nyitás short", 5: "zárás long", 6: "zárás short", 9: "kamat-levonás", 11: "be (átvezetés)", 12: "ki (átvezetés)", 160: "be (alszámla)", 161: "ki (alszámla)", 173: "funding – fizetve", 174: "funding – kapva", 100: "részleges likvidáció zárás long", 101: "részleges likvidáció zárás short" };
async function logBills(sub, o) {
  S.bills = S.bills || []; if (!S.billT) { S.billT = Date.now() - 2 * 86400000; S.billFrom = S.billT; }
  let rows = [], after = null;
  try { for (let k = 0; k < 5; k++) { const r = await o.billsAll(S.billT - 1, after); if (!r || !r.length) break; rows = rows.concat(r); if (r.length < 100) break; after = r[r.length - 1].billId; } }
  catch (e) { log("figyelmeztetés", `${sub}: a számlakivonat nem olvasható – ${e.message}`); return; }
  const seen = new Set(S.bills.map(b => b.id)); let n = 0;
  for (const b of rows.sort((x, y) => +x.ts - +y.ts)) { if (seen.has(b.billId)) continue; seen.add(b.billId); n++;
    S.bills.push({ id: b.billId, t: +b.ts, sub, type: +b.type, st: +b.subType, tn: BT[+b.type] || `egyéb (${b.type})`, sn: BST[+b.subType] || (b.subType ? `altípus ${b.subType}` : ""),
      ccy: b.ccy, inst: b.instId || "", sz: +b.sz || 0, px: +b.px || 0, pnl: +b.pnl || 0, fee: +b.fee || 0, chg: +b.balChg || 0, bal: +b.bal || 0 });
    S.billT = Math.max(S.billT, +b.ts);
    // (2026-12-12, Zsófi: „Igen” – kényszerzárás): likvidáció (5) vagy ADL (9) tétel a kivonatban → VÉSZLEÁLLÍTÁS. Különben a robot a
    //  tőzsde által lezárt pozíciót „eltérésnek” látná, és (legkésőbb az újranyitási tilalom 60 perce után) piaci áron újranyitná.
    //  Csak a robot indulása utáni tételre (a régi demó-előzmény nem állíthatja le); folytatás: Robot fül → Folytatás (PIN).
    if ((+b.type === 5 || +b.type === 9) && +b.ts >= status.started - 600000 && !S.halt) { S.halt = true; S.haltWhy = `${BT[+b.type]} ${b.instId || ""} ${new Date(+b.ts).toISOString()}`;
      log("vészleállító", `${sub}: a tőzsde kényszerrel zárt (${BT[+b.type]}${BST[+b.subType] ? " – " + BST[+b.subType] : ""}, ${b.instId || ""}, ${+b.sz || 0} @ ${+b.px || 0}) – a robot megállt, nem nyit újra`);
      baj(`🛑 szezso – KÉNYSZERZÁRÁS: ${BT[+b.type]}`, `${sub}: az OKX ${+b.type === 9 ? "automatikus csökkentéssel (ADL)" : "likvidációval"} zárt pozíciót (${b.instId || ""}, ${+b.sz || 0} @ ${+b.px || 0}). A robot vészleállított: nem nyit újra, a függő megbízásait törli.`, "kenyszer",
        "nézd meg az OKX-en a pozíciót; ha minden rendben, a Robot fülön Folytatás (PIN)"); } }
  if (S.bills.length > 400) S.bills.splice(0, S.bills.length - 400);
  if (n) saveState();
}
async function closedSince(sub, o, since) {
  try { let rows = [], after = null;
    for (let k = 0; k < 10; k++) { const r = await o.posHistory(TRADE_ID, after); rows = rows.concat(r); if (r.length < 100) break;
      after = Math.min(...r.map(x => +x.uTime)); if (after < since) break; }
    histCache[sub] = rows; if (histErr[sub]) log("eredmény", `${sub}: a lezárt pozíciók újra olvashatók`); histErr[sub] = null;
  } catch (e) { if (!histErr[sub]) log("figyelmeztetés", `${sub}: a lezárt pozíciók (realizált eredmény) nem olvashatók – ${e.message}`); histErr[sub] = e.message; }
  return histCache[sub] || [];
}
function pnlOf(sub, act, d) {
  const p0 = S.pnl0[PNL_KEY][sub], ct = inst.ctVal;
  const why = new Map(d.orders.map(x => [idOf(x), x.why]));
  const orders = act.orders.filter(x => (x.clOrdId || "").startsWith("sz")).map(x => ({ kind: "limit", side: x.side, posSide: x.posSide, px: x.px, hype: x.sz * ct, why: why.get(x.clOrdId) || "" }))
    .concat(act.algos.filter(x => (x.algoClOrdId || "").startsWith("sz")).map(x => ({ kind: "stop", side: x.side, posSide: x.posSide, px: x.px, hype: x.sz * ct, why: why.get(x.algoClOrdId) || "stop" })))
    .sort((a, b) => b.px - a.px);
  const flowsNet = S.flows.filter(f => f.t >= (p0 ? p0.t : Infinity)).reduce((s, f) => s + (f.to === sub ? f.amt : f.from === sub ? -f.amt : 0), 0);
  return { since: p0 ? p0.t : Date.now(), eq0: p0 ? p0.eq : null, flowsNet, orders };
}
// (2026-12-10, Zsófi: „Igen” – a valós díjak és árak) minden tőzsdei kitöltés a naplóba: ár, méret, díj (és díjszint), maker/taker, a megbízás oka,
//  piaci megbízásnál a stratégia ára (a ciklus utolsó lezárt 5m záróára) és a csúszás. Csak olvasás (/api/v5/trade/fills).
const MKTREF = {}, STOPREF = {};   // clOrdId → { px: a stratégia ára, why }
async function logFills(sub, o) {
  S.fillT = S.fillT || {}; S.fillSeen = S.fillSeen || [];
  const since = S.fillT[sub] || Date.now() - 3600000; let rows;
  try { rows = await o.fills(TRADE_ID, since - 1); } catch (e) { log("figyelmeztetés", `${sub}: a kitöltések nem olvashatók – ${e.message}`); return; }
  const seen = new Set(S.fillSeen); let maxT = since, n = 0; const grp = new Map();
  for (const f of (rows || []).sort((a, b) => +a.ts - +b.ts)) {
    const id = f.tradeId + ":" + (f.billId || f.ordId); if (seen.has(id)) continue; seen.add(id); S.fillSeen.push(id); n++; maxT = Math.max(maxT, +f.ts);
    const px = +f.fillPx, hype = +f.fillSz * inst.ctVal, fee = -(+f.fee || 0), rate = px > 0 && hype > 0 ? fee / (px * hype) * 100 : 0, mk = f.execType === "M" ? "maker (limit)" : "taker (piaci)";
    const st = f.execType === "T" && !MKTREF[String(f.clOrdId || "").replace(/p\d+$/, "")] && (STOPREF[sub] || []).slice().reverse().find(x => x.posSide === f.posSide && x.side === f.side),
      ref = MKTREF[String(f.clOrdId || "").replace(/p\d+$/, "")] || (st ? { px: st.px, why: "stop (a tőzsdei stopmegbízás szintje)" } : null), dir = f.side === "buy" ? 1 : -1, sl = ref && ref.px > 0 ? -dir * (px - ref.px) : null;
    log("kitöltés", `${sub}: ${f.side === "buy" ? "vétel" : "eladás"} ${f.posSide || ""} ${hype.toFixed(1)} HYPE @ ${px} · ${mk} · díj ${fee.toFixed(2)} $ (${rate.toFixed(3)} %)${f.fillPnl && +f.fillPnl ? ` · eredmény ${(+f.fillPnl).toFixed(2)} $` : ""}${ref ? ` · a stratégia ára ${ref.px} → ${sl >= 0 ? "jobb" : "rosszabb"} ${Math.abs(sl).toFixed(3)} $/HYPE (${(sl * hype).toFixed(2)} $) · ${ref.why}` : ""}`,
      { fill: { sub, ts: +f.ts, side: f.side, posSide: f.posSide, px, hype, fee, rate, exec: f.execType, clOrdId: f.clOrdId || "", ref: ref ? ref.px : null } });
    { const gk = [f.side, f.posSide, f.execType, ref ? ref.why || "" : "", String(f.clOrdId || "").replace(/p\d+$/, "")].join("|"), g = grp.get(gk) || { t: +f.ts, side: f.side, posSide: f.posSide, mk, why: ref ? ref.why || "" : "", ref: ref ? ref.px : null, hype: 0, pxh: 0, fee: 0, pnl: 0, slip: 0 };
      g.hype += hype; g.pxh += px * hype; g.fee += fee; g.pnl += +f.fillPnl || 0; if (sl != null) g.slip += sl * hype; grp.set(gk, g); }
  }
  for (const g of grp.values()) evt({ kind: "töltés", t: g.t, sub, side: g.side, posSide: g.posSide, exec: g.mk, hype: +g.hype.toFixed(1), px: +(g.pxh / g.hype).toFixed(4), fee: +g.fee.toFixed(2), pnl: +g.pnl.toFixed(2), ref: g.ref, slip: g.ref != null ? +g.slip.toFixed(2) : null, why: g.why });
  if (S.fillSeen.length > 600) S.fillSeen.splice(0, S.fillSeen.length - 600);
  S.fillT[sub] = maxT; if (n) saveState();
  // (2026-12-17) új tőzsdei töltés után a várakozó BELÉPÉS/ZÁRÁS-üzenetek még ugyanebben a ciklusban, a valódi árral mennek ki
  if (n && NEWSARGS) try { tradeNews(...NEWSARGS); } catch (e) { log("figyelmeztetés", "értesítés: " + e.message); }
}
// (2026-12-10, Zsófi: „azt is építsd be”) napi összevetés: az előző nap (budapesti idő) valós realizált eredménye (tőke − lebegő változása,
//  pénzmozgás nélkül – benne díj, csúszás, finanszírozás) a stratégia ugyanarra a napra ÉLŐBEN látott realizált eredményéhez képest.
//  JAVÍTVA (2026-12-10 13:29-es téves riasztás): a stratégia napi eredményét nem a mostani kóddal visszaszámolt múltból vesszük (egy
//  kódjavítás után a múlt körei mások lehetnek, mint amit a robot akkor követett), hanem ciklusonként gyűjtjük: csak az ÚJ (az előző
//  ciklus óta lezárt gyertyákon történt) töltések és zárások számítanak. Ha a napnak nem minden órája volt meg, nincs riasztás.
//  Ha a különbség > 25 $: Telegram-üzenet a körökkel.
function stratAcc(sim, lastBar) { try {
  S.sAcc = S.sAcc || {}; const prev = S.sAccT, now = lastBar + 300000; S.sAccT = now; if (!prev || now <= prev) return;
  const day = T => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Budapest" }).format(new Date(T));
  const trades = ((sim.sb && sim.sb.trades) || []).filter(t => t.sub && t.fills && t.fills.length && t.fills[0].t >= cfg.start);
  for (const t of trades) { const tk = S.tn && S.tn[`${t.window || ""}|${t.dir}|${t.fills[0].t}|${t.sub || ""}|${String(t.why || "").slice(0, 40)}`];
    if (tk && tk.h && !tk.live) continue;   // (2026-12-16) csak-papír kör (vészleállítás alatt élt, a tőzsdén nem volt pozíció) – nem része a napi összevetésnek
    const ev = []; for (const f of t.fills) ev.push([f.t + 300000, -(f.fee || 0)]); for (const e of t.exits || []) ev.push([e.t + 300000, (e.pnl || 0) - (e.fee || 0)]);
    for (const [T, x] of ev) { if (!(T > prev && T <= now) || !x) continue; const k = day(T), A = S.sAcc[k] = S.sAcc[k] || { sum: 0, rows: {}, first: prev };
      const nm = `${t.window || "kör"} ${sideHu(t.dir)}`; A.sum += x; A.rows[nm] = (A.rows[nm] || 0) + x; } }
  { const k = day(now); S.sAcc[k] = S.sAcc[k] || { sum: 0, rows: {}, first: prev }; S.sAcc[k].last = now; }
  for (const k of Object.keys(S.sAcc).sort().slice(0, -10)) delete S.sAcc[k];
} catch (e) { log("figyelmeztetés", "stratégia-gyűjtő: " + e.message); } }
function dailyCmp() { try {
  const t1 = dayStartBudapest(), t0 = dayStartBudapest(t1 - 1), day = new Date(t0 + 12 * 3600e3).toISOString().slice(0, 10);
  if (S.cmpDay === day || Date.now() < t1 + 10 * 60000) return; S.cmpDay = day; S.cmp = S.cmp || [];
  const A = (S.sAcc || {})[day], full = A && A.first <= t0 + 600000 && A.last >= t1 - 600000;
  for (const acc of Object.keys(status.accounts || {})) { const H = (S.eqHist || {})[acc] || [], at = T => H.find(h => h.t >= T && h.t < T + 3600e3);
    const a = at(t0), b = at(t1); if (!a || !b || !full) { log("összevetés", `${day} ${acc}: nincs teljes napi adat (a robot nem futott végig, vagy ez az első nap) – most nincs összevetés`); continue; }
    const subs = ONE && acc === ONE ? VIRT : [acc];
    const fl = S.flows.filter(f => f.t >= t0 && f.t < t1).reduce((x, f) => x + (subs.includes(f.to) && !subs.includes(f.from) ? f.amt : subs.includes(f.from) && !subs.includes(f.to) ? -f.amt : 0), 0);
    const real = (b.eq - b.upl) - (a.eq - a.upl) - fl, strat = A.sum, rows = Object.entries(A.rows).map(([k, v]) => `• ${k}: ${v >= 0 ? "+" : ""}${hu(v, 2)} $`);
    const diff = real - strat, rec = { day, acc, real: +real.toFixed(2), strat: +strat.toFixed(2), diff: +diff.toFixed(2) }; S.cmp.push(rec); if (S.cmp.length > 60) S.cmp.shift();
    log("összevetés", `${day} ${acc}: valós ${rec.real} $ · stratégia ${rec.strat} $ · különbség ${rec.diff} $`, { cmp: rec });
    if (Math.abs(diff) > 25) baj("📊 szezso – napi összevetés", `${day}, ${acc}: a valós realizált eredmény ${hu(real, 2)} $, a stratégia szerint ${hu(strat, 2)} $ – különbség ${diff >= 0 ? "+" : ""}${hu(diff, 2)} $\nkörök a stratégiában:\n${rows.join("\n") || "• nincs zárás/díj"}\n(a valósban benne van a díj, a csúszás és a finanszírozás is; a kitöltések a naplóban, „kitöltés”)`, "cmp:" + day + acc, "a naplóban a „kitöltés” sorok mutatják, melyik vétel/eladás tért el a stratégia árától; ha díjszint-eltérés, a szimulátor díját igazítjuk");
  }
  saveState(); status.cmp = S.cmp.slice(-14); } catch (e) { log("figyelmeztetés", "napi összevetés: " + e.message); } }
const EV_PAUSE = [{ from: Date.parse("2026-12-09T18:45:00Z"), to: Date.parse("2026-12-09T20:30:00Z"), why: "FOMC – csak a közlemény és a sajtótájékoztató ideje (19:45–21:30); előtte a rendes grid nyithat a jó szinteken (Zsófi, 14:36)" }];
// ── 8 JELES RENDSZER (2026-12-27, Zsófi: „Építsd be.") – alapból KI; csak PIN-nel indul (Robot fül). Kikapcsolva ez a rész egyetlen lépést sem végez ──
let NY = null; const n8Be = () => !!(S.n8 && S.n8.mod && S.n8.mod !== "ki"), n8Sub = () => ONE ? VIRT[0] : Object.keys(cfg.accounts)[0], n8Acc = () => ONE || Object.keys(cfg.accounts)[0];
status.n8 = { mod: n8Be() ? S.n8.mod : "ki", beall: { ...N8ALAP, ...(S.n8b || {}) } };
const n8Mod = () => NY || (NY = new NyolcRobot({ base: JSON.parse(fs.readFileSync(path.join(HERE, "..", "data", "h24-hype.json"), "utf8")), S, sub: n8Sub(), log, ment: saveState }));
const n8Penz = async bal => { const b = await bal; if (!b || b instanceof Error) throw new Error("8 jel: nincs friss egyenleg"); const MC = [].concat(cfg.marginCcy || ["USDC", "USD"]), D = (b[0].details || []).filter(d => MC.includes(d.ccy)); return { eq: D.reduce((t, d) => t + (+d.eqUsd || +d.eq || 0), 0), upl: D.reduce((t, d) => t + (+d.upl || 0), 0) }; };
// csak üzenet és szöveg (Zsófi 2026-12-28): formatörés az egész képpel együtt; és ha a nyereség felé eső megállónál nincs záró megbízás. Hibája nem érhet a kereskedésig.
// a nagy piac gyertyái (nyilvános adat, legfeljebb 10 percenként), és az order flow-ja; ha hiányzik, az X-Perp a tartalék. Csak üzenethez és kijelzéshez
let NP = null, NPT = 0; async function npFrissit() { if (Date.now() - NPT < 600000) return; NPT = Date.now(); const x = await nagyPiac(async bar => (await (await fetch(`${REST}/api/v5/market/candles?instId=${NAGY}&bar=${bar}&limit=300`, { signal: AbortSignal.timeout(8000) })).json()).data); if (x) NP = x; }
const nagyOf = () => { const H = OFL && OFL.hist ? OFL.hist(NAGY) : []; return H.length >= 300 && Date.now() - H[H.length - 1].t < 1800000 ? H : OFL.hist(cfg.instId); };
// OLVASÓ PAPÍRON (js/olvaso.js): lezárt óránként egyszer számol, a megbízások után; csak üzenet és kijelzés, hibája nem érhet a kereskedésig. OLVT: innentől vezeti a papírköröket (rögzített, hogy ne csússzon)
const OLVT = Date.parse("2026-12-29T19:00:00Z"); //  Saját gyertyatár nyilvános OKX-adatból (1h: 85 nap, 15p: 5 nap az indulás elé, onnan nő), mert a robot memóriájában csak kb. 28 nap van, és ott a forgalom más egységű. Óránként 2 lekérés
let OLVH = 0, OLV = null, OLVE = 0; const OLVG = { "1H": new Map(), "15m": new Map() };
async function olvTolt(bar, tol) { const M = OLVG[bar], ms = bar === "1H" ? 36e5 : 9e5, veg = M.size ? Math.max(...M.keys()) : 0; let a = Date.now() + ms; for (let k = 0; k < 400; k++) { let d = null; for (let p = 0; p < 3 && !d; p++) try { const x = await (await fetch(`${REST}/api/v5/market/${k ? "history-" : ""}candles?instId=${encodeURIComponent(cfg.instId)}&bar=${bar}&limit=${k ? 100 : 300}&after=${a}`, { signal: AbortSignal.timeout(8000) })).json(); if (Array.isArray(x.data)) d = x.data; } catch { await new Promise(z => setTimeout(z, 1500)); }
    if (!d) throw new Error("a gyertyák nem jöttek meg"); if (!d.length) break; const r = +d[d.length - 1][0]; for (const x of d) if (x[8] === "1" && +x[0] >= tol) M.set(+x[0], { t: +x[0], o: +x[1], h: +x[2], l: +x[3], c: +x[4], v: +x[5] }); if (r <= Math.max(tol, veg)) break; a = r; await new Promise(z => setTimeout(z, 150)); } }
async function olvFut() { const T = Math.floor(Date.now() / 36e5) * 36e5; if (OLVH !== T && Date.now() - OLVE > 240000) try { OLVE = Date.now(); await olvTolt("1H", OLVT - 85 * 864e5); await olvTolt("15m", OLVT - 5 * 864e5); const sor = (b, ms) => [...OLVG[b].values()].filter(x => x.t + ms <= T).sort((x, y) => x.t - y.t), h = sor("1H", 36e5), m = sor("15m", 9e5); if (!h.length || h[h.length - 1].t + 36e5 < T || !m.length || m[m.length - 1].t + 9e5 < T) return; OLVH = T; OLV = olvaso(h, m, OLVT);
    const U = S.n8.olvU || {}, f = v => v.toFixed(2).replace(".", ","); for (const k of OLV.korok) { const id = String(k.t), a = `${k.n}${k.zart ? "z" : ""}`; if (U[id] === a) continue; const uj = U[id] == null, friss = T - (k.zart || k.td || k.t) < 2 * 36e5 + 1; U[id] = a; if (!friss) continue;
      notify(k.zart ? "📄 OLVASÓ (papír): célban" : uj ? "📄 OLVASÓ (papír): belépne" : "📄 OLVASÓ (papír): DCA", k.zart ? `long ${f(k.p)} → ${f(k.cel)}, ${k.net > 0 ? "+" : ""}${Math.round(k.net)} $ papíron` : `${olvKor(k)}\nforma: csésze ${f(k.perem)} / ${f(k.al)} / ${f(k.top)}, a fül alja ${f(k.ful)}\npapír, 1 830 $ első láb · a robot nem kereskedik belőle`, "olv:" + id + a); } S.n8.olvU = U; saveState(); } catch (e) { log("figyelmeztetés", "olvasó: " + e.message); }
  if (OLV && status.n8) status.n8.olv = { t: OLV.t, W: olvSzo(OLV) }; }
setTimeout(() => npFrissit().catch(() => {}), 3000);
function n8Szol(price) { npFrissit().catch(() => {}); if (NY && status.n8 && status.n8.mod !== "ki") olvFut().catch(() => {}); try { if (!NY || !status.n8 || status.n8.mod === "ki") return; status.n8.formak = NY.formaFrissit(price);
    { const k = status.n8.formak && status.n8.formak.kep; if (k && OFL && OFL.hist) k.of = ofOlvas(nagyOf(), Date.now(), inst ? inst.ctVal : 0.1); }
    // EGYÜTTÁLLÁS a nagy piacból (Zsófi 2026-12-29 21:53): órás összesség · 4h + 1D · órás Wyckoff · órás footprint · halmozott delta · a csésze füle. Ha legalább három egy irányba mutat és egy sem ellene, irányonként naponta egyszer szól.
    //  Csak üzenet; minden jelzés naplózódik (S.n8.egyN), hogy utólag mérhető legyen. Hibája nem érhet a kereskedésig (külön try)
    if (NP && Date.now() - NP.t < 3600000) try { const T = Date.now(), M = OFL && OFL.mind ? OFL.mind(NAGY) : null, H = OFL && OFL.hist ? OFL.hist(NAGY) : [], Q = osszesseg({ "15m": NP.b15, "1h": NP.h1, ...NP.tf }, M), E = egyuttallas(Q, wyckoffScan(NP.h1), footprintek(H, T), cvdDivek(NP.b15, NP.h1, T, NP.tf, M), T, OLV), ar = NP.h1[NP.h1.length - 1].c;
      const fo = E.d ? `együtt mutat ${E.d < 0 ? "LEFELÉ" : "FELFELÉ"}: ${(E.d < 0 ? E.le : E.fel).join("; ")}` : `nincs együttállás · le: ${E.le.join("; ") || "–"} · fel: ${E.fel.join("; ") || "–"}`, U = S.n8.egyT || {}; status.n8.idosik = { t: NP.t, d: E.d, W: [fo, ...osszSzo(Q)] };
      if (E.d && T - (U[E.d] || 0) > 864e5) { S.n8.egyT = { ...U, [E.d]: T }; S.n8.egyN = [...(S.n8.egyN || []), { t: T, d: E.d, ar, mi: E.d < 0 ? E.le : E.fel }].slice(-200); notify(E.d < 0 ? "🔻 EGYÜTTÁLLÁS LEFELÉ" : "🔺 EGYÜTTÁLLÁS FELFELÉ", `ár ${ar.toFixed(2).replace(".", ",")}\n${(E.d < 0 ? E.le : E.fel).map(x => "• " + x).join("\n")}\na nagy HYPE-piac forgalmából · csak jelzés, a robot nem kereskedik belőle`, "egy:" + E.d + ":" + T); } } catch (e) { log("figyelmeztetés", "együttállás: " + e.message); }
    // „fogy az erő” (Zsófi 2026-12-29 20:44–20:45; 2026-12-31 09:03–09:04): minden idősík SAJÁT volumenoszlopai (X-Perp és nagy piac külön), KÜLÖN a deltadivergencia, és a hely; oldalanként legfeljebb naponta egyszer szól. Csak üzenet
    if (OFL && OFL.hist) { const D = eng.pm.data.get("HYPE"), T = Date.now(), of = nagyOf(), np = NP && T - NP.t < 3600000 ? NP : null, r = status.n8.ero = np ? eroFogy(np.b15, np.h1, of, T, { ...np.tf, M: OFL.mind(NAGY), X: { b15: D.bars15, h1: D.bars, tf: { "5m": D.bars5.filter(b => b.done !== false).slice(-60) } } }) : eroFogy(D.bars15, D.bars, of, T), U = S.n8.eroT || {}; if (r && r.ok && T - (U[r.d] || 0) > 864e5) { S.n8.eroT = { ...U, [r.d]: T }; notify(r.d < 0 ? "🪫 fent fogy az erő – esés jöhet" : "🔋 lent fogy az eladó – fordulat jöhet", `${eroSzo(r)}\n${np ? "a nagy HYPE-piac forgalmából" : "az X-Perp forgalmából (a nagy piac adata most nem jött meg)"} · csak jelzés, a robot nem kereskedik belőle`, "ero:" + r.d + ":" + T); }
      // rövid volumendivergencia (Zsófi 2026-12-31 14:30–14:32: „legalább az indikátornak”, „2 oszlopot is néznie kell már”): az 1h, 4h, 1D most lezárt gyertyáján azonnal szól, gyertyánként egyszer; a két piac egy üzenetben. Csak üzenet
      if (np) for (const [nm, ms, G] of [["1h", 36e5, [["nagy piac", np.h1], ["X-Perp", D.bars]]], ["4h", 144e5, [["nagy piac", np.tf["4h"]]]], ["1D", 864e5, [["nagy piac", np.tf["1D"]]]]]) { const L = G.map(([ki, Z]) => { const z = (Z || []).filter(b => b.done !== false && b.t + ms <= T).slice(-40), r = volRovid(z); return r && T - (z[r.i].t + ms) < Math.min(ms, 72e5) ? { ki, r, b: z[r.i], a: z[r.i - r.w + 1] } : null; }).filter(Boolean); if (!L.length) continue; const x = L[0], k = nm + ":" + x.b.t + ":" + x.r.d; if ((S.n8.vdR || []).includes(k)) continue; S.n8.vdR = [...(S.n8.vdR || []).slice(-29), k]; const f = v => v.toFixed(2).replace(".", ",");
        notify(`${x.r.d < 0 ? "🟥" : "🟩"} ${nm} volumendivergencia ${x.r.d < 0 ? "fent" : "lent"}`, `${L.map(y => `${y.ki}: ${y.r.d < 0 ? `új csúcs ${f(y.b.h)}` : `új alj ${f(y.b.l)}`}, ${y.r.w} oszlop alatt ${y.r.p} % forgalom`).join("\n")}\ncsak jelzés, a robot nem kereskedik belőle`, "vdr:" + k); }
      // order block riasztás (Zsófi 2026-12-23 21:49 „írja ki és riasszon”; a szabály 12-28 22:06): az 1h és a 4h most lezárt gyertyája először ért vissza egy friss OB-ba. Csak üzenet
      for (const [tf, ms, G] of [["1h", 36e5, D.bars], ["4h", 144e5, D.bars4]]) try { const z = (G || []).filter(b => b.done !== false && b.t + ms <= T).slice(-600); if (z.length < 100 || T - (z[z.length - 1].t + ms) > 6e5) continue; for (const o of obErkezes(z)) notify(`${o.d > 0 ? "🟢" : "🔴"} ${tf} order block`, `${obRiaszt(o, tf)}\ncsak jelzés, a robot nem kereskedik belőle`, `ob:${tf}:${o.t}`); } catch { /* az üzenet hibája ne állítsa meg */ }
      // a rétegek szavazata a 8 jel ÚJ köréről (Zsófi 2027-01-01 00:03, 00:10), papíron: nyitás után fél órán belül egyszer feljegyzi (S.n8.szav); megbízáshoz nem nyúl
      try { const V = S.n8.szav || (S.n8.szav = []); for (const k of (S.n8.motor && S.n8.motor.korok) || []) { if (k.ures || !(k.t > 0) || T - k.t > 18e5 || V.some(v => v.t === k.t && v.nm === k.nm && v.d === k.d)) continue; const X4 = np && np.tf ? np.tf : {}, H = { "1h": np ? np.h1 : D.bars, "4h": X4["4h"] || D.bars4, "1D": X4["1D"] }, v = korSzavazat((np ? np.b15 : D.bars15).filter(b => b.t + 9e5 <= k.t + 1), H, k.d); S.n8.szav = [...V.slice(-199), { t: k.t, nm: k.nm, d: k.d, p: k.p ?? null, u: v.u, w: v.w, o: v.o }]; saveState(); notify(`📄 ${szavFej(v)} – új ${k.d > 0 ? "long" : "short"} kör`, `${v.sz}\npapír, mérem: a robot kereskedése nem változik`, `szav:${k.nm}${k.d}${k.t}`); break; } } catch (e) { log("figyelmeztetés", "rétegszavazat: " + e.message); }
      const A0 = status.accounts && status.accounts[n8Acc()], O0 = (A0 && A0.pnl && A0.pnl.orders) || [], q = divRendnel(of, O0.map(x => ({ px: +x.px, veszel: x.side === "buy" })), T); if (q && S.n8.divT !== q.t) { S.n8.divT = q.t; const f = v => v.toFixed(2).replace(".", ","); notify(q.d > 0 ? `🟢 bikás delta-divergencia a ${f(q.px)}-es vételednél` : `🟣 medvés delta-divergencia a ${f(q.px)}-es zárásodnál`, `az órás gyertya ${q.d > 0 ? "lefelé zárt, de a vevők" : "felfelé zárt, de az eladók"} voltak többen (${q.arany > 0 ? "+" : ""}${q.arany} %) · ár ${f(q.c)}\ncsak jelzés`, "divr:" + q.t); } }
    for (const x of (status.n8.formak && status.n8.formak.tor) || []) if (x.t > (S.n8.formaT || 0)) { S.n8.formaT = x.t; if (Date.now() - x.t < 1800000 && (x.tf !== "1h" || x.crt === x.d)) { const f = v => v.toFixed(2).replace(".", ","), i = x.d > 0 ? "felfelé" : "lefelé", m = x.fd ? (x.fd === x.d ? "a forma irányába" : "a forma irányával szemben") : "a formának nincs saját iránya"; notify(`${x.d > 0 ? "📈" : "📉"} ${x.tf} ${x.d > 0 ? "felső" : "alsó"} vonal ${i} tört`, `vonal ${f(x.L)} · zárás ${f(x.c)} · ${m}\nCRT: ${x.crt ? (x.crt === x.d ? "egyetért" : "ellene szól") : "nincs élő"}\nnyilak: ${x.ny.map(f).join(" / ")}${(q => q ? `\nmellette ${q.mellette.length}: ${q.mellette.join(", ") || "–"}\nellene ${q.ellene.length}: ${q.ellene.join(", ") || "–"}${q.ules ? "\n" + q.ules : ""}` : "")((status.n8.formak.ossz || []).find(q => q.tf === x.tf && q.k === "törés" && q.t === x.t))}${status.n8.formak.kep ? "\n\nAZ EGÉSZ KÉP\n" + kepRov(status.n8.formak.kep).join("\n") : ""}\ncsak jelzés, a robot kereskedése nem változik`, "forma:" + x.tf + x.t); } }
    const kep = status.n8.formak && status.n8.formak.kep, A = status.accounts && status.accounts[n8Acc()], O = A && A.pnl && A.pnl.orders; if (!kep || !O) return;
    const Kr = (status.trades || []).filter(t => t.open > 0 && t.sub === n8Acc()).map(t => ({ d: t.dir, q: t.open, a: t.avg })); kep.megb = karikaMegb(kep, Kr, O.filter(x => x.px > 0 && (x.posSide === "long" ? x.side === "buy" : x.side === "sell")).map(x => ({ d: x.posSide === "long" ? 1 : -1, px: +x.px })));
    for (const z of (kep.kar && kep.kar.zaszlo) || []) if (z.tf !== "5p" && Date.now() - z.t < 36e5 * 2 && !(S.n8.zaszloT || []).includes(z.tf + z.t)) { S.n8.zaszloT = [...(S.n8.zaszloT || []).slice(-19), z.tf + z.t]; notify(`🚩 ${z.tf} ${z.d > 0 ? "BULL" : "BEAR"} FLAG – kiesett`, `${kepRov(kep).join("\n")}\ncsak jelzés, a robot nem kereskedik belőle`, "zaszlo:" + z.tf + z.t); }
    // golden pocket: az első érintés órás zárása (Zsófi, 12-28 22:14); zónánként egyszer
    for (const z of (kep.kar && kep.kar.gp) || []) if (z.t1 && Date.now() - z.t1 < 3 * 36e5 && !(S.n8.gpT || []).includes(z.t)) { S.n8.gpT = [...(S.n8.gpT || []).slice(-19), z.t]; notify("🟡 golden pocket – az első órás zárás megvolt", `${gpSzo(z)}\ncsak jelzés, a robot nem kereskedik belőle`, "gp:" + z.t); }
    // TP és rés (Zsófi 12-29 05:48): ha egy kint lévő TP 5p / 1h résben vagy mögötte van, egyszer szól a rés előtti árral; a TP-hez nem nyúl
    { const D = eng.pm.data.get("HYPE"), zart = b => b.done !== false, TP = O.filter(x => x.px > 0 && (x.posSide === "long" ? x.side === "sell" : x.side === "buy")).map(x => ({ d: x.posSide === "long" ? 1 : -1, px: +x.px })), X = status.n8.tpres = TP.length ? tpRes(D.bars5.filter(zart).slice(-3000), D.bars.filter(zart).slice(-700), TP, price) : [];
      for (const x of X) { const k = x.d + ":" + x.px.toFixed(3) + ":" + x.jav.toFixed(3); if ((S.n8.tpresT || []).includes(k)) continue; S.n8.tpresT = [...(S.n8.tpresT || []).slice(-19), k]; notify("🟩 TP és rés", `${tpResSzo(x)}\ncsak jelzés, a TP marad, ahol van`, "tpres:" + k); } }
    const H = status.n8.hianyzo = hianyzoZaro(kep, (status.trades || []).filter(t => t.open > 0 && t.sub === n8Acc()).map(t => ({ d: t.dir, q: t.open, a: t.avg })), O.filter(x => x.px > 0 && (x.posSide === "long" ? x.side === "sell" : x.side === "buy")).map(x => ({ d: x.posSide === "long" ? 1 : -1, px: +x.px })).concat((S.reszAr || []).map(m => ({ d: m.dir, px: m.p }))));   // az előre beállított részzárás is záró megbízásnak számít
    for (const h of H) { const s = h.d > 0 ? h.z.lo : h.z.hi, R = S.n8.szolt || []; if (Math.abs(s - kep.c) > kep.a || R.some(r => r.d === h.d && Math.abs(r.p - s) < 0.5 * kep.a && Date.now() - r.t < 432e5)) continue; S.n8.szolt = [...R.slice(-9), { d: h.d, p: s, t: Date.now() }]; notify("🧡 megálló, ahol nincs záró megbízás", `${hianySzo(h)}\n${kepRov(kep).join("\n")}\ncsak jelzés, a robot nem tesz ki semmit`, "hiany:" + h.d + s.toFixed(1)); }
  } catch (e) { log("figyelmeztetés", "formaüzenet: " + e.message); } }
async function n8Sim(sim, lastBar, price, bal) { if (!n8Be() || cfg.mode === "dry") return sim; const N = n8Mod(), o = ex[n8Acc()], { eq, upl } = await n8Penz(bal || o.balance()), d = eng.pm.data.get("HYPE"), tJ = S.n8.motor ? S.n8.motor.tJ : lastBar; let fills = [];
  if (N.el && lastBar > tJ) try { fills = await barFills(o, tJ + M5); } catch (e) { log("figyelmeztetés", "8 jel: a töltések lekérése: " + e.message); }
  const zarat = (S.manualClose || []).filter(m => m.imm && !m.n8 && (m.lim || Date.now() - m.T < 900000)), nemNyit = S.halt || S.paused || EV_PAUSE.some(e => Date.now() >= e.from && Date.now() < e.to);
  const X = N.lep({ bars5: d.bars5.filter(b => b.t <= lastBar), price, eq, upl, fills, nemNyit, zarat }); for (const m of zarat) m.n8 = 1; { const e0 = status.n8 || {}; status.n8 = { ...N.allapot(price), ...(e0.idosik ? { idosik: e0.idosik } : {}), ...(e0.ero ? { ero: e0.ero } : {}), ...(e0.olv ? { olv: e0.olv } : {}) }; }   // az üzenetolvasatok a következő frissítésig (2,5 mp) is látszanak
  setTimeout(() => n8Szol(price), 2500).unref?.(); if (!X || !N.el) return sim;
  // a régi rendszer köreiből csak a bekapcsolás UTÁN küldött kártyák maradnak
  const K = S.n8.kartyak || [], regi = c => K.includes(c); return { ...sim, sb: { ...sim.sb, hegyPrep: null, trades: sim.sb.trades.filter(t => t.card && t.cardId && !regi(t.cardId)).concat(X.trades), pendLim: (sim.sb.pendLim || []).filter(p => p.key && !K.some(c => String(p.key).startsWith(c + ":"))).concat(X.pend) } }; }
// HÍRKERESKEDÉS (robot/hir-robot.mjs; Zsófi 2026-12-29 23:54, 12-30 00:34) – alapból KI, a Robot fülön PIN-nel kapcsolható; a köreit a 8 jeles rendszer és a kártya mellett, külön vezeti
//  order flow a jelhez a NAGY piacból: csak kiírás és gyűjtés (S.hir.jelek), a döntést nem változtatja
let HR = null, HIRHIBA = false; const hirOf = v => { const M = OFL && OFL.mind ? OFL.mind(NAGY) : null; if (!M || !M.size) return ""; const o = (a, b) => { let x = 0, y = 0, n = 0; for (let t = a; t < b; t += M5) { const z = M.get(t); if (z) { x += z.buy; y += z.sell; n++; } } return n ? { d: x - y, s: Math.round(100 * (x - y) / Math.max(1e-9, x + y)), v: (x + y) / n, n } : null; }, e = o(v.w - 24 * M5, v.w), s = o(v.ts, v.ts + M5), u = o(v.ts + M5, v.t), f = z => z ? `${z.s > 0 ? "+" : ""}${z.s} %` : "nincs adat";
  return `order flow (nagy piac) – a hír előtti 2 óra deltája ${f(e)} · a söprő gyertyáé ${f(s)}${e && s && e.v > 0 ? `, forgalma ×${hu(s.v / e.v, 1)}` : ""} · a visszaúté ${f(u)}${u ? (v.d * u.d > 0 ? " (a jel irányába)" : " (a jel ellen)") : ""}${status.n8 && status.n8.idosik ? "\nidősíkok: " + String(status.n8.idosik.W[0] || "").slice(0, 160) : ""}`; };
const hirMod = () => HR || (HR = new HirRobot({ S, sub: n8Sub(), ct: inst.ctVal, log, ment: saveState, szol: notify, of: hirOf }));
async function hirSim(sim, lastBar, price) { HIRHIBA = false; if (cfg.mode === "dry" || !(inst && inst.ctVal > 0)) return sim; const H = hirMod(), h = S.hir; if (!h || (!h.be && !h.korok.length && !h.kesz.length)) { status.hir = H.allapot(); return sim; } const d = eng.pm.data.get("HYPE"); let rows = null;
  if (h.korok.length) try { rows = await barFills(ex[n8Acc()], (h.tJ ?? lastBar) + M5 - 600000); } catch (e) { log("figyelmeztetés", "hírkereskedés: a töltések lekérése: " + e.message); }
  const X = H.lep({ bars5: d.bars5.filter(b => b.t <= lastBar), price, rows, nemNyit: !!(S.halt || S.paused), zarat: (S.manualClose || []).filter(m => m.imm && !m.hir && (m.lim || Date.now() - m.T < 900000)) }); HIRHIBA = X.hiba && h.korok.length > 0; status.hir = H.allapot(); return X.trades.length ? { ...sim, sb: { ...sim.sb, trades: sim.sb.trades.concat(X.trades) } } : sim; }
let rejects = 0, running = false; const DGAP = {};   // DGAP: a DCA-őr viszonyítási pozíciói (lent)
let lastWhyT = null;
async function cycle(kc = null) {   // kc: kártya-ciklus (v5.10) – a kártya azonosítója; csak a kártya limitjeit cseréli
  if (running || (ARMING && !kc)) { if (ARMING && !running) setTimeout(() => cycle(kc), 300); return; } running = true; const t0 = Date.now(), T0 = Math.floor(t0 / 300000) * 300000; let kcOk = false;
  try {
    if (!kc && cfg.mode !== "dry") { await cardResolve(T0); S.cardQ = (S.cardQ || []).filter(id => !(((S.cardRun || {})[id] || {}).vil && S.cardRun[id].bar < T0));   // (v5.30) a villám-küldött kártya az előző gyertyában már él, nem tolható a következőre
      if ((S.cardQ || []).length) { if (kcAllowed()) cardQNorm(T0); else S.cardQ = []; } }
    const kcRun = !kc && Object.entries(S.cardRun || {}).find(([, r]) => r.bar === T0), kcPrev = (kcRun && kcRun[1].v !== 2 && kcRun[0]) || null, KSUB = ONE || Object.keys(cfg.accounts)[0];
    // (v5.12) a még nyitott gyertya eddigi szakaszai: az első kártya előtti töltések, majd kártyánként az alatta történtek; a most érkezett kártya a végén
    let NOW = null, SF = null; if (kc && KCRE && KCRE.id === kc) KCRE = null;
    if (cfg.mode !== "dry" && ex[KSUB] && (kc || (kcRun && kcRun[1].v === 2))) try { const R = liveRuns(T0); SF = segFills(await barFills(ex[KSUB], T0), T0);
      NOW = { bar: T0, segs: [{ fills: SF.pre }, ...R.map(([id], i) => ({ id, fills: SF.runs[i] })), ...(kc && !R.some(r => r[0] === kc) ? [{ id: kc, fills: [] }] : [])] }; } catch (e) { if (kc) throw e; log("figyelmeztetés", e.message); }
    if (fs.existsSync(path.join(DATA_DIR, "STOP"))) { if (!S.halt) { S.halt = true; saveState(); log("vészleállító", "STOP fájl – minden függő megbízás törlése, új nem nyílik"); } }
    try { eng.setRealAvg(realAvgMap()); } catch (e) { log("figyelmeztetés", "valódi átlagár: " + e.message); }
    if (!kc) { await tpGombToltes(); await reszToltes(T0); }
    eng.setFlows(engFlows()); eng.setManual(S.manualClose || []); eng.setManualTp(S.manualTp || []); eng.setAnalysis([...(S.elemzes || []), ...cardsNow()].sort((a, b) => a.at - b.at)); eng.setCardLive({ prev: kcPrev, run: S.cardRun || {}, now: NOW }); eng.setDrawings(S.rajzok || []);
    // (2026-12-18, Zsófi: „ez a 6-10 mp sok” – „Igen”) gyorsítás: az egyenleg-lekérdezés a stratégia számolásával PÁRHUZAMOSAN fut;
    //  a pozíciók és megbízások friss olvasása marad a számolás után (különben egy közben teljesült limitet duplán pótolna)
    const BALP = {}; for (const s0 of ONE ? [ONE] : Object.keys(cfg.accounts)) if (ex[s0] && cfg.mode !== "dry") BALP[s0] = ex[s0].balance().catch(e => e);
    const TT = { turn: Math.floor(t0 / 300000) * 300000, start: t0 };
    if (!kc && TT.turn % 900000 === 0 && cfg.mode !== "dry" && !S.halt && !S.paused && !EV_PAUSE.some(e => Date.now() >= e.from && Date.now() < e.to)) {
      try { await fastPath(TT); } catch (e) { log("figyelmeztetés", "gyors ág: " + e.message); } }
    const { sim: sim0, lastBar, price, ms: MS } = await eng.run(), sim = await hirSim(await n8Sim(sim0, lastBar, price, BALP[n8Acc()]), lastBar, price); TT.sim = Date.now();
    if (kc && (lastBar + 300000 !== T0 || Date.now() > T0 + 300000 - 3000)) throw new Error("azonnali kártya: közben lezárult a gyertya – a zárás utáni ciklus viszi tovább");
    S.cardOpen = [...new Set(((sim.sb && sim.sb.trades) || []).filter(t => t.card && t.cardId && t.state === "aktív" && t.open > 0).map(t => t.cardId))];
    const KOR0 = korMap(LASTSIM), KOR1 = korMap(sim), CK0 = ckMap(LASTSIM), CK1 = ckMap(sim);
    LASTSIM = sim; PENDLIM = (sim.sb && sim.sb.pendLim) || []; FASTPREP = (sim.sb && sim.sb.hegyPrep) || null;
    if (S.fast && S.fast.T === TT.turn && !((sim.sb && sim.sb.trades) || []).some(t => t.hegy && t.dir === S.fast.dir && t.fills && t.fills[0] && t.fills[0].t === TT.turn - 300000))
      (S.fastSkip = (S.fastSkip || []).concat(S.fast.id).slice(-50)), saveState(), baj("⚡ szezso – gyors ág: eltérés", `a gyors ág ${S.fast.dir > 0 ? "longot" : "shortot"} nyitott (${S.fast.sz} kontraktus), de a stratégia nem nyitotta meg a kört – a pozíció-igazítás most visszazárja; ennél a nyílnál a gyors ág többet nem nyit`, "fastdiff" + TT.turn, "nézd meg a naplót; ha ismétlődik, szólj");
    if (S.resumePending && S.paused) { let left = null; try { left = paperMismatch(); } catch {}   // (2026-12-18) „előbb lezárom, aztán folytat”
      if (left && !left.length) { S.paused = false; S.halt = false; S.resumePending = 0; try { fs.unlinkSync(path.join(DATA_DIR, "STOP")); } catch {} saveState(); log("folytatás", "a papírkörök lezárultak – a robot magától folytat"); notify("▶️ FOLYTATÁS", "a szünet alatt papíron nyílt kör(ök) lezárultak (a tőzsdén nem nyíltak meg) – a robot folytatja a kereskedést", "resume:" + Date.now()); }
      else if (Date.now() - S.resumePending > 30 * 60000) { S.resumePending = 0; saveState(); baj("⏸ szezso – a folytatás elmaradt", "a papírkörök 30 perc alatt sem zárultak le – a robot szünetben maradt", "resumefail", "Robot fül → Nyitott körök → „Kör zárása most (PIN)”, aztán Folytatás"); } } 
    // 2026-12-08 (Zsófi: „Somáét úgy mutatni, ahogy az enyémet a papíron”): a stratégia nyitott körei a Robot oldalhoz (körönként, virtuális számlával)
    try { status.trades = ((sim.sb && sim.sb.trades) || []).filter(t => t.state === "aktív" && t.sub && (t.open > 0 || (t.legs && t.filled < t.legs.length))).map(t => { const L = t.legs && t.legs[t.filled || 0];
        return { id: t.id, ra: t.ravgNow > 0 ? +(+t.ravgNow).toFixed(4) : null, tpk: t.card && !t.lanc && t.open > 0 ? 1 : t.n8 && !t.hir && t.open > 0 && !/rács$/.test(t.window || "") ? 2 : 0, ...(t.n8 && t.tp && /^kézi/.test(t.tp.why || "") ? { ktp: 1 } : {}), ...(t.n8 && !t.hir && t.open > 0 ? { lb: (t.legs || []).slice(t.filled || 0).map(l => ({ p: +(+l.p).toFixed(3), q: +((l.units || 1) * (t.unit || 0)).toFixed(1) })), ...(t.kezl ? { kezl: 1 } : {}) } : {}), sub: t.sub, w: t.window || "kör", dir: t.dir, open: +(t.open || 0).toFixed(2), avg: t.avg ? +t.avg.toFixed(4) : null, tp: t.card && t.cTp > 0 ? +(+t.cTp).toFixed(4) : t.tp && t.tp.p ? +t.tp.p.toFixed(4) : null, tpWhy: t.tp && t.tp.why ? String(t.tp.why).slice(0, 80) : "",
          p0: t.fills && t.fills[0] ? +t.fills[0].p.toFixed(4) : null, next: L && L.p > 0 ? { p: +L.p.toFixed(4), q: +((L.units || 1) * (t.unit || 0)).toFixed(2), why: String(L.why || "").slice(0, 60) } : null, t0: t.fills && t.fills[0] ? t.fills[0].t : null, ...(t.card ? { ck: t.cardKey || null, tolt: (t.filled || 0) - (t.cPlus || 0), q0: +((t.legs[0].units || 1) * (t.unit || 0)).toFixed(2), un: +(t.unit || 0).toFixed(3), hit: (t.cTps || []).slice(0, t.cTpI || 0).map(z => z.p0 || z.p).concat(t.cTpHit || []), lab: t.legs.slice(t.filled || 0, (t.filled || 0) + 8).map(l => ({ p: +(+l.p).toFixed(4), q: +((l.units || 1) * (t.unit || 0)).toFixed(1) })) } : {}) }; }); } catch { status.trades = null; }
status.lastBar = lastBar; status.price = price; if (OFL) status.of = OFL.summary();
    // 2026-12-09 (Zsófi: „itt üzend meg, ha új kereskedés nyílik, zár, probléma van – az összes robotra és a paper trade-re”): a stratégia körei
    //  (ugyanazok, mint a papír K1-ben) – nyitás, DCA, zárás – Telegramon. Induláskor a már meglévőket csendben megjelöli (nincs régi-üzenet-áradat).
    NEWSARGS = [((sim.sb && sim.sb.trades) || []).filter(t => t.sub && t.fills && t.fills.length && t.fills[0].t >= cfg.start), price, (sim.sb && sim.sb.trades) || []];
    if (!(NOW && NOW.segs.some(x => x.fills.length))) try { tradeNews(...NEWSARGS); } catch (e) { log("figyelmeztetés", "értesítés: " + e.message); }
    const stale = Date.now() - (lastBar + 300000) > cfg.staleMs + 300000;   // lastBar = az utolsó LEZÁRT 5m gyertya (2026-12-05): egy gyertyányi csúszás belefér
    // 2026-12-07 (Zsófi: „Somáé érdekes lett” – 21:05:13 nyitott, 21:05:31 zárt egy shortot): ha már lezárult egy újabb gyertya, mint amiből a
    //  stratégia számolt (pl. induláskor a 20:55-ös a 21:00-ás helyett), a robot ebben a ciklusban nem ad új megbízást – a lemaradó adatból
    //  nyitott pozíciót a következő ciklus a friss gyertyával azonnal visszazárná (díj + csúszás). Csak a törlések mennek ki.
    const behind = Date.now() >= lastBar + 600000 + 3000;
    // szünetben csak a szünet előtt nyílt körök és az engedett (esés-alji long) típusok számítanak; a többi kört a robot nem nyitja meg
    // 2026-12-09 (Zsófi: „a várakozást most tedd bele a robotba, amíg ezt megbeszéljük”): ESEMÉNY-SZÜNET – a megadott időablakban
    //  ÚJ kör nem nyílik (a már nyitottak a szabályaik szerint futnak tovább: TP, stop, DCA). Ma: FOMC (döntés 20:00, sajtótájékoztató 20:30).
    //  Az „eseménykereskedés” (az esemény körüli külön kereskedés) még nincs a robotban – mérés alatt.
    // (EV_PAUSE: modul-szinten, a gyors ág is látja)
    const evp = EV_PAUSE.find(e => Date.now() >= e.from && Date.now() < e.to); status.evPause = evp ? { ...evp } : null;
    if (evp && S.evLogged !== evp.from) { S.evLogged = evp.from; log("szünet", `esemény-szünet ${new Date(evp.to).toLocaleString("hu-HU", { timeZone: "Europe/Budapest" })}-ig: ${evp.why} – új kör nem nyílik, a nyitottak futnak`); }
    const keepEv = evp ? t => (t.fills[0] && t.fills[0].t < evp.from) || /Eseménykereskedés/.test(t.window || "") : null;   // az eseménykereskedés (v4.82) a szünetben is nyithat
    const keepP = S.paused ? t => (t.fills[0] && t.fills[0].t < (S.pausedAt || 0)) || PAUSE_OK.test(t.window || "") : null;
    // (2026-12-18, Zsófi: „Hiába írtam be a körlezárást.” – „Igen”) a „Kör zárása most” AZONNAL zár: amíg a stratégia a következő lezárt
    //  gyertyán le nem könyveli, a kör kimarad a kívánt állapotból – így a pozíció-igazítás most rögtön piaci áron zárja, és a TP/stop/DCA-ja törlődik
    // (v5.28, Zsófi 2026-12-24 19:01: „Azért zártam, mert nem tette ki a tpt.”) a „TP átállítása” AZONNAL kimegy: amíg a stratégia a következő lezárt gyertyán nem könyveli, a kör TP-je itt íródik át
    for (const m of (S.manualTp || []).filter(m => m.imm && !m.done && m.T >= lastBar + M5)) for (const t of sim.sb.trades) if (t.card && !t.lanc && t.state === "aktív" && t.open > 0 && t.dir === m.dir && t.fills && t.fills[0] && t.fills[0].t === m.t0) {
      t.cTps = [{ p: m.p, pct: 100 }]; t.cTpI = 0; t.cTp = m.p; t.cTpPart = 1; m.cid = idOf({ tid: t.id, kind: "T", px: m.p }); m.q = t.open; saveState(); }
    // (v5.29) önellenőrzés: a gyertyazárás után a kör TP-je tényleg a beírt szint-e; ha nem (és közben nem volt DCA), azonnal szól
    for (const m of (S.manualTp || []).filter(m => m.imm && !m.ell && m.T < lastBar + M5)) { m.ell = true; saveState(); const t = sim.sb.trades.find(t => t.card && t.state === "aktív" && t.open > 0 && t.dir === m.dir && t.fills && t.fills[0] && t.fills[0].t === m.t0);
      if (t && !(S.manualTp || []).some(x => x !== m && x.t0 === m.t0 && x.dir === m.dir && x.T > m.T) && !(m.q > 0 && t.open > m.q + 0.04) && Math.abs((t.cTp || 0) - m.p) > 0.0011) baj("⚠️ szezso – a beírt TP nem él", `${m.dir > 0 ? "long" : "short"}: ${m.p} helyett ${t.cTp ?? "nincs TP"}`, "tpell:" + m.T, "állítsd be újra, vagy zárd a kört a „Kör zárása most” gombbal"); }
    const mcNow = (S.manualClose || []).filter(m => m.imm && !m.lim && Date.now() - m.T < 900000);
    // részzárás (Zsófi 2026-12-29 02:12: „A robot 60 százalékát is”): a kör nyitva marad, csak a kért mennyiséggel kisebb; a stratégia a következő lezárt gyertyán könyveli, addig itt vonjuk le (egyszer)
    for (const m of mcNow) if (m.q > 0 && m.T >= lastBar + M5) for (const t of sim.sb.trades) if (!t.n8 && !t.hir && t.state === "aktív" && t.open > 0 && t.dir === m.dir && t.fills && t.fills[0] && t.fills[0].t === m.t0 && !(t.mcq || []).includes(m.T)) { t.mcq = [...(t.mcq || []), m.T]; t.open = Math.max(0, t.open - m.q); }
    const keepM = mcNow.some(m => !(m.q > 0)) ? t => !mcNow.some(m => !(m.q > 0) && m.dir === t.dir && t.fills && t.fills[0] && t.fills[0].t === m.t0) : null;
    const keeps = [keepEv, keepP, keepM].filter(Boolean);
    const want = desiredState(sim, { rkSplit: 0.5, noPend: !!(S.paused || S.halt), keep: keeps.length ? t => keeps.every(f => f(t)) : null }); status.actions = [];
    if (ONE) { const m = { pos: { long: 0, short: 0 }, orders: [] }; status.virtual = {};
      for (const v of [...VIRT, ...(CUSH ? [CUSH] : [])]) { const w = want[v]; if (!w) continue; m.pos.long += w.pos.long; m.pos.short += w.pos.short; m.orders.push(...w.orders); status.virtual[v] = { long: w.pos.long, short: w.pos.short, orders: w.orders.length }; }
      for (const k of Object.keys(want)) if (!VIRT.includes(k) && k !== CUSH) delete want[k]; for (const v of VIRT) delete want[v]; if (CUSH) delete want[CUSH]; want[ONE] = m; status.oneAccount = ONE; }
    if ((S.reszAr || []).length) { const uj = []; for (const sub of Object.keys(want)) uj.push(...reszLimit(want[sub], sim.sb.trades.filter(t => ONE || t.sub === sub), S.reszAr)); if (uj.length) { for (const [m, id] of uj) m.ids = [...(m.ids || []), id].slice(-20); saveState(); } }   // az azonosító a küldés ELŐTT mentődik
    for (const sub of ONE ? [ONE] : Object.keys(cfg.accounts)) {
      let d = want[sub] || { pos: { long: 0, short: 0 }, orders: [] };
      if (cfg.mode === "dry" || !ex[sub]) { status.accounts[sub] = { want: d.pos, orders: d.orders.length, note: "száraz futás" }; status.actions.push({ sub, plan: d.orders.map(o => `${o.kind} ${o.side} ${o.px.toFixed(3)} × ${o.qty.toFixed(1)} – ${o.why}`) }); continue; }
      let tRead = Date.now(), act = null; const o = ex[sub];
      // (v5.33) a zárás óta teljesült saját limitek beszámítása (reconcile.mjs toltesUtan). Ha a méret változását a töltések nem magyarázzák (az OKX listája késhet), újraolvassuk;
      //  ha akkor sem, ezen az oldalon ebben a ciklusban semmi új nem megy ki (a kint lévő megbízások maradnak)
      const KIMAR = new Set(), IDEGEN = new Set(); if (kc || kcRun) act = await readActual(o, TRADE_ID); else { const B0 = lastBar + M5, P = (S.reo || {})[sub] || {}; let rows = null, hiba = null;
        for (let k = 0; k < 4; k++) { if (k) await new Promise(z => setTimeout(z, 600)); tRead = Date.now(); act = await readActual(o, TRADE_ID); rows = null; KIMAR.clear();
          const tol = Math.min(B0, ...["long", "short"].map(ps => (P[ps] && P[ps].tr) || B0)); try { rows = await barFills(o, tol); hiba = null; } catch (e) { hiba = e.message; }
          for (const ps of ["long", "short"]) { const p = P[ps]; if (!p || p.have == null) continue; if (!rows) { KIMAR.add(ps); continue; } if (!p.tr) continue;
            const df = rows.filter(f => f.posSide === ps && +f.ts >= p.tr && !/^szm/.test(f.clOrdId || "")).reduce((x, f) => x + ((f.side === "buy") === (ps === "long") ? 1 : -1) * +f.fillSz, 0);
            if (Math.abs((act.pos[ps] || 0) - p.have - df) > inst.lotSz / 2) KIMAR.add(ps);
            if (rows.some(f => f.posSide === ps && +f.ts >= p.tr && !/^sz/.test(f.clOrdId || "") && (f.side === "buy") !== (ps === "long"))) IDEGEN.add(ps); }
          if (!KIMAR.size && rows && !rows.some(f => +f.ts >= tRead - 300)) break; }
        if (RESZHIBA) for (const m of S.reszAr || []) KIMAR.add(m.dir > 0 ? "long" : "short");
        if (HIRHIBA) for (const k of S.hir.korok) KIMAR.add(k.v.d > 0 ? "long" : "short");
        if (hiba) log("figyelmeztetés", `${sub}: a zárás óta történt töltések lekérése: ${hiba}`);
        // egy beszámított töltést addig viszünk tovább (legfeljebb 60 percig), amíg a stratégia le nem könyveli – ha a gyertyákban nem látja, akkor se nyissa vissza / ne küldje újra
        //  (sig: TP-nél a kör kilépéseinek, belépőnél / DCA-nál a töltéseinek száma; ha változott, a stratégia ezt a fajtát már könyvelte). Ha a megbízás ára közben átíródott, a méret akkor is számít
        const sig = (tid, ki) => { const t = sim.sb.trades.find(t => t.id === +tid); return t ? String(((ki ? t.exits : t.fills) || []).length) : "E"; }, ID = new Map(d.orders.map(o => [idOf(o), o]));
        const viszi = ((S.toltViv || {})[sub] || []).filter(v => v.bar < B0 && Date.now() - v.t < 86400000 && sig(v.tid, v.ki) === v.sig && (ID.has(v.clOrdId) || (v.sig !== "E" && (d.pos[v.side] || 0) > 0)));
        for (const v of viszi) if (!v.szolt && Date.now() - v.t > 3600000) { v.szolt = 1; baj("⚠️ szezso – egy teljesült megbízást a stratégia 60 perce nem könyvel", `${sub}: ${v.side} ${v.ki ? "TP" : "belépő / DCA"} × ${+(+v.fillSz * inst.ctVal).toFixed(1)} HYPE a tőzsdén teljesült`, "toltviv:" + v.clOrdId, "a robot nem nyitja vissza és nem küldi újra; nézd meg a kört a Robot fülön"); }
        if (rows) { const uj = rows.filter(f => +f.ts >= B0), konyv = (tid, ki) => { const t = sim.sb.trades.find(t => t.id === +tid); return !!t && ((ki ? t.exits : t.fills) || []).some(e => e && e.t >= lastBar); }, X = toltesUtan(d, [...uj, ...viszi], inst, konyv); d = X.d; const kesz = [...viszi];
          for (const z of X.volt) { const id = z.id || idOf(z.o), ezek = c => c === id || X.uton.get(c) === id, vv = viszi.some(v => ezek(v.clOrdId)); log(vv ? "figyelmeztetés" : "töltés számolás közben", `${sub}: ${z.o.side} ${z.o.reduce ? "TP" : "belépő / DCA"} ${z.o.px} × ${+z.q.toFixed(1)} HYPE ${vv ? "a tőzsdén már teljesült, a stratégia még nem könyvelte – nem nyitom vissza és nem küldöm újra" : "a gyertyazárás óta teljesült – beszámítva, nem megy ki újra"}`);
            const sz = uj.filter(f => ezek(f.clOrdId)).reduce((x, f) => x + +f.fillSz, 0); if (sz > 0) kesz.push({ clOrdId: id, fillSz: String(sz), tid: z.o.tid, ki: !!z.o.reduce, side: z.o.side, sig: sig(z.o.tid, z.o.reduce), viv: 1, t: Date.now(), bar: B0 }); }
          S.toltViv = { ...(S.toltViv || {}), [sub]: kesz }; saveState(); } }
      TT.read = Date.now();
      // (2026-12-21 17:41–17:43, Zsófi: „De bele kellene számítania.” · „Ezt a tőzsde a breakeven ár eltolásával mutatja.”) a pozíciók eddigi fundingja
      //  (OKX positions: fundingFee, oldalanként, a pozíció nyitása óta; − = fizetett) – a valódi átlagár ebből tolódik el (realAvgMap)
      try { for (const p of act.raw.pos || []) { const c = Math.abs(+p.pos || 0); if (!(c > 0)) continue; FUNDP[p.posSide] = { f: +p.fundingFee || 0, hype: c * inst.ctVal, cT: +p.cTime || 0, be: +p.bePx || null, t: Date.now() }; }
        for (const ps of ["long", "short"]) if (!(act.raw.pos || []).some(p => p.posSide === ps && Math.abs(+p.pos || 0) > 0)) delete FUNDP[ps]; } catch { }
      let BR = await BALP[sub]; if (!BR || BR instanceof Error) BR = await o.balance();
      const [bal] = BR, MC = [].concat(cfg.marginCcy || ["USDC", "USD"]);
      const eq = (bal.details || []).filter(d => MC.includes(d.ccy)).reduce((t, d) => t + (+d.eqUsd || +d.eq || 0), 0);
      guard(sub, eq);
      let acts = plan(d, act, inst, { price, cross: !!kc }); WANTG[sub] = new Map(d.orders.map(x => [idOf(x), x])); if (NY && NY.el && sub === n8Acc()) NY.kiad(d.orders, idOf, inst.ctVal);
      if (KIMAR.size) { const n0 = acts.length, regi = id => (act.orders.find(x => x.clOrdId === id) || act.algos.find(x => x.algoClOrdId === id) || {}).posSide; acts = acts.filter(a => !KIMAR.has(a.type.startsWith("cancel") ? regi(a.clOrdId || a.algoClOrdId) : a.posSide) || (a.type === "market" && a.reduceOnly && mcNow.length));
        if (acts.length < n0) log("figyelmeztetés", `${sub}: a ${[...KIMAR].join(", ")} méretének változását a töltések még nem magyarázzák – ezen az oldalon a következő ciklusig nem nyúlok semmihez`); }
      if (mcNow.length) for (const a of acts) if (a.type === "market" && a.reduceOnly && mcNow.some(m => (m.dir > 0 ? "long" : "short") === a.posSide)) a.why = `kézi zárás (Robot fül, azonnal) – ${a.why}`;
      // 2026-12-09 (Zsófi: „javítsd”): 12-08 07:50–07:55 a short stopja a TŐZSDÉN teljesült (a demó-szerződés ára elérte), a stratégia
      //  viszont a valós szerződés gyertyáin még nem látta – a robot 07:55-kor piaci áron újranyitotta, 08:00-kor újra zárta. Ezért: ha egy
      //  oldal pozíciója úgy csökkent, hogy mi nem küldtünk rá piaci csökkentést, és a stratégia kívánt mérete közben nem változott, akkor
      //  ezen az oldalon NEM nyitunk újra, amíg a stratégia kívánt mérete nem változik (legfeljebb 60 percig).
      // (v5.10) gyertya közbeni ciklus: a stratégia csak a zárásnál látja a közben történt töltést. Ha egy oldal pozíciója az utolsó ciklus óta változott,
      //  a kártya a zárásig vár, más gyertya közbeni ciklus (indítás, gomb) pedig ezen az oldalon nem nyit és nem igazít – eddig a gyertya közben teljesült DCA-t
      //  egy ilyen ciklus piaci áron visszaadta volna. A kézi körzárás és a vészleállító ettől független.
      const R0 = (S.reo || {})[sub] || {}, valt = ps => !R0[ps] || R0[ps].have == null || Math.abs((act.pos[ps] || 0) - R0[ps].have) > inst.lotSz / 2, kz = a => a.type === "market" && a.reduceOnly && /^kézi zárás/.test(a.why || "");
      const kozben = !kc && (kcRun || Date.now() - T0 > 45000); let kcWait = false;
      // (v5.12) gyertya közbeni töltés után is mehet a kártya, ha a könyvelt méretváltozás PONTOSAN annyi, amennyi a tőzsdén
      const ctK = q => Math.round(q / inst.ctVal / inst.lotSz) * inst.lotSz, elter = ps => valt(ps) && !(R0[ps] && R0[ps].have != null && Math.abs(((act.pos[ps] || 0) - R0[ps].have) - (ctK(d.pos[ps] || 0) - (R0[ps].want || 0))) < inst.lotSz / 2);
      const vivE = ((S.toltViv || {})[sub] || []).some(v => v.bar < T0 + 1 && Date.now() - v.t < 86400000 && (sg => sg === v.sig)((t => t ? String(((v.ki ? t.exits : t.fills) || []).length) : "E")(sim.sb.trades.find(t => t.id === +v.tid))));   // (v5.33) könyveletlen töltésnél az azonnali kártya a zárásig vár
      if (kc) { if (elter("long") || elter("short") || vivE) { kcWait = true; acts = []; KCM[kc] = (KCM[kc] || 0) + 1; KCFAIL[kc] = 0;
          if (KCM[kc] >= 3 && ((S.cardRun || {})[kc] || {}).vil) { S.cardQ = (S.cardQ || []).filter(x => x !== kc); saveState(); log("elemzés", "villám-kártya: a méret még nem egyezik – a könyvelés a gyertyazárásnál történik"); }
          else if (KCM[kc] >= 3) { if (S.cardAt) S.cardAt[kc] = T0 + 300001; cardQNorm(T0 + 300000); saveState(); log("elemzés", "azonnali kártya: a gyertya közbeni töltés nem egyeztethető pontosan – a kártya a gyertyazárás könyvelése után megy ki"); }
          else log("elemzés", `azonnali kártya: közben töltés volt, a méret még nem egyezik (${["long", "short"].filter(elter).map(ps => `${ps}: tőzsde ${act.pos[ps] || 0}, könyvelve ${ctK(d.pos[ps] || 0)}`).join(", ")}) – pár másodperc múlva újra`); }
        else acts = acts.filter(a => a.type !== "market"); }
      else if (kcRun) acts = acts.filter(a => kz(a) || (kcRun[1].v !== 2 && a.type.startsWith("cancel") && a.why === "már nem kell"));   // (v5.12) újraindítás / gomb a gyertya közben: a kint lévő limitek a zárásig változatlanok (eddig levette a régit, de az újat nem tette ki)
      else if (kozben) { const v = ["long", "short"].filter(ps => R0[ps] && R0[ps].have != null && valt(ps)); if (v.length) { const n0 = acts.length;
          const old = id => (act.orders.find(x => x.clOrdId === id) || act.algos.find(x => x.algoClOrdId === id) || {}).posSide;
          acts = acts.filter(a => kz(a) || !v.includes(a.type.startsWith("cancel") ? old(a.clOrdId || a.algoClOrdId) : a.posSide));   // (v5.12) a törlés is várjon: eddig a TP-t levette, és csak a záráskor tette vissza
          if (acts.length < n0) log("figyelmeztetés", `${sub}: a gyertya közben töltés volt (${v.join(", ")}) – ezen az oldalon a következő gyertyazárásig nincs igazítás`); } }
      if (!kc && !kcRun) { S.reo = S.reo || {}; const R = S.reo[sub] = S.reo[sub] || {}; const ctOf = q => Math.round(q / inst.ctVal / inst.lotSz) * inst.lotSz;
        for (const side of ["long", "short"]) { const w = ctOf(d.pos[side] || 0), h = act.pos[side] || 0, P = R[side] || {};
          if (P.hold && (P.hold.kezi ? w === 0 || h >= w : w !== P.hold.want || Date.now() - P.hold.t > 3600000)) { log("figyelmeztetés", `${sub}: ${side} újranyitási tilalom vége (${P.hold.kezi || w !== P.hold.want ? "a stratégia módosított" : "60 perc"})`); P.hold = null; }
          if (!P.hold && P.have != null && h < P.have - 1e-9 && (w === P.want || IDEGEN.has(side)) && w > h) { P.hold = { want: w, t: Date.now(), ...(IDEGEN.has(side) ? { kezi: 1 } : {}) }; if (P.hold.kezi) baj("✋ szezso – kézi zárás az OKX-en", `${sub}: a ${side} pozíció ${+(P.have * inst.ctVal).toFixed(1)} → ${+(h * inst.ctVal).toFixed(1)} HYPE, nem a robot zárta`, "okxzar:" + side + ":" + tRead, "a robot piaci áron nem nyitja vissza; ha a kört végleg lezártnak szánod, nyomd meg a „Kör zárása most” gombot is, különben a DCA-k kint maradnak"); log("figyelmeztetés", `${sub}: a ${side} pozíció a tőzsdén csökkent (${P.have} → ${h} kontraktus, stop/TP) – a stratégia még nem látja, ezért nem nyitom újra, amíg nem módosít`); }
          if (P.hold) acts = acts.filter(a => !(a.type === "market" && !a.reduceOnly && a.posSide === side) && !(P.hold.kezi && !(h > 0) && a.type === "limit" && a.reduceOnly && a.posSide === side));   // (v5.33) kézi OKX-zárás után a TP-t sem teszi ki üres pozícióra
          if (!(kozben && P.have != null && valt(side))) R[side] = { ...P, have: h, want: w, tr: tRead }; } }
      const kezi = a => a.type === "market" && a.reduceOnly && /^kézi zárás/.test(a.why || "");   // a „Kör zárása most” vészleállítva / lemaradva is lefut
      if (S.halt) acts = acts.filter(a => a.type.startsWith("cancel") || kezi(a)).concat(act.orders.filter(x => (x.clOrdId || "").startsWith("sz")).map(x => ({ type: "cancel", clOrdId: x.clOrdId, why: "vészleállító" })));
      if (stale) { acts = acts.filter(a => a.type.startsWith("cancel")); log("figyelmeztetés", `${sub}: elavult adat – új megbízás nem megy ki`); }
      else if (behind) { const n0 = acts.length; acts = acts.filter(a => a.type.startsWith("cancel") || kezi(a)); if (acts.length < n0) log("figyelmeztetés", `${sub}: a stratégia egy gyertyával lemaradt (${new Date(lastBar).toLocaleTimeString("hu-HU")}) – új megbízás csak a következő ciklusban`); }
      // 2026-12-08 (Zsófi: „miért nem teljesült a limit?” – „tégy így”): ha a robot piaci áron zár/csökkent (pozíció-igazítás), mert a stratégia
      //  szerint a TP / stop már teljesült, a naplóba kerül a valós és a demó-szerződés legalacsonyabb/legmagasabb ára az elmúlt 30 percben,
      //  és a még nyitott limitek ára – így kimutatható, hogy a limit miért nem teljesült (pl. a demó-könyvben nem kereskedtek ott)
      const redM = acts.filter(a => a.type === "market" && a.reduceOnly);
      if (redM.length) { try {
        const lim = act.orders.filter(x => (x.clOrdId || "").startsWith("sz") && redM.some(m => m.posSide === x.posSide)).map(x => `${x.side || ""} ${x.px}`).join(", ") || "nincs";
        const since = Date.now() - 30 * 60000, rng = rows => { const r = rows.filter(z => +z[0] >= since); return r.length ? `${Math.min(...r.map(z => +z[3]))} – ${Math.max(...r.map(z => +z[2]))}` : "?"; };
        const real = await (await fetch(`${REST}/api/v5/market/candles?instId=${encodeURIComponent(cfg.instId)}&bar=1m&limit=40`)).json();
        const dm = demo && TRADE_ID !== cfg.instId ? await o.req("GET", `/api/v5/market/candles?instId=${encodeURIComponent(TRADE_ID)}&bar=1m&limit=40`) : null;
        log("teljesülés-ellenőrzés", `${sub}: piaci igazítás (${redM.map(m => `${m.posSide} ${m.sz}`).join(", ")}); a nyitott limitek: ${lim}; az elmúlt 30 perc ára – valós szerződés: ${rng(real.data || [])}${dm ? `, demó-szerződés: ${rng(Array.isArray(dm) ? dm : dm.data || [])}` : ""}`); }
        catch (e) { log("figyelmeztetés", "teljesülés-ellenőrzés: " + e.message); } }
      const TAB = (() => {
        const M = new Map(); for (const x of act.orders) { const ar = String(Math.round(x.px * 1000)), cid = String(x.clOrdId || ""), m = cid.endsWith(ar) && cid.slice(0, -ar.length).match(/^sz(\d+)(?:L(\d+)|T)$/); if (m) M.set(x.clOrdId, { id: x.clOrdId, kind: m[2] != null ? "L" : "T", dir: x.posSide === "long" ? 1 : -1, kor: KOR0.get(+m[1]) ?? null, ck: CK0.get(+m[1]) ?? null, k: m[2] != null ? +m[2] : null, p: x.px, q: +(x.sz * inst.ctVal).toFixed(4) }); }
        for (const x of d.orders) if (!x.stop) { const E = /^nyh:/.test(String(x.tid)) && x.kind === "L0", L = !E && /^L\d+$/.test(x.kind); M.set(idOf(x), { id: idOf(x), kind: E ? "E" : L ? "L" : x.kind === "P" ? "P" : "T", dir: x.side === "long" ? 1 : -1, kor: E ? null : KOR1.get(+x.tid) ?? null, ck: x.key || (E ? null : CK1.get(+x.tid) ?? null), k: L ? +x.kind.slice(1) : null, p: +fmt(x.px, inst.tickSz), q: x.qty }); }
        const cel = new Set(d.orders.filter(x => !x.stop).map(idOf)), L = [...M.values()]; return { orders: L.filter(x => cel.has(x.id)), old: L.filter(x => !cel.has(x.id)) }; })();   // orders: ami kint marad / kimegy, old: amit most cserélünk le
      if (!kc && !kcRun) { S.ordTab = [...(S.ordTab || []).filter(x => x.t > T0 - 3 * M5), { t: tRead, o: [...TAB.orders, ...TAB.old] }]; saveState(); }
      if (kc && !kcWait && !stale && !behind && !S.halt) {   // a megbízások ELŐTT mentjük, mi volt és mi lesz kint – így újraindulás után is elszámolható
        S.cardRun = { ...(S.cardRun || {}), [kc]: (r => ({ v: 2, ...(r && r.vil ? { vil: 1 } : {}), bar: T0, t: r ? r.t : tRead, sub, orders: [...TAB.orders, ...((r && r.orders) || []).filter(x => !TAB.orders.some(y => y.id === x.id))], old: (r && r.old) || TAB.old }))((S.cardRun || {})[kc]) }; S.cardQ = (S.cardQ || []).filter(x => x !== kc); saveState(); kcOk = true; }
      const res = await execute(o, TRADE_ID, acts, inst); TT.sent = Date.now();
      // (v5.12) a csere közben (kb. 1 mp) még teljesült egy RÉGI limit? Akkor ugyanaz a kártya rögtön újra lefut, már ezzel a töltéssel számolva
      if (kcOk) try { const n = X => X.pre.length + liveRuns(T0).slice(0, -1).reduce((a, _, i) => a + (X.runs[i] || []).length, 0), X = segFills(await barFills(o, T0), T0);
        if (n(X) > n(SF) && KCREN < 3) { KCREN++; KCRE = { id: kc, bar: T0 }; log("elemzés", "azonnali kártya: a csere közben egy régi limit teljesült – a kártya rögtön újra lefut"); } else KCREN = 0; } catch (e) { log("figyelmeztetés", e.message); }
      if (kcOk) { const jo = res.filter(r => r.ok && r.type === "limit"), rossz = res.filter(r => !r.ok), mp = ((Date.now() - (S.elemzesCAt || t0)) / 1000).toFixed(0);
        log("elemzés", `azonnali kártya kint: ${jo.length} új limit, ${res.filter(r => r.ok && r.type === "cancel").length} törölve${rossz.length ? `, ${rossz.length} elutasítva` : ""} – ${mp} mp-cel az átvétel után`);
        notify("⚡ szezso – a kártya kint van a tőzsdén", `${mp} mp-cel az átvétel után\n${jo.map(r => `${r.reduceOnly ? "TP" : r.side === "buy" ? "vétel" : "eladás"} ${hu(+r.px, 3)} × ${hu(r.sz * inst.ctVal, 1)} HYPE`).join("\n") || "nem változott limit"}${rossz.length ? `\n${rossz.length} megbízást az OKX elutasított (napló)` : ""}`, "kc:" + kc); }
      { const f = x => ((x - TT.turn) / 1000).toFixed(1), mk = res.filter(r => r.type === "market" && r.ok).length;
        status.timing = { indul: f(TT.start), strategia: f(TT.sim), okxOlvasas: f(TT.read), megbizas: f(TT.sent), adatMs: MS && MS.load, szamolMs: MS && MS.calc };
        if (mk) log("időzítés", `${sub}: gyertyazárás után – indulás +${f(TT.start)} mp, stratégia kész +${f(TT.sim)} mp (adat ${MS && MS.load} ms, számolás ${MS && MS.calc} ms), OKX-olvasás +${f(TT.read)} mp, piaci megbízás kint +${f(TT.sent)} mp`); }
      try { await scanFlows(sub, o, MC); } catch (e) { log("figyelmeztetés", "pénzmozgás-figyelés: " + e.message); }   // (2026-12-18) a megbízások UTÁN – a következő ciklus méretezéséhez kell, a mostanihoz nem
      for (const r of res) if (r.mkId) MKTREF[r.mkId] = { px: price, why: r.why };
      { const cur = act.algos.map(x => ({ px: +x.px, posSide: x.posSide, side: x.side })).concat(res.filter(r => r.ok && r.type === "stop").map(r => ({ px: +r.px, posSide: r.posSide, side: r.side })));
        STOPREF[sub] = (STOPREF[sub] || []).slice(-10).concat(cur).slice(-20); }   // az előző ciklus stopjai is (a stop két ciklus között teljesül)
      await logFills(sub, o);
      await logBills(sub, o);
      { const R = (S.reo || {})[sub]; if (R) for (const a of acts) if (a.type === "market" && R[a.posSide]) R[a.posSide].have += (a.reduceOnly ? -1 : 1) * a.sz; }   // a saját piaci megbízásunk utáni VÁRT méret – a következő ciklus csak az ettől való csökkenést tekinti tőzsdei zárásnak
      for (const r of res) log(r.ok ? "megbízás" : "elutasítva", `${sub}: ${r.type} ${r.side || ""} ${r.posSide || ""} ${r.px || ""} × ${r.sz || ""} – ${r.why}${r.ok ? "" : " – " + r.err}`);
      // (2026-12-19, Zsófi 21:56: „Itt nem jelez”) a kitett FÜGGŐ belépő-limitről (pl. Nyílhegy) is szól Telegramon – eddig csak a töltésről
      for (const r of res) if (r.ok && r.type === "limit" && /függő limit/.test(r.why || "")) notify(`📌 LIMIT KITÉVE – ${String(r.why).split(" – ")[0]}`, `számla: ${sub}\n${r.posSide === "short" ? "eladás (short)" : "vétel (long)"} ${hu(+r.px, 3)}-on, ${r.sz} kontraktus\n${r.why}\n(még nincs töltés – ha az ár odaér, a BELÉPÉS üzenet jön)`, "lim:" + (r.why || "").split(" – ")[0] + ":" + (+r.px).toFixed(2));
      const bad = res.filter(r => !r.ok && !r.varj && !(r.type === "cancel" && /514\d\d|filled|does not exist/i.test(r.err || ""))).length; rejects = bad ? rejects + bad : 0;
      if (rejects >= 6 && !S.paused) { S.paused = true; S.pausedAt = Date.now(); saveState(); baj("⏸ szezso – SZÜNET: ismétlődő OKX-elutasítás", "6 elutasított megbízás egymás után", null, "nézd meg a naplóban az elutasítás okát (margin, kulcsjog, minimális méret); utána Folytatás (PIN)"); }
      const sw = safeWithdraw(eq, act, price, inst.ctVal);
      // ha (pl. egy kivét után) a mostani pozíciók egy összeomlást már nem vészelnének át a tőke 90 %-án belül: egyszer jelez
      const over = sw && sw.crashLoss > EQF * eq; if (over && !S.wdWarn?.[sub]) { S.wdWarn = { ...(S.wdWarn || {}), [sub]: true }; saveState();
        baj("⚠️ szezso – túl kevés tőke a pozíciókhoz", `${sub}: a nyitott pozíciók és DCA-k a stresszáron ~${Math.round(sw.crashLoss)} $-t veszítenének (összeomlás: ${Math.round(sw.lossL)} $, kilövés: ${Math.round(sw.lossS)} $ – a rosszabb számít), a határ ${Math.round(EQF * eq)} $ (a tőke ${Math.round(EQF * 100)} %-a, tőke ${Math.round(eq)} $)`, null, "ne vegyél ki többet, vagy tegyél vissza tőkét – ez csak figyelmeztetés, a kereskedést nem állítja le"); }
      else if (!over && S.wdWarn?.[sub]) { S.wdWarn[sub] = false; saveState(); }
      let pnl = null;
      try { const after = await readActual(o, TRADE_ID), base = pnlOf(sub, after, d);   // a megbízások UTÁNI állapot
        const hist = await closedSince(sub, o, base.since);
        pnl = pnlSummary({ pos: after.raw.pos, hist, ctVal: inst.ctVal, price, since: base.since, eq, eq0: base.eq0, flowsNet: base.flowsNet, orders: base.orders });
        if (!S.pnl0[PNL_KEY][sub]) { S.pnl0[PNL_KEY][sub] = { t: Date.now(), eq: eq - pnl.upl - pnl.realized }; saveState();   // a már nyitott pozíció eredménye nélkül
          log("eredmény", `${sub}: eredmény-követés indul – kezdő tőke ${(eq - pnl.upl - pnl.realized).toFixed(2)} $`); pnl.eq0 = S.pnl0[PNL_KEY][sub].eq; pnl.change = eq - pnl.eq0; }
        // (2026-12-11, Zsófi: „huszonvalamennyit ír ma realizáltra”) a mai realizált az egyenleg (tőke − lebegő) változása magyar éjfél óta,
        //  a be- és kifizetés nélkül – díjjal, fundinggal, a részzárásokkal és a nyitott kör belépési díjával együtt (mint a Papír fül egyenlege)
        try { const H = (S.eqHist && S.eqHist[sub]) || [], d0 = dayStartBudapest(), h0 = H.find(x => x.t === d0);
          if (h0) { const fl = (S.flows || []).filter(f => f.t >= d0).reduce((x, f) => x + (f.to === sub ? f.amt : 0) - (f.from === sub ? f.amt : 0), 0);
            pnl.dayReal = +(eq - pnl.upl - (h0.eq - (h0.upl || 0)) - fl).toFixed(2); pnl.dayFrom = d0;
            pnl.dayEq = +(eq - h0.eq - fl).toFixed(2); pnl.dayUpl = +(pnl.upl - (h0.upl || 0)).toFixed(2); } } catch { /* nincs éjféli pont: marad a régi */ }
        pnl.histErr = histErr[sub] || null;
        // 2026-12-07 (Zsófi: „kiírnád ezt a papíron követhetőre?”): a TELJES eredmény a robot első mérési szakaszának kezdete óta – szabályváltáskor
        //  új szakasz indul, de ez a szám nem ugrik: tőke most − az első szakasz kezdőtőkéje − a közben be/kivett pénz; realizált = ez − a mostani lebegő
        // egy számla módban a teljes eredmény a két (régi, valós) számla első kezdőtőkéjének ÖSSZEGÉHEZ mér, és csak a kívülről jött/kivett pénzt
        //  vonja le (a számlák közti átvezetés nem pénzmozgás)
        if (ONE && sub === ONE) { const archA = (S.pnlArch || []).filter(x => x.key === PNL_KEY && x.p0), firstOf = v => { for (const x of archA) if (x.p0[v]) return x.p0[v]; return S.pnl0[PNL_KEY][v] || null; };
          const fs0 = VIRT.map(firstOf).filter(Boolean); if (fs0.length) { const t0f = Math.min(...fs0.map(f => f.t)), e0f = fs0.reduce((x, f) => x + f.eq, 0);
            const flx = S.flows.filter(f => f.t >= t0f && !(VIRT.includes(f.from) && VIRT.includes(f.to))).reduce((x, f) => x + (VIRT.includes(f.to) ? f.amt : VIRT.includes(f.from) ? -f.amt : 0), 0);
            pnl.first = { t: t0f, eq0: e0f, flows: flx, change: eq - e0f - flx, realized: eq - e0f - flx - pnl.upl, periods: archA.length + 1, periodT: S.pnl0[PNL_KEY][sub] ? S.pnl0[PNL_KEY][sub].t : null, one: true }; } }
        else         { const arch = (S.pnlArch || []).filter(x => x.key === PNL_KEY && x.p0 && x.p0[sub]), f0 = arch.length ? arch[0].p0[sub] : S.pnl0[PNL_KEY][sub];
          if (f0) { const fl = S.flows.filter(f => f.t >= f0.t).reduce((x, f) => x + (f.to === sub ? f.amt : f.from === sub ? -f.amt : 0), 0);
            pnl.first = { t: f0.t, eq0: f0.eq, flows: fl, change: eq - f0.eq - fl, realized: eq - f0.eq - fl - pnl.upl, periods: arch.length + 1, periodT: S.pnl0[PNL_KEY][sub] ? S.pnl0[PNL_KEY][sub].t : null }; } }
      } catch (e) { log("figyelmeztetés", `${sub}: eredmény-összesítő – ${e.message}`); }
      status.accounts[sub] = { eq, peak: S.peak[sub], want: d.pos, have: act.pos, haveHype: { long: act.pos.long * inst.ctVal, short: act.pos.short * inst.ctVal }, ctVal: inst.ctVal,
        orders: act.orders.length, algos: act.algos.length, acts: res.length, safeWd: sw && sw.safe, crashLoss: sw && sw.crashLoss, pnl, imr: (act.raw.pos || []).reduce((x, q) => x + (+q.imr || +q.margin || 0), 0) };
      // óránkénti tőke-előzmény (Egyenlegtörténet): az utolsó 60 nap
      { S.eqHist = S.eqHist || {}; const H = S.eqHist[sub] = S.eqHist[sub] || [], hr = Date.now() - Date.now() % 3600000; if (!H.length || H[H.length - 1].t < hr) { H.push({ t: hr, eq: +eq.toFixed(2), upl: +((pnl && pnl.upl) || 0).toFixed(2) }); if (H.length > 1440) H.splice(0, H.length - 1440); saveState(); }
        status.accounts[sub].eqHist = H.slice(-720); }
    }
    // „miért nincs belépő” (csak kijelzés): ha egyik számla sem kér pozíciót és megbízást, a legközelebbi jelek és a hiányzó feltételek;
    //  a naplóba 15 percenként egyszer (új 15m gyertyánál), a Robot fülön minden ciklusban frissül
    const idle = Object.values(want).every(d => !d.orders.length && !d.pos.long && !d.pos.short);
    try { status.why = idle ? whyNot(DATA_DIR) : null; } catch (e) { status.why = null; }
    if (status.why && status.why.t !== lastWhyT) { lastWhyT = status.why.t; log("nincs belépő", status.why.text); }
    // 2026-12-08 (Zsófi: „a robot maga figyelmeztessen”): riasztások – Telegramon (ha be van állítva) és a naplóban, ugyanaz legfeljebb óránként
    for (const [sub, x] of Object.entries(status.accounts)) { if (!x || !x.pnl || !(x.eq > 0)) continue;
      const fl = -Math.min(0, x.pnl.upl || 0) / x.eq;
      if (fl >= 0.4) baj(fl >= 0.55 ? "🔴 szezso – RIASZTÁS: nagy lebegő mínusz" : "⚠️ szezso – lebegő mínusz", `${sub}: a lebegő mínusz a tőke ${Math.round(fl * 100)} %-a (határ: 65 %) – ár ${price}`, "upl:" + sub + ":" + (fl >= 0.55 ? 2 : 1), fl >= 0.55 ? "a krach-keret (60 %) védi a számlát; ha a padlóhoz (35 %) közelít vagy likvidációs ár közel van, Vészleállító, és szólj" : "nem kell beavatkozni – a stratégia ezt a mélységet kibírja; figyeld a 55 %-ot");
      // v4.95 (Zsófi tőketerve, 2026-12-15): a méretezés az induló tőke 23/12-szerese – ha a likvidációs ár 15 %-on belül van, jöhet az első löket
      //  (a config.json „loket” mezője: az összeg USDC-ben; ha nincs megadva, csak a távolságot írja); 25 %-nál előzetes figyelmeztetés
      { const ld = (x.pnl.open || []).filter(o => o.liqPx > 0 && o.markPx > 0).map(o => Math.abs(o.markPx - o.liqPx) / o.markPx);
        if (ld.length) { const m = Math.min(...ld), amt = cfg.loket ? `${Math.round(cfg.loket).toLocaleString("hu-HU")} USDC` : "a tőketerv szerinti első löketet";
          if (m < 0.15 && ex[sub] && ex[sub].f2t && !S.loketDone) {   // automatikus átvezetés Fundingból Tradingbe – egyszer
            try { const [fb] = await ex[sub].fundingBal(LOKET_CCY), av = +((fb && fb.availBal) || 0), q = Math.floor(Math.min(+cfg.loket, av) * 100) / 100;
              if (q >= 1) { await ex[sub].fundToTrade(LOKET_CCY, q); S.loketDone = { t: Date.now(), amt: q, dist: m, price }; saveState();
                log("tőkeinjekció", `${sub}: ${q} ${LOKET_CCY} átvezetve Funding → Trading (a likvidáció ${Math.round(m * 1000) / 10} %-ra volt, ár ${price})`);
                notify("💰 szezso – TŐKEINJEKCIÓ MEGTÖRTÉNT", `${sub}: a robot ${q} ${LOKET_CCY}-t átvezetett a Funding részből a cross számlára (a likvidáció ${Math.round(m * 1000) / 10} %-ra volt, ár ${price}). Befizetésként könyveli, a méret nem nő.`, "loketok"); }
              else baj("💰 szezso – TŐKEINJEKCIÓ KELL", `${sub}: a likvidáció ${Math.round(m * 1000) / 10} %-ra van, de a Funding részben nincs elég ${LOKET_CCY} (${av})`, "loket:" + sub + ":nincs", `tedd át ${amt} a robot cross számlájára most`); }
            catch (e) { baj("💰 szezso – TŐKEINJEKCIÓ KELL", `${sub}: az automatikus átvezetés nem sikerült (${e.message})`, "loket:" + sub + ":hiba", `tedd át ${amt} a robot cross számlájára kézzel, most`); } }
          else if (m < 0.15) baj("💰 szezso – TŐKEINJEKCIÓ KELL", `${sub}: a likvidációs ár ${Math.round(m * 1000) / 10} %-ra van (határ: 15 %) – ár ${price}`, "loket:" + sub + ":2", S.loketDone ? `a robot már átvezette a löketet (${S.loketDone.amt}) – ha még kell, a tartalékról te döntesz` : `tedd át ${amt} a robot cross számlájára (az alszámláról USDC-ben)`);
          else if (m < 0.25) baj("⚠️ szezso – közeledik a tőkeinjekció", `${sub}: a likvidációs ár ${Math.round(m * 1000) / 10} %-ra van (15 %-nál kell a löket) – ár ${price}`, "loket:" + sub + ":1", `készítsd elő ${amt} átvezetését`); } }
      for (const c of x.pnl.closed || []) if (c.liq && !S.liqSeen?.[c.id || c.t]) { S.liqSeen = S.liqSeen || {}; S.liqSeen[c.id || c.t] = 1; baj("🔴 szezso – LIKVIDÁLÁS", `${sub}: ${c.side} ${c.hype} HYPE likvidálva @ ${c.closePx}`, null, "azonnal: Vészleállító a Robot fülön, nézd meg az OKX-számlát, és szólj – a stratégia szerint ez nem fordulhatna elő"); saveState(); }
      const dW = Math.abs((x.want?.long || 0) - (x.haveHype?.long || 0)) + Math.abs((x.want?.short || 0) - (x.haveHype?.short || 0));
      // 2026-12-09: 1 kontraktus (0,1 HYPE) kerekítési különbség és a 2 %-os igazítási tűrés nem eltérés (óránként jött a 360,6 vs 360,7 figyelmeztetés)
      const tolW = Math.max(inst.ctVal * inst.lotSz + 1e-6, 0.02 * Math.max((x.want?.long || 0) + (x.want?.short || 0), (x.haveHype?.long || 0) + (x.haveHype?.short || 0)));
      MISM[sub] = dW > tolW ? (MISM[sub] || 0) + 1 : 0;
      if (MISM[sub] >= 3) baj("⚠️ szezso – eltérés", `${sub}: a kívánt és a valós pozíció 3 ciklus óta eltér (kívánt L ${x.want?.long ?? 0} / S ${x.want?.short ?? 0}, valós L ${x.haveHype?.long ?? 0} / S ${x.haveHype?.short ?? 0})`, "mism:" + sub, "a robot magától igazít; ha 1 óra múlva is fennáll, nézd meg az OKX-en (kézi kötés, részteljesülés vagy kerekítés)"); }
    if (S.halt) baj("🛑 szezso – VÉSZLEÁLLÍTÁS", "a robot vészleállított állapotban van (új megbízás nem megy ki)", "halt", "ha szándékos volt, rendben; ha nem, a Robot fülön Folytatás (PIN)");
    // (2026-12-10, Zsófi: „pont az adatokat nem tartalmazza”) induláskor, az első teljes ciklus után: az állapot adatokkal
    if (tg && !STARTMSG && Object.keys(status.accounts || {}).length) { STARTMSG = true;
      const acc = Object.entries(status.accounts).map(([k, x]) => `${k} ${hu(x.eq, 0)} $${x.peak ? ` (csúcs ${hu(x.peak, 0)} $)` : ""}`).join(" · ");
      const RA = (() => { try { return realAvgMap(); } catch { return {}; } })(), rv = t => { const x = Object.entries(RA).find(([k]) => k.split("|")[1] == String(t.dir) && k.split("|")[2] == String(t.t0)); return x ? x[1].a : null; };   // (2026-12-18) a valódi átlag is
      const tr = (status.trades || []).filter(t => t.open > 0).map(t => `• ${/\b(long|short)\b/i.test(t.w) ? t.w : t.w + " " + sideHu(t.dir)}: stratégia belépője ${hu(t.p0, 3)} · ${hu(t.open, 1)} HYPE · stratégia átlaga ${hu(t.avg, 3)}${rv(t) ? ` · valódi (OKX) átlag ${hu(rv(t), 3)}` : ""} · TP1 ${hu(t.tp, 3)} · következő DCA ${t.next ? hu(t.next.p, 3) + " · " + hu(t.next.q, 1) + " HYPE" : "nincs"}`);
      const tot = Object.values(status.accounts).reduce((a, x) => a + ((x.pnl && x.pnl.upl) || 0), 0);
      tg.send(`🤖 szezso robot elindult – ${cfg.mode === "demo" ? "demó" : cfg.mode}, szabályok v${RULES.v}\ntőke: ${acc}\nár: ${hu(price, 3)}\nnyitott körök: ${tr.length ? "\n" + tr.join("\n") : "nincs"}\nösszes lebegő (OKX): ${hu(tot, 0)} $\nvárakozó belépők: ${NEXTIN.length ? NEXTIN.join("; ") : "most nincs kint"}`).catch(e => log("figyelmeztetés", "Telegram: " + e.message)); }
    // napi életjel reggel 8-kor (budapesti idő): ha ez elmarad, a robot vagy a gép leállt
    { const bp = new Date(new Date().toLocaleString("en-US", { timeZone: "Europe/Budapest" })), day = bp.toISOString().slice(0, 10);
      if (bp.getHours() >= 8 && S.dailyDay !== day) { S.dailyDay = day; saveState();
        const A = Object.entries(status.accounts).filter(([, x]) => x && x.pnl && x.pnl.first), ch = A.reduce((y, [, x]) => y + x.pnl.first.change, 0);
        const pos = Object.entries(status.accounts).map(([sub, x]) => x && x.haveHype ? `${sub}: ${x.haveHype.long ? "L " + x.haveHype.long : ""}${x.haveHype.short ? " S " + x.haveHype.short : ""}`.trim() : "").filter(z => z && !/: $/.test(z)).join(", ") || "nincs pozíció";
        notify("szezso – napi jelentés", `él, ${cfg.mode === "demo" ? "demó" : cfg.mode}, v${RULES.v}, hibák: ${status.errors}; ár ${price}; ${A.length ? `összesen ${ch >= 0 ? "+" : ""}${ch.toFixed(0)} $ az indulás óta; ` : ""}pozíciók: ${pos}`, "daily:" + day); } }
    stratAcc(sim, lastBar); dailyCmp(); if (!status.cmp && S.cmp) status.cmp = S.cmp.slice(-14);
    if (ONE) { status.oneBal = S.oneBal || null; status.oneSince = S.oneSince || null; }
    status.events = (S.events || []).slice(-150);
    status.manualClose = (S.manualClose || []).slice(-30);
    status.reszAr = (S.reszAr || []).filter(m => !m.le);
    status.cardLive = { at: S.cardAt || {}, run: S.cardRun || {}, q: S.cardQ || [], open: S.cardOpen || [] };
    tervKi();
    status.elemzes = { kartyak: [...(S.elemzes || []), ...cardsNow()].sort((a, b) => a.at - b.at).slice(-5), rajzok: (S.rajzok || []).length, at: S.elemzesAt || null, cAt: S.elemzesCAt || null, who: S.elemzesWho || null };   // (2026-12-11) a papír is átveszi a robot kézi zárásait
    { const d0 = dayStartBudapest(), B = S.bills || [], T = B.filter(b => b.t >= d0), sum = {};
      for (const b of T) { const k = b.type === 2 ? "kereskedés" : b.type === 8 ? "funding" : b.type === 1 || b.type === 6 ? "átvezetés" : b.tn; const z = sum[k] = sum[k] || { pnl: 0, fee: 0, chg: 0, n: 0 }; z.pnl += b.pnl; z.fee += b.fee; z.chg += b.chg; z.n++; }
      status.bills = B.slice(-150); status.billDay = { t: d0, sum };
      // (2026-12-11) a „Ma realizált” a számlakivonatból: az egyenleg-pillanatkép (eqHist) a demón néha ±10,31 $-ral ugrik (a kivonatban nincs ilyen tétel)
      // (2026-12-12, Zsófi: „a realizált mínusz azt jelenti, hogy annyi realizált veszteség lett ma?”) a stratégia szerinti mai realizált
      //  (a napi összevetés gyűjtőjéből) – összevont pozíciónál az OKX a zárást a KÖZÖS átlagárhoz méri, ezért a kettő eltérhet
      { const k = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Budapest" }).format(new Date()), A = (S.sAcc || {})[k];
        status.stratDay = A ? { sum: +A.sum.toFixed(2), full: A.first <= d0 + 600000 } : null; }
      if (B.length && (S.billFrom ?? B[0].t) <= d0) { const tot = Object.entries(sum).filter(([k]) => k !== "átvezetés").reduce((x, [, z]) => x + z.chg, 0);   // (2026-12-13) a be- és kifizetés (átvezetés) nem „realizált”
        for (const a of Object.values(status.accounts || {})) if (a && a.pnl) { a.pnl.dayReal = +tot.toFixed(2); a.pnl.dayFrom = d0; a.pnl.daySrc = "kivonat"; } } }
    status.flows = S.flows.slice(-12).map((f, k, A) => ({ ...f, idx: S.flows.length - A.length + k }));
    // (2026-12-23, Zsófi: „írja ki és riasszon” · „mindegyik harmonikus fornát” · RSI-KDJ + forma + order flow = erős jelzés) harmonikus figyelő:
    //  minden lezárt 15 perces gyertya után, a megbízások kiküldése UTÁN; csak Telegram, a kereskedést nem érinti
    if (!kc) { const U = HARMU.splice(0); U.forEach(u => { let h = ""; try { if (u.j) h = harmHatas(u.j, status.trades); } catch (e) { /* a javaslat nélkül is kimegy */ } notify(u.t, u.s + h, u.k); }); }
    ERRN = 0; status.last = Date.now(); status.paused = S.paused; status.halt = S.halt; status.ms = Date.now() - t0;
    log("ciklus", `kész ${((Date.now() - t0) / 1000).toFixed(1)} mp alatt, ár ${price}, utolsó gyertya ${new Date(lastBar).toLocaleTimeString("hu-HU")}${MS ? ` · zárás után indult: ${((t0 % 300000) / 1000).toFixed(1)} mp · letöltés ${(MS.load / 1000).toFixed(1)} mp${MS.retry ? ` (${MS.retry}× újrakérve)` : ""} · számolás ${(MS.calc / 1000).toFixed(1)} mp` : ""}`);
  } catch (e) { status.errors++; ERRN++; log("hiba", e.stack || e.message); if (ERRN >= 3) baj("⚠️ szezso – ismétlődő hiba", `${ERRN} ciklus egymás után hibával ért véget: ${String(e.message).slice(0, 200)}`, "errn", "hálózati hibánál általában magától elmúlik; ha 15 perc után is tart, indítsd újra a robotot, és küldd el a naplót"); }
  finally { running = false; for (const k in DGAP) delete DGAP[k]; if (updWant && WATCHED) doUpdate(); else { pushDrive(); pullAnalysis(); pullCardsGh();
      if (kc && !kcOk && (S.cardQ || [])[0] === kc && (KCFAIL[kc] = (KCFAIL[kc] || 0) + 1) >= 3) { S.cardQ = S.cardQ.filter(x => x !== kc); saveState(); log("figyelmeztetés", "azonnali kártya: háromszor nem sikerült – a kártya a gyertyazárásos úton él tovább"); }
      if (!kc && Object.values(S.cardRun || {}).some(r => !r.done && r.bar + M5 <= T0)) setTimeout(() => cycle(), 10000);   // az elszámolás nem sikerült (hálózat): ebben a ciklusban nem ment ki megbízás, 10 mp múlva újra
      setTimeout(kcTry, kc ? 3000 : 200); } }
}

// állapot a Robot fülnek (csak a tableten belül: 127.0.0.1)
http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*"); res.setHeader("Access-Control-Allow-Private-Network", "true"); res.setHeader("Access-Control-Allow-Headers", "*");
  if (req.method === "OPTIONS") { res.end(); return; }
  // saját Robot-oldal (2026-12-04): https://…ts.net/ – ugyanarról a címről jön, mint az állapot, így a tablet Chrome-ja nem blokkolja
  //  (a github.io-s app → Tailscale-cím kérést a böngésző letiltja). Csak ez a két rögzített fájl megy kód nélkül; adat és gombok kóddal.
  const pk = req.url.replace(/\?.*$/, ""), pub = req.method === "GET" && ((Object.hasOwn(PUBLIC, pk) && PUBLIC[pk]) || modul(pk));
  if (pub) { res.setHeader("Content-Type", pub[1]); res.setHeader("Cache-Control", "no-store"); res.end(fs.readFileSync(pub[0])); return; }
  const tok = req.headers["x-szezso-token"] || new URL(req.url, "http://x").searchParams.get("t");
  if (tok !== cfg.token) { res.statusCode = 401; res.end(JSON.stringify({ msg: "Hiányzó vagy hibás hozzáférési kód." })); return; }
  req.url = req.url.replace(/\?.*$/, "");
  if (req.url.startsWith("/status")) { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ ...status, log: recent.slice(-80) })); return; }
  // gombok a Robot fülről: vészleállító és szünet PIN nélkül (biztonság felé), folytatás és mindent lezár csak PIN-nel
  if (req.method === "POST") { let body = ""; req.on("data", c => body += c); req.on("end", async () => { let j = {}; try { j = JSON.parse(body || "{}"); } catch {}
    // (2026-12-10, Zsófi) honnan jött a gombnyomás: Tailscale-felhasználó (ha a tailscale serve átadja), cím, eszköz (böngésző-azonosítóból)
    const ua = String(req.headers["user-agent"] || ""), dev = (ua.match(/\(([^)]*)\)/) || [, ua])[1].split(";").map(x => x.trim()).filter(x => x && !/^(Linux|U|wv|K|x64|Win64|KHTML.*)$/.test(x)).slice(0, 3).join(", ").slice(0, 70);
    const who = [req.headers["tailscale-user-login"] && `Tailscale: ${req.headers["tailscale-user-login"]}`, `cím ${String(req.headers["x-forwarded-for"] || req.socket.remoteAddress || "?").replace(/^::ffff:/, "")}`, dev && `eszköz: ${dev}`].filter(Boolean).join(" · ");
    const okPin = String(j.pin || "") === String(pin), r = (code, msg) => { res.statusCode = code; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ msg })); };
    if (req.url === "/stop") { S.halt = true; saveState(); log("vészleállító", `a Robot fülről – minden függő megbízás törlése, új nem nyílik (forrás: ${who})`); cycle(); return r(200, "Vészleállító bekapcsolva."); }
    if (req.url === "/pause") { S.paused = true; S.pausedAt = Date.now(); saveState(); status.paused = true; log("szünet", `a Robot fülről (forrás: ${who})`); pushDrive(); return r(200, "Szünet."); }
    // (2026-12-18, Zsófi: „Nem lehetne, hogy magától megkapja a robot a rajzot? És nem fél óra múlva?” – „Igen, automatikus küldés.”) az app minden
    //  rajzolás után magától küldi a HYPE-rajzokat – hozzáférési kóddal, PIN nélkül; csak a rajzlista cserélődik, más nem (kártya, pozíció, beállítás nem)
    if (req.url === "/drawings") { const dr = Array.isArray(j.drawings) ? j.drawings : null;
      // (2026-12-18 este) a kézi ecsetvonás (brush) 169 pontos is lehet – eddig 60 pont fölött az EGÉSZ küldés „Hibás rajzlista” lett; most 2000 a határ
      if (dr && !dr.length && (S.rajzok || []).length) { log("figyelmeztetés", `0 rajzos automatikus küldés elutasítva – a robotnál marad ${(S.rajzok || []).length} rajz (forrás: ${who})`); return r(409, ZERO_RAJZ); }
      if (keves(dr)) { log("figyelmeztetés", `automatikus rajzküldés elutasítva: csak ${dr.length} rajz jött, a robotnál ${(S.rajzok || []).length} van – a meglévők maradnak (forrás: ${who})`); return r(409, `Elutasítva: csak ${dr.length} rajz jött, a robotnál ${(S.rajzok || []).length} van – nem írom felül. Ha szándékos, a „Küldés a robotnak (PIN)” gombbal küldd.`); }
      if (!dr || dr.length > 500 || !dr.every(x => x && typeof x === "object" && !Array.isArray(x) && Array.isArray(x.pts) && x.pts.length <= 2000 && x.pts.every(q => q && Number.isFinite(q.t) && Number.isFinite(q.p)))) return r(400, "Hibás rajzlista.");
      const same = JSON.stringify(dr) === JSON.stringify(S.rajzok || []); S.rajzAuto = Date.now();
      if (!same) { S.rajzok = dr; S.elemzesAt = Date.now(); S.elemzesWho = `automatikus küldés az appból (${who})`; log("elemzés", `rajzok átvéve automatikusan az appból: ${dr.length} rajz – a következő ciklustól ezekkel számol (forrás: ${who})`); }
      saveState(); return r(200, same ? "A rajzok változatlanok." : `${dr.length} rajz átvéve.`); }
    if (!okPin) { log("figyelmeztetés", `hibás PIN a Robot fülről (${req.url}; forrás: ${who})`); return r(403, "Hibás PIN."); }
    if (req.url === "/update") {
      if (!WATCHED) return r(409, "A robot nem a figyelővel fut – zárd be az ablakát, és indítsd a start-robot.cmd-vel.");
      if (!status.update.available) { try { await checkUpdate(); } catch {} }   // (2026-12-19, Zsófi 21:58: „Még nincs fent a frissítés.”) a gomb előbb rögtön ellenőriz, nem vár a 15 perces körre
      if (!status.update.available) return r(200, "Nincs új verzió.");
      requestUpdate(`a Robot oldalról (PIN; forrás: ${who})`); return r(200, "Frissítés: a robot a mostani ciklus után újraindul az új verzióval (kb. 1 perc)."); }
    // be-/kifizetés kézi rögzítése (ha a kivonatból nem ismerte fel) és egy téves tétel törlése – PIN-nel
    if (req.url === "/flow") { const sub = String(j.acc || ""), amt = +j.amt; if (!cfg.accounts[sub]) return r(400, "Ismeretlen számla.");
      if (!isFinite(amt) || amt === 0) return r(400, "Az összeg nem lehet 0 (befizetés: pozitív, kivét: negatív)."); addFlow(sub, amt, "kézi"); log("pénzmozgás", `kézi rögzítés: ${sub} ${amt} $ (forrás: ${who})`); return r(200, "Rögzítve."); }
    if (req.url === "/flowdel") { const k = +j.idx, f = S.flows[k]; if (!f) return r(404, "Nincs ilyen tétel.");
      S.flows.splice(k, 1); const sub = f.to === "Külső" ? f.from : f.to, amt = f.to === "Külső" ? f.amt : -f.amt; if (S.peak[sub] != null) S.peak[sub] = Math.max(0, S.peak[sub] + amt);
      saveState(); eng.setFlows(engFlows()); log("pénzmozgás", `törölve: ${f.from} → ${f.to} ${f.amt} $ (${f.src}; forrás: ${who})`); return r(200, "Törölve."); }
    // (2026-12-10, Zsófi: „Építsd be.”) egy kör azonnali zárása (PIN): a stratégia is lezárja (nem nyitja újra), a robot piaci áron zár
    // (2026-12-29 12:49, Zsófi) a 8 jeles rendszer nyitott körének következő DCA-ja máshova (PIN): a régi limit lekerül, az új kimegy; méret, mélyebb DCA-k, TP-szabály marad
    if (req.url === "/dcaround") { const tr = (status.trades || []).find(x => x.id === +j.id && x.open > 0 && x.t0), p = +String(j.px ?? "").replace(",", "."); if (!tr) return r(404, "Nincs ilyen nyitott kör (lehet, hogy közben zárt)."); if (!(tr.id > N8ID)) return r(400, "Ez csak a 8 jeles rendszer körénél állítható.");
      if (running) return r(409, "Épp fut egy ciklus – próbáld pár másodperc múlva."); const regi = tr.next ? tr.next.p : null, b = n8Mod().dcaAthelyez({ t0: tr.t0, dir: tr.dir, p, price: +status.price }); if (b) { log("DCA áthelyezése", `elutasítva (${p}): ${b}`); return r(400, `Nem helyeztem át: ${b}. Semmi nem változott.`); }
      const sz = `${tr.w} ${tr.dir > 0 ? "long" : "short"} ${tr.open} HYPE: következő DCA ${regi ?? "–"} → ${p}`; log("DCA áthelyezése", `${sz} – a Robot fülről (PIN; forrás: ${who})`); notify("📍 szezso – DCA áthelyezve (PIN)", sz, "dcar:" + Date.now()); cycle(); return r(200, `Rendben: ${sz}. Kb. 10 másodpercen belül kint van az OKX-en.${S.paused || S.halt ? " Figyelem: a robot most szünetel." : ""}`); }
    // (2026-12-30 09:35, Zsófi: „legelőször oldjuk meg a mostani long dcazását”) a nyitott 8 jeles kör egész hátralévő DCA-létrája (PIN): 1–2–4–8 × a mostani méret a megadott árakon; üres = vissza a jel létrájára
    if (req.url === "/letra") { const tr = (status.trades || []).find(x => x.id === +j.id && x.open > 0 && x.t0); if (!tr) return r(404, "Nincs ilyen nyitott kör (lehet, hogy közben zárt)."); if (!(tr.id > N8ID)) return r(400, "Ez csak a 8 jeles rendszer körénél állítható.");
      const nyers = Array.isArray(j.arak) ? j.arak : null; if (!nyers) return r(400, "Hiányoznak az árak."); const arak = nyers.map(x => +String(x).replace(",", ".")); if (arak.some(x => !(x > 0))) return r(400, "Hibás ár a listában."); if (running) return r(409, "Épp fut egy ciklus – próbáld pár másodperc múlva.");
      const b = n8Mod().letraAllit({ t0: tr.t0, dir: tr.dir, arak, price: +status.price }); if (b) { log("DCA-létra", `elutasítva (${arak.join(" / ")}): ${b}`); return r(400, `Nem állítottam át: ${b}. Semmi nem változott.`); }
      const sz = `${tr.w} ${tr.dir > 0 ? "long" : "short"} ${tr.open} HYPE: DCA-létra ${arak.length ? arak.map((p, i) => `${p} × ${+(tr.open * 2 ** i).toFixed(1)}`).join(" / ") : "vissza a jel szerintire"} (eddig ${(tr.lb || []).map(l => `${l.p} × ${l.q}`).join(" / ") || "–"})`; log("DCA-létra", `${sz} – a Robot fülről (PIN; forrás: ${who})`); notify("🪜 szezso – DCA-létra átállítva (PIN)", sz, "letra:" + Date.now()); cycle(); return r(200, `Rendben: ${sz}. Kb. 10 másodpercen belül kint van az OKX-en.${S.paused || S.halt ? " Figyelem: a robot most szünetel." : ""}`); }
    // (2026-12-29 19:16, Zsófi: „66.6on 60 százalékot le kellene tpzni”) részzárás egy ELŐRE megadott áron (PIN): a robot 5 mp-enként nézi az árat, és amikor odaér, a „részzárás most” útján zár. A TP-szint és a DCA-k maradnak
    if (req.url === "/reszar") { const tr = (status.trades || []).find(x => x.id === +j.id && x.open > 0 && x.t0); if (!tr) return r(404, "Nincs ilyen nyitott kör (lehet, hogy közben zárt)."); const L = S.reszAr || [], van = L.find(m => m.t0 === tr.t0 && m.dir === tr.dir), elo = van && !van.le ? van : null, go = n => { if (!running) return cycle(); if (n < 40) setTimeout(() => go(n + 1), 1500); };
      if (j.torol) { if (!elo) return r(404, "Ennél a körnél nincs beállított részzárás."); if ((van.ids || []).length) van.le = Date.now(); else S.reszAr = L.filter(m => m !== van); saveState(); status.reszAr = (S.reszAr || []).filter(m => !m.le); setTimeout(() => go(0), 50); log("részzárás áron", `törölve: ${van.pct} % @ ${van.p} (PIN; forrás: ${who})`); return r(200, `Törölve: a ${van.p} árú részzárás limitje lekerül, a teljes kör TP-je újra a régi szinten lesz.`); }
      const p = +String(j.px ?? "").replace(",", "."), pct = +j.pct, ar = +status.price, q = Math.round(tr.open * pct / 10) / 10; const b = !(pct >= 5 && pct <= 95) ? "a rész 5 és 95 % között lehet" : !(p > 0) || !(ar > 0) || p / ar < 0.7 || p / ar > 1.3 ? "hibás ár" : !(tr.dir * (p - tr.avg) > tr.avg * 0.002) ? `ez az ár nem lenne pluszban (átlag ${tr.avg})` : !(tr.dir * (p - ar) > 0) ? `az ár már odaért (${ar}) – ehhez az „Egy részének zárása most” gomb való` : tr.tp > 0 && !(tr.dir * (tr.tp - p) > 0) ? `a kör TP-je (${tr.tp}) előbb jön` : !(q >= 0.1 && q < tr.open - 0.05) ? "ekkora rész nem zárható külön (a legkisebb lépés 0,1 HYPE)" : null;
      if (b) return r(400, `Nem állítottam be: ${b}. Semmi nem változott.`); S.reszAr = [...L.filter(m => m !== van), { t0: tr.t0, dir: tr.dir, p, pct, w: tr.w, T: Date.now(), who, ...(van ? { T1: van.T1 || van.T, ids: van.ids || [], kf: van.kf || [] } : {}) }]; saveState(); status.reszAr = S.reszAr.filter(m => !m.le); setTimeout(() => go(0), 50); const sz = `${tr.w} ${tr.dir > 0 ? "long" : "short"}: ${pct} % (most ${q} HYPE) @ ${p}`; log("részzárás áron", `beállítva: ${sz}${elo ? ` (a régi ${elo.p} helyett)` : ""} (PIN; forrás: ${who})`); notify("🎯 szezso – részzárás beállítva (PIN)", sz, "reszar:" + Date.now()); return r(200, `Rendben: ${sz}. Limitként kimegy a tőzsdére, általában fél percen, legkésőbb 5 percen belül; a maradék TP-je és a DCA-k maradnak.`); }
    if (req.url === "/closeround") { const tr = (status.trades || []).find(x => x.id === +j.id && x.open > 0 && x.t0);
      if (!tr) return r(404, "Nincs ilyen nyitott kör (lehet, hogy közben zárt).");
      const pct = j.pct == null ? 100 : +j.pct; if (!(pct >= 5 && pct <= 100)) return r(400, "A rész 5 és 100 % között lehet."); const rq = pct < 100 ? Math.round(tr.open * pct / 10) / 10 : 0;
      if (pct < 100 && !(rq >= 0.1 && rq < tr.open - 0.05)) return r(400, "Ekkora rész nem zárható külön (a legkisebb lépés 0,1 HYPE).");
      if (rq && (S.manualClose || []).some(m => m.q > 0 && m.t0 === tr.t0 && m.dir === tr.dir && Date.now() - m.T < 30000)) return r(409, "Fél percen belül már kértél részzárást ezen a körön – nézd meg, lement-e. Újat nem indítottam.");
      S.manualClose = (S.manualClose || []).filter(m => Date.now() - m.T < 90 * 86400000); S.manualClose.push({ t0: tr.t0, dir: tr.dir, T: Date.now(), w: tr.w, who, imm: true, ...(rq ? { q: rq } : {}) }); saveState();
      log(rq ? "kézi részzárás" : "kézi zárás", `${tr.w} ${tr.dir > 0 ? "long" : "short"} ${rq ? rq + " / " : ""}${tr.open} HYPE @ ${tr.avg} – a Robot fülről (PIN; forrás: ${who}) – AZONNAL, piaci áron (a stratégia a következő lezárt 5m gyertyán könyveli)`);
      const go = n => { if (!running) return cycle(); if (n < 40) setTimeout(() => go(n + 1), 1500); }; go(0);   // ha épp fut egy ciklus, utána rögtön
      if (rq) return r(200, `Rendben: ${rq} HYPE most, pár másodpercen belül piaci áron zár. A maradék ${+(tr.open - rq).toFixed(1)} HYPE nyitva marad, ugyanazzal a TP-szinttel és ugyanazokkal a DCA-szintekkel.`);
      return r(200, (S.paused || S.halt) ? "Rendben: a kör most piaci áron zár (szünetben / vészleállítva is)." : "Rendben: a kör most, pár másodpercen belül piaci áron zár."); }
    // (v5.30) kártyaterv élesítése (PIN)
    //  VILLÁM-KÜLDÉS (Zsófi 2026-12-25 04:45: „A 6 mp sok.”): a PIN után a robot csak a friss árat kéri le, és a belépőt AZONNAL elküldi – ugyanazzal az azonosítóval,
    //  amit a stratégia adna neki. A teljes számolás (könyvelés, TP, DCA, a régi limit levétele) közvetlenül utána fut.
    if (req.url === "/cardarm") { const tP = Date.now(), d = (S.terv || []).find(x => x.id === j.id); if (!d) return r(404, "Nincs ilyen kártyaterv (lejárt vagy visszavontam).");
      if (String(j.h || "") !== tervUj(d)) return r(409, "A terv közben megváltozott – nézd meg újra, mielőtt élesíted."); if (ARMING) return r(409, "Már folyamatban van egy élesítés."); if (tervK(d).length > 1 && +j.reszek !== tervK(d).length) return r(409, "Ez az oldal régi, és nem mutatja a terv minden részét. Töltsd újra a Robot fület, és nézd meg újra. Semmi nem ment ki."); ARMING = true;
      try { for (let n = 0; running && n < 200; n++) await new Promise(z => setTimeout(z, 100)); if (running) return r(409, "Nem élesítettem: a robot épp számol. Semmi nem ment ki, próbáld újra.");
        const sub = ONE || Object.keys(cfg.accounts)[0], o = ex[sub]; let px = 0; try { const q = await (await fetch(`${REST}/api/v5/market/ticker?instId=${encodeURIComponent(TRADE_ID)}`, { signal: AbortSignal.timeout(2500) })).json(); px = +q.data[0].last; } catch { }
        const b = !(px > 0) ? "nem jött friss ár az OKX-től" : !kcAllowed() || !o ? "a robot most nem küldhet azonnali megbízást" : tervBaj(d, px); if (b) return r(409, `Nem élesítettem: ${b}. Semmi nem ment ki.`);
        const c = structuredClone(d), KK = tervK(d), k = KK[0], u = c.setups[k], most = !!u.most; if (most) u.entry = +(px * (1 + u.dir * 0.0008)).toFixed(3); delete u.most; delete c.uj; delete c.alap; delete c.px; delete c.ki; delete c.nyit; delete c.tolt; if (u.upd && most) return r(409, "Hibás terv. Semmi nem ment ki."); c.at = Date.now(); c.src = "claude";
        if (!cardOk(c, px)) return r(409, "Nem élesítettem: a kártya ellenőrzése nem engedte át. Semmi nem ment ki.");
        const T0 = Math.floor(Date.now() / M5) * M5, regi = S.elemzesC || [], eloz = { armedC: S.armedC, elemzesC: regi, cardQ: (S.cardQ || []).slice(), cardAt: { ...(S.cardAt || {}) }, cardRun: { ...(S.cardRun || {}) } };
        S.armedC = [...(S.armedC || []), c].slice(-100); S.elemzesC = [...regi, c]; S.elemzesCAt = Date.now(); cardQAdd([c], regi); let kint = false;
        if (most) { const q = Math.floor(u.qty * (u.w ? u.w[0] : 1) * 10 + 1e-9) / 10, sz = Math.round(q / inst.ctVal / inst.lotSz) * inst.lotSz, side = u.dir > 0 ? "long" : "short", id = idOf({ tid: "nyh:" + u.dir + ":" + u.entry, kind: "L0", px: u.entry });
          //  a küldés ELŐTT mentjük, így egy közbeni újraindulás után is elszámolható
          S.cardRun = { ...(S.cardRun || {}), [c.id]: { v: 2, vil: 1, bar: T0, t: Date.now() - 1, sub, orders: [{ id, kind: "E", dir: u.dir, kor: null, ck: c.id + ":" + k, k: null, p: +fmt(u.entry, inst.tickSz), q }], old: [] } }; saveState();
          const [res] = await execute(o, TRADE_ID, [{ type: "limit", taker: true, clOrdId: id, posSide: side, side: u.dir > 0 ? "buy" : "sell", reduceOnly: false, sz, px: fmt(u.entry, inst.tickSz), why: "kártyaterv élesítve (PIN)" }], inst);
          if (!res.ok) { Object.assign(S, eloz); saveState(); log("elutasítva", `kártyaterv: ${res.err}`); return r(409, `Az OKX elutasította: ${res.err}. Nem él semmi.`); } kint = true; }
        S.terv = (S.terv || []).filter(x => x.id !== d.id); tervKi(); saveState(); const ms = Date.now() - tP;
        const f = v => (+v).toLocaleString("hu-HU", { maximumFractionDigits: 3 }), sz = KK.map(k => c.setups[k]).map(u => u.upd ? `MÓDOSÍTÁS a nyitott ${u.dir > 0 ? "long" : "short"} körön (${f(d.nyit)} HYPE): DCA ${(u.dcas || []).slice(d.tolt - 1).map((v, i) => `${f(v)} · ${f(+(u.qty * u.w[i + d.tolt]).toFixed(1))}`).join(" / ")}${u.kieg ? ` · részzárás után visszatöltés ${f(u.kieg.q)} HYPE-ra: ${f(u.kieg.p)}` : ""} · TP ${(u.tps || []).length ? u.tps.map(z => f(z.p)).join(" / ") : "változatlan"}` : `${u.dir > 0 ? "long" : "short"} ${kint ? "kb. " + f(px) : f(u.entry)}, első láb ${f(u.qty * (u.w ? u.w[0] : 1))} HYPE · DCA ${(u.dcas || []).map(f).join(" / ")} · TP ${(u.tps || []).map(z => f(z.p)).join(" / ")}`).join(" ║ ");
        log("elemzés", `KÁRTYATERV ÉLESÍTVE (PIN; forrás: ${who}): ${sz}${kint ? ` – a belépő ${ms} ms alatt kint` : ""}`); notify("🗂 szezso – kártyaterv élesítve (PIN)", sz); setTimeout(() => kcTry(), 20);
        return r(200, `Élesítve: ${sz}. ${kint ? `A belépő ${(ms / 1000).toFixed(1)} mp alatt kiment; a TP és a DCA a számolás után, kb. 10 mp-en belül.` : KK.length > 1 ? "Piaci belépő nem megy ki; az új limitek, DCA és TP kb. 10 mp-en belül kint vannak." : u.upd ? "Belépő nem megy ki; az új DCA kb. 10 mp-en belül kint van." : "A limit kb. 10 mp-en belül kint van."}`);
      } finally { ARMING = false; } }
    // (v5.27, Zsófi 2026-12-24 18:39: „68.55 a short tpje”) TP átállítása (PIN): a kör egész maradékára egyetlen szint. Mínuszos vagy az áron már túllévő szintet nem fogad el
    if (req.url === "/tpround") { const nem = (code, msg) => { log("TP átállítása", `elutasítva (${String(j.px ?? "").slice(0, 12)}): ${msg}`); return r(code, msg); }; const tr = (status.trades || []).find(x => x.id === +j.id && x.open > 0 && x.t0), p = +String(j.px ?? "").replace(",", ".");
      if (!tr) return nem(404, "Nincs ilyen nyitott kör (lehet, hogy közben zárt).");
      if (!tr.tpk) return nem(400, "Ennek a körnek a TP-jét a robot maga vezeti – itt nem állítható.");
      // (2026-12-30 07:25, Zsófi: „A maradèk tpje 81.3”) a 8 jeles rendszer köre: a TP a körre kerül (nem a kártyás listára); 0 = vissza a jel TP-jére
      if (tr.tpk === 2) { if (running) return r(409, "Épp fut egy ciklus – próbáld pár másodperc múlva."); const m = (S.reszAr || []).find(m => m.t0 === tr.t0 && m.dir === tr.dir && !m.le), px = String(j.px ?? "").trim() === "0" ? 0 : p;
        if (px !== 0 && !(px > 0)) return nem(400, "Hibás ár."); if (m && px > 0 && !(tr.dir * (px - m.p) > 0)) return nem(400, `A beállított részzárás (${m.p}) nem előzné meg ezt a TP-t – előbb azt töröld.`);
        const av = tr.ra > 0 ? (tr.dir > 0 ? Math.max(tr.avg, tr.ra) : Math.min(tr.avg, tr.ra)) : tr.avg; if (px > 0 && !(tr.dir * (px - av) > av * 0.0015)) return nem(400, `A ${px} nem lenne nyereséges (átlagár ${av}, a díjakkal együtt) – nem állítom be.`);
        const b = n8Mod().tpAllit({ t0: tr.t0, dir: tr.dir, p: px, price: +status.price }); if (b) return nem(400, `Nem állítottam át: ${b}. Semmi nem változott.`);
        const sz = `${tr.w} ${tr.dir > 0 ? "long" : "short"} ${tr.open} HYPE: TP ${tr.tp ?? "–"} → ${px > 0 ? px : "a jel TP-je"}${m ? `, a ${m.p} részzárás marad` : ""}`; log("TP átállítása", `${sz} – a Robot fülről (PIN; forrás: ${who})`); notify("🎯 szezso – TP átállítva (PIN)", sz, "tpr:" + Date.now()); cycle();
        return r(200, `Rendben: ${sz}. Kb. 10 másodpercen belül kint van az OKX-en.${S.paused || S.halt ? " Figyelem: a robot most szünetel." : ""}`); }
      if (!(p > 0) || !(tr.avg > 0) || !(+status.price > 0) || p / status.price < 0.5 || p / status.price > 2) return nem(400, "Hibás ár.");
      const av = tr.ra > 0 ? (tr.dir > 0 ? Math.max(tr.avg, tr.ra) : Math.min(tr.avg, tr.ra)) : tr.avg;   // a stratégia és a tőzsde átlagára közül a rosszabbik
      if (!(tr.dir * (p - av) > av * 0.0015)) return nem(400, `A ${p} nem lenne nyereséges (átlagár ${av}, a díjakkal együtt) – nem állítom be.`);
      if (!(tr.dir * (p - status.price) > 0)) return nem(400, `Az ár (${status.price}) már túl van a ${p} szinten – ehhez a „Kör zárása most” kell.`);
      S.manualTp = (S.manualTp || []).filter(m => Date.now() - m.T < 60 * 86400000); S.manualTp.push({ t0: tr.t0, dir: tr.dir, p, T: Date.now(), w: tr.w, who, imm: true }); saveState();
      const go = n => { if (!running) return cycle(); if (n < 40) setTimeout(() => go(n + 1), 1500); }; go(0);   // ha épp fut egy ciklus, utána rögtön
      log("TP átállítása", `${tr.w} ${tr.dir > 0 ? "long" : "short"} ${tr.open} HYPE @ ${tr.avg}: TP ${tr.tp ?? "–"} → ${p}, az egész maradék – a Robot fülről (PIN; forrás: ${who}) – azonnal kikerül az OKX-re`);
      return r(200, `Rendben: ${tr.dir > 0 ? "long" : "short"} ${tr.open} HYPE, TP ${p}. Kb. 10 másodpercen belül kint van az OKX-en.${S.paused || S.halt ? " Figyelem: a robot most szünetel." : ""}`); }
    // (2026-12-17, Zsófi) az Elemzés kártyák és a rajzok átvétele az appból (PIN) – a stratégia a következő ciklustól ezekkel számol
    if (req.url === "/analysis") { const cards = Array.isArray(j.cards) ? j.cards.slice(-50) : null, dr = Array.isArray(j.drawings) ? j.drawings.slice(-500) : null;
      if (!cards && !dr) return r(400, "Nincs mit átvenni.");
      // (2026-12-18, Zsófi: „Építsd be.”) 0 rajz nem írja felül a meglévőket (17:40/17:43: a „szezso robot” appból 0 rajz jött, a 180 elveszett)
      if (dr && !dr.length && (S.rajzok || []).length) { log("figyelmeztetés", `0 rajzos küldés elutasítva – a robotnál marad ${(S.rajzok || []).length} rajz (PIN; forrás: ${who})`); return r(409, ZERO_RAJZ); }
      if (cards) S.elemzes = cards; if (dr) S.rajzok = dr; S.elemzesAt = Date.now(); S.elemzesWho = who; saveState();
      log("elemzés", `átvéve: ${cards ? cards.length + " kártya" : ""}${cards && dr ? ", " : ""}${dr ? dr.length + " rajz" : ""} (PIN; forrás: ${who})`); cycle();
      return r(200, `Átvéve: ${cards ? cards.length + " Elemzés kártya" : ""}${cards && dr ? " és " : ""}${dr ? dr.length + " rajz" : ""}. A robot a következő ciklustól ezekkel számol.`); }
    // (2026-12-18, Zsófi: „Kérem mindet.”) Folytatás előtt: ha a stratégia nagyobb pozíciót akar, mint ami a tőzsdén van (pl. szünet alatt papíron
    //  nyílt kör), a robot NEM indul azonnal – a Robot fül rákérdez: előbb lezárja ezeket a köröket (ajánlott), vagy csak külön megerősítéssel nyitja meg piaci áron
    if (req.url === "/resume" && !j.force && LASTSIM) { try { const R0 = paperMismatch();
      if (R0.length && j.closeFirst) { for (const tr of R0) { S.manualClose = (S.manualClose || []).filter(m => Date.now() - m.T < 90 * 86400000); S.manualClose.push({ t0: tr.t0, dir: tr.dir, T: Date.now(), w: tr.w, who }); log("kézi zárás", `${tr.w} ${tr.dir > 0 ? "long" : "short"} ${tr.open} HYPE – Folytatás előtt, papíron nyílt kör (forrás: ${who})`); }
        S.resumePending = Date.now(); saveState(); cycle(); return r(200, "Rendben: a papírkörök a következő lezárt 5 perces gyertya után zárnak (a tőzsdén nem nyílnak meg), és utána a robot MAGÁTÓL folytat (legfeljebb ~5–10 perc). Addig szünetben marad."); }
      if (R0.length) { res.statusCode = 409; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ msg: "Nyitott papírkör van.", paper: R0.map(t => ({ w: t.w, dir: t.dir, open: t.open, avg: t.avg })) })); return; }
    } catch (e) { log("figyelmeztetés", "folytatás-ellenőrzés: " + e.message); } }
    if (req.url === "/resume") { S.paused = false; S.halt = false; S.warned = {}; try { fs.unlinkSync(path.join(DATA_DIR, "STOP")); } catch {} saveState(); log("folytatás", `a Robot fülről (PIN; forrás: ${who})`); notify("▶️ szezso – FOLYTATÁS", `a robot újra kereskedik (a Robot fülről, PIN; forrás: ${who})`, "resume:" + Date.now()); cycle(); return r(200, "Folytatás."); }
    if (req.url === "/nyolc" && j.beall) { if (running) return r(409, "Épp fut egy ciklus – próbáld pár másodperc múlva."); try { const h = n8Mod().allit(j.beall); if (h) return r(409, "Nem állítottam át: " + h + "."); const b = n8Mod().beall, m = `rács ${b.racs ? "be" : "ki"} · utolsó DCA ×${hu(b.utolso, 2)} · legkisebb belépő ${hu(b.minb, 0)} HYPE · méret ×${hu(b.szorzo, 2)} · 4. DCA a mínuszos zárás helyett: ${b.neg ? "×" + hu(b.neg, 2) : "nincs"}`; status.n8 = n8Mod().allapot(status.price); log("8 jeles rendszer", `beállítás: ${m} (PIN; forrás: ${who})`); notify("8️⃣ 8 JELES RENDSZER – új beállítás", `${m}\ncsak az új körökre hat, a nyitottak a régi létrájukat viszik végig`, "n8b:" + Date.now()); if (n8Be()) cycle(); return r(200, "Beállítva: " + m + "."); } catch (e) { return r(500, "Nem sikerült: " + e.message); } }
    if (req.url === "/nyolc") { const mod = String(j.mod || ""), NV = { proba: "PRÓBA (papíron, megbízás nélkül)", el: "ÉL", kifut: "KIFUT (új kör nem nyílik)", ki: "KI" }; if (!NV[mod]) return r(400, "ismeretlen állapot"); if (running) return r(409, "Épp fut egy ciklus – próbáld pár másodperc múlva."); if (cfg.mode === "dry") return r(409, "száraz futásban nem kapcsolható");
      try { const P = mod === "proba" || mod === "el" ? await n8Penz(ex[n8Acc()].balance()) : { eq: 0 }, regi = ((LASTSIM && LASTSIM.sb && LASTSIM.sb.trades) || []).filter(t => !t.n8 && t.state === "aktív" && t.open > 0 && t.sub).length, hiba = n8Mod().valt(mod, { ...P, regi, kartyak: [...new Set([...(S.elemzes || []), ...cardsNow()].map(c => c.id))] }); if (hiba) return r(409, "Nem kapcsoltam át: " + hiba + ".");
        FASTPREP = null; status.n8 = n8Mod().allapot(status.price); saveState(); log("8 jeles rendszer", `${NV[mod]} – a Robot fülről (PIN; forrás: ${who})`); notify(`8️⃣ 8 JELES RENDSZER – ${NV[mod]}`, `a Robot fülről (PIN; forrás: ${who})`, "n8:" + Date.now()); cycle(); return r(200, `8 jeles rendszer: ${NV[mod]}.`); } catch (e) { return r(500, "Nem sikerült: " + e.message); } }
    if (req.url === "/hirker") { if (running) return r(409, "Épp fut egy ciklus – próbáld pár másodperc múlva."); if (cfg.mode === "dry") return r(409, "száraz futásban nem kapcsolható"); try { const be = !!j.be, eq = be ? (await n8Penz(ex[n8Acc()].balance())).eq : 0, b = hirMod().valt(be, eq); if (b) return r(409, "Nem kapcsoltam át: " + b + "."); status.hir = hirMod().allapot(); const q = S.hir.q, m = be ? `BE – long ${hu(q, 1)} HYPE, DCA ${hu(q * 2, 1)} és ${hu(q * 4, 1)}, stop nélkül; short ${hu(q, 1)} HYPE stoppal` : "KI – új kör nem nyílik, a nyitott a szabálya szerint zár"; log("hírkereskedés", `${m} (PIN; forrás: ${who})`); notify("📰 HÍRKERESKEDÉS – " + (be ? "BE" : "KI"), `${m}\na Robot fülről (PIN; forrás: ${who})`, "hirker:" + Date.now()); return r(200, `Hírkereskedés: ${m}.`); } catch (e) { return r(500, "Nem sikerült: " + e.message); } }
    if (req.url === "/closeall") { if (NY && NY.el) NY.mindZar(status.price); if (S.hir) hirMod().mindZar(status.price); S.halt = true; saveState(); log("mindent lezár", `a Robot fülről (PIN, dupla megerősítés; forrás: ${who})`);
      for (const [sub, o] of Object.entries(ex)) { try { const a = await readActual(o, TRADE_ID); const acts = a.orders.filter(x => (x.clOrdId || "").startsWith("sz")).map(x => ({ type: "cancel", clOrdId: x.clOrdId, why: "mindent lezár" }))
          .concat(a.algos.filter(x => (x.algoClOrdId || "").startsWith("sz")).map(x => ({ type: "cancelAlgo", algoId: x.algoId, why: "mindent lezár" })))
          .concat(["long", "short"].filter(ps => a.pos[ps] > 0).map(ps => ({ type: "market", posSide: ps, side: ps === "long" ? "sell" : "buy", reduceOnly: true, sz: a.pos[ps], why: "mindent lezár" })));
        for (const x of await execute(o, TRADE_ID, acts, inst)) log(x.ok ? "megbízás" : "elutasítva", `${sub}: ${x.type} ${x.posSide || ""} ${x.sz || ""} – ${x.why}${x.ok ? "" : " – " + x.err}`); } catch (e) { log("hiba", sub + ": " + e.message); } }
      return r(200, "Minden pozíció zárva, megbízások törölve, a robot leállítva (folytatás PIN-nel)."); }
    r(404, "?"); }); return; }
  res.statusCode = 404; res.end();
}).listen(cfg.port, "127.0.0.1", () => { log("indulás", `állapot: http://127.0.0.1:${cfg.port}/status`); console.log(`\nHozzáférési kód a Robot fülhöz: ${cfg.token}\n(a robot/data/config.json-ban is megvan; távoli nézéshez: tailscale serve --bg ${cfg.port})\n`); });

// életjel (dead man's switch, 2026-12-05): az OKX cancel-all-after csak 0 vagy 10–120 mp-et fogad el (a régi 900 mp-et
//  elutasította, így a védelem nem működött). Most 30 mp-enként 120 mp-es visszaszámlálás, külön időzítővel: ha a robot
//  több mint 2 percig nem frissíti (leáll, alszik a gép, nincs net), az OKX törli a függő (limit) megbízásait; a következő
//  ciklus visszarakja a jókat. Száraz futásban és vészleállításkor nem fut. Hibát számlánként csak egyszer naplóz.
const DEADMAN = Math.min(120, Math.max(10, Math.round(+cfg.deadman) || 120)), dmErr = {};
async function heartbeat() {
  if (cfg.mode === "dry" || S.halt) return;
  for (const [sub, o] of Object.entries(ex)) {
    try { await o.cancelAllAfter(DEADMAN); if (dmErr[sub]) { log("életjel", `${sub}: újra működik`); dmErr[sub] = null; } }
    catch (e) { if (!dmErr[sub]) log("figyelmeztetés", `${sub} életjel: ${e.message}`); dmErr[sub] = e.message; }
  }
}
if (cfg.mode !== "dry") { log("indulás", `életjel: ${DEADMAN} mp-es visszaszámlálás, 30 mp-enként frissítve`); await heartbeat(); setInterval(heartbeat, 30000); }
// (2026-12-13, Zsófi: „amit ma a santa ralliról megtudtunk, az figyelmeztetési alapon legyen bent”) szezonális figyelmeztetés Telegramon –
//  ablakonként egyszer „közeleg” (3 nappal előtte) és egyszer „most”; a kereskedést NEM változtatja
{ const { szezonJel, szezonSor } = await import("../js/szezon.js");
  const sz = () => { try { const s = szezonJel(); status.szezon = s ? szezonSor() : null; if (!s) return;
      const key = `${s.k}:${s.allapot}:${new Date(s.from).getUTCFullYear()}`; S.szezon = S.szezon || {}; if (S.szezon[key]) return;
      S.szezon[key] = Date.now(); saveState(); notify("🎄 szezso – szezonális figyelmeztetés", szezonSor() + "\n(csak jelzés, a robot a szokásos szabályai szerint kereskedik)", "szezon:" + key); } catch (e) { log("figyelmeztetés", "szezon: " + e.message); } };
  sz(); setInterval(sz, 3600000); }
// (2026-12-15, Zsófi: „az eseménynaptárban legyen bent a várható eredmény is, minimum 2szer figyelmeztessen az adatokkal egyetemben”)
//  gazdasági naptár Telegramon: eseményenként szakaszonként egyszer – 24 órán belül, 1 órán belül, most – a várható és az előző értékkel; a kereskedést NEM változtatja
{ const { naptarJel, adatSzoveg, datumSzoveg } = await import("../js/naptar.js");
  const nj = () => { try { const j = naptarJel(); status.naptar = j ? `${j.szakasz}: ${j.nev} ${datumSzoveg(j.t)}` : null; if (!j) return;
      const key = `${j.t}|${j.nev}|${j.szakasz}`; S.napJel = S.napJel || {}; if (S.napJel[key]) return;
      for (const x of Object.keys(S.napJel)) if (Date.now() - S.napJel[x] > 7 * 86400000) delete S.napJel[x];
      S.napJel[key] = Date.now(); saveState(); const ik = j.szakasz === "most" ? "🔴" : j.szakasz === "1 órán belül" ? "🟠" : "🟡";
      notify(`${ik} szezso – esemény ${j.szakasz}: ${j.nev}`, `${datumSzoveg(j.t)}\n${adatSzoveg(j)}\n(csak jelzés, a robot a szokásos szabályai szerint kereskedik)`, "naptar:" + key); } catch (e) { log("figyelmeztetés", "naptár: " + e.message); } };
  nj(); setInterval(nj, 60000); }
// (2026-12-13) külső életjel-figyelő (node robot/keys.mjs elet): percenként csönget, de CSAK ha az utolsó ciklus 3 percen belül sikeres volt –
//  így a figyelő akkor is szól, ha a folyamat él, de beragadt vagy folyton hibázik. Vészleállásnál a „/fail” címre csönget (azonnali riasztás).
if (keys.elet && keys.elet.url) { const U = keys.elet.url; let pErr = null;
  // (2026-12-19) vészleállásnál a „/fail” csak EGYSZER megy (azonnali riasztás); utána, ha a ciklusok rendben futnak, újra rendes
  //  életjel jön („vészleállítva” szöveggel) – így a Healthchecks piros jelzése azt jelenti: a robot nem fut / megfagyott / hibázik
  //  (00:35-kor a vészleállítás miatti piros elfedte, hogy Zsofirobot megfagyott). A vészleállásról a Telegram óránként külön szól.
  let failSent = false;
  const ping = async () => { const ok = status.last && Date.now() - status.last < 180000, halt = S.halt; if (!halt) failSent = false;
    const bad = halt && !failSent;
    if (!ok && !bad) return;
    try { const r = await fetch(bad ? U + "/fail" : U, { method: "POST", body: bad ? `vészleállás: ${S.haltWhy || ""}`.slice(0, 200) : `v${RULES.v} ${cfg.mode}${halt ? " – vészleállítva (a robot él)" : ""}` }); if (r.ok && bad) failSent = true; if (!r.ok) throw new Error("válasz " + r.status); if (pErr) { log("életjel", "külső figyelő: újra elérhető"); pErr = null; } }
    catch (e) { if (!pErr) log("figyelmeztetés", "külső életjel-figyelő nem érhető el (a kereskedést nem érinti): " + e.message); pErr = e.message; } };
  log("indulás", "külső életjel-figyelő: be (percenként)"); setInterval(ping, 60000); setTimeout(ping, 5000); }
else if (cfg.mode === "live") log("figyelmeztetés", "nincs külső életjel-figyelő beállítva – ha a gép kiesik, senki nem szól (node robot/keys.mjs elet)");

// frissítés (2026-12-05): 15 percenként megnézi a GitHubot (git fetch). Ha van új verzió: száraz futásban és demóban
//  (autoUpdate: "demo", az alap) a következő ciklus UTÁN kilép 75-ös kóddal, és a figyelő (run.mjs, start-robot.cmd) letölti,
//  ellenőrzi és újraindítja a PIN-nel; élesben csak jelzi, és a Robot oldalon „Frissítés (PIN)” gombbal lehet telepíteni.
//  autoUpdate: "always" = élesben is magától, "off" = soha magától (csak gombbal). Figyelő nélkül csak jelez.
const ROOT_DIR = path.resolve(HERE, ".."), WATCHED = process.env.SZEZSO_WATCHER === "1", SKIP = process.env.SZEZSO_SKIP || "";
const AUTO = cfg.autoUpdate === "always" || ((cfg.autoUpdate ?? "demo") === "demo" && cfg.mode !== "live");
const git = (...a) => new Promise(res => execFile("git", ["-C", ROOT_DIR, ...a], { timeout: 60000, windowsHide: true }, (e, out) => res(e ? null : String(out).trim())));
// (2026-12-18 – a gépen kézzel lefuttatott „git pull” után a robot az új verziót mutatta, de a régit futtatta, és frissítést sem kínált):
//  a FUTÓ verzió az indításkori commit; a frissítés ehhez képest számít, így a kézi pull után is megjelenik a „Frissítés (PIN)”
const RUNV = await git("rev-parse", "--short", "HEAD");
let updWant = false;
status.update = { available: false, auto: AUTO, watched: WATCHED, commits: [], checked: null, version: null };
async function checkUpdate() {
  const br = await git("rev-parse", "--abbrev-ref", "HEAD"); status.update.version = RUNV || await git("rev-parse", "--short", "HEAD");
  if (!br || br === "HEAD" || (await git("fetch", "-q", "origin", br)) === null) { status.update.checked = Date.now(); return; }
  const tip = await git("rev-parse", "--short", `origin/${br}`), l = await git("log", "--format=%h %s", `${RUNV || "HEAD"}..origin/${br}`);
  const was = status.update.available, list = l ? l.split("\n").slice(0, 10) : [];
  status.update.checked = Date.now(); status.update.skipped = !!(SKIP && tip && SKIP.startsWith(tip));
  status.update.commits = list; status.update.available = list.length > 0 && !status.update.skipped;
  if (status.update.available && !was) log("frissítés", `új verzió elérhető (${list.length} változás): ${list[0]}` + (AUTO && WATCHED ? " – a következő ciklus után telepítem"
    : AUTO ? " – a magától frissítéshez a start-robot.cmd (figyelő) kell" : " – telepítés: Robot oldal → „Frissítés (PIN)”"));
  // 2026-12-07 (a v4.76/4.77 átállás tanulsága): a szabályváltás az egész előzményt újraszámolja, ezért a nyitott pozíciókat a robot
  //  piaci megbízással átrendezi (díj + csúszás, a demóban ~370 $). Ezért ha az új verzió SZABÁLYVERZIÓT vált, magától csak akkor
  //  települ, ha nincs nyitott pozíció (cfg.ruleSwitch: "flat", az alap; "now" = azonnal); a „Frissítés (PIN)” gomb bármikor telepíti.
  if (status.update.available && AUTO && WATCHED) {
    const nv = await git("show", `origin/${br}:js/plans.js`), m = nv && nv.match(/export const RULES = \{ v: ([\d.]+)/), newV = m ? +m[1] : RULES.v;
    const open = Object.values(status.accounts || {}).some(a => a && a.haveHype && (a.haveHype.long > 0 || a.haveHype.short > 0));
    if (newV !== RULES.v && open && (cfg.ruleSwitch ?? "flat") === "flat") {
      status.update.deferred = `szabályváltás v${RULES.v} → v${newV}: vár, amíg nincs nyitott pozíció (vagy Frissítés PIN-nel)`;
      if (!was) log("frissítés", status.update.deferred); return; }
    status.update.deferred = null; requestUpdate("automatikus"); }
}
function requestUpdate(why) { updWant = why; if (!running) setTimeout(doUpdate, 500); }
function doUpdate() { if (!updWant || !WATCHED) return; log("frissítés", `újraindulás az új verzióval (${updWant})`); updWant = false; S.updRestart = { t: Date.now(), v: RULES.v }; saveState(); pushDrive().finally(() => process.exit(75)); }
const UPD_MS = +process.env.SZEZSO_UPDATE_MS || 2 * 60000;   // (2026-12-20 09:56, Zsófi: „Gyakrabban is ránézhetne a robot.” – 15 perc helyett 2 perc)   // (a környezeti változó csak tesztekhez)
// (2026-12-20 DCA-őr – Zsófi: „Igen, most nincs pozi.”): 05:42-kor a pozitív stop a tőzsdén zárta a longot, de a kör 64,886-os DCA-limitje
//  a következő ciklusig (05:45) pozíció nélkül kint maradt – egy gyors esésnél a stratégián kívüli kört nyitott volna. Ezért 15 mp-enként:
//  ha egy oldal pozíciója a tőzsdén csökkent (stop / TP) a két ciklus között, az ezen az oldalon NYITÓ robot-limiteket (DCA, belépő) azonnal
//  levesszük; a következő ciklus a stratégia szerint újraszámol és szükség esetén újra kiteszi. A ciklus alatt és után a viszonyítási alap törlődik.
// (v5.18, Zsófi 2026-12-24 08:48: „A limiteltűnést megnézted?”) eddig egy kártyás RÉSZ-TP után is minden nyitó limit lekerült a gyertyazárásig (legfeljebb 5 percre),
//  pedig a kör nyitva maradt. Mostantól a kártya függő belépői, és annak a kártyás körnek a DCA-ja, amelyik nem zárult le (a TP-je csak rész, vagy még kint van), a helyén
//  marad. Lekerül, mint eddig: a teljesen lezárt kör DCA-ja, és minden, ami nem a kártyáé. WANTG: az utolsó ciklus kívánt megbízásai
const WANTG = {};
// (2026-12-27) a 8 jeles rendszernél minden kör külön: egy kör zárása a többi kör DCA-ját és a függő belépőket nem veszi le; a lezárt kör DCA-ja most is azonnal lekerül
const n8Ord = (sub, x) => { const o = WANTG[sub] && WANTG[sub].get(x.clOrdId); return !!(o && o.n8); };
const gapKeep = (sub, x, live, algos = []) => { const W = WANTG[sub], o = W && W.get(x.clOrdId); if (!o || !(o.card || o.n8) || o.reduce) return false; if (o.key || (o.n8 && /^nyh/.test(o.tid))) return true;
  if (o.n8) { const st = [...W].find(([, q]) => q.tid === o.tid && q.kind === "S"); if (st && !algos.some(q => q.algoClOrdId === st[0])) return false; }
  const T = [...W].find(([, q]) => q.tid === o.tid && q.kind === "T"); if (!T) return false; if (T[1].part) return true; const h = live.find(q => q.clOrdId === T[0]); return !!h && Math.abs(h.sz * inst.ctVal - T[1].qty) < inst.ctVal * 1.5; };
async function dcaGap() {
  if (running || cfg.mode === "dry") return;
  for (const [sub, o] of Object.entries(ex)) { try {
    const a = await readActual(o, TRADE_ID), P = DGAP[sub];
    if (running) return; DGAP[sub] = { long: a.pos.long, short: a.pos.short }; if (!P) continue;
    for (const ps of ["long", "short"]) { if (!(a.pos[ps] < P[ps] - 1e-9)) continue;
      const open = ps === "long" ? "buy" : "sell";
      const acts = a.orders.filter(x => (x.clOrdId || "").startsWith("sz") && x.posSide === ps && x.side === open && !((a.pos[ps] > 0 || n8Ord(sub, x)) && gapKeep(sub, x, a.orders, a.algos)))
        .map(x => ({ type: "cancel", clOrdId: x.clOrdId, why: `DCA-őr: a ${ps} pozíció a tőzsdén csökkent (${P[ps]} → ${a.pos[ps]} kontraktus, stop/TP) – a nyitó limit le (${x.px}), a következő ciklus újraszámol` }));
      if (!acts.length) continue;
      for (const x of await execute(o, TRADE_ID, acts, inst)) log(x.ok ? "megbízás" : "elutasítva", `${sub}: ${x.type} – ${x.why}${x.ok ? "" : " – " + x.err}`); } }
  catch (e) { log("figyelmeztetés", "DCA-őr: " + e.message); } }
}
setInterval(dcaGap, 15000);
// részzárás előre megadott áron (Zsófi 2026-12-29 19:16): egyszer fut le; előbb kiveszi a listából és elmenti, csak utána indítja a zárást, így újraindulás után sem ismétlődhet
let RESZF = false; const RESZT = new Map();
async function reszArFigyel() { const L = (S.reszAr || []).filter(m => !m.le); if (!L.length || RESZF || running || ARMING || S.halt || cfg.mode === "dry") return; RESZF = true;
  try { const TR = status.trades; if (!Array.isArray(TR) || !status.last) return; const elo = L.filter(m => TR.some(t => t.open > 0 && t.t0 === m.t0 && t.dir === m.dir)); if (elo.length < L.length) { log("részzárás áron", "a kör lezárult, a beállított részzárás törölve"); S.reszAr = (S.reszAr || []).filter(m => m.le || elo.includes(m)); status.reszAr = elo; saveState(); } if (!elo.length) return;
    const q = await (await fetch(`${REST}/api/v5/market/ticker?instId=${encodeURIComponent(TRADE_ID)}`, { signal: AbortSignal.timeout(4000) })).json(), T = q.data && q.data[0]; if (!T || running) return;
    for (const m of elo) { const px = +(m.dir > 0 ? T.bidPx : T.askPx) || +T.last; if (!(px > 0) || m.dir * (px - m.p) < 0) { RESZT.delete(m); continue; } const t = TR.find(t => t.open > 0 && t.t0 === m.t0 && t.dir === m.dir), rq = reszQ(m, t.open);
      // tartalék út: a limit intézi. Piaci zárás csak akkor, ha az ár legalább 20 mp-e túl van a szinten, a limit NINCS kint, és töltése sincs (pl. az OKX elutasította)
      if (!RESZT.has(m)) RESZT.set(m, Date.now()); if (Date.now() - RESZT.get(m) < 20000) continue; { const o = Object.values(ex)[0], ids = m.ids || []; if (ids.length) { const K = await o.pending(TRADE_ID); if (K.some(x => ids.includes(x.clOrdId))) continue; const F = await barFills(o, Math.max((m.T1 || m.T) - 1000, Date.now() - 2.5 * 86400000)); if (F.some(f => ids.includes(f.clOrdId) && !(m.kf || []).includes(String(f.tradeId)))) continue; } if (running) return; }
      S.reszAr = status.reszAr = (S.reszAr || []).filter(x => x !== m); RESZT.delete(m);
      if (!(rq >= 0.1 && rq < t.open - 0.05)) { saveState(); continue; } S.manualClose = (S.manualClose || []).filter(x => Date.now() - x.T < 90 * 86400000); S.manualClose.push({ t0: t.t0, dir: t.dir, T: Date.now(), w: t.w, who: "részzárás áron", imm: true, q: rq }); saveState();
      log("kézi részzárás", `${t.w} ${t.dir > 0 ? "long" : "short"} ${rq} / ${t.open} HYPE – az ár elérte a beállított ${m.p}-t (${px}) – piaci áron`); notify("🎯 szezso – részzárás: az ár odaért", `${rq} HYPE zár piaci áron (${px}); marad ${+(t.open - rq).toFixed(1)} HYPE, ugyanazzal a TP-szinttel`, "reszart:" + m.T); cycle(); return; } }
  catch (e) { log("figyelmeztetés", "részzárás-figyelő: " + e.message); } finally { RESZF = false; } }
setInterval(reszArFigyel, 5000);
setInterval(() => { if (!running) { pullCardsGh(); kcTry(); } }, 10000); // (2026-12-20) Claude-kártya: ciklustól függetlenül, 20 mp-enként
setTimeout(checkUpdate, Math.min(60000, UPD_MS)); setInterval(checkUpdate, UPD_MS);

// ütemezés (2026-12-11, Zsófi: „a tőzsde fix időben zárja a gyertyát”): a 20 mp-es várakozás helyett 1,5 mp-cel a forduló után indul,
//  és megvárja, hogy az OKX a most zárult 5m gyertyát lezártnak (confirm = 1) adja – ha még nem, 1 mp-enként újrapróbálja (legfeljebb 20 mp)
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitClosed() { const want = Math.floor(Date.now() / 300000) * 300000 - 300000;
  for (let k = 0; k < 20; k++) { try { const r = await (await fetch(`${REST}/api/v5/market/candles?instId=${encodeURIComponent(cfg.instId)}&bar=5m&limit=3`)).json();
      const row = (r.data || []).find(x => +x[0] === want); if (row && row[8] === "1") return k; } catch { /* hálózati hiba: újra */ } await sleep(1000); }
  log("figyelmeztetés", "a lezárt 5m gyertya 20 mp alatt sem jött meg lezártként – a ciklus így is fut"); return -1; }
const next = () => { const now = Date.now(), t = Math.ceil((now - 1500) / 300000) * 300000 + 1500; setTimeout(async () => { for (let k = 0; k < 60 && running; k++) await sleep(500); await cycle(); next(); }   // (2026-12-11) a „lezárt” jelölést már nem várjuk meg – a motor az idő alapján zárja le a gyertyát
  , Math.max(1000, t - now)); };
await cycle(); next();
