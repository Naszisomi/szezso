// Silver bullet kereskedés (HYPE, a 7. „SB” számlán, cross-ban, a rácstól külön) – az 5 perces gyertyákon végigjátszva.
//
// Szabályok (a megbeszéltek szerint):
//  • Ablakok (NY idő): 03–04 (London), 08:30–09:30 (TNY), 10–11 (NY AM), 14–15 (NY PM).
//  • A lényeg: az ár visszatér a kiindulóponthoz. A cél (TP) az ablak Milana-nyitásának első FVG-je (15m, ahogy a
//    Milana rajzolja – gyakorlatilag az iFVG / abandoned baby, amit az ár céloz): London → TLO FVG, NY AM → NYAM FVG,
//    NY PM → TPM FVG; a belépő felőli széle, 2 tickkel előtte.
//    Ha az FVG-n belül rés van (iFVG / abandoned baby: 3 gyertyás FVG vagy két gyertya kanóca közti rés, 15m), azt az ár
//    kitölti és visszaellenőrzi – ilyenkor az a cél: a belépő felől elsőként elért, még ki nem töltött belső rés TÚLSÓ széle
//    (short: az alja, long: a teteje), 2 tickkel előtte. A várakozó megbízás TP-je gyertyánként frissül, teljesüléskor rögzül.
//  • Az ablak első 15m FVG-je a jel: miután kiderült, MINDKÉT irányba kerül limit megbízás –
//    short az FVG fölötti, long az FVG alatti legvastagabb egyezésvonalon (n ≥ 5), az ártól legfeljebb 2,5 15m-ATR-re.
//    Pl. nov. 27. London: short 66,65, long 65,15, mindkettő TP-je a TLO FVG.
//  • A megbízás addig él, amíg egy újabb ablak ugyanabba az irányba új megbízást nem tesz, vagy Ázsia el nem kezdődik.
//    Ha épp nincs megfelelő vonal, a következő ablak kezdetéig keres.
//  • DCA: 3 (1/1/2/4 egység), a belépőn túli következő vastag egyezésvonalakon (nincs 3 $-os korlát; ha nincs vonal, 1 ATR).
//    DCA után a TP: átlagár + ½ ATR, egyben (az első visszatérésnél kiszáll).
//  • v2.7: rész-TP. TP1 = a legközelebbi MÁSIK ablak FVG-je (pl. a London kereskedésnél a következő ablaké, a NY AM-nél a
//    TNY FVG) az átlagár és az eredeti cél között: itt 60 % zár, a maradék pozitív stoppal (átlagár + díjak) fut az eredeti
//    célig (TP2). Ha az ár a TP1-ig sem jut el: DCA, utána a fenti egyben zárás.
//  • Ázsia (20:00–00:00 NY = 02:00–06:00 Budapest) alatt nincs új silver bullet: a kezdetekor a várakozó megbízások
//    törlődnek; a nyitott pozíciók maradnak.
//  • Szűrő (filters.js): a belépő nem teljesül, amíg friss volumendivergencia tiltja (bikás → short, medvés → long), kivéve,
//    ha az ár már 1 ATR-t / a következő vastag vonalig elmozdult, vagy az RSI/KDJ jelez (C2).
//  • Irányonként egyszerre egy silver bullet fut (egy long és egy short lehet egyszerre).
//  • Méret: az SB számla egyenlegéből, a rácséval azonos feltétellel (50 $-os esés/emelkedés se likvidálja), díjak: limit 2 bp.
//  • Ablakonként napló készül (mi történt / miért nem nyílt).
import { nyOffset, milana, MILANA_DEFAULTS } from "./ind/milana.js";
import { UNITS } from "./engine/tradeutil.js";
import { unitFor } from "./grid.js";
import { makeFilter, to15 } from "./filters.js";
import { rsi, kdj } from "./engine/osc.js";
import { makeSz } from "./engine/structs.js";
import { patterns2 } from "./engine/patterns2.js";
import { wyComboScan } from "./engine/wycombo.js";
import { wyRules } from "./engine/wyrules.js";
import { obbbScan } from "./engine/obbb.js";
import { candleScan, CANDLE_GOOD } from "./engine/candles2.js";
import { computeGaps, GAP_DEFAULTS, atr as atrG } from "./engine/gaps.js";
import { allPatterns } from "./engine/patterns.js";
import { bizSignals } from "./engine/bizmintak.js";
import { mostTouched, poiEvents } from "./engine/struct2.js";
import { nyClock } from "./engine/ny.js";
import { volumeProfile } from "./engine/vp.js";
import { liquidityPools } from "./engine/liqmap.js";
import { ipaScan } from "./engine/ipa.js";
import { volumaticOB } from "./engine/vob.js";
import { ewCounts } from "./engine/elliott2.js";
import { matchShapes } from "./engine/mintakep.js";
import { gannEvents, gannTimeScore } from "./engine/gann.js";
import { NAPTAR } from "./naptar-adat.js";
import { bigShapes, bigConfluence } from "./engine/vonalak.js";
import { revOk, revOk1, contOk } from "./engine/patcel.js";

const V0 = {};
const EXT_SIG = { r15: 25, r1h: 40, j: 10 };     // v2.9 (lazítva, az 55 napon mérve): 15m RSI < 25, 1h RSI < 40, 15m J < 10 (long; a short a tükre: > 75, > 60, > 90)
const MAKER0 = 0.0002, ASIA = 20 * 60, SB_UNITS = [1, 1, 1, 2];   // v2.4: az SB lábai 1/1/1/2 egység (a rácson marad az 1/1/2/4)
const WINDOWS = [[180, 240], [510, 570], [600, 660], [840, 900]];                 // percek NY idő szerint
const WNAME = ["London 09–10", "TNY 14:30–15:30", "NY AM 16–17", "NY PM 20–21"], TARGET = ["TLO", "TNY", "NYAM", "TPM"];
const OPENS = [["TWO", 18 * 60, true], ["TDO", 0], ["TAO", 20 * 60 + 30], ["TLO", 2 * 60 + 30], ["TNY", 8 * 60 + 30], ["NYAM", 9 * 60 + 30], ["TPM", 14 * 60 + 30]];

// v4.68 (2026-12-04 – telefonon lefagyott): a szimuláció generátorként fut, 512 gyertyánként visszaadja a vezérlést, így a
//  felület darabolva tudja futtatni (simulateSB = egyben, a régi módon)
export function simulateSB(bars, cfg) { const g = simulateSBGen(bars, cfg); let r = g.next(); while (!r.done) r = g.next(); return r.value; }
export function* simulateSBGen(bars, cfg) {
  const V0_ = cfg.v || V0, V = Object.assign(Object.create(V0_), Object.fromEntries(["oneAcct", "evt", "evtVx", "anc", "ancB", "ancN", "ancGap", "ancX", "ancR", "cfStop", "mr", "mrDir", "mrInv", "mrInvD", "mrRst", "mrB", "mrD", "mrNW", "mrC", "mrZ", "mrZm", "swg", "swgD1", "swgD2", "swgF", "swgSt", "swgR", "cfD1", "cfHM", "cfHMh", "beArm", "tailOwn", "reCap", "gpCap", "sClamp", "fillCap", "gpBud", "patGap", "pgX", "rtUnload", "crashAbsL", "crashAbsS", "tailL", "tailS", "tailStep", "ultraX", "dynL", "dlL", "dlS", "dlAbs", "dlAbsL", "dlAbsS", "dlStep", "dlF", "etap", "etapLeg", "etapMin", "etapX", "etapH", "zoneSz", "zoneMin", "zoneLv", "anchor", "anchorZ", "plusClose", "plusOpp", "coolH", "letraTp", "letraFlt", "letraMin", "letraFltMin", "rkRev", "rkRevTp", "gapDca", "gapDir", "bnc", "bncRev", "revGuard", "cupGap", "cupDir", "cupH", "rkSplit", "d1Tgt", "d1Hold", "d1Min", "d1Inv", "cupAE", "cupBO", "vob", "vobGuard", "cme", "cmeGuard", "cmeExit", "cmeMin", "sigVb", "sigRs", "sigX", "bncTrack", "sbSpace", "sigVbDir", "ts", "lsw", "lswN", "sbL4u", "cupX", "cmeOne", "sz", "szOnly", "szX", "szExt", "szConf", "szSize", "htf", "wyConf", "eqFloor", "noShortZ", "noLongZ", "resv", "trimStr", "xtr", "trimNoRe", "blockT", "boostT", "boostCap", "pnlG", "pnlGF", "maxDca", "dcaW", "dcaStop", "riskPct", "zoneN", "zoneWin", "zoneTol", "patFilt", "patTp", "patStop", "cdl", "vote", "voteBig", "voteX", "voteW", "circ", "circTp", "circUnload", "stink", "stinkMove", "mom", "momMove", "momRev", "momFlip", "momFrac", "swing", "vesz", "reserve", "v5Lev"].filter(k => V0_[k] === undefined && cfg[k] !== undefined).map(k => [k, cfg[k]])));   // v4.58: a szabály-alapértékek a cfg-ből, a V felülírhatja
  // tükrözött piac (globalThis.SZ_ZMIR = C, ár → C/ár): Zsófi abszolút szintjei is tükrözve – a long szintek a short szintek tükörképei és fordítva
  if (globalThis.SZ_ZMIR && (V.dlAbs || V.crashAbsL || V.crashAbsS || V.tailL || V.tailS)) { const C = globalThis.SZ_ZMIR, m = x => x ? C / x : x;
    const aL = V.dlAbsL || [56.6, 38.8, 28.8], aS = V.dlAbsS || [90, 110, 150]; V.dlAbsL = aS.map(m); V.dlAbsS = aL.map(m);
    const cL = V.crashAbsL, cS = V.crashAbsS, tL = V.tailL, tS = V.tailS; V.crashAbsL = m(cS); V.crashAbsS = m(cL); V.tailL = m(tS); V.tailS = m(tL); }
  // kísérlet (V.dcaPct, pl. 0.05): a DCA-lábak távolsága az előző láb árának %-a a fix 3 $ / 4 $ helyett (árszinthez igazodik)
  // V.wyConf (2026-12-05, Zsófi): a Wyckoff-tiltás csak MEGERŐSÍTETT tartományban – az UT-ig a re-akkumuláció és a disztribúció
  //  ugyanúgy néz ki (BC, AR, ST), ezért disztribúció csak UTAD + SOW után, akkumuláció csak Spring + SOS után tilt; előtte semleges.
  //  V.wyConf: 1 = minden belépőnél, vagy a felsorolt helyeken: "sb" (SB-rács), "rsi" (RSI-KDJ), "rev" (reverse), "cup" (csészeőr)
  const wyType = (T, site) => { const wy = cfg.wyAt ? cfg.wyAt(T) : null; if (!wy) return { wy: null, wt: "" };
    if (V.wyConf && (V.wyConf === 1 || String(V.wyConf).split(",").includes(site))) { const e = wy.events || [], ok = wy.dir < 0 ? e.includes("UTAD") && e.includes("SOW") : e.includes("Spring") && e.includes("SOS"); if (!ok) return { wy, wt: "" }; }
    return { wy, wt: wy.type || "" }; };
  const DP = V.dcaPct ?? cfg.dcaPct;   // v4.53: alapból 6 % (Zsófi jóváhagyásával, 2026-12-02)
  const stepD = (prev, usd) => DP ? prev * DP : usd;
  // kísérlet (V.legUnits, pl. [1, 2, 5, 10]): a lábak egységei a 1-1-2-4 helyett (Zsófi saját létrája: 20/40/100/200)
  const LU = V.legUnits || [1, 1, 2, 4];
  const S3 = V.sb3 ?? cfg.sb3, EXTBE = V.extBE ?? cfg.extBE, BEP = cfg.bePlus;
  // v4.0: SB-rács több számlán (körkörösen, számlánként irányonként 2 kör) + a „biztos” belépők a saját számlájukon
  const SLN = V.slotN ?? 2;
  if (V.stink && cfg.sbAccs) cfg = { ...cfg, sbAccs: cfg.sbAccs.filter(a => a !== V.stink) };   // v5: a stink bid számla csak a saját taktikáit kereskedi   // kísérlet: körök száma számlánként és irányonként (alapból 2)
  const S4 = !!(cfg.sbAccs && cfg.sbAccs.length), MULTI = V.sbMulti ?? (S4 || cfg.sbMulti), RISK = V.sbRiskPct ?? cfg.sbRisk, realSub = {};
  let rot = 0;                    // v3.0 SB-szabályok (Zsófi, 2026-11-29)
  let sbDead = false;
  // díjak: alapból futures (limit 0,02 %, piaci 0,05 %); kísérlet: spot (V.maker / V.taker, pl. 0,08 % / 0,10 %)
  const MAKER = V.maker ?? cfg.maker ?? MAKER0, TAKER_ = V.taker ?? cfg.taker ?? MAKER0 * 2.5;                                  // kísérleti változatok (alapból mind ki)
  const trades = [], events = [], logs = [], curve = [], halts = [];
  const START = (cfg.bal || 14571) + (cfg.extStart || 0);
  let real = 0, halted = false;
  if (bars.length < 50) return { trades, events, windows: [] };
  const offs = new Map(), nyMin = t => {
    const h = Math.floor(t / 3600000);
    if (!offs.has(h)) offs.set(h, nyOffset(h * 3600000));
    const d = new Date(t + offs.get(h));
    return { m: d.getUTCHours() * 60 + d.getUTCMinutes(), wd: d.getUTCDay() };
  };
  // 5m ATR(14) → ≈ 15m ATR (×√3)
  const atr = []; let a = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i], p = bars[i - 1] || b, tr = Math.max(b.h - b.l, Math.abs(b.h - p.c), Math.abs(b.l - p.c));
    a = i < 14 ? (a * i + tr) / (i + 1) : (a * 13 + tr) / 14; atr.push(a * 1.73);
  }
  const tick = cfg.tick || 0.001, tk = cfg.tick || 0, f3 = x => +x.toFixed(3);
  // pozitív stop szintje: v3.3-tól a díjak (2 × piaci), a csúszás és BEP $ nyereség felett; előtte nullszaldó
  // V.trueBe (v4.85, Zsófi 2026-12-10 – „elvileg nem zárhatott volna mínuszban”): ha a körnél volt tehermentesítés (leadott DCA-láb),
  //  a pozitív stop és a TP a kör VALÓDI nullszaldós pontjához igazodik (a leadott lábak vesztesége + az eddigi díjak is), nem a
  //  megmaradt pozíció átlagárához – így a kör csak akkor zárhat, ha összességében nem mínuszos. null = nincs teendő.
  //  V.trueBeDays: csak az első tehermentesítés után ennyi napig (utána a régi, átlagár-alapú kilépés).
  //  V.trueBeGap: csak ha a valódi nullszaldó legfeljebb ennyire (arány) van az ártól – ha messzebb, reménytelen: a régi kilépés.
  const trueBe = (t, T, P) => { if (!V.trueBe || !t.trimN || !(t.open > 0)) return null; if (V.trueBeDays && T - t.trimT > V.trueBeDays * 86400000) return null; const net = (t.realized || 0) - (t.fees || 0); if (net >= 0) return null; const L = posStop(t.avg - t.dir * net / t.open, t.dir); if (V.trueBeGap && P > 0 && t.dir * (L - P) / P > V.trueBeGap) return null; return L; };
  const BTK = V.beTk ?? TAKER_, BMK = V.beMk ?? V.beTk ?? MAKER;   // V.beTk (mérés, 2026-12-17): a pozitív stop számolásában használt díj (alapból a valódi díj)
  // (2026-12-17, Zsófi: „Dca igen meg pozitív stop, tp nem” – a valódi entryhez igazítás) élesben a robot megadja a kör VALÓDI tőzsdei átlagárát
  //  (cfg.realAvg); a pozitív stop ebből számol, így a valóságban sem zárhat veszteséggel. A visszatesztben nincs ilyen adat: ott a stratégia átlagára.
  // (2026-12-18 este, Zsófi: „2 hiba javítása, mérés.”) a valódi átlag CSAK a robot tényleges tőzsdei belépése utáni gyertyákra számít (RBT = a most
  //  feldolgozott gyertya zárása): 12-18 17:50-kor a hegy kör papíron rész-TP-zett, a robot 18:00-kor a maradékot nyitotta, 18:05-kor viszont a valódi
  //  átlag visszamenőleg „eltüntette” a 17:50-es rész-TP-t → a stratégia a teljes méretet akarta, és a robot hozzávett még egyszer annyit
  let RBT = null;
  const ravg = t => { const r = cfg.realAvg ? cfg.realAvg(t, RBT) : null; return r > 0 ? r : t.avg; };
  const posStop = (avg, d) => BEP != null ? avg + d * (avg * 2 * BTK + 4 * tick + BEP) : avg + d * (avg * (BMK + BTK) + 2 * tick);
  // kísérlet (V.pctRef, pl. 25): a dolláros célminimumok (0,3 $, 1 $, 1,5 $) az árszinthez igazítva – ennyi $-os árnál érvényes a régi érték
  const FL = (x, p) => V.pctRef ? x * p / V.pctRef : x;
  const lv = {}, lvPrev = {}, m15 = []; let c15 = null;
  // volumendivergenciák 5m-en és 15m-en, a megerősítésük (a swing után 5 gyertya) idejével
  const flt = cfg.filter || makeFilter(bars, to15(bars));
  let win = null, lastWin = null, id = 0, wasAsia = false;
  const live = () => trades.filter(t => !t.ext && (t.state === "vár" || t.state === "aktív"));
  let tNow = 0, liqs = null, floorHits = null;
  const U0 = V.u0 ?? cfg.u0 ?? 1;   // az első láb egysége (a DCA-k 1-2-4)
  // v4.2: számlánkénti tőke és a teljes kitöltéshez szükséges margin (10×) – ha nem fér bele, a Papír fül átpakolást javasol
  function statAt(a, px, t) {
    const op = trades.filter(x => !x.ext && x.sub === a && (x.state === "aktív" || x.state === "vár"));
    const eq = base(a, t) + (realSub[a] || 0) + op.reduce((x, q) => x + (q.state === "aktív" ? q.dir * (px - q.avg) * q.open : 0), 0);
    const full = op.reduce((x, q) => x + q.legs.reduce((y, l) => y + l.units * q.unit * l.p, 0), 0), now = op.reduce((x, q) => x + q.open * px, 0);
    // összeomlás-próba (mint 2025.10.10-én): long −50 % VAGY short +30 % – a kettő nem jön egyszerre, ezért a rosszabbik számít
    // az összeomlás-próba ugyanaz, mint a méretezésnél: a kör belépőjétől −50 % / +30 %, a lezárt tőkére (realizált) vetítve
    const crash = a === cfg.safeAcc ? 0 : Math.max(...[1, -1].map(d => op.filter(q => q.dir === d).reduce((x, q) => x + Math.max(0, crashLoss(q, px)), 0)));
    const cap = base(a, t) + (realSub[a] || 0);
    return { eq, now, full, crash, spare: 0.9 * cap - crash, need: Math.max(0, full / 10 - eq, crash - 0.9 * cap) };
  }
  const needLog = V.needLog ? {} : null;
  // a számla alaptőkéje t-kor: a beállított kezdőegyenleg + az addig rögzített átpakolások
  // kísérlet V.dep (Zsófi, 2026-12-15 – tőketerv: „12 millával kezdünk … 38 dolláros árnál … a maradék 11 milliót 15 dolláros árnál”): árhoz kötött
  //  befizetés – a V.dep [{ px, amt }] szint alá (az ár előbb fölötte járt, majd a gyertya alja eléri) a teljes összeg a számlákra kerül, egyenlően
  //  elosztva; a nettó eredménybe nem számít bele, a méretezésbe és a vészfék alapjába igen
  const DEP = { tot: 0, a: {}, armed: (V.dep || []).map(() => false), done: (V.dep || []).map(() => false), log: [] };
  if (V.cushP && V.depS && bars.length) { const amt = V.depS.amts.reduce((x, y) => x + y, 0), t0 = Math.max(bars[0].t, cfg.startT || 0); DEP.a.P = amt; DEP.tot = amt; DEP.k = V.depS.amts.length;
    const rec = { t: t0, px: null, amt, before: null, after: null, pos: 0, why: "párna-számla: mindkét párna az elejétől fedezet" }; DEP.log.push(rec); (globalThis.__dep = globalThis.__dep || []).push(rec); }
  // v4.98: a párnaszámla („P”) nincs a beállított tőkék között (az élő robotban a pénze befizetésként érkezik) – a hiányzó tőke 0, nem NaN
  const sbal = a => { const v = cfg.subBal ? cfg.subBal(a) : 17000; return Number.isFinite(v) ? v : 0; };
  const base = (a, t) => sbal(a) + (cfg.xfer ? cfg.xfer(a, t) : 0) - (WD[a] || 0) + (DEP.a[a] || 0);
  // kísérlet V.wdr (Zsófi, 2026-12-13 – „félreteszünk a nyereségből … a kivett pénz is benne van?”): havi kivét – minden hónap elején az előző hónap
  //  realizált nyereségének V.wdr-része (ha pozitív) lekerül a számláról (WD); így sem a méretezésben, sem fedezetként nem szerepel (likvidáció nem viheti).
  //  A nettó eredmény a kivett pénzt is tartalmazza; wdSum = összesen kivett összeg.
  var WD = {}, WM0 = {}, WMON = null, wdSum = 0, wdLog = null;
  // összeomlás-próba egy körre (long −50 %, short +30 % a ref. árhoz képest, a ki nem töltött lábakkal együtt)
  // V.beArm (2026-12-07, Zsófi: „ez miért lett ilyen negatív?”): a pozitív stop csak akkor élesedik, ha a gyertya ZÁRÁSA még a nyereséges
  //  oldalán van – különben a piac fölé (long) tett stop a következő gyertya nyitóján azonnal, mínuszban teljesült (12.05. 14:10, −57 $)
  const crashPx = t => { const r0 = t.crashRef ?? (t.legs && t.legs[0] ? t.legs[0].p : t.avg); let cp = r0 * (t.dir > 0 ? 1 - (V.crashDn ?? cfg.crashDn ?? 0.5) : 1 + (V.crashUp ?? cfg.crashUp ?? 0.3));
    if (t.dir > 0 && V.crashAbsL) cp = Math.max(cp, Math.min(V.crashAbsL, r0 * 0.5)); if (t.dir < 0 && V.crashAbsS) cp = V.sClamp === "mix" ? (r0 < (V.sMixP ?? 60) ? r0 * 2.5 : Math.max(V.crashAbsS, r0 * 2)) : Math.max(r0 * (V.sClamp ?? 1.5), Math.min(V.crashAbsS, r0 * 2.5)); return cp; };
  const crashLoss = (t, ref) => { const r0 = t.crashRef ?? (t.legs && t.legs[0] ? t.legs[0].p : ref); let cp = r0 * (t.dir > 0 ? 1 - (V.crashDn ?? cfg.crashDn ?? 0.5) : 1 + (V.crashUp ?? cfg.crashUp ?? 0.3));
    // V.crashAbsL / V.crashAbsS (Zsófi, 2026-12-07 – „a piac hullámokban mozog, nincs 80 %-os esés egy nap alatt”): a méretezés a legmélyebb valószerű
    //  szinthez (long 25, short 150) igazodik, ha a belépő legalább 5 %-ra van tőle; különben a százalékos krach-próba marad
    //  2026-12-07 javítás: a szint csak akkor számít, ha a belépőhöz képest valóban mély (long legalább −50 %, short legalább +50 %); közelebbi
    //  szintnél (pl. a 2025-ös 30-as árak és a 25) a −50 % / +50 % a próba – különben a méret abszurd nagy lett
    if (t.dir > 0 && V.crashAbsL) cp = Math.max(cp, Math.min(V.crashAbsL, r0 * 0.5)); if (t.dir < 0 && V.crashAbsS) cp = V.sClamp === "mix" ? (r0 < (V.sMixP ?? 60) ? r0 * 2.5 : Math.max(V.crashAbsS, r0 * 2)) : Math.max(r0 * (V.sClamp ?? 1.5), Math.min(V.crashAbsS, r0 * 2.5)); /* V.sClamp = "mix" (Zsófi, 2026-12-07 – „Kevert”): 60 alatti short belépőnél a stresszár belépő +150 %, 60 fölött a 150-es szint, de legalább belépő +100 % */ /* V.sClamp = 2: a long −50 % tükörképe +100 % (ár → C/ár) */ let q = t.open || 0, c = (t.open || 0) * (t.avg || 0);
    // V.cfStop (Zsófi, 2026-12-09 – „javítsd, mérd le”): a stoppal védett kör (pozitív stop a rész-TP / nullszint után, vagy kemény stop)
    //  a krach-keretbe csak a STOPIG számít – a stopon túli lábak és a stopon túli zuhanás nem terheli a keretet, így mellette más körök is
    //  rendes méretben nyílhatnak (12-08: a London long létrája miatt a délutáni minta + rés long csak 0,1 HYPE lett)
    if (t.anc && t.ancLim > 0) cp = t.ancLim2 > 0 ? t.ancLim2 : t.ancLim;   // a horgony a keretbe csak a következő 1D Volumatic OB-ig számít (ott cserélődik)
    if (V.cfStop) { const sp = t.stop != null && (t.tp1Hit || t.be) ? t.stop : t.hs; if (sp != null && sp > 0 && t.dir * (sp - cp) > 0) cp = sp; }
    t.legs.forEach((l, k) => { if (k >= (t.filled || 0) && t.dir * (l.p - cp) > 0) { q += l.units * t.unit; c += l.units * t.unit * l.p; } });
    return q > 0 ? -t.dir * (cp - c / q) * q : 0; };
  // a méret felső határa: a számla összes köre + az új kör együtt is túlélje az összeomlást (a tőke 90 %-áig)
  // V.oneAcct (Zsófi, 2026-12-08 – „a valóságban egy számlán, virtuálisan az eredeti koncepció szerint”): a virtuális számlák köreit EGY
  //  cross számla fedezi – a krach-keret a teljes tőkére és MINDEN azonos irányú körre szól, a likvidáció is a közös tőkén számolódik
  // V.cushP (Zsófi, 2026-12-17 – „a puffert sem kellene ki- és bepakolászni, egyszerűen külön virtuális számlaként kellene kezelnie mindkettőt a
  //  robotnak”): mindkét párna az elejétől a közös cross számlán van, egy külön virtuális „P” számlán – fedezet a likvidáció ellen, de a rendes körök
  //  méretezésében és a krach-keretében nem szerepel; a tömeges skalp ezen a számlán fut (saját eredménnyel).
  const SUBS1 = () => [...new Set(trades.filter(t => t.sub && !t.ext).map(t => t.sub).concat(cfg.sbAccs || []).concat(V.cushP ? ["P"] : []))];
  const SAJ = (a, c) => !!a.card !== !!c && trades.some(x => x.card && x.saj);   // más csoport (kártyás ↔ saját) – külön keret
  const crashCapUnit = (sub, dir, legs, ref, eq) => { if (!(V.crashCap ?? cfg.crashCap)) return Infinity;
    if (V.zsSepP && sub === "P") { const oth = trades.filter(t => !t.ext && t.sub === "P" && t.zs5 && t.dir === dir && (t.state === "aktív" || t.state === "vár")).reduce((x, t) => x + Math.max(0, crashLoss(t, ref)), 0), one = crashLoss({ dir, legs, unit: 1, filled: 0, open: 0 }, ref); return one > 0 ? Math.max(0, ((V.crashEq ?? cfg.crashEq ?? 0.9) * eq - oth) / one) : Infinity; }
    if (V.oneAcct) eq = SUBS1().filter(a => a !== "P").reduce((x, a) => x + sizeEq0(a, tNow), 0) || eq;
    const other = trades.filter(t => !t.ext && !SAJ(t, false) && !t.hg && !t.msc && (!t.hegy || HEGYCC) && (V.oneAcct || t.sub === sub) && !(V.zsSepP && t.zs5 && t.sub === "P") && t.dir === dir && !(CCX && t.evt) && (t.state === "aktív" || t.state === "vár")).reduce((x, t) => x + Math.max(0, crashLoss(t, ref)), 0);
    const one = crashLoss({ dir, legs, unit: 1, filled: 0, open: 0 }, ref); return one > 0 ? Math.max(0, ((V.crashEq ?? cfg.crashEq ?? 0.9) * eq - other) / one) : Infinity; };
  // v4.2: számlánkénti cross likvidáció (Fő, Al1–Al4, SB): ha a számla saját tőkéje a gyertya legrosszabb árán a fenntartási
  // margin (a pozíció értékének 1 %-a) alá esik, a számla összes köre ott zárul. Óvatos: a gyertyán belül előbb a rossz irány jön.
  // az utolsó 12 db 5m gyertya (1 óra) legnagyobb ellenünk menő mozgása arányban (long: csúcstól a mostani aljig)
  const panicAt = (i, d) => { let x = d > 0 ? -Infinity : Infinity; for (let k = Math.max(0, i - 11); k <= i; k++) x = d > 0 ? Math.max(x, bars[k].h) : Math.min(x, bars[k].l);
    return d > 0 ? (x - bars[i].l) / x : (bars[i].h - x) / x; };
  // kísérlet (V.eqMark): az új kör méretezése a számla PIACI tőkéjéből (a nyitott körök nem realizált mínuszával csökkentve),
  // hogy egy beragadt kör mellett ne nyíljon túl nagy új; alapból a realizált tőke számít
  var RESV = {}, RD0 = {}, RDAY = null, GRP = new Map(), VZ = null;   // v5: napi tartalék, körkörös csoportok, vészjelző (var: TDZ)
  // V.eqFrac (2026-12-10, Zsófi: „Mehet” – egy számla): a kör a tőke ennyi részéhez méreteződik (0,5 = mint a két 51 ezres virtuális számla);
  //  a krach-keret a teljes tőkét nézi (sizeEq0)
  // V.szCap (2026-12-15, tőketerv): a méretezés alapja egy rögzített teljes tőke ($, a számlák között egyenlően), nem a ténylegesen befizetett;
  //  V.tkX (v4.95, „tőketerv”): ugyanez arányként – a méretezés alapja az INDULÓ tőke (a be- és kifizetések nélkül) × V.tkX (23/12: 12 millió a számlán, 23-hoz méretezve);
  //  a befizetések (V.dep, V.depS, kézi átvezetés) így csak a fedezetet növelik, a méretet nem
  const sizeEq = (a, t) => sizeEq0(a, t) * (V.eqFrac ?? 1);
  // kísérlet V.keep (Zsófi, 2026-12-13 – „mindig félreteszünk valamennyit a nyereségből”): a realizált nyereség V.keep-része (pl. 0,5) nem számít
  //  bele a méretezésbe (és így a krach-keretbe sem) – félretett puffer, ami az eredeti tőkét védi
  const sizeEq0 = (a, t) => { if (a === "P" && V.zsSepP) return Math.max(0, base("P", t) + (realSub.P || 0)) * (V.zsPx ?? 1); const r = (V.szCap ? V.szCap / ((cfg.sbAccs || []).length || 1) : V.tkX ? sbal(a) * V.tkX : base(a, t)) + (realSub[a] || 0) - (V.keep ? V.keep * Math.max(0, realSub[a] || 0) : 0) - (V.reserve && a !== V.stink ? (RESV[a] || 0) : 0); if (!V.eqMark) return r; const u = trades.filter(x => !x.ext && x.sub === a && x.state === "aktív" && x.open > 0).reduce((y, x) => y + x.dir * (lastPx - x.avg) * x.open, 0); return r + Math.min(0, u); };
  let lastPx = bars[0] ? bars[0].c : 0;
  // kísérlet (V.gpDca; Zsófi, 2026-12-02): DCA a friss 10/10-es golden pocketre – amikor egy DCA-láb tölt, és az ár és az
  // átlagár között (legfeljebb 3 ATR-re a töltés fölött / alatt) van friss 10/10-es golden pocket, a láb mérete akkora, hogy az
  // új átlagár a GP vonala elé kerüljön; a cél ekkor a GP vonala előtt (0,1 ATR). A méret felső határa a kör még hátralévő
  // (tervezett) lábainak összege – így nem lesz nagyobb a kockázat, mint a terv. Friss: a GP-t adó napi gyertya óta az ár nem
  // járt a zónában. 10/10: a napi gyertya terjedelme ≥ 160 %-a a 10 napos átlagos napi terjedelemnek (struct2.goldenPocketZones).
  const GPD = V.gpDca ?? cfg.gpDca, GDAY = [];
  let gpToday = null;
  if (GPD) { for (const x of bars) { const k = x.t - x.t % 86400000, g = GDAY[GDAY.length - 1]; if (!g || g.t !== k) GDAY.push({ t: k, o: x.o, h: x.h, l: x.l, c: x.c }); else { g.h = Math.max(g.h, x.h); g.l = Math.min(g.l, x.l); g.c = x.c; } } }
  const gpZones = t => { const k0 = t - t % 86400000, done = GDAY.filter(x => x.t + 86400000 <= k0).slice(-30); if (done.length < 12) return [];
    const adr = i => { let s2 = 0, n = 0; for (let q = Math.max(0, i - 9); q <= i; q++) { s2 += done[q].h - done[q].l; n++; } return s2 / n; }, half = adr(done.length - 1) * 0.03 / 2, out = [];
    for (let i = Math.max(0, done.length - 20); i < done.length; i++) { const x = done[i], cs = x.h - x.l, A = adr(i); if (!(A > 0) || cs / A < ({ 10: 1.6, 9: 1.4, 8: 1.2, 7: 1.0 })[V.gpMin ?? cfg.gpMin ?? 10]) continue;
      const mid = x.l + cs * 0.559, z = { lower: mid - half, upper: mid + half, t: x.t };
      let fresh = true; for (let q = i + 1; q < done.length && fresh; q++) if (done[q].l <= z.upper && done[q].h >= z.lower) fresh = false;
      if (fresh && gpToday && gpToday.l <= z.upper && gpToday.h >= z.lower) fresh = false;
      if (fresh) out.push(z); }
    return out; };
  // bővítés (V.dcaSrc = ["GP", "GY", "VP"]; Zsófi, 2026-12-02): a DCA-szint lehet friss GP (V.gpMin-től), a leggyakoribb ár (GY,
  // struct2.mostTouched: 1h és 15m, az utolsó 200 gyertya) vagy a VPOC (vp.volumeProfile: 1h és 15m, az utolsó 100 gyertya) –
  // óránként újraszámolva, csak a lezárt gyertyákból; a mostani ár alatt (long) a legközelebbi, legfeljebb V.gpDist-re.
  const SRC = V.dcaSrc ?? cfg.dcaSrc ?? ["GP"], LH = [], LM = [], LHi = new Map(), LMi = new Map(), lvlCache = new Map();
  if (GPD && SRC.some(x => x !== "GP")) { for (const [arr, ms, ix] of [[LH, 3600000, LHi], [LM, 900000, LMi]]) { for (const x of bars) { const k = x.t - x.t % ms, g = arr[arr.length - 1]; if (!g || g.t !== k) arr.push({ t: k, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v || 0, done: true }); else { g.h = Math.max(g.h, x.h); g.l = Math.min(g.l, x.l); g.c = x.c; g.v += x.v || 0; } } arr.forEach((y, k) => ix.set(y.t + ms, k)); } }
  // POI (RBME, a Pine POI indikátorból – struct2.pois): a NY 11:00–13:30 sáv közepe; a sáv végétől látszik, és az első érintéskor
  // törlődik (az érintés csak a sáv vége után 870 perccel – pénteken +2 nappal – számít); egyszerre legfeljebb 10
  const POIL = [];
  if (GPD && SRC.includes("POI")) { let h = null, l = null, prev = false; const act = [];
    for (const b of bars) { const { m, wd } = nyMin(b.t), inS = m >= 660 && m < 810;
      if (inS && !prev) { h = b.h; l = b.l; } else if (inS) { h = Math.max(h, b.h); l = Math.min(l, b.l); }
      if (!inS && prev && h !== null) { const o = { lvl: (h + l) / 2, from: b.t, active: b.t + 870 * 60000 + (wd === 5 ? 2 * 86400000 : 0), gone: Infinity }; POIL.push(o); act.push(o); h = l = null; while (act.length > 10) { act[0].gone = Math.min(act[0].gone, b.t); act.shift(); } }
      for (let k = act.length - 1; k >= 0; k--) { const o = act[k]; if (b.t >= o.active && b.l <= o.lvl && b.h >= o.lvl) { o.gone = b.t; act.splice(k, 1); } }
      prev = inS; } }
  const lvlAt = t => { const T = t - t % 3600000; if (lvlCache.has(T)) return lvlCache.get(T); const out = [];
    for (const o of POIL) if (o.from <= t && o.gone > t) out.push({ p: o.lvl, src: "POI (RBME)" });
    const k1 = LHi.get(T), k2 = LMi.get(T);
    for (const [arr, k, nm] of [[LH, k1, "1h"], [LM, k2, "15m"]]) { if (k == null || k < 210) continue;
      if (SRC.includes("GY")) { const g = mostTouched(arr.slice(k - 199, k + 1), 200, 100); if (g) out.push({ p: g, src: "gyakori ár " + nm }); }
      if (SRC.includes("VP")) { const v = volumeProfile(arr.slice(k - 99, k + 1), tick); if (v && v.poc) out.push({ p: v.poc, src: "VPOC " + nm }); } }
    lvlCache.set(T, out); return out; };
  // 2. értelmezés (V.gpDca = "at"): a következő DCA-láb a friss 10/10-es GP-re kerül (a vonal elé), ha az a mostani ár és a
  // következő láb között, vagy legfeljebb V.gpDist-re alatta van; a mérete akkora, hogy az új átlagár a GP fölé ≈ 1 %-ra kerüljön
  // (felső határ: a hátralévő tervezett lábak összege). A cél ezután a rendszer szokásos DCA utáni célja.
  // V.gpOrd (2026-12-19 – a v5.02-ben talált hiba: 2025-12-05 a golden pocket-láb a mélyebb lábak ALÁ került, a létra fordított sorrendű lett):
  //  a GP-elhelyezés után a még ki nem töltött lábak (k-tól) ár szerint sorba rendeződnek (a kör iránya szerint) – a méretük a szintjükkel együtt mozog
  function gpSort(t, k) { const d = t.dir, L = t.legs.slice(k).sort((x, y) => d * (y.p - x.p)); for (let j = 0; j < L.length; j++) t.legs[k + j] = L[j]; }
  const gpPlace = (t, b) => { if (GPD !== "at" || t.swg || t.ext || t.hg || t.ido || t.rec || t.gpPlaced || t.filled < 1 || t.filled >= 4 || !t.avg) return;
    const d = t.dir, k = t.filled, P = b.c, a = t.atr || 0.4, dist = (V.gpDist ?? cfg.gpDist ?? 0.08) * P;
    const cand = [...(SRC.includes("GP") ? gpZones(b.t).map(z => ({ G: d > 0 ? z.upper + 0.1 * a : z.lower - 0.1 * a, src: `friss golden pocket (≥ ${V.gpMin ?? cfg.gpMin ?? 10}/10)` })) : []),
      ...lvlAt(b.t).map(l => ({ G: l.p + d * 0.1 * a, src: l.src }))];
    const zs = cand.filter(o => d * (P - o.G) > 0 && d * (P - o.G) <= dist && d * (t.avg - o.G) > 0 && !(V.gpOrd2 && t.legs[k] && d * (o.G - t.legs[k].p) <= 0)).sort((x, y) => d * (y.G - x.G));
    const o = zs[0]; if (!o) return;
    // kísérlet V.gpTgt (Zsófi, 2026-12-13): az új átlag a GP fölé ennyire kerüljön (alap 0,01 = 1 %); V.gpRem („ne használhassa fel az összeset”):
    //  a GP-láb legfeljebb a hátralévő tervezett keret ekkora részét viheti el (alap 1), a többi a mélyebb lábakon marad
    const tgt = o.G * (1 + d * (V.gpTgt ?? 0.01)), Q = t.open, A0 = t.avg; if (!(d * (A0 - tgt) > 0)) return;
    const qNeed = Q * d * (A0 - tgt) / (d * (tgt - o.G)); let rem = 0; for (let j = k; j < t.legs.length; j++) rem += t.legs[j].units * t.unit;
    // V.lvlSize = "leg": a nem-GP szinteken (GY, VPOC) csak a soron következő láb mérete (a láb csak az árszintre kerül)
    const q = (V.lvlSize ?? cfg.lvlSize) === "leg" && !/golden/.test(o.src) ? Math.min(qNeed, t.legs[k].units * t.unit) : Math.min(qNeed, rem * (V.gpRem ?? 1)); if (!(q > 0)) return;
    // V.gpCap = x (Zsófi, 2026-12-07 – „a koncentrációt kell javítani”): a GP csak ÁTHELYEZI a soron következő DCA-lábat (a te fix létrádból a
    //  legközelebbit), legfeljebb x-szeres méretre; a mélyebb fix lábak megmaradnak (a többlet arányosan tőlük jön). A láb így nem 6 egység lesz.
    if (V.gpCap) { const uk = t.legs[k].units * t.unit, qq = Math.min(Math.max(qNeed, uk), V.gpCap * uk, rem); if (!(qq > 0)) return;
      let extra = qq - uk; const deep = t.legs.slice(k + 1), dU = deep.reduce((x, l) => x + l.units, 0) * t.unit;
      for (const l of deep) l.units = dU > 0 ? Math.max(0, l.units - extra * (l.units * t.unit / dU) / t.unit) : 0;
      const old = t.legs[k]; t.legs[k] = { p: o.G, why: `DCA${k} a(z) ${o.src} szintjén (${f3(o.G)}) – a ${f3(old.p)}-es láb áthelyezve, ${f3(qq)} db (golden pocket DCA, gpCap ${V.gpCap})`, units: qq / t.unit };
      if (V.gpOrd) gpSort(t, k); t.gpPlaced = true; t.gpLeg = true; wlog(t, `${side(d)} DCA${k} → golden pocket ${f3(o.G)}, ${f3(qq)} db (áthelyezés)`); return; }
    const restU = t.legs.slice(k).reduce((x, l) => x + l.units, 0), left = rem - q, L0 = V.gpBud ? crashLoss(t, P) : null;
    t.legs.splice(k, 0, { p: o.G, why: `DCA${k} a(z) ${o.src} szintjén (${f3(o.G)}), az átlagár ≈ 1 %-ra fölé – golden pocket DCA`, units: q / t.unit });
    for (let j = k + 1; j < t.legs.length; j++) t.legs[j].units = restU > 0 ? t.legs[j].units / restU * left / t.unit : 0;
    t.legs = t.legs.slice(0, 4);
    // 2026-12-07 javítás (V.dynL): a GP-láb nem növelheti a krach-próba veszteségét (a tükörpiaci likvidálás oka: 6 egység a sekélyebb GP-n);
    //  túllépésnél előbb a mélyebb lábak csökkennek, ha az sem elég, a GP-láb is – a teljes mennyiség így kisebb lehet, a kockázat nem nagyobb a tervnél
    if (L0 != null && crashLoss(t, P) > L0 + 1e-9) { const u1 = t.legs.map(l => l.units), sc = f => { for (let j = k + 1; j < t.legs.length; j++) t.legs[j].units = u1[j] * f; };
      sc(0); if (crashLoss(t, P) <= L0) { let lo = 0, hi = 1; for (let it = 0; it < 30; it++) { const m = (lo + hi) / 2; sc(m); if (crashLoss(t, P) > L0) hi = m; else lo = m; } sc(lo); }
      else { let lo = 0, hi = u1[k]; for (let it = 0; it < 30; it++) { const m = (lo + hi) / 2; t.legs[k].units = m; if (crashLoss(t, P) > L0) hi = m; else lo = m; } t.legs[k].units = lo; }
      t.legs[k].why += " (a krach-keret szerint csökkentve)"; } if (V.gpOrd) gpSort(t, k); t.gpPlaced = true; t.gpLeg = true; wlog(t, `${side(d)} DCA${k} → golden pocket ${f3(o.G)}, ${f3(q)} db`); };
  const gpAdjust = (t, k, P, b) => { if (!GPD || GPD === "at" || t.swg || t.ext || t.hg || t.ido || t.rec || k < 1 || t.filled < 1 || !t.avg) return;
    const d = t.dir, a = atr[Math.min(atr.length - 1, Math.max(0, bars.indexOf ? 0 : 0))] || t.atr || 0.4, A0 = t.avg, Q = t.open;
    const zs = gpZones(b.t).map(z => ({ z, G: d > 0 ? z.lower - 0.1 * (t.atr || 0.4) : z.upper + 0.1 * (t.atr || 0.4) })).filter(o => d * (o.G - P) > 0 && d * (A0 - o.G) > 0 && Math.abs(o.G - P) <= (V.gpDist ?? cfg.gpDist ? (V.gpDist ?? cfg.gpDist) * P : 3 * (t.atr || 0.4))).sort((x, y) => d * (x.G - y.G));
    const o = zs[0]; if (!o) return;
    const Gav = o.G - d * 0.002 * o.G, qNeed = Q * d * (A0 - Gav) / (d * (Gav - P)); if (!(qNeed > 0)) return;
    let rem = 0; for (let j = k; j < t.legs.length; j++) rem += t.legs[j].units * t.unit;
    let q = Math.min(qNeed, rem, V.gpCap ? V.gpCap * t.legs[k].units * t.unit : Infinity); const u0 = t.legs.map(l => l.units), restU = t.legs.slice(k + 1).reduce((x, l) => x + l.units, 0);
    const setQ = (qq, lf) => { t.legs[k].units = qq / t.unit; for (let j = k + 1; j < t.legs.length; j++) t.legs[j].units = restU > 0 ? u0[j] / restU * lf / t.unit : 0; };
    // 2026-12-07 javítás (V.dynL): a GP-láb nem növelheti a krach-próba veszteségét – a mélyebb egységek sekélyebbre húzása többet veszít a
    //  stresszáron, ez okozta a tükörpiaci likvidálást. Ilyenkor a mélyebb lábak csökkennek (a teljes mennyiség kisebb lesz), és ha ez sem elég, a GP-láb is.
    if (V.gpBud) { const L0 = crashLoss(t, P); setQ(q, 0); const La = crashLoss(t, P); setQ(q, rem - q); const Lb = crashLoss(t, P);
      if (Lb > L0 + 1e-9) { if (La <= L0) { const lf = (rem - q) * (L0 - La) / Math.max(Lb - La, 1e-12); setQ(q, lf); }
        else { let lo = u0[k] * t.unit, hi = q; for (let it = 0; it < 30; it++) { const m = (lo + hi) / 2; setQ(m, 0); if (crashLoss(t, P) > L0) hi = m; else lo = m; } q = lo; setQ(q, 0); } } }
    else setQ(q, rem - q);
    t.legs[k].why += ` → golden pocket (10/10, friss) ${f3(o.G)} felé méretezve`;
    t.gpTp = o.G; wlog(t, `${side(d)} DCA${k} a golden pocketre: ${f3(q)} db, cél ${f3(o.G)}`); };
  // kísérlet (V.useFund; 2026-12-02): funding – óránként (a FUND táblából: óra → ráta), minden nyitott pozícióra:
  // fizetés = irány × ráta × nyitott mennyiség × ár (pozitív rátánál a long fizet, a short kap). A tablet a plans.js-ből kapja (cfg.fund).
  const FUND = (cfg.fund && Object.keys(cfg.fund).length ? cfg.fund : null) || (V.useFund ? (globalThis.szezsoFund || null) : null); let fundSum = 0;
  const liqSeen = new Set(), minEq = {};
  // kísérlet (V.crashDca: "10" | "ob" | "first"; Zsófi, 2026-12-02): zuhanáskor (a zuhanásőr bekapcsol) a hátralévő DCA-lábak
  // fix helyre kerülnek: "10" = az előző töltéstől 10 $-onként; "ob" = az 1W volumetrikus order blokkok POC-jára (a blokk
  // képződési heteinek 5m volumenprofiljából; csak ha a becsült delta – zöld 5m gyertya = vétel – a mi irányunkba mutat);
  // "first" = lábanként a kettő közül a közelebbi. Mindig a vonal előtt 0,1 $-ral. Lábanként a méret legfeljebb akkora,
  // hogy további 10 $ ellenmozgásnál se fogyjon el a számla (a fenntartási margin fölött maradjon).
  const CD = V.crashDca, WOB = [];
  if (CD && CD !== "10") {
    const W = 7 * 86400000, wk = t => Math.floor((t + 3 * 86400000) / W), wb = [];
    for (let k = 0; k < bars.length; k++) { const x = bars[k], w = wk(x.t); let y = wb[wb.length - 1];
      if (!y || y.w !== w) { y = { w, t: w * W - 3 * 86400000, o: x.o, h: x.h, l: x.l, c: x.c, i0: k, i1: k }; wb.push(y); } else { y.h = Math.max(y.h, x.h); y.l = Math.min(y.l, x.l); y.c = x.c; y.i1 = k; } }
    let at = 0;
    for (let k = 0; k < wb.length; k++) { const y = wb[k], p = wb[k - 1] || y, tr = Math.max(y.h - y.l, Math.abs(y.h - p.c), Math.abs(y.l - p.c)); at = k < 14 ? (at * k + tr) / (k + 1) : (at * 13 + tr) / 14; y.atr = at; }
    for (let k = 2; k < wb.length; k++) {
      const b0 = wb[k], b1 = wb[k - 1], b2 = wb[k - 2], end = b0.t + W; if (k < 4) continue;
      const mk = (bull, top, bot) => { const bin = 0.05, prof = new Map(); let dl = 0, vol = 0;
        for (let q = b2.i0; q <= b0.i1; q++) { const x = bars[q], tp = (x.h + x.l + x.c) / 3; if (tp < bot || tp > top) continue; const v = x.v || 0, key = Math.round(tp / bin);
          prof.set(key, (prof.get(key) || 0) + v); vol += v; dl += x.c >= x.o ? v : -v; }
        if (!vol) return; let pk = null, pv = -1; for (const [kk, v] of prof) if (v > pv) { pv = v; pk = kk; }
        WOB.push({ bull, top, bot, poc: pk * bin, delta: dl, vol, from: end, k }); };
      if (b2.h < b0.l && b2.h < b1.h && b2.l < b0.l && (b0.l - b2.h) / b0.l * 100 > 0.5) mk(true, b2.h, b2.h - b0.atr);
      if (b2.l > b0.h && b2.l > b1.l && b2.h > b0.h && (b2.l - b0.h) / b2.l * 100 > 0.5) mk(false, b2.l + b0.atr, b2.l);
    }
    // érvényesség: azóta egy lezárt heti gyertya sem ment teljesen a blokkon túl (BigBeluga: bika blokk törött, ha a hét csúcsa az alja alatt)
    for (const o of WOB) { o.dead = Infinity; for (const y of wb) if (y.t >= o.from && y.t + W <= bars[bars.length - 1].t && (o.bull ? y.h < o.bot : y.l > o.top)) { o.dead = y.t + W; break; } }
  }
  // kísérlet (Zsófi, 2026-12-02; mérés: teszt/mintacel.mjs): a Minták v2 céljai 15m/1h/4h/1D-n, az 5m gyertyákból.
  //  V.patTp: a nyitott kör TP-je a közelebbi, még el nem ért, azonos irányú mintacél (a cél jó kilépő – utána a továbbfutás átlagosan
  //           rosszabb a véletlennél); kivétel, ahol a mérés szerint a cél után inkább továbbfut (pl. 1h csésze füllel).
  //  V.patRev: a célnál ellenirányú kör (RSI-KDJ-szerű méretezés, a v4.53 DCA-létra), csak a mindkét félévben pozitív mintacsaládoknál;
  //           cél: a belépőtől 2 × a minta idősíkjának ATR-je.
  const PT = [];
  if (V.patTp || V.patRev) {
    const ag = ms => { const m = []; for (const x of bars) { const k = x.t - x.t % ms, g = m[m.length - 1]; if (!g || g.t !== k) m.push({ t: k, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v || 0, done: true }); else { g.h = Math.max(g.h, x.h); g.l = Math.min(g.l, x.l); g.c = x.c; g.v += x.v || 0; } } return m; };
    const fam = nm => nm.replace(/ – .*/, "").replace(/ (Adam|Eve) & (Adam|Eve)/, "").replace(/ fül (alja|teteje) .*/, "");
    const idx = t => { let lo = 0, hi = bars.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (bars[m].t < t) lo = m + 1; else hi = m; } return lo; };
    for (const [tf, ms] of [["15m", 900000], ["1h", 3600000], ["4h", 14400000], ["1D", 86400000]]) {
      const B = ag(ms); if (B.length < 60) continue; B.pop();                 // az utolsó (futó) gyertya nem lezárt
      let A = null; const AT = B.map((x, k) => { const p = B[k - 1] || x, tr = Math.max(x.h - x.l, Math.abs(x.h - p.c), Math.abs(x.l - p.c)); return A = A == null ? tr : A + (tr - A) / 14; });
      const r = patterns2(B, ms / 1000, Infinity, { flag2: V.flag2 });
      for (const x of r.sig) { if (/CRT|Turtle/.test(x.name)) continue; const k = B.findIndex(y => y.t === x.t), T = x.t + ms, f = fam(x.name);
        const o = { tf, fam: f, d: x.dir, T, tgt: x.target, stop: x.stop, A: AT[k], cont: contOk(tf, f, x.dir), rev: (V.patOOS ? revOk1 : revOk)(tf, f, x.dir), hitT: Infinity, endT: Infinity, why: `${tf} ${x.name}` };
        for (let j = idx(T); j < bars.length; j++) { const y = bars[j]; if (x.dir > 0 ? y.l <= o.stop : y.h >= o.stop) { o.endT = y.t; break; } if (x.dir > 0 ? y.h >= o.tgt + tick : y.l <= o.tgt - tick) { o.hitT = o.endT = y.t; break; } }
        PT.push(o); }
    }
    PT.sort((a, b) => a.T - b.T);
  }
  // kísérlet (V.ido = kockázat a teljes tőke arányában, pl. 0.01; Zsófi, 2026-12-02; mérés: teszt/ido.mjs, teszt/stopos.mjs):
  // „gyors esés long”: 1h záráskor, ha 24 órán belül ≥ 12 % vagy 48 órán belül ≥ 15 % volt az esés a csúcstól → long piaci áron,
  // DCA NÉLKÜL, szerkezeti stop (az utolsó 3 óra alja − 0,1 ATR), +1R-nél pozitív stop, cél 3R, 72 órás időstop. A V.idoAcc
  // (alapból az SB) számlán; egyszerre legfeljebb 2, 4 óránál sűrűbben nem. Vészfék: a modul havi vesztesége a hónap eleji teljes
  // tőke 10 %-a fölött → a hónap végéig áll; 5 vesztes egymás után → 24 óra szünet.
  const IDO = V.ido ?? cfg.ido, IDOM = V.idoMode ?? cfg.idoMode, IDOTP = V.idoTp ?? cfg.idoTp ?? 0.03, IACC = V.idoAcc || cfg.safeAcc || "SB", IH = [], IHi = new Map();
  if (IDO) { for (const x of bars) { const k = x.t - x.t % 3600000, g = IH[IH.length - 1]; if (!g || g.t !== k) IH.push({ t: k, o: x.o, h: x.h, l: x.l, c: x.c }); else { g.h = Math.max(g.h, x.h); g.l = Math.min(g.l, x.l); g.c = x.c; } }
    let a = null; IH.forEach((x, k) => { const p = IH[k - 1] || x, tr = Math.max(x.h - x.l, Math.abs(x.h - p.c), Math.abs(x.l - p.c)); x.atr = a = a == null ? tr : a + (tr - a) / 14; IHi.set(x.t + 3600000, k); }); }
  // kísérlet (V.patEnt: "uj" | "regi" | "mind"; Zsófi, 2026-12-02; mérés: teszt/mintahasonlit.mjs): a mért, mindkét évben pozitív
  // 1h-s minták belépőként, DCA-körként (mint a gyors esés), TP a minta célja (a vonal előtt), ha az ≥ 0,5 ATR, különben +3 %.
  //  új: gyémánt kitörés felfelé, csésze füllel kitörés, megafon felső széléről (short), emelkedő ék kitörés felfelé
  //  régi (a Pine-alapú felismerő): fordított fej-váll, emelkedő háromszög (long)
  const PE = [], PEi = new Map(), PXi = new Map();
  if (V.patEnt) { const H = []; for (const x of bars) { const k = x.t - x.t % 3600000, g = H[H.length - 1]; if (!g || g.t !== k) H.push({ t: k, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v || 0, done: true }); else { g.h = Math.max(g.h, x.h); g.l = Math.min(g.l, x.l); g.c = x.c; g.v += x.v || 0; } }
    H.pop(); let a = null; const A = H.map((x, k) => { const p = H[k - 1] || x, tr = Math.max(x.h - x.l, Math.abs(x.h - p.c), Math.abs(x.l - p.c)); return a = a == null ? tr : a + (tr - a) / 14; });
    const NEW = [/^gyémánt – kitörés felfelé/, /^csésze füllel – kitörés/, /^táguló forma \(megafon\) – felső szélről/, /^emelkedő ék – kitörés felfelé/], OLD = ["Fordított fej-váll", "Emelkedő háromszög"];
    if (V.patEnt !== "regi") { const idx = new Map(H.map((b, k) => [b.t, k])); for (const x of patterns2(H, 3600, Infinity, { flag2: V.flag2 }).sig) if (NEW.some(r => r.test(x.name))) { const k = idx.get(x.t); PE.push({ T: x.t + 3600000, d: x.dir, tgt: x.target, a: A[k], c: H[k].c, why: "1h " + x.name }); } }
    if (V.patEnt !== "uj") { const seen = new Set(); for (let i = 300; i < H.length; i++) { const r = allPatterns(H.slice(i - 299, i + 1)); for (const p of r.chart || []) { if (!OLD.includes(p.name) || p.dir !== 1 || p.target == null) continue;
      const key = p.name + "|" + Math.round((p.neck ?? p.target) / (0.5 * A[i])); if (seen.has(key)) continue; seen.add(key); PE.push({ T: H[i].t + 3600000, d: 1, tgt: p.target - 0.1 * A[i], a: A[i], c: H[i].c, why: "1h (régi) " + p.name }); } } }
    for (const o of PE) { const L = PEi.get(o.T) || []; L.push(o); PEi.set(o.T, L); } }
  // kísérlet (Zsófi, 2026-12-03): V.cup = "rim" | "handle" | "both" – csésze-fül 1h/4h: a jobb peremen ellenirányú kör (a fül visszahúzása),
  // a fül alján (Fib 0,382/0,5/0,618) a csésze irányába; V.gapR = min. méret ATR-ben – a Rések réteg (gyertyatest-szakadás) 1h/4h
  // réseinek első érintése: a rés felől ellenirányú DCA-kör (fölötte levő piros rés → short, alatta levő zöld rés → long)
  const agg = ms => { const m = []; for (const x of bars) { const k = x.t - x.t % ms, g = m[m.length - 1]; if (!g || g.t !== k) m.push({ t: k, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v || 0, done: true }); else { g.h = Math.max(g.h, x.h); g.l = Math.min(g.l, x.l); g.c = x.c; g.v += x.v || 0; } }
    // (2026-12-10 javítás) az utolsó csoportot csak akkor dobja el, ha tényleg befejezetlen. Korábban mindig eldobta: az appban ez
    //  helyes volt (ott a futó 5m gyertya is benne van), de a robot dec. 5. óta csak lezárt gyertyákat ad át, így pl. 06:00:30-kor a
    //  teljes 05:00–06:00-s órát is eldobta, és az „1h záráskor” jelek (V-visszapattanás, relatív erő, teknősleves …) 5 perccel később,
    //  rosszabb áron jöttek. Most: befejezett, ha az utolsó LEZÁRT gyertya vége eléri a csoport végét.
    const L = bars[bars.length - 1], st = bars.length > 1 ? L.t - bars[bars.length - 2].t : 300000, g = m[m.length - 1];
    if (g && !(L.done !== false && L.t + st >= g.t + ms)) m.pop(); return m; };
  let MAGH = null, MAGHi = null, MAGG = null;
  const XEV = new Map(); const xev = (T, o) => { const L = XEV.get(T) || []; L.push(o); XEV.set(T, L); };
  // V.milTp: az 5 perces Milana-szintek (vonalak + első FVG-k) a teljes adatra, egyszer kiszámolva; FVG csak a 3. gyertyája zárásától él
  var MILL = null;
  const milNear = (d, ref, T) => { if (!MILL) { MILL = []; try { const B = bars.map(x => ({ t: x.t, o: x.o, h: x.h, l: x.l, c: x.c, done: true }));
        const { items } = milana(B, 300, { ...MILANA_DEFAULTS, days: 5000, labels: false });
        for (const x of items) { if (x.type === "line") MILL.push({ a: x.t1, z: x.t2, p: x.p1, n: (MILANA_DEFAULTS.opens.find(o => o.color === x.color) || {}).name || "vonal" });
          else if (x.type === "box") { const a = x.t1 + 900000, n = x.text || "FVG"; MILL.push({ a, z: x.t2, p: Math.max(x.p1, x.p2), n: n + " teteje" }, { a, z: x.t2, p: Math.min(x.p1, x.p2), n: n + " alja" }); } } } catch (e) { } }
    const min = (V.milTpMin ?? 0.005) * ref; let best = null;
    for (const m of MILL) if (m.a <= T && T <= m.z && d * (m.p - ref) >= min && (!best || d * (m.p - best.p) < 0)) best = m;
    return best; };
  const PTX = {};
  const LOWC = {};
  // a robusztus jelek eseménylistája (indikátor-értékelőlap: mindkét évben és a tükrön is pozitív) – közös a V.rcE és a V.patRc számára;
  //  minden esemény T = a jel gyertyájának ZÁRÁSA (előretekintés nélkül), d = irány, k = a jel neve
  const robEv = () => { if (PTX.rob) return PTX.rob; const EV = [], push = (T, d, k) => { if (d) EV.push({ T, d, k }); };
    const tfB = {}; for (const [tf, ms] of [["15m", 900000], ["1h", 3600000], ["4h", 14400000]]) tfB[tf] = { B: agg(ms), ms };
    try { const { B, ms } = tfB["15m"], R = rsi(B.map(x => x.c)), J = kdj(B).J; for (let i = 1; i < B.length; i++) if (R[i] < 30 && J[i] < 15 && !(R[i - 1] < 30 && J[i - 1] < 15)) push(B[i].t + ms, 1, "RSI-KDJ 15m"); } catch (e) { }
    try { const { B, ms } = tfB["4h"], R = rsi(B.map(x => x.c)), J = kdj(B).J; for (let i = 1; i < B.length; i++) if (R[i] > 70 && J[i] > 85 && !(R[i - 1] > 70 && J[i - 1] > 85)) push(B[i].t + ms, -1, "RSI-KDJ 4h túlvett"); } catch (e) { }
    try { const { B, ms } = tfB["15m"]; for (const x of wyRules(B).tr) if (/^(Spring|Test|UTAD)$/.test(x.e)) push(B[x.i].t + ms, x.dir, "Wyckoff 15m " + x.e); } catch (e) { }
    try { const { B, ms } = tfB["1h"]; for (const x of wyRules(B).tr) if (x.e === "Test") push(B[x.i].t + ms, x.dir, "Wyckoff 1h Test"); } catch (e) { }
    try { const { B, ms } = tfB["1h"]; for (const x of patterns2(B, 3600, Infinity, {}).sig) if (/^eső csatorna/.test(x.name) && x.belepo === "szélről") push(x.t + ms, x.dir, "1h eső csatorna szélről"); } catch (e) { }
    try { const { B, ms } = tfB["15m"]; for (const x of patterns2(B, 900, Infinity, {}).sig) if (/Turtle Soup/.test(x.name) && x.belepo === "visszatérés") push(x.t + ms, x.dir, "Turtle Soup 15m"); } catch (e) { }
    try { const { B, ms } = tfB["15m"]; for (const x of candleScan(B)) if (/^(Bikás harami cross|Három csillag délen|Akasztott ember)/.test(x.name)) push(B[x.i].t + ms, x.dir, "gyertya: " + x.name.replace(/ \(.*$/, "")); } catch (e) { }
    try { for (const [tf, re] of [["4h", /^SR flip$/], ["15m", /^QM késői reteszt \(folytatás\)$/], ["1h", /^QM késői reteszt \(folytatás\)$/]]) { const { B, ms } = tfB[tf]; for (const x of ipaScan(B)) if (re.test(x.k)) push(B[x.i].t + ms, x.dir, `${tf} ${x.k}`); } } catch (e) { }
    EV.sort((a, c) => a.T - c.T); PTX.rob = EV; PTX.robB1 = tfB["1h"].B; return EV; };
  // a T előtti W ms-ben (T-t is beleértve) d irányú robusztus jelek különböző nevei
  const robIn = (T, W, d) => { const EV = robEv(); let lo = 0, hi = EV.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (EV[m].T <= T) { k = m; lo = m + 1; } else hi = m - 1; }
    const s = new Set(); for (let q = k; q >= 0 && EV[q].T > T - W; q--) if (EV[q].d === d) s.add(EV[q].k); return s; };
  // kísérlet (V.patTr = a kötelező megerősítések száma 0–4; Zsófi, 2026-12-10 – „Mintakereskedés”): a Minták v2 kitörés- és retesztjelei
  //  15m / 1h / 4h-n (a CRT TBS/TWS és a Turtle Soup nélkül) belépőként, DCA-körként, TP a minta célja (ha ≥ 0,5 ATR, különben ±3 %).
  //  Megerősítés (a jel gyertyáján és az előtte lévő 4-en, a jel irányában): CRT · színezett volumengyertya (≥ 2,5× a 20 gyertyás medián,
  //  új 20 gyertyás szélsőértéken) · volumendivergencia · kulcsár (fib 0,5–0,786 vagy likviditás-kisöprés) – a js/engine/wycombo.js szerint.
  //  V.patTrTf: idősíkok ("15m,1h,4h"); V.patTrX: méret-arány (alap 1).
  if (V.patTr != null && V.patTr !== false) { const TFS = String(V.patTrTf || (V.bigPat ? (V.onlyPat ? "4h,1d" : "15m,1h,4h,1d") : "15m,1h,4h")).split(","), MS = { "15m": 900000, "1h": 3600000, "4h": 14400000, "1d": 86400000 };
    //  V.patTrF (2026-12-10, Zsófi: „a kettőt együtt”): szűrő – 1) a nagyobb idősík iránya: 15m-en az 1h ÉS a 4h, 1h-n a 4h utolsó lezárt
    //   gyertyája a 50-es EMA-ja megfelelő oldalán zár; 2) Wyckoff-fázis (js/engine/wyrules.js, 1h és 4h): megerősített disztribúciós
    //   tartományban nincs long kitörés, akkumulációsban nincs short. V.patTrF = "htf" | "wy" | 1 (mindkettő).
    //  V.patTrS (2026-12-10): stop a minta érvénytelenülésénél (a Minták v2 jelének stop-szintje), DCA NÉLKÜL – az első láb mérete változatlan.
    const HT = {}; if (V.patTrF || V.patTrW4) for (const [tf, ms] of [["1h", 3600000], ["4h", 14400000]]) { const B = agg(ms), k2 = 2 / 51; let e = null; const E = B.map(x => e = e == null ? x.c : e + (x.c - e) * k2);
      let sp = []; try { sp = wyRules(B).spans || []; } catch (er) { sp = []; } HT[tf] = { B, E, sp, ms }; }
    const htfOk = (tf, T, d) => { const F = String(V.patTrF), up = tf === "15m" ? ["1h", "4h"] : tf === "1h" ? ["4h"] : [];
      if (F !== "wy") for (const u of up) { const H = HT[u]; if (!H) continue; let lo = 0, hi = H.B.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (H.B[m].t + H.ms <= T) { k = m; lo = m + 1; } else hi = m - 1; }
        if (k >= 50 && d * (H.B[k].c - H.E[k]) <= 0) return false; }
      if (F !== "htf") for (const u of ["1h", "4h"]) { const H = HT[u]; if (!H) continue; for (const s of H.sp) if (s.from <= T && T < s.to && s.dir === -d) return false; }
      return true; };
    for (const tf of TFS) { const ms = MS[tf]; if (!ms) continue; const B = agg(ms); if (B.length < 80) continue; const AA = atrG(B);
      let sc = null; try { sc = wyComboScan(B, ms / 1000); } catch (e) { sc = null; }
      const conf = (i, d) => { if (!sc) return []; const k = d > 0 ? 0 : 1, got = new Set(); for (let j = Math.max(0, i - 4); j <= i; j++) for (const x of sc.S[k][j] || []) got.add(x.k);
        const c = []; if (got.has("CRT")) c.push("CRT"); if (got.has("volumen")) c.push("volumengyertya"); if (got.has("voldiv")) c.push("volumendiv"); if (got.has("fib") || got.has("likviditás")) c.push("kulcsár");
        // kísérlet V.patTrX2 (Zsófi, 2026-12-13 – „nem csak 2 jel esik egybe … a btc is elért egy markáns határvonalat”): további megerősítések –
        //  napi CRT (az utolsó 2 napban azonos irányú napi CRT: az előző nap alját/tetejét kisöpörte és visszazárt) · BTC iránya (a BTC 1h záró az 50-es EMA-ja megfelelő oldalán)
        if (V.patTrX2) { const T = B[i].t + ms;
          const D1 = PTX.d1 || (PTX.d1 = (() => { const G = []; for (const x of bars) { const k = Math.floor(x.t / 86400000) * 86400000, g = G[G.length - 1]; if (g && g.t === k) { g.h = Math.max(g.h, x.h); g.l = Math.min(g.l, x.l); g.c = x.c; } else G.push({ t: k, h: x.h, l: x.l, c: x.c }); } return G; })());
          for (let k = D1.length - 1; k >= 1; k--) { const E = D1[k].t + 86400000; if (E > T) continue; if (T - E > 2 * 86400000) break; const A = D1[k - 1], X = D1[k];
            if (d > 0 ? X.l < A.l && X.c > A.l && X.c < A.h : X.h > A.h && X.c < A.h && X.c > A.l) { c.push("napi CRT"); break; } }
          const BT = globalThis.szezsoBtc1h; if (BT && BT.length) { if (!PTX.be) { const k2 = 2 / 51; let e = null; PTX.be = BT.map(x => e = e == null ? x.c : e + (x.c - e) * k2); }
            let lo = 0, hi = BT.length - 1, j = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (BT[m].t + 3600000 <= T) { j = m; lo = m + 1; } else hi = m - 1; }
            if (j >= 50 && d * (BT[j].c - PTX.be[j]) > 0) c.push("BTC-irány"); } }
        // kísérlet V.patRc (Zsófi, 2026-12-13 – „a minta az alap, amit a robusztusok kiegészítenek”): az utolsó V.patRcW (alap 4) órában
        //  a minta irányába mutató robusztus jelek további megerősítésnek számítanak (V.patRc = "add"; legfeljebb V.patRcMax, alap 2 darab)
        if (V.patRc === "add") { const s = robIn(B[i].t + ms, (V.patRcW ?? 4) * 3600000, d); let n = 0; for (const k of s) { if (n++ >= (V.patRcMax ?? 2)) break; c.push("robusztus: " + k); } }
        return c; };
      // kísérlet V.bigPat (Zsófi, 2026-12-14 – „kevesebb nagyot”): csak nagy minták (alap 4h + 1D), erős jellel; a TP a forma átlóiból:
      //  az egymást követő érintési pontok közti szakaszok árhossza, nagyság szerint sorba rendezve, a belépőtől felmérve – TP1 a legkisebb,
      //  TP2 a második legkisebb ("szinte mindig eléri"). V.bigK: melyik átló a TP (alap 2); V.bigS: rész-TP aránya a TP1-en (0 = nincs);
      //  V.bigRk: az idősík RSI-KDJ-a (a jel gyertyáján és az előtte lévő 5-ön túladott longhoz / túlvett shorthoz: RSI ≤ 35 és J ≤ 10, tükrözve)
      //  1 = megerősítésnek számít, "req" = kötelező; V.bigX: méretszorzó
      const RB = V.bigPat ? rsi(B.map(q => q.c)) : null, JB = V.bigPat ? kdj(B).J : null;
      const rkHit = (i, d) => { for (let j = Math.max(0, i - 5); j <= i; j++) if (RB[j] != null && (d > 0 ? RB[j] <= 35 && JB[j] <= 10 : RB[j] >= 65 && JB[j] >= 90)) return true; return false; };
      for (const x of patterns2(B, ms / 1000, Infinity, { flag2: V.flag2 }).sig) { if (/CRT|Turtle/.test(x.name) || !/kitörés|reteszt/.test(x.belepo || "")) continue;
        const c = conf(x.i, x.dir); if (V.bigPat && V.bigRk && (tf === "4h" || tf === "1d")) { const h = rkHit(x.i, x.dir); if (V.bigRk === "req" && !h) continue; if (h) c.push(`${tf} RSI-KDJ`); }
        if (c.length < +((V.bigPat && V.bigTr != null && (tf === "4h" || tf === "1d")) ? V.bigTr : V.patTr)) continue;   // V.bigTr: a nagy minták saját megerősítés-küszöbe
        let dgs = null; if (V.bigPat && (tf === "4h" || tf === "1d") && x.piv && x.piv.length >= 3) { dgs = []; for (let q = 1; q < x.piv.length; q++) dgs.push(Math.abs(x.piv[q][2] - x.piv[q - 1][2])); dgs.sort((u, v) => u - v); }
        if (V.patTrL && x.dir > 0 && c.length < V.patTrL) continue;   // kísérlet (2026-12-13): a long kitöréshez szigorúbb küszöb (V.patTrL megerősítés)
        if (V.patTrF && !htfOk(tf, x.t + ms, x.dir)) continue;
        // V.patRcMin: legalább ennyi egyirányú robusztus jel kell az utolsó V.patRcW órában; V.patRcVeto: ellenirányú robusztus jel esetén nincs belépő
        if (V.patRcMin && robIn(x.t + ms, (V.patRcW ?? 4) * 3600000, x.dir).size < V.patRcMin) continue;
        if (V.patRcVeto && robIn(x.t + ms, (V.patRcW ?? 4) * 3600000, -x.dir).size >= V.patRcVeto) continue;
        if (V.patTrW4 && tf === "15m" && !(HT["4h"] && HT["4h"].sp.some(q => q.from <= x.t + ms && x.t + ms < q.to && q.dir === x.dir))) continue;   // V.patTrW4: a 15m-es jel csak megerősített, egyirányú 4h Wyckoff-tartományban
        // V.patTrCo (2026-12-10, Zsófi: „Mehet így”): társjel – "rs": relatív erő a BTC-hez ≥ V.patTrRs σ (alap 1) a minta irányában
        //  (ha nincs BTC-adat, ez a feltétel kimarad); "mtf": többidősíkú együttállás (1h/4h/1D, −6…+6) ≥ V.patTrMtf (alap 2) az irányában; 1: mindkettő
        //  (a társjelet futás közben nézi: coOk – a jelzők itt még nincsenek kiszámolva)
        // V.patExt (2026-12-10): a minta NEM nyit külön kört – a már nyitott, egyirányú RSI-KDJ-típusú kör TP-jét kitolja a minta céljáig
        if (V.patExt) { const L = PXi.get(x.t + ms) || []; L.push({ d: x.dir, tgt: x.target, why: `${tf} ${x.name} (${x.belepo}) · ${c.length}/4` }); PXi.set(x.t + ms, L); continue; }
        PE.push({ T: x.t + ms, d: x.dir, tgt: x.target, a: AA[x.i] || 0, c: B[x.i].c, why: `${tf} ${x.name} (${x.belepo}) · megerősítés ${c.length}/4${c.length ? ": " + c.join(", ") : ""}`, win: "Mintakereskedés", ps: x.stop, conf: c.length, tf, stop: V.patTrS ? x.stop : null, dgs, big: !!V.bigPat && (tf === "4h" || tf === "1d") }); } }
    // kísérlet V.flagTr (Zsófi, 2026-12-11 – „bull flag / pennant … törzzsel átlépés”): a testalapú zászló / zászlócska kitörése (testzárás a felső
    //  szél fölött, rúd ≥ 2 ATR) önálló belépő 1h/4h-n (V.flagTrTf), megerősítés nélkül; V.flagTrF: csak a nagyobb idősík (EMA50 / Wyckoff) irányában
    if (V.flagTr) for (const tf of String(V.flagTrTf || "1h,4h").split(",")) { const ms = MS[tf]; if (!ms) continue; const B = agg(ms); if (B.length < 80) continue; const AA = atrG(B);
      for (const x of patterns2(B, ms / 1000, Infinity, { flag2: 1 }).sig) { if (!/zászló.*\(test\)/.test(x.name)) continue;
        if (V.flagTrF && !htfOk(tf, x.t + ms, x.dir)) continue;
        PE.push({ T: x.t + ms, d: x.dir, tgt: x.target, a: AA[x.i] || 0, c: B[x.i].c, why: `${tf} ${x.name} – testzárás a felső szél fölött, cél a rúd hossza`, win: "Zászló-kereskedés", conf: 4, tf, stop: null }); } }
    // kísérlet V.bizTr (Zsófi, 2026-12-14 – „Először a kettes”): a mintaoptimalizálásból megmaradt 3 bizonyított minta (js/engine/bizmintak.js)
    //  önálló belépőként, DCA-körként; TP a ±V.bizTp (alap 3 %, mint a célnélküli mintáknál). V.bizSet: melyik minta ("h" emelkedő háromszög
    //  fordítva, "e" ereszkedő ék kulcsszinten, "a" AB=CD RSI-kimerülésnél; alap mind a 3)
    if (V.bizTr) { const SET = String(V.bizSet || "hea");
      for (const [tf, ms] of [["15m", 900000], ["1h", 3600000]]) { const B = agg(ms); if (B.length < 320) continue; const AA = atrG(B);
        for (const x of bizSignals(B, ms / 1000)) { const kk = /háromszög/.test(x.k) ? "h" : /ék/.test(x.k) ? "e" : "a"; if (!SET.includes(kk)) continue;
          const c = B[x.i].c; PE.push({ T: B[x.i].t + ms, d: x.dir, tgt: c * (1 + x.dir * (V.bizTp ?? 0.03)), a: AA[x.i] || 0, c, why: `${tf} bizonyított minta: ${x.k}`, win: "Bizonyított minta", conf: 4, tf, stop: null }); } } }
    PEi.clear(); for (const o of PE) { const L = PEi.get(o.T) || []; L.push(o); PEi.set(o.T, L); } }
  // V.wyTr (Zsófi, 2026-12-10 – „a wyckoffot a volumennel (divergencia) együtt szokás értelmezni … színezett volumengyertya”): Wyckoff-kereskedés –
  //  a szabály szerinti Wyckoff-belépők (js/engine/wyrules.js: Spring, Test, SOS, LPS és tükörképeik) 1h/4h-n, ha a jel gyertyáján és az előtte lévő
  //  4-en a színezett volumengyertya és/vagy a volumendivergencia megvan (legalább V.wyTr darab a kettőből); DCA-kör a szokásos létrával, TP a Wyckoff-cél
  if (V.wyTr) { for (const [tf, ms] of [["1h", 3600000], ["4h", 14400000]]) { const B = agg(ms); if (B.length < 120) continue; const AA = atrG(B); let sc = null, tr = [];
      try { sc = wyComboScan(B, ms / 1000); tr = wyRules(B).tr; } catch (e) { continue; }
      for (const x of tr) { const k = x.dir > 0 ? 0 : 1, got = new Set(); for (let j = Math.max(0, x.i - 4); j <= x.i; j++) for (const y of (sc && sc.S[k][j]) || []) got.add(y.k);
        const c = ["volumen", "voldiv"].filter(q => got.has(q)); if (c.length < +V.wyTr) continue;
        PE.push({ T: x.t + ms, d: x.dir, tgt: x.tgt, a: AA[x.i] || 0, c: B[x.i].c, why: `${tf} Wyckoff ${x.e} · ${c.map(q => q === "volumen" ? "színezett volumengyertya" : "volumendivergencia").join(" + ")}`, win: "Wyckoff-kereskedés", conf: c.length, tf }); } }
    PEi.clear(); for (const o of PE) { const L = PEi.get(o.T) || []; L.push(o); PEi.set(o.T, L); } }
  // V.mnt.tw (Zsófi, 2026-12-16 – „beragadt shortnál a wyckoff (rsikdj, stb) legmagasabb pontjánál 50 % tehermentesítés, aztán egy húzós dca,
  //  és kimegy akkora profittal, hogy legyen plusz is. Utána párna kivesz.”): fordulójelek (a jel gyertyájának zárásakor ismertek, előretekintés
  //  nélkül) – RSI-KDJ 15m / 1h / 4h túlvett-túladott, Wyckoff 15m / 1h szabály szerinti belépők (Spring/Test/UTAD/SOS/SOW/LPS…), Turtle Soup 15m,
  //  15m fordulógyertyák; FORDULÓ = az utolsó 2 órában legalább 2 KÜLÖNBÖZŐ jel egy irányba.
  const TWC = []; if ((V.mnt && V.mnt.tw) || V.bst || V.msc) { const EV = [], push = (T, d, k) => { if (d) EV.push({ T, d, k }); };
    for (const [tf, ms] of [["15m", 900000], ["1h", 3600000], ["4h", 14400000]]) { const B = agg(ms);
      try { const R = rsi(B.map(x => x.c)), J = kdj(B).J; for (let i = 1; i < B.length; i++) { if (R[i] < 30 && J[i] < 15 && !(R[i - 1] < 30 && J[i - 1] < 15)) push(B[i].t + ms, 1, "RSI-KDJ " + tf); if (R[i] > 70 && J[i] > 85 && !(R[i - 1] > 70 && J[i - 1] > 85)) push(B[i].t + ms, -1, "RSI-KDJ " + tf); } } catch (e) { }
      if (tf !== "4h") try { for (const x of wyRules(B).tr) push(B[x.i].t + ms, x.dir, "Wyckoff " + tf + " " + x.e); } catch (e) { }
      if (tf === "15m") { try { for (const x of patterns2(B, 900, Infinity, {}).sig) if (/Turtle Soup/.test(x.name) && x.belepo === "visszatérés") push(x.t + ms, x.dir, "Turtle Soup 15m"); } catch (e) { }
        try { for (const x of candleScan(B)) if (/^(Bikás harami cross|Három csillag délen|Akasztott ember)/.test(x.name)) push(B[x.i].t + ms, x.dir, "gyertya: " + x.name.replace(/ \(.*$/, "")); } catch (e) { } } }
    EV.sort((a, c) => a.T - c.T);
    for (let z = 0; z < EV.length; z++) { const e0 = EV[z], ks = new Set(); for (let q = z; q >= 0 && EV[q].T > e0.T - 7200000; q--) if (EV[q].d === e0.d) ks.add(EV[q].k.replace(/ (15m|1h|4h)( .*)?$/, m => m.includes("Wyckoff") ? m : "")); if (ks.size >= 2) TWC.push({ T: Math.ceil(e0.T / 300000) * 300000, d: e0.d, why: [...ks].join(", ") }); } }
  // kísérlet V.rcE (Zsófi, 2026-12-13 – „indikátoroptimalizálunk” → „Igen”): egybeesés-belépő CSAK az indikátor-értékelőlap robusztus jeleiből
  //  (mindkét évben és a tükrön is pozitív): 15m RSI-KDJ túladott · 15m Wyckoff Spring / Test / UTAD · 1h Wyckoff Test · 1h eső csatorna szélről ·
  //  15m gyertya: bikás harami cross, Három csillag délen, Akasztott ember · 15m Turtle Soup visszatérés · 4h SR flip · QM késői reteszt (folytatás)
  //  15m/1h · 4h RSI-KDJ túlvett (short). Belépő, ha az utolsó V.rcW (alap 2) órában legalább V.rcN (alap 2) KÜLÖNBÖZŐ jel mutat egy irányba;
  //  DCA NÉLKÜL, stop 1,5 × 1h ATR-re, cél 3 × 1h ATR (V.rcS / V.rcT); irányonként 4 óra szünet.
  if (V.rcE) { const EV = [], push = (T, d, k) => { if (d) EV.push({ T, d, k }); };
    const tfB = {}; for (const [tf, ms] of [["15m", 900000], ["1h", 3600000], ["4h", 14400000]]) tfB[tf] = { B: agg(ms), ms };
    try { const { B, ms } = tfB["15m"], R = rsi(B.map(x => x.c)), J = kdj(B).J; for (let i = 1; i < B.length; i++) if (R[i] < 30 && J[i] < 15 && !(R[i - 1] < 30 && J[i - 1] < 15)) push(B[i].t + ms, 1, "RSI-KDJ 15m"); } catch (e) { }
    try { const { B, ms } = tfB["4h"], R = rsi(B.map(x => x.c)), J = kdj(B).J; for (let i = 1; i < B.length; i++) if (R[i] > 70 && J[i] > 85 && !(R[i - 1] > 70 && J[i - 1] > 85)) push(B[i].t + ms, -1, "RSI-KDJ 4h túlvett"); } catch (e) { }
    try { const { B, ms } = tfB["15m"]; for (const x of wyRules(B).tr) if (/^(Spring|Test|UTAD)$/.test(x.e)) push(B[x.i].t + ms, x.dir, "Wyckoff 15m " + x.e); } catch (e) { }
    try { const { B, ms } = tfB["1h"]; for (const x of wyRules(B).tr) if (x.e === "Test") push(B[x.i].t + ms, x.dir, "Wyckoff 1h Test"); } catch (e) { }
    try { const { B, ms } = tfB["1h"]; for (const x of patterns2(B, 3600, Infinity, {}).sig) if (/^eső csatorna/.test(x.name) && x.belepo === "szélről") push(x.t + ms, x.dir, "1h eső csatorna szélről"); } catch (e) { }
    try { const { B, ms } = tfB["15m"]; for (const x of patterns2(B, 900, Infinity, {}).sig) if (/Turtle Soup/.test(x.name) && x.belepo === "visszatérés") push(x.t + ms, x.dir, "Turtle Soup 15m"); } catch (e) { }
    try { const { B, ms } = tfB["15m"]; for (const x of candleScan(B)) if (/^(Bikás harami cross|Három csillag délen|Akasztott ember)/.test(x.name)) push(B[x.i].t + ms, x.dir, "gyertya: " + x.name.replace(/ \(.*$/, "")); } catch (e) { }
    try { for (const [tf, re] of [["4h", /^SR flip$/], ["15m", /^QM késői reteszt \(folytatás\)$/], ["1h", /^QM késői reteszt \(folytatás\)$/]]) { const { B, ms } = tfB[tf]; for (const x of ipaScan(B)) if (re.test(x.k)) push(B[x.i].t + ms, x.dir, `${tf} ${x.k}`); } } catch (e) { }
    EV.sort((a, c) => a.T - c.T); const W = (V.rcW ?? 2) * 3600000, N = V.rcN ?? 2, last = { 1: -Infinity, "-1": -Infinity }, B1 = tfB["1h"].B, A1 = atrG(B1);
    const atrAt = T => { let lo = 0, hi = B1.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (B1[m].t + 3600000 <= T) { k = m; lo = m + 1; } else hi = m - 1; } return k >= 0 ? A1[k] : 0; };
    const closeAt = T => { let lo = 0, hi = bars.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (bars[m].t + 300000 <= T) { k = m; lo = m + 1; } else hi = m - 1; } return k >= 0 ? bars[k].c : null; };
    for (let z = 0; z < EV.length; z++) { const e0 = EV[z], T = Math.ceil(e0.T / 300000) * 300000, d = e0.d; if (T - last[d] < 4 * 3600000) continue;
      const ks = new Set(); for (let q = z; q >= 0 && EV[q].T > e0.T - W; q--) if (EV[q].d === d) ks.add(EV[q].k); if (ks.size < N) continue;
      const a = atrAt(T), c = closeAt(T); if (!(a > 0) || !c) continue; last[d] = T;
      PE.push({ T, d, tgt: c + d * (V.rcT ?? 3) * a, a, c, why: `egybeesés ${ks.size}: ${[...ks].join(", ")}`, win: "Egybeesés", conf: ks.size, tf: "15m", stop: c - d * (V.rcS ?? 1.5) * a }); }
    PEi.clear(); for (const o of PE) { const L = PEi.get(o.T) || []; L.push(o); PEi.set(o.T, L); } }
  if (V.cup || V.gapR) for (const [tf, ms] of [["1h", 3600000], ["4h", 14400000]]) {
    const B = agg(ms); if (B.length < 60) continue; const AA = atrG(B);
    if (V.cup) for (const x of patterns2(B, ms / 1000, Infinity, { rim: V.cup !== "handle", flag2: V.flag2 }).sig) {
      const rim = /perem/.test(x.name), hnd = /fül (alja|teteje)/.test(x.name); if (!/csésze/.test(x.name) || !(rim && V.cup !== "handle" || hnd && V.cup !== "rim")) continue;
      xev(x.t + ms, { k: "cup", d: x.dir, tgt: x.target, a: AA[x.i] || 0, why: `${tf} ${x.name}` }); }
    if (V.gapR) { const ev = []; computeGaps(B, ms / 1000, AA, { ...GAP_DEFAULTS, max: 1e9 }, ev);
      for (const e of ev) { const g = e.g, a = AA[g.i]; if (e.k !== "wick" || !(a > 0) || (g.top - g.bot) < V.gapR * a || B[e.i].t - B[g.i].t > 60 * 86400000) continue;
        xev(B[e.i].t + ms, { k: "res", d: g.bull ? 1 : -1, lvl: g.bull ? g.top : g.bot, a, why: `${tf} ${g.bull ? "zöld" : "piros"} rés (${((g.top - g.bot) / a).toFixed(1)} ATR) első érintése` }); } }
  }
  // kísérlet (V.cupGap = min. csésze-mélység arányban, pl. 0.12; Zsófi, 2026-12-03): csésze + jobb oldali gapzárás → fülképzés short.
  // 1h: egy régi (≥ 3 napos), érintetlen piros rés (a Rések réteg szerint) első érintése, ha a rés keletkezése óta az ár legalább
  // V.cupGap-pel a bal perem (a rés körüli 24 óra csúcsa) alá ment (a csésze alja a szakasz középső 20–80 %-ában), és a rés a csésze
  // felső negyedében van. Utána 6 órán belül az első 15m fordulógyertyára (kanóc / elnyelés) short; cél a fül alja: perem − V.cupF
  // (alapból 0,382) × mélység. Tükrözve (fordított csésze + zöld rés alul) long. V.cupGuard: az EMA20-őr / Wyckoff-szűrő is.
  // V.cupH = "full" | "split": a fülcélnál a csésze irányába fül-kör; TP1 = fül alja + (jobb perem − alj), TP2 = fül alja + (bal perem − alj);
  // "full": teljes zárás a TP1-en; "split": 50 % a TP1-en, a maradék pozitív stoppal a TP2-ig
  const CGW = new Map(), cgPend = [];
  if (V.cupGap) { const B = agg(3600000), AA = atrG(B), ev = []; computeGaps(B, 3600, AA, { ...GAP_DEFAULTS, max: 1e9 }, ev);
    for (const e of ev) { if (e.k !== "wick") continue; const g = e.g, i0 = g.i, i1 = e.i; if (i1 - i0 < 72) continue;
      const d = g.bull ? 1 : -1;      // piros rés fölöttünk (bull=false) → short (d = -1); zöld rés alattunk → long
      if (V.cupDir && d !== V.cupDir) continue;
      let H0 = -Infinity, L = Infinity, iL = i0; for (let q = Math.max(0, i0 - 24); q <= Math.min(i1, i0 + 24); q++) H0 = d < 0 ? Math.max(H0, B[q].h) : Math.min(H0 === -Infinity ? Infinity : H0, B[q].l);
      for (let q = i0; q <= i1; q++) { const v = d < 0 ? B[q].l : B[q].h; if (d < 0 ? v < L : (L === Infinity || v > L)) { L = v; iL = q; } }
      const depth = Math.abs(H0 - L), pos = (iL - i0) / (i1 - i0), lvl = d < 0 ? g.bot : g.top;
      if (!(depth / Math.abs(H0) >= V.cupGap) || pos < 0.2 || pos > 0.8 || Math.abs(H0 - lvl) > 0.25 * depth) continue;
      const T = B[i1].t + 3600000, L2 = CGW.get(T) || []; L2.push({ d, H0, L, depth, until: T + 6 * 3600000, why: `csésze ${f3(H0)} → ${f3(L)} → rés ${f3(lvl)} (${new Date(B[i0].t).toISOString().slice(5, 10)}) zárva` }); CGW.set(T, L2); } }
  // MÉRÉS (2026-12-19, csak /tmp/nl – Zsófi 08:05/08:29/08:36): V.cupZs – a tág csésze-módszer: a V-felpattanás is csésze; a jobb perem
  //  = egy piros rés (a csésze bal oldali esésében keletkezett) legalább 75 %-os zárása (túllövés is jó), 15m / 1h / 4h réseken;
  //  csésze: bal perem = a rés keletkezése előtti 24 gyertya csúcsa, alj = a rés és a zárás közti mélypont, mélység ≥ 2 ATR, a rés a csésze
  //  felső negyedében. A fül shortja a 75 %-os zárás gyertyájának zárásán nyílik (nem vár fordulógyertyára); a fül alján (Fib 0,382 /
  //  0,5 / 0,618) long lépcső, TP1 = fül alja + (jobb perem − alj), TP2 = fül alja + (bal perem − alj). Tükrözve (zöld rés alul) fordítva.
  if (V.cupZs) for (const [tf, ms] of [["15m", 900000], ["1h", 3600000], ["4h", 14400000]]) { const B = agg(ms); if (B.length < 60) continue; const AA = atrG(B), ev = [];
    computeGaps(B, ms / 1000, AA, { ...GAP_DEFAULTS, max: 1e9, minTfSec: 0 }, ev);
    for (const e of ev) { if (e.k !== "wick") continue; const g = e.g, d = g.bull ? 1 : -1, sz = g.top - g.bot; if (!(sz > 0)) continue;
      let j = -1; for (let q = e.i; q < Math.min(B.length, e.i + 2000); q++) { const pen = d < 0 ? (B[q].h - g.bot) / sz : (g.top - B[q].l) / sz; if (pen >= 0.75) { j = q; break; } }
      if (j < 0 || j - g.i < 3) continue;
      let H0 = d < 0 ? -Infinity : Infinity; for (let q = Math.max(0, g.i - 24); q <= g.i; q++) H0 = d < 0 ? Math.max(H0, B[q].h) : Math.min(H0, B[q].l);
      let L = d < 0 ? Infinity : -Infinity; for (let q = g.i; q <= j; q++) L = d < 0 ? Math.min(L, B[q].l) : Math.max(L, B[q].h);
      const depth = Math.abs(H0 - L), lvl = d < 0 ? g.bot : g.top, a = AA[j] || 0;
      if (!(a > 0) || depth < 2 * a || Math.abs(H0 - lvl) > 0.25 * depth) continue;
      const T = B[j].t + ms, rimX = d < 0 ? B[j].h : B[j].l, L2 = CGW.get(T) || [];
      L2.push({ d, H0, L, depth, imm: true, rimX, until: T + 300000, why: `${tf} csésze ${f3(H0)} → ${f3(L)} → rés ${f3(lvl)} ≥ 75 % zárva` }); CGW.set(T, L2); } }
  // kísérlet (Zsófi, 2026-12-03 – a csésze három lehetséges forgatókönyve): a csésze-jel után 14 napig figyeli
  //  V.cupAE: Ádám & Éva – az ár visszajön a csésze aljához (0,25 × mélységen belül): long, TP1 a perem (nyakvonal), TP2 a perem + mélység
  //  V.cupBO: zászló / háromszög kitörés – 1h zárás a perem (a gapzárás csúcsa) fölött: long, cél a perem + a jobb oldal emelkedése
  const cgScen = [];
  // kísérlet V.aeL (Zsófi, 2026-12-13 – „volt itt csésze füllel, eve and adam”): klasszikus Ádám & Éva / dupla alj a 15m gyertyákon – két pivot-mély
  //  (±3 gyertya) 2–24 órán belül, egymástól legfeljebb 0,25 × mélység; nyakvonal = a köztük lévő csúcs; mélység ≥ 2 ATR és ≥ 0,8 %; kitörés = 15m záró
  //  a nyakvonal fölött 12 órán belül (ha közben nem megy a mélyebb alj alá 0,1 × mélységgel) → long, TP = nyakvonal + mélység. V.aeL = 2: tükrözve dupla tető short is.
  // kísérlet V.crtE (Zsófi, 2026-12-13 – „eleve megvolt 3 gyertya, a harmadik belül is zárt”): CRT belépő a V.crtTf (alap "1D,4h") gyertyáin.
  //  1. gyertya tartománya (H1–L1); a 2. kisöpri az alját (l2 < L1) és visszazár a tartományba → long (tükrözve short). V.crtE = 2: belépés a 2. gyertya
  //  zárásakor; 3: csak ha a 3. gyertya is a tartományon belül zár (és nem söpör tovább) – belépés a 3. zárásakor. TP = az 1. gyertya túlsó széle.
  //  V.crtOff: a gyertyahatár eltolása órában (pl. 8 → a napi gyertya UTC 16:00-kor kezdődik).
  var CRTM = null;
  function crtStep(i, b) { const T = b.t + 300000;
    if (!CRTM) { CRTM = new Map(); const MS = { "1D": 86400000, "4h": 14400000, "1h": 3600000 }, off = (V.crtOff || 0) * 3600000;
      for (const nm of String(V.crtTf || "1D,4h").split(",")) { const ms = MS[nm]; if (!ms) continue; const G = [];
        for (const x of bars) { const k = Math.floor((x.t + off) / ms) * ms - off, g = G[G.length - 1]; if (g && g.t === k) { g.h = Math.max(g.h, x.h); g.l = Math.min(g.l, x.l); g.c = x.c; } else G.push({ t: k, o: x.o, h: x.h, l: x.l, c: x.c }); }
        for (let k = 1; k + 1 < G.length; k++) { const A = G[k - 1], B2 = G[k], C3 = G[k + 1];
          for (const d of [1, -1]) { const swept = d > 0 ? B2.l < A.l : B2.h > A.h, back = B2.c > A.l && B2.c < A.h; if (!swept || !back) continue;
            const tp = d > 0 ? A.h : A.l; let Tz = B2.t + ms;
            if (V.crtE === 3) { const ok = C3.c > A.l && C3.c < A.h && (d > 0 ? C3.l >= B2.l : C3.h <= B2.h); if (!ok) continue; Tz = C3.t + ms; }
            const L = CRTM.get(Tz) || []; L.push({ d, tp, nm, why: `${nm} CRT: ${d > 0 ? "az alja" : "a teteje"} (${f3(d > 0 ? A.l : A.h)}) kisöpörve ${f3(d > 0 ? B2.l : B2.h)}-ig, visszazárt` }); CRTM.set(Tz, L); } } } }
    for (const e of CRTM.get(T) || []) { const t = openRk(e.d, b, b.c, null, 1, `CRT ${e.nm} ${e.d > 0 ? "long" : "short"}`, e.why, atr[i], TAKER_, curLines);
      if (t && e.d * (e.tp - b.c) > 0) setTp(t, e.tp, "CRT: az 1. gyertya túlsó széle", b); } }
  var AEM = null;
  function aeStep(i, b) { const T = b.t + 300000; if (T % 900000) return;
    if (!AEM) { AEM = new Map(); const B = agg(900000), AA = atrG(B), n = B.length, K = 3;
      for (const s0 of (V.aeL === 2 ? [1, -1] : [1])) { const Lo = B.map(x => s0 > 0 ? x.l : -x.h), Hi = B.map(x => s0 > 0 ? x.h : -x.l), C = B.map(x => s0 * x.c), piv = [];
        for (let k = K; k < n - K; k++) { let ok = true; for (let j = k - K; j <= k + K && ok; j++) if (j !== k && Lo[j] < Lo[k]) ok = false; if (ok) piv.push(k); }
        for (let a = 0; a < piv.length; a++) for (let c2 = a + 1; c2 < piv.length; c2++) { const i1 = piv[a], i2 = piv[c2]; if (i2 - i1 < 8) continue; if (i2 - i1 > 96) break;
          let nk = -Infinity, mid = Infinity; for (let j = i1 + 1; j < i2; j++) { if (Hi[j] > nk) nk = Hi[j]; if (Lo[j] < mid) mid = Lo[j]; }
          const lo = Math.min(Lo[i1], Lo[i2]), dep = nk - lo; if (mid < lo || !(dep >= 2 * (AA[i2] || 0)) || dep < 0.008 * Math.abs(nk) || Math.abs(Lo[i1] - Lo[i2]) > 0.25 * dep) continue;
          for (let j = i2 + K; j < n && j <= i2 + 48; j++) { if (Lo[j] < lo - 0.1 * dep) break; if (C[j] > nk) { const t0 = B[j].t + 900000, L = AEM.get(t0) || [];
              L.push({ d: s0, tp: s0 * (nk + dep), why: `${s0 > 0 ? "dupla alj" : "dupla tető"} ${f3(s0 * Lo[i1])} / ${f3(s0 * Lo[i2])}, nyakvonal ${f3(s0 * nk)} kitörve` }); AEM.set(t0, L); break; } } } } }
    for (const e of AEM.get(T) || []) { const t = openRk(e.d, b, b.c, null, 1, `Ádám & Éva kitörés ${e.d > 0 ? "long" : "short"}`, e.why, atr[i], TAKER_, curLines);
      if (t && e.d * (e.tp - b.c) > 0) setTp(t, e.tp, "Ádám & Éva: nyakvonal + mélység", b); } }
  function cgScenStep(i, b) { const T = b.t + 300000;
    for (let q = cgScen.length - 1; q >= 0; q--) { const o = cgScen[q]; if (T > o.until) { cgScen.splice(q, 1); continue; } const ext0 = o.ext; o.ext = o.d < 0 ? Math.max(o.ext, b.h) : Math.min(o.ext, b.l);
      if (halted || V.noSB || sbDead) continue; const nd = -o.d, rim = o.d < 0 ? Math.max(o.ext, o.H0) : Math.min(o.ext, o.H0), dep = Math.abs(rim - o.L);
      if (V.cupAE && !o.ae && (nd > 0 ? b.l <= o.L + 0.25 * dep : b.h >= o.L - 0.25 * dep)) { o.ae = true;
        const t = openRk(nd, b, b.c, null, 1, `Csésze → Ádám & Éva ${nd > 0 ? "long" : "short"}`, `a csésze alja ${f3(o.L)} újra (${o.why})`, atr[i], TAKER_, curLines);
        if (t) { const tp1 = rim - nd * 0.1 * (atr[i] || 0); if (nd * (tp1 - b.c) > 0) setTp(t, tp1, "Ádám & Éva: a perem (nyakvonal)", b); t.tpB2 = rim + nd * dep; } }
      if (V.cupBO && !o.bo && T % 3600000 === 0 && (nd > 0 ? b.c > Math.max(ext0, o.H0) : b.c < Math.min(ext0, o.H0)) && o.pulled) { o.bo = true;
        const t = openRk(nd, b, b.c, null, 1, `Csésze → kitörés ${nd > 0 ? "long" : "short"}`, `a perem ${f3(rim)} kitörése (${o.why})`, atr[i], TAKER_, curLines);
        if (t) setTp(t, rim + nd * dep, "kitörés: perem + mélység", b); }
      if (!o.pulled && Math.abs(b.c - rim) >= 0.15 * dep) o.pulled = true; }
  }
  function cgStep(i, b) { const T = b.t + 300000, nw = CGW.get(T); if (nw) cgPend.push(...nw.map(o => ({ ...o, ext: o.d < 0 ? -Infinity : Infinity })));
    if (nw && (V.cupAE || V.cupBO)) for (const o of nw) if (!o.imm) cgScen.push({ ...o, ext: o.d < 0 ? -Infinity : Infinity, until: b.t + 14 * 86400000 });
    for (const o of cgPend) o.ext = o.d < 0 ? Math.max(o.ext, b.h) : Math.min(o.ext, b.l);
    if (T % 900000 !== 0) return; const k = i15.get(T - 900000); if (k == null || k < 1) return; const x = b15[k], p = b15[k - 1];
    for (let q = cgPend.length - 1; q >= 0; q--) { const o = cgPend[q]; if (T > o.until) { cgPend.splice(q, 1); continue; }
      if (o.imm) { cgPend.splice(q, 1); if (halted || V.noSB || sbDead) continue; const rim = o.rimX, dep = Math.abs(rim - o.L), tgt = rim + o.d * 0.382 * dep;
        const t = openRk(o.d, b, b.c, null, V.cupX ?? 1, `Csésze gapzárás ${o.d < 0 ? "short" : "long"}`, o.why, atr[i], TAKER_, curLines); if (!t) continue;
        if (o.d * (tgt - b.c) > 0) setTp(t, tgt, `a fül alja (perem ${f3(rim)} − 0,382 × mélység)`, b); t.cupS = { H0: o.H0, L: o.L, rim }; continue; }
      const rng = x.h - x.l; if (!(rng > 0)) continue; const top = Math.max(x.o, x.c), bot = Math.min(x.o, x.c);
      const rev = o.d < 0 ? ((x.h - top) / rng >= 0.5 && x.c < (x.h + x.l) / 2) || (x.c < x.o && p.c > p.o && x.c <= p.o && x.o >= p.c)
                          : ((bot - x.l) / rng >= 0.5 && x.c > (x.h + x.l) / 2) || (x.c > x.o && p.c < p.o && x.c >= p.o && x.o <= p.c);
      if (!rev || halted || V.noSB || sbDead) continue;
      if (V.cupGuard) { if (o.d < 0 && cfg.dailyAt) { const z = cfg.dailyAt(T); if (z && z.c > z.e20) { cgPend.splice(q, 1); continue; } } const { wy, wt } = wyType(T, "cup"); if (o.d < 0 ? /akkumul/i.test(wt) : /disztrib/i.test(wt)) { cgPend.splice(q, 1); continue; } }
      cgPend.splice(q, 1); const rim = o.ext, dep = Math.abs(rim - o.L), tgt = rim + o.d * (V.cupF ?? 0.382) * dep;
      const t = openRk(o.d, b, b.c, null, V.cupX ?? 1, `Csésze gapzárás ${o.d < 0 ? "short" : "long"}`, o.why, atr[i], TAKER_, curLines); if (!t) continue;
      if (o.d * (tgt - b.c) > 0) setTp(t, tgt, `a fül alja (perem ${f3(rim)} − ${V.cupF ?? 0.382} × mélység)`, b);
      t.cupS = { H0: o.H0, L: o.L, rim }; }
  }
  function cupHandle(t, b, hb) { if (!V.cupH) return; const nd = -t.dir, c = t.cupS, tp1 = hb + nd * Math.abs(c.rim - c.L), tp2 = hb + nd * Math.abs(c.H0 - c.L);
    const r = openRk(nd, b, b.c, null, 1, `Csésze fül ${nd > 0 ? "long" : "short"}`, `a fül alja ${f3(hb)}: TP1 ${f3(tp1)}, TP2 ${f3(tp2)}`, t.atr, TAKER_, curLines); if (!r) return;
    if (V.cupZs && !r.filled) { const dep = Math.abs(c.rim - c.L), L0 = r.legs[0]; r.legs = [{ ...L0, units: 1 },
      { p: c.rim + t.dir * 0.5 * dep, why: "DCA1 (fül alja Fib 0,5)", units: 1 }, { p: c.rim + t.dir * 0.618 * dep, why: "DCA2 (fül alja Fib 0,618)", units: 2 }].filter(l => nd * (L0.p - l.p) >= 0); }
    if (V.cupH === "split") { r.ptp = { p: tp1, share: 0.5, why: "csésze TP1 (50 %)" }; setTp(r, tp2, "csésze TP2 (a bal perem mélysége)", b); }
    else setTp(r, tp1, "csésze TP1 (a jobb oldal mélysége)", b); r.tpB2 = tp2; }
  // kísérlet (V.d1Tgt; Zsófi, 2026-12-03): a nagy 1D alakzatok (háromszög, ék, csatorna, megafon, fej-váll, csésze, dupla alj/tető)
  // kitörésének mért célja (a minta bal oldala / magassága) a mozgás teteje / alja: amikor az ár először eléri, 48 órán belül az első
  // 1h fordulógyertyára (kanóc / elnyelés) ellenirányú DCA-s kör; cél: a kitöréstől a célig tartó mozgás V.d1Ret (alapból 0,382) része
  // vissza. Az egymáshoz 3 %-on belüli célok egy jelnek számítanak (7 napig).
  const D1W = [], d1Pend = []; let d1Last = null;
  if (V.d1Tgt) { const B = agg(86400000); if (B.length > 60) for (const x of patterns2(B, 86400, Infinity).sig) {
      if (/CRT|Turtle/.test(x.name) || !/(háromszög|ék|csatorna|megafon|fej-váll|csésze|dupla|tripla)/.test(x.name) || !(x.target > 0)) continue;
      const T0 = x.t + 86400000, ent = x.entry; if (x.dir * (x.target - ent) <= 0) continue;
      // V.d1Min (nap): csak a nagy alakzatok – a minta legalább ennyi napos (a vonalai alapján), és a mért táv ≥ V.d1H (arány, alapból 0,25)
      if (V.d1Min) { const t0 = Math.min(x.t, ...(x.lines || []).flatMap(l => [l[0], l[2]])); if ((x.t - t0) / 86400000 < V.d1Min || Math.abs(x.target - ent) / ent < (V.d1H ?? 0.25)) continue; }
      D1W.push({ T0, d: x.dir, tgt: x.target, ent, why: `1D ${x.name} (${new Date(x.t).toISOString().slice(0, 10)}) célja ${f3(x.target)}` }); } }
  function d1Step(i, b) { const T = b.t + 300000;
    for (let q = D1W.length - 1; q >= 0; q--) { const o = D1W[q]; if (T < o.T0) continue; if (T - o.T0 > 120 * 86400000) { D1W.splice(q, 1); continue; }
      if (o.d > 0 ? b.h >= o.tgt : b.l <= o.tgt) { D1W.splice(q, 1);
        if (d1Last && Math.abs(d1Last.tgt / o.tgt - 1) < 0.03 && T - d1Last.T < 7 * 86400000) continue;
        d1Last = { tgt: o.tgt, T }; d1Pend.push({ ...o, until: T + 48 * 3600000, ext: o.d > 0 ? b.h : b.l }); } }
    for (const o of d1Pend) o.ext = o.d > 0 ? Math.max(o.ext, b.h) : Math.min(o.ext, b.l);
    if (T % 3600000 !== 0 || !d1Pend.length) return;
    const j = IHi.get(T); if (j == null || j < 1) return; const x = IH[j], p = IH[j - 1];
    for (let q = d1Pend.length - 1; q >= 0; q--) { const o = d1Pend[q]; if (T > o.until) { d1Pend.splice(q, 1); continue; }
      const rng = x.h - x.l; if (!(rng > 0)) continue; const top = Math.max(x.o, x.c), bot = Math.min(x.o, x.c);
      const rev = o.d > 0 ? ((x.h - top) / rng >= 0.5 && x.c < (x.h + x.l) / 2) || (x.c < x.o && p.c > p.o && x.c <= p.o && x.o >= p.c)
                          : ((bot - x.l) / rng >= 0.5 && x.c > (x.h + x.l) / 2) || (x.c > x.o && p.c < p.o && x.c >= p.o && x.o <= p.c);
      if (!rev || halted || V.noSB || sbDead) continue; d1Pend.splice(q, 1);
      const nd = -o.d, tp = o.ext + nd * (V.d1Ret ?? 0.382) * Math.abs(o.ext - o.ent);
      const t = openRk(nd, b, b.c, null, V.d1X ?? 1, `1D mintacél-forduló ${nd < 0 ? "short" : "long"}`, o.why, x.atr, TAKER_, curLines);
      if (t) { t.d1 = true; t.d1tgt = o.tgt; } if (t && nd * (tp - b.c) > 0) setTp(t, tp, `a mozgás ${V.d1Ret ?? 0.382}-es visszahúzása`, b); }
  }
  // kísérlet (V.vob = "w" | "wd"; Zsófi, 2026-12-03): a Volumatic order blokkok (1W, "wd": 1W + 1D) jelként – az érvényes blokk POC-jának
  // első érintésekor 24 órán belül az első 15m fordulógyertyára (kanóc / elnyelés) a blokk irányába DCA-s kör (bika blokk → long,
  // medve → short; V.vobGuard: shortnál az EMA20-őr). V.vobDca: az érvényes blokkok POC-jai DCA-jelöltek is (a DCA-láb oda kerülhet).
  const VOBS = [], vobPend = [];
  if (V.vob || V.vobDca) { const D = agg(86400000).map(x => ({ ...x, done: true }));
    for (const [W, nm] of [[7 * 86400000, "1W"], [86400000, "1D"]]) { if (nm === "1D" && (V.vob || "w") === "w" && V.vobDca !== "wd") continue; for (const o of volumaticOB(D, W)) VOBS.push({ ...o, tf: nm, used: false }); }
    // V.vob = "wc": csak az az 1D blokk számít, amelyik egy akkor érvényes, azonos irányú 1W blokkal átfed (a heti blokk megerősíti)
    if (V.vob === "wc") { const Wk = VOBS.filter(o => o.tf === "1W"); for (const o of VOBS) if (o.tf === "1D") o.skip = !Wk.some(w => w.bull === o.bull && w.known <= o.known && (w.dead == null || w.dead > o.known) && w.bot <= o.top && w.top >= o.bot); } }
  const vobAlive = (T, d) => VOBS.filter(o => o.known <= T && (o.dead == null || o.dead > T) && (d == null || o.bull === (d > 0)));
  function vobStep(i, b) { const T = b.t + 300000;
    if (V.vob) for (const o of VOBS) { if (o.used || o.skip || o.known > T || (o.dead != null && o.dead <= T)) continue; if (o.bull ? b.l <= o.poc : b.h >= o.poc) { o.used = true; vobPend.push({ o, until: T + 86400000 }); } }
    if (T % 900000 !== 0 || !vobPend.length) return; const k = i15.get(T - 900000); if (k == null || k < 1) return; const x = b15[k], p = b15[k - 1];
    for (let q = vobPend.length - 1; q >= 0; q--) { const { o, until } = vobPend[q]; if (T > until) { vobPend.splice(q, 1); continue; } const d = o.bull ? 1 : -1;
      const rng = x.h - x.l; if (!(rng > 0)) continue; const top = Math.max(x.o, x.c), bot = Math.min(x.o, x.c);
      const rev = d > 0 ? ((bot - x.l) / rng >= 0.5 && x.c > (x.h + x.l) / 2) || (x.c > x.o && p.c < p.o && x.c >= p.o && x.o <= p.c) : ((x.h - top) / rng >= 0.5 && x.c < (x.h + x.l) / 2) || (x.c < x.o && p.c > p.o && x.c <= p.o && x.o >= p.c);
      if (!rev || halted || V.noSB || sbDead) continue; vobPend.splice(q, 1);
      if (d < 0 && V.vobGuard && cfg.dailyAt) { const z = cfg.dailyAt(T); if (z && z.c > z.e20) continue; }
      openRk(d, b, b.c, null, V.vobX ?? 1, `Volumatic OB ${o.tf} ${d > 0 ? "long" : "short"}`, `${o.tf} ${o.bull ? "bika" : "medve"} blokk ${f3(o.bot)}–${f3(o.top)}, POC ${f3(o.poc)} érintve, fordulógyertya`, atr[i], TAKER_, curLines); }
  }
  // kísérlet (V.cme; Zsófi, 2026-12-03 – a CME gap mint jel): a BTC CME-ülésszünet utáni rése (a szünet előtti záróár és az
  // újranyitás közti eltérés ≥ V.cmeMin, alapból 0,3 %) – a CME rések többsége gyorsan kitöltődik, ezért az újranyitás utáni első
  // 5 percben a HYPE-on DCA-s kör a kitöltés irányába (a BTC felfelé nyitott → short, lefelé → long); V.cmeW: csak a hétvégi rések.
  // V.cmeExit: amikor a BTC kitölti a rést, a HYPE-kör zár (piaci áron), ha nyereségben van; "all": mindenképp.
  const CMEL = V.cme ? (globalThis.szezsoCme || cfg.cmeList || []).filter(g => Math.abs(g.o / g.lvl - 1) >= (V.cmeMin ?? 0.003) && (!V.cmeW || g.wk)) : [], CMEi = new Map(CMEL.map(g => [g.tRes + 300000, g]));
  function cmeStep(i, b) { const T = b.t + 300000, g = CMEi.get(T); if (!g || halted || V.noSB || sbDead) return; const d = g.o > g.lvl ? -1 : 1;
    if (d < 0 && V.cmeGuard && cfg.dailyAt) { const z = cfg.dailyAt(T); if (z && z.c > z.e20) return; }
    // V.cmeOne (2026-12-04 – 40 %-os határ): egyszerre csak egy azonos irányú CME-kör lehet nyitva (két rés egyszerre ne halmozzon)
    if (V.cmeOne && trades.some(x => x.dir === d && (x.window || "").startsWith("CME gap") && (x.state === "aktív" || x.state === "vár"))) return;
    const t = openRk(d, b, b.c, null, V.cmeX ?? 1, `CME gap ${d > 0 ? "long" : "short"}`, `BTC CME-rés ${Math.round(g.lvl)} (nyitás ${Math.round(g.o)}, ${g.wk ? "hétvégi" : "napi"}) – kitöltés felé`, atr[i], TAKER_, curLines);
    if (t) t.cmeFill = g.fill; }
  // kísérlet (Zsófi, 2026-12-03 – „szűrjük ki a feleslegesen, rossz helyen betett kereskedéseket”; szakirodalom: relatív erő
  // (Mansfield / Weinstein, Fidelity RSC, BTC-semleges alfa), V-alakú visszapattanás (sebesség + volumenváltás), többidősíkú
  // együttállás (Elder Triple Screen)). Mindhárom az utolsó LEZÁRT 1h gyertyáig számol:
  //  rsZ – relatív erő a BTC-hez: a HYPE 24 órás hozama mínusz béta × a BTC 24 órás hozama (béta a 30 napos 1h hozamokból),
  //        a maradék szórásával normálva; + = a HYPE erősebb (elszakad felfelé), − = gyengébb
  //  vb  – a visszapattanás minősége: az utolsó ≥ 6 %-os esés (48 órán belül) aljától 6 órán belül a visszahozott rész és a volumen-
  //        arány (visszapattanás / esés, óránként): ≥ 50 % és ≥ 1× → +1 (erős V, bikás); 6 óra után < 25 % és < 0,7× → −1 (gyenge
  //        visszapattanás); tükrözve emelkedés után
  //  mtf – többidősíkú együttállás: 1h, 4h, 1D – a záróár az EMA20 fölött / alatt és az EMA20 az EMA50 fölött / alatt (−6 … +6)
  // V.flt: a KDJ-csoport új köre nem nyílik, ha a jelek erősen ellene szólnak (V.fltRs, V.fltMtf, V.fltVb küszöbök), V.fltSize: a
  // méret a többidősíkú együttállással arányosan 0,5–1,25×.
  let FLT = null;
  function fltPrep() { if (FLT) return FLT; const H = agg(3600000), n = H.length, BT = globalThis.szezsoBtc1h || cfg.btc1h || null, bm = BT ? new Map(BT.map(x => [x.t, x.c])) : null;
    const rsZ = new Float64Array(n).fill(NaN), vb = new Int8Array(n), mtf = new Int8Array(n), idx = new Map(H.map((x, k) => [x.t + 3600000, k]));
    if (bm) { const rh = [], rb = []; for (let k = 1; k < n; k++) { const b0 = bm.get(H[k - 1].t), b1 = bm.get(H[k].t); rh.push(H[k].c / H[k - 1].c - 1); rb.push(b0 && b1 ? b1 / b0 - 1 : NaN);
        const W = 720; if (k < W + 24) continue; let sx = 0, sy = 0, sxx = 0, sxy = 0, m = 0; for (let q = k - W; q < k; q++) { const x = rb[q - 1], y = rh[q - 1]; if (!isFinite(x)) continue; sx += x; sy += y; sxx += x * x; sxy += x * y; m++; }
        if (m < 300) continue; const beta = (sxy - sx * sy / m) / Math.max(1e-12, sxx - sx * sx / m); let se = 0; for (let q = k - W; q < k; q++) { const x = rb[q - 1], y = rh[q - 1]; if (isFinite(x)) { const e = y - beta * x; se += e * e; } }
        const sd = Math.sqrt(se / m), bA = bm.get(H[k - 24].t), bB = bm.get(H[k].t); if (!bA || !bB) continue; rsZ[k] = ((H[k].c / H[k - 24].c - 1) - beta * (bB / bA - 1)) / (sd * Math.sqrt(24)); } }
    for (let k = 54; k < n; k++) { // visszapattanás: esés után (és tükrözve)
      for (const d of [1, -1]) { let lo = k, ext = d > 0 ? H[k].l : H[k].h; for (let q = k; q >= k - 6; q--) if (d > 0 ? H[q].l < ext : H[q].h > ext) { ext = d > 0 ? H[q].l : H[q].h; lo = q; }
        let hi = d > 0 ? -Infinity : Infinity, hiK = lo; for (let q = lo; q >= lo - 48 && q >= 0; q--) if (d > 0 ? H[q].h > hi : H[q].l < hi) { hi = d > 0 ? H[q].h : H[q].l; hiK = q; }
        const mv = d * (hi - ext) / hi; if (!(mv >= 0.06) || lo === hiK) continue; const r = d * (H[k].c - ext) / Math.abs(hi - ext), hrs = k - lo + 1;
        let vd = 0, vu = 0; for (let q = hiK + 1; q <= lo; q++) vd += H[q].v || 0; for (let q = lo + 1; q <= k; q++) vu += H[q].v || 0; const vr = (vu / Math.max(1, k - lo)) / Math.max(1e-9, vd / Math.max(1, lo - hiK));
        if (hrs <= 6 && r >= 0.5 && vr >= 1) { vb[k] = d; break; } if (hrs >= 6 && hrs <= 12 && r < 0.25 && vr < 0.7) { vb[k] = -d; break; } } }
    const ema = (a, L) => { const o = new Float64Array(a.length); let e = a[0]; const al = 2 / (L + 1); for (let q = 0; q < a.length; q++) { e = q ? e + al * (a[q] - e) : a[q]; o[q] = e; } return o; };
    const tf = (ms) => { const G = [], gi = new Int32Array(n); for (let k = 0; k < n; k++) { const t = H[k].t - H[k].t % ms, g = G[G.length - 1]; if (!g || g.t !== t) G.push({ t, c: H[k].c, end: k }); else { g.c = H[k].c; g.end = k; } gi[k] = G.length - 1; }
      const c = G.map(x => x.c), e20 = ema(c, 20), e50 = ema(c, 50); return k => { let j = gi[k]; if (G[j].end !== k) j--; if (j < 50) return 0; return Math.sign(c[j] - e20[j]) + Math.sign(e20[j] - e50[j]); }; };
    const f1 = tf(3600000), f4 = tf(14400000), fD = tf(86400000); for (let k = 0; k < n; k++) mtf[k] = f1(k) + f4(k) + fD(k);
    return FLT = { H, idx, rsZ, vb, mtf }; }
  function fltAt(T) { const F = fltPrep(), k = F.idx.get(T - T % 3600000); return k == null ? null : { rs: F.rsZ[k], vb: F.vb[k], mtf: F.mtf[k] }; }
  function fltVeto(dir, T) {
    if (cfg.ofVeto) { const v = cfg.ofVeto(T, dir); if (v) return "order book: " + v; }
    if (!V.flt) return null; const x = fltAt(T); if (!x) return null;
    if (isFinite(x.rs) && dir * x.rs <= -(V.fltRs ?? 2)) return `relatív erő a BTC-hez ${x.rs.toFixed(1)}σ (ellene)`;
    if (V.fltVb !== 0 && x.vb === -dir) return x.vb > 0 ? "erős V-visszapattanás (bikás) – short most nem" : "gyenge visszapattanás / erős V-tető – long most nem";
    if (dir * x.mtf <= -(V.fltMtf ?? 5)) return `többidősíkú együttállás ${x.mtf} (ellene)`;
    return null; }
  function fltSize(dir, T) { if (!V.fltSize) return 1; const x = fltAt(T); if (!x) return 1; return Math.max(0.5, Math.min(1.25, 1 + 0.25 * dir * x.mtf / 6 + (isFinite(x.rs) ? 0.1 * Math.max(-1, Math.min(1, dir * x.rs / 2)) : 0))); }
  // kísérlet: a fenti jelek BELÉPŐKÉNT (V.sigRs, V.sigVb): óránként, a lezárt 1h gyertya után
  //  sigRs: a HYPE elszakad a BTC-től – a BTC 24 órája ≤ −V.sigBtc (alapból 3 %) esik, a HYPE relatív ereje ≥ +2σ → long; tükrözve short
  //  sigVb: erős V-visszapattanás esés után → long (az esés irányával szemben), gyenge visszapattanás → short; tükrözve
  const sigLast = {};
  // V.vbRt (Zsófi, 2026-12-16: „Ennek itt kellett volna belépnie” – a V-visszapattanás az impulzus tetején, piaci áron lépett be, az ellenállás alatt;
  //  a jó belépő az áttört trendvonal / szint visszatesztje volt): a jel után NEM piaci belépő, hanem limit az áttört szint visszatesztjére –
  //  a jel előtti utolsó, a mostani ár alatt lévő (a visszapattanás alja fölötti) 1h csúcs vagy a lejtő trendvonal (két utolsó, egyre alacsonyabb
  //  csúcs) mostani értéke közül a magasabb; ha egyik sincs, a visszapattanás felénél. Érvényes V.vbRt órán át; ha az ár a visszapattanás alja alá
  //  megy, törlődik. Tükrözve a short jelre.
  const VBQ = [];
  function vbQueue(d, T, b) { const P = pvPrep(), H = szPrep().H, kh = lastIdx(H, T, 3600000); if (kh < 30) return; let ext = H[kh].l, cur = b.c;
    for (let q = kh; q > kh - 24; q--) ext = d > 0 ? Math.min(ext, H[q].l) : Math.max(ext, H[q].h);
    const L = (d > 0 ? P.hi : P.lo).filter(x => x.k <= T && x.t >= T - 14 * 86400000); let lvl = null, why = "";
    for (const x of L) if (d * (cur - x.p) > 0.004 * cur && d * (x.p - ext) > 0 && (lvl == null || d * (x.p - lvl) > 0)) { lvl = x.p; why = "áttört 1h " + (d > 0 ? "csúcs" : "alj"); }
    if (L.length >= 2) { const a = L[L.length - 2], c = L[L.length - 1]; if (d > 0 ? c.p < a.p : c.p > a.p) { const v = c.p + (c.p - a.p) / (c.t - a.t) * (T - c.t);
      if (d * (cur - v) > 0.004 * cur && d * (v - ext) > 0 && (lvl == null || d * (v - lvl) > 0)) { lvl = v; why = "áttört trendvonal"; } } }
    if (lvl == null) { lvl = ext + (cur - ext) / 2; why = "a visszapattanás fele"; }
    sigLast["vb" + d] = T; VBQ.push({ d, p: lvl, ext, exp: T + (V.vbRt) * 3600000, from: T, why }); }
  // V.tgtG (Zsófi, 2026-12-17 – „a második TP (zöld) volt short entry … nagyobb forma volt, és még a csésze TP-je, a bullflag TP-je sincs sokkal
  //  magasabban, azok DCA-k” · „ezt a robotnak is látnia kellett nélkülem”): a felismert formák (15m / 1h / 4h minták, a jelük lezárásakor ismert
  //  cél és 2. cél) céljánál NEM nyílik új kör a forma irányába – ott a mozgás kifut, visszateszt jön. Tiltva, ha a belépő a célhoz V.tgtG-n
  //  [0,5 %] belül van (csak 1h és 4h formák, az utolsó 5 napban jelezve; a 15m célok mindenütt ott vannak, és a célon túli új helyzet már nem tiltott).
  let TGD = null;
  function tgtPrep() { if (TGD) return TGD; const L = [];
    for (const [tf, ms] of [["1h", 3600000], ["4h", 14400000]]) { const B = agg(ms);   // csak a nagyobb formák (1h, 4h) – a 15m célok mindenütt ott vannak
      try { for (const x of patterns2(B, ms / 1000, Infinity, {}).sig) { const T0 = x.t + ms; for (const c of [x.target, x.target2]) if (c > 0 && x.dir) L.push({ T: T0, d: x.dir, p: c, tf, nm: x.name }); } } catch (e) { } }
    L.sort((a, c) => a.T - c.T); TGD = L; return L; }
  function tgtNear(T, d, e) { const L = tgtPrep(), g = V.tgtG; let best = null;
    for (let q = L.length - 1; q >= 0 && L[q].T > T - 5 * 86400000; q--) { const x = L[q]; if (x.T > T || x.d !== d) continue;
      if (Math.abs(e - x.p) <= g * x.p) { if (!best || Math.abs(x.p - e) < Math.abs(best.p - e)) best = x; } }
    return best; }
  // V.msc (Zsófi, 2026-12-17 – „az igen erős jel tömegelhet a párnával. Ezeknek a tömegkereskedéseknek nem kell hosszúaknak lenniük, inkább
  //  skalpok hosszban, a tömeg pedig helyettesíti a magas tőkeáttételt” · „a skalpnak is szoktam engedni egyet dinamikus TP-vel. De a jó helyen
  //  azonnal pozitív stopra lehet tenni”): igen erős jel (1h ÉS 4h RSI > 80, J > 100 short / RSI < 20, J < 0 long; vagy ≥ 3 különböző
  //  fordulójel 2 órán belül) → a következő párna bejön (egy mindig marad a likvidáció ellen), piaci belépő, méret = V.msc.x [3] × párna / ár;
  //  EGY DCA 1h-ATR × V.msc.d [1]-re; TP dinamikus: az átlagtól 1h-ATR × V.msc.tp [1]; ha az ár az átlagtól 0,5 ATR-t ment a javunkra → pozitív
  //  stop (átlag + díj); a DCA után ha még egyszer annyit megy ellenünk, vagy V.msc.h [12] óra eltelt → zár; a zárás után a párna kikerül.
  const MSC = { t: null, amt: 0, n: 0, last: -1 };
  function mscStep(i, b) { const T = b.t + 300000, S1 = SUBS1();
    if (MSC.t) { const t = MSC.t, d = t.dir, a = MSC.a;
      if (t.state === "aktív" && t.open > 0) {
        const tgt = t.avg + d * a * (V.msc.tp ?? 1); let px = null, why = "";
        if (!MSC.pos && (d > 0 ? b.h >= t.avg + 0.5 * a : b.l <= t.avg - 0.5 * a)) { MSC.pos = t.avg * (1 + d * 2 * TAKER_); wlog(t, `tömeges skalp: pozitív stop ${f3(MSC.pos)}`); }
        if (d > 0 ? b.h >= tgt : b.l <= tgt) { px = tgt; why = "tömeges skalp: dinamikus TP"; }
        else if (MSC.pos && (d > 0 ? b.l <= MSC.pos : b.h >= MSC.pos)) { px = MSC.pos; why = "tömeges skalp: pozitív stop"; }
        else if (t.filled >= 2 && (d > 0 ? b.l <= MSC.stop : b.h >= MSC.stop)) { px = MSC.stop; why = "tömeges skalp: a DCA után is ellenünk – zárás"; }
        else if (T - MSC.t0 >= (V.msc.h ?? 12) * 3600000) { px = b.c; why = "tömeges skalp: időkorlát"; }
        if (px != null) closePart(t, t.open, px, b, why, px === tgt ? MAKER : TAKER_); else return; }
      if (t.state === "aktív" && t.open > 0) return;
      const flt = y => y.dir * (b.c - y.avg) * y.open, eqA = S1.reduce((x, s) => x + base(s, b.t) + (realSub[s] || 0), 0) + trades.filter(y => !y.ext && y.sub && y.state === "aktív" && y.open > 0).reduce((x, y) => x + flt(y), 0);
      if (!V.cushP && eqA - MSC.amt > 0.5 * eqA) { for (const x of S1) DEP.a[x] = (DEP.a[x] || 0) - MSC.amt / S1.length; DEP.tot -= MSC.amt; DEP.k = Math.max(0, (DEP.k || 0) - 1);
        const rec = { t: b.t, px: b.c, amt: -MSC.amt, before: eqA, after: eqA - MSC.amt, pos: 0, why: "tömeges skalp vége: a párna visszakerül" }; DEP.log.push(rec); (globalThis.__dep = globalThis.__dep || []).push(rec); }
      (globalThis.__msc = globalThis.__msc || []).push({ t: MSC.t0, d: t.dir, pnl: Math.round((t.realized || 0) - (t.fees || 0)) }); MSC.t = null; return; }
    if (V.msc.big) return mscBig(i, b, T, S1);
    if (T % 3600000 !== 0 || T === MSC.last) return; MSC.last = T;
    if (!V.cushP && ((DEP.k || 0) + 1 >= V.depS.amts.length || (MNT && MNT.on) || BST.id)) return;
    let d = szStrong(T, 1) ? 1 : szStrong(T, -1) ? -1 : 0, why = d ? (d > 0 ? "1h és 4h RSI < 20, J < 0" : "1h és 4h RSI > 80, J > 100") : "";
    if (!d) { let lo = 0, hi = TWC.length - 1, k2 = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (TWC[m].T <= T) { k2 = m; lo = m + 1; } else hi = m - 1; }
      for (let q = k2; q >= 0 && TWC[q].T > T - 7200000; q--) if (TWC[q].why.split(", ").length >= 3) { d = TWC[q].d; why = TWC[q].why; break; } }
    if (!d) return; if (d < 0 && V.shZp) { const r = szShortOk(T, b.c); if (!r.ok && !szStrong(T, -1)) return; }
    const H = szPrep().H, kh = lastIdx(H, T, 3600000); if (kh < 20) return; let a = 0; for (let q = kh - 13; q <= kh; q++) a += H[q].h - H[q].l; a /= 14; if (!(a > 0)) return;
    const eq0 = S1.reduce((x, s) => x + base(s, b.t) + (realSub[s] || 0), 0), pos = trades.filter(y => !y.ext && y.sub && y.state === "aktív" && y.open > 0).reduce((x, y) => x + y.dir * y.open, 0);
    const amt = V.cushP ? Math.max(0, base("P", b.t) + (realSub.P || 0)) : depIn(b, b.c, eq0, pos, "tömeges skalp: a párna bejön"); if (!amt) return;
    const q0 = Math.floor((V.msc.x ?? 3) * amt / b.c * 10) / 10, dca = b.c - d * a * (V.msc.d ?? 1), sub = V.cushP ? "P" : S1[0];
    const t = { id: ++id, acc: "SB", sub, rk: true, dir: d, legs: [{ p: b.c, units: 1, why: "entry" }, { p: dca, units: 1, why: "DCA1" }], unit: q0, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: b.t, window: "Tömeges skalp",
      wkey: "rx" + b.t + d + "msc", fvg: null, target: null, L: null, atr: atr[i], fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [], noTp1: true, msc: true, why: `igen erős jel: ${why} – tömeges skalp a párnával` };
    trades.push(t); fill(t, 0, b, TAKER_); MSC.t = t; MSC.amt = amt; MSC.a = a; MSC.t0 = T; MSC.pos = null; MSC.stop = dca - d * a * (V.msc.d ?? 1); MSC.n++; }
  // V.msc.big (Zsófi, 2026-12-17 – „csak nagyobb mintánál skalpoljon, ahol egyezés van kulcsszinttel”; „a második TP volt short entry … plusz
  //  ázsia teteje kb.” · „a csésze TP-je, a bullflag TP-je sincs sokkal magasabban, azok DCA-k”): egy 1h / 4h forma céljánál (utolsó 5 nap),
  //  ha a cél egy kulcsszinttel esik egybe (30 napos megerősített 1h csúcs / alj V.msc.k [0,5 %]-on belül) → ellenirányú skalp limittel a célon;
  //  DCA a következő nagyobb célon (ha 0,5–4 % távolságban van), különben 1 ATR-rel; súly 1 : V.msc.w [2]; a kezelés ugyanaz (dinamikus TP,
  //  pozitív stop, a DCA után stop, időkorlát). Célonként egyszer.
  const MSCU = new Set();
  function mscBig(i, b, T, S1) { const L = tgtPrep(), g = V.msc.k ?? 0.005; let hit = null;
    for (let q = L.length - 1; q >= 0 && L[q].T > T - 5 * 86400000; q--) { const x = L[q]; if (x.T > T || !(V.msc.tf || ["4h"]).includes(x.tf)) continue; const key = x.T + ":" + x.p; if (MSCU.has(key)) continue;
      if (MSC.lastB && T - MSC.lastB < (V.msc.cd ?? 24) * 3600000) return;
      if (!(x.d > 0 ? b.h >= x.p && b.o < x.p : b.l <= x.p && b.o > x.p)) continue;
      const P = pvPrep(); let lv;
      if (V.msc.lv === "tl") {   // Zsófi, 2026-12-17: „a helyes forma helyes nyíl-TP-je, ami másik formához érkezésnél nyílik (másik trendvonala)” – a cél egy MÁSIK
        //  forma trendvonalán van: az utolsó két megerősített 1h csúcson (longnál aljon) átmenő vonal (bármilyen dőlés, 14 napon belül) mostani értéke
        const R = (x.d > 0 ? P.hi : P.lo).filter(y => y.k <= T && y.t >= T - 14 * 86400000); lv = [];
        if (R.length >= 2) { const a = R[R.length - 2], c = R[R.length - 1], v = c.p + (c.p - a.p) / (c.t - a.t) * (T - c.t); if (Math.abs(v - x.p) <= g * x.p) lv.push({ p: v, tl: true }); } }
      else lv = (x.d > 0 ? P.hi : P.lo).filter(y => y.k <= T && y.t >= T - 30 * 86400000 && Math.abs(y.p - x.p) <= g * x.p);
      if (lv.length < (V.msc.n ?? 1)) continue; MSCU.add(key); MSC.lastB = T; hit = { x, lv: lv[lv.length - 1] }; break; }
    if (!hit) return; const s = -hit.x.d, p = hit.x.p;
    if (s < 0 && V.msc.sz && V.shZp) { const r = szShortOk(T, p); if (!r.ok) return; }
    const H = szPrep().H, kh = lastIdx(H, T, 3600000); if (kh < 20) return; let a = 0; for (let q = kh - 13; q <= kh; q++) a += H[q].h - H[q].l; a /= 14; if (!(a > 0)) return;
    let dca = null; for (let q = L.length - 1; q >= 0 && L[q].T > T - 5 * 86400000; q--) { const x = L[q]; if (x.T > T || x.d !== hit.x.d) continue; const r = hit.x.d * (x.p - p) / p;
      if (r >= 0.005 && r <= 0.04 && (dca == null || hit.x.d * (x.p - dca) < 0)) dca = x.p; }
    const dW = dca != null ? "nagyobb forma célja" : "1 ATR"; if (dca == null) dca = p - s * a * (V.msc.d ?? 1);
    const amt = V.cushP ? Math.max(0, base("P", b.t) + (realSub.P || 0)) : 0; if (!amt) return; const w = V.msc.w ?? 2;
    const q0 = Math.floor((V.msc.x ?? 1) * amt / p * 10) / 10; if (!(q0 > 0)) return;
    const t = { id: ++id, acc: "SB", sub: "P", rk: true, dir: s, legs: [{ p, units: 1, why: "entry" }, { p: dca, units: w, why: "DCA1 (" + dW + ")" }], unit: q0, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: b.t, window: "Tömeges skalp",
      wkey: "rx" + b.t + s + "mscb", fvg: null, target: null, L: null, atr: atr[i], fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [], noTp1: true, msc: true,
      why: `nagyobb forma (${hit.x.tf} ${hit.x.nm}) célja ${f3(p)} = ${hit.lv.tl ? "másik forma trendvonala" : "kulcsszint (1h " + (hit.x.d > 0 ? "csúcs" : "alj") + ")"} ${f3(hit.lv.p)} – ellenirányú skalp a párnával, DCA ${f3(dca)} (${dW})` };
    trades.push(t); fill(t, 0, b, MAKER); MSC.t = t; MSC.amt = amt; MSC.a = a; MSC.t0 = T; MSC.pos = null; MSC.stop = dca - s * a * (V.msc.d ?? 1); MSC.n++; }
  // az Elemzés kártya szerkezeti belépői (v5.04, Zsófi 2026-12-20 07:37–07:39: „Eztva 2 tervet meg tudod írni a robotnak?” · „Bővítsd, legyen
  //  kisebb méret is, oldd meg, hogy te meg tudd mondani neki.”): egy kártyán TÖBB belépő (long és short is), belépőnként
  //   • kind: "limit" (alap – longnál a belépőn vagy alatta, előre kitett limit) vagy "kitores" (longnál a belépő fölé érve, piaci),
  //   • DCA-k (1-1-2-… arány), stop, és TÖBB TP: tps [{ p, pct }] – a pct a TP-nél még nyitott rész %-a (az utolsó TP mindig a teljes maradék);
  //     TP1 után a maradék fut tovább, a DCA-k is maradnak (Zsófi 06:44: „Tp1 rész tp, maradék fut, legalább könnyebb lett volna dcazni.”),
  //   • méret: x × a számla tőkéje a BELÉPŐ láb névértéke (alap 1; kisebb: 0,5 / 0,25; legfeljebb 2), a teljes kör legfeljebb 4 × tőke.
  //  (Eddig: a kockázat a stopig × tőke, legfeljebb 10 × tőke – egy szűk stoppal ~2700 HYPE lett volna; élő kártya nem volt.)
  //  A kör kivétel a gépi shortszabályok alól (a te elemzésed, nem a gép tippje).
  const CARDU = new Set(); let CARDP = [];
  // (v5.04, Zsófi 08:02–08:12: „ha van kártyás kereskedés, akkor a robot csak azt kereskedi. Ha nincs, akkor az ő prigija szerint megy.” · „Mindenre igen.”):
  //  amíg él egy kártya, amelyen van belépő, a robot saját új körei nem nyílnak (a már nyitottakat továbbra is kezeli)
  const cardAny = T => { if (!V.elem || !cfg.elemAct) return null; const C = cfg.elemAct(T); return C && (C.setups || []).length ? C : null; };
  // (v5.17, Zsófi 2026-12-22 09:33: „a kártya mellett mehetne a robot, persze tiszteletben tartva a kártyát” · 2026-12-24 08:11: „szinte alig kereskedünk le bármit … Erre lenne
  //  jó a robot jó jelekkel”) C.sajat = { k }: a kártya mellett a robot saját körei is nyílnak – csak a kártya irányába, a kártya célja alatt, k-szoros mérettel. A kártyás és a
  //  saját körök krach-kerete és áttétkorlátja KÜLÖN számolódik (SAJ), így egyik sem veszi el a másik DCA-it. Kártya nélkül semmit nem változtat
  // (v5.19, Zsófi 2026-12-24 08:28: „a meglévő kereskedéseket is figyelembe kellene vennie a robotnak, illetve a stratégiát is”) a robot saját köre nem megy szembe a bent lévő
  //  kártyás körrel: amíg az a TP1-ét nem érte el, ellenirányban csak a TP1-énél (vagy azon túl) nyílhat saját kör – ott, ahová a stratégia az árat várja
  const cardSzembe = (dir, e, C) => !!(C && C.sajat) && trades.some(x => x.card && x.state === "aktív" && x.open > 0 && x.dir === -dir && (x.lanc ? !x.lanc.off : x.cTpI === 0 && !(x.cTpHit || []).length) && x.cTp > 0 && x.dir * (x.cTp - e) > 0.0005 * e);
  const cardOnly = T => { const C = cardAny(T); return C && !C.sajat ? C : null; };
  const cardTps = u => { const L = (u.tps && u.tps.length ? u.tps : u.tp > 0 ? [{ p: u.tp, pct: 100 }] : []).filter(x => x && x.p > 0).map(x => ({ p: +x.p, pct: Math.max(1, Math.min(100, +x.pct || 100)) }));
    return L.sort((x, y) => u.dir * (x.p - y.p)); };
  const cardUnit = (u, sub, T) => { const eq2 = sizeEq(sub, T), x = Math.max(0.05, Math.min(2, +u.x || 1)), ps = [u.entry, ...(u.dcas || []).filter(v => v > 0)];
    const W = Array.isArray(u.w) && u.w.length === ps.length && u.w.every(v => v > 0 && v <= (u.wMax || 8)) ? u.w.map(Number) : ps.map((p, j) => j < 2 ? 1 : 2 ** (j - 1)),   // u.w: a lábak aránya (pl. [1, 2]), alap 1-1-2-…
      cap = 4 * eq2 / ps.reduce((a, p, j) => a + W[j] * p, 0), un = Math.min(u.qty > 0 ? +u.qty : x * eq2 / u.entry, cap);   // u.qty (2026-12-20 08:41): az első láb pontos HYPE-mennyisége – nem függ a belső tőkeszámítástól
    return { un: Math.floor(un * 10) / 10, ps, W }; };
  // (v5.10, Zsófi 2026-12-22 21:29–21:31: „Olyan későn teszi ki?” · „Most írd meg.”) AZONNALI KÁRTYA: a robot az új kártyát a gyertya közben is kiteszi
  //  (cardPreview: csak a szintek változnak, töltést nem számol). cfg.cardRun(id, bar): az így kitett kártya gyertyáján NEM a gyertya csúcsa / alja dönt
  //  (abban a kártya előtti ár is benne van), hanem a tőzsdei töltések: fills [{ kind: "L" | "T", dir, kor (a kör első töltésének ideje – a sorszáma két számolás közt eltolódhat), k, p, q }] (belépőnél kind "E", p = a limit ára)
  // (v5.14) harmonikus kör: ha egy DCA már töltött és TP még nem volt, a cél a forma teteje / alja (D) – de csak akkor, ha az az átlaghoz képest nyereséges
  //  (v5.15, Zsófi 2026-12-24 01:15: „ha nagyon elmegy az ár, akkor már nem a forma teteje a tp, hanem pozitív részzárás erős jelre”) t.harmF: ennyi DCA után
  //  a D már nem cél (a forma eredeti TP-i maradnak kint), a részzárás a jelnél: cardStep
  // (v5.22, Zsófi 2026-12-24 11:02–11:09: „Legkésőbb 74.5nél vissza fog esni minimum 71.6ig az ár.” · „71.65ön a 80 százaléka zár.”) u.tpDca = [{ k, tps }]: a k-adik DCA
  //  töltése után a kör TP-lépcsője ez lesz (a nagyobb k felülírja a kisebbet); a már teljesült vagy nem nyereséges szint kimarad. A forma csúcsa / alja (harmD) ilyenkor nem cél
  const tpDcaRe = t => { const n = t.filled - 1 - (t.cPlus || 0), z = (t.cTpD || []).filter(x => x.k <= n).sort((x, y) => y.k - x.k)[0]; if (!z) return false;
    if (t.cTpDk !== z.k) { const a = t.avg; /* nem ravg: a tőzsdei átlag a DCA utáni első számoláskor még a DCA előtti (próbatőzsde, 2026-12-24 11:25) */ t.cTpDk = z.k; t.harmT = null; t.cTps = z.tps.filter(x => !(t.cTpHit || []).some(p => Math.abs(p - x.p) < 1e-6) && t.dir * (x.p - a) > a * (MAKER + TAKER_) * 2); t.cTpI = 0; } return true; };
  const harmTp = t => { if (t.lanc) return; if (t.cTpD && tpDcaRe(t)) return; if (t.harmF > 0 && t.filled > t.harmF) { if (t.harmT) { t.cTps = t.harmT; t.harmT = null; } return; } if (t.harmD > 0 && t.filled > 1 && t.cTpI === 0 && (t.cTps.length > 1 || t.harmX) && t.avg > 0 && t.dir * (t.harmD - t.avg) > t.avg * (MAKER + TAKER_) * 2) { t.harmT = t.cTps; t.cTps = [{ p: t.harmD, pct: 100 }]; } };
  // (v5.31, Zsófi 2026-12-25 04:51: „simán lehetett volna 80 hype, tp1 60 százalék lepakol. Dca 1 71.45 80 hypera kiegészít, a dca2őt tudjuk.”) u.kieg = { p, q }:
  //  VISSZATÖLTŐ DCA – csak részzárás (TP) UTÁN kerül ki a p szintre, és pontosan q HYPE-ra egészíti ki a kört. TP előtt nincs (nem növeli a teljes kört). A betöltése után
  //  a kör eredeti TP-lépcsője újraindul. A többi DCA (74,28 stb.) változatlan; a DCA-sorba nem számít bele (cPlus)
  const kiegKi = t => { const K = t.cKieg; if (!K || K.kesz || !(t.open > 0)) return; const q = Math.round((K.q - t.open) * 10) / 10, van = K.i === t.filled && t.legs[K.i] && t.legs[K.i].kg; if (q < 0.1) return;
    const l = { p: K.p, units: q / t.unit, why: `visszatöltés ${K.q} HYPE-ra (részzárás után)`, kg: 1 }; if (van) t.legs[K.i] = l; else if (K.i == null) { t.legs = [...t.legs.slice(0, t.filled), l, ...t.legs.slice(t.filled)]; K.i = t.filled; } };
  const kiegBe = t => { const K = t.cKieg; if (!K || K.kesz || K.i == null || !(t.filled > K.i)) return; K.kesz = true; t.cPlus = (t.cPlus || 0) + 1; const a = t.avg, L = t.cTps0.filter(z => t.dir * (z.p - a) > a * (MAKER + TAKER_) * 2); if (L.length) { t.cTps = L; t.cTpI = 0; t.cTpHit = []; } };
  const cardTpNow = t => { kiegBe(t); harmTp(t); const z = t.open > 0 && t.cTps[t.cTpI]; t.cTp = z ? z.p : null; t.cTpPart = z ? (t.lanc ? z.pct / 100 : t.cTpI === t.cTps.length - 1 ? 1 : t.cAnch > 0 ? cardTpQ(t, z) / t.open : z.pct / 100) : null; };
  // (v5.13, Zsófi 2026-12-23 09:28: „ez lehet egy horgony long” · 09:31: „a felét zárjuk 71.47en, a maradék fut 97.7ig” · 11:10: „Ha nagy esés van, mindig a legalsó
  //  long a horgony. Ha ez feljebb van, kiszedheti.”) u.anch: a kör horgony része HYPE-ban. A dinamikus TP ezt a részt NEM zárja, amíg ez a kör a legalsó nyitott
  //  kártyás long (shortnál a legfelső). Ha lejjebb már nyitva van egy másik, a horgony az, és ezt a kört a dinamikus TP egészben zárja (csak nyereségben).
  //  Az utolsó előtti fix TP a horgony kivételével mindent zár (a DCA-t is), az utolsó fix TP (a horgonyé) a váltás után is megmarad.
  //  (11:18: „a horgony mindig max 40 százaléka az eredeti entrynek”) felső korlát: az első belépő 40 %-a – a DCA-k nem számítanak bele
  const cardAnch = (u, q0) => u.anch > 0 ? Math.min(+u.anch, Math.floor(q0 * 4 + 1e-6) / 10) : 0;
  const cardEnt = t => t.cEntry ?? t.legs[0].p, cardOuter = t => !trades.some(x => x !== t && x.card && x.state === "aktív" && x.open > 0 && x.dir === t.dir && t.dir * (cardEnt(t) - cardEnt(x)) > 0);
  const cardAnchQ = t => t.cAnch > 0 && cardOuter(t) ? Math.min(t.open, t.cAnch) : 0;
  function cardTpQ(t, z) { return t.cAnch > 0 && t.cTpI === t.cTps.length - 2 && t.open > t.cAnch ? Math.round((t.open - t.cAnch) * 10) / 10 : t.open * z.pct / 100; }
  // (v5.16, Zsófi 2026-12-24 07:09–07:31: „arról volt szó, hogy kiegészítjük a meglévőt” · „Mindig részzárás van … ugyanazt a kereskedést csúsztatjuk”) C.harm.egy: a nyitott
  //  kártyás kör MAGA a lánc. cardRe: a fix TP-n (nem az utolsón) lezárt rész; nagyon erős azonos irányú jelre, a részzárás áránál legalább C.harm.re %-kal jobb áron
  //  pontosan ennyi töltődik vissza, és ugyanaz a TP újra él. cardElso: jelre jöhet-e a következő láb (az első DCA, vagy legfeljebb egy belépőnyi)
  const cardRe = (t, z, q, b, x) => { if (!t.lanc && z && q > 0) t.cRe = { p: z.p, x: x || z.p, pct: z.pct, q: Math.round(((t.cRe ? t.cRe.q : 0) + q) * 10) / 10, t: b.t }; };
  const cardElso = (t, l, k) => l && !l.off && l.p > 0 && l.units <= (k === 1 ? 2.2 : 1.2) * t.legs[0].units;
  const cardDynOn = t => { if (t.cDyn) { t.cTps = t.cAnch > 0 ? t.cTps.slice(-1) : []; t.cTpI = 0; } };
  //  u.upd: true = a legutóbb nyílt azonos irányú kártyás kör (a régi szabály); szöveg = PONTOSAN az a kör, amelyet ez a belépő nyitott ("<kártya-azonosító>:<sorszám>") –
  //  több nyitott long körnél (pl. fő kör + rács) így nem a rossz kör szintjei íródnak át
  const cardUpdT = u => trades.filter(x => x.card && x.state === "aktív" && x.dir === u.dir && x.open > 0 && (typeof u.upd !== "string" || x.cardKey === u.upd)).pop();
  // (v5.13, Zsófi 2026-12-23 09:32–09:34: „A 65.3as egyórás zárás szerintem kis idő.” · „Kódmódosítás kell, figyelnie kell a 4h, 1dt is.”) u.invs: [{ h, p }] –
  //  a kör érvénytelenítő szintjei nagyobb idősíkon: h = 1 / 4 / 24 órás (UTC-hez igazított) gyertya ZÁRÁSA a p túloldalán. Bármelyik teljesül, a hatása ugyanaz, mint az
  //  u.inval 1 órás zárásáé (u.dyn mellett: a fix TP-k helyett dinamikus TP, csak nyereségben). A kanóc nem számít. Az u.inval mellettük tovább él.
  const cardInvs = u => { const L = (u.invs || []).filter(z => z && [1, 4, 24].includes(+z.h) && z.p > 0).map(z => ({ h: +z.h, p: +z.p })); return L.length ? L : null; };
  function cardUpd(u, C, t0) {
        // (v5.19, Zsófi 2026-12-24 10:12: „Shortot pedig szedd majd ki a tp1nél.”) a jelre nyílt láncot a kártya név szerint átveheti: onnantól rendes kártyás kör, a kártya DCA-ival és
        //  TP-ivel (pl. TP1-en egészben zár). Ha közben DCA töltött és a cél nem jött, a forma csúcsa / alja az új cél (harmTp), mint eddig
        if (t0.lanc) { t0.lanc = null; t0.harmX = true; t0.harmT = null; }
        const ps = [t0.legs[0].p, ...(u.dcas || []).filter(v => v > 0)], W = Array.isArray(u.w) && u.w.length === ps.length && u.w.every(v => v > 0 && v <= 16) ? u.w.map(Number) : ps.map((p, j) => j < 2 ? 1 : 2 ** (j - 1));
        const pl = t0.cPlus || 0;   // (v5.16) a jelre visszatöltött lábak nem számítanak bele a kártya DCA-sorába
        t0.legs = pl ? [...t0.legs.slice(0, t0.filled), ...ps.map((p, j) => ({ p, units: W[j], why: `DCA${j} (kártya-módosítás)` })).slice(t0.filled - pl)] : ps.map((p, j) => j < t0.filled ? t0.legs[j] : { p, units: W[j], why: `DCA${j} (kártya-módosítás)` });
        // (2026-12-21 16:32–16:36, Zsófi: „Mindent csinálj meg.”) a módosítás NEM élesíti újra a már teljesült TP-ket: az új lépcsőből kimarad minden
        //  olyan szint, amelyen ez a kör már zárt (eddig a lépcső elölről indult, így egy teljesült TP1 újra zárhatott volna)
        if ((u.tps || []).length) { const hit = (t0.cTps || []).slice(0, t0.cTpI).map(z => z.p0 || z.p).concat(t0.cTpHit || []); t0.cTpHit = hit;
          t0.cTps = cardTps(u).filter(z => !hit.some(p => Math.abs(p - z.p) < 1e-6) && !(ravg(t0) > 0 && t0.dir * (z.p - ravg(t0)) < ravg(t0) * (MAKER + TAKER_) * 2)); t0.cTpI = 0; }   // (v5.09) a módosításnál is: az átlagár rossz oldalán / a díjakon belül lévő TP kimarad
        // (v5.31) visszatöltő DCA a futó körön: a módosítás megadhatja vagy leveheti (kieg: null); ha nem említi, a meglévő marad, és az átírt létrába újra bekerül
        if (u.kieg !== undefined || (t0.cKieg && !t0.cKieg.kesz)) { const K = u.kieg !== undefined ? u.kieg : t0.cKieg; t0.cKieg = K && K.p > 0 && K.q > 0 ? { p: +K.p, q: +K.q, i: null } : null; if ((u.tps || []).length || !t0.cTps0) t0.cTps0 = (u.tps || []).length ? cardTps(u) : t0.cTps; if (t0.cKieg && (t0.cTpI > 0 || (t0.cTpHit || []).length)) kiegKi(t0); }
        t0.cInv = u.inval > 0 ? +u.inval : C.inval > 0 ? +C.inval : t0.cInv;   // (2026-12-20 11:43) u.inval: a kör saját érvénytelenítő szintje (rács)
        t0.cTpD = Array.isArray(u.tpDca) && u.tpDca.length ? u.tpDca : null; t0.cTpDk = 0;
        t0.cTpMin = u.tpmin > 0 ? +u.tpmin : 0; t0.cInvs = cardInvs(u); t0.cAnch = cardAnch(u, t0.legs[0].units * t0.unit);   // (v5.13) 4 órás / napi érvénytelenítő zárások
        // (2026-12-21 javítás: ez a sor eddig a fenti megjegyzés végére csúszott, így a módosító kártya a dinamikus TP-t és a stopot nem írta át)
        t0.cDyn = !!u.dyn; t0.cDynL = u.dynLeg > 0 ? +u.dynLeg : 0; if (u.stop === 0 || u.stop > 0) t0.cStop = u.stop > 0 ? u.stop : null;
        if (t0.cAnch > 0 && t0.open <= t0.cAnch + 0.04) { t0.cTps = t0.cTps.slice(-1); t0.cTpI = 0; }   // (v5.13) ha már csak a horgony van nyitva, a módosítás sem ad neki közelebbi TP-t
        cardTpNow(t0);   // (v5.10) az új TP rögtön ez a kör TP-je (eddig a tőzsdére csak a KÖVETKEZŐ 5 perces záráskor került ki)
        wlog(t0, `kártya-módosítás: DCA ${ps.slice(1).map(f3).join(" / ")} (arány ${W.join(":")})${u.dyn ? ", érvénytelenedés után dinamikus TP" : ""}${u.dynLeg > 0 ? `, a ${u.dynLeg}. DCA töltése után dinamikus TP is` : ""}`); }
  // (2026-12-29 21:15, Zsófi: „Ne az egyszerűbbet válaszd soha, hanem a kedvezőbbet!”) a kártya MINDEN DCA-ja a belépővel együtt kint van a tőzsdén (labak); ezért egy
  //  gyertyán belül több láb is teljesülhet, és a könyvelés is mindet viszi (LABT óta; a régi köröknél marad a gyertyánkénti egy láb)
  const LABT = globalThis.SZEZSO_LABT || 1798576200000, tobbLab = (t, b) => { if (!(b.t >= LABT) || t.lanc || t.cKieg || t.harmD) return; while (t.filled < t.legs.length && !t.legs[t.filled].off && t.legs[t.filled].p > 0 && (t.dir > 0 ? b.l <= t.legs[t.filled].p : b.h >= t.legs[t.filled].p)) { const n = t.filled; fill(t, n, b, MAKER); if (t.filled === n) break; } };
  const cardPend = (C, u, k, un, W, sub) => CARDP.push({ ...(!(u.kieg && u.kieg.p > 0) && (u.dcas || []).length ? { labak: (u.dcas || []).filter(v => v > 0).map((p, j) => ({ k: j + 1, p: +p, q: un * W[j + 1] })) } : {}), key: C.id + ":" + k, dir: u.dir, px: u.entry, qty: +(un * W[0]).toFixed(2), sub, why: `Elemzés ${u.dir > 0 ? "long" : "short"} – függő limit ${f3(u.entry)}${C.src === "claude" ? " (Claude-kártya)" : ""}` });
  // a most érkezett kártya állapota az utolsó LEZÁRT gyertya után (a robot ezt teszi ki rögtön); a szimuláció története nem változik tőle
  function cardPreview(C) { const lb = bars[bars.length - 1]; if (!lb || halted || sbDead || !C || !C.setups) return; const T = lb.t + 300000, sub = SUBS1()[0]; CARDP = [];
    C.setups.forEach((u, k) => { if (CARDU.has(C.id + ":" + k) || !(u.entry > 0) || !u.dir) return;
      if (u.upd) { const t0 = cardUpdT(u); if (t0) cardUpd(u, C, t0); return; } if (u.kind === "kitores" || u.kind === "sopres" || cardDup(C, u)) return;
      const { un, W } = cardUnit(u, sub, T); if (un > 0) cardPend(C, u, k, un, W, sub); }); }
  // (v5.12) egy új kártyába átmásolt limit, amelynek a köre közben már MEGNYÍLT (ugyanaz az irány és belépőár), nem nyit még egyszer ugyanott (Zsófi: nincs
  //  újranyitás ugyanazon a helyen). A módosításhoz továbbra is u.upd kell. Csak a 2026-12-23 07:00 utáni kártyákra (a múlt könyvelése nem változik)
  // (v5.15) A CSÚSZÓ LÁNC – Zsófi szabályai, 2026-12-24 01:06–01:19: a nagyon erős harmonikus jelnél nyit; „a 74es limit váljon a dcajává”, „a stratégiai lánc lépcsőjévé
  //  válik”; „A részzárás 60 százalék, a tp1. 25 százalék a tp2.” (15 % bent marad); „Mindig részzárás van. … ugyanazt a kereskedést csúsztatjuk”: a részzárás árától a lánc
  //  ugyanazokkal a távolságokkal újraindul, és csak a lezárt részt pótolja; „az első dca jelre, mert az eleve egy entryre egészíti ki”; „a tp is lehet dinamikus”; „ha nem jön
  //  össze a forma tpje … a következő tp a forma teteje, alja”; „ha nagyon elmegy az ár, akkor … pozitív részzárás erős jelre”. Mínuszban soha nem zár.
  //  t.lanc: q0 belépőméret, G a DCA-k távolsága, S a halmozott méretek, nd hányadik DCA-nál tart, off már volt részzárás, st hányadik TP, ref a lánc kezdőára, lc az utolsó részzárás
  const lr1 = v => Math.round(v * 10) / 10;
  function lancLegs(t) { const L = t.lanc, d = t.dir, out = t.legs.slice(0, t.filled); let cum = t.open; for (let i = L.nd; i < L.G.length; i++) { if (L.off && i === 0) continue; const k = lr1(L.S[L.off ? i : i + 1] - cum); if (k < 0.1) continue;
      out.push({ p: +(L.ref * (1 - d * L.G[i])).toFixed(3), units: k / t.unit, why: `DCA${i + 1} (csúszó lánc)`, nd: i + 1 }); cum += k; } t.legs = out; }
  function lancTp(t) { const L = t.lanc, a = ravg(t), lv = L.nd === 0 || (L.nd < 2 && L.off && L.st > 0) ? [L.t1, L.t2][L.st] : L.nd === 1 ? [L.D, L.t1][L.st] : 0;
    t.cTps = lv > 0 && t.dir * (lv - a) > a * 0.0014 ? [{ p: lv, pct: [60, 62.5][L.st] }] : []; t.cTpI = 0; cardTpNow(t); }
  // (v5.25, Zsófi 2026-12-24 14:40: „Építsd be.”) a forma + visszateszt jel (j.vt) csak akkor él, ha az akkor érvényes kártyán C.harm.vt = 1
  const harmJ = T => { if (typeof cfg.harmAt !== "function") return []; const L = cfg.harmAt(T) || []; if (!L.some(j => j.vt)) return L; const C = cfg.elemAct ? cfg.elemAct(T) : null, vt = !!(C && C.harm && C.harm.vt); return L.filter(j => !j.vt || vt); };
  function lancPart(t, x, b) { const L = t.lanc; L.st++; L.lc = b.t; L.ref = x; L.nd = 0; L.off = true; lancLegs(t); lancTp(t); }   // a részzárás UTÁN hívandó
  function lancBuy(t, q, b, why, nd) { q = lr1(q); if (q < 0.1) return false; t.legs = [...t.legs.slice(0, t.filled), { p: +b.c.toFixed(3), units: q / t.unit, why, nd }]; fill(t, t.filled, b, TAKER_); t.lanc.nf = t.filled; return true; }
  function lancStep(t, b, noLv) { const L = t.lanc, d = t.dir, T = b.t + 300000, t15 = T % 900000 === 0, bad = d > 0 ? b.l : b.h, gd = d > 0 ? b.h : b.l, J = t15 ? harmJ(T) : []; let f = t.lastFill === b.t;
    // (v5.16, Zsófi 2026-12-24 07:31: „A formaváltást a kereskedéses jelzéseknél is nézni kell.”) ha a láncot indító forma csúcsa / alja továbbment vagy a forma átváltott, a célok is mennek vele
    { const u = J.find(j => j.k && j.k === L.k && j.dir === d); if (u) { L.D = u.D; L.t1 = L.res && u.tp1r > 0 ? u.tp1r : u.tps[0]; L.t2 = u.tps[1]; } }
    if (t.filled !== L.nf) { const l = t.legs[t.filled - 1]; if (l && l.nd != null) L.nd = l.nd; L.st = 0; L.nf = t.filled; }   // a láb-kitöltő is tölthette
    if (!noLv) { while (t.filled < t.legs.length && d * (t.legs[t.filled].p - bad) >= 0) { const l = t.legs[t.filled]; fill(t, t.filled, b, MAKER); L.nd = l.nd; L.st = 0; L.nf = t.filled; f = true; }
      while (L.nd < L.G.length && d * (L.ref * (1 - d * L.G[L.nd]) - bad) >= 0 && !(L.off && L.nd === 0 && L.G.length > 1 && d * (L.ref * (1 - d * L.G[1]) - bad) < 0)) L.nd++; }
    if (L.off && L.nd === 0 && t15 && (kdjOpp(-d, T) || J.some(j => j.dir === d && j.sz === 2)) && d * (t.avg - b.c) > 0 && d * (L.ref - b.c) >= 0.01 * L.ref) { L.nd = 1; if (lancBuy(t, L.S[0] - t.open, b, "DCA1 – jelre, egy teljes belépőre egészít ki (csúszó lánc)", 1)) { f = true; L.st = 0; } }
    if (f) { lancLegs(t); lancTp(t); return; }
    const z = t.cTps[0]; let x = 0, why = "", rate = MAKER;
    if (!noLv && z && d * (gd - z.p) >= 0) { x = z.p; why = `TP${L.st + 1}`; }
    else if (t15 && L.st < 2 && (kdjOpp(d, T) || J.some(j => j.dir === -d && j.sz === 2)) && d * (b.c - ravg(t)) > ravg(t) * 0.004 && b.t - L.lc >= 14400000) { x = b.c; why = "részzárás erős jelre"; rate = TAKER_; }
    if (x > 0) { const q = lr1(t.open * [0.6, 0.625][L.st]); if (q >= 0.1 && q < t.open) { closePart(t, q, x, b, `Elemzés: ${why} (${["60 %", "25 %"][L.st]}, csúszó lánc)`, rate); lancPart(t, x, b); return; } }
    lancLegs(t); lancTp(t); }
  // (v5.19, Zsófi 2026-12-24 10:17: „Mikor is kell azt a shortot időben betenni?”) u.utan: a limit csak akkor él, ha nincs nyitott azonos irányú kártyás kör – a mostani short
  //  kiszállása után magától kikerül, addig nem duplázza
  const cardDup = (C, u) => (u.utan && trades.some(t => t.card && t.state === "aktív" && t.open > 0 && t.dir === u.dir)) || C.at >= 1798005600000 && trades.some(t => t.card && t.state === "aktív" && t.open > 0 && t.dir === u.dir && (Math.abs((t.cEntry ?? t.legs[0].p) - u.entry) < 0.0011 || (t.harmD > 0 && t.legs.some(l => Math.abs(l.p - u.entry) < 0.0011)) || (t.lanc && Math.abs(t.lanc.lim - u.entry) < 0.0011)));
  function cardOpenT(u, C, k, b, i, un, ps, W, brk, sp) { const key = C.id + ":" + k, sub = SUBS1()[0];
      const px0 = sp ? u.entry : brk ? (u.dir > 0 ? Math.max(u.entry, b.o) : Math.min(u.entry, b.o)) : u.entry, legs = ps.map((p, j) => ({ p: j ? p : px0, units: W[j], why: j ? "DCA" + j : sp ? "entry (söprés után)" : brk ? "entry (kitörés)" : "entry" }));
      const stop = u.stop > 0 ? u.stop : null, tps = cardTps(u).filter(z => u.dir * (z.p - px0) >= px0 * (MAKER + TAKER_) * 2);   // (v5.09) TP-biztosíték: a belépő rossz oldalán vagy a díjakon belül lévő TP kimarad
      const t = { id: ++id, acc: "SB", sub, rk: true, dir: u.dir, legs, unit: un, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: b.t, window: "Elemzés",
        wkey: "rx" + b.t + u.dir + "elem" + k, fvg: null, target: null, L: null, atr: atr[i], fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [], noTp1: true,
        card: true, cardId: C.id, cardKey: key, cEntry: +u.entry, cInv: u.inval > 0 ? +u.inval : C.inval > 0 ? +C.inval : null, cInvs: cardInvs(u), cAnch: cardAnch(u, W[0] * un), cDyn: !!u.dyn, cDynL: u.dynLeg > 0 ? +u.dynLeg : 0, cTpMin: u.tpmin > 0 ? +u.tpmin : 0, cTpD: Array.isArray(u.tpDca) && u.tpDca.length ? u.tpDca : null, cTpDk: 0, cKieg: u.kieg && u.kieg.p > 0 && u.kieg.q > 0 && tps.length > 1 ? { p: +u.kieg.p, q: +u.kieg.q, i: null } : null, cTps0: tps, cTps: tps, cTpI: 0, cTp: tps[0] ? tps[0].p : null, cTpPart: tps.length > 1 ? tps[0].pct / 100 : 1, cStop: stop, szDone: true, tgDone: true, rsDone: true, resDone: true, elDone: true,
        why: `Elemzés${C.src === "claude" ? " (Claude-kártya)" : ""}: ${u.dir > 0 ? "long" : "short"} ${sp ? "söprés után " : brk ? "kitörés " : ""}${f3(u.entry)}${u.swWhy ? " [" + u.swWhy + "]" : ""}${(u.dcas || []).length ? ", DCA " + u.dcas.map(f3).join(" / ") : ""}${tps.length ? ", TP " + tps.map(z => f3(z.p) + (z.pct < 100 ? ` (${z.pct} %)` : "")).join(" / ") : ""}${stop ? ", stop " + f3(stop) : ""}${C.note ? " – " + C.note : ""}` };
      trades.push(t); fill(t, 0, b, brk || sp ? TAKER_ : MAKER); if (t.cAnch > 0) cardTpNow(t); (globalThis.__el = globalThis.__el || { ellen: 0, cel: 0, kor: 0 }).kor++; }
  // (v5.12, Zsófi 2026-12-23 06:31–06:41: „És ezt miért nem lehetett azonnal?” · „Igen, írd meg.”) EGY GYERTYÁN BELÜL TÖBB KÁRTYA: a szakaszok (kártya → az alatta
  //  történt valódi töltések → következő kártya → …) időrendben. Ilyen gyertyán a kártyás körök DCA-ja, TP-je és belépője CSAK a tőzsdei töltésekből könyvelődik,
  //  a gyertya csúcsa / alja nem számít. Ugyanez fut a záráskor (lezárt gyertya) és közben is (cardNow: a még nyitott gyertya), ezért a kettő egyezik.
  function cardSegRun(SG, b0, i, live = false) { const sub = SUBS1()[0], T = b0.t + 300000; let b = b0;
    for (const s of SG) { const C = s.C;
      if (C) (C.setups || []).forEach((u, k) => { const key = C.id + ":" + k; if (!u.upd || CARDU.has(key) || !(u.entry > 0) || !u.dir) return; const t0 = cardUpdT(u); if (!t0) return; CARDU.add(key); cardUpd(u, C, t0); });
      for (const f of s.fills) { if (live) b = { ...b0, h: Math.max(b0.h, f.p), l: Math.min(b0.l, f.p) };   // a nyitott gyertya sávja még nem ismert: a töltés ára benne van
        if (f.kind === "E") { const j = String(f.ck || "").lastIndexOf(":"), C1 = j > 0 && cfg.cardById ? cfg.cardById(f.ck.slice(0, j)) : null, k = j > 0 ? +f.ck.slice(j + 1) : -1, u = C1 && (C1.setups || [])[k];
          if (!u || CARDU.has(f.ck)) continue; const { un, ps, W } = cardUnit(u, sub, T); if (!(un > 0)) continue; CARDU.add(f.ck); cardOpenT(u, C1, k, b, i, un, ps, W, false, false); continue; }
        const t0 = trades.filter(t => t.card && t.state === "aktív" && t.open > 0 && t.dir === f.dir && (f.ck ? t.cardKey === f.ck : t.fills[0] && t.fills[0].t === f.kor)).pop(); if (!t0) continue;
        if (f.kind === "L") { const l = t0.legs[f.k]; if (!l || f.k !== t0.filled) continue; l.p = f.p; if (f.q > 0 && Math.abs(l.units * t0.unit - f.q) > 0.051) l.units = f.q / t0.unit; fill(t0, f.k, b, MAKER); if (t0.lanc) { t0.lanc.nd = l.nd || t0.lanc.nd; t0.lanc.st = 0; t0.lanc.nf = t0.filled; lancLegs(t0); lancTp(t0); } }
        else if (f.kind === "T") { const last = t0.cTpI === t0.cTps.length - 1, z = t0.cTps[t0.cTpI], uj = z && Math.abs(z.p - f.p) < 0.0011, q = uj && last && !t0.lanc ? t0.open : Math.min(t0.open, Math.round(f.q * 10) / 10);
          if (q > 0) closePart(t0, q, f.p, b, `Elemzés: TP (a gyertya közben, tőzsdei töltés)`, MAKER); if (t0.lanc) { if (t0.open > 0) lancPart(t0, f.p, b); } else if (uj) { if (!last) cardRe(t0, z, q, b); t0.cTpI++; if (!last) kiegKi(t0); } else t0.cTpHit = (t0.cTpHit || []).concat(f.p); }
        cardTpNow(t0); } } }
  // a még nyitott gyertya állapota a robotnak (több kártya / közbeni töltés): a lezárt gyertyák után rájátssza az eddigi szakaszokat, és kiadja a kitett belépőket
  function cardNowRun(N) { const lb = bars[bars.length - 1]; if (!lb || halted || sbDead || !N || N.bar !== lb.t + 300000) return; const b = { t: N.bar, o: lb.c, h: lb.c, l: lb.c, c: lb.c }; cardSegRun(N.segs, b, bars.length - 1, true);
    const C = N.segs.length ? N.segs[N.segs.length - 1].C : null; if (!C || !C.setups) return; const sub = SUBS1()[0]; CARDP = [];
    C.setups.forEach((u, k) => { if (u.upd || CARDU.has(C.id + ":" + k) || !(u.entry > 0) || !u.dir || u.kind === "kitores" || u.kind === "sopres" || cardDup(C, u)) return; const { un, W } = cardUnit(u, sub, b.t); if (un > 0) cardPend(C, u, k, un, W, sub); }); }
  function cardStep(i, b) { if (cfg.elemAct) { const c = cfg.elemAct(b.t + 300000); if (c && c.sajat) for (const t of trades) if (t.card && !t.saj) t.saj = true; }
    const T = b.t + 300000, C = cfg.elemAct ? cfg.elemAct(T) : null, SG = cfg.cardSegs ? cfg.cardSegs(b.t) : null;
    const RN = C && cfg.cardRun ? cfg.cardRun(C.id, b.t) : null, RF = RN ? RN.fills || [] : [], RT = new Set();   // RT: a gyertya közben kitett módosítás körei
    if (RN) for (const u of C.setups || []) if (u.upd && u.entry > 0) { const t0 = cardUpdT(u); if (t0) RT.add(t0); }
    for (const t of trades) if (t.lanc && t.state === "aktív" && t.open > 0) lancStep(t, b, !!SG || RT.has(t));
    // (v5.19) C.meret = [{ dir, q }]: a jelre nyílt lánc méretének csökkentése kérésre, piacon (egyszer, a kártya első záró gyertyáján); a DCA-k mérete és szintje marad
    if (C && Array.isArray(C.meret) && !CARDU.has(C.id + ":meret")) { CARDU.add(C.id + ":meret"); for (const m of C.meret) { const t = trades.filter(t => t.lanc && t.dir === m.dir && t.state === "aktív" && t.open > 0).pop(); if (!t || t.lanc.off || t.lanc.nd > 0) continue;
      const dq = lr1(t.open - m.q); if (!(m.q > 0) || dq < 0.1) continue; closePart(t, dq, b.c, b, `Elemzés: méret csökkentése kérésre (${lr1(t.open)} → ${m.q} HYPE)`, TAKER_); const L = t.lanc; L.S = L.S.map(x => lr1(x - dq)); L.q0 = m.q; lancLegs(t); lancTp(t); } }
    for (const t of trades) if (t.card && !t.lanc && t.state === "aktív") { const d = t.dir, st = t.cStop;
      // (2026-12-20 09:38, Zsófi: „Amíg nem érvenytelenedik a forma, addig marad az eredeti tp.” – „dinamikus tp, ami akár rsikdj, de legyen pluszos”)
      //  u.dyn: a kártya érvénytelenítő szintjén túli 1 órás zárás után a fix TP-k helyett dinamikus TP: az első 15m RSI-KDJ ellenjel, ha a kör a valódi
      //  átlagárhoz képest legalább 2 × (maker + taker) nyereségben van – különben vár (nem zár mínuszban)
      if (t.cInv > 0 && !t.cInvHit && (b.t + 300000) % 3600000 === 0 && d * (b.c - t.cInv) < 0) { t.cInvHit = true; t.cInvW = `1 órás zárás ${f3(b.c)}, a szint ${f3(t.cInv)}`; cardDynOn(t); wlog(t, `${d > 0 ? "long" : "short"} a forma érvénytelenedett (1h zárás ${f3(b.c)} a ${f3(t.cInv)} túloldalán)${t.cDyn ? " – innentől dinamikus TP (RSI-KDJ, csak nyereségben)" : ""}`); }
      if (t.cInvs && !t.cInvHit) { const z = t.cInvs.find(z => (b.t + 300000) % (z.h * 3600000) === 0 && d * (b.c - z.p) < 0);   // (v5.13) 4 órás / napi zárás
        if (z) { t.cInvHit = true; t.cInvW = `${z.h === 24 ? "napi" : z.h + " órás"} zárás ${f3(b.c)}, a szint ${f3(z.p)}`; cardDynOn(t); wlog(t, `${d > 0 ? "long" : "short"} a forma érvénytelenedett (${z.h === 24 ? "napi" : z.h + "h"} zárás ${f3(b.c)} a ${f3(z.p)} túloldalán)${t.cDyn ? " – innentől dinamikus TP (RSI-KDJ, csak nyereségben)" : ""}`); } }
      // (2026-12-21 13:36–13:37, Zsófi: „Ha lejjebb megy az átlagár, illetve az ár, akkor majd ha szükség lehet dinamikus tpre is ám.” – „B”) u.dynLeg = k:
      //  ha a létra k-adik DCA-lába (0 = belépő) töltött, a fix TP-k MELLETT a dinamikus TP is él (az első 15m RSI-KDJ ellenjel, ha a kör a valódi
      //  átlagárhoz képest legalább 2 × (maker + taker) nyereségben van) – az érvénytelenedéstől függetlenül; mínuszban soha nem zár
      if (t.harmF > 0 && t.filled > t.harmF && t.open > 0 && t.lastFill !== b.t && (b.t + 300000) % 900000 === 0 && b.t - (t.harmPz || 0) >= 14400000 && d * (b.c - ravg(t)) >= ravg(t) * (MAKER + TAKER_) * 2) {
        const T0 = b.t + 300000, jl = harmJ(T0).find(j => j.dir === -d && j.sz > 0) || null, rk = t.harmS !== "er" && kdjOpp(d, T0), er = t.harmS !== "rk" && jl;
        if (rk || er) { t.harmPz = b.t; const q0 = t.legs[0].units * t.unit, q = t.open * (1 - t.harmQ) < q0 * 0.5 ? t.open : Math.round(t.open * t.harmQ * 10) / 10; closePart(t, Math.min(q, t.open), b.c, b, `Elemzés: részzárás nyereségben, erős jelre (${er ? jl.nev : "RSI-KDJ"})`, TAKER_); if (!(t.open > 0)) continue; } }
      const dynL = t.cDynL > 0 && t.filled - (t.cPlus || 0) > t.cDynL && !(t.harmF > 0 && t.filled > t.harmF);
      if (((t.cDyn && t.cInvHit) || dynL) && t.open > 0 && (b.t + 300000) % 900000 === 0 && kdjOpp(d, b.t + 300000) && d * (b.c - ravg(t)) >= ravg(t) * (MAKER + TAKER_) * 2) { const an = cardAnchQ(t), dq = Math.round((t.open - an) * 10) / 10;
        if (!(an > 0) || dq > 0) closePart(t, an > 0 ? dq : t.open, b.c, b, (t.cDyn && t.cInvHit ? "Elemzés: dinamikus TP (RSI-KDJ ellenjel, nyereségben – a forma érvénytelenedése után)" : `Elemzés: dinamikus TP (RSI-KDJ ellenjel, nyereségben – a ${t.cDynL}. DCA töltése után)`) + (an > 0 ? ` – a horgony (${an} HYPE) bent marad` : ""), TAKER_);
        if (!(an > 0)) continue; t.cTps = t.cTps.slice(-1); t.cTpI = 0; cardTpNow(t); }
      // (v5.22, Zsófi 2026-12-24 11:09–11:11: „használja a robot az ictprofilt, amikor az egyértelmű” · „amikor van abban a zónában kereskedés, a robot indokolt helyzetben
      //  optimalizációs változtatással változtathat, de csakis a fő stratégia mentén”) C.harm.prof: a nap egyértelmű profilcélja (cfg.profAt) előtt zár a következő fix TP, ha a
      //  TP 0,3–1 %-kal a cél MÖGÖTT van; 23:00 után (NY 17:00) visszaáll. Új kört nem nyit, DCA-hoz, mérethez nem nyúl, a kártya tpmin szintje alá nem megy
      { const z = t.cTps[t.cTpI], pr = C && C.harm && C.harm.prof && typeof cfg.profAt === "function" ? cfg.profAt(b.t) : null; if (z && z.p0 && !(pr && pr.dir === d)) { t.cTps[t.cTpI] = { ...z, p: z.p0, p0: 0 }; wlog(t, `a TP visszaáll ${f3(z.p0)}-ra (a profil napja véget ért)`); }
        else if (z && !z.p0 && pr && pr.dir === d) { const p = +(pr.p * (1 - d * 0.0003)).toFixed(3), e = d * (z.p / pr.p - 1), a = d > 0 ? Math.max(ravg(t), t.avg) : Math.min(ravg(t), t.avg); if (e >= 0.003 && e <= 0.01 && d * (p - a) > a * (MAKER + TAKER_) * 2 && !(t.cTpMin > 0 && d * (p - t.cTpMin) < 0)) { t.cTps[t.cTpI] = { ...z, p, p0: z.p }; wlog(t, `ICT-profil (${pr.nev}): a TP ${f3(z.p)} helyett ${f3(p)}, a cél (${f3(pr.p)}) előtt, a nap végéig`); } } }
      if (SG || RT.has(t)) continue;   // (v5.10) a régi szintek a gyertya közben már lekerültek a tőzsdéről – lent, a módosítás után a valós töltések számítanak
      if (t.filled < t.legs.length && (d > 0 ? b.l <= t.legs[t.filled].p : b.h >= t.legs[t.filled].p)) fill(t, t.filled, b, MAKER); tobbLab(t, b);
      while (t.open > 0 && t.cTpI < t.cTps.length) { const z = t.cTps[t.cTpI]; if (!(d > 0 ? b.h >= z.p : b.l <= z.p)) break;
        const last = t.cTpI === t.cTps.length - 1, q = last ? t.open : Math.round(cardTpQ(t, z) * 10) / 10;
        if (q > 0) closePart(t, Math.min(q, t.open), z.p, b, `Elemzés: TP${t.cTpI + 1}${last ? "" : t.cAnch > 0 && t.cTpI === t.cTps.length - 2 ? ` (a ${t.cAnch} HYPE horgony bent marad)` : ` (${z.pct} %)`}`, MAKER); if (!last) cardRe(t, z, Math.min(q, t.open + q), b); t.cTpI++; if (!last) kiegKi(t); }
      if (t.open > 0 && st && (d > 0 ? b.l <= st : b.h >= st)) closePart(t, t.open, st, b, "Elemzés: stop / érvénytelenítés", TAKER_);
      cardTpNow(t); }
    if (SG) cardSegRun(SG, b, i);
    CARDP = []; if (!C || !C.setups) return; const S1 = SUBS1(), sub = S1[0];
    // (v5.14, Zsófi 2026-12-24 00:18: „Kereskedni is kellene ezekkel, valamelyik kereskedéstípusunkhoz hozzárendelve.”) HARMONIKUS KÖR – a söprés utáni kártyabelépő
    //  mintájára: C.harm = { qty, dirs, sz } – ha a robot harmonikus figyelője a most zárult 15m gyertyán jelzett (cfg.harmAt; a döntés a robot állapotában
    //  marad, ezért újraszámoláskor sem tűnik el), piaci belépő a záróáron, 1 : 1 : 2 DCA, 40 / 50 / 100 % TP. Irányonként egyszerre egy. Visszatesztben nincs.
    //  (v5.15, Zsófi 2026-12-24 00:44: „Ugyanott nem szeretnék kettő ugyanolyan irányú kereskedést. Azért minimum 4, de ha lehet, 5 dollár különbség legyen az
    //  entryk között.”) C.harm.min: legalább ennyi $ a nyitott azonos irányú kártyás körök belépőjétől (így több is lehet egyszerre), C.harm.minL: a még ki nem
    //  töltött limitbelépőktől; a söprés utáni belépő sem nyílik nyitott harmonikus körhöz minL-nél közelebb. C.harm.res: TP1 a közép előtti résnél
    if (C.harm && +C.harm.qty > 0 && typeof cfg.harmAt === "function") for (const j of (cfg.harmAt(b.t + 300000) || []).filter(j => !j.vt || C.harm.vt)) {
      // (v5.15, Zsófi 2026-12-24 01:06–01:10: „igen jó megerősítést adjon a meglévő kereskedéshez, ha van bent, illetve a piachoz tudja igazítani azt” · „Nyithat, mert
      //  short nincs bent, csak a meglevő stratégiával ne ütközzön”) C.harm.ig: a nyitott kártyás körök igazítása. Azonos irány, C.harm.min $-on belül: a következő
      //  DCA most, piacon, ha az ár jobb az átlagnál. Ellenirány: a hátralévő DCA-k a forma TP2 / TP3 szintjére. Csak a belépő legfeljebb kétszeresét kitevő lábakat
      //  mozgatja, a TP-hez nem nyúl (mérés: a DCA-szabályok javítottak, a TP-szabályok rontottak)
      if (C.harm.egy) { const T = trades.filter(t => t.card && !t.lanc && t.state === "aktív" && t.open > 0), kk = "eg" + j.T + j.dir; if (j.sz >= 2 && !CARDU.has(kk)) { CARDU.add(kk);
          for (const t of T.filter(t => t.dir === j.dir && t.lastFill !== b.t)) { const d = t.dir, k = t.filled, l = t.legs[k], R = t.cRe, rq = R ? Math.round(Math.min(R.q, t.legs[0].units * t.unit - t.open) * 10) / 10 : 0;   // azonos irány: egy jelre egy kiegészítés; visszatöltés legfeljebb egy teljes belépőre
            if (R && rq >= 0.1 && !t.cInvHit && d * (R.x - b.c) >= (C.harm.re || 3) / 100 * R.x) { t.legs = [...t.legs.slice(0, k), { p: +b.c.toFixed(3), units: rq / t.unit, why: `visszatöltés nagyon erős jelre (${j.nev})` }, ...t.legs.slice(k)]; t.cPlus = (t.cPlus || 0) + 1; fill(t, k, b, TAKER_);
              t.cTps = [{ p: R.p, pct: R.pct }, ...t.cTps.slice(t.cTpI)]; t.cTpI = 0; t.cTpHit = (t.cTpHit || []).filter(p => Math.abs(p - R.p) > 1e-6); t.cRe = null; cardTpNow(t); break; }
            if (!R && cardElso(t, l, k - (t.cPlus || 0)) && d * (t.avg - b.c) > 0 && Math.abs(cardEnt(t) - b.c) < (C.harm.min || 5)) { l.p = +b.c.toFixed(3); l.why = `DCA${k - (t.cPlus || 0)} – jelre, a meglévő kört egészíti ki (${j.nev})`; fill(t, k, b, TAKER_); cardTpNow(t); break; } }
          for (const t of T.filter(t => t.dir === -j.dir && t.lastFill !== b.t && t.cTpMin > 0)) { const d = t.dir, z = t.cTps[t.cTpI];   // ellenirány: TP1 jelre, csak a kártya tpmin szintje fölött és nyereségben
            if (z && t.cTpI < t.cTps.length - 1 && d * (b.c - t.cTpMin) >= 0 && d * (b.c - ravg(t)) >= ravg(t) * (MAKER + TAKER_) * 2) { const q = Math.min(t.open, Math.round(cardTpQ(t, z) * 10) / 10); if (q > 0 && q < t.open) { closePart(t, q, b.c, b, `Elemzés: TP${t.cTpI + 1} jelre (${j.nev})`, TAKER_); cardRe(t, z, q, b, b.c); t.cTpI++; cardTpNow(t); } } } }
        if (j.sz >= 2 && T.some(t => t.dir === j.dir)) continue; }   // amíg azonos irányú kártyás kör nyitva van, a jel nem nyit külön kört
      if (C.harm.ig && !C.harm.egy && j.sz >= (C.harm.sz || 2) && !CARDU.has("ig" + j.T + j.dir)) { CARDU.add("ig" + j.T + j.dir); const kis = (t, l) => l && !l.off && l.p > 0 && l.units <= 2.02 * t.legs[0].units;
        for (const t of trades) { if (!t.card || t.lanc || t.state !== "aktív" || !(t.open > 0) || t.lastFill === b.t || t.tp1Hit) continue; const d = t.dir, k = t.filled, l = t.legs[k];
          if (d === j.dir) { if (!kis(t, l) || !(d * (t.avg - b.c) > 0) || Math.abs(cardEnt(t) - b.c) >= (C.harm.min || 5)) continue; l.p = +b.c.toFixed(3); l.why = `DCA${k} – harmonikus megerősítés (${j.nev})`; fill(t, k, b, TAKER_); cardTpNow(t); }
          else { const lv = [j.tps[1], j.tps[2]].filter(v => d * (b.c - v) > 0 && d * (t.legs[k - 1].p - v) > 0).sort((x, y) => d * (y - x)); let q = 0;
            for (let z = k; z < t.legs.length && q < lv.length; z++) { if (!kis(t, t.legs[z])) break; const nx = t.legs[z + 1]; if (nx && !kis(t, nx) && d * (lv[q] - nx.p) <= 0) break; t.legs[z].p = lv[q++]; t.legs[z].why = `DCA${z} – a forma ${q === 1 ? "TP2" : "TP3"} szintjén (${j.nev})`; }
            for (let z = k + 1; z < t.legs.length; z++) if (d * (t.legs[z - 1].p - t.legs[z].p) <= 0) t.legs[z].p = +(t.legs[z - 1].p * (1 - d * 0.01)).toFixed(3); } } }
      { const t = C.harm.lanc && j.sz === 2 && trades.find(t => t.lanc && t.dir === j.dir && t.state === "aktív" && t.open > 0 && (t.dir * (t.avg - b.c) > 0 || Math.abs(t.lanc.ref - b.c) < (C.harm.min || 5))); if (t) { const L = t.lanc, kk = "l" + j.T + j.dir; if (CARDU.has(kk)) continue; CARDU.add(kk); if (t.lastFill === b.t) continue; const d = t.dir, kis = t.open < L.q0 * 0.9; let ok = false;
          if (kis) { ok = lancBuy(t, L.q0 - t.open, b, `belépő visszatöltése nagyon erős jelre (${j.nev})`, L.nd); if (ok && L.nd === 0) { L.ref = b.c; L.off = false; } }
          else if (d * (t.avg - b.c) > 0 && d * (L.ref - b.c) > 0.012 * L.ref) { const i = Math.min(L.S.length - 1, L.nd + 1); ok = lancBuy(t, L.S[i] - t.open, b, `DCA nagyon erős jelre (${j.nev})`, i); if (ok) L.nd = Math.min(L.G.length, L.nd + 1); }
          if (ok) { L.st = 0; L.t1 = C.harm.res && j.tp1r > 0 ? j.tp1r : j.tps[0]; L.t2 = j.tps[1]; L.D = j.D; L.k = j.k; lancLegs(t); lancTp(t); } continue; } }
      const hk = "h" + j.T, d = j.dir;
      // (v5.27, Zsófi 2026-12-16: „Shortolni biztonságosan 81,3 $ fölött lehet, alatta csak nagyon erős jelzésre”) C.harm.vs: FORMA + VISSZATESZT jelre új SHORT csak e szint fölött nyílik.
      //  A NAGYON ERŐS jelre (Zsófi 2026-12-24 01:13: „70.92-őn, akkor nyithat”), a longra, a kártya saját shortjaira és a nyitott körökre nem vonatkozik
      if (j.vt && d < 0 && C.harm.vs > 0 && b.c < +C.harm.vs) continue;
      if (CARDU.has(C.id + ":" + hk + d) || !(C.harm.dirs || [1, -1]).includes(d) || j.sz < (C.harm.sz || 2) || (C.harm.min > 0 ? trades.some(t => t.card && t.dir === d && t.state === "aktív" && t.open > 0 && Math.abs((t.lanc ? t.lanc.ref : cardEnt(t)) - b.c) < C.harm.min)
        : trades.some(t => t.harmD && t.dir === d && t.state === "aktív" && t.open > 0))) continue; CARDU.add(C.id + ":" + hk + d);
      const e0 = +b.c.toFixed(3), // (v5.15, Zsófi 2026-12-24 01:13: „Most bent van 74valamennyin limit short. Jön egy igen erős jel pl. 70.92-őn, akkor nyithat, csak akkor a 74es limit váljon a
        //  dcajává.”) a legközelebbi, még nem töltött azonos irányú limit a kör DCA-ja lesz a saját DCA-ival és méreteivel; amíg a kör nyitva van, külön nem nyílik (cardDup)
        lim = C.setups.filter((x, q) => !x.upd && x.dir === d && x.kind === "limit" && x.entry > 0 && !CARDU.has(C.id + ":" + q) && d * (e0 - x.entry) > 0 && d * (e0 - x.entry) <= 0.12 * e0 && !cardDup(C, x)).sort((x, y) => d * (y.entry - x.entry))[0],
        lk = lim && d * (e0 - lim.entry) >= 0.012 * e0, lw = lim ? (Array.isArray(lim.w) && lim.w.length === (lim.dcas || []).length + 1 ? lim.w.map(Number) : [lim.entry, ...(lim.dcas || [])].map((_, q) => q < 2 ? 1 : 2 ** (q - 1))) : null,
        // (v5.19, Zsófi 2026-12-24 10:07: „Jelre 14 hype … a méret a gond, ellene megy a könnyű dcázásnak, pedig az a szabály”) C.harm.kb: a jelre a belépő a kártya kis mérete
        //  (harm.qty), a DCA-vá váló limit és a saját DCA-i a SAJÁT méretükkel maradnak. Csak az ilyen kártya alatt nyíló körre – a már nyitott körök könyvelése nem változik
        kb = !!(C.harm.kb && lim && lk && C.harm.lanc),
        dc = lim ? (lk ? [lim.entry, ...(lim.dcas || [])] : [...(lim.dcas || [])]) : C.harm.lanc ? [0.05, 0.08, 0.115, 0.16, 0.21].map(x => +(e0 * (1 - d * x)).toFixed(3)) : j.dcas.filter(v => d * (e0 - v) > 0), u = { dir: d, kind: "sopres", entry: e0, dcas: dc, w: lim ? (kb ? [1, ...lw.map(v => v * +lim.qty / +C.harm.qty)] : lk ? [lw[0], ...lw] : lw) : C.harm.lanc ? [1, 1, 2, 4, 4, 4] : [1, 1, 2].slice(0, dc.length + 1), wMax: kb ? 200 : 8, qty: lim && !kb ? +lim.qty : +C.harm.qty, inval: d > 0 ? e0 * 0.5 : e0 * 1.9, dynLeg: C.harm.dyn > 0 ? +C.harm.dyn : 0, tps: (C.harm.res && j.tp1r > 0 ? [j.tp1r, ...j.tps.slice(1)] : j.tps).map((p, q) => ({ p, pct: [40, 50, 100][q] })), swWhy: `HARMONIKUS ${j.nev}, D ${f3(j.D)}` };
      const { un, ps, W } = cardUnit(u, sub, b.t + 300000); if (!(un > 0)) continue; const n0 = trades.length; cardOpenT(u, C, hk, b, i, un, ps, W, false, true); if (trades.length > n0) Object.assign(trades[trades.length - 1], { harmD: j.D, harmF: C.harm.far > 0 ? +C.harm.far : 0, harmQ: C.harm.fq > 0 ? +C.harm.fq : 0.5, harmS: C.harm.fs || "mind" }); const t = trades[trades.length - 1]; if (trades.length > n0 && C.harm.lanc && t.legs.length > 1 && t.open > 0) { const q = t.legs.map(l => l.units * t.unit), S = []; q.reduce((a, v, i) => S[i] = a + v, 0);
        t.lanc = { nf: t.filled, q0: q[0], G: t.legs.slice(1).map(l => Math.abs(l.p / t.legs[0].p - 1)), S, nd: 0, off: false, st: 0, ref: t.legs[0].p, lc: 0, t1: C.harm.res && j.tp1r > 0 ? j.tp1r : j.tps[0], t2: j.tps[1], D: j.D, k: j.k, res: !!C.harm.res, lim: lim ? lim.entry : 0 }; t.harmF = 0; t.cDynL = 0; lancLegs(t); lancTp(t); } }
    C.setups.forEach((u0, k) => { let u = u0; const key = C.id + ":" + k; if (CARDU.has(key) || !(u.entry > 0) || !u.dir) return; const brk = u.kind === "kitores", sp = u.kind === "sopres";
      // (2026-12-20 09:30–09:38, Zsófi: „a mostani entry, dca 1 60.9, 2 dca 55.6, 3 dca 51” – „Úgy kell méretezni a dcat, hogy beleférjen”) u.upd: nem nyit kört –
      //  a már nyitott, azonos irányú kártyás kör még nem töltött DCA-lábait írja át (ár: u.dcas, arány: u.w az egész létrára; a töltött lábak változatlanok),
      //  és ha megadva, a TP-lépcsőjét (u.tps) és a dinamikus TP-t (u.dyn); ha nincs ilyen kör, nem csinál semmit
      if (u.upd) { const t0 = cardUpdT(u); if (!t0) return; CARDU.add(key); cardUpd(u, C, t0);
        if (RT.has(t0)) { for (const f of RF.filter(f => f.kor === t0.fills[0].t && f.dir === t0.dir && t0.open > 0)) {
            if (f.kind === "L" && f.k === t0.filled && t0.legs[f.k]) { t0.legs[f.k].p = f.p; fill(t0, f.k, b, MAKER); }
            else if (f.kind === "T") { const last = t0.cTpI === t0.cTps.length - 1, z = t0.cTps[t0.cTpI], uj = z && Math.abs(z.p - f.p) < 0.0011, q = uj && last && !t0.lanc ? t0.open : Math.min(t0.open, Math.round(f.q * 10) / 10);
              if (q > 0) closePart(t0, q, f.p, b, `Elemzés: TP (a gyertya közben kitett kártya, tőzsdei töltés)`, MAKER); if (t0.lanc) { if (t0.open > 0) lancPart(t0, f.p, b); } else if (uj) { if (!last) cardRe(t0, z, q, b); t0.cTpI++; if (!last) kiegKi(t0); } else t0.cTpHit = (t0.cTpHit || []).concat(f.p); } }
          cardTpNow(t0); }
        return; }
      // (2026-12-21, Zsófi 10:21–10:23: „Főméret short söprés utános.” · „Kódváltoztatás.”) u.kind = "sopres": SÖPRÉS-MEGERŐSÍTÉSES belépő. Nem limit: a kör
      //  csak 15 perces záráskor nyílik (a záróáron, piaci), ha az a 15m gyertya a zónában (short: u.entry–u.zhi, alap a legfelső DCA; long tükrözve) kisöpörte
      //  az előző 24 óra csúcsát / alját vagy egy megadott szintet (u.lvls), és visszazárt alá / fölé, MIKÖZBEN az order flow szerint a söprés gyertyáján
      //  a delta a söprés irányába mutatott (short: vételi delta > 0 – a vevőket fent elnyelték; long: eladói delta) és a volumen legalább 2× az előző 24 óra
      //  15 perces mediánja. Az order flow a robot élő naplójából jön (cfg.ofAt; a visszatesztben nincs, ott ez a belépő nem nyílik). A DCA-k (u.dcas) közül
      //  csak a belépőn túliak maradnak. Mérés (99 nap order flow, 15m, a 24h csúcs söprése +delta, ≥2× volumen, visszazárás → short): 49 eset, 4 óra
      //  múlva medián −0,65 %, 63 % lejjebb; 8 óránál 65 %. A tükre (aljsöprés → long) a mérésben nem volt jobb a véletlennél – kártyán megadható, de óvatosan.
      if (sp) { const T15 = b.t + 300000; if (T15 % 900000 !== 0 || i < 300 || typeof cfg.ofAt !== "function") return; const d = u.dir;
        const H15 = Math.max(bars[i].h, bars[i - 1].h, bars[i - 2].h), L15 = Math.min(bars[i].l, bars[i - 1].l, bars[i - 2].l), C15 = b.c;
        const all = [u.entry, ...(u.dcas || []).filter(v => v > 0)], zlo = u.zlo > 0 ? +u.zlo : Math.min(...all), zhi = u.zhi > 0 ? +u.zhi : Math.max(...all);
        if (d < 0 ? !(H15 >= zlo && H15 <= zhi * 1.005) : !(L15 <= zhi && L15 >= zlo * 0.995)) return;
        if (C.harm && C.harm.min > 0 && trades.some(t => t.harmD && t.dir === d && t.state === "aktív" && t.open > 0 && Math.abs(cardEnt(t) - C15) < (C.harm.minL || C.harm.min))) return;
        if (d < 0 ? C15 < zlo : C15 > zhi) return;   // (v5.09, Zsófi 2026-12-21 20:11–20:38: „De akkor 72nél is belép majd, nem?” – „Oké.”) a 15m záró is a zónán belül legyen: egy hosszú kanóc után (csúcs a zónában, záró alatta) nem lép be
        let ext = d < 0 ? -Infinity : Infinity; for (let j = i - 290; j <= i - 3; j++) ext = d < 0 ? Math.max(ext, bars[j].h) : Math.min(ext, bars[j].l);
        const sw = [ext, ...(u.lvls || []).map(Number).filter(v => v > 0)].filter(p => d < 0 ? H15 > p && C15 < p : L15 < p && C15 > p); if (!sw.length) return;
        const of3 = [T15 - 900000, T15 - 600000, T15 - 300000].map(t => cfg.ofAt(t)); if (of3.some(x => !x)) return;
        const del = of3.reduce((a, x) => a + (x.buy - x.sell), 0), vol = of3.reduce((a, x) => a + x.buy + x.sell, 0), VV = [];
        for (let q = 1; q <= 96; q++) { let s2 = 0, ok = true; for (let r = 0; r < 3; r++) { const x = cfg.ofAt(T15 - 900000 * (q + 1) + 300000 * r); if (!x) { ok = false; break; } s2 += x.buy + x.sell; } if (ok) VV.push(s2); }
        if (VV.length < 48) return; VV.sort((a, c) => a - c); const med = VV[VV.length >> 1];
        if (!(d < 0 ? del > 0 : del < 0) || !(vol >= 2 * med)) return;
        const e0 = +C15.toFixed(3), rest = (u.dcas || []).map(Number).filter(v => v > 0 && d * (e0 - v) > 0), w0 = Array.isArray(u.w) ? u.w.map(Number) : null;
        u = { ...u, entry: e0, dcas: rest, w: w0 && w0.length === (u.dcas || []).length + 1 ? [w0[0], ...w0.slice(1).filter((_, j) => d * (e0 - u.dcas[j]) > 0)] : undefined,
          swWhy: `söprés ${f3(sw[0])} (${d < 0 ? "csúcs" : "alj"} ${f3(d < 0 ? H15 : L15)}, záró ${f3(C15)}), delta ${Math.round(del)}, volumen ${Math.round(vol)} (≥ 2 × ${Math.round(med)})` }; }
      if (!sp && !brk && cardDup(C, u)) return;
      const hit = SG && !sp && !brk ? false : RN && !sp && !brk ? RF.some(f => f.kind === "E" && f.dir === u.dir && Math.abs(f.p - u.entry) < 0.0011) : sp ? true : brk ? (u.dir > 0 ? b.h >= u.entry : b.l <= u.entry) : (u.dir > 0 ? b.l <= u.entry : b.h >= u.entry);
      const { un, ps, W } = cardUnit(u, sub, T); if (!(un > 0)) return;
      if (!hit) { if (!brk && i === bars.length - 1) cardPend(C, u, k, un, W, sub); return; }
      CARDU.add(key); const n0 = trades.length; cardOpenT(u, C, k, b, i, un, ps, W, brk, sp); if (!SG && !RN && !brk && !sp && trades.length > n0 && trades[trades.length - 1].open > 0) { const t = trades[trades.length - 1]; tobbLab(t, b); cardTpNow(t); } }); }
  function vbqStep(i, b) { for (let q = VBQ.length - 1; q >= 0; q--) { const o = VBQ[q]; if (b.t + 300000 > o.exp || (o.d > 0 ? b.l < o.ext : b.h > o.ext)) { VBQ.splice(q, 1); continue; }
      if (b.t < o.from || !(o.d > 0 ? b.l <= o.p : b.h >= o.p)) continue; VBQ.splice(q, 1);
      openRk(o.d, b, o.p, null, V.sigX ?? 1, o.d > 0 ? "V-visszapattanás long" : "Gyenge visszapattanás short", `${o.d > 0 ? "erős V-visszapattanás az esés után" : "gyenge visszapattanás / erős V-tető"} – belépő a visszatesztnél (${o.why}, ${f3(o.p)})`, atr[i], MAKER, curLines); } }
  function sigStep(i, b) { const T = b.t + 300000; if (T % 3600000 !== 0 || halted || V.noSB || sbDead) return; const F = fltPrep(), k = F.idx.get(T); if (k == null) return;
    const BT = globalThis.szezsoBtc1h || cfg.btc1h; const bm = BT && (F.bm || (F.bm = new Map(BT.map(x => [x.t, x.c]))));
    const go = (d, key, why, win) => { if (sigLast[key] && T - sigLast[key] < 24 * 3600000) return; if (d < 0 && cfg.dailyAt) { const z = cfg.dailyAt(T); if (z && z.c > z.e20) return; } sigLast[key] = T; openRk(d, b, b.c, null, V.sigX ?? 1, win, why, atr[i], TAKER_, curLines); };
    if (V.sigRs && bm && isFinite(F.rsZ[k]) && k >= 24) { const bA = bm.get(F.H[k - 24].t), bB = bm.get(F.H[k].t); if (bA && bB) { const br = bB / bA - 1, th = V.sigBtc ?? 0.03;
      if (br <= -th && F.rsZ[k] >= 2) go(1, "rs1", `a BTC 24 óra ${(br * 100).toFixed(1)} %, a HYPE relatív ereje +${F.rsZ[k].toFixed(1)}σ – elszakad felfelé`, "Relatív erő long");
      if (br >= th && F.rsZ[k] <= -2) go(-1, "rs-1", `a BTC 24 óra +${(br * 100).toFixed(1)} %, a HYPE relatív ereje ${F.rsZ[k].toFixed(1)}σ – lemarad`, "Relatív gyengeség short"); } }
    if (V.sigVb && V.vbRt && F.vb[k] && F.vb[k - 1] !== F.vb[k] && (!V.sigVbDir || F.vb[k] === V.sigVbDir) && !(sigLast["vb" + F.vb[k]] && T - sigLast["vb" + F.vb[k]] < 24 * 3600000)) { vbQueue(F.vb[k], T, b); }
    else if (V.sigVb && F.vb[k] && F.vb[k - 1] !== F.vb[k] && (!V.sigVbDir || F.vb[k] === V.sigVbDir)) { const d = F.vb[k]; go(d, "vb" + d, d > 0 ? "erős V-visszapattanás az esés után (gyors, nagy volumenű)" : "gyenge visszapattanás / erős V-tető", d > 0 ? "V-visszapattanás long" : "Gyenge visszapattanás short"); }
  }
  // kísérlet (V.ts, Zsófi 2026-12-04 – teknősleves, Linda Raschke „Turtle Soup”): az 1h gyertya új 20 napos mélyet üt, az előző 20 napos
  //  mély legalább 4 napja volt, és a gyertya a régi mély FÖLÉ zár vissza (hamis kitörés) → long; tükörben a 20 napos csúcsnál → short
  //  (a jobb oldali reteszt). Méret: V.tsX (alap 1), 24 órás szünet irányonként.
  function tsStep(i, b) { const T = b.t + 300000; if (T % 3600000 !== 0 || halted || V.noSB || sbDead) return; const F = fltPrep(), k = F.idx.get(T); if (k == null || k < 500) return;
    const H = F.H, x = H[k]; let lo = Infinity, li = -1, hi = -Infinity, hj = -1; for (let q = k - 480; q < k; q++) { if (H[q].l < lo) { lo = H[q].l; li = q; } if (H[q].h > hi) { hi = H[q].h; hj = q; } }
    const go = (d, why) => { const key = "ts" + d; if (sigLast[key] && T - sigLast[key] < 24 * 3600000) return; sigLast[key] = T; openRk(d, b, b.c, null, V.tsX ?? 1, d > 0 ? "Teknősleves long" : "Teknősleves short", why, atr[i], TAKER_, curLines); };
    if ((V.ts === 1 || V.ts === "long") && x.l < lo && li <= k - 96 && x.c > lo) go(1, `hamis kitörés a 20 napos mély (${f3(lo)}) alá, visszazárt fölé`);
    if ((V.ts === 1 || V.ts === "short") && x.h > hi && hj <= k - 96 && x.c < hi) go(-1, `hamis kitörés a 20 napos csúcs (${f3(hi)}) fölé, visszazárt alá`); }
  // kísérlet (V.sz, Zsófi 2026-12-04 – több-értelmezéses mintafelismerő a kereskedésben): 4 óránként a szerkezetolvasó (1h / 4h / 1D,
  //  két lépték, heti folyosó-háttér). V.sz: belépő, amikor egy 4h-s vagy nagyobb minta FRISSEN kitör (az ár legfeljebb 1,5 % a
  //  kitörési szinttől) és az összesített irány nem ellenkező; V.szEdge: a vonalon lévő értelmezések (szél, elhagyott alakzat
  //  retesztje) is belépők. V.szTp: a futó kör zár, ha az ár ellenirányú vonal-retesztre ér (nyakvonal / trendvonal / elhagyott
  //  alakzat) és nyereségben van; V.szRev: ugyanott ellenirányú kör.
  let SZS = null, szNow = null; const szSeen = new Set();
  // V.szSize (Zsófi, 2026-12-05 – „nem csak a 2 meridián, hanem a legnagyobb minta hatótávja is”): a 4h+ kitört minták mért céljait
  //  nyilvántartjuk (szTg); ha az ár elérte a célt (a rúd / az ék szélessége lefutott), az a zóna 3 napig „kimerülési zóna” a
  //  mozgással SZEMBENI köröknek – ott a méret nagyobb lehet (openRk / SB-rács, V.szSizeA/B)
  const szTg = [];
  const szRtQ = [];
  function szRtStep(i, b) { if (!szRtQ.length) return; const T = b.t + 300000;
    for (let q = szRtQ.length - 1; q >= 0; q--) { const z = szRtQ[q], d = z.h.dir, L = z.h.trigger;
      if (T - z.T > 86400000 || halted || V.noSB || sbDead) { szRtQ.splice(q, 1); continue; }
      if (d < 0 ? b.c > L * 1.003 : b.c < L * 0.997) { if (T % 3600000 === 0) { szRtQ.splice(q, 1); continue; } }   // 1h zárás a szint túloldalán: a letörés kudarc
      if (!z.touch && (d < 0 ? b.h >= L * 0.9985 : b.l <= L * 1.0015)) z.touch = true;
      if (z.touch && (d < 0 ? b.c < b.o && b.c < L : b.c > b.o && b.c > L)) { szRtQ.splice(q, 1); const h = z.h;
        if (d * (h.target - b.c) <= 0) continue;
        openRk(d, b, b.c, null, z.fr, `Szerkezet ${d > 0 ? "long" : "short"}`, `${h.tf} ${h.name} kitört ${f3(h.trigger)} → sikertelen reteszt → cél ${f3(h.target)}${h.target2 != null ? " / " + f3(h.target2) : ""}${z.conf.length ? " · egybeesik: " + z.conf.join(", ") : ""}`, atr[i], TAKER_, curLines); } } }
  function szStep(i, b) { const T = b.t + 300000; if (T % 14400000 !== 0) return; if (!SZS) SZS = makeSz(fltPrep().H, { wy: V.szWy || V.szSpring }); szNow = SZS.at(T);
    if (V.szSize) { const H4 = cfg.bars4h || [], x = H4.find(q => q.t + 14400000 === T) || null;
      for (const h of szNow.hyps) if (h.state === "kitört" && h.tf !== "1h" && !szTg.some(g => g.dir === h.dir && Math.abs(g.p / h.target - 1) < 0.01)) szTg.push({ dir: h.dir, p: h.target, t: T, hit: null, name: h.tf + " " + h.name });
      for (const g of szTg) if (!g.hit && x && (g.dir > 0 ? x.h >= g.p : x.l <= g.p)) g.hit = T;
      while (szTg.length && T - szTg[0].t > 30 * 86400000) szTg.shift(); }
    if (!V.sz || halted || V.noSB || sbDead) return; const sm = szNow.sum;
    for (const h of szNow.hyps) { const w = { "4h": 2, "1D": 3 }[h.tf] || 1, edge = h.state === "a vonalon";
      if (!(h.state === "kitört" && w >= 2) && !(edge && V.szEdge && w >= 2)) continue;
      const key = h.tf + h.name + Math.round(h.trigger * 10); if (szSeen.has(key)) continue; szSeen.add(key);
      // V.szWy: a Wyckoff-olvasatok a kereskedésbe is (alapból ki – lásd makeSz); V.szSpring (Zsófi, 2026-12-05 – Wyckoff): a spring (UTAD) utáni visszazárás saját belépő – az összesítés egyetértése nélkül is,
      //  V.szSpringX mérettel; a cél az AR (a sáv teteje), a maradék a kitörési távig (AR + sávmagasság)
      const spr = V.szSpring && h.spring;
      if (Math.abs(b.c / h.trigger - 1) > 0.015 || (!spr && sm && sm.dir === -h.dir) || h.dir * (h.target - b.c) <= 0) continue;
      // kísérlet V.szHold (Zsófi, 2026-12-11 – „pont a fekete támaszon shortolt”): ha a belépő és a cél között, a belépőhöz közel (V.szHoldW, alap 0,8 %)
      //  megtartó szint van, most nem nyit – a kulcsot visszaadja, így a kör a visszatesztnél (ahol már messzebb van a szinttől) még nyílhat, a szokásos 1,5 %-os sávon belül.
      //  1 = élő OB-törzsél (1h/4h), 2 = tartó ferde vonal (két 1h pivot-alj/-csúcs, azóta nem zárt át rajta test), 3 = mindkettő
      if (!spr && V.szHold && szHeld(h.dir, b.c, T)) { szSeen.delete(key); continue; }
      if (spr) { const r = openRk(h.dir, b, b.c, null, V.szSpringX ?? 1, `Wyckoff ${h.dir > 0 ? "spring long" : "UTAD short"}`, `${h.tf} ${h.name} – ${h.note} → cél ${f3(h.target)} / ${f3(h.target2)}`, atr[i], TAKER_, curLines);
        if (r) { setTp(r, h.target, "Wyckoff: az AR (a sáv teteje)", b); r.tpB2 = h.target2; } break; }
      // V.szOnly: "trend" = csak a nagy (heti/napi folyosó) irányába, "agree" = csak ha az összesítés is erre mutat, 1 = csak long
      if (V.szOnly === "trend" && szNow.trend !== h.dir) continue; if (V.szOnly === "agree" && !(sm && sm.dir === h.dir)) continue; if ((V.szOnly === 1 || V.szLong) && h.dir < 0) continue;
      // V.szConf (Zsófi: „a volumatic OB és a prémium/diszkont sokszor egybeesik a forma hatótávjával”): egybeesések – (1) longnál az
      //  ár a nagy (60 napos, 4h) mozgás diszkont felében van (shortnál prémium), (2) OTE-zóna (0,618–0,786 visszahúzás),
      //  (3) azonos irányú, élő volumatic order block a minta kitörési szintje és érvénytelenítő szintje között vagy 1 %-on belül.
      //  V.szConf = 1: a méret egybeesésenként +50 %; "req": csak legalább egy egybeesésnél nyit.
      let conf = [], fr = V.szX ?? 1;
      if (V.szConf) { const H4 = cfg.bars4h || []; let hh = -Infinity, ll = Infinity; for (let q = H4.length - 1; q >= 0; q--) { const x = H4[q]; if (x.t + 14400000 > T) continue; if (x.t < T - 60 * 86400000) break; hh = Math.max(hh, x.h); ll = Math.min(ll, x.l); }
        if (hh > ll) { const dep = h.dir > 0 ? (hh - b.c) / (hh - ll) : (b.c - ll) / (hh - ll); if (dep > 0.5) conf.push(h.dir > 0 ? "diszkont" : "prémium"); if (dep >= 0.618 && dep <= 0.786) conf.push("OTE"); }
        const lo = Math.min(h.trigger, h.stop) * 0.99, hi = Math.max(h.trigger, h.stop) * 1.01;
        if (VOBS.some(o => o.bull === (h.dir > 0) && o.known <= T && (o.dead == null || o.dead > T) && o.poc >= lo && o.poc <= hi)) conf.push("VOB");
        if (V.szConf === "req" && !conf.length) continue; if (V.szConf === 1) fr *= 1 + 0.5 * conf.length; }
      // kísérlet V.szRt (Zsófi, 2026-12-11 – SB-szabály: „Ázsia alját csak sikertelen reteszt után shortoljuk”): a letörésnél nem nyit,
      //  hanem várakozik: az ár visszajön a letört szintig (h.trigger, 0,15 %-on belül), és egy 5m test visszazár a letörés oldalára → ekkor nyit
      //  (a szokásos mérettel és indoklással). Elvetés: 1h testzárás a szint túloldalán (0,3 %-kal), vagy 24 óra reteszt nélkül.
      if (V.szRt && !edge) { szRtQ.push({ h, fr, conf, T, touch: false, atrv: atr[i] }); break; }
      openRk(h.dir, b, b.c, null, fr, `Szerkezet ${h.dir > 0 ? "long" : "short"}`, `${h.tf} ${h.name} ${edge ? "a vonalon" : "kitört"} ${f3(h.trigger)} → cél ${f3(h.target)}${h.target2 != null ? " / " + f3(h.target2) : ""}${conf.length ? " · egybeesik: " + conf.join(", ") : ""}`, atr[i], TAKER_, curLines);
      break; } }
  // kísérlet (V.lsw, Zsófi 2026-12-04 – likviditási térkép erősséggel): az 1h gyertya kisöpör egy erős likviditási zsebet (egyenlő aljak /
  //  csúcsok: legalább V.lswN pivot 0,15 ATR-en belül, az utolsó 600 órában, még ki nem söpörve), és visszazár a szint fölé/alá → a
  //  söprés irányával szemben nyit (long az EQL alatt, short az EQH fölött). A zseb erőssége (a pivotok száma) a méretet is növeli.
  let LSW = null;
  function lswStep(i, b) { const T = b.t + 300000; if (T % 3600000 !== 0 || halted || V.noSB || sbDead) return; const F = fltPrep(), k = F.idx.get(T); if (k == null || k < 650) return; const H = F.H;
    if (!LSW) { LSW = { lo: [], hi: [], a: [] }; const n = H.length; let s = 0; for (let q = 0; q < n; q++) { const tr = q ? Math.max(H[q].h - H[q].l, Math.abs(H[q].h - H[q - 1].c), Math.abs(H[q].l - H[q - 1].c)) : H[q].h - H[q].l; s = q < 14 ? (s * q + tr) / (q + 1) : (s * 13 + tr) / 14; LSW.a.push(s); }
      for (let q = 5; q < n - 5; q++) { let L = true, Hh = true; for (let z = q - 5; z <= q + 5; z++) { if (z === q) continue; if (H[z].l <= H[q].l) L = false; if (H[z].h >= H[q].h) Hh = false; } if (L) LSW.lo.push(q); if (Hh) LSW.hi.push(q); } }
    const a = LSW.a[k - 1], x = H[k], NN = V.lswN ?? 2;
    const pools = (idx, hi) => { const out = []; for (const q of idx) { if (q < k - 600 || q > k - 6) continue; const p = hi ? H[q].h : H[q].l, g = out.find(o => Math.abs(o.p - p) <= 0.15 * a);
        if (g) { g.n++; g.p = hi ? Math.max(g.p, p) : Math.min(g.p, p); g.last = q; } else out.push({ p, n: 1, last: q }); }
      return out.filter(g => { if (g.n < NN) return false; for (let z = g.last + 1; z < k; z++) if (hi ? H[z].h > g.p + 0.05 * a : H[z].l < g.p - 0.05 * a) return false; return true; }); };
    const go = (d, g) => { const key = "lsw" + d; if (sigLast[key] && T - sigLast[key] < 12 * 3600000) return; sigLast[key] = T;
      openRk(d, b, b.c, null, Math.min(1.5, (V.lswX ?? 1) * (1 + 0.1 * (g.n - NN))), d > 0 ? "Likviditás-söprés long" : "Likviditás-söprés short", `${g.n}× ${d > 0 ? "egyenlő alj" : "egyenlő csúcs"} ${f3(g.p)} kisöpörve, visszazárt`, atr[i], TAKER_, curLines); };
    if (V.lsw !== "short") for (const g of pools(LSW.lo, false)) if (x.l < g.p - 0.05 * a && x.c > g.p) { go(1, g); break; }
    if (V.lsw !== "long") for (const g of pools(LSW.hi, true)) if (x.h > g.p + 0.05 * a && x.c < g.p) { go(-1, g); break; } }
  // kísérlet (V.bbWait, a mélypont-elemzésből: ha a 4h záró a Bollinger alsó szalagja alatt van – „a szalagon sétál” –, az esés
  //  a mérés szerint jellemzően folytatódik): a long DCA-lábak ilyenkor nem töltenek, kivárnak; amint a 4h záró visszatér a szalagon
  //  belülre, a már átlépett lábak piaci áron töltenek (lejjebb, mint a limit lett volna). Shortnál a felső szalaggal fordítva.
  let BBM = null; const bb4At = T => { if (!BBM) { BBM = new Map(); const H4 = cfg.bars4h || [], c = H4.map(x => x.c); let pb = null;
      for (let q = 19; q < H4.length; q++) { let m = 0; for (let z = q - 19; z <= q; z++) m += c[z]; m /= 20; let sd = 0; for (let z = q - 19; z <= q; z++) sd += (c[z] - m) ** 2; sd = Math.sqrt(sd / 20);
        BBM.set(H4[q].t + 14400000, sd > 0 ? (c[q] - (m - 2 * sd)) / (4 * sd) : 0.5); } }
    const k = T - T % 14400000; return BBM.get(k) ?? BBM.get(k - 14400000) ?? null; };
  // kísérlet V.ut (Zsófi, 2026-12-15 – „kereskedési szabály, csak a különböző elméletek rajzai pontosítják az útvonalat együtt; a kdj/rsi, a rések
  //  pedig az árat pontosítják a trendvonalak, a nyilak alapján”): ÚTVONAL-KERESKEDÉS. 4 óránként (V.utEvery, 1h gyertyában) az addigi 240 db 1h
  //  gyertyából Elliott-számolás (V.utM ATR-cikkcakk) és nagy vonalak / formák; a fő számolás (≥ V.utSc pont) következő lábának iránya –
  //  V.ut 1: egyezzen a vezető iránnyal (legutóbbi formaáttörés), ha van; 2: csak Elliott; 3: csak a vezető irány. Belépő a 15m záráson, ha
  //  a 15m J < V.utJ [20] vagy RSI < V.utR [35] (short tükrözve) ÉS a gyertya egy vonalat érint (long: alulról támasz, 0,4 ATR) – V.utNoLine: vonal nélkül is.
  //  TP: az Elliott-útvonal első célja az irányban (≥ 1 ATR); V.utStop: zárás az Elliott-érvénytelenítésen túl. Méret V.utX [1], normál létra.
  const UTC = { k: -1, P: null }, UTQ = [];
  function utPath(T) {   // az útvonal (Elliott + 1h vonalak, vezető irány) az utolsó lezárt 1h gyertyáig – 4 óránként frissül
    const h = Math.floor(T / 3600000) * 3600000 - 3600000, k1 = i1h.get(h); if (k1 == null || k1 < 120) return null;
    if (UTC.k < 0 || k1 - UTC.k >= (V.utEvery ?? 4)) { UTC.k = k1; const B = b1h.slice(Math.max(0, k1 - 239), k1 + 1); let E = null, F = null;
      try { E = ewCounts(B, 3600, { m: V.utM ?? 2, look: 200 }).counts[0] || null; } catch (e) { E = null; }
      try { F = bigShapes(B, 3600); } catch (e) { F = null; }
      const lead = F ? bigConfluence([{ tf: "1h", w: 2, r: F }], B[B.length - 1].c).lead : null; UTC.P = { E, F, lead }; }
    return UTC.P; }
  // megerősítés a lezárt 15m gyertyán (Zsófi: „társítani kell a gyertyadinamikát, a medvés/bikás voldivergenciát”): elutasító kanóc
  //  (a kanóc ≥ a gyertya 50 %-a, a záró a gyertya túlsó felében), elnyelő gyertya, vagy volumendivergencia (új mélypont / csúcs a
  //  12 gyertyás előzőhöz képest kisebb volumennel)
  function utConf(d, k) { if (k == null || k < 13) return null; const x = b15[k], p = b15[k - 1], r = x.h - x.l; if (!(r > 0)) return null;
    const wick = d > 0 ? Math.min(x.o, x.c) - x.l : x.h - Math.max(x.o, x.c), half = d > 0 ? x.c >= x.l + r / 2 : x.c <= x.h - r / 2;
    if (wick >= 0.5 * r && half) return "elutasító kanóc";
    if (d > 0 ? x.c > x.o && p.c < p.o && x.c >= p.o && x.o <= p.c : x.c < x.o && p.c > p.o && x.c <= p.o && x.o >= p.c) return "elnyelő gyertya";
    let j = -1; for (let q = k - 12; q < k - 1; q++) if (j < 0 || (d > 0 ? b15[q].l < b15[j].l : b15[q].h > b15[j].h)) j = q;
    if (j >= 0 && (d > 0 ? x.l < b15[j].l : x.h > b15[j].h) && (x.v || 0) < 0.8 * (b15[j].v || 0)) return `${d > 0 ? "bikás" : "medvés"} volumendivergencia`;
    return null; }
  // kísérlet V.utRef (Zsófi, 2026-12-15 – „a duplázás helyett mehetett volna az eredeti körnél egy adag, a másik pedig az útvonal szerint”):
  //  ha egy új kör egy V.utRefD [4 %]-on belüli, azonos irányú futó kör mellé nyílna, nem nyílik ott – az útvonal következő zónáján
  //  (a legközelebbi 1h vonal az irányban, legalább 0,5 ATR-re; vagy az Elliott-útvonal pontja) vár V.utRefH [48] óráig, és csak a zóna
  //  érintésekor, 15m KDJ/RSI szélsőérték + gyertyadinamika / volumendivergencia mellett nyílik
  function utRefZone(d, e, T, a) { const P = utPath(T); if (!P) return null; const c = [];
    if (P.F) for (const l of P.F.lines) { const v = l.p2 + (l.p2 - l.p1) / Math.max(1, l.t2 - l.t1) * (T - l.t2); if (d * (e - v) >= 0.5 * a && Math.abs(v / e - 1) <= 0.06) c.push({ p: v, why: `${l.base ? "alapvonal" : "vonal"} (${l.n} érintés)` }); }
    if (P.E) for (const q of P.E.path.slice(1)) if (d * (e - q.p) >= 0.5 * a && Math.abs(q.p / e - 1) <= 0.06) c.push({ p: q.p, why: `Elliott ${q.txt}` });
    c.sort((x, y) => d * (y.p - x.p)); return c[0] || null; }
  function utQStep(i, b) { const T = b.t + 300000; if (T % 900000 || !UTQ.length) return; const k15 = i15.get(T - 900000), a = atr[i] || 0;
    for (let q = UTQ.length - 1; q >= 0; q--) { const o = UTQ[q]; if (T > o.exp) { UTQ.splice(q, 1); continue; }
      const x = k15 != null ? b15[k15] : null; if (!x || !(o.d > 0 ? x.l <= o.p + 0.2 * a : x.h >= o.p - 0.2 * a)) continue;
      const J = J15[k15], R = r15[k15]; if (!(o.d > 0 ? (J < 25 || R < 40) : (J > 75 || R > 60))) continue;
      const cf = utConf(o.d, k15); if (!cf) continue;
      UTQ.splice(q, 1); UTREF = true; const t = openRk(o.d, b, b.c, null, o.frac, `${o.window} (útvonal szerint)`, `${o.why} · a zóna ${f3(o.p)} (${o.zw}) · ${cf}, 15m J ${J.toFixed(0)} / RSI ${R.toFixed(0)}`, a, TAKER_, curLines); UTREF = false;
      if (t && o.tp != null && o.d * (o.tp - b.c) > a) setTp(t, o.tp, o.tpWhy, b); } }
  // kísérlet V.nyh (Zsófi, 2026-12-15 – NYÍLHEGY-KERESKEDÉS: „a nyilak, minta megadja a távot, az irányt a kitörésekkel. A nyilakhoz (nem teljesen
  //  oda, elé kicsit …) teszünk entryt, a maradékhoz a dcakat. A tpt megadja a következő nyíl. A kereskedések között lehet cooling down, mint
  //  plö ma az adatok”): ha egy 15m / 1h forma záróval kitör (d irány), a nyilai a kitörési ponttól az átlók szerint (TP1, TP2, TP3) és a teljes
  //  magassággal; ellenirányú (−d) belépő V.nyhK [2.] nyílhegy előtt V.nyhF [0,15] ATR-rel, DCA1 a következő hegynél, DCA2 a teljes magasságnál;
  //  TP = a kitörési pont (a nyíl eleje), és ha közben a kör irányába új forma tör ki, annak a V.nyhK. nyílhegye (a következő nyíl).
  //  Szünet: gazdasági adat előtt 1, utána 2 órával nincs új belépő. A függő megbízás V.nyhH [12] óráig él.
  let NYHCAP = false;
  // (2026-12-18 15:15, Zsófi: „És azt nem lehet, hogy a saját eredményét a párnába teszi? Így a rendes kereskedések nem változnak.”) a hegy-kör
  //  eredménye (díj, funding, zárás) NEM a számla rendes egyenlegébe (realSub – ebből méreteződik minden más kör) kerül, hanem a párnába (HEGYP)
  let HEGYP = 0; const rsAdd = (t, x) => { if (t.hegy && V.hegyPar !== 0) HEGYP += x; else realSub[t.sub] = (realSub[t.sub] || 0) + x; };
  let HEGYCC = false;   // a hegy-kör saját krach-keretében a többi hegy-kör is számít
  const HPLOG = {};
  const HEGY = new Set();   // V.hegyRk: a már felhasznált nyílhegyek
  const NYH = { k15: -1, k1: -1, seen: new Set(), pend: [] }, EVT = NAPTAR.map(x => x[0]);
  const nyhCool = T => EVT.some(e => T > e - 3600000 && T < e + 7200000);
  // tőkeinjekció (V.depS) – egy közös helyen: a következő adag a számlák között egyenlően; a naplóba a tőke előtte/utána és a nyitott pozíció
  function depIn(b, px, eqBefore, pos, why) { if (!V.depS || (DEP.k || 0) >= V.depS.amts.length || DEP.lastT === b.t) return 0; const S1 = SUBS1(), amt = V.depS.amts[DEP.k || 0];
    DEP.k = (DEP.k || 0) + 1; DEP.lastT = b.t; for (const x of S1) DEP.a[x] = (DEP.a[x] || 0) + amt / S1.length; DEP.tot += amt;
    const rec = { t: b.t, px, amt, before: eqBefore, after: eqBefore + amt, pos, why }; DEP.log.push(rec); (globalThis.__dep = globalThis.__dep || []).push(rec);
    if (V.depS.back && (why === "likvidáció közel" || why === "tőke")) (DEP.open = DEP.open || []).push({ amt, ids: new Set(trades.filter(t => !t.ext && t.sub && t.state === "aktív" && t.open > 0).map(t => t.id)) });
    return amt; }
  // V.depS.back (Zsófi, 2026-12-16): a likvidáció miatt bejött párna VISSZAKERÜL, amikor az összes kör, amely miatt bejött, kijött (és a kivét után
  //  is marad a tőke legalább fele) – így a következő bajra újra van tartalék
  function depBack(b) { if (!DEP.open || !DEP.open.length) return; const S1 = SUBS1(), flt = y => y.dir * (b.c - y.avg) * y.open;
    for (let q = DEP.open.length - 1; q >= 0; q--) { const o = DEP.open[q]; if (trades.some(t => o.ids.has(t.id) && t.state === "aktív" && t.open > 0)) continue;
      const eqA = S1.reduce((x, s) => x + base(s, b.t) + (realSub[s] || 0), 0) + trades.filter(y => !y.ext && y.sub && y.state === "aktív" && y.open > 0).reduce((x, y) => x + flt(y), 0);
      if (!(eqA - o.amt > 0.5 * eqA)) continue; DEP.open.splice(q, 1);
      for (const x of S1) DEP.a[x] = (DEP.a[x] || 0) - o.amt / S1.length; DEP.tot -= o.amt; DEP.k = Math.max(0, (DEP.k || 0) - 1);
      const rec = { t: b.t, px: b.c, amt: -o.amt, before: eqA, after: eqA - o.amt, pos: 0, why: "a kör kijött: a párna visszakerül" }; DEP.log.push(rec); (globalThis.__dep = globalThis.__dep || []).push(rec); } }
  // MENTÉS a második párnával (Zsófi, 2026-12-16: „hogyan tudjuk kioperálni a beragadt shortokat, használhatjuk hozzá átmenetileg a kettes
  //  párnát is … amikor kijön a beragadt kereskedés, kiszedjük biztonságba vissza a párnát … BÁRHOL felhasználhatjuk ÁTMENETILEG”).
  //  Beragadt: a kör lebegő vesztesége a számla tőkéjének V.mnt.x-részénél [0,15] nagyobb, ÉS az ár V.mnt.n órája [48] nem tesztelte vissza
  //  az átlagárát (a HYPE többnyire visszajön – ha 2 napig nem, akkor most nem fog). Ekkor a következő párna bejön (V.depS), és a robot a
  //  TREND irányába kereskedik vele: az ellenirányú (a beragadttal szembeni) új körök mérete × (1 + párna / induló tőke) – a beragadt kört nem
  //  hizlalja. Ha a beragadt körök és a mentőkörök EGYÜTTES eredménye ≥ 0 (vagy a beragadt körök maguktól kijöttek), a robot mind lezárja
  //  (a még futó mentőköröket is), és a párna kikerül (újra felhasználható).
  const MNT = { on: false, n: 0, log: [] };
  const BST = { id: null, amt: 0, n: 0 };
  function bstStep(b) { if (!BST.id) return; const t = trades.find(y => y.id === BST.id); if (t && t.state === "aktív" && t.open > 0) return;
    if (t && t.state === "aktív" && t.filled === 0) return;
    const S1 = SUBS1(), flt = y => y.dir * (b.c - y.avg) * y.open, eqA = S1.reduce((x, s) => x + base(s, b.t) + (realSub[s] || 0), 0) + trades.filter(y => !y.ext && y.sub && y.state === "aktív" && y.open > 0).reduce((x, y) => x + flt(y), 0);
    if (eqA - BST.amt > 0.5 * eqA) { for (const x of S1) DEP.a[x] = (DEP.a[x] || 0) - BST.amt / S1.length; DEP.tot -= BST.amt; DEP.k = Math.max(0, (DEP.k || 0) - 1);
      const rec = { t: b.t, px: b.c, amt: -BST.amt, before: eqA, after: eqA - BST.amt, pos: 0, why: "erős belépő vége: a párna visszakerül" }; DEP.log.push(rec); (globalThis.__dep = globalThis.__dep || []).push(rec); }
    (globalThis.__bst = globalThis.__bst || []).push({ t: b.t, id: BST.id }); BST.id = null; BST.amt = 0; }
  function mntStep(i, b) { if (!V.mnt || !V.depS) return; if (V.mnt.dca) return mntDca(i, b);
    const act = trades.filter(t => !t.ext && !t.hg && t.sub && t.state === "aktív" && t.open > 0), S1 = SUBS1();
    for (const t of act) { if (t.rtT == null) t.rtT = t.lastFill ?? b.t; if ((t.dir > 0 ? b.h >= t.avg : b.l <= t.avg)) t.rtT = b.t; }
    const eq0 = S1.reduce((x, s) => x + base(s, b.t) + (realSub[s] || 0), 0), flt = t => t.dir * (b.c - t.avg) * t.open;
    if (!MNT.on) { if ((DEP.k || 0) >= V.depS.amts.length) return;
      const st = act.filter(t => flt(t) < -(V.mnt.x ?? 0.15) * eq0 && b.t - Math.max(t.rtT, t.lastFill ?? 0) >= (V.mnt.n ?? 48) * 3600000);
      if (!st.length) return; const d = st[0].dir, grp = act.filter(t => t.dir === d && flt(t) < 0), pos = act.reduce((x, t) => x + t.dir * t.open, 0);
      const amt = depIn(b, b.c, eq0 + act.reduce((x, t) => x + flt(t), 0), pos, "mentés: beragadt kör"); if (!amt) return;
      const sb0 = S1.reduce((x, s) => x + sbal(s), 0);
      Object.assign(MNT, { on: true, dir: -d, ids: new Set(grp.map(t => t.id)), amt, t0: b.t, f: 1 + amt / Math.max(1, sb0), n: MNT.n + 1 });
      for (const t of grp) wlog(t, `${side(t.dir)} BERAGADT – mentés indul: +${Math.round(amt)} $ párna, a trend irányú körök mérete × ${MNT.f.toFixed(2)}`);
      MNT.log.push({ t: b.t, ev: "indul", px: b.c, amt, stuck: grp.map(t => ({ id: t.id, dir: t.dir, open: t.open, avg: t.avg })) }); return; }
    const S = trades.filter(t => MNT.ids.has(t.id)), R = trades.filter(t => t.mntR);
    const pnlOf = t => (t.state === "aktív" && t.open > 0 ? flt(t) : 0) + (t.mntR ? (t.realized || 0) - (t.fees || 0) : 0);
    const stuckLeft = S.filter(t => t.state === "aktív" && t.open > 0), tot = S.reduce((x, t) => x + pnlOf(t), 0) + R.reduce((x, t) => x + pnlOf(t), 0);
    if (stuckLeft.length && tot < 0) return;
    for (const t of [...stuckLeft, ...R.filter(t => t.state === "aktív" && t.open > 0)]) closePart(t, t.open, b.c, b, "mentés vége: a beragadt és a mentőkörök együtt ≥ 0", TAKER_);
    // a párna kikerül (ha a számla elbírja: a kivét után is marad a tőke legalább fele)
    const eqA = S1.reduce((x, s) => x + base(s, b.t) + (realSub[s] || 0), 0) + trades.filter(t => !t.ext && t.sub && t.state === "aktív" && t.open > 0).reduce((x, t) => x + flt(t), 0);
    let back = 0; if (eqA - MNT.amt > 0.5 * eqA) { back = MNT.amt; for (const x of S1) DEP.a[x] = (DEP.a[x] || 0) - MNT.amt / S1.length; DEP.tot -= MNT.amt; DEP.k = Math.max(0, (DEP.k || 0) - 1);
      const rec = { t: b.t, px: b.c, amt: -MNT.amt, before: eqA, after: eqA - MNT.amt, pos: 0, why: "mentés vége: a párna visszakerül" }; DEP.log.push(rec); (globalThis.__dep = globalThis.__dep || []).push(rec); }
    MNT.log.push({ t: b.t, ev: "vége", px: b.c, tot, back }); (globalThis.__mnt = globalThis.__mnt || []).push(...MNT.log.splice(0));
    MNT.on = false; MNT.ids = null; }
  // MENTÉS DCA-val (Zsófi, 2026-12-16: „a mentés a megoldás, azzal kell másképpen dcazni”): beragadáskor (ugyanaz a feltétel) a párna bejön, és a
  //  BERAGADT KÖR kap DCA-t – nem a mostani áron, hanem a mozgás irányába mutató következő nyílhegy előtt (V.nyhF·ATR-rel), ha nincs, a létra
  //  folytatásánál (a beragadás árától DP-vel tovább). Méret: a csoport nyitott mennyisége (az átlag kb. félútra kerül), de csak annyi, hogy a
  //  likvidációs ár legalább V.mnt.dl [25 %] távolságra maradjon. Legfeljebb V.mnt.k [2] mentő DCA. Kiszedés: az első visszateszt – ha az ár eléri
  //  a csoport új átlagát + V.mnt.tp [1 %], az egész csoport zár, és a párna visszakerül.
  function mntDca(i, b) { const a = atr[i] || 0, S1 = SUBS1(); RSC.tips = RSC.tips.filter(x => x.exp >= b.t);
    const act = trades.filter(t => !t.ext && !t.hg && t.sub && t.state === "aktív" && t.open > 0);
    for (const t of act) { if (t.rtT == null) t.rtT = t.lastFill ?? b.t; if ((t.dir > 0 ? b.h >= t.avg : b.l <= t.avg)) t.rtT = b.t; }
    const eqNow = () => S1.reduce((x, s) => x + base(s, b.t) + (realSub[s] || 0), 0), flt = t => t.dir * (b.c - t.avg) * t.open;
    if (!MNT.on) { if ((DEP.k || 0) >= V.depS.amts.length) return; const eq0 = eqNow();
      const st = act.filter(t => flt(t) < -(V.mnt.x ?? 0.15) * eq0 && b.t - Math.max(t.rtT, t.lastFill ?? 0) >= (V.mnt.n ?? 48) * 3600000);
      if (!st.length) return; const d = st[0].dir, grp = act.filter(t => t.dir === d && flt(t) < 0), pos = act.reduce((x, t) => x + t.dir * t.open, 0);
      const amt = depIn(b, b.c, eq0 + act.reduce((x, t) => x + flt(t), 0), pos, "mentés: beragadt kör (DCA)"); if (!amt) return;
      const ref = d > 0 ? b.l : b.h;
      Object.assign(MNT, { on: true, d, ids: new Set(grp.map(t => t.id)), amt, t0: b.t, n: MNT.n + 1, k: 0, ref, lvl: ref * (1 - d * (V.mnt.g ?? (DP || 0.06))), src: "létra", tT: b.t });
      for (const t of grp) wlog(t, `${side(d)} BERAGADT – mentés indul: +${Math.round(amt)} $ párna, mentő DCA ${f3(MNT.lvl)} körül`);
      // V.mnt.cut: a beragadt kör még nem töltött lépcsői törlődnek – a mentés DCA-ja átveszi a létra helyét (különben a kettő együtt túlhízlalja)
      if (V.mnt.cut) for (const t of grp) if (t.filled < t.legs.length) { wlog(t, `${side(d)} a hátralévő ${t.legs.length - t.filled} lépcső törölve – a mentés DCA-ja veszi át`); for (let k = t.filled; k < t.legs.length; k++) { t.legs[k].p = d > 0 ? -1e9 : 1e9; t.legs[k].why += " → törölve (mentés)"; } }
      MNT.log.push({ t: b.t, ev: "indul", px: b.c, amt, stuck: grp.map(t => ({ id: t.id, dir: t.dir, open: t.open, avg: t.avg })) }); return; }
    const d = MNT.d, G = trades.filter(t => MNT.ids.has(t.id) && t.state === "aktív" && t.open > 0);
    const end = (px, why, fee) => { for (const t of G) closePart(t, t.open, px, b, why, fee);
      const eqA = eqNow() + trades.filter(t => !t.ext && t.sub && t.state === "aktív" && t.open > 0).reduce((x, t) => x + flt(t), 0);
      let back = 0; if (eqA - MNT.amt > 0.5 * eqA) { back = MNT.amt; for (const x of S1) DEP.a[x] = (DEP.a[x] || 0) - MNT.amt / S1.length; DEP.tot -= MNT.amt; DEP.k = Math.max(0, (DEP.k || 0) - 1);
        const rec = { t: b.t, px, amt: -MNT.amt, before: eqA, after: eqA - MNT.amt, pos: 0, why: "mentés vége: a párna visszakerül" }; DEP.log.push(rec); (globalThis.__dep = globalThis.__dep || []).push(rec); }
      MNT.log.push({ t: b.t, ev: "vége", px, tot: 0, back, k: MNT.k }); (globalThis.__mnt = globalThis.__mnt || []).push(...MNT.log.splice(0)); MNT.on = false; MNT.ids = null; };
    if (!G.length) { end(b.c, "mentés vége: a beragadt kör kijött", TAKER_); return; }
    // kiszedés: a csoport átlaga + V.mnt.tp (a mostani gyertyában elérte?)
    const Q = G.reduce((x, t) => x + t.open, 0), avg = G.reduce((x, t) => x + t.avg * t.open, 0) / Q, tgt = avg * (1 + d * (V.mnt.tp ?? 0.01)) - d * (MNT.cutL || 0) / Q;   // cutL: a tehermentesítés (vesztes) eredménye – azt is vissza kell hozni
    if (d > 0 ? b.h >= tgt : b.l <= tgt) { end(tgt, `mentés vége: visszateszt – az átlag + ${Math.round((V.mnt.tp ?? 0.01) * 1000) / 10} % (${f3(tgt)})`, MAKER); return; }
    if (MNT.k >= (V.mnt.k ?? 2)) return;
    if (V.mnt.tw) { MNT.ext = MNT.ext == null ? (d > 0 ? b.l : b.h) : (d > 0 ? Math.min(MNT.ext, b.l) : Math.max(MNT.ext, b.h));
      // a forduló a beragadt irányba mutat (short: lefelé), az ár a mentés óta mért szélsőérték közelében (2 %-on belül), és a mostani ár a csoport átlagán túl (vesztes)
      while ((MNT.twi || 0) < TWC.length && TWC[MNT.twi || 0].T <= b.t) MNT.twi = (MNT.twi || 0) + 1;
      const sg = TWC.slice(Math.max(0, (MNT.twi || 0) - 3), MNT.twi || 0).filter(x => x.d === d && x.T > b.t - 300000 && x.T > MNT.t0).pop();
      if (!sg || !(Math.abs(b.c - MNT.ext) <= 0.02 * MNT.ext) || !(d * (b.c - avg) < 0)) return;
      const px = b.c, cutQ = {}; let cutPnl = 0;
      for (const t of G) { const q0 = Math.floor(t.open * (V.mnt.cp ?? 0.5) * 10) / 10; if (q0 < 0.1) continue; cutPnl += d * (px - t.avg) * q0 - q0 * px * TAKER_; cutQ[t.id] = q0; closePart(t, q0, px, b, `mentés: tehermentesítés ${Math.round((V.mnt.cp ?? 0.5) * 100)} % – forduló (${sg.why})`, TAKER_); }
      MNT.cutL = (MNT.cutL || 0) + cutPnl;
      const G2 = G.filter(t => t.state === "aktív" && t.open > 0); if (!G2.length) return;
      const Q2 = G2.reduce((x, t) => x + t.open, 0), act2 = trades.filter(t => !t.ext && !t.hg && t.sub && t.state === "aktív" && t.open > 0);
      const okQ = q => { const e0 = eqNow(), N = act2.reduce((x, y) => x + y.dir * y.open, 0) + d * q, K = act2.reduce((x, y) => x + y.dir * y.avg * y.open, 0) + d * px * q; if (Math.abs(N) < 1e-9) return true; const P = (K - e0) / N; if (N > 0 && P <= 0) return true; if (N < 0 && P <= px) return false;
        if (V.mnt.fl) return N > 0 ? P < V.mnt.fl : P >= px * (1 + (V.mnt.up ?? 1)); return Math.abs(px - P) / px >= (V.mnt.dl ?? 0.25); };
      let q = (V.mnt.dx ?? 3) * Q2; if (!okQ(q)) { let lo = 0, hi = q; for (let it = 0; it < 40; it++) { const m = (lo + hi) / 2; if (okQ(m)) lo = m; else hi = m; } q = lo; }
      q = Math.floor(q * 10) / 10; MNT.k++; const t = G2.slice().sort((x, y) => y.open - x.open)[0];
      MNT.log.push({ t: b.t, ev: "teher", px, amt: Math.round(cutPnl), stuck: G2.map(t => ({ dir: t.dir, open: t.open, avg: t.avg })) });
      if (q < 0.1) { wlog(t, `${side(d)} húzós DCA kimarad – nem fér bele (${f3(px)})`); return; }
      const fee = q * px * TAKER_; rsAdd(t, -(fee)); const na = (t.avg * t.open + q * px) / (t.open + q);
      t.qty += q; t.open += q; t.avg = na; t.cost = na * t.qty; t.fees += fee; t.lastFill = b.t; t.fills.push({ t: b.t, p: px, qty: q, why: "húzós DCA a csúcson (párnából)", fee });
      real -= fee; events.push({ t: b.t, acc: "SB", sub: t.sub, pnl: -fee, trade: t.id, why: `SB ${side(d)} húzós DCA díj` });
      MNT.log.push({ t: b.t, ev: "dca", px, amt: q, stuck: [{ dir: d, open: t.open, avg: na }] });
      wlog(t, `${side(d)} húzós DCA ${f3(q)} db ${f3(px)}-en a párnából (új átlag ${f3(na)}) – ${sg.why}`); MNT.ext = null; return; }
    // a DCA szintje: a mozgás irányába mutató (−d) nyílhegy, a referencián túl legalább 3 %-kal, legfeljebb 2·DP-vel; különben a létra
    { const tp0 = RSC.tips.filter(x => x.d === -d && x.t >= MNT.tT && -d * (x.e - MNT.ref) >= (V.mnt.g ? V.mnt.g : 0.03) * MNT.ref && -d * (x.e - MNT.ref) <= 2 * (V.mnt.g ?? (DP || 0.06)) * MNT.ref && -d * (x.e - b.o) > 0).map(x => x.e).sort((x, y) => d * (y - x))[0];
      if (tp0 != null && (MNT.src === "létra" || d * (tp0 - MNT.lvl) > 0)) { MNT.lvl = tp0; MNT.src = "nyílhegy"; } }
    const lvl = MNT.lvl; if (!(-d * ((d > 0 ? b.l : b.h) - lvl) >= 0)) return;
    const liqOk = q => { const e0 = eqNow(), N = act.reduce((x, y) => x + y.dir * y.open, 0) + d * q, K = act.reduce((x, y) => x + y.dir * y.avg * y.open, 0) + d * lvl * q; if (Math.abs(N) < 1e-9) return true; const P = (K - e0) / N; if (N > 0 && P <= 0) return true; if (N < 0 && P <= lvl) return false;
      // V.mnt.fl (2026-12-16): a legrosszabb esetet is kibírja – long: a likvidációs ár V.mnt.fl [2 $] alatt; short: az ár megduplázódását (× (1 + V.mnt.up [1]))
      if (V.mnt.fl) return N > 0 ? P < V.mnt.fl : P >= lvl * (1 + (V.mnt.up ?? 1));
      return Math.abs(lvl - P) / lvl >= (V.mnt.dl ?? 0.25); };
    let q = Q; if (!liqOk(q)) { let lo = 0, hi = q; for (let it = 0; it < 40; it++) { const m = (lo + hi) / 2; if (liqOk(m)) lo = m; else hi = m; } q = lo; }
    q = Math.floor(q * 10) / 10; MNT.k++; const t = G.slice().sort((x, y) => y.open - x.open)[0];
    MNT.ref = lvl; MNT.lvl = lvl * (1 - d * (V.mnt.g ?? (DP || 0.06))); MNT.src = "létra"; MNT.tT = b.t;
    if (q < 0.1) { wlog(t, `${side(d)} mentő DCA kimarad – nem fér bele (${f3(lvl)})`); return; }
    const fee = q * lvl * MAKER; rsAdd(t, -(fee)); const na = (t.avg * t.open + q * lvl) / (t.open + q);
    t.qty += q; t.open += q; t.avg = na; t.cost = na * t.qty; t.fees += fee; t.lastFill = b.t; t.fills.push({ t: b.t, p: lvl, qty: q, why: "mentő DCA (párnából)", fee });
    real -= fee; events.push({ t: b.t, acc: "SB", sub: t.sub, pnl: -fee, trade: t.id, why: `SB ${side(d)} mentő DCA díj` });
    MNT.log.push({ t: b.t, ev: "dca", px: lvl, amt: q, stuck: [{ dir: d, open: t.open, avg: na }] });
    wlog(t, `${side(d)} mentő DCA ${f3(q)} db ${f3(lvl)}-en a párnából (új átlag ${f3(na)})`); }
  // mentő DCA (Zsófi, 2026-12-15): a beragadt kör (a létrája elfogyott, vesztes) a mozgás irányában új lépcsőt kap – limit a következő nyílhegy előtt
  //  (a beragadt iránnyal szembe mutató, már ismert kitörés hegye, ugyanúgy V.nyhF·ATR-rel elé), ha nincs, a létra folytatása (az utolsó töltéstől DP-vel tovább).
  //  Töltéskor: ha a lépcső után a likvidációs ár a töltési ártól V.depS.dl-nél közelebb lenne, előbb jön a következő tőkeinjekció (ha van);
  //  ha így sem fér bele, a lépcső addig kisebb, amíg belefér. Körönként legfeljebb V.depS.n [2] mentő lépcső; a 2. injekció után a számlán összesen
  //  legfeljebb V.depS.n2 [2] mentő lépcső (a 2. adag puffer). Méret: V.depS.x [0,5] × a kör nyitott mennyisége. TP: a régi TP, vagy az új átlag + V.depS.tp [1 %], ha az közelebb.
  const RSC = { tips: [], after2: 0 };
  function rscStep(i, b) { const a = atr[i] || 0; RSC.tips = RSC.tips.filter(x => x.exp >= b.t);
    const S1 = SUBS1(), act = trades.filter(t => !t.ext && !t.hg && t.sub && t.state === "aktív" && t.open > 0);
    for (const t of act) { const d = t.dir; if (!(t.filled >= t.legs.length) || (!t.rscP && d * (b.o - t.avg) >= 0) || (t.rscN || 0) >= (V.depS.n ?? 2)) continue;
      // a lépcső szintje a beragadás pillanatában (vagy az előző mentő töltés után) rögzül, a mostani árnál és az utolsó töltésnél is tovább – így sosem a mostani áron tölt;
      //  egy később megjelenő, közelebbi (de a referencián túli) nyílhegy felülírhatja
      const lastP = t.fills.length ? t.fills[t.fills.length - 1].p : t.avg;
      if (!t.rscP) { const ref = d > 0 ? Math.min(lastP, b.o) : Math.max(lastP, b.o); t.rscP = { ref, lvl: ref * (1 - d * (DP || 0.06)), src: "létra", t: b.t }; }
      { const ref = t.rscP.ref, tp0 = RSC.tips.filter(x => x.d === -d && x.t <= b.t && x.t >= t.rscP.t).map(x => x.e).filter(e => -d * (e - ref) >= 0.03 * ref && -d * (e - ref) <= 2 * (DP || 0.06) * ref && -d * (e - (d > 0 ? b.o : b.o)) > 0).sort((x, y) => d * (y - x))[0];
        if (tp0 != null && (t.rscP.src === "létra" || d * (tp0 - t.rscP.lvl) > 0)) { t.rscP.lvl = tp0; t.rscP.src = "nyílhegy"; } }
      const lvl = t.rscP.lvl, tip = t.rscP.src === "nyílhegy" ? lvl : null; if (!(-d * ((d > 0 ? b.l : b.h) - lvl) >= 0)) continue;   // nem érte el
      if ((DEP.k || 0) >= 2 && RSC.after2 >= (V.depS.n2 ?? 2)) continue;
      const liqOk = (q, e0) => { const N = act.reduce((x, y) => x + y.dir * y.open, 0) + d * q, K = act.reduce((x, y) => x + y.dir * y.avg * y.open, 0) + d * lvl * q; if (Math.abs(N) < 1e-9) return true; const P = (K - e0) / N; if (N > 0 && P <= 0) return true; if (N < 0 && P <= lvl) return false; return Math.abs(lvl - P) / lvl >= (V.depS.dl ?? 0.25); };
      const eqNow = () => S1.reduce((x, s) => x + base(s, b.t) + (realSub[s] || 0), 0);
      let q = (V.depS.x ?? 0.5) * t.open;
      if (!liqOk(q, eqNow())) { const pos = act.reduce((x, y) => x + y.dir * y.open, 0), e1 = eqNow() + act.reduce((x, y) => x + y.dir * (lvl - y.avg) * y.open, 0); depIn(b, lvl, e1, pos, "a mentő DCA nem fér bele"); }
      if (!liqOk(q, eqNow())) { let lo = 0, hi = q; for (let it = 0; it < 40; it++) { const m = (lo + hi) / 2; if (liqOk(m, eqNow())) lo = m; else hi = m; } q = lo; }
      q = Math.floor(q * 10) / 10; t.rscN = (t.rscN || 0) + 1; t.rscP = null; if (q < 0.1) { wlog(t, `${side(d)} mentő DCA kimarad – nem fér bele a tőkébe (${f3(lvl)})`); continue; }
      if ((DEP.k || 0) >= 2) RSC.after2++;
      const fee = q * lvl * MAKER; rsAdd(t, -(fee)); const na = (t.avg * t.open + q * lvl) / (t.open + q);
      t.qty += q; t.open += q; t.avg = na; t.cost = na * t.qty; t.fees += fee; t.lastFill = b.t; t.fills.push({ t: b.t, p: lvl, qty: q, why: "mentő DCA", fee });
      real -= fee; events.push({ t: b.t, acc: "SB", sub: t.sub, pnl: -fee, trade: t.id, why: `SB ${side(d)} mentő DCA díj` });
      (globalThis.__rsc = globalThis.__rsc || []).push({ t: b.t, id: t.id, d, p: lvl, q, avg: na, src: tip != null ? "nyílhegy" : "létra", dep: DEP.k || 0 });
      wlog(t, `${side(d)} mentő DCA ${f3(q)} db ${f3(lvl)}-en (${tip != null ? "nyílhegy előtt" : "a létra folytatása"}; új átlag ${f3(na)})`);
      const tp2 = na * (1 + d * (V.depS.tp ?? 0.01)); if (!t.tp || d * (t.tp.p - tp2) > 0) setTp(t, tp2, "mentő DCA után: átlag + " + Math.round((V.depS.tp ?? 0.01) * 1000) / 10 + " %", b); } }
  function nyhArrows(F, tf, T) { const out = []; if (!F) return out;
    for (const f of F.forms) { if (!f.bo || T - f.bo.t > (tf === "15m" ? 1800000 : 7200000)) continue; const key = tf + "|" + f.bo.t + "|" + f.bo.d + "|" + f.up.toFixed(3) + "|" + f.dn.toFixed(3); if (NYH.seen.has(key)) continue; NYH.seen.add(key);
      const dg = f.diag && f.diag.length ? f.diag : [f.h], d = f.bo.d, o = f.bo.p, tips = [...dg.slice(0, 3), f.h].map(x => o + d * x).sort((x, y) => d * (x - y));
      out.push({ tf, d, o, tips, name: f.name, t: f.bo.t }); } return out; }
  // V.ret (Zsófi, 2026-12-16 – „látszik a formából, mintából, illetve a rések hiányából, az ár gyakoriságából, hogy visszatér-e az ár oda”):
  //  a visszatérés bizonyítékai egy d irányú körre (belépő e, cél tgt), csak a T előtt lezárt 1h gyertyákból (30 nap):
  //  1) rés: ki nem töltött 1h FVG a belépő és a cél között (a cél felé) – mágnes; 2) gyakoriság: a cél ±2 %-os sávjában legalább annyi órát
  //  töltött az ár, mint a belépő körül (a cél „otthon”, a belépő kiruccanás); 3) forma: a kész (vagy egy pont híján kész) 1h mintakép a cél felé mutat.
  function retEv(T, d, e, tgt) { const h = Math.floor(T / 3600000) * 3600000 - 3600000, k = i1h.get(h); if (k == null || k < 50) return { n: 0, w: [] };
    const L = Math.min(720, k), w = []; let gap = false;
    for (let j = k - L + 2; j <= k && !gap; j++) { const A = b1h[j - 2], C = b1h[j];
      // a cél felé (−d… a belépőtől d irányba van a cél) mutató rés: long (d>0, cél fölötte) → medve-FVG fölötte (A.l > C.h); short → bika-FVG alatta (A.h < C.l)
      const lo = d > 0 ? C.h : A.h, hi = d > 0 ? A.l : C.l; if (!(hi > lo)) continue;
      if (d > 0 ? !(lo > e && lo <= tgt + (tgt - e)) : !(hi < e && hi >= tgt - (e - tgt))) continue;
      let filled = false; for (let q = j + 1; q <= k; q++) if (d > 0 ? b1h[q].h >= hi : b1h[q].l <= lo) { filled = true; break; }
      if (!filled) gap = true; }
    if (gap) w.push("ki nem töltött rés");
    let nt = 0, ne = 0; for (let q = k - L + 1; q <= k; q++) { const c = b1h[q].c; if (Math.abs(c / tgt - 1) <= 0.02) nt++; if (Math.abs(c / e - 1) <= 0.02) ne++; }
    if (nt >= ne && nt > 0) w.push(`gyakoriság (${nt} ó a célnál / ${ne} ó a belépőnél)`);
    const M = mkDir(T); if (M.d === d) w.push(`forma: ${M.nm}`);
    return { n: w.length, w }; }
  // V.shZ (Zsófi, 2026-12-16): SHORT-ZÓNA. „Shortolni biztonságosabban 81,3 felettről lehet (horgonnyal mért volumen), vagy ha egy nagyon erős
  //  jelzés van (trendvonaláttörés nagy volumennel, olyan mértékű rsikdj)” · „amikor most visszamegy az ár 70 fölé … csak az első ellenállástesztet
  //  shortolhatjuk” · „140-nél, ha már többször tesztelte az ár, akkor nem shortolunk”. A program számolja: horgony = a legutóbbi (megerősített, ±5 napos)
  //  napi csúcs, amely után legalább 30 % esés jött; a horgonytól az 1h gyertyák volumene 0,5 %-os sávokra osztva; Z = az ár FÖLÖTTI legerősebb sáv,
  //  L = az ár ALATTI legerősebb sáv (erős támasz). Short: belépő ≥ Z → szabad; alatta csak az ellenállás ELSŐ tesztje (a szint ±1,5 %-át az utolsó
  //  60 napban pontosan 1 korábbi érintéscsoport érte), vagy nagyon erős jelzés (1h ÉS 4h: RSI > 80 és J > 100) – de többször tesztelt szint ellen soha.
  //  V.lgB: long, ha a belépő az L sáv fölött legfeljebb 3 %-ra van (erős támasz) → a kör mérete × V.lgB.
  const SZ = { day: -1, Z: null, L: null, anc: null };
  let SZD = null;
  function szPrep() { if (SZD) return SZD; const H = agg(3600000), D = agg(86400000), H4 = agg(14400000);
    const R1 = rsi(H.map(x => x.c)), J1 = kdj(H).J, R4 = rsi(H4.map(x => x.c)), J4 = kdj(H4).J; SZD = { H, D, H4, R1, J1, R4, J4 }; return SZD; }
  const lastIdx = (A, T, ms) => { let lo = 0, hi = A.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (A[m].t + ms <= T) { k = m; lo = m + 1; } else hi = m - 1; } return k; };
  function szZone(T, c) { const P = szPrep(), day = Math.floor(T / 86400000);
    if (SZ.day !== day || SZ.c == null || Math.abs(SZ.c / c - 1) > 0.03) { SZ.day = day; SZ.c = c; SZ.Z = null; SZ.L = null; SZ.anc = null;
      const kd = lastIdx(P.D, T, 86400000); let anc = -1;
      for (let i = kd - 5; i >= 5 && anc < 0; i--) { const w = P.D.slice(i - 5, i + 6); if (P.D[i].h !== Math.max(...w.map(x => x.h))) continue; let mn = Infinity; for (let j = i + 1; j <= kd; j++) mn = Math.min(mn, P.D[j].l); if (mn <= 0.7 * P.D[i].h) anc = i; }
      if (anc >= 0) { SZ.anc = P.D[anc].t; const kh = lastIdx(P.H, T, 3600000), bins = new Map(), lw = Math.log(1.005);
        for (let j = lastIdx(P.H, P.D[anc].t, 0) + 1; j <= kh; j++) { const x = P.H[j]; if (!(x.v > 0)) continue; const a = Math.floor(Math.log(x.l) / lw), z = Math.floor(Math.log(x.h) / lw), n = z - a + 1; for (let q = a; q <= z; q++) bins.set(q, (bins.get(q) || 0) + x.v / n); }
        const cb = Math.floor(Math.log(c) / lw); let bz = null, vz = 0, bl = null, vl = 0;
        for (const [q, v] of bins) { if (q > cb && v > vz) { vz = v; bz = q; } if (q < cb && v > vl) { vl = v; bl = q; } }
        if (bz != null) SZ.Z = Math.exp((bz + 0.5) * lw); if (bl != null) SZ.L = Math.exp((bl + 0.5) * lw); } }
    return SZ; }
  function szTouches(T, e) { const P = szPrep(), kh = lastIdx(P.H, T, 3600000); let n = 0, lastT = -Infinity;
    for (let j = Math.max(0, kh - 1440); j <= kh; j++) { const x = P.H[j]; if (x.h >= e * 0.985 && x.l <= e * 1.015) { if (x.t - lastT >= 86400000) n++; lastT = x.t; } } return n; }
  function szStrong(T, d) { const P = szPrep(), k1 = lastIdx(P.H, T, 3600000), k4 = lastIdx(P.H4, T, 14400000); if (k1 < 0 || k4 < 0) return false;
    return d < 0 ? P.R1[k1] > 80 && P.J1[k1] > 100 && P.R4[k4] > 80 && P.J4[k4] > 100 : P.R1[k1] < 20 && P.J1[k1] < 0 && P.R4[k4] < 20 && P.J4[k4] < 0; }
  // V.rsF / V.rsL (Zsófi, 2026-12-16: „a btchez való relatív erő is mindig mérvadó ám”): a HYPE/BTC arány 30 nap alatti változása (1h zárók, a T előtt
  //  lezárt gyertyák): ha a HYPE a BTC-nél V.rsF-nél [pl. 0,05] többet erősödött → nincs új short; V.rsL: ha V.rsL-nél többet gyengült → nincs új long.
  let RSD = null;
  function rsAt(T) { if (!RSD) { const H = agg(3600000), BT = globalThis.szezsoBtc1h || cfg.btc1h || [], bm = new Map(BT.map(x => [x.t, x.c])), t = [], r = [];
      for (const x of H) { const c = bm.get(x.t); if (c > 0) { t.push(x.t); r.push(x.c / c); } } RSD = { t, r, o: t.map(x => ({ t: x })) }; }
    const k = lastIdx(RSD.o, T, 3600000); if (k < 720) return 0; return RSD.r[k] / RSD.r[k - 720] - 1; }
  // V.resD (Zsófi, 2026-12-16: „Ilyenkor felfelé miért egy új long lép be? Mindjárt eléri a trendvonalat az ár.” → „Ezzel mérd”): új long nem nyílik,
  //  ha a következő ellenállás a belépő fölött V.resD-n [0,015] belül van – kivéve, ha a kör TP-je az ellenállás előtt van. Ellenállás: az utolsó
  //  30 nap megerősített 1h csúcsai (±6 gyertya), a két utolsó, egyre alacsonyabb csúcson átmenő trendvonal (a mostani időre vetítve), és a
  //  horgonyzott volumenzóna (Z). Shortnál tükrözve: támasz alatta (aljak, emelkedő trendvonal, L).
  let PVD = null;
  function pvPrep() { if (PVD) return PVD; const P = szPrep(), H = P.H, hi = [], lo = [];
    for (let i = 6; i < H.length - 6; i++) { let a = true, c = true; for (let j = i - 6; j <= i + 6; j++) { if (H[j].h > H[i].h) a = false; if (H[j].l < H[i].l) c = false; }
      if (a) hi.push({ t: H[i].t, p: H[i].h, k: H[i].t + 7 * 3600000 }); if (c) lo.push({ t: H[i].t, p: H[i].l, k: H[i].t + 7 * 3600000 }); }
    PVD = { hi, lo }; return PVD; }
  function nearLevel(T, e, d) {   // d = +1: a legközelebbi ellenállás e fölött; d = −1: a legközelebbi támasz e alatt
    const P = pvPrep(), L = (d > 0 ? P.hi : P.lo).filter(x => x.k <= T && x.t >= T - 30 * 86400000); let best = null;
    const take = (p, w) => { if (d * (p - e) > 0 && (best == null || d * (p - best.p) < 0)) best = { p, w }; };
    for (const x of L) take(x.p, "1h " + (d > 0 ? "csúcs" : "alj"));
    const R = L.filter(x => x.t >= T - 14 * 86400000); if (R.length >= 2) { const a = R[R.length - 2], c = R[R.length - 1];
      if (d > 0 ? c.p < a.p : c.p > a.p) { const v = c.p + (c.p - a.p) / (c.t - a.t) * (T - c.t); take(v, "trendvonal"); } }
    const Z = szZone(T, e); if (d > 0 && Z.Z != null) take(Z.Z, "volumenzóna"); if (d < 0 && Z.L != null) take(Z.L, "volumenzóna");
    return best; }
  // V.shZp (2026-12-17): a shortzóna határa FIX szint (Zsófi: „Shortolni biztonságosabban 81,3 felettről lehet”). A dinamikus zóna (a legutóbbi
  //  horgonytól a fölötte lévő legerősebb 0,5 %-os sáv) szinte mindig közvetlenül az ár fölé került (64,3-nál 66,5; 62-nél 62,6), így a short szabaddá vált
  //  V.shZa (2026-12-17): a zóna FÖLÖTT is csak az ellenállás első tesztje vagy nagyon erős jel – többször tesztelt szint ellen soha (Zsófi: „140-nél, ha már
  //  többször tesztelte az ár, akkor nem shortolunk”; a valós felfelé visszajátszáson a zóna fölötti, szabad nyílhegy-short 140–149-en likvidált)
  function szShortOk(T, e) { if (V.shZp) { if (e >= V.shZp && !V.shZa) return { ok: true, why: `a ${V.shZp} $-os zóna fölött` };
      if (e >= V.shZp) { const n0 = szTouches(T, e); if (n0 >= 2) return { ok: false, why: `${n0}× tesztelt szint (a zóna fölött)` }; if (n0 === 1) return { ok: true, why: "a zóna fölött, első ellenállásteszt" }; if (szStrong(T, -1)) return { ok: true, why: "a zóna fölött, nagyon erős jelzés" }; return { ok: false, why: "a zóna fölött, nincs ellenállás / jel" }; }
      const n = szTouches(T, e); if (n >= 2) return { ok: false, why: `${n}× tesztelt szint` }; if (szStrong(T, -1)) return { ok: true, why: "nagyon erős jelzés" }; return { ok: false, why: `a ${V.shZp} $-os zóna alatt, nincs nagyon erős jel` }; }
    const Z = szZone(T, e); if (Z.Z == null || e >= Z.Z) return { ok: true, why: Z.Z == null ? "nincs fölötte csomó" : `a zóna (${f3(Z.Z)}) fölött` };
    const n = szTouches(T, e); if (n >= 2) return { ok: false, why: `${n}× tesztelt szint` };
    // V.shZ = 2 (2026-12-16: „óvatosan a shorttal most, csak nagyon erős jelre”): a zóna alatt csak nagyon erős jelre (az első ellenállásteszt sem elég)
    if (n === 1 && V.shZ !== 2) return { ok: true, why: "első ellenállásteszt" }; if (szStrong(T, -1)) return { ok: true, why: "nagyon erős jelzés" }; return { ok: false, why: "nincs ellenállás / jelzés" }; }
  function nyhSnap(T, d, o, tip) { const dist = Math.abs(tip - o); if (!(dist > 0)) return null; const [b0, b1] = V.nyhSzB || [0.7, 1.2], C = [];
    const P = pvPrep(); for (const x of (d > 0 ? P.hi : P.lo)) if (x.k <= T && x.t >= T - 30 * 86400000) C.push({ p: x.p, w: d > 0 ? "1h csúcs" : "1h alj" });
    const h = Math.floor(T / 3600000) * 3600000 - 3600000, k = i1h.get(h);
    if (k != null && k > 3) { for (let j = Math.max(2, k - 720); j <= k; j++) { const A0 = b1h[j - 2], C0 = b1h[j]; let lv = null;
        if (d > 0 && A0.l > C0.h) lv = { lo: C0.h, hi: A0.l, e: C0.h }; if (d < 0 && A0.h < C0.l) lv = { lo: A0.h, hi: C0.l, e: C0.l }; if (!lv) continue;
        let fil = false; for (let q = j + 1; q <= k; q++) if (d > 0 ? b1h[q].h >= lv.hi : b1h[q].l <= lv.lo) { fil = true; break; } if (!fil) C.push({ p: lv.e, w: "1h rés széle" }); } }
    const day = Math.floor(T / 86400000) * 86400000 - 86400000; let ph = -Infinity, pl = Infinity;
    if (k != null) for (let j = k; j >= 0 && b1h[j].t >= day; j--) if (b1h[j].t < day + 86400000) { ph = Math.max(ph, b1h[j].h); pl = Math.min(pl, b1h[j].l); }
    if (d > 0 && ph > -Infinity) C.push({ p: ph, w: "előző napi csúcs" }); if (d < 0 && pl < Infinity) C.push({ p: pl, w: "előző napi alj" });
    const ok = C.filter(x => { const r = d * (x.p - o) / dist; return r >= b0 && r <= b1; }); if (!ok.length) return null;
    ok.sort((x, y) => V.nyhSzint === 2 ? d * (x.p - y.p) : Math.abs(x.p - tip) - Math.abs(y.p - tip)); return ok[0]; }
  // MÉRÉS (2026-12-19, csak /tmp/nl5 – Zsófi chartnyelve, munka/zsofi-nyelv.md; „Első alapítvány”): V.zs – a teljes olvasat kereskedése.
  //  Minden lezárt 1h-nál: a képződő/kész minták (29 sablon ×2) a 15m/1h/4h/1D-n (csak lezárt gyertyák) → irány = a súlyozott mintairány, ha az
  //  egész kép legalább 1/3-os többséggel egy irányba mutat; szintek = a kivetített zónák (TP, belépő, DCA, érvénytelenítés, hátralévő út)
  //  0,3 %-os csoportjai, pont = súly × idősíkok száma (erős Gann-ablakban ×1,5). Belépő: limit az ELSŐ, legalább átlagos pontú zóna előtt
  //  0,1 %-kal az irány ellen (long: alatta támasz), DCA a következő zónákon (1-1-2-4), TP a legerősebb zóna az irányban (≥ 1 %).
  //  Átértelmezés: a futó kör TP-je óránként az új olvasat legerősebb irányos zónájára áll (ha az átlagár fölött / alatt van).
  //  Öszvér-szabály: hír előtt 2 órával – utána 1 óráig, és ha az utolsó 1h gyertya ≥ 3× az előző 24 átlaga, nincs új kitétel.
  const ZS = { pend: new Map(), A: null, g: null };
  // V.zs = 2 (14:05, Zsófi: „Az összes mintát használd … egészében kell kipróbálni”): az EGÉSZ kép – a mintakép-sablonok mellett a többi
  //  felismerő (patterns2 alapminták, ipa intézményi minták, gyertyaminták) jelei és szintjei, egymásba ágyazás (a 15m/1h minta súlya ×2, ha a
  //  4h/1D minta irányába mutat), irány-szavazók: CRT (4h söprés), Wyckoff-olvasó, napi ICT (prémium/diszkont a napi nyitóhoz), RSI-KDJ, Bollinger,
  //  Hull, volumendivergencia, rajzolt nyilak. Minden család 1 szavazat (a mintáké az idősík súlya); irány, ha a nettó ≥ 1/3.
  function zsPrep() { if (ZS.S) return; ZS.S = [];
    for (const [n, ms, w] of [["15m", 900000, 1], ["1h", 3600000, 2], ["4h", 14400000, 3], ["1D", 86400000, 4]]) { const B = agg(ms); if (B.length < 80) continue;
      try { for (const x of patterns2(B, ms / 1000, Infinity, {}).sig) ZS.S.push({ t: B[x.i].t + ms, e: B[x.i].t + ms + 48 * ms, d: x.dir, w, src: n + " " + x.name, L: [[x.target, "TP"], [x.target2, "TP"], [x.entry, "belépő"]] }); } catch (e) { }
      if (ms <= 14400000) try { for (const x of ipaScan(B)) ZS.S.push({ t: B[x.i].t + ms, e: B[x.i].t + ms + 48 * ms, d: x.dir, w, src: n + " " + x.k, L: [[x.target, "TP"], [x.lvl, "belépő"]] }); } catch (e) { }
      if (ms <= 3600000) try { for (const x of candleScan(B)) if (x.strong) ZS.S.push({ t: B[x.i].t + ms, e: B[x.i].t + ms + 12 * ms, d: x.dir, w: w * 0.5, src: n + " gyertya " + x.name, L: [[x.lvl, "szint"]] }); } catch (e) { } }
    ZS.S.sort((a, c) => a.t - c.t);
    const P = szPrep(), C = P.H.map(x => x.c), n = C.length, bb = [], hu = [];
    for (let i = 0; i < n; i++) { if (i < 19) { bb.push(null); continue; } let m = 0, q = 0; for (let j = i - 19; j <= i; j++) m += C[j]; m /= 20; for (let j = i - 19; j <= i; j++) q += (C[j] - m) ** 2; bb.push({ m, sd: Math.sqrt(q / 20) }); }
    const wma = (A, L, i) => { if (i < L - 1) return null; let s2 = 0, ws = 0; for (let j = 0; j < L; j++) { const v = A[i - j]; if (v == null) return null; s2 += v * (L - j); ws += L - j; } return s2 / ws; };
    const h1 = [], h2 = []; for (let i = 0; i < n; i++) { h1.push(wma(C, 27, i)); h2.push(wma(C, 55, i)); } const raw = h1.map((x, i) => x == null || h2[i] == null ? null : 2 * x - h2[i]);
    for (let i = 0; i < n; i++) hu.push(wma(raw, 7, i)); ZS.bb = bb; ZS.hu = hu; }
  function zsVotes(T, px) { const V2 = []; const P = szPrep(), k = lastIdx(P.H, T, 3600000); if (k < 60) return V2;
    const H4 = ZS.A[2].B; let k4 = -1; { let lo = 0, hi = H4.length - 1; while (lo <= hi) { const m = (lo + hi) >> 1; if (H4[m].t + 14400000 <= T) { k4 = m; lo = m + 1; } else hi = m - 1; } }
    if (k4 > 2) { const a = H4[k4 - 1], c = H4[k4]; if (c.l < a.l && c.c > a.l) V2.push([1, "CRT: 4h alj söpörve, visszazárt"]); else if (c.h > a.h && c.c < a.h) V2.push([-1, "CRT: 4h csúcs söpörve, visszazárt"]); }
    try { const { wy } = wyType(T, "zs"); if (wy && wy.dir) V2.push([Math.sign(wy.dir), "Wyckoff " + (wy.type || "")]); } catch (e) { }
    const D = ZS.A[3].B; let kd = -1; for (let j = D.length - 1; j >= 0; j--) if (D[j].t <= T - 1) { kd = j; break; } if (kd >= 0 && D[kd].t + 86400000 > T) { const o = D[kd].o; V2.push([px < o ? 1 : -1, px < o ? "ICT: diszkont (napi nyitó alatt)" : "ICT: prémium (napi nyitó fölött)"]); }
    if (P.R1[k] > 70 && P.J1[k] > 100) V2.push([-1, "RSI-KDJ túlvett"]); else if (P.R1[k] < 30 && P.J1[k] < 0) V2.push([1, "RSI-KDJ túladott"]);
    const b2 = ZS.bb[k]; if (b2) { const c = P.H[k].c; if (c < b2.m - 2 * b2.sd) V2.push([1, "Bollinger alsó szalag alatt"]); else if (c > b2.m + 2 * b2.sd) V2.push([-1, "Bollinger felső szalag fölött"]); }
    if (ZS.hu[k] != null && ZS.hu[k - 1] != null) V2.push([Math.sign(ZS.hu[k] - ZS.hu[k - 1]) || 0, "Hull iránya"]);
    { const L2 = pvPrep().lo.filter(x => x.k <= T && x.t >= T - 7 * 86400000); if (L2.length >= 2) { const a = L2[L2.length - 2], c = L2[L2.length - 1], va = P.H[lastIdx(P.H, a.t + 3600000, 3600000)]?.v, vc = P.H[lastIdx(P.H, c.t + 3600000, 3600000)]?.v; if (c.p < a.p && vc < va) V2.push([1, "volumendivergencia (mélyebb alj, kisebb volumen)"]); } }
    { const L3 = pvPrep().hi.filter(x => x.k <= T && x.t >= T - 7 * 86400000); if (L3.length >= 2) { const a = L3[L3.length - 2], c = L3[L3.length - 1], va = P.H[lastIdx(P.H, a.t + 3600000, 3600000)]?.v, vc = P.H[lastIdx(P.H, c.t + 3600000, 3600000)]?.v; if (c.p > a.p && vc < va) V2.push([-1, "volumendivergencia (magasabb csúcs, kisebb volumen)"]); } }
    if (cfg.arrowAct) { const A2 = cfg.arrowAct(T); if (A2) V2.push([A2.dir, "rajzolt nyíl"]); }
    return V2.filter(x => x[0]); }
  function zsRead(T) { if (!ZS.A) { ZS.A = [["15m", 900000, 1], ["1h", 3600000, 2], ["4h", 14400000, 3], ["1D", 86400000, 4]].map(([n, ms, w]) => ({ n, ms, w, B: agg(ms) })); }
    if (V.zs === 2) zsPrep();
    const L = []; let wd = 0, wt = 0, px = null, big = 0;
    for (const A of (V.zs === 2 ? [...ZS.A].reverse() : ZS.A)) { let lo = 0, hi = A.B.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (A.B[m].t + A.ms <= T) { k = m; lo = m + 1; } else hi = m - 1; }
      if (k < 60) continue; const B = A.B.slice(Math.max(0, k - 499), k + 1); if (px == null || A.ms === 900000) px = B[B.length - 1].c; let R = [];
      try { R = matchShapes(B, A.ms / 1000, { max: 10, minSim: 0.8, maxDist: 0.25 }); } catch (e) { R = []; }
      for (const r of R) { let w = A.w * r.sim * (r.done ? 1 : r.k / r.K); if (V.zs === 2) { if (A.ms >= 14400000) big += r.dir * w; else if (big && r.dir === Math.sign(big)) w *= 2; } wd += r.dir * w; wt += w;
        const add = (p, kk) => { if (p > 0) L.push({ p, k: kk, tf: A.n, w, id: r.id, d: r.dir }); };
        for (const p of r.zones.tp) add(p, "TP"); add((r.zones.entry[0] + r.zones.entry[1]) / 2, "belépő"); if (r.zones.dca) add((r.zones.dca[0] + r.zones.dca[1]) / 2, "DCA"); add(r.zones.inval, "érv"); for (const q of r.rest) add(q.p, "út"); } }
    if (V.zs === 2 && px != null) { for (const x of ZS.S) { if (x.t > T) break; if (x.e < T) continue; wd += x.d * x.w; wt += x.w; for (const [p, kk] of x.L) if (p > 0) L.push({ p, k: kk, tf: x.src.split(" ")[0], w: x.w, id: x.src, d: x.d }); }
      for (const [d, nm] of zsVotes(T, px)) { wd += d * 2; wt += 2; } }
    if (px == null || !(wt > 0)) return null; L.sort((a, c) => a.p - c.p); const Z = [];
    for (const x of L) { if (Math.abs(x.p / px - 1) > 0.2) continue; const z = Z[Z.length - 1]; if (z && x.p / z.lo - 1 <= 0.003) { z.hi = x.p; z.it.push(x); } else Z.push({ lo: x.p, hi: x.p, it: [x] }); }
    let gm = 1; if (V.zsG !== 0) { try { if (!ZS.g) ZS.g = gannEvents(agg(86400000), bars[0].t, bars[bars.length - 1].t + 90 * 86400000); if (gannTimeScore(ZS.g, T).strong) gm = 1.5; } catch (e) { } }
    for (const z of Z) { const sw = z.it.reduce((a, x) => a + x.w, 0); z.p = z.it.reduce((a, x) => a + x.p * x.w, 0) / sw; z.tfs = new Set(z.it.map(x => x.tf)).size; z.s = sw * z.tfs * gm; }
    return { px, d: Math.abs(wd) / wt >= (V.zsMaj ?? 1 / 3) ? Math.sign(wd) : 0, Z }; }
  // V.zs = 3 (Zsófi 14:30: „az is jel, ha egy irányba mutat 4h, 1h, 15m … 1d, 4h, 1h … a wyckoff”) – az irány az EGYEZÉSBŐL
  //  (munka/olvaso/egyezes2.mjs mérése): belépő csak, ha az 1h, 4h és 1D iránya egyezik (kész/félkész minták + alapminta-jelek); a méret ×1,5,
  //  ha a Wyckoff (a T-ig látható 4h-n) vagy a 15m+1h+4h+Wyckoff is egyezik. A szintek, a limit és a DCA ugyanaz, mint V.zs=1-nél.
  function zsTf(n, T) { const A = ZS.A.find(x => x.n === n); let lo = 0, hi = A.B.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (A.B[m].t + A.ms <= T) { k = m; lo = m + 1; } else hi = m - 1; }
    if (k < 60) return 0; let sm = 0; try { for (const r of matchShapes(A.B.slice(Math.max(0, k - 399), k + 1), A.ms / 1000, { max: 6, minSim: 0.8 })) if (r.done || r.k >= r.K - 1) sm += r.dir * r.sim; } catch (e) { }
    if (!ZS.P2) { ZS.P2 = {}; for (const X of ZS.A) { try { ZS.P2[X.n] = patterns2(X.B, X.ms / 1000, Infinity, {}).sig.map(x => ({ t: X.B[x.i].t + X.ms, d: x.dir })).sort((a, c) => a.t - c.t); } catch (e) { ZS.P2[X.n] = []; } } }
    for (const x of ZS.P2[n]) { if (x.t > T) break; if (x.t > T - 24 * A.ms) sm += x.d; } return Math.sign(sm); }
  function zsWy(T) { const day = Math.floor(T / 86400000); if (ZS.wyD === day) return ZS.wy; const A = ZS.A.find(x => x.n === "4h"); let k = -1; for (let j = A.B.length - 1; j >= 0; j--) if (A.B[j].t + A.ms <= T) { k = j; break; }
    let d = 0; try { const sp = wyRules(A.B.slice(Math.max(0, k - 400), k + 1)).spans || []; const q = sp.filter(z => z.to >= A.B[k].t - 6 * A.ms).pop(); if (q) d = Math.sign(q.dir || 0); } catch (e) { }
    ZS.wyD = day; ZS.wy = d; return d; }
  // V.zsF (2026-12-19, Zsófi 14:30 – az egyezés mint SZŰRŐ a meglévő körökre): a Nyílhegy-kör (és V.zsFall esetén minden SB-kör) mérete
  //  ×V.zsF[1] (1,5), ha az 1h+4h+1D egyezés a kör irányába mutat; ×V.zsF[0] (0 = nincs kör), ha ellene. Óránként gyorsítótárazva.
  function zsAgree(T) { const h = Math.floor(T / 3600000) * 3600000; if (ZS.agT === h) return ZS.ag; if (!ZS.A) ZS.A = [["15m", 900000, 1], ["1h", 3600000, 2], ["4h", 14400000, 3], ["1D", 86400000, 4]].map(([n, ms, w]) => ({ n, ms, w, B: agg(ms) }));
    const t1 = zsTf("1h", h), t4 = zsTf("4h", h), tD = zsTf("1D", h); ZS.agT = h; ZS.ag = t1 && t1 === t4 && t4 === tD ? t1 : 0; return ZS.ag; }
  // V.zs = 4 / V.zsL (Zsófi 14:51: „a szimulációt erre is lehet használni, gyakorlati tapasztalatnak”): TAPASZTALATI SÚLYOZÁS, előretekintés nélkül.
  //  Óránként minden élő egyezés-család és kivetített minta feljegyzésre kerül (irány, ár); 72 órán belül kiértékelődik (előbb +2,5 % az irányba,
  //  mint −2,5 %), és csak a kiértékelt múlt alapján kap súlyt: w = (talált+1)/(összes+2) − 0,5 (negatív = ellenirányú jel, fordulás).
  //  Pont = Σ irány × w × n/(n+20) (legalább 20 kiértékelt eset). Irány, ha |pont| ≥ V.zsTh [0,1].
  const ZL = { S: new Map(), P: [], last: -1 };
  function zlKeys(T) { const K = []; if (!ZS.A) ZS.A = [["15m", 900000, 1], ["1h", 3600000, 2], ["4h", 14400000, 3], ["1D", 86400000, 4]].map(([n, ms, w]) => ({ n, ms, w, B: agg(ms) }));
    const t15 = zsTf("15m", T), t1 = zsTf("1h", T), t4 = zsTf("4h", T), tD = zsTf("1D", T), wy = zsWy(T);
    if (!ZS.W) { const o = []; for (const x of bars) { const k = x.t - (((x.t - 4 * 86400000) % (7 * 86400000)) + 7 * 86400000) % (7 * 86400000), g = o[o.length - 1]; if (!g || g.t !== k) o.push({ t: k, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v || 0 }); else { g.h = Math.max(g.h, x.h); g.l = Math.min(g.l, x.l); g.c = x.c; g.v += x.v || 0; } } ZS.W = { n: "1W", ms: 7 * 86400000, B: o }; }
    let tW = 0; { const W = ZS.W; let k = -1; for (let j = W.B.length - 1; j >= 0; j--) if (W.B[j].t + W.ms <= T) { k = j; break; } if (k >= 60) { let sw = 0; try { for (const r of matchShapes(W.B.slice(Math.max(0, k - 399), k + 1), W.ms / 1000, { max: 6, minSim: 0.8 })) if (r.done || r.k >= r.K - 1) sw += r.dir * r.sim; } catch (e) { } tW = Math.sign(sw); } }
    const crtOf = n => { const A = n === "1W" ? ZS.W : ZS.A.find(x => x.n === n); let k = -1; for (let j = A.B.length - 1; j >= 0; j--) if (A.B[j].t + A.ms <= T) { k = j; break; } if (k < 2) return 0; const p = A.B[k], q = A.B[k - 1]; return p.l < q.l && p.c > q.l ? 1 : p.h > q.h && p.c < q.h ? -1 : 0; };
    const c4 = crtOf("4h"), cD = crtOf("1D"), cW = crtOf("1W"), al = (...a) => a[0] && a.every(x => x === a[0]) ? a[0] : 0;
    const IN = zIndAt(T);
    const F = [...IN, ["15m1h4h", al(t15, t1, t4)], ["1h4h1D", al(t1, t4, tD)], ["4h1D1W", al(t4, tD, tW)], ["1h", t1], ["4h", t4], ["1D", tD], ["1W", tW], ["wy", wy], ["crt4h", c4], ["crt1D", cD], ["crt1W", cW]];
    for (const [k, d] of F) if (d) { K.push([k, d]); if (wy && k !== "wy") K.push([k + "|wy=" + (wy === d ? "egy" : "ellen"), d]); for (const [ck, cd] of [["crt4h", c4], ["crt1D", cD]]) if (cd && !k.startsWith("crt")) K.push([k + "|" + ck + "=" + (cd === d ? "egy" : "ellen"), d]); }
    // kivetített minták: a kész / egy pont híján kész mintakép-minták iránya, sablononként és idősíkonként
    for (const A of ZS.A) { if (A.n === "15m") continue; let k = -1; for (let j = A.B.length - 1; j >= 0; j--) if (A.B[j].t + A.ms <= T) { k = j; break; } if (k < 60) continue;
      try { for (const r of matchShapes(A.B.slice(Math.max(0, k - 399), k + 1), A.ms / 1000, { max: 6, minSim: 0.8 })) if (r.done || r.k >= r.K - 1) K.push(["minta " + A.n + " " + r.id + (r.done ? "" : " (képződő)"), r.dir]); } catch (e) { } }
    return K; }
  // indikátor-családok a tapasztalathoz (Zsófi 15:39: „Minden jelet használni lehet. Minden indikátort.”): KDJ-RSI (1h, 4h), Bollinger-szabályok
  //  (visszazárás a szalagon belülre, összeszűkülés utáni kitörés, szalag menti haladás, középvonal-visszateszt), Hull, EMA20/50, %B szélek
  function zIndPrep() { if (ZS.IN) return ZS.IN; const P = szPrep(), C = P.H.map(x => x.c), n = C.length, bb = [], hu = [], e20 = [], e50 = [];
    for (let i = 0; i < n; i++) { if (i < 19) { bb.push(null); continue; } let m = 0, q = 0; for (let j = i - 19; j <= i; j++) m += C[j]; m /= 20; for (let j = i - 19; j <= i; j++) q += (C[j] - m) ** 2; const sd = Math.sqrt(q / 20); bb.push({ m, up: m + 2 * sd, lo: m - 2 * sd, bw: 4 * sd / m }); }
    const wma = (A, L, i) => { if (i < L - 1) return null; let s2 = 0, ws = 0; for (let j = 0; j < L; j++) { const v = A[i - j]; if (v == null) return null; s2 += v * (L - j); ws += L - j; } return s2 / ws; };
    const h1 = [], h2 = []; for (let i = 0; i < n; i++) { h1.push(wma(C, 27, i)); h2.push(wma(C, 55, i)); } const raw = h1.map((x, i) => x == null || h2[i] == null ? null : 2 * x - h2[i]); for (let i = 0; i < n; i++) hu.push(wma(raw, 7, i));
    let a20 = C[0], a50 = C[0]; for (let i = 0; i < n; i++) { a20 += (C[i] - a20) * 2 / 21; a50 += (C[i] - a50) * 2 / 51; e20.push(a20); e50.push(a50); }
    ZS.IN = { P, bb, hu, e20, e50 }; return ZS.IN; }
  function zIndAt(T) { const I = zIndPrep(), P = I.P, k = lastIdx(P.H, T, 3600000), F = []; if (k < 130) return F; const c = P.H[k].c, c1 = P.H[k - 1].c, B = I.bb[k], B1 = I.bb[k - 1];
    F.push(["kdjrsi1h", P.R1[k] > 70 && P.J1[k] > 100 ? -1 : P.R1[k] < 30 && P.J1[k] < 0 ? 1 : 0]);
    const k4 = lastIdx(P.H4, T, 14400000); if (k4 > 20) F.push(["kdjrsi4h", P.R4[k4] > 70 && P.J4[k4] > 100 ? -1 : P.R4[k4] < 30 && P.J4[k4] < 0 ? 1 : 0]);
    F.push(["kdjJfordul1h", P.J1[k - 1] < 0 && P.J1[k] > P.J1[k - 1] + 5 ? 1 : P.J1[k - 1] > 100 && P.J1[k] < P.J1[k - 1] - 5 ? -1 : 0]);
    if (B && B1) { F.push(["bb_visszazár", c1 < B1.lo && c > B.lo ? 1 : c1 > B1.up && c < B.up ? -1 : 0]);
      let mn = Infinity; for (let j = k - 120; j < k; j++) if (I.bb[j]) mn = Math.min(mn, I.bb[j].bw); F.push(["bb_szűkülés_kitör", B1.bw <= 1.1 * mn ? (c > B.up ? 1 : c < B.lo ? -1 : 0) : 0]);
      let wu = 0, wd = 0; for (let j = k - 2; j <= k; j++) { if (I.bb[j] && P.H[j].c > I.bb[j].m + 0.8 * (I.bb[j].up - I.bb[j].m)) wu++; if (I.bb[j] && P.H[j].c < I.bb[j].m - 0.8 * (I.bb[j].m - I.bb[j].lo)) wd++; } F.push(["bb_szalagmenti", wu === 3 ? 1 : wd === 3 ? -1 : 0]);
      let ab = 0, be = 0; for (let j = k - 10; j < k; j++) if (I.bb[j]) { if (P.H[j].c > I.bb[j].m) ab++; else be++; } F.push(["bb_közép_reteszt", ab >= 9 && P.H[k].l <= B.m && c > B.m ? 1 : be >= 9 && P.H[k].h >= B.m && c < B.m ? -1 : 0]);
      const pb = (c - B.lo) / (B.up - B.lo || 1); F.push(["bb_%B", pb > 1 ? -1 : pb < 0 ? 1 : 0]); }
    if (I.hu[k] != null && I.hu[k - 1] != null) F.push(["hull", Math.sign(I.hu[k] - I.hu[k - 1])]);
    F.push(["ema20_50", Math.sign(I.e20[k] - I.e50[k])]); F.push(["ema_kereszt", Math.sign(I.e20[k] - I.e50[k]) !== Math.sign(I.e20[k - 1] - I.e50[k - 1]) ? Math.sign(I.e20[k] - I.e50[k]) : 0]);
    return F; }
  function zlStep(T) { const h = Math.floor(T / 3600000) * 3600000 - 3600000, k = i1h.get(h); if (k == null) return null;
    // kiértékelés: csak a már lezárt gyertyák
    for (let q = ZL.P.length - 1; q >= 0; q--) { const o = ZL.P[q]; let r = null;
      for (let j = o.j; j <= k; j++) { const x = b1h[j], up = x.h >= o.p * 1.025, dn = x.l <= o.p * 0.975; if (up && dn) { r = -1; break; } if (up) { r = o.d > 0 ? 1 : 0; break; } if (dn) { r = o.d < 0 ? 1 : 0; break; } }
      if (r == null && k - o.j >= 72) r = -1; if (r == null) { continue; } ZL.P.splice(q, 1); if (r < 0) continue; for (const key of o.K) { const s2 = ZL.S.get(key) || { a: 0, n: 0 }; s2.a += r; s2.n++; ZL.S.set(key, s2); } }
    const K = zlKeys(T), px = b1h[k].c; let sc = 0; const why = [];
    for (const [key, d] of K) { const s2 = ZL.S.get(key); if (!s2 || s2.n < 20) continue; const w = ((s2.a + 1) / (s2.n + 2) - 0.5) * s2.n / (s2.n + 20); sc += d * w; if (Math.abs(w) >= 0.05) why.push(`${key} ${d > 0 ? "↑" : "↓"} ${(100 * s2.a / s2.n).toFixed(0)}%/${s2.n}`); }
    // feljegyzés: mindkét irány megfigyelése egyben (a kulcs iránya szerint)
    const up = K.filter(x => x[1] > 0).map(x => x[0]), dn = K.filter(x => x[1] < 0).map(x => x[0]);
    if (up.length) ZL.P.push({ j: k + 1, p: px, d: 1, K: up }); if (dn.length) ZL.P.push({ j: k + 1, p: px, d: -1, K: dn });
    return { sc, why }; }
  // V.zsD (Zsófi 15:16: „nagyon jó ötlet”): az egyezés és a kivetített minták NEM nyitnak kört – a futó Nyílhegy-körök (V.zsDall: minden SB-kör)
  //  még ki nem töltött DCA-lábait és TP-jét igazítják óránként, ahogy Zsófi átértelmez:
  //  DCA: a láb a legközelebbi erős zónára (≥ 2 idősík) kerül, ha az a láb ±2 %-án belül van (0,1 %-kal elé) – szűkebb is lehet, ha ott a szint;
  //  TP: ha az 1h+4h+1D egyezés a kör irányába mutat → a legerősebb zóna az irányban (az átlag + 0,5 %-on túl); ha ellene → a legközelebbi zóna
  //  az átlag + 0,3 %-on túl (hamarabb kivenni); különben marad.
  function zsAdj(T, b) { const act = trades.filter(t => (t.nyh || V.zsDall) && !t.ext && t.sub && t.state === "aktív" && t.open > 0); if (!act.length) return;
    const R = zsRead(T); if (!R) return; const g = zsAgree(T);
    for (const t of act) { const d = t.dir;
      for (let q = t.filled; q < t.legs.length; q++) { const L = t.legs[q]; if (!L || L.zsAdj) continue; const z = R.Z.filter(z => z.tfs >= 2 && Math.abs(z.p / L.p - 1) <= 0.02 && d * (R.px - z.p) > 0).sort((x, y) => Math.abs(x.p - L.p) - Math.abs(y.p - L.p))[0];
        if (z && V.zsDfar && d * (L.p - z.p * (1 + d * 0.001)) < 0) continue; if (z) { const np = z.p * (1 + d * 0.001), prev = q > 0 ? t.legs[q - 1].p : null; if (prev == null || d * (prev - np) > 0) { L.p = np; L.zsAdj = true; L.why = (L.why || "") + ` · olvasat-zóna ${f3(z.p)} (${z.tfs} idősík)`; } } }
      if (g && t.avg) { let c = null;
        if (g === d) { if (V.zsDnoExt) c = null; else c = R.Z.filter(z => d * (z.p - t.avg * (1 + d * 0.005)) > 0).sort((x, y) => y.s - x.s)[0]; }
        else { c = R.Z.filter(z => d * (z.p - t.avg * (1 + d * 0.003)) > 0).sort((x, y) => d * (x.p - y.p))[0]; if (c && V.zsDnoExt && t.tp && d * (c.p - t.tp.p) > 0) c = null; }
        if (c && (!t.tp || Math.abs(c.p - t.tp.p) > 1e-6)) setTp(t, c.p, `átértelmezés (${g === d ? "egyezés a kör irányába" : "egyezés ellene"}): ${f3(c.p)}, ${c.tfs} idősík`, b); } } }
  // V.zs = 5 (Zsófi 15:22: „A minta nem szűrő, hanem belépési, dca, kilépési pont és irány.”): MINDEN minta a SAJÁT zónáival kereskedik –
  //  a kész / egy pont híján kész mintakép-minta (1h, 4h; hasonlóság ≥ 0,85) iránya = a kör iránya, a belépő zónája = limit, a DCA-zónája = DCA1
  //  (ha a belépőn túl van; a többi láb az alaplétra), TP = a minta TP1-e, érvénytelenítés = nem stop: átértelmezés (V.zsD igazít).
  //  TAPASZTALAT (vak): minden észlelt minta feljegyezve; kiértékelés lezárt gyertyákon – előbb a belépő érintése, utána a TP1 vagy az érvénytelenítés;
  //  sablon×idősík szerint (a+1)/(n+2). Kör csak, ha n ≥ V.zs5N [10] és az arány ≥ V.zs5R [0,6]. Kulcs: sablon+idősík+kerekített belépő (egyszer).
  const ZP = { S: new Map(), P: [], seen: new Set(), dbg: { det: 0, gate: 0, front: 0, open: 0, prep: 0 } };
  function zs5(T, b, a) { const h = Math.floor(T / 3600000) * 3600000 - 3600000, k = i1h.get(h); if (k == null) return;
    if (V.zs5I) ZS.lr = zlStep(T);
    for (let q = ZP.P.length - 1; q >= 0; q--) { const o = ZP.P[q]; let r = null;
      for (let j = o.j; j <= k; j++) { const x = b1h[j]; if (!o.in) { if (x.l <= o.e && o.e <= x.h) o.in = true; else if (j - o.j0 > 48) { r = -1; break; } else continue; }
        const tp = o.d > 0 ? x.h >= o.tp : x.l <= o.tp, iv = o.d > 0 ? x.l <= o.iv : x.h >= o.iv; if (tp && iv) { r = 0; break; } if (tp) { r = 1; break; } if (iv) { r = 0; break; } if (j - o.j0 > 168) { r = 0; break; } }
      if (r == null) { o.j = k + 1; continue; } ZP.P.splice(q, 1); if (r < 0) continue; const s2 = ZP.S.get(o.key) || { a: 0, n: 0 }; s2.a += r; s2.n++; ZP.S.set(o.key, s2); }
    if (!ZS.A) ZS.A = [["15m", 900000, 1], ["1h", 3600000, 2], ["4h", 14400000, 3], ["1D", 86400000, 4]].map(([n, ms, w]) => ({ n, ms, w, B: agg(ms) }));
    for (const A of ZS.A) { if (A.n !== "1h" && A.n !== "4h") continue; if (T % A.ms !== 0) continue; let kk = -1; for (let j = A.B.length - 1; j >= 0; j--) if (A.B[j].t + A.ms <= T) { kk = j; break; } if (kk < 80) continue;
      const ck = `5|${A.n}|${A.B[kk].t}|${A.B.length > kk ? A.B[kk].c : 0}`, MC = (globalThis.__zsMC = globalThis.__zsMC || new Map()); let R = MC.get(ck); if (!R) { R = []; try { R = matchShapes(A.B.slice(Math.max(0, kk - 399), kk + 1), A.ms / 1000, { max: 8, minSim: 0.85 }); } catch (e) { } R = R.map(r => ({ id: r.id, name: r.name, dir: r.dir, done: r.done, k: r.k, K: r.K, zones: r.zones, rest: r.rest && r.rest.length ? [r.rest[0]] : [] })); MC.set(ck, R); }
      const px = A.B[kk].c;
      for (const r of R) { if (!(r.done || r.k >= r.K - 1)) continue; const d = r.dir, z = r.zones, e = (z.entry[0] + z.entry[1]) / 2, tp = z.tp[0], iv = z.inval;
        if (!(d * (tp - e) > 0.008 * e) || !(d * (e - iv) > 0)) continue; const id = `${r.id}|${A.n}`, key = id + "|" + Math.round(Math.log(e) / 0.004);
        if (ZP.seen.has(key)) continue; ZP.seen.add(key); ZP.P.push({ key: id, d, e, tp, iv, j: k + 1, j0: k + 1 }); ZP.dbg.det++;
        const st = ZP.S.get(id); if (!st || st.n < (V.zs5N ?? 10) || (st.a + 1) / (st.n + 2) < (V.zs5R ?? 0.6)) continue; ZP.dbg.gate++;
        if (V.zs5obs) { (ZP.live = ZP.live || []).push({ d, e, tp, iv, until: T + 24 * 3600000, r: (st.a + 1) / (st.n + 2), nm: `${A.n} ${r.name}` }); continue; }
        if (!(d * (px - e) >= 0)) continue; ZP.dbg.front++;   // a belépő zóna az ár előtt (long: alatta) legyen
        if (V.zsPfree && trades.some(t => !t.zs5 && !t.ext && t.sub && t.state === "aktív" && t.open > 0 && t.filled >= Math.min(V.zsPfree, t.legs.length))) continue;
        if (!V.zsEv && zsMule(T)) { ZP.dbg.mule = (ZP.dbg.mule || 0) + 1; continue; } if (V.zs5I && ZS.lr && Math.sign(ZS.lr.sc) === -d && Math.abs(ZS.lr.sc) >= (V.zsTh ?? 0.1)) continue; if (trades.some(t => t.zs5 && t.dir === d && (t.state === "aktív" || t.state === "vár"))) { ZP.dbg.busy = (ZP.dbg.busy || 0) + 1; continue; }
        const t = openRk(d, b, e, V.zsSepP ? "P" : null, V.zsX ?? 1, `Minta ${d > 0 ? "long" : "short"} (${r.name})`, `${A.n} ${r.name} ${r.done ? "kész" : "képződő"} · tapasztalat ${st.a}/${st.n} · belépő ${f3(e)}, TP1 ${f3(tp)}`, a, "LIMIT", curLines);
        if (!t) { ZP.dbg.nullOpen = (ZP.dbg.nullOpen || 0) + 1; continue; } ZP.dbg.open++; if (!prep(t, b)) { t.state = "lejárt"; t.closeT = b.t; continue; } ZP.dbg.prep++; if (V.zsSub) { t.sub = V.zsSub; t.why += ` · a párnából (${V.zsSub})`; } t.zs5 = true; t.nyh = !!V.zs5Adj; t.limExp = T + (V.zs5H ?? 24) * 3600000; t.notBefore = T; setTp(t, tp, `a minta TP1-e (${r.name})`, b);
        if (z.dca) { const dm = (z.dca[0] + z.dca[1]) / 2; if (t.legs[1] && d * (e - dm) > 0.004 * e && d * (dm - t.legs[1].p) > 0) { t.legs[1].p = dm; t.legs[1].why = `DCA1 (a minta DCA-zónája ${f3(dm)})`; } } if (V.zsLeg) legFix(t, V.zsLeg); } } }
  // V.zs = 6 (Zsófi 15:26: „egy nagy idősík mintája egy kisebb idősík mintafüzére”): MINTAFÜZÉR. A nagy (4h/1D) minta következő pontja adja
  //  az irányt és a célt; a kisebb (15m/1h) idősík kész / egy pont híján kész mintája, amelyik UGYANEBBE az irányba mutat, adja a pontos belépőt
  //  (a saját belépő-zónája) és a DCA-t (a saját DCA-zónája; a nagy minta DCA-zónája a következő lábra). Kilépés: a nagy minta következő pontja
  //  (képződőnél a hátralévő út első pontja, késznél a TP1). Tapasztalat (vak): kulcs = nagy sablon + nagy idősík + kis idősík, mint a V.zs=5-nél.
  function zs6(T, b, a) { const h = Math.floor(T / 3600000) * 3600000 - 3600000, k = i1h.get(h); if (k == null) return;
    if (V.zs5I) ZS.lr = zlStep(T);
    for (let q = ZP.P.length - 1; q >= 0; q--) { const o = ZP.P[q]; let r = null;
      for (let j = o.j; j <= k; j++) { const x = b1h[j]; if (!o.in) { if (x.l <= o.e && o.e <= x.h) o.in = true; else if (j - o.j0 > 48) { r = -1; break; } else continue; }
        const tp = o.d > 0 ? x.h >= o.tp : x.l <= o.tp, iv = o.d > 0 ? x.l <= o.iv : x.h >= o.iv; if (tp && iv) { r = 0; break; } if (tp) { r = 1; break; } if (iv) { r = 0; break; } if (j - o.j0 > 168) { r = 0; break; } }
      if (r == null) { o.j = k + 1; continue; } ZP.P.splice(q, 1); if (r < 0) continue; const s2 = ZP.S.get(o.key) || { a: 0, n: 0 }; s2.a += r; s2.n++; ZP.S.set(o.key, s2); }
    if (!ZS.A) ZS.A = [["15m", 900000, 1], ["1h", 3600000, 2], ["4h", 14400000, 3], ["1D", 86400000, 4]].map(([n, ms, w]) => ({ n, ms, w, B: agg(ms) }));
    const RS = {}; for (const A of ZS.A) { let kk = -1; for (let j = A.B.length - 1; j >= 0; j--) if (A.B[j].t + A.ms <= T) { kk = j; break; } if (kk < 80) { RS[A.n] = { R: [], px: null }; continue; }
      const ck = `6|${A.n}|${A.B[kk].t}|${A.B[kk].c}`, MC = (globalThis.__zsMC = globalThis.__zsMC || new Map()); let R = MC.get(ck); if (!R) { R = []; try { R = matchShapes(A.B.slice(Math.max(0, kk - 399), kk + 1), A.ms / 1000, { max: 8, minSim: 0.82 }); } catch (e) { } R = R.map(r => ({ id: r.id, name: r.name, dir: r.dir, done: r.done, k: r.k, K: r.K, zones: r.zones, rest: r.rest && r.rest.length ? [r.rest[0]] : [] })); MC.set(ck, R); } RS[A.n] = { R, px: A.B[kk].c }; }
    const px = b1h[k].c;
    for (const [bn, sns] of [["4h", ["15m", "1h"]], ["1D", ["1h"]]]) for (const B0 of RS[bn].R) {
      const tgt = B0.done ? B0.zones.tp[0] : (B0.rest[0] || {}).p; if (!(tgt > 0)) continue; const dn = Math.sign(tgt - px); if (!dn || Math.abs(tgt / px - 1) < 0.01) continue;
      for (const sn of sns) for (const S0 of RS[sn].R) { if (!(S0.done || S0.k >= S0.K - 1) || S0.dir !== dn) continue; const z = S0.zones, e = (z.entry[0] + z.entry[1]) / 2, iv = Math.min(dn * z.inval, dn * (B0.zones.inval ?? z.inval)) * dn;
        if (!(dn * (px - e) >= 0) || !(dn * (tgt - e) > 0.01 * e) || !(dn * (e - iv) > 0)) continue;
        const id = `${B0.id}|${bn}>${sn}`, key = id + "|" + Math.round(Math.log(e) / 0.004) + "|" + Math.round(Math.log(tgt) / 0.004); if (ZP.seen.has(key)) continue; ZP.seen.add(key); ZP.P.push({ key: id, d: dn, e, tp: tgt, iv, j: k + 1, j0: k + 1 });
        const st = ZP.S.get(id); if (!st || st.n < (V.zs5N ?? 10) || (st.a + 1) / (st.n + 2) < (V.zs5R ?? 0.6)) continue;
        if ((V.zsPfree && trades.some(t => !t.zs5 && !t.ext && t.sub && t.state === "aktív" && t.open > 0 && t.filled >= Math.min(V.zsPfree, t.legs.length))) || (!V.zsEv && zsMule(T)) || (V.zs5I && ZS.lr && Math.sign(ZS.lr.sc) === -dn && Math.abs(ZS.lr.sc) >= (V.zsTh ?? 0.1)) || trades.some(t => t.zs5 && t.dir === dn && (t.state === "aktív" || t.state === "vár"))) continue;
        const t = openRk(dn, b, e, V.zsSepP ? "P" : null, V.zsX ?? 1, `Mintafüzér ${dn > 0 ? "long" : "short"}`, `${bn} ${B0.name} → ${sn} ${S0.name} · tapasztalat ${st.a}/${st.n} · belépő ${f3(e)}, cél ${f3(tgt)}`, a, "LIMIT", curLines);
        if (!t) continue; if (!prep(t, b)) { t.state = "lejárt"; t.closeT = b.t; continue; } if (V.zsSub) { t.sub = V.zsSub; t.why += ` · a párnából (${V.zsSub})`; } t.zs5 = true; t.nyh = !!V.zs5Adj; t.limExp = T + (V.zs5H ?? 24) * 3600000; t.notBefore = T; setTp(t, tgt, `a nagy minta (${bn} ${B0.name}) következő pontja`, b);
        const dz = [z.dca, B0.zones.dca].filter(Boolean).map(x => (x[0] + x[1]) / 2).filter(p => dn * (e - p) > 0.004 * e).sort((x, y) => dn * (y - x));
        for (let q2 = 1; q2 < t.legs.length && q2 <= dz.length; q2++) if (dn * (t.legs[q2 - 1].p - dz[q2 - 1]) > 0 && dn * (dz[q2 - 1] - t.legs[q2].p) > 0) { t.legs[q2].p = dz[q2 - 1]; t.legs[q2].why = `DCA${q2} (mintafüzér-zóna ${f3(dz[q2 - 1])})`; } if (V.zsLeg) legFix(t, V.zsLeg); } } }
  function zsMule(T) { for (const e of EVT) { if (e > T + 2 * 3600000) break; if (e >= T - 3600000) return true; }
    const h = Math.floor(T / 3600000) * 3600000 - 3600000, k = i1h.get(h); if (k == null || k < 25) return false; let s = 0; for (let j = k - 24; j < k; j++) s += b1h[j].h - b1h[j].l; return (b1h[k].h - b1h[k].l) >= 3 * s / 24; }
  function zsStep(i, b) { const T = b.t + 300000; if (T % 3600000 !== 0) return;
    // (élesítés 2026-12-19) a minta-tapasztalat a TELJES előzményen gyűlik (a kör csak az élő kezdés után nyílhat – openRk), a gyorsítótár miatt olcsón
    if ((V.zs === 5 || V.zs === 6) && cfg.startT && T < cfg.startT - 86400000) { if (V.zs === 5) zs5(T, b, atr[i] || 0); else { zs6(T, b, atr[i] || 0); if (V.zsNy) { const o = V.zs5obs; V.zs5obs = 1; zs5(T, b, atr[i] || 0); V.zs5obs = o; } } return; }
    if (cfg.startT && T < cfg.startT - 86400000) return;
    if (V.zsD) zsAdj(T, b); if (V.zs === 5) { zs5(T, b, atr[i] || 0); return; } if (V.zs === 6) { zs6(T, b, atr[i] || 0); if (V.zsNy) { const o = V.zs5obs; V.zs5obs = 1; zs5(T, b, atr[i] || 0); V.zs5obs = o; } return; } if (!V.zs && !V.zsL) return;
    if (!V.zs) { ZS.lr = zlStep(T); return; }
    const R = zsRead(T); if (!R) return; const a = atr[i] || 0;
    for (const t of trades) if (t.zs && t.state === "aktív" && t.open > 0) { const c = R.Z.filter(z => t.dir * (z.p - t.avg * (1 + t.dir * 0.005)) > 0).sort((x, y) => y.s - x.s)[0]; if (c && Math.abs(c.p - t.tp.p) > 1e-9) setTp(t, c.p, `átértelmezés: az új olvasat célja (${c.tfs} idősík)`, b); }
    if (V.zs === 4 || V.zsL) { const Lr = zlStep(T); ZS.lr = Lr; if (V.zs === 4) { R.d = Lr && Math.abs(Lr.sc) >= (V.zsTh ?? 0.1) ? Math.sign(Lr.sc) : 0; } }
    let xm = 1; if (V.zs === 3) { const t15 = zsTf("15m", T), t1 = zsTf("1h", T), t4 = zsTf("4h", T), tD = zsTf("1D", T), wy = zsWy(T);
      R.d = t1 && t1 === t4 && t4 === tD ? t1 : 0;
      // V.zsKif: ha a 4h+1D+1W is egy irányba mutat, az a mozgás vége (mérve: 37 %) – ekkor nincs új kör ebbe az irányba
      if (R.d && V.zsKif) { const ZW = ZS.W || (ZS.W = ({ n: "1W", ms: 7 * 86400000, w: 5, B: (() => { const o = []; for (const x of bars) { const k = x.t - (((x.t - 4 * 86400000) % (7 * 86400000)) + 7 * 86400000) % (7 * 86400000), g = o[o.length - 1]; if (!g || g.t !== k) o.push({ t: k, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v || 0 }); else { g.h = Math.max(g.h, x.h); g.l = Math.min(g.l, x.l); g.c = x.c; g.v += x.v || 0; } } return o; })() }));
        let k = -1; for (let j = ZW.B.length - 1; j >= 0; j--) if (ZW.B[j].t + ZW.ms <= T) { k = j; break; } let sw = 0; if (k >= 60) try { for (const r of matchShapes(ZW.B.slice(Math.max(0, k - 399), k + 1), ZW.ms / 1000, { max: 6, minSim: 0.8 })) if (r.done || r.k >= r.K - 1) sw += r.dir * r.sim; } catch (e) { }
        if (Math.sign(sw) === R.d) R.d = 0; } if (R.d && (wy === R.d || (t15 === R.d && wy === R.d))) xm = 1.5; }
    if (!R.d || zsMule(T)) return; const d = R.d, px = R.px; if (trades.some(t => t.zs && t.dir === d && (t.state === "aktív" || t.state === "vár"))) return;
    const med = R.Z.map(z => z.s).sort((x, y) => x - y)[Math.floor(R.Z.length / 2)] || 0;
    const back = R.Z.filter(z => d * (px - z.p) > 0.003 * px && z.s >= med).sort((x, y) => d * (y.p - x.p));   // az irány ellen, közelebbi előre
    const fwd = R.Z.filter(z => d * (z.p - px) > 0.01 * px).sort((x, y) => y.s - x.s);
    if (!back.length || !fwd.length) return; const e = back[0].p * (1 + d * 0.001), tp = fwd[0].p; if (!(d * (tp - e) > 0.01 * e)) return;
    const t = openRk(d, b, e, null, (V.zsX ?? 1) * xm, `Zsófi-olvasat ${d > 0 ? "long" : "short"}`, `irány ${d > 0 ? "fel" : "le"}, első szint ${f3(back[0].p)} (${back[0].tfs} idősík), cél ${f3(tp)} (${fwd[0].tfs} idősík)`, a, "LIMIT", curLines);
    if (!t) return; if (!prep(t, b)) { t.state = "lejárt"; t.closeT = b.t; return; } t.zs = true; t.limExp = T + 12 * 3600000; t.notBefore = T; setTp(t, tp, `az olvasat legerősebb célja (${fwd[0].tfs} idősík)`, b);
    const dz = back.slice(1).filter(z => d * (e - z.p) > 0.01 * e); for (let q = 1; q < t.legs.length && q <= dz.length; q++) { const z0 = dz.filter(z => d * (t.legs[q].p - z.p) >= 0)[0]; if (z0) dz[q - 1] = z0; else continue; if (d * (t.legs[q - 1].p - dz[q - 1].p) > 0) { t.legs[q].p = dz[q - 1].p * (1 + d * 0.001); t.legs[q].why = `DCA${q} (olvasat-szint ${f3(dz[q - 1].p)})`; } } }
  function nyhStep(i, b) { const T = b.t + 300000, a = atr[i] || 0; if (cfg.startT && T < cfg.startT - 86400000) return;
    // (v5.04, Zsófi 2026-12-20 08:02: „A saját nyílhegyet olyankor vesse el, ha claude kártyánk van. Akkor a kártya szerint kereskedünk.”)
    if (cardOnly(T)) return;   // a papírban csak az élő kezdés előtti naptól (gyorsabb)
    if (T % 900000 === 0) { const k15 = i15.get(T - 900000), h = Math.floor(T / 3600000) * 3600000 - 3600000, k1 = i1h.get(h), arrows = [];
      if (k15 != null && k15 >= 160 && (T % 3600000 === 0 || V.nyh === 2)) { try { arrows.push(...nyhArrows(bigShapes(b15.slice(k15 - 159, k15 + 1), 900, { look: 160, k: 2 }), "15m", T)); } catch (e) { } }
      if (k1 != null && k1 >= 240 && T % 14400000 === 0) { try { arrows.push(...nyhArrows(bigShapes(b1h.slice(k1 - 239, k1 + 1), 3600), "1h", T)); } catch (e) { } }
      // V.nyhRajz (Zsófi, 2026-12-18 – „A nyilak hegye körüli zóna az érdekes!” – „ott fordulhat az ár”): a rajzolt élő nyilak hegyénél is
      //  nyílhegy-belépő a nyíllal szemben – ugyanazzal a beállítással (a hegy előtt V.nyhF·ATR-rel, TP = a nyíl eleje); a limit addig él, amíg a nyíl
      //  (a hegy ideje + 24 óra); ha az ár a hegyét eléri, a nyíl elhal, de a már kint lévő limit a lejáratig marad
      if (V.nyhRajz && cfg.arrowsLive) for (const r of cfg.arrowsLive(T)) { const key = "rajz|" + r.id; if (NYH.seen.has(key)) continue; NYH.seen.add(key);
        arrows.push({ tf: "rajz", d: r.dir, o: r.o, tips: [r.tip], name: "rajzolt nyíl", t: r.k, rajz: true, exp: r.exp }); }
      // MÉRÉS (2026-12-19, csak /tmp/nl – Zsófi 09:43/09:47: „Az előző mozdulatot illesztem oda” – „egy ellenmozgás nélkül megtett ártáv”):
      //  V.nyhElozo – a kitörés előtti utolsó, a kitörés irányába tartó 1h szakasz (megerősített 1h alj → csúcs, felfelé; tükrözve lefelé) hossza
      //  plusz nyílként a kitörési ponttól
      if (V.nyhElozo) { const P = pvPrep(); for (const A of arrows) { if (A.rajz) continue; const X = (A.d > 0 ? P.hi : P.lo).filter(x => x.k <= T && x.t < A.t), Y = (A.d > 0 ? P.lo : P.hi);
          const z = X[X.length - 1]; if (!z) continue; const w = Y.filter(x => x.t < z.t && x.k <= T).pop(); if (!w) continue; const Lg = Math.abs(z.p - w.p);
          if (Lg > 0) { A.tips = [...A.tips, A.o + A.d * Lg].sort((x, y) => A.d * (x - y)); A.elozo = Lg; } } }
      for (const A of arrows) {
        if (V.depS && (V.depS.dl || V.mnt)) for (const tp of A.tips.slice(0, 3)) RSC.tips.push({ d: A.d, e: tp - A.d * (V.nyhF ?? 0.15) * a, t: T, exp: T + (V.nyhH ?? 12) * 3600000 });
        // a futó, A irányú nyílhegy-kör TP-je a következő nyíl (ennek a kitörésnek a V.nyhK. hegye)
        if (!A.rajz) for (const t of trades) if (t.nyh && t.dir === A.d && t.state === "aktív" && t.open > 0) { const p = A.tips[(V.nyhK ?? 2) - 1] ?? A.tips[A.tips.length - 1]; if (A.d * (p - b.c) > 0.5 * a) setTp(t, p, `a következő nyíl: ${A.tf} ${A.name} kitörése, ${f3(p)}`, b); }
        if (nyhCool(T)) continue; const K = (V.nyhK ?? 2) - 1; let tip = A.tips[Math.min(K, A.tips.length - 1)], eOff = (V.nyhF ?? 0.15) * a, szw = "";
        // MÉRÉS (2026-12-19, csak /tmp/nl – Zsófi 10:24/10:26: „Sok helyen a rés, az ob alja adja meg a pontos tpt” – „amit egy korábbi tömegakarat
        //  állít meg”): V.nyhSzint – a gépi hegy helyett a hegy környékén (a nyíl hosszának V.nyhSzB [0,7–1,2]-szerese) lévő MEGLÉVŐ szint:
        //  1h csúcs/alj (±6 gyertya, megerősítve), ki nem töltött 1h rés széle, előző napi csúcs/alj; 1 = a hegyhez legközelebbi, 2 = az első, amit az ár elér.
        //  A limit a szint ELÉ kerül V.nyhSzO [0,1 %]-kal (eladás kicsit alatta, vétel kicsit fölötte)
        if (V.nyhSzint && !A.rajz) { const S = nyhSnap(T, A.d, A.o, tip); if (S) { tip = S.p; eOff = (V.nyhSzO ?? 0.001) * S.p; szw = ` · szint: ${S.w} ${f3(S.p)}`; } }
        // V.zsE = [min. idősík, sáv] (Zsófi 15:21: „pöpecre meg lehet találni az entryt … egy ilyen alapos olvasatban”): a gépi hegy helyett
        //  az olvasat erős zónája (≥ V.zsE[0] idősík mutat oda) a hegy ±V.zsE[1]-én belül, a legközelebbi; 0,1 %-kal elé. V.zsEreq: zóna nélkül nincs belépő.
        if (V.zsE && !A.rajz) { const hh = Math.floor(T / 3600000) * 3600000; if (ZS.rcH !== hh) { ZS.rcH = hh; ZS.rc = zsRead(hh); }
          const z = ZS.rc ? ZS.rc.Z.filter(z => z.tfs >= V.zsE[0] && Math.abs(z.p / tip - 1) <= V.zsE[1] && A.d * (z.p - b.c) > 0).sort((x, y) => Math.abs(x.p - tip) - Math.abs(y.p - tip))[0] : null;
          if (z) { tip = z.p; eOff = 0.001 * z.p; szw = ` · olvasat-zóna ${f3(z.p)} (${z.tfs} idősík)`; } else if (V.zsEreq) continue; }
        if (!(A.d * (tip - b.c) > 0)) continue;   // a hegy még előttünk legyen
        { const o = { dir: -A.d, e: tip - A.d * eOff, d1: A.tips[Math.min(K + 1, A.tips.length - 1)], d2: A.tips[A.tips.length - 1], tp: A.o, from: T, exp: A.rajz ? A.exp : T + (V.nyhH ?? 12) * 3600000, rajz: !!A.rajz, why: A.rajz ? `a rajzolt nyíl (${A.d > 0 ? "felfelé" : "lefelé"}, eleje ${f3(A.o)}) hegye ${f3(tip)} előtt` : `${A.tf} ${A.name} ${A.d > 0 ? "felfelé" : "lefelé"} tört (${f3(A.o)}) – a ${K + 1}. nyílhegy ${f3(tip)} előtt${szw}` };
          // (2026-12-17, Zsófi: „Ok” – a 22:30-as kör a stratégia 63,564-es limitje helyett piaci áron, 63,919-en töltött) V.nyhLim: a nyílhegy-belépő
          //  ELŐRE KITETT LIMITKÉNT jön létre (függő kör), így a robot a tőzsdére is kiteszi – ugyanott tölt, ahol a visszateszt számol vele.
          //  A feltételek (hűtés, futó nyílhegy-kör) a kitételkor számítanak; a limit a lejáratig (V.nyhH óra) él; a kitevő gyertyán még nem tölthet.
          if (!V.nyhLim) NYH.pend.push(o);
          else if (!trades.some(t => t.nyh && t.dir === o.dir && (t.state === "aktív" || t.state === "vár"))) {
            NYHCAP = true; const t = openRk(o.dir, b, o.e, null, V.nyhX ?? 1, `Nyílhegy ${o.dir > 0 ? "long" : "short"}`, o.why, a, "LIMIT", curLines); NYHCAP = false;
            if (t) { t.nyh = true; if (o.rajz) t.rajzNy = true; t.limExp = o.exp; t.notBefore = T; if (o.dir * (o.tp - o.e) > 0.3 * a) setTp(t, o.tp, `a nyíl eleje (kitörési pont) ${f3(o.tp)}`, b);
              if (t.legs[1] && o.dir * (o.e - o.d1) > 0.3 * a) { t.legs[1].p = o.d1; t.legs[1].why = `DCA1 (a következő nyílhegy ${f3(o.d1)})`; }
              if (t.legs[2] && o.dir * (t.legs[1].p - o.d2) > 0.3 * a) { t.legs[2].p = o.d2; t.legs[2].why = `DCA2 (a teljes magasság ${f3(o.d2)})`; } } } } } }
    for (let q = NYH.pend.length - 1; q >= 0; q--) { const o = NYH.pend[q]; if (T > o.exp) { NYH.pend.splice(q, 1); continue; }
      if (b.t < o.from) continue;   // a kitörést jelző gyertyán belül nem tölthet (előretekintés)
      if (!(o.dir > 0 ? b.l <= o.e : b.h >= o.e)) continue; NYH.pend.splice(q, 1);
      // mérés V.nyhPre (2026-12-17): a döntés és a méret az ELŐZŐ gyertya végén születik (ahogy egy előre kitett limitnél élesben) – csak a
      //  legközelebbi függő belépőnek van „kint” limitje; érintéskor feltétel nélkül tölt (a limit a tőzsdén van)
      if (V.nyhPre) { const t = o.preT; if (!t) continue; t.id = ++id; trades.push(t); logs.push({ key: t.wkey, idx: -2, t: b.t, fvg: null, placed: {}, miss: {}, log: [`${t.window} ${side(t.dir)} → ${t.sub} (előre kitett limit ${f3(o.e)})`] });
        fill(t, 0, b, MAKER); if (t.state !== "aktív") continue; t.nyh = true; if (o.dir * (o.tp - o.e) > 0.3 * a) setTp(t, o.tp, `a nyíl eleje (kitörési pont) ${f3(o.tp)}`, b);
        if (t.legs[1] && o.dir * (o.e - o.d1) > 0.3 * a) { t.legs[1].p = o.d1; t.legs[1].why = `DCA1 (a következő nyílhegy ${f3(o.d1)})`; }
        if (t.legs[2] && o.dir * (t.legs[1].p - o.d2) > 0.3 * a) { t.legs[2].p = o.d2; t.legs[2].why = `DCA2 (a teljes magasság ${f3(o.d2)})`; } continue; }
      if (nyhCool(T) || trades.some(t => t.nyh && t.dir === o.dir && (t.state === "aktív" || t.state === "vár"))) { if ((cfg.pendTest || V.pendTest) && globalThis.__pq && globalThis.__pq.has(o)) (globalThis.__pqr = globalThis.__pqr || []).push({ t: b.t, pred: globalThis.__pq.get(o), act: 0, g: 1 }); continue; }
      if (V.ret) { const R = retEv(T, o.dir, o.e, o.tp); if (R.n < V.ret) { (globalThis.__ret = globalThis.__ret || { no: 0, ok: 0 }).no++; continue; } (globalThis.__ret = globalThis.__ret || { no: 0, ok: 0 }).ok++; o.why += ` · visszatér: ${R.w.join(", ")}`; }
      // mérés V.nyhClose (2026-12-17): ahogy a robot MOST teszi – az érintő gyertya ZÁRÓÁRÁN, piaci áron (taker) lép be
      NYHCAP = true; const t = V.nyhClose ? openRk(o.dir, b, b.c, null, V.nyhX ?? 1, `Nyílhegy ${o.dir > 0 ? "long" : "short"}`, o.why, a, TAKER_, curLines) : openRk(o.dir, b, o.e, null, V.nyhX ?? 1, `Nyílhegy ${o.dir > 0 ? "long" : "short"}`, o.why, a, MAKER, curLines); NYHCAP = false;
      if ((cfg.pendTest || V.pendTest) && globalThis.__pq && globalThis.__pq.has(o)) (globalThis.__pqr = globalThis.__pqr || []).push({ t: b.t, pred: globalThis.__pq.get(o), act: t && t.fills[0] ? t.fills[0].qty : 0 });
      if (t) { t.nyh = true; if (o.dir * (o.tp - o.e) > 0.3 * a) setTp(t, o.tp, `a nyíl eleje (kitörési pont) ${f3(o.tp)}`, b);
        if (t.legs[1] && o.dir * (o.e - o.d1) > 0.3 * a) { t.legs[1].p = o.d1; t.legs[1].why = `DCA1 (a következő nyílhegy ${f3(o.d1)})`; }
        if (t.legs[2] && o.dir * (t.legs[1].p - o.d2) > 0.3 * a) { t.legs[2].p = o.d2; t.legs[2].why = `DCA2 (a teljes magasság ${f3(o.d2)})`; } } } }
  // (2026-12-17, Zsófi: „csak oldd meg ezt a hibát úgy, hogy közben ne menjen el a profit zöme … a megfelelő áron legyen az entry”) a stratégia FÜGGŐ
  //  nyílhegy-belépői (NYH.pend) az utolsó gyertyánál, előre kiszámolt mérettel – a robot ezeket limitként kiteszi a tőzsdére, így ott tölt, ahol a
  //  stratégia számol. A stratégia működése NEM változik (csak kiolvasás); a próbaméretezés mellékhatásait (sorszám, számla-forgás) visszaállítja.
  // cfg.pendTest / V.pendTest: mérés – minden gyertyánál kiírja (a méret pontosságának ellenőrzéséhez)
  // (2026-12-18) próba-kör mellékhatás nélkül (sorszám, számla-forgás, UT-sor, vétó-napló, shortzóna-gyorsítótár visszaáll) és egy előre eldöntött kör élesítése
  function dryRun(fn) { const sv = { id, rot, uq: UTQ.length, vl: (globalThis.__veto || []).length, sz: { ...SZ } }; let t = null;
    try { t = fn(); } finally { id = sv.id; rot = sv.rot; UTQ.length = sv.uq; if (globalThis.__veto) globalThis.__veto.length = sv.vl; for (const k of Object.keys(SZ)) delete SZ[k]; Object.assign(SZ, sv.sz); } return t; }
  // (2026-12-18, Zsófi: „De nem úgy volt, hogy csak nagyon indokolt helyzetben shortolunk?”) az előre kitett limit a töltéskori szűrőkön MÁR KITÉTELKOR
  //  átmegy (Elemzés kártya, rajzolt nyíl, célőr, ellenállás-távolság, RSI-szűrő, SHORTZÓNA), és a méretnagyítás (×V.lgB erős támasznál) is ekkor számol –
  //  a töltéskor ezek már nem futnak le újra (a jelző beállítva), így a stratégia és a tőzsdére kitett limit biztosan ugyanazt csinálja
  function prep(t, b) { if (!t) return null; const T = b.t + 300000, e = t.legs[0].p;
    // (átnézés 2026-12-18) ami a kitételkor már lezárt/blokkolt, vagy amit a töltés még külön (jelző nélkül) ellenőrizne, az NEM mehet ki előre –
    //  különben a tőzsde teljesítené, a stratégia elutasítaná (hamis töltés)
    if (t.zoneBlocked || t.state === "lejárt" || t.state === "lezárva") return null;
    if (V.lgBCap || V.mnt || V.onlyPat || V.circ) return null;
    if (V.shMin && t.dir < 0 && e < V.shMin) return null;
    if (V.elem && cfg.elemAct && !t.ext && t.sub && !t.card) { const C = cfg.elemAct(T); if (C && (t.dir === -C.dir || cardSzembe(t.dir, e, C) || (C.targets || []).filter(x => x > 0).some(x => C.dir * (e - x) >= -0.005 * x))) return null; } t.elDone = true;
    if ((V.tgtG || V.arw2) && !t.ext && t.sub && !t.msc && !t.card && !t.rajzNy) { if (V.tgtG && tgtNear(T, t.dir, e)) return null;
      if (V.arw2 && cfg.arrowAct) { const A = cfg.arrowAct(T); if (A && ((!V.arwCel && t.dir === -A.dir) || ((!V.arwCel || t.dir === A.dir) && A.dir * (e - A.tip) >= -0.005 * A.tip))) return null; } } t.tgDone = true;
    if (V.resD && !t.ext && t.sub) { const R = nearLevel(T, e, t.dir); if (R && Math.abs(R.p / e - 1) < V.resD && !(t.tp && t.dir * (R.p - t.tp.p) > 0)) return null; } t.resDone = true;
    if ((V.rsF || V.rsL) && !t.ext && t.sub) { const rs = rsAt(T); if ((V.rsF && t.dir < 0 && rs > V.rsF) || (V.rsL && t.dir > 0 && rs < -V.rsL)) return null; } t.rsDone = true;
    if (V.bst) return null;   // (a „párna-nagyítás” előre nem dönthető el – kikapcsolva élesben; ha bekapcsolnák, ez a belépő nem megy ki előre)
    if (V.shZ && t.dir < 0 && !t.ext && t.sub && !t.hegy) { const r = szShortOk(T, e); if (!r.ok) return null; t.why = (t.why || "") + ` · short engedve: ${r.why}`; }
    if (V.lgB && t.dir > 0 && !t.ext && t.sub && !t.hegy) { const Z = szZone(T, e); if (Z.L != null && e >= Z.L && e <= Z.L * 1.03) { for (const l of t.legs) l.units *= V.lgB; t.why = (t.why || "") + ` · erős támasz: méret × ${V.lgB}`; } }
    t.szDone = true; if (V.rgW || V.rgLog) { t.rgDone = true; t.rg = rgAt(b.t, t.dir); const w = V.rgW && V.rgW[`${t.window}|${t.rg}`]; if (w != null && w < 1) for (const l of t.legs) l.units *= w; }
    return t; }
  function commitPre(t, b, note) { t.id = ++id; trades.push(t); logs.push({ key: t.wkey, idx: -2, t: b.t, fvg: null, placed: {}, miss: {}, log: [`${t.window} ${side(t.dir)} → ${t.sub} (${note})`] }); fill(t, 0, b, MAKER); return t.state === "aktív"; }
  function nyhPendOut(i, b) { if (!(cfg.pendOut || V.nyhPre) || (i !== bars.length - 1 && !(cfg.pendTest || V.pendTest || V.nyhPre))) return; const T = b.t + 300000, a = atr[i] || 0; NYH.out = []; if (cardOnly(T)) return;   // Claude-kártya alatt nincs saját nyílhegy-limit
    for (const o of NYH.pend) { if (cfg.pendTest || V.pendTest) (globalThis.__pq = globalThis.__pq || new Map()).set(o, 0);   // mérés: a legutóbbi kiírás számít (0 = nem lenne kint limit)
      if (T > o.exp || !(o.dir > 0 ? b.c > o.e : b.c < o.e)) continue;
      // (2026-12-18, gyorsítás – Zsófi: „Most csináld.”) a múltbeli gyertyákon a próba-méretezés (dryRun) eredményét (o.preT) KIZÁRÓLAG az használja,
      //  ha a KÖVETKEZŐ gyertya eléri a limitet (töltés). Ha nem éri el, az eredmény sehol nem számít – ilyenkor nem számoljuk ki. A döntés így bitre
      //  ugyanaz (a próba mellékhatás nélküli), csak a felesleges számolás marad el; az utolsó (élő) gyertyán minden limit számol (a tőzsdére ez megy ki)
      if (i !== bars.length - 1 && !(cfg.pendTest || V.pendTest) && !(o.dir > 0 ? bars[i + 1].l <= o.e : bars[i + 1].h >= o.e)) continue;
      if (nyhCool(T) || trades.some(t => t.nyh && t.dir === o.dir && (t.state === "aktív" || t.state === "vár"))) continue;
      const t = dryRun(() => { NYHCAP = true; try { const t0 = openRk(o.dir, b, o.e, null, V.nyhX ?? 1, `Nyílhegy ${o.dir > 0 ? "long" : "short"}`, o.why, a, "DRY", curLines); if (t0 && o.rajz) t0.rajzNy = true; return prep(t0, b); } finally { NYHCAP = false; } });
      if (!t) continue; const u = (t.legs[0].units || 1) * t.unit;
      if ((cfg.pendTest || V.pendTest)) (globalThis.__pq = globalThis.__pq || new Map()).set(o, u);
      NYH.out.push({ dir: o.dir, px: o.e, qty: +u.toFixed(2), sub: t.sub, exp: o.exp, why: `Nyílhegy ${o.dir > 0 ? "long" : "short"} – függő limit: ${o.why}`, o, t }); }
    // csak a legközelebbi függő belépő irányonként (egyszerre egy nyílhegy-kör futhat irányonként – a mélyebb limit hamis töltés lenne)
    for (const d of [1, -1]) { const L = NYH.out.filter(x => x.dir === d).sort((x, y) => d * (y.px - x.px)); for (const x of L.slice(1)) x.drop = true; }
    for (const o of NYH.pend) o.preT = null; for (const x of NYH.out) if (!x.drop) x.o.preT = x.t;
    NYH.out = NYH.out.filter(x => !x.drop).map(({ o, t, drop, ...r }) => r); }
  let UTREF = false;
  // kísérlet V.mkF (Zsófi, 2026-12-15 – a visszajátszásban az 1h mintakép iránya egyezett a legtöbbször a nyilaival): nem nyílik kör a kész
  //  (vagy egy pont híján kész) 1h mintakép irányával szemben (hasonlóság ≥ V.mkS [0,85]); V.mkFx: helyette méretarány (pl. 0,5)
  const MKC = { k: -1, d: 0, nm: "" };
  function mkDir(T) { const h = Math.floor(T / 3600000) * 3600000 - 3600000, k1 = i1h.get(h); if (k1 == null || k1 < 120) return MKC;
    if (k1 !== MKC.k) { MKC.k = k1; MKC.d = 0; MKC.nm = "";
      try { const r = matchShapes(b1h.slice(Math.max(0, k1 - 399), k1 + 1), 3600, { minSim: V.mkS ?? 0.85, max: 3 }).filter(x => x.done || x.k >= x.K - 1)[0];
        if (r) { MKC.d = r.done ? r.dir : Math.sign((r.rest[r.rest.length - 1] || r.pts[r.pts.length - 1]).p - r.pts[r.pts.length - 1].p) || r.dir; MKC.nm = r.name; } } catch (e) { } }
    return MKC; }
  function utStep(i, b) {
    if (halted || V.noSB || sbDead) return; const T = b.t + 300000; if (T % 900000) return; utPath(T);
    const P = UTC.P; if (!P || !P.E || P.E.sc < (V.utSc ?? 6) || !P.E.next) return;
    let d = P.E.next; const ld = P.lead && P.lead.src === "áttörés" ? P.lead.d : 0;
    if (V.ut === 1 && ld && ld !== d) return; if (V.ut === 3) { if (!ld) return; d = ld; }
    if (trades.some(t => t.ut && t.dir === d && (t.state === "aktív" || t.state === "vár"))) return;
    const k15 = i15.get(T - 900000); if (k15 == null) return; const J = J15[k15], R = r15[k15], jj = V.utJ ?? 20, rr = V.utR ?? 35;
    if (!(d > 0 ? (J < jj || R < rr) : (J > 100 - jj || R > 100 - rr))) return;
    const a = atr[i] || 0; let hit = null;
    if (P.F) for (const l of P.F.lines) { const v = l.p2 + (l.p2 - l.p1) / Math.max(1, l.t2 - l.t1) * (T - l.t2);
      if (d > 0 ? (b.l <= v + 0.4 * a && b.c >= v - 0.1 * a) : (b.h >= v - 0.4 * a && b.c <= v + 0.1 * a)) { hit = v; break; } }
    if (hit == null && !V.utNoLine) return;
    const cfm = V.utNoConf ? "" : utConf(d, k15); if (!V.utNoConf && !cfm) return;
    const tgt = P.E.path.slice(1).map(q => q.p).find(p => d * (p - b.c) > a); if (tgt == null) return;
    const t = openRk(d, b, b.c, null, V.utX ?? 1, `Útvonal ${d > 0 ? "long" : "short"}`, `${P.E.type}${hit != null ? ` · vonal ${f3(hit)}` : ""} · 15m J ${J.toFixed(0)} / RSI ${R.toFixed(0)}`, a, TAKER_, curLines);
    if (t) { t.ut = true; setTp(t, tgt, `Elliott-útvonal cél ${f3(tgt)}`, b); if ((V.utStop ?? 1) && P.E.inval) t.utInv = P.E.inval.p; if (V.utNoDca) t.legs.forEach((l, k) => { if (k) l.units = 0; }); if (cfm) t.why += ` · ${cfm}`; } }
  function xStep(i, b) { const L = XEV.get(b.t + 300000); if (!L || halted || V.noSB || sbDead) return;
    for (const o of L) { const t = openRk(o.d, b, b.c, null, 1, o.k === "cup" ? `Csésze ${/perem/.test(o.why) ? "perem" : "fül"} ${o.d > 0 ? "long" : "short"}` : "Rés-érintés DCA", o.why, o.a, TAKER_, curLines);
      if (t && o.k === "cup" && o.d * (o.tgt - b.c) >= 0.5 * o.a) setTp(t, o.tgt, `mintacél (${o.why})`, b); } }
  function peStep(i, b) { if (cfg.startT && b.t < cfg.startT) return;   // JAVÍTVA 2026-12-11: a kezdés előtti minta-/Wyckoff-jel nem nyit kört (Élő nézetben egy 05.22-i kör jelent meg)
    const T = b.t + 300000, L = PEi.get(T); if (!L || halted || V.noSB || sbDead) return;
    for (const o of L) { const dir = o.d; if ((o.win === "Mintakereskedés" || (o.win === "Wyckoff-kereskedés" && V.wyTrCo)) && !coOk(dir, T)) continue; let sub = null; for (let z = 0; z < cfg.sbAccs.length; z++) { const a2 = cfg.sbAccs[(rot + z) % cfg.sbAccs.length]; if (liveSub(a2, dir, o.win === "Mintakereskedés") < SLN) { sub = a2; rot = (rot + z + 1) % cfg.sbAccs.length; break; } }
      if (!sub) continue; const e = b.c, legs = [{ p: e, why: `minta-belépő (${o.why})`, units: U0 }];
      // MÉRÉS (2026-12-18, csak /tmp/nl) V.ptLad: a Mintakereskedés létrája olyan, mint a Minta + résé – DCA1 a minta érvénytelenítési szintjén,
      //  majd +4 % és +8 %, egységek 1-1-2-4; a golden pocket nem helyezi át (gpPlaced)
      const PTL = V.ptLad && o.win === "Mintakereskedés" && o.ps != null && dir * (e - o.ps) > 0;
      if (PTL) { const S = dir > 0 ? Math.min(o.ps, e * 0.99) : Math.max(o.ps, e * 1.01); legs[0].units = 1;
        legs.push({ p: S, why: "DCA1 (a minta érvénytelenítési szintje)", units: 1 }, { p: S * (1 - dir * 0.04), why: "DCA2 (+4 %)", units: 2 }, { p: S * (1 - dir * 0.08), why: "DCA3 (+8 %)", units: 4 }); }
      else { for (let q = 1; q < 4; q++) { const prev = legs[q - 1].p, st = stepD(prev, 4); legs.push({ p: prev - dir * st, why: `DCA${q}`, units: LU[q] }); }
      if (V.dynL) dynLegs(dir, legs); }   // Zsófi mély, fix helyű létrája (2026-12-07)
      const worst = legs[3].p - dir * stepD(legs[3].p, 4), wl = legs.reduce((y, l) => y + l.units * dir * (l.p - worst), 0), eq2 = sizeEq(sub, T);
      const cap = 10 * eq2 / legs.reduce((y, l) => y + l.units * l.p, 0), uFull = Math.min((RISK ?? 0.25) * eq2 / wl * (o.big ? V.bigX ?? 1 : 1), cap), unit = Math.floor(Math.min(uFull, crashCapUnit(sub, dir, legs, e, eq2)) * 10) / 10;
      if (!(unit > 0) || unit < MINF * uFull / (o.big ? V.bigX ?? 1 : 1)) continue;
      // MÉRÉS V.ptTop: a Mintakereskedés long a 30 napos sáv felső 5 %-ában (short: alsó 5 %) fél mérettel
      let unitT = unit; if (V.ptTop && o.win === "Mintakereskedés") { let H = -Infinity, Lo = Infinity; for (let q = Math.max(0, i - 8639); q <= i; q++) { H = Math.max(H, bars[q].h); Lo = Math.min(Lo, bars[q].l); }
        const ps = H > Lo ? (e - Lo) / (H - Lo) : 0.5; if (dir > 0 ? ps >= 0.95 : ps <= 0.05) unitT = Math.floor(unit * 0.5 * 10) / 10; if (!(unitT > 0)) continue; }
      if (V.patTrFull && (o.win === "Mintakereskedés" || o.win === "Wyckoff-kereskedés") && unit < Math.floor(uFull / (o.big ? V.bigX ?? 1 : 1) * 10) / 10 - 1e-9) continue;   // (Zsófi, 2026-12-10) csak ha teljes lábbal van rá keret
      if (o.stop != null && !(dir * (e - o.stop) > 0)) continue;   // a stop már a rossz oldalon: a minta érvénytelen
      let tp = dir * (o.tgt - e) >= 0.5 * o.a ? o.tgt : e * (1 + dir * 0.03), tpWhy = `minta célja (${o.why})`, ptp = null;
      if (o.big && o.dgs && o.dgs.length) { const K = Math.min(o.dgs.length, V.bigK ?? 2) - 1; tp = e + dir * o.dgs[K]; tpWhy = `minta átló TP${K + 1} (${f3(o.dgs[K])}; ${o.why})`;
        if (V.bigS && K > 0) ptp = { p: e + dir * o.dgs[0], share: V.bigS, why: `rész-TP (minta átló TP1, ${f3(o.dgs[0])})` }; }
      const t = { id: ++id, acc: "SB", sub, rk: true, pe: true, dir, legs, unit: unitT, ptl: PTL, gpPlaced: PTL || undefined, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: b.t, window: o.win || "Minta-belépő", ptConf: o.conf, ptTf: o.tf,
        wkey: "pe" + T + dir, fvg: null, target: null, L: null, atr: o.a, fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [], noTp1: true, why: o.why };
      if (o.stop != null) { t.ptStop = o.stop; t.swgN = 1; t.why += ` · stop ${f3(o.stop)} (DCA nélkül)`; }
      setTp(t, tp, tpWhy, b); if (ptp) t.ptp = ptp;
      // V.bigHold (2026-12-14): a nagy minta köre a minta céljáig fut – a TP rögzített (DCA után sem a legközelebbi vonalra kerül), a KDJ-csoport
      //  gyors kilépései (fordulógyertya, KDJ-TP, reverse) nem vonatkoznak rá; V.bigHold = 2: pozitív stop sincs
      if (o.big && V.bigHold) { t.bigH = true; t.fixTp = true; } trades.push(htfAdj(t, b)); fill(t, 0, b, TAKER_); } }
  function coOk(dir, T) { if (!V.patTrCo) return true; const fx = fltAt(T), M = String(V.patTrCo); if (!fx) return false;
    if (M !== "mtf" && isFinite(fx.rs) && dir * fx.rs < (V.patTrRs ?? 1)) return false;
    if (M !== "rs" && dir * fx.mtf < (V.patTrMtf ?? 2)) return false; return true; }
  // kézi körzárás (Robot fül, PIN – 2026-12-10): a kérés utáni első lezárt gyertya záróárán, piaci díjjal
  const MCU = new Set();   // részzárás (m.q HYPE): egy kérés csak egyszer könyvelhető
  function mcStep(i, b) { const T = b.t + 300000;
    for (const m of cfg.manualClose) { if (!(T > m.T) || T - m.T > 900000) continue;
      if (m.q > 0) { const k = m.T + "|" + m.t0 + "|" + m.dir; if (MCU.has(k)) continue; MCU.add(k); for (const t of trades) if (t.state === "aktív" && t.open > 0 && t.dir === m.dir && t.fills && t.fills[0] && t.fills[0].t === m.t0) closePart(t, m.q < t.open - 0.05 ? m.q : t.open, m.p > 0 ? +m.p : b.c, b, m.p > 0 ? "részzárás limiten (Robot fül, PIN)" : "kézi részzárás (Robot fül, PIN)", m.p > 0 ? MAKER : TAKER_); continue; }
      for (const t of trades) if (t.state === "aktív" && t.open > 0 && t.dir === m.dir && t.fills && t.fills[0] && t.fills[0].t === m.t0) m.p > 0 ? closePart(t, t.open, +m.p, b, "Elemzés: TP (Robot fülről átállítva, a gyertya közben teljesült)", MAKER) : closePart(t, t.open, b.c, b, "kézi zárás (Robot fül, PIN)", TAKER_); } }
  // (v5.27, Zsófi 2026-12-24 18:39: „68.55 a short tpje” · 18:40 „Aztboldd meg te.”) TP átállítása a Robot fülről (PIN): cfg.manualTp = [{ t0, dir, p, T }] – a kérés utáni első lezárt
  //  gyertyától a kártyás kör TOVÁBBI TP-je egyetlen szint, az egész maradékra. A DCA-khoz nem nyúl; egy későbbi kártya-módosítás felülírja. Mínuszban lévő szint kimarad
  const MTPU = new Set();
  function mtStep(i, b) { const T = b.t + 300000;
    for (const m of cfg.manualTp) { const k = m.T + "|" + m.t0 + "|" + m.dir; if (!(T > m.T) || MTPU.has(k)) continue; MTPU.add(k);
      for (const t of trades) if (t.card && !t.lanc && t.state === "aktív" && t.open > 0 && t.dir === m.dir && t.fills && t.fills[0] && t.fills[0].t === m.t0 && t.dir * (m.p - t.avg) > 0) {   // (v5.29) a nyereségességet (valódi díjjal, a valódi átlagárhoz is) a gomb ellenőrzi; itt eddig a mérések óvatosabb, 0,36 %-os díjküszöbe állt, ezért maradt ki a 68,88 (2026-12-24 18:57)

        t.cTpHit = (t.cTpHit || []).concat((t.cTps || []).slice(0, t.cTpI).map(z => z.p0 || z.p)); t.cTps = [{ p: +m.p, pct: 100 }]; t.cTpI = 0; cardTpNow(t); wlog(t, `TP átállítva a Robot fülről (PIN): ${f3(+m.p)}, az egész maradék`); } } }
  function pxStep(i, b) { const L = PXi.get(b.t + 300000); if (!L) return;
    for (const o of L) if (coOk(o.d, b.t + 300000)) for (const t of trades) { if (!t.rk || t.state !== "aktív" || !(t.open > 0) || t.dir !== o.d || !t.tp || t.splitDone || t.tp1Hit) continue;
      if (o.d * (o.tgt - t.tp.p) > 0 && o.d * (o.tgt - b.c) > 0) { setTp(t, o.tgt, `minta célja – kitolva (${o.why})`, b); t.pxN = (t.pxN || 0) + 1; wlog(t, `${side(t.dir)} TP kitolva a minta céljáig → ${f3(o.tgt)} (${o.why})`); } } }
  const BNC = V.bounce ?? cfg.bounce, bAct = [];
  const idoSt = { month: -1, start: 0, pnl: 0, halt: false, run: 0, pause: 0, n: 0, list: [] };
  const allEq = t => [...new Set([...(cfg.sbAccs || []), IACC])].reduce((x, a) => x + base(a, t) + (realSub[a] || 0), 0);
  const ptPending = (t, d) => PT.filter(o => o.d === d && o.T <= t && o.endT > t && !o.cont);
  const wobAt = (t, d) => WOB.filter(o => o.bull === (d > 0) && o.from <= t && o.dead > t && (d > 0 ? o.delta > 0 : o.delta < 0)).map(o => o.poc);
  const crashPlace = (t, b) => {
    let prev = t.fills[t.fills.length - 1].p; const d = t.dir, obs = CD === "10" ? [] : wobAt(b.t, d); let n = t.filled;
    for (let k = t.filled; k < 4; k++) {
      const s10 = prev - d * 10, ob = obs.filter(p => d * (prev - p) > 0.5).sort((x, y) => d * (y - x))[0];
      let p = CD === "10" ? s10 : CD === "ob" ? ob : (ob != null && d * (ob - s10) > 0 ? ob : s10), why = CD === "10" || p === s10 ? "10 $ lépcső" : "1W volumetrikus OB POC";
      if (p == null || !(p > 0)) break; t.legs[k].p = p + d * 0.1; t.legs[k].why += ` → zuhanás: ${why}`; t.legs[k].crash = true; prev = p; n = k + 1;
    }
    t.cm = n; wlog(t, `${side(d)} zuhanás: ${n - t.filled} DCA-láb fix helyre (${CD})`);
  };
  let DYNH = null; const dynH = () => { if (DYNH) return DYNH; const a = []; for (const x of bars) { const k = x.t - x.t % 3600000, g = a[a.length - 1]; if (!g || g.t !== k) a.push({ t: k, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v || 0 }); else { g.h = Math.max(g.h, x.h); g.l = Math.min(g.l, x.l); g.c = x.c; g.v += x.v || 0; } }
    const mx = [], mn = []; let M = -Infinity, N = Infinity; for (const x of a) { M = Math.max(M, x.h); N = Math.min(N, x.l); mx.push(M); mn.push(N); }
    return DYNH = { a, ix: new Map(a.map((x, k) => [x.t, k])), r: rsi(a.map(x => x.c)), J: kdj(a).J, mx, mn }; };
  let DYNB = null; const dynBtc = T => { const B = cfg.btc1h || globalThis.szezsoBtc1h; if (!B || !B.length) return null; if (!DYNB) DYNB = new Map(B.map(x => [x.t, x.c]));
    const c0 = DYNB.get(T - 3600000); if (c0 == null) return null; let m = -Infinity; for (let q = 1; q <= 24; q++) { const x = DYNB.get(T - q * 3600000); if (x != null) m = Math.max(m, x); } return c0 / m - 1; };
  const crashCapLeg = (t, k) => { const l = t.legs[k], a = t.sub; if (!a || !l.crash) return;
    const P = l.p - t.dir * 10, room = eqAt(a, P) - mmAt(a, P), qmax = room / (10 + 0.01 * P), q = l.units * t.unit;
    if (q > qmax) { const nu = Math.max(0, qmax) / t.unit; wlog(t, `${side(t.dir)} DCA${k} méret ${f3(q)} → ${f3(Math.max(0, qmax))} (további 10 $-nál se fogyjon el a számla)`); l.units = nu; } };
  // kísérlet (V.hedge = a kísérő short mérete a long nyitott mennyiségének arányában, pl. 0.1; Zsófi, 2026-12-02):
  // minden long mellett a HACC (SB) számlán fut egy kis short. Ha az ár a long átlagárától HDROP $-t esik (a vonal előtt,
  // 0,1 $-ral), a long és a short egyszerre zár; ott nyílik egy háromszoros long (belépő = a lezárt long mérete, + egy dupla
  // DCA), akkora, hogy további HDROP $ esésnél se likvidálódjon. Egy TP: a két zárás vesztesége + HPLUS. Az SB számla ilyenkor
  // margin (a Fő/Al1 hiányát a szabad SB-tőke fedezi) – a likvidáció egy áron (gyertya alja ÉS teteje) számol minden pozíciót.
  const HG = V.hedge, HACC = V.hedgeAcc || cfg.safeAcc || "SB", HDROP = V.hedgeDrop ?? 20, HPLUS = V.hedgePlus ?? 0.1, HDCA = V.hedgeDca ?? 0.06;
  const hstat = { n: 0, rec: 0, recWin: 0, list: [] };
  const posOf = a => trades.filter(t => !t.ext && t.sub === a && t.state === "aktív" && t.open > 0);
  const eqAt = (a, P) => base(a, tNow) + (realSub[a] || 0) + posOf(a).reduce((x, t) => x + t.dir * (P - t.avg) * t.open, 0);
  const mmAt = (a, P) => posOf(a).reduce((x, t) => x + (V.mm ?? 0.01) * t.open * P, 0);
  const poolAccs = () => [...new Set([...(cfg.sbAccs || []), HACC])];
  const deficit = P => poolAccs().filter(x => x !== HACC).reduce((s2, x) => s2 + Math.max(0, mmAt(x, P) - eqAt(x, P)), 0);
  const poolBad = (a, P) => a === HACC ? eqAt(a, P) < mmAt(a, P) : (mmAt(a, P) > eqAt(a, P) && deficit(P) > Math.max(0, eqAt(HACC, P) - mmAt(HACC, P)));
  const subLiqCheck = (a, b) => {
    if (liqSeen.has(a + b.t)) return false; liqSeen.add(a + b.t);
    if (HG) {
      const eq0 = base(a, b.t) + (realSub[a] || 0), Ps = [b.l, b.h];
      for (const P of Ps) { const r = eq0 > 0 ? eqAt(a, P) / eq0 : 1; if (!minEq[a] || r < minEq[a].r) minEq[a] = { r, t: b.t, eq: eqAt(a, P), eq0 };
        if (a !== HACC) { const fr = eqAt(a, P) + eqAt(HACC, P), f0 = eq0 + base(HACC, b.t) + (realSub[HACC] || 0), k = "pool " + a + "+" + HACC; if (!minEq[k] || fr / f0 < minEq[k].r) minEq[k] = { r: fr / f0, t: b.t, eq: fr, eq0: f0 }; } }
      if (!posOf(a).length) return false;   // 2026-12-06 javítás: nyitott pozíció nélkül nincs mit likvidálni
      const P = Ps.find(x => poolBad(a, x)); if (P == null) return false;
      for (const t of posOf(a)) { closePart(t, t.open, P, b, `LIKVIDÁLVA (a ${a} számla tőkéje az SB-vel együtt is elfogyott)`, TAKER_); wlog(t, `${a} számla likvidálva`); }
      for (const t of trades) if (!t.ext && t.sub === a && t.state === "vár") { t.state = "lejárt"; t.closeT = b.t; }
      (liqs = liqs || []).push({ t: b.t, sub: a, eq: eqAt(a, P) });
      return true;
    }
    if (V.oneAcct) { const ts1 = trades.filter(t => !t.ext && t.sub && t.state === "aktív" && t.open > 0), w1 = t => t.dir > 0 ? b.l : b.h; if (!ts1.length) return false;
      const S1 = SUBS1(); let e0 = S1.reduce((x, s) => x + base(s, b.t) + (realSub[s] || 0), 0), e1 = e0 + ts1.reduce((x, t) => x + t.dir * (w1(t) - t.avg) * t.open, 0);
      // kísérlet V.depS (Zsófi, 2026-12-15 – tőketerv, „b” változat): a tartalék befizetését nem árszint, hanem a cross állapota indítja, mindkét irányban
      //  (beragadt long esésben, beragadt short emelkedésben): ha a gyertya legrosszabb árán a számla tőkéje a befizetett tőke V.depS.r-része alá esne,
      //  vagy a likvidációig a pozíció értékének V.depS.l-részénél kevesebb van hátra, megérkezik a következő adag (V.depS.amts sorrendben), egy gyertyán legfeljebb egy
      if (V.depS && DEP.lastT !== b.t && (DEP.k || 0) < V.depS.amts.length) { const W0 = S1.reduce((x, s) => x + (WD[s] || 0), 0), Bo = S1.reduce((x, s) => x + base(s, b.t), 0) + W0;
        const notl = Math.abs(ts1.reduce((x, t) => x + t.dir * t.open * w1(t), 0)),   // a likvidációig hátralévő út a NETTÓ pozíción mérve (a long és short egymást fedezi)
           mmv = ts1.reduce((x, t) => x + (V.mm ?? 0.01) * t.open * w1(t), 0);
        if (e1 < (V.depS.r ?? 0) * Bo || (notl > 0 && (e1 - mmv) / notl < (V.depS.l ?? 0))) { const pos = ts1.reduce((x, t) => x + t.dir * t.open, 0);
          const amt = depIn(b, pos >= 0 ? b.l : b.h, e1, pos, e1 < (V.depS.r ?? 0) * Bo ? "tőke" : "likvidáció közel"); e0 += amt; e1 += amt; } }
      const r1 = e0 > 0 ? e1 / e0 : 1;
      // kísérlet V.eqFloor1 (Zsófi, 2026-12-13 – „nem likvidálódhat semmi”, a krach-keret lyuka): a közös cross számla vészféke – ha a számla tőkéje
      //  a gyertyán a realizált tőke V.eqFloor1-részére esne, minden kör ott zárul piaci áron (+csúszás); így likvidáció nem lehet (valódi veszteség marad)
      //  V.eqFloorB: a fék szintje legalább az eredeti tőke (befizetések) V.eqFloorB-része (1 = az eredeti tőke nem fogyhat el)
      const F1 = V.eqFloor1, B0 = V.eqFloorB ? S1.reduce((x, s) => x + base(s, b.t) + (WD[s] || 0), 0) : 0, Lv = Math.max(F1 ? F1 * e0 : -Infinity, V.eqFloorB ? V.eqFloorB * B0 : -Infinity);
      if ((F1 || V.eqFloorB) && e1 <= Lv) { const N = ts1.reduce((x, t) => x + t.dir * t.open, 0), K = ts1.reduce((x, t) => x + t.dir * t.avg * t.open, 0);
        let P = Math.abs(N) > 1e-9 ? (Lv - e0 + K) / N : (N >= 0 ? b.l : b.h); P = Math.min(b.h, Math.max(b.l, P)); const slip = V.floorSlip ?? 0.003; P = N > 0 ? P * (1 - slip) : P * (1 + slip);
        const eF = e0 + ts1.reduce((x, t) => x + t.dir * (P - t.avg) * t.open, 0); if (!minEq["együtt"] || eF / e0 < minEq["együtt"].r) minEq["együtt"] = { r: eF / e0, t: b.t, eq: eF, eq0: e0 }; { const W = S1.reduce((x, s) => x + (WD[s] || 0), 0), Bo = S1.reduce((x, s) => x + base(s, b.t), 0) + W; if (Bo > 0 && (!minEq["eredeti tőkéhez"] || (eF + W) / Bo < minEq["eredeti tőkéhez"].r)) minEq["eredeti tőkéhez"] = { r: (eF + W) / Bo, t: b.t, eq: eF + W, eq0: Bo }; }
        for (const t of ts1) { closePart(t, t.open, P, b, `VÉSZFÉK: a közös számla tőkéje a ${Math.round(Lv / e0 * 100)} %-ra esett – minden kör zárva`, TAKER_); wlog(t, "közös számla vészfék"); }
        for (const t of trades) if (!t.ext && t.sub && t.state === "vár") { t.state = "lejárt"; t.closeT = b.t; }
        (floorHits = floorHits || []).push({ t: b.t, sub: "együtt", eq: eF, eq0: e0, px: P }); return true; }
      if (!minEq["együtt"] || r1 < minEq["együtt"].r) minEq["együtt"] = { r: r1, t: b.t, eq: e1, eq0: e0 };
      { const W = S1.reduce((x, s) => x + (WD[s] || 0), 0), Bo = S1.reduce((x, s) => x + base(s, b.t), 0) + W; if (Bo > 0 && (!minEq["eredeti tőkéhez"] || (e1 + W) / Bo < minEq["eredeti tőkéhez"].r)) minEq["eredeti tőkéhez"] = { r: (e1 + W) / Bo, t: b.t, eq: e1 + W, eq0: Bo }; }   // diagnosztika: a tőke az eredeti (befizetett) tőkéhez képest
      if (e1 > ts1.reduce((x, t) => x + (V.mm ?? 0.01) * t.open * w1(t), 0)) return false;
      for (const t of ts1) { closePart(t, t.open, w1(t), b, "LIKVIDÁLVA (a közös cross számla tőkéje elfogyott)", TAKER_); wlog(t, "közös számla likvidálva"); }
      for (const t of trades) if (!t.ext && t.sub && t.state === "vár") { t.state = "lejárt"; t.closeT = b.t; }
      (liqs = liqs || []).push({ t: b.t, sub: "együtt", eq: e1 }); return true; }
    const ts = trades.filter(t => !t.ext && t.sub === a && t.state === "aktív" && t.open > 0), w = t => t.dir > 0 ? b.l : b.h;
    if (!ts.length) return false;   // 2026-12-06 javítás: nyitott pozíció nélkül nincs mit likvidálni (a kiürült számla minden gyertyán újra „likvidált”)
    const eq0 = base(a, b.t) + (realSub[a] || 0), eq = eq0 + ts.reduce((x, t) => x + t.dir * (w(t) - t.avg) * t.open, 0);
    // diagnosztika: a számla legkisebb tőkéje a saját (realizált) tőkéjéhez képest, 5m gyertyán (a legrosszabb áron)
    const r = eq0 > 0 ? eq / eq0 : 1; if (!minEq[a] || r < minEq[a].r) minEq[a] = { r, t: b.t, eq, eq0 };
    // V.eqFloor (Zsófi, 2026-12-05: „nem likvidálódhat semmi”): számla-vészfék. Ha a számla tőkéje (a nyitott körökkel) a gyertyán
    //  a saját realizált tőkéje FLOOR-részére esne, a számla minden köre ott zárul piaci áron (a vészfék szintjén, +csúszás),
    //  a ki nem töltött lábak törlődnek – így a tőke legalább ennyi marad, likvidáció nem lehet. Ez valódi veszteség, de nem 100 %.
    const FLOOR = V.eqFloor ?? cfg.eqFloor;
    if (FLOOR && r <= FLOOR && ts.length) {
      const N = ts.reduce((x, t) => x + t.dir * t.open, 0), K = ts.reduce((x, t) => x + t.dir * t.avg * t.open, 0);
      let P = Math.abs(N) > 1e-9 ? (FLOOR * eq0 - eq0 + K) / N : (N >= 0 ? b.l : b.h);
      P = Math.min(b.h, Math.max(b.l, P)); const slip = V.floorSlip ?? 0.003; P = N > 0 ? P * (1 - slip) : P * (1 + slip);
      for (const t of ts) { closePart(t, t.open, P, b, `VÉSZFÉK: a ${a} számla tőkéje a ${Math.round(FLOOR * 100)} %-ra esett – minden kör zárva`, TAKER_); wlog(t, `${a} vészfék`); }
      for (const t of trades) if (!t.ext && t.sub === a && t.state === "vár") { t.state = "lejárt"; t.closeT = b.t; }
      (floorHits = floorHits || []).push({ t: b.t, sub: a, eq: eqAt(a, P), eq0, px: P });
      return true;
    }
    if (eq > ts.reduce((x, t) => x + (V.mm ?? 0.01) * t.open * w(t), 0)) return false;
    for (const t of ts) { closePart(t, t.open, w(t), b, `LIKVIDÁLVA (a ${a} számla tőkéje elfogyott)`, TAKER_); wlog(t, `${a} számla likvidálva`); }
    for (const t of trades) if (!t.ext && t.sub === a && t.state === "vár") { t.state = "lejárt"; t.closeT = b.t; }
    (liqs = liqs || []).push({ t: b.t, sub: a, eq });
    return true;
  };                    // az aktuális gyertya ideje (a nyílhegy-célokhoz)
  // v4.2: RSI-KDJ + alakzat körök az SB-rács számláin (15m RSI < 30 és J < 15 + egyirányú 1h chartminta; short fordítva)
  const RK = V.rsiK ?? cfg.rsiK, VDB = V.vdBoost ?? cfg.vdBoost ?? 1;
  const MINF = V.minFrac ?? cfg.minFrac ?? 0;   // ennél kisebb (a normál méret arányában) kör nem nyílik
  // a cél: a legközelebbi szint az átlagártól ≥ 0,3 $-ra (vastag vonal, ablak-nyitás/FVG, előző napi csúcs/alj, rajzolt vonal, nyílhegy)
  // OB-törzs határok (js/engine/obbb.js, 1h + 4h): a d irányú kör TP-jének útjában álló ellenirányú OB / BB törzs-széle
  let OBE = null;
  // V.wLad (Zsófi, 2026-12-10 – „W trade: TP1 a W közepe, TP2 a jobb felén az OB teteje, TP3 a jobb felén a legalsó pont (likviditássöprés)”):
  //  ha egy short RSI-KDJ-típusú kör egy 1h/4h W (dupla alj) kitörése után (legfeljebb 120 gyertyán belül) a W közepe FÖLÖTT nyílik, a TP-k lépcsőzetesek:
  //  1/3 a W közepén, 1/2 a maradékból a jobb oldali bikás OB törzs-tetején, a többi a jobb oldal legalján (mind 2 tickkel elé); TP1 után pozitív stop, DCA nincs
  let WL = null;
  function wLadder(T, e) { if (!WL) { WL = []; for (const [ms, nm] of [[3600000, "1h"], [14400000, "4h"]]) { const B = agg(ms); if (B.length < 60) continue; let sg = []; try { sg = patterns2(B, ms / 1000, Infinity, { flag2: V.flag2 }).sig; } catch (er) { sg = []; } const ob = obbbScan(B).ob;
        for (const x of sg) { if (x.dir !== 1 || !/^dupla alj/.test(x.name) || x.belepo !== "kitörés" || !x.lines || x.lines.length < 2) continue; const M = x.lines[0][3], L2 = x.lines[1][3], tH = x.lines[0][2];
          const o = ob.filter(q => q.dir > 0 && q.t >= tH && q.t <= x.t && q.top < M && q.top > L2).sort((p, q) => q.top - p.top)[0];
          WL.push({ t: x.t + ms, end: x.t + 120 * ms, M, L2, ob: o ? o.top : null, nm }); } } }
    const w = WL.filter(q => q.t <= T && T <= q.end && e > q.M && (!V.wLadMax || e <= q.M * (1 + V.wLadMax))).sort((p, q) => q.t - p.t)[0]; if (!w) return null;
    const L = [w.M + 2 * tick, ...(w.ob != null ? [w.ob + 2 * tick] : []), w.L2 + 2 * tick]; return { L, why: `W ${w.nm}` }; }
  function wApply(t, b) { if (!V.wLad || t.dir > 0) return; const w = wLadder(b.t + 300000, t.legs[0].p); if (!w) return; t.wl = w.L; t.wlI = 0; t.wlN = w.L.length; t.fixTp = true; setTp(t, w.L[0], `W-létra TP1 (${w.why}: a W közepe)`, b); }
  function obEdges(T, d) { if (!OBE) { OBE = []; for (const [ms, nm] of [[3600000, "1h"], [14400000, "4h"]]) { const B = agg(ms); if (B.length < 30) continue; const r = obbbScan(B);
      for (const o of r.ob) OBE.push({ o, ms, nm }); } }
    const out = []; for (const { o, ms, nm } of OBE) { const kn = o.known + ms; if (kn > T) continue; const fl = o.flip ? o.flip.t + ms : Infinity, dd = o.dead != null ? o.dead + ms : Infinity; if (dd <= T) continue;
      const res = fl <= T ? o.dir > 0 : o.dir < 0;   // ellenállás (long útjában): medvés OB, vagy letört bikás OB (BB/MB)
      if (d > 0 && res) out.push({ p: o.bot, why: `OB-törzs alja ${nm}${fl <= T ? " (" + o.flip.kind + ")" : ""}` });
      if (d < 0 && !res) out.push({ p: o.top, why: `OB-törzs teteje ${nm}${fl <= T ? " (" + o.flip.kind + ")" : ""}` }); }
    return out; }
  // V.gapTp segédje: a T-ben nyitott rések széle a TP útjában (short: bikás rés teteje, long: medvés rés alja)
  var GPEC;
  function gapEdges(T, d, spec) { const SP = String(spec ?? (V.gapTp === 1 ? "15m,1h" : V.gapTp)); GPEC = GPEC || {}; let GPE = GPEC[SP]; if (!GPE) { GPE = GPEC[SP] = []; const tfs = SP.split(","), MS = { "15m": 900000, "1h": 3600000, "4h": 14400000, "1D": 86400000 };
      for (const nm of tfs) { const ms = MS[nm]; if (!ms) continue; const B = agg(ms), AA = atrG(B), ev = [], end = new Map();
        // a computeGaps csak a még nyitottakat adja vissza – a már lezártak a „close” eseményekből jönnek
        const open = computeGaps(B, ms / 1000, AA, { ...GAP_DEFAULTS, max: 1e9 }, ev), all = new Set(open);
        for (const e of ev) if (e.k === "close") { end.set(e.g, B[e.i].t + ms); all.add(e.g); }
        for (const g of all) GPE.push({ bull: g.bull, top: g.top, bot: g.bot, from: B[g.i].t + ms, to: end.get(g) ?? Infinity, nm }); } }
    return GPE.filter(g => g.from <= T && g.to > T && g.bull === (d < 0)).map(g => ({ p: d < 0 ? g.top : g.bot, why: `${g.nm} ${d < 0 ? "pozitív" : "negatív"} rés ${d < 0 ? "fölött" : "alatt"}` })); }
  // kísérlet (Zsófi, 2026-12-11 – „a dupla rés tudott hatni … plusz ahol gyakorlatilag inverz a rés”): erős szintek = egybeeső rések.
  //  Források: nyitott rések (15m/1h/4h – ellenállás: medvés, támasz: bikás) és V.gapInv esetén az inverz rések (a testtel áttört rés a lezárás
  //  után 7 napig fordított szerepben). Egy szint akkor „dupla”, ha ±0,15 %-on belül legalább V.gapClN (alap 2) különböző forrás esik rá.
  var LVC;
  function lvlEdges(T, d) { if (!LVC) { LVC = []; const MS = { "15m": 900000, "1h": 3600000, "4h": 14400000 };
      for (const nm of ["15m", "1h", "4h"]) { const ms = MS[nm], B = agg(ms), AA = atrG(B), ev = [], end = new Map();
        const open = computeGaps(B, ms / 1000, AA, { ...GAP_DEFAULTS, max: 1e9 }, ev), all = new Set(open);
        for (const e of ev) if (e.k === "close") { end.set(e.g, B[e.i].t + ms); all.add(e.g); }
        for (const g of all) { const from = B[g.i].t + ms, to = end.get(g) ?? Infinity;
          LVC.push({ res: !g.bull, lo: g.bot, hi: g.top, from, to, src: nm + "-rés" });
          if (to < Infinity) LVC.push({ res: g.bull, lo: g.bot, hi: g.top, from: to, to: to + 7 * 86400000, src: nm + "-inv", inv: 1 }); } } }
    // d > 0 (long TP): ellenállás az ár fölött – a zóna alja; d < 0 (short TP): támasz – a zóna teteje
    return LVC.filter(z => z.from <= T && z.to > T && z.res === (d > 0) && (V.gapInv || !z.inv)).map(z => ({ p: d > 0 ? z.lo : z.hi, src: z.src })); }
  function strongLvls(T, d) { const L = lvlEdges(T, d), N = V.gapClN ?? 2, out = [];
    for (const a of L) { const near = L.filter(b => Math.abs(b.p - a.p) <= 0.0015 * a.p), srcs = new Set(near.map(b => b.src)); if (srcs.size >= N) out.push({ p: d > 0 ? Math.min(...near.map(b => b.p)) : Math.max(...near.map(b => b.p)), why: `dupla rés (${[...srcs].join(" + ")})` }); }
    return out; }
  // kísérlet V.cupTp (Zsófi, 2026-12-12 – „az éket is lehet take profitilag cupként értelmezni”; a cél a FÜL ALJÁTÓL + a csésze mélysége):
  //  csésze füllel a 15m/1h gyertyákon (V.cupTpTf, alap "15m,1h"); tükrözve fordított csésze (short cél). Bal perem H0 = pivot-csúcs (±3 gyertya),
  //  alj L, jobb perem Hr = pivot-csúcs; a csésze belseje H0 alatt marad, mélység = H0 − L ≥ 2 ATR, Hr ≥ L + 0,85 × mélység és ≤ H0 + 0,25 × mélység,
  //  az alj a szakasz középső 15–85 %-ában, hossz 8–200 gyertya. Fül: Hr utáni legmélyebb pont (nem mehet L + 0,2 × mélység alá);
  //  kitörés: záró ár Hr fölött (legfeljebb 120 gyertyán belül) → cél = fül alja + mélység (V.cupTpK "r": klasszikus, perem + mélység; "j": fül alja + a jobb perem mélysége);
  //  3 napig él, vagy amíg el nem érte az ár. V.cupTp: 1 = jelölt (ha közelebb van a választott TP-nél), 2 = kitolás (ha távolabb).
  var D1A; const d1Atr = T => { if (!D1A) { const B = agg(86400000), A = atrG(B); D1A = B.map((x, k) => [x.t + 86400000, A[k]]); }
    let lo = 0, hi = D1A.length - 1, r = 0; while (lo <= hi) { const m = (lo + hi) >> 1; if (D1A[m][0] <= T) { r = D1A[m][1]; lo = m + 1; } else hi = m - 1; } return r; };
  var CUPC;
  function cupTgts(T, d) { if (!CUPC) { CUPC = []; const MS = { "15m": 900000, "1h": 3600000, "4h": 14400000 };
      for (const nm of String(V.cupTpTf ?? "15m,1h").split(",")) { const ms = MS[nm]; if (!ms) continue; const B0 = agg(ms); if (B0.length > 0 && B0[B0.length - 1].t + ms > bars[bars.length - 1].t + 300000) B0.pop();
        const AA = atrG(B0), n = B0.length, K = 3;
        for (const s of [1, -1]) { const H = B0.map(x => s > 0 ? x.h : -x.l), Lo = B0.map(x => s > 0 ? x.l : -x.h), C = B0.map(x => s * x.c), piv = [];
          for (let i = K; i < n - K; i++) { let ok = true; for (let j = i - K; j <= i + K && ok; j++) if (j !== i && H[j] > H[i]) ok = false; if (ok) piv.push(i); }
          let lastR = -1;
          for (const r of piv) { if (r <= lastR) continue; let best = null;
            for (const h0 of piv) { if (h0 >= r - 8) break; if (r - h0 > 200) continue; let mx = -Infinity, lo = Infinity, li = -1;
              for (let j = h0 + 1; j < r; j++) { if (H[j] > mx) mx = H[j]; if (Lo[j] < lo) { lo = Lo[j]; li = j; } }
              const dep = H[h0] - lo; if (mx > H[h0] || !(dep >= 2 * (AA[r] || 0)) || dep <= 0) continue;
              if (H[r] < lo + 0.85 * dep || H[r] > H[h0] + 0.25 * dep) continue; const pos = (li - h0) / (r - h0); if (pos < 0.15 || pos > 0.85) continue;
              if (!best || dep > best.dep) best = { h0, lo, dep }; }
            if (!best) continue; let hl = Infinity;
            for (let j = r + 1; j < n && j <= r + 120; j++) { if (C[j] > H[r] && j >= r + K) { if (!(hl < Infinity)) break;
                const tg = V.cupTpK === "j" ? hl + H[r] - best.lo : hl + best.dep, cl = H[best.h0] + best.dep, from = B0[j].t + ms; let hit = Infinity;
                for (let q = j + 1; q < n; q++) if (H[q] >= tg) { hit = B0[q].t; break; }
                CUPC.push({ d: s, from, to: from + 3 * 86400000, hit, p: s * tg, pr: s * cl, why: `${nm} ${s > 0 ? "csésze" : "fordított csésze"} cél (fül ${f3(s * hl)} ${s > 0 ? "+" : "−"} mélység ${f3(tg - hl)})`, whyR: `${nm} ${s > 0 ? "csésze" : "fordított csésze"} klasszikus cél (perem ${f3(s * H[best.h0])} ${s > 0 ? "+" : "−"} ${f3(best.dep)})` }); lastR = j; break; }
              if (Lo[j] < hl) hl = Lo[j]; if (hl < best.lo + 0.2 * best.dep) break; } } } } }
    return CUPC.filter(z => z.d === d && z.from <= T && z.to > T && z.hit > T).map(z => V.cupTpK === "r" ? { p: z.pr, why: z.whyR } : { p: z.p, why: z.why }); }
  // kísérlet V.vpTp (Zsófi, 2026-12-12 – „az of helyeket jelöl, ahol nagyobb kereskedések vannak, voltaképpen azok is árcélok”): a gyertyák
  //  volumenéből számolt volumenprofil csúcsai (HVN) TP-jelöltként – óránként újraszámolva az utolsó V.vpDays (alap 7) nap lezárt 5m
  //  gyertyáiból; a gyertya volumene egyenletesen a csúcs–mély közötti 0,2 %-os sávokra osztva; csúcs = helyi maximum, legalább V.vpK
  //  (alap 1,5) × az átlagos sáv-volumen. (A valódi order flow szintek csak 2026-12-04 óta vannak – ez a közelítés a teljes múltra.)
  var VPC = {};
  // kísérlet V.avTp (2026-12-14, a módszer-keresésből – anchored VWAP): a legutóbbi V.avN [6] megerősített 4h csúcshoz/aljhoz (V.avDays [60] napon belül,
  //  2-2 gyertyás fraktál) horgonyzott VWAP (az azóta belépők átlagos bekerülési ára) mint TP-jelölt a többi kulcsszint mellett. Csak lezárt 5m gyertyák.
  let AVP = null, AVC = { h: -1, L: [] };
  let D1F = null;   // napi gyertyák a 4h-sokból (00:00 UTC-től), a V.trend "1d" kísérlethez
  function d1From4h() { if (D1F) return D1F; D1F = []; for (const x of cfg.bars4h || []) { const k = x.t - x.t % 86400000, g = D1F[D1F.length - 1];
      if (!g || g.t !== k) D1F.push({ t: k, o: x.o, h: x.h, l: x.l, c: x.c, n: 1 }); else { g.h = Math.max(g.h, x.h); g.l = Math.min(g.l, x.l); g.c = x.c; g.n++; } }
    D1F = D1F.filter(g => g.n === 6); return D1F; }
  let SQZ = null;
  function sqzEv() { if (SQZ) return SQZ; SQZ = new Map(); const tf = V.sqz === "1h" ? 3600000 : 14400000, B = tf === 3600000 ? (cfg.bars1h || []) : (cfg.bars4h || []), N = 20;
    const tr = B.map((x, k) => k ? Math.max(x.h - x.l, Math.abs(x.h - B[k - 1].c), Math.abs(x.l - B[k - 1].c)) : x.h - x.l); let run = 0;
    for (let k = N; k < B.length; k++) { let m = 0; for (let q = k - N + 1; q <= k; q++) m += B[q].c; m /= N; let sd = 0; for (let q = k - N + 1; q <= k; q++) sd += (B[q].c - m) ** 2; sd = Math.sqrt(sd / N);
      let e = B[k - N + 1].c; for (let q = k - N + 2; q <= k; q++) e += (B[q].c - e) * 2 / (N + 1); let a = 0; for (let q = k - N + 1; q <= k; q++) a += tr[q]; a /= N;
      const bu = m + 2 * sd, bl = m - 2 * sd, ku = e + (V.sqzK ?? 1.5) * a, kl = e - (V.sqzK ?? 1.5) * a, inK = bu < ku && bl > kl, c = B[k].c;
      if (inK) { run++; continue; }
      if (run >= (V.sqzN ?? 6) && (c > bu || c < bl)) { const d = c > bu ? 1 : -1; SQZ.set(B[k].t + tf, { d, why: `${V.sqz || "4h"} squeeze ${run} gyertya után, záró a Bollinger ${d > 0 ? "felső" : "alsó"} szalagja ${d > 0 ? "fölött" : "alatt"}` }); }
      run = 0; }
    return SQZ; }
  function avLvls(T) { const H = Math.floor(T / 3600000) * 3600000; if (AVC.h === H) return AVC.L;
    if (!AVP) { AVP = { pv: new Float64Array(bars.length + 1), v: new Float64Array(bars.length + 1) }; for (let k = 0; k < bars.length; k++) { const x = bars[k], v = x.v || 0, tp = (x.h + x.l + x.c) / 3; AVP.pv[k + 1] = AVP.pv[k] + tp * v; AVP.v[k + 1] = AVP.v[k] + v; } }
    const ix = t => { let lo = 0, hi = bars.length; while (lo < hi) { const m = (lo + hi) >> 1; if (bars[m].t < t) lo = m + 1; else hi = m; } return lo; };
    const H4 = cfg.bars4h || [], P = [], from = H - (V.avDays ?? 60) * 86400000;
    for (let j = H4.length - 3; j >= 2 && P.length < (V.avN ?? 6); j--) { const x = H4[j]; if (H4[j + 2].t + 14400000 > H) continue; if (x.t < from) break;
      const hi = x.h > H4[j - 1].h && x.h > H4[j - 2].h && x.h >= H4[j + 1].h && x.h >= H4[j + 2].h, lo = x.l < H4[j - 1].l && x.l < H4[j - 2].l && x.l <= H4[j + 1].l && x.l <= H4[j + 2].l;
      if (hi || lo) P.push({ t: x.t, k: hi ? "csúcs" : "alj" }); }
    const e = ix(H), L = [];
    for (const q of P) { const a = ix(q.t), dv = AVP.v[e] - AVP.v[a]; if (dv > 0) L.push({ p: (AVP.pv[e] - AVP.pv[a]) / dv, why: `anchored VWAP (4h ${q.k}, ${new Date(q.t).toISOString().slice(5, 13).replace("T", " ")})` }); }
    AVC = { h: H, L }; return L; }
  function vpLvls(T) { const H = Math.floor(T / 3600000) * 3600000; if (VPC.h === H) return VPC.L; const from = H - (V.vpDays ?? 7) * 86400000;
    let lo = 0, hi = bars.length; while (lo < hi) { const m = (lo + hi) >> 1; if (bars[m].t < from) lo = m + 1; else hi = m; }
    const ref = bars[Math.min(lo, bars.length - 1)].c, W = ref * 0.002, M = new Map(); let tot = 0;
    for (let k = lo; k < bars.length && bars[k].t + 300000 <= H; k++) { const x = bars[k], v = x.v || 0; if (!(v > 0)) continue;
      const a = Math.floor(x.l / W), z = Math.floor(x.h / W), n = z - a + 1; for (let q = a; q <= z; q++) M.set(q, (M.get(q) || 0) + v / n); tot += v; }
    const avg = M.size ? tot / M.size : 0, L = [];
    for (const [q, v] of M) if (v >= (V.vpK ?? 1.5) * avg && v >= (M.get(q - 1) || 0) && v >= (M.get(q + 1) || 0)) L.push({ p: (q + 0.5) * W, why: `volumenprofil-csúcs (${V.vpDays ?? 7} nap)` });
    VPC = { h: H, L }; return L; }
  // kísérlet (Zsófi, 2026-12-14 – „a mai tp1ünk illogikusan közel volt a belépőárhoz”): a CME-rés körök TP-minimuma a fix 0,3 $ helyett
  //  V.cmeTpMin (az ár része, pl. 0.01) vagy V.cmeTpAtr (× ATR); V.cmeTp2: a második legközelebbi jelölt (ha van). Csak a „CME gap” körökre.
  const cmeOpt = (win, avg, atrv) => !/^CME gap/.test(win || "") ? null : { mn: Math.max(FL(0.3, avg), V.cmeTpMin ? V.cmeTpMin * avg : 0, V.cmeTpAtr ? V.cmeTpAtr * (atrv || 0) : 0), skip: V.cmeTp2 ? 1 : 0 };
  const rkTp = (d, avg, lines, t, opt) => { const MN = opt && opt.mn != null ? opt.mn : FL(0.3, avg);
    const c = lines.filter(g => g.n >= (V.egyMin ?? 5)).map(g => ({ p: g.p, why: `EGYEZÉS ${g.n}` }));   // V.egyMin (2026-12-14): az egyezés-pontszám küszöbe (alap 5)
    for (const src of [lv, lvPrev]) for (const [k, v] of Object.entries(src)) { if (!v) continue; c.push({ p: v.open, why: k }); if (v.fvg) for (const p of v.fvg) c.push({ p, why: k + " FVG" }); }
    const z = cfg.dailyAt ? cfg.dailyAt(t) : null; if (z && z.h != null) c.push({ p: z.h, why: "PDH" }, { p: z.l, why: "PDL" });
    if (cfg.userLines) for (const x of cfg.userLines(t)) c.push({ p: x.p, why: "rajzolt vonal" });
    if (cfg.arrowTips) for (const x of cfg.arrowTips(t)) c.push(x);
    if (V.obTp) for (const q of obEdges(t, d)) c.push(q);
    if (V.vpTp) for (const q of vpLvls(t)) c.push(q);
    if (V.avTp) for (const q of avLvls(t)) c.push(q);
    if (V.vsrTp) for (const q of vsrLvls(t)) c.push(q);
    if (V.cisdTp) for (const q of cisdLvls(t, d)) c.push(q);
    if (V.liqTp) for (const q of liqLvls(t, d)) c.push({ p: q.p * (1 - d * (V.liqElo ?? 0.002)), why: q.why + " (elé)" });
    // kísérlet V.pwTp (2026-12-14, a Liquidity Magnets ötletéből): az előző naptári hét (hétfő 00:00 UTC-től) csúcsa és alja mint TP-jelölt
    if (V.pwTp) { const w0 = Math.floor((t - 4 * 86400000) / 604800000) * 604800000 + 4 * 86400000, H1 = cfg.bars1h || []; let hh = -Infinity, ll = Infinity;
      for (let q = H1.length - 1; q >= 0; q--) { const x = H1[q]; if (x.t >= w0) continue; if (x.t < w0 - 604800000) break; hh = Math.max(hh, x.h); ll = Math.min(ll, x.l); }
      if (hh > ll) c.push({ p: hh, why: "előző heti csúcs (PWH)" }, { p: ll, why: "előző heti alj (PWL)" }); }
    // kísérlet V.tpUntouch (2026-12-14, a Liquidity Magnets ötletéből – a szint életciklusa): csak olyan szint lehet TP, amelyet az ár az utolsó
    //  V.tpUntouch órában (lezárt 1h gyertyák) nem érintett – a már tesztelt szint elhasznált likviditás
    if (V.tpUntouch) { const H1 = cfg.bars1h || [], from = t - V.tpUntouch * 3600000; let hh = -Infinity, ll = Infinity;
      for (let q = H1.length - 1; q >= 0; q--) { const x = H1[q]; if (x.t + 3600000 > t) continue; if (x.t < from) break; hh = Math.max(hh, x.h); ll = Math.min(ll, x.l); }
      if (hh > ll) for (let q = c.length - 1; q >= 0; q--) if (c[q].p <= hh && c[q].p >= ll) c.splice(q, 1); }   // (Zsófi, 2026-12-10) OB-törzs határ mint TP (kicsit elé – a −2 tick lent)
    const cs0 = c.filter(q => d * (q.p - avg) >= MN).sort((p, q) => d * (p.p - q.p)); let x = (opt && opt.skip ? cs0[opt.skip] : null) || cs0[0];
    // kísérlet V.gapTp (Zsófi, 2026-12-11 – „a pozitív rés visszalökdösi az árat … TP szempontjából ilyenkor a pozitív feletti az okos”): ha az átlagár és a
    //  választott TP között nyitott, ellentétes rés van (shortnál bikás rés = támasz, longnál medvés = ellenállás) a V.gapTp idősíkjain, a TP a rés
    //  közelebbi széle ELÉ kerül (short: a rés teteje fölé, long: az alja alá, 2 tickkel) – feltéve, hogy az is legalább 0,3 $-ra van az átlagártól
    if (V.gapClTp && x) { const g = strongLvls(t, d).filter(e => d * (e.p - avg) >= MN && d * (x.p - e.p) > 0).sort((p, q) => d * (p.p - q.p))[0]; if (g) x = g; }
    if (V.gapTp && x) { const g = gapEdges(t, d).filter(e => d * (e.p - avg) >= MN && d * (x.p - e.p) > 0).sort((p, q) => d * (p.p - q.p))[0];
      if (g) x = g; }
    if (V.cupTp) { const cs = cupTgts(t, d).filter(e => d * (e.p - avg) >= MN);
      if (V.cupTp === 1) { const g = cs.filter(e => !x || d * (x.p - e.p) > 0).sort((p, q) => d * (p.p - q.p))[0]; if (g) x = g; }
      else { const g = cs.filter(e => !x || d * (e.p - x.p) > 0).sort((p, q) => d * (q.p - p.p))[0]; if (g) x = g; } }
    return x ?{ p: x.p - d * 2 * tick, why: `${x.why}${opt && opt.mn != null && opt.mn > FL(0.3, avg) + 1e-9 ? ` (a legközelebbi ≥ ${f3(opt.mn)} $-ra${opt.skip ? ", a 2. jelölt" : ""})` : " (a legközelebbi ≥ 0,3 $-ra)"}` } : { p: avg + d * FL(1.5, avg), why: "átlagár ± 1,5 $" };
  };
  // V.patTrSep (2026-12-10, Zsófi: „mérd meg”): a Mintakereskedés körei nem foglalnak helyet a többi kör elől (külön darabszám-keret;
  //  a krach-keret / méretezés változatlanul MINDEN kört számol)
  const liveSub = (a, d, pt) => trades.filter(t => !t.ext && !t.hg && !t.ido && !t.hegy && t.sub === a && t.dir === d && (t.state === "vár" || t.state === "aktív") && (!V.patTrSep || (t.window === "Mintakereskedés") === !!pt)).length;
  // a „biztos” kereskedés célja: a legközelebbi vastag egyezésvonal / ablak-nyitás / ablak-FVG széle az átlagártól legalább 1 $-ra
  const safeTp = (d, avg, lines) => {
    const c = []; for (const g of lines) if (g.n >= 5) c.push({ p: g.p, why: `EGYEZÉS ${g.n}` });
    if (cfg.arrowTips) for (const x of cfg.arrowTips(tNow)) c.push(x);
    for (const src of [lv, lvPrev]) for (const [k, v] of Object.entries(src)) { if (!v) continue; c.push({ p: v.open, why: k }); if (v.fvg) for (const p of v.fvg) c.push({ p, why: k + " FVG" }); }
    const x = c.filter(z => d * (z.p - avg) >= FL(1, avg)).sort((p, q) => d * (p.p - q.p))[0];
    return x ? { p: x.p - d * 2 * tick, why: `${x.why} (≥ 1 $ az átlagártól)` } : { p: avg + d * FL(1.5, avg), why: "átlagár ± 1,5 $" };
  };
  const obLegs = (t0, d, e) => {
    const pool = [...(cfg.obAt ? cfg.obAt(t0, d) : []), ...(cfg.userLines ? cfg.userLines(t0).map(x => x.p) : [])], legs = [{ p: e, why: "entry", units: 1 }];
    for (let k = 1; k < 4; k++) { const prev = legs[k - 1].p, st = stepD(prev, 4), g = pool.filter(p => d * (prev - p) >= st).sort((x, y) => d * (y - x))[0];
      legs.push({ p: g ?? prev - d * st, why: g != null ? `DCA${k} (order blokk, ≥ ${DP ? Math.round(DP * 1000) / 10 + " %" : "4 $"})` : `DCA${k} (${DP ? Math.round(DP * 1000) / 10 + " %" : "4 $"})`, units: LU[k] }); }
    return legs;
  };
  const safeUnit = (legs, sub) => Math.floor(Math.min(170000, 10 * (base(sub, tNow) + (realSub[sub] || 0))) / legs.reduce((x, l) => x + l.units * l.p, 0) * 10) / 10;
  const liveExt = () => trades.filter(t => t.ext && (t.state === "vár" || t.state === "aktív"));
  const wlog = (t, msg) => { const w = logs.find(x => x.key === t.wkey); if (w) w.log.push(msg); };
  const side = d => d > 0 ? "long" : "short";

  // JAVÍTVA 2026-12-06 (a független ellenőrző, teszt/ellenor.py találta): ha a gyertya már a stop túloldalán nyit (rés), a stop a
  //  nyitóáron teljesül, nem a stop szintjén – eddig a pozitív stopok ilyenkor a gyertyán KÍVÜLI, kedvezőbb áron zártak
  const gapPx = (p, d, b) => d > 0 ? Math.min(p, b.o) : Math.max(p, b.o);
  // kísérlet V.rgW (2026-12-14 – piaci állapot szerinti súlyozás): a kör első kitöltésénél a piaci állapot a lezárt 4h gyertyákból – Kaufman-féle
  //  hatékonysági arány 30 gyertyán (|elmozdulás| / az utak összege): ≥ V.rgEr [0,3] trend (iránya az elmozdulás előjele), alatta sáv. A kör
  //  szemszögéből: "sav" | "trendirany" | "trendellen". V.rgW = { "<ablak>|<állapot>": szorzó } – a kör minden lábának mérete ennyiszeres (csak ≤ 1).
  function rgAt(T, d) { const B = cfg.bars4h || [], N = 30; let k = B.length - 1; while (k >= 0 && B[k].t + 14400000 > T) k--; if (k < N) return "sav";
    let path = 0; for (let q = k - N + 1; q <= k; q++) path += Math.abs(B[q].c - B[q - 1].c); const mv = B[k].c - B[k - N].c, er = path > 0 ? Math.abs(mv) / path : 0;
    return er < (V.rgEr ?? 0.3) ? "sav" : (mv > 0) === (d > 0) ? "trendirany" : "trendellen"; }
  // (v5.12, Zsófi 2026-12-23 07:45: „Lesz ma eseménykereskedés is, azt be kellene iktatni valahogyan.”) élő kártya mellett is nyílhat eseménykötés, ha a kártya kéri:
  //  C.evt = { qty: az első láb HYPE-ban (a két DCA 2× és 4×), dirs: [1] – melyik irányba }. A szabályai (sáv, söprés, volumen, visszazárás, TP) változatlanok.
  const fill = (t, k, b, rate = MAKER) => {
    if (t.evtC && k === 0 && t.filled === 0) t.elDone = t.tgDone = t.resDone = t.rsDone = t.szDone = t.wxDone = t.rgDone = true;   // a kártya már döntött az irányról és a méretről
    // v5.05 (Zsófi, 2026-12-20 19:59–21:58: „ha van megbízhatóbb, akkor azt kellene nagyobb mérettel” · „Igen.”): V.wX = { <kereskedéstípus>: szorzó } – a
    //  kör minden lába (a DCA-k is) a szorzóval nagyobb, az első töltéskor egyszer. Élesben: a 6 legmegbízhatóbb típus 2× (2 év alatt 97–100 % nyerő,
    //  a legnagyobb veszteség ~0, a kör legmélyebb lebegője ≤ 26 %) – 15 piacon mérve, mindenütt jobb; egy számlán a legmélyebb pont 49 % (alap 51 %)
    if (V.wX && k === 0 && t.filled === 0 && !t.wxDone) { t.wxDone = true; const m = V.wX[t.window]; if (m > 0 && m !== 1) { for (const l of t.legs) l.units *= m; wlog(t, `${side(t.dir)} megbízható típus (${t.window}) → méret × ${m}`); } }
    if (V.elem && cfg.elemAct && k === 0 && t.filled === 0 && !t.card && !t.evt && !t.sjDone) { t.sjDone = true; const C = cfg.elemAct(b.t + 300000), m = C && C.sajat && +C.sajat.k; if (m > 0 && m < 1) for (const l of t.legs) l.units *= m; }
    if ((V.rgW || V.rgLog) && k === 0 && t.filled === 0 && !t.rgDone) { t.rgDone = true; t.rg = rgAt(b.t, t.dir); const w = V.rgW && V.rgW[`${t.window}|${t.rg}`];
      if (w != null && w < 1) { for (const l of t.legs) l.units *= w; wlog(t, `${side(t.dir)} piaci állapot: ${t.rg} → méret × ${w}`); } }
    if (k === 0 && t.filled === 0 && !t.card && !t.evtC && cardOnly(b.t + 300000)) { (globalThis.__el = globalThis.__el || { ellen: 0, cel: 0, kor: 0 }).csak = (globalThis.__el.csak || 0) + 1; t.state = "lejárt"; t.closeT = b.t; wlog(t, `${side(t.dir)} nem nyílik: Elemzés kártya él – most csak a kártya szerint kereskedünk`); return; }
    if (V.elem && cfg.elemAct && k === 0 && t.filled === 0 && !t.ext && t.sub && !t.card && !t.elDone) { t.elDone = true; const C = cfg.elemAct(b.t + 300000), e = t.legs[0].p;
      if (C) { if (t.dir === -C.dir) { (globalThis.__el = globalThis.__el || { ellen: 0, cel: 0, kor: 0 }).ellen++; t.state = "lejárt"; t.closeT = b.t; wlog(t, `${side(t.dir)} nem nyílik: az Elemzés ${C.dir > 0 ? "felfelé" : "lefelé"} mutat (érvénytelen ${f3(C.inval)} ${C.dir > 0 ? "alatti" : "feletti"} zárásnál)`); return; }
        if (cardSzembe(t.dir, e, C)) { t.state = "lejárt"; t.closeT = b.t; wlog(t, `${side(t.dir)} nem nyílik: szembe menne a bent lévő kártyás körrel, amelyik még a TP1-e előtt van`); return; }
        const tg = (C.targets || []).filter(x => x > 0); if (tg.some(x => C.dir * (e - x) >= -0.005 * x)) { (globalThis.__el = globalThis.__el || { ellen: 0, cel: 0, kor: 0 }).cel++; t.state = "lejárt"; t.closeT = b.t; wlog(t, `${side(t.dir)} nem nyílik: az Elemzés céljánál – ott visszateszt jön`); return; } } }
    if ((V.tgtG || V.arw2) && k === 0 && t.filled === 0 && !t.ext && t.sub && !t.msc && !t.card && !t.tgDone && !t.rajzNy) { t.tgDone = true; const e = t.legs[0].p, T = b.t + 300000;
      if (V.tgtG) { const x = tgtNear(T, t.dir, e); if (x) { (globalThis.__tg = globalThis.__tg || { n: 0 }).n++; t.state = "lejárt"; t.closeT = b.t; wlog(t, `${side(t.dir)} nem nyílik: a ${x.tf} ${x.nm} céljánál (${f3(x.p)}) – ott kifut a mozgás, visszateszt jön`); return; } }
      // V.arw2 (2026-12-17): a rajzolt nyíl a HEGYÉIG a mozgás iránya – vele szemben nincs belépő; a hegyénél (±0,5 %) vagy azon túl a nyíl irányába sincs új kör
      if (V.arw2 && cfg.arrowAct) { const A = cfg.arrowAct(T); if (A) { if (!V.arwCel && t.dir === -A.dir) { (globalThis.__aw = globalThis.__aw || { ellen: 0, hegy: 0 }).ellen++; t.state = "lejárt"; t.closeT = b.t; wlog(t, `${side(t.dir)} nem nyílik: a rajzolt nyíl ${A.dir > 0 ? "felfelé" : "lefelé"} mutat (${f3(A.tip)}-ig)`); return; }
        // V.arwCel (Zsófi, 2026-12-18: „A nyíl a célnál tiltson, mert akkor ott fordulhat a mozdulat.”): a nyíllal szemben is lehet belépni
        //  (a visszateszt a trendvonalig) – csak a nyíl irányába nincs új kör a hegyénél (±0,5 %) vagy azon túl
        if ((!V.arwCel || t.dir === A.dir) && A.dir * (e - A.tip) >= -0.005 * A.tip) { (globalThis.__aw = globalThis.__aw || { ellen: 0, hegy: 0 }).hegy++; t.state = "lejárt"; t.closeT = b.t; wlog(t, `${side(t.dir)} nem nyílik: a rajzolt nyíl hegyénél (${f3(A.tip)})`); return; } } } }
    if (V.resD && k === 0 && t.filled === 0 && !t.ext && t.sub && !t.resDone) { t.resDone = true; const e = t.legs[0].p, R = nearLevel(b.t + 300000, e, t.dir);
      if (R && Math.abs(R.p / e - 1) < V.resD && !(t.tp && t.dir * (R.p - t.tp.p) > 0)) { (globalThis.__res = globalThis.__res || { l: 0, s: 0 })[t.dir > 0 ? "l" : "s"]++; t.state = "lejárt"; t.closeT = b.t; wlog(t, `${side(t.dir)} nem nyílik: ${R.w} ${f3(R.p)} túl közel`); return; } }
    if ((V.rsF || V.rsL) && k === 0 && t.filled === 0 && !t.ext && t.sub && !t.rsDone) { t.rsDone = true; const rs = rsAt(b.t + 300000);
      if ((V.rsF && t.dir < 0 && rs > V.rsF) || (V.rsL && t.dir > 0 && rs < -V.rsL)) { (globalThis.__rs = globalThis.__rs || { s: 0, l: 0 })[t.dir < 0 ? "s" : "l"]++; t.state = "lejárt"; t.closeT = b.t; wlog(t, `${side(t.dir)} nem nyílik: HYPE/BTC 30 nap ${(rs * 100).toFixed(1)} %`); return; } }
    if ((V.shZ || V.lgB || V.bst) && k === 0 && t.filled === 0 && !t.ext && t.sub && !t.szDone) { t.szDone = true;
      if (V.shZ && t.dir < 0 && !t.hegy) { const r = szShortOk(b.t + 300000, t.legs[0].p); (globalThis.__sz = globalThis.__sz || { ok: 0, no: 0 })[r.ok ? "ok" : "no"]++; if (!r.ok) { t.state = "lejárt"; t.closeT = b.t; wlog(t, `short nem nyílik: ${r.why}`); return; } wlog(t, `short engedve: ${r.why}`); }
      // V.bst (Zsófi, 2026-12-16: „az erősen indokolt helyű entryknél szintén használhatná a párnát … a jó belépőknél lehet nagyobbat kockáztatni”):
      //  erős zóna (long: az L támasz fölött ≤ 3 %; short: a Z zóna fölött) + 2 órán belül ≥ 2 különböző fordulójel a kör irányába → a következő párna
      //  bejön, a kör mérete × (1 + párna / induló tőke); egyszerre egy ilyen kör, és a másik párna a mentésnek marad; a kör végén a párna kikerül.
      if (V.bst && !BST.id && (DEP.k || 0) + 1 < V.depS.amts.length && !(MNT && MNT.on)) { const T = b.t + 300000, e = t.legs[0].p, Z = szZone(T, e);
        const zoneOk = V.bst === 2 ? t.dir > 0 && Z.L != null && e >= Z.L && e <= Z.L * 1.03 : t.dir > 0 ? Z.L != null && e >= Z.L && e <= Z.L * 1.03 : Z.Z != null && e >= Z.Z;
        let sg = null; if (zoneOk) { let lo = 0, hi = TWC.length - 1, k2 = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (TWC[m].T <= T) { k2 = m; lo = m + 1; } else hi = m - 1; }
          for (let q = k2; q >= 0 && TWC[q].T > T - 7200000; q--) if (TWC[q].d === t.dir && (V.bst !== 2 || TWC[q].why.split(", ").length >= 3)) { sg = TWC[q]; break; }
          if (!sg && V.bst === 2 && szStrong(T, 1)) sg = { why: "1h és 4h RSI < 20, J < 0" }; }
        if (sg) { const S1 = SUBS1(), eq0 = S1.reduce((x, s) => x + base(s, b.t) + (realSub[s] || 0), 0), pos = trades.filter(y => !y.ext && y.sub && y.state === "aktív" && y.open > 0).reduce((x, y) => x + y.dir * y.open, 0);
          const amt = depIn(b, e, eq0, pos, "erős belépő: a párna bejön"); if (amt) { const sb0 = S1.reduce((x, s) => x + sbal(s), 0), f = 1 + amt / Math.max(1, sb0);
            for (const l of t.legs) l.units *= f; t.bst = true; Object.assign(BST, { id: t.id, amt, n: BST.n + 1 }); wlog(t, `${side(t.dir)} ERŐS BELÉPŐ – +${Math.round(amt)} $ párna, méret × ${f.toFixed(2)} (${sg.why})`); } } }
      if (V.lgB && t.dir > 0 && !t.hegy) { const Z = szZone(b.t + 300000, t.legs[0].p); if (Z.L != null && t.legs[0].p >= Z.L && t.legs[0].p <= Z.L * 1.03) { for (const l of t.legs) l.units *= V.lgB; if (V.lgBCap && (V.crashCap ?? cfg.crashCap)) {   // (2026-12-17, Zsófi: „De nem nyit majd túl nagy kereskedést, ugye?”) a nagyobbított kör is a krach-kereten belül marad
          const ref = t.legs[0].p, eqC = V.oneAcct ? SUBS1().filter(a => a !== "P").reduce((x, a) => x + sizeEq0(a, tNow), 0) : sizeEq(t.sub, b.t);
          const oth = trades.filter(x => x !== t && !SAJ(x, t.card) && !x.ext && !x.hg && (!x.hegy || !!t.hegy) && !x.msc && (V.oneAcct || x.sub === t.sub) && x.dir === t.dir && (x.state === "aktív" || x.state === "vár")).reduce((y, x) => y + Math.max(0, crashLoss(x, ref)), 0);
          const allow = (V.crashEq ?? cfg.crashEq ?? 0.9) * eqC - oth, L = crashLoss(t, ref);
          if (L > allow && L > 0) { const f = Math.max(1 / V.lgB, allow / L); for (const l of t.legs) l.units *= f; wlog(t, `long erős támasznál: a nagyobbítás a krach-kerethez csökkentve (× ${Math.round(V.lgB * f * 100) / 100})`); } } (globalThis.__sz = globalThis.__sz || { ok: 0, no: 0 }).lg = ((globalThis.__sz.lg) || 0) + 1; wlog(t, `long erős támasznál (${f3(Z.L)}) – méret × ${V.lgB}`); } } }
    if (V.shMin && k === 0 && t.filled === 0 && t.dir < 0 && !t.ext && t.legs[0].p < V.shMin) { t.state = "lejárt"; t.closeT = b.t; wlog(t, `short nem nyílik ${V.shMin} $ alatt`); return; }
    // V.mnt.blk (2026-12-16): amíg a DCA-mentés fut, a beragadt irányba nem nyílik új kör (a már futó körök lábai tölthetnek)
    if (V.mnt && V.mnt.blk && V.mnt.dca && MNT.on && k === 0 && t.filled === 0 && t.dir === MNT.d && !t.ext && t.sub && !MNT.ids.has(t.id)) { t.state = "lejárt"; t.closeT = b.t; wlog(t, `${side(t.dir)} nem nyílik: mentés fut ebben az irányban`); MNT.blkN = (MNT.blkN || 0) + 1; return; }
    if (V.mnt && MNT.on && k === 0 && t.filled === 0 && !t.mntChk) { t.mntChk = true; if (t.dir === MNT.dir && !t.ext && t.sub && !MNT.ids.has(t.id)) { t.mntR = true; for (const l of t.legs) l.units *= MNT.f; wlog(t, `${side(t.dir)} MENTŐKÖR (a második párnával) – méret × ${MNT.f.toFixed(2)}`); } }
    // kísérlet V.onlyPat (2026-12-14, „kevesebb nagyot” – helyette-változat): csak a Mintakereskedés és a gapzárás körei töltődnek; minden más kör kitöltés nélkül lezárul
    if (V.onlyPat && t.filled === 0 && !(t.window === "Mintakereskedés" || /[Gg]apzárás/.test(t.window || ""))) { t.state = "lezárva"; t.closeT = b.t; t.onlyPatX = true; return; }
    if (t.zoneBlocked) return;
    // v5 vészjelző: piros jelzésnél a DCA-láb kimarad (a kör nem hízik a sokkban)
    if (V.vesz && k >= 1 && !t.v5k && veszRed(b.t)) { t.filled = k + 1; t.legs[k].skip = "vészjelző"; wlog(t, `${side(t.dir)} DCA${k} kimarad – piros vészjelző`); return; }
    // v5 körkörös DCA: a láb a következő számlán nyílik külön körként
    if (V.circ && k >= 1 && t.sub && !t.ext && !t.hg && !t.rec && !t.v5k) { circChild(t, k, b, rate); return; }
    const l = t.legs[k]; if (l.p > b.h || l.p < b.l) l.p = Math.min(b.h, Math.max(b.l, l.p));   // JAVÍTVA 2026-12-06: a töltési ár sem lehet a gyertyán kívül
    // 2026-12-07 (V.dynL, Zsófi: „a lebegő mínusz legfeljebb 65 %”): töltés előtti krach-keret – ha a láb (pl. GP-re, jelre vagy piacira húzva)
    //  a számla azonos irányú köreivel együtt a stresszáron többet veszítene, mint a tőke crashEq-része, a láb mérete addig csökken, amíg belefér
    // V.fillEq (2026-12-13): a töltéskori keret saját határa – pl. 0,95 = a stresszáron se fogyjon el a tőke (likvidációs határ), a 60 %-os kényelmi keret helyett
    // kísérlet V.ddCap (Zsófi, 2026-12-13 – „Igen”: csak mély mínusznál fékező DCA-keret): a fenti töltéskori krach-keret CSAK akkor él, ha a teljes
    //  számla (minden alszámla) lebegő vesztesége a töltés árán eléri a tőke V.ddCap-részét (pl. 0,2 = 20 %); normál időben a DCA változatlan
    const ddOn = V.ddCap && k >= 1 && !t.ext && !t.hg && (() => { const eqAll = cfg.sbAccs.reduce((y, a) => y + Math.max(0, base(a, t) + (realSub[a] || 0)), 0);
      const upl = trades.filter(x => !x.ext && !x.hg && x.state === "aktív" && x.open > 0).reduce((y, x) => y + x.dir * (l.p - x.avg) * x.open, 0); return eqAll > 0 && -upl >= V.ddCap * eqAll; })();
    if ((V.fillCap || ddOn) && k >= 1 && t.sub && !t.ext && !t.hg && l.units > 0) { const a = t.sub, allow = (V.fillEq ?? V.crashEq ?? cfg.crashEq ?? 0.9) * sizeEq(a, t);
      const oth = trades.filter(x => x !== t && !SAJ(x, t.card) && !x.ext && !x.hg && (!x.hegy || !!t.hegy) && x.sub === a && x.dir === t.dir && (x.state === "aktív" || x.state === "vár")).reduce((y, x) => y + Math.max(0, crashLoss(x, l.p)), 0);
      if (oth + crashLoss(t, l.p) > allow) { const u0 = l.units; let lo = 0, hi = u0; for (let it = 0; it < 30; it++) { const m = (lo + hi) / 2; l.units = m; if (oth + crashLoss(t, l.p) > allow) hi = m; else lo = m; }
        l.units = lo; l.why += ` (krach-keret: ${f3(u0 * t.unit)} → ${f3(lo * t.unit)} db)`; wlog(t, `${side(t.dir)} DCA${k} a krach-kerethez csökkentve: ${f3(lo * t.unit)} db`); } }
    // kísérlet V.liqDist (Zsófi, 2026-12-13 – „a likvidációt kellene önmagában kiküszöbölni”): DCA-töltés előtt a közös számla likvidációs ára a láb
    //  után legalább V.liqDist-re (pl. 0,4 = 40 %) legyen a töltés árától; ha közelebb lenne, a láb addig csökken, amíg belefér.
    //  Likvidációs ár: ahol a számla tőkéje (realizált + minden nyitott kör lebegője) elfogy: P = (Σ irány·átlag·db − tőke) / Σ irány·db
    if (V.liqDist && k >= 1 && !t.ext && !t.hg && l.units > 0) { const S1 = cfg.sbAccs || [t.sub], e0 = S1.reduce((x, s) => x + base(s, t) + (realSub[s] || 0), 0);
      const ts1 = trades.filter(x => !x.ext && !x.hg && x.state === "aktív" && x.open > 0), N0 = ts1.reduce((x, y) => x + y.dir * y.open, 0), K0 = ts1.reduce((x, y) => x + y.dir * y.avg * y.open, 0);
      const ok = u => { const q = u * t.unit, N = N0 + t.dir * q, K = K0 + t.dir * l.p * q; if (Math.abs(N) < 1e-9) return true; const P = (K - e0) / N; if (N > 0 ? P <= 0 : false) return true; return Math.abs(l.p - P) / l.p >= V.liqDist; };
      if (!ok(l.units)) { const u0 = l.units; let lo = 0, hi = u0; for (let it = 0; it < 30; it++) { const m = (lo + hi) / 2; if (ok(m)) lo = m; else hi = m; }
        l.units = ok(lo) ? lo : 0; l.why += ` (likvidációs távolság ${Math.round(V.liqDist * 100)} %: ${f3(u0 * t.unit)} → ${f3(l.units * t.unit)} db)`; wlog(t, `${side(t.dir)} DCA${k} a likvidációs távolsághoz csökkentve: ${f3(l.units * t.unit)} db`); } }
    // kísérlet V.levCap (Zsófi, 2026-12-13 – a beragadó visszapattanás-long kivizsgálása: a golden pocket DCA 4,6× áttételre hizlalta a kört):
    //  DCA-töltéskor az azonos irányú nyitott pozíciók névértéke a lábbal együtt legfeljebb V.levCap × a teljes tőke (minden alszámla) lehet
    if (V.levCap && k >= 1 && !t.ext && !t.hg && l.units > 0) { const eqAll = cfg.sbAccs.reduce((y, a) => y + Math.max(0, sizeEq0(a, t)), 0) || sizeEq(t.sub, t);
      const nom = trades.filter(x => !SAJ(x, t.card) && !x.ext && !x.hg && x.dir === t.dir && x.state === "aktív" && x.open > 0).reduce((y, x) => y + x.open * l.p, 0), room = V.levCap * eqAll - nom;
      const qWant = l.units * t.unit; if (qWant * l.p > room) { const q2 = Math.max(0, room / l.p); l.units = q2 / t.unit; l.why += ` (áttétkorlát ${V.levCap}×: ${f3(qWant)} → ${f3(q2)} db)`; wlog(t, `${side(t.dir)} DCA${k} az áttétkorláthoz csökkentve: ${f3(q2)} db`); } }
    // MÉRÉS (2026-12-18, csak /tmp/nl) V.rCap: egy kör nyitott névértéke a DCA-lábbal együtt legfeljebb V.rCap × a teljes tőke (minden alszámla)
    if (V.rCap && k >= 1 && !t.ext && !t.hg && l.units > 0) { const eqAll = cfg.sbAccs.reduce((y, a) => y + Math.max(0, sizeEq0(a, t)), 0) || sizeEq(t.sub, t);
      const room = V.rCap * eqAll - t.open * l.p, qWant = l.units * t.unit; if (qWant * l.p > room) { const q2 = Math.max(0, room / l.p); l.units = q2 / t.unit; l.why += ` (körkorlát ${V.rCap}×: ${f3(qWant)} → ${f3(q2)} db)`; wlog(t, `${side(t.dir)} DCA${k} a körkorláthoz csökkentve: ${f3(q2)} db`); } }
    // kísérlet V.skip0 (Zsófi, 2026-12-12 – „a nem töltött dca 1 miért számít? Ilyenkor a dca2 lesz a dca1”): a 0 méretű láb (a krach-keret miatt
    //  kinullázva) nem „tölt” (nem lép a számláló, nem mozdul a TP) – kikerül a létrából, a következő valódi láb lép a helyére
    if (V.skip0 && k >= 1 && !(l.units * t.unit >= 0.05)) { wlog(t, `${side(t.dir)} DCA${k} kihagyva – 0 db (krach-keret); a következő láb lép a helyére`);
      t.legs.splice(k, 1); t.legs.push({ p: t.dir > 0 ? -1 : 1e12, units: 0, off: true, why: "– (0 db, kihagyva)" }); return; }
    const q = l.units * t.unit, fee = q * l.p * rate;
    if (t.sub) rsAdd(t, -(fee));
    // JAVÍTVA 2026-12-06 (a független ellenőrző találta): az átlagár a NYITOTT rész átlaga – eddig egy részleges zárás (rész-TP,
    //  tehercsökkentés) utáni DCA-töltés a már lezárt mennyiséget is beleszámolta (cost / qty), így rossz átlagárral zárt
    { const na = t.open > 0 ? (t.avg * t.open + q * l.p) / (t.open + q) : l.p; t.qty += q; t.open += q; t.avg = na; t.cost = na * t.qty; }
    t.filled = k + 1; t.lastFill = b.t; t.fees += fee;
    t.fills.push({ t: b.t, p: l.p, qty: q, why: k ? "DCA" + k : "entry", fee });
    real += -fee; events.push({ t: b.t, acc: "SB", sub: t.sub || undefined, pnl: -fee, trade: t.id, why: `SB ${side(t.dir)} ${k ? "DCA" + k : "entry"} díj` });
    if (t.state === "vár") t.state = "aktív";
    wlog(t, `${side(t.dir)} ${k ? "DCA" + k : "belépő"} teljesült ${f3(l.p)}`);
    if (HG && t.dir > 0 && !t.rec && !t.hg && !t.ext) {
      let h = t.hgT; const qh = HG * q, fh = qh * l.p * TAKER_;
      if (!h) { h = { id: ++id, acc: "SB", sub: HACC, hg: true, dir: -1, legs: [], unit: 0, filled: 1, qty: 0, cost: 0, avg: null, open: 0, state: "aktív", from: b.t, day: b.t, window: "kísérő short",
        wkey: "hg" + t.id, fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: b.t, tpHit: [], shares: [1], tpLog: [] }; Object.defineProperty(h, "par", { value: t, enumerable: false }); Object.defineProperty(t, "hgT", { value: h, enumerable: false, writable: true }); trades.push(h); }
      realSub[HACC] = (realSub[HACC] || 0) - fh; h.qty += qh; h.open += qh; h.cost += qh * l.p; h.avg = h.cost / h.qty; h.fees += fh; h.fills.push({ t: b.t, p: l.p, qty: qh, why: "kísérő", fee: fh });
      real -= fh; events.push({ t: b.t, acc: "SB", sub: HACC, pnl: -fh, trade: h.id, why: "kísérő short díj" });
    }
  };
  const recTp = (t, b) => { const tg = t.need * (1 + HPLUS) + t.fees, p = (tg + t.avg * t.open) / (t.open * (1 - MAKER)); setTp(t, p, `a veszteség (${Math.round(t.need)} $) + ${Math.round(HPLUS * 100)} % visszahozva`, b); };
  const hedgeTrigger = (t, P20, b) => {
    const px = Math.min(b.o, P20) - 2 * tk, a = t.sub, h = t.hgT, q0 = t.open;
    if (poolBad(a, px)) { subLiqCheck(a, { ...b, l: px, h: px }); return; }
    closePart(t, t.open, px, b, `${HDROP} $ esés az átlagártól – zárás`, TAKER_);
    if (h && h.open > 0) closePart(h, h.open, px, b, `kísérő short zárás (${HDROP} $ esés)`, TAKER_);
    t.trig = true; const need = -((t.realized - t.fees) + (h ? h.realized - h.fees : 0)); hstat.n++;
    const Pd = Math.max(0, px - HDROP), p1 = px * (1 - HDCA), accs = a === HACC ? [a] : [a, HACC];
    let avail = 0, oLoss = 0, oQty = 0;
    for (const x of accs) { avail += eqAt(x, px); for (const o of trades) if (!o.ext && o.sub === x && o.dir > 0 && (o.state === "aktív" || o.state === "vár")) {
      if (o.open > 0) { oLoss += o.open * (px - Pd); oQty += o.open; }
      o.legs.forEach((l, k) => { if (k >= (o.filled || 0) && l.p < px && l.p > Pd) { oLoss += l.units * o.unit * (l.p - Pd); oQty += l.units * o.unit; } }); } }
    const per = (px - Pd) + 2 * (p1 - Pd) + 0.03 * Pd, qRisk = (avail - oLoss - 0.01 * Pd * oQty) / per, qLev = 10 * avail / (3 * px);
    const q = Math.floor(Math.min(qRisk, qLev, q0) * 10) / 10;
    const rec = { t: b.t, px, avg: t.avg, need, q0, q, sub: a };
    hstat.list.push(rec);
    if (!(q > 0)) { wlog(t, `tripla long nem fér el (${a})`); return; }
    const r = { id: ++id, acc: "SB", sub: a, rec: true, dir: 1, need, legs: [{ p: px, why: "tripla long belépő (piaci)", units: 1 }, { p: p1, why: `tripla long DCA (dupla, −${Math.round(HDCA * 100)} %)`, units: 2 }], unit: q, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: b.t,
      window: "tripla long (20 $ esés után)", wkey: "rec" + t.id, fvg: null, target: null, L: null, atr: t.atr, fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [], noTp1: true };
    trades.push(r); hstat.rec++; rec.id = r.id; fill(r, 0, b, TAKER_); recTp(r, b);
  };
  // a végső cél (TP2 – az ablak saját FVG-je, DCA után átlagár + ½ ATR); a TP1 ezt nem írja felül
  // kísérlet V.pair (Zsófi, 2026-12-11 – „kisebb a short, kiléphetne a long bizonyos százalékával együtt úgy, hogy maradjon haszon is, a long pedig
  //  részben futhat tovább pozitív stoppal … így jobb entryvel vissza lehet tenni”): ha egy kör (W) eléri a TP-jét, és közben ellenirányú, veszteséges
  //  kör (L) is nyitva van, L teljesen zár, W-ből annyi, hogy a kettő együtt (díjjal) ≥ +0,1 % W-értékben legyen; W maradéka pozitív stoppal fut a 2. célig.
  //  V.pair = 1: mindig; "kis": csak ha L értéke kisebb W-nél. V.pairRe: L visszatétele limittel a zárási ár túloldalán (a legközelebbi vastag
  //  egyezésvonal ≥ 0,3 $-ra, különben 1 %), 24 óráig él.
  const d0ok = (t, p) => p > 0 && t.dir * (p - t.avg) > 0;
  const pairRe = [];
  function pairStep(i, b) { const tk = tick;
    for (let j = pairRe.length - 1; j >= 0; j--) { const r = pairRe[j]; if (b.t > r.until || r.t.state !== "vár") { if (r.t.state === "vár" && b.t > r.until) { r.t.state = "lejárt"; r.t.closeT = b.t; } pairRe.splice(j, 1); } }
    const act = trades.filter(t => t.rk && !t.ext && !t.hg && !t.evt && !t.ido && t.state === "aktív" && t.open > 0 && t.tp && t.tp.p > 0);   // az eseménykereskedés saját szabályokkal fut – kimarad
    for (const W of act) { const d = W.dir, P = W.tp.p; if (W.paired || !(d > 0 ? b.h >= P + tk : b.l <= P - tk) || d * (P - ravg(W)) <= 0) continue;
      const Ls = act.filter(L => L.dir === -d && L.open > 0 && L.state === "aktív" && -d * (P - L.avg) < 0 && (V.pair !== "kis" || L.open * L.avg < W.open * W.avg));
      if (!Ls.length) continue;
      const cost = Ls.reduce((x, L) => x + d * (P - L.avg) * L.open + L.open * P * TAKER_, 0), per = d * (P - W.avg) - P * MAKER, want = cost + 0.001 * W.open * W.avg;
      if (per <= 0) continue; const q = want / per; if (q > 0.9 * W.open) continue;
      for (const L of Ls) { const sub = L.sub, win = L.window, dl = L.dir; closePart(L, L.open, P, b, `párosított zárás: a(z) ${W.window || "kör"} TP-jével együtt`, TAKER_);
        if (V.pairRe) { const lines = curLines || [], st = FL(0.3, P);
          const cand = lines.filter(g => g.n >= 5 && dl * (g.p - P) >= st).sort((x, y) => dl * (x.p - y.p))[0];
          const px = cand ? cand.p : P * (1 + dl * 0.01);
          const nt = openRk(dl, b, px, sub, 1, `${String(win || "kör").replace(/ \(visszatéve\)$/, "")} (visszatéve)`, `párosított zárás után jobb belépővel (${f3(px)})`, atr[i], MAKER, curLines);
          if (nt) pairRe.push({ t: nt, until: b.t + 86400000 }); } }
      closePart(W, q, P, b, `párosított zárás: a(z) ${Ls.map(L => L.window).join(", ")} veszteségével együtt (+0,1 %)`, MAKER);
      if (W.state === "aktív") { W.paired = true; const ext = P + (P - W.avg); setTp(W, ext, "párosított zárás után: a maradék a 2. célig, pozitív stoppal", b); W.noTp1 = true;
        W.be2 = trueBe(W, b.t, b.c) ?? posStop(ravg(W), d); W.be2T = b.t; W.be2F = W.lastFill; } } }
  const setTp = (t, p, why, b) => { if (t.tp2 && t.tp2.p === p && t.tp === t.tp2) return; t.tp2 = t.tp = { p, why }; t.tp1 = null; t.tps = [t.tp]; t.shares = [1]; t.tpLog.push({ t: b.t, p, why }); };
  // v2.7: TP1 = a legközelebbi MÁSIK ablak-FVG (TLO/TNY/NYAM/TPM) az átlagár és az eredeti cél között → 60 % zár, a maradék
  // pozitív stoppal fut tovább az eredeti célig (TP2). DCA (ha az ár nem ér el a TP1-ig) után a régi szabály: egyben zár.
  const TP1_SHARE = 0.6;
  const tp1For = t => {
    const d = t.dir, a = t.avg ?? t.legs[0].p, tp2 = t.tp2.p; let best = null;
    for (const k of TARGET) {
      if (k === t.target) continue;
      const L = lv[k]; if (!L || !L.fvg || L.t < t.day - 12 * 3600000) continue;
      const x = tpFor(d, k, L);
      if (d * (x.p - a) >= 0.1 * (t.atr || 0.4) && d * (tp2 - x.p) > 2 * tick && (!best || d * (x.p - best.p) < 0)) best = { p: x.p, why: x.why, k };
    }
    return best;
  };
  const refreshTp1 = (t, b) => {
    if (t.ext || t.tp1Hit || t.noTp1 || !t.tp2) return;
    const x = tp1For(t);
    if ((x && x.p) === (t.tp1 && t.tp1.p)) return;
    t.tp1 = x; t.tps = x ? [x, t.tp2] : [t.tp2]; t.shares = x ? [TP1_SHARE, 1 - TP1_SHARE] : [1]; t.tp = x || t.tp2;
    if (x) wlog(t, `${side(t.dir)} TP1 (60 %) → ${f3(x.p)} (${x.why}), TP2 marad ${f3(t.tp2.p)}`);
  };
  const closePart = (t, q, px, b, why, rate) => {
    px = Math.min(b.h, Math.max(b.l, px));   // JAVÍTVA 2026-12-06 (független ellenőrző): a kilépési ár nem lehet a gyertyán kívül
    const fee = q * px * rate, pnl = t.dir * (px - t.avg) * q;
    if (t.sub) rsAdd(t, (pnl - fee));
    t.open -= q; t.fees += fee; t.realized += pnl; t.exits.push({ t: b.t, p: px, qty: q, why, pnl, fee });
    real += pnl - fee; events.push({ t: b.t, acc: "SB", sub: t.sub || undefined, pnl: pnl - fee, trade: t.id, why: `SB ${side(t.dir)} ${why}` });
    wlog(t, `${side(t.dir)} ${why} ${f3(px)}: ${pnl - fee >= 0 ? "+" : ""}${(pnl - fee).toFixed(2)} $`);
    if (t.open <= 1e-9) { t.open = 0; t.state = "lezárva"; t.closeT = b.t; }
  };
  // a cél: a nyitás FVG-jének belépő felőli széle, vagy – ha van – az FVG-n belüli, még ki nem töltött rés túlsó széle
  const tpFor = (dir, k, L) => {
    const [gb, gt] = L.fvg, edge = dir > 0 ? gb : gt;
    // (2026-12-11 – gyorsítás, az eredmény változatlan): a jelölt rések és a „lezárult-e” állapotuk körönként (L, irány) gyorsítótárban:
    //  a m15 csak bővül, egy rés lezárulása végleges – így minden hívás csak az új 15m gyertyákat dolgozza fel; a futó (c15) gyertya csak szűr
    const key = `${dir}|${L.j}|${gb}|${gt}`, C = L._tpc || (L._tpc = {}), tc = C[key] || (C[key] = { n: L.j + 1, g: [] });
    for (let j = tc.n; j < m15.length; j++) {
      const x = m15[j], x1 = m15[j - 1], x2 = m15[j - 2];
      for (const g of tc.g) if (g.open && (dir < 0 ? x.l <= g.lo : x.h >= g.hi)) g.open = false;
      const gs = [];
      if (x.l > x2.h) gs.push([x2.h, x.l, "iFVG"]); else if (x.h < x2.l) gs.push([x.h, x2.l, "iFVG"]);
      if (x.l > x1.h) gs.push([x1.h, x.l, "rés"]); else if (x.h < x1.l) gs.push([x.h, x1.l, "rés"]);
      for (const [lo, hi, nm] of gs) { if (lo < gb - tick || hi > gt + tick || hi - lo < 2 * tick) continue; tc.g.push({ lo, hi, nm, open: true }); }
    }
    tc.n = Math.max(tc.n, m15.length);
    const inner = tc.g.filter(g => g.open && !(c15 && (dir < 0 ? c15.l <= g.lo : c15.h >= g.hi))).map(g => ({ lo: g.lo, hi: g.hi, nm: g.nm }));
    if (!inner.length) return { p: edge - dir * 2 * tick, why: `${k} FVG ${f3(edge)} (2 tickkel előtte)` };
    const g = inner.sort((a, z) => dir < 0 ? z.hi - a.hi : a.lo - z.lo)[0], far = dir < 0 ? g.lo : g.hi;
    return { p: far - dir * 2 * tick, why: `${k} FVG-n belüli ${g.nm} ${f3(g.lo)} – ${f3(g.hi)} kitöltése (${f3(far)}, 2 tickkel előtte)` };
  };

  // ── Extrém visszafordulás (izolált, az SB számlán) ──
  // Jel a 15m gyertya zárásakor: 15m RSI < 20, 1h RSI < 30 és 15m J < 0 → long; 15m RSI > 80, 1h RSI > 70 és J > 100 → short (Ázsiában is).
  // Belépő: friss 9–10/10-es golden pocket közeli szélén, ha 1 ATR-en belül van; különben piaci áron a záráskor.
  // 2 DCA a vastag vonalakon; méret: a margin (izolált, a 20 $-os további mozgást is kibírja, mindhárom láb kitelve)
  // legfeljebb az SB tőke 10 %-a. Zárás egyben, ami előbb jön: a legközelebbi vastag egyezésvonal az átlagártól ≥ 1 $-ra,
  // vagy nyereségben a 15m RSI/KDJ megállítja (long: RSI ≥ 70 és J > 100; short: RSI ≤ 30 és J < 0). A TP mindig az átlagárból.
  const b15 = to15(bars), b1h = cfg.bars1h && cfg.bars1h.length > 30 ? cfg.bars1h.map(x => ({ t: x.t, o: x.o, h: x.h, l: x.l, c: x.c })) : [];   // az 1h RSI a valódi 1 órás gyertyákból
  if (!b1h.length) for (const x of b15) { const t = Math.floor(x.t / 3600000) * 3600000, y = b1h[b1h.length - 1];
    if (y && y.t === t) { y.h = Math.max(y.h, x.h); y.l = Math.min(y.l, x.l); y.c = x.c; } else b1h.push({ t, o: x.o, h: x.h, l: x.l, c: x.c }); }
  const r15 = rsi(b15.map(x => x.c)), J15 = kdj(b15).J, r1h = rsi(b1h.map(x => x.c));
  const at15 = []; { let a = 0; for (let k = 0; k < b15.length; k++) { const x = b15[k], p = b15[k - 1] || x, tr = Math.max(x.h - x.l, Math.abs(x.h - p.c), Math.abs(x.l - p.c)); a = k < 14 ? (a * k + tr) / (k + 1) : (a * 13 + tr) / 14; at15.push(a); } }
  const i15 = new Map(b15.map((x, k) => [x.t, k])), i1h = new Map(b1h.map((x, k) => [x.t, k]));
  // kísérlet V.sigExit "of" (2026-12-14): 15m order flow (a tesztkörnyezet tölti: globalThis.SZ_OF = { 5m t: [vétel, eladás] }) – 15m delta és összesített delta (CVD)
  const OF15 = V.sigExit === "of" && globalThis.SZ_OF ? (() => { const O = globalThis.SZ_OF, dl = [], cv = []; let c = 0;
    for (const x of b15) { let s = 0, n = 0; for (let m = 0; m < 3; m++) { const v = O[x.t + m * 300000]; if (v) { s += v[0] - v[1]; n++; } } dl.push(n ? s : null); c += s; cv.push(n ? c : null); } return { dl, cv }; })() : null;
  const EXT_CAP = cfg.extCap ?? V.extCap ?? 0.10, EXT_SWAN = cfg.extSwan ?? 20, EXT_MIN = cfg.extMin ?? 1, SLIP = 2 * tk;
  let extCool = { 1: 0, [-1]: 0 };
  const winTp = [];                                    // [t, long cél, short cél]: az aktuális ablak FVG-je (a TP-hez, kísérlet)
  const curWinTp = d => { const w = win || lastWin; if (!w) return null; const L = lv[TARGET[w.idx]]; return L && L.fvg && L.t >= w.t - 12 * 3600000 ? tpFor(d, TARGET[w.idx], L) : null; };
  const extTp = (t, lines, b) => {
    if (V.winTp || V.extWinTp) {
      // TP: a legközelebbi az átlagártól legalább EXT_MIN-re: vastag egyezésvonal vagy az aktuális ablak FVG-je
      const d = t.dir, cs = lines.map(g => ({ p: g.p - d * 2 * tick, why: `EGYEZÉS ${g.n}` }));
      const w = curWinTp(d); if (w) cs.push({ p: w.p, why: `ablak-FVG (${w.why})` });
      const c = cs.filter(x => d * (x.p - t.avg) >= EXT_MIN).sort((x, y) => d * (x.p - y.p))[0];
      if (c) { if (!t.tp || c.p !== t.tp.p) setTp(t, c.p, c.why + " – a legközelebbi az átlagártól", b); }
      else if (!t.tp) setTp(t, t.avg + d * EXT_MIN, `átlagár + ${EXT_MIN} $`, b);
      return;
    }
    const d = t.dir, c = lines.filter(g => d * (g.p - d * 2 * tick - t.avg) >= EXT_MIN).sort((x, y) => d * (x.p - y.p))[0];
    const p = c ? c.p - d * 2 * tick : t.avg + d * EXT_MIN, why = c ? `EGYEZÉS ${c.n} – legközelebbi vastag vonal az átlagártól (${f3(t.avg)})` : `átlagár + ${EXT_MIN} $`;
    setTp(t, p, why, b);
  };
  const extClose = (t, px, b, why, rate) => {
    const q = t.open, fee = q * px * rate, pnl = t.dir * (px - t.avg) * q;
    t.open = 0; t.fees += fee; t.realized += pnl; t.exits.push({ t: b.t, p: px, qty: q, why, pnl, fee });
    t.state = "lezárva"; t.closeT = b.t; t.tpHit = [0]; extCool[t.dir] = b.t + 3600000;
    real += pnl - fee; events.push({ t: b.t, acc: "SB", pnl: pnl - fee, trade: t.id, why: `Extrém izo ${side(t.dir)} ${why}` });
  };
  function extStep(i, b, lines) {
    // élő extrém kereskedések: teljesülés, DCA, TP az átlagárból, zárás
    const close15 = (b.t + 300000) % 900000 === 0, k15 = close15 ? i15.get(b.t - 600000) : null;
    for (const t of liveExt()) {
      const d = t.dir;
      if (t.state === "vár" && b.t > t.expires) { t.state = "lejárt"; t.closeT = b.t; continue; }
      let filled = false;
      while (t.filled < t.legs.length && (d > 0 ? b.l <= t.legs[t.filled].p - tk : b.h >= t.legs[t.filled].p + tk)) { fill(t, t.filled, b); filled = true; }
      if (t.state !== "aktív") continue;
      if (V.hardStop && t.state === "aktív" && d * (b.c - t.avg) * t.open < -V.hardStop * (cfg.bal || 17000)) { extClose(t, b.c - d * SLIP, b, `vészkijárat (−${Math.round(V.hardStop * 100)} %)`, TAKER_); continue; }
      // izolált margin: ha a veszteség eléri a lekötött margint, a tőzsde likvidál (a valóságban ennél kicsit korábban, a fenntartási margin miatt)
      if (V.extLiq && t.state === "aktív" && d * ((d > 0 ? b.l : b.h) - t.avg) * t.open <= -t.margin) { extClose(t, t.avg - d * t.margin / t.open, b, "LIKVIDÁLVA (elfogyott az izolált margin)", TAKER_); continue; }
      if (filled || ((V.winTp || V.extWinTp) && t.state === "aktív")) extTp(t, lines, b);
      if (EXTBE != null && t.lastFill !== b.t) {
        // pozitív stop: amint a nyereség eléri a küszöböt (ATR15 többszöröse vagy V.extBEpct %), az átlagár + díjak szintjére; DCA után újraindul
        const atrN = at15[i15.get(Math.floor(b.t / 900000) * 900000 - 900000)] || at15[at15.length - 1], trig = V.extBEpct ? V.extBEpct * t.avg : Math.max(EXTBE * atrN, 0.3);
        if (t.be != null && b.t > t.beT && (d > 0 ? b.l <= t.be - tk : b.h >= t.be + tk)) { extClose(t, gapPx(t.be, d, b) - d * SLIP, b, "pozitív stop", TAKER_); continue; }
        if (t.be == null && d * ((d > 0 ? b.h : b.l) - t.avg) >= trig && (!V.beArm || d * (b.c - posStop(ravg(t), d)) > 0)) { t.be = posStop(ravg(t), d); t.beT = b.t; }
      }
      if (EXTBE != null && filled) t.be = null;
      if (filled && V.rescueSB && t.filled >= t.legs.length) t.tp = { p: t.avg * (1 + d * 0.0006), why: "mentőöv (minden láb kitelt)" };
      if (!V.extNoTp && t.lastFill !== b.t && (d > 0 ? b.h >= t.tp.p + tk : b.l <= t.tp.p - tk)) { extClose(t, t.tp.p, b, "TP (vastag vonal)", MAKER); continue; }
      // kísérlet: plusz DCA erősebb jelre – ha minden láb kitelt, és a 15m záráskor erősebb extrém jel jön (alapból 15m RSI < 20,
      // 1h RSI < 30, J < 0; short a tükre), legalább V.extD3Gap ATR-rel az utolsó teljesülés után → még egy láb (V.extDca3 egység)
      if (V.extDca3 && !t.dca3 && k15 != null && t.filled === t.legs.length && t.lastFill !== b.t) {
        const S = { r15: 20, r1h: 30, j: 0, ...(V.extD3Sig || {}) }, h1 = Math.floor((b.t + 300000) / 3600000) * 3600000 - 3600000, q1 = i1h.get(h1);
        const strong = q1 != null && (d > 0 ? r15[k15] < S.r15 && r1h[q1] < S.r1h && J15[k15] < S.j : r15[k15] > 100 - S.r15 && r1h[q1] > 100 - S.r1h && J15[k15] > 100 - S.j);
        if (strong && d * (t.legs[t.legs.length - 1].p - b.c) >= (V.extD3Gap ?? 1) * at15[k15]) {
          t.dca3 = true; t.legs.push({ p: b.c + d * SLIP, why: `DCA${t.legs.length} (erősebb jel: 15m RSI ${Math.round(r15[k15])}, J ${Math.round(J15[k15])})`, units: V.extDca3 });
          fill(t, t.legs.length - 1, b, TAKER_); t.margin += V.extDca3 * t.unit * b.c / 10; extTp(t, lines, b); continue;   // a plusz láb saját 10×-es margint köt le
        }
      }
      const xR = V.extExR ?? 70, xJ = V.extExJ ?? 100;                 // zárás RSI-KDJ jelre (alapból 70 / 100, short: 30 / 0)
      if (k15 != null && d * (b.c - t.avg) > 0 && (d > 0 ? r15[k15] >= xR && J15[k15] > xJ : r15[k15] <= 100 - xR && J15[k15] < 100 - xJ))
        extClose(t, b.c - d * SLIP, b, `RSI ${Math.round(r15[k15])} / J ${Math.round(J15[k15])} megállította`, TAKER_);
    }
    // új jel a 15m záráskor
    if (k15 == null || halted) return;
    const h = Math.floor((b.t + 300000) / 3600000) * 3600000 - 3600000, k1 = i1h.get(h);      // az utolsó lezárt 1h gyertya
    if (k1 == null) return;
    const X = { ...EXT_SIG, ...(cfg.extSig || {}) }, r1 = X.r1h == null ? 50 : r1h[k1];
    const dir = r15[k15] < X.r15 && (X.r1h == null || r1 < X.r1h) && J15[k15] < X.j ? 1 : r15[k15] > 100 - X.r15 && (X.r1h == null || r1 > 100 - X.r1h) && J15[k15] > 100 - X.j ? -1 : 0;
    const same = dir ? liveExt().filter(t => t.dir === dir) : [];
    if (!dir || same.length >= (V.extMax || 1) || b.t < extCool[dir]) return;
    if (dir < 0 && V.extNoShort) return;
    if (V.noExt) return;                                                  // kísérlet: csak long
    if ((V.trend || V.extTrend) && cfg.trend && cfg.trend(b.t) === -dir) return;          // trendszűrő: trend ellen nincs új belépő
    const atr = at15[k15], c = b.c, gpz = cfg.gpz ? cfg.gpz(b.t) : [];
    // 2. extrém kereskedés ugyanabba az irányba (kísérlet): csak ha az első már fut, és az ár legalább V.extGap ATR-rel az átlagára után van
    if (same.length && !same.every(t => t.state === "aktív" && dir * (t.avg - c) >= (V.extGap ?? 1) * atr)) return;
    // friss 9–10/10-es golden pocket a mozgás irányában, 1 ATR-en belül (long: alatta, short: fölötte)
    const z = gpz.filter(g => dir > 0 ? g.upper <= c + tk && c - g.upper <= atr : g.lower >= c - tk && g.lower - c <= atr)
      .sort((x, y) => Math.abs((dir > 0 ? x.upper : x.lower) - c) - Math.abs((dir > 0 ? y.upper : y.lower) - c))[0];
    const inside = gpz.find(g => c <= g.upper && c >= g.lower);
    const e = z && !inside ? (dir > 0 ? z.upper : z.lower) : c + dir * SLIP;
    const legs = [{ p: e, why: z && !inside ? `entry (golden pocket ${z.strength}/10)` : "entry (piaci, extrém RSI/KDJ)", units: UNITS[0] }];
    const beyond = lines.filter(g => -dir * (g.p - e) > 0).sort((x, y) => Math.abs(x.p - e) - Math.abs(y.p - e));
    for (let k = 1; k < 3; k++) { const prev = legs[k - 1].p, gap = Math.max(0.5 * atr, (V.extDcaPct || 0) * prev), g = beyond.find(x => -dir * (x.p - prev) >= gap);
      legs.push(g ? { p: g.p, why: `DCA${k} (EGYEZÉS ${g.n})`, units: UNITS[k] } : { p: prev - dir * Math.max(atr, gap), why: `DCA${k} (${V.extDcaPct ? "min. " + Math.round(V.extDcaPct * 100) + " %" : "1 ATR"})`, units: UNITS[k] }); }
    // izolált margin egységenként: a 10× kezdő margin, de legalább a 20 $-os további mozgás vesztesége (mind a 3 láb kitelve)
    const notional = legs.reduce((s2, l) => s2 + l.units * l.p, 0), worst = e - dir * EXT_SWAN;
    const loss = legs.reduce((s2, l) => s2 + l.units * dir * (l.p - worst), 0), perUnit = Math.max(notional / 10, loss) * 1.05;
    const cap = EXT_CAP * (dir < 0 && V.extShortCap != null ? V.extShortCap / EXT_CAP : 1) * ((cfg.bal || 14571) + real), unit = Math.floor(cap / perUnit * 10) / 10;
    if (unit <= 0) return;
    const t = { id: ++id, acc: "SB", ext: true, iso: true, dir, legs, unit, margin: perUnit * unit, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: b.t,
      window: "Extrém izo", wkey: "ext" + b.t, expires: b.t + 3600000, fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [],
      why: `15m RSI ${Math.round(r15[k15])}, 1h RSI ${Math.round(r1h[k1])}, J ${Math.round(J15[k15])}` };
    setTp(t, e + dir * EXT_MIN, "előzetes (átlagár + 1 $)", b);
    trades.push(htfAdj(t, b));
    if (!(z && !inside)) { fill(t, 0, b, TAKER_); extTp(t, lines, b); }
  }

  const B4 = (cfg.bars4h || []).filter(x => x.done !== false), A4 = []; { let v = 0; for (let k = 0; k < B4.length; k++) { const x = B4[k], p = B4[k - 1] || x, tr = Math.max(x.h - x.l, Math.abs(x.h - p.c), Math.abs(x.l - p.c)); v = k < 14 ? (v * k + tr) / (k + 1) : (v * 13 + tr) / 14; A4.push(v); } }
  let g4 = 2, curLines = []; const gaps4 = [];
  const PLC = { until: 0, opp: null }; var TAILN = {};   // V.plusClose: lehűlés vége és az első ellenirányú belépő korlátja
  while (g4 < B4.length && B4[g4].t + 14400000 <= (bars[0] ? bars[0].t : 0)) g4++;
  for (let i = 2; i < bars.length; i++) {
    if ((i & 511) === 0) yield i / bars.length;
    RBT = bars[i].t + 300000;
    // mérés (V.hegyLog): a gyors ág előre számolt mérete – az előző gyertya teljes feldolgozása után, ahogy a robot a ciklus végén számolja
    if (V.hegyLog && V.hegyRk && (bars[i].t + 300000) % 900000 === 0 && !halted && !V.noSB && !sbDead) HPLOG[bars[i].t + 300000] = hegyPrepAt(bars[i - 1], bars[i].t + 300000);
    const b = bars[i], { m, wd } = nyMin(b.t); tNow = b.t; lastPx = b.c;
    if (FUND && (b.t + 300000) % 3600000 === 0) { const r = FUND[b.t + 300000 - 3600000] ?? FUND[b.t + 300000];
      if (r) for (const t of trades) if (!t.ext && t.state === "aktív" && t.open > 0) { const pay = t.dir * r * t.open * b.c; t.realized -= pay; if (t.sub) rsAdd(t, -(pay)); real -= pay; fundSum += pay; events.push({ t: b.t, acc: "SB", sub: t.sub, pnl: -pay, trade: t.id, why: "funding" }); } }
    if (GPD) { const k0 = b.t - b.t % 86400000; if (!gpToday || gpToday.t !== k0) gpToday = { t: k0, h: b.h, l: b.l }; else { gpToday.h = Math.max(gpToday.h, b.h); gpToday.l = Math.min(gpToday.l, b.l); } }
    if (S4 && (cfg.safeAcc || V.gapDca) && B4.length) {
      while (g4 < B4.length && B4[g4].t + 14400000 <= b.t) { const x = B4[g4], y = B4[g4 - 2];
        if (globalThis.__dbg && (x.l > y.h || x.h < y.l)) globalThis.__dbg.push({ t: x.t, k: "gap4", up: x.l > y.h, size: +((x.l > y.h ? x.l - y.h : y.l - x.h) / A4[g4]).toFixed(2), lo: x.l > y.h ? y.h : x.h, hi: x.l > y.h ? x.l : y.l });
        if (x.l > y.h && x.l - y.h >= 0.5 * A4[g4]) gaps4.push({ d: 1, lvl: y.h, from: x.t + 14400000, sz: (x.l - y.h) / A4[g4] }); else if (x.h < y.l && y.l - x.h >= 0.5 * A4[g4]) gaps4.push({ d: -1, lvl: y.l, from: x.t + 14400000, sz: (y.l - x.h) / A4[g4] }); g4++; }
      for (let q = gaps4.length - 1; q >= 0; q--) { const g = gaps4[q];
        if (b.t - g.from > 60 * 86400000) { gaps4.splice(q, 1); continue; }
        if (!(g.d > 0 ? b.l <= g.lvl + 0.02 : b.h >= g.lvl - 0.02)) continue;
        gaps4.splice(q, 1); if (globalThis.__dbg) globalThis.__dbg.push({ t: b.t, k: "gap", dir: g.d, lvl: g.lvl, sz: +g.sz.toFixed(2), from: g.from });
        // kísérlet (V.gapDca = min. résméret ATR-ben, V.gapDir: -1 csak short / 0 mindkét irány): nagy 4h gap zárása → DCA-s kör a Fő/Al1 számlán
        if (V.gapDca && g.sz >= V.gapDca && (!V.gapDir || g.d === V.gapDir)) { if (V.gapPre) { if (g.preT) commitPre(g.preT, b, `előre kitett limit ${f3(g.preT.legs[0].p)}`); }   // V.gapPre: a döntés az előző gyertya végén született
          else if (V.gapClose) openRk(g.d, b, b.c, null, V.gapX || 1, "Gapzárás DCA", `4h gap (${g.sz.toFixed(1)} ATR) zárva ${f3(g.lvl)} – a gyertya záróárán (mérés: ahogy a robot most belép)`, atr[i], TAKER_, curLines);   // mérés V.gapClose (2026-12-18)
          else openRk(g.d, b, g.lvl + g.d * 0.02, null, V.gapX || 1, "Gapzárás DCA", `4h gap (${g.sz.toFixed(1)} ATR) zárva ${f3(g.lvl)}`, atr[i], MAKER, curLines); }
        if (!cfg.safeAcc) continue;
        const st1 = cfg.stAt ? cfg.stAt(b.t) : 0, pd1 = cfg.pdAt ? cfg.pdAt(b.t) : 0;
        if (halted || V.noSB || st1 !== g.d || pd1 !== g.d || liveSub(cfg.safeAcc, g.d) >= 1) continue;
        const e = g.lvl + g.d * 0.02, legs = obLegs(b.t, g.d, e), unit = safeUnit(legs, cfg.safeAcc); if (unit <= 0) continue;
        const t = { id: ++id, acc: "SB", sub: cfg.safeAcc, safe: true, dir: g.d, legs, unit, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: b.t, window: "Biztos: gapzárás 4h",
          wkey: Math.floor(b.t / 300000), fvg: null, target: null, L: null, atr: atr[i], fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [], noTp1: true };
        const x0 = safeTp(g.d, e, cfg.cfLines ? cfg.cfLines(b.t) : []); setTp(t, x0.p, `${x0.why}`, b);
        trades.push(htfAdj(t, b)); logs.push({ key: t.wkey, idx: -1, t: b.t, fvg: null, placed: {}, miss: {}, log: [`4h gapzárás ${f3(g.lvl)} – ${side(g.d)} a ${cfg.safeAcc} számlán (1h supertrend és PD egyirányú), TP ${f3(t.tp.p)}`] });
        fill(t, 0, b, MAKER);
      }
    }
    // a fiók saját tőkéje az előző gyertya végén (a rács becsült görbéjével együtt); 20 % esés → vészfék
    { const pc = bars[i - 1].c; let eq = real; for (const t of [...live(), ...liveExt()]) if (t.state === "aktív") eq += t.dir * (pc - t.avg) * t.open;
      curve.push([bars[i - 1].t, eq]);
      // (2026-12-05) be- és kifizetés: a vészfék alapja a kezdőtőke + az addigi külső pénzmozgás (cfg.xferExt), így egy kivét nem „esés”
      const st0 = START + DEP.tot + (cfg.xferExt ? cfg.xferExt(bars[i - 1].t) : 0), tot = st0 + eq + (cfg.extEq ? cfg.extEq(bars[i - 1].t) : 0), h = tot < st0 * (1 - (cfg.halt ?? 0.2));
      if (h !== halted) { halted = h; halts.push({ t: b.t, on: h, eq: tot }); } }
    for (const [k, mm, monday] of OPENS) if (m === mm && (!monday || wd === 0)) lv[k] = (lvPrev[k] = lv[k] || lvPrev[k], { open: b.o, t: b.t, i15: m15.length + (c15 && c15.t !== Math.floor(b.t / 900000) * 900000 ? 1 : 0), fvg: null });
    // 15m gyertyák az 5m-ből; a nyitások első 15m FVG-je (a Milana szerint: a nyitógyertyával kezdődő is számít)
    const t15 = Math.floor(b.t / 900000) * 900000;
    if (!c15 || c15.t !== t15) c15 = { t: t15, o: b.o, h: b.h, l: b.l, c: b.c }; else { c15.h = Math.max(c15.h, b.h); c15.l = Math.min(c15.l, b.l); c15.c = b.c; }
    if (b.t + 300000 >= t15 + 900000) {
      m15.push(c15); c15 = null;
      const j = m15.length - 1;
      for (const [k, v] of Object.entries(lv)) if (!v.fvg && j - 2 > v.i15) {
        const x = m15[j], x2 = m15[j - 2];
        if (x.l > x2.h) v.fvg = [x2.h, x.l]; else if (x.h < x2.l) v.fvg = [x.h, x2.l];
        if (v.fvg) v.j = j;
      }
      // az ablak első 15m FVG-je (a jel): amelyik az ablakban válik ismertté
      if (win && !win.fvg && m15[j - 2] && m15[j].t >= win.t) {        // az FVG az ablakban derül ki (a 3. gyertyája az ablakban zár)
        const x = m15[j], x2 = m15[j - 2];
        if (x.l > x2.h) win.fvg = [x2.h, x.l]; else if (x.h < x2.l) win.fvg = [x.h, x2.l];
        if (win.fvg) win.log.push(`15m FVG ${win.fvg.map(f3).join(" – ")}`);
      }
    }
    // ablak
    const wi = WINDOWS.findIndex(([s, e]) => m >= s && m < e), wkey = Math.floor(b.t / 86400000) * 10 + wi;
    if (wi >= 0 && (!win || win.key !== wkey)) {
      win = { key: wkey, idx: wi, t: b.t, fvg: null, placed: {}, miss: {}, log: [] };
      logs.push(win);
    } else if (win && wi < 0) { win.tEnd = b.t; lastWin = win; win = null; }

    // Ázsia (20:00–00:00 NY) alatt nincs új silver bullet: a kezdetén a várakozó megbízások törlődnek (a nyitott pozíciók maradnak)
    const asia = m >= ASIA;
    if (asia && !wasAsia) for (const t of live()) if (t.state === "vár" && !(t.zs5 && V.zs5Asia)) { t.state = "lejárt"; t.closeT = b.t; wlog(t, `${side(t.dir)} törölve: Ázsia kezdődik`); }
    wasAsia = asia;

    const lines = cfg.cfLines ? cfg.cfLines(b.t) : []; curLines = lines;

    // V.mrRst (Zsófi, 2026-12-08 este – „ha nagy a gáz, összlebegő zárhat nullán, rács újrakezd”): ha a közös lebegő a közös tőke
    //  V.mrRst részénél (pl. 0,3) mélyebbre ment („nagy a gáz”), akkor amikor az összlebegő a zárási díjakkal együtt visszaér nullára,
    //  minden nyitott kör zár (piaci), a várakozók törlődnek, és a rács elölről indul a következő jeltől
    if (V.mr && V.mrRst) { const G = MRG || (MRG = { armed: false, n: 0 }), op = trades.filter(t => !t.ext && t.state === "aktív" && t.open > 0);
      if (op.length) { const fl = op.reduce((x, t) => x + t.dir * (b.c - t.avg) * t.open, 0), fee = op.reduce((x, t) => x + t.open * b.c * TAKER_, 0), eq = mrEq(op[0].sub, b.t);
        if (typeof V.mrRst === "number" && fl <= -V.mrRst * eq) G.armed = true;
        // V.mrRst = "bnc" (Zsófi, 2026-12-08: „ha olyan minta van, ami indokolja, illetve olyan gyertyadinamika … ha csak first bounce van,
        //  aminél tudjuk, hogy még nem állt meg a mozgás … mindkét irányba”): élesedik, ha a lebegő mínuszban van, és a vesztes oldal ellen
        //  (a) az utolsó 72 órában nagy mozgás volt (≥ 12 % / 24 óra vagy ≥ 15 % / 48 óra – a first bounce-detektor küszöbei), vagy
        //  (b) alakuló/kitört 4h/1D minta mutat tovább ellene (a célja legalább 3 %-ra az ártól)
        if (V.mrRst === "bnc" && fl < 0 && !G.armed) { const uL = op.filter(t => t.dir > 0).reduce((x, t) => x + (b.c - t.avg) * t.open, 0), uS = op.filter(t => t.dir < 0).reduce((x, t) => x + (t.avg - b.c) * t.open, 0), dl = uL <= uS ? 1 : -1;
          let big = false; const k = IHi.get(b.t + 300000) ?? null; if (k != null && k >= 120) for (let j = k; j > k - 72 && !big; j--) { let e24 = dl > 0 ? -Infinity : Infinity, e48 = e24; for (let q = j - 47; q <= j; q++) { const y = IH[q]; if (!y) continue; const v = dl > 0 ? y.h : y.l; e48 = dl > 0 ? Math.max(e48, v) : Math.min(e48, v); if (q > j - 24) e24 = dl > 0 ? Math.max(e24, v) : Math.min(e24, v); } const c = IH[j].c; if (dl * (e24 - c) / e24 >= 0.12 || dl * (e48 - c) / e48 >= 0.15) big = true; }
          const SN3 = mrSz(b.t + 300000), pat = SN3 && SN3.hyps.some(h => (h.tf === "4h" || h.tf === "1D") && h.dir === -dl && (h.state === "alakul" || h.state === "kitört") && h.target != null && -dl * (h.target - b.c) / b.c >= 0.03);
          if (big || pat) { G.armed = true; G.why = big ? "first bounce (nagy mozgás után)" : "ellenirányú 4h/1D minta"; } }
        if (G.armed && fl - fee >= 0) { for (const t of op) closePart(t, t.open, b.c, b, `rács újrakezd: az összlebegő nullán zár (${G.why || "nagy gáz"})`, TAKER_);
          for (const t of trades) if (!t.ext && t.state === "vár") { t.state = "lejárt"; t.closeT = b.t; } G.armed = false; G.n++; } }
      else G.armed = false; }
    if (V.evt) evtStep(i, b);
    if (V.pair) pairStep(i, b);
    if (V.ptpRe) for (const t of trades) if (t.reK != null && t.state === "aktív" && (t.filled || 0) > t.reK) {
      const sh = t.avg - t.reAvg0; t.reK = null; t.splitDone = false; t.noTp1 = false;
      if (d0ok(t, t.reTp)) setTp(t, t.reTp, "visszatöltés után: újra a TP1", b);
      if (V.ptpReS && t.dir * sh < 0) for (let j = t.filled; j < t.legs.length; j++) if (!t.legs[j].off) { t.legs[j].p += sh; t.legs[j].why = (t.legs[j].why || "") + ` (az átlaggal ${f3(sh)}-mal tolva)`; } }
    // élő kereskedések: belépő/DCA-k, TP, lejárat
    for (const t of live()) { if (t.msc || t.card) { if (t.state === "aktív" && t.filled < t.legs.length && (t.dir > 0 ? b.l <= t.legs[t.filled].p : b.h >= t.legs[t.filled].p)) fill(t, t.filled, b, MAKER); continue; }   // V.msc: a tömeges skalpot a mscStep kezeli (egy DCA, dinamikus TP, pozitív stop)
      const d = t.dir;
      if (t.state !== "vár" && t.state !== "aktív") continue;   // 2026-12-07 javítás (a független ellenőrző találta): ugyanabban a gyertyában már likvidált/lezárt kör nem tölthet DCA-t
      if (t.hg) continue;
      if (t.ido) { idoManage(t, b); continue; }
      if (t.v5k) { v5Manage(t, b); continue; }
      if (t.mr) { mrManage(t, b, i); continue; }
      if (t.anc) { ancManage(t, b, i); continue; }
      if (t.evt) { evtManage(t, b); continue; }   // eseménykereskedés (V.evt): saját belépő, 2 DCA, igazodó TP-k   // horgonyrendszer (V.anc): TP és DCA nélküli szélső kör, cseréje a következő 1D Volumatic OB-nál   // 2-2-es mobil rács (V.mr): saját lábak, TP1 60 % + következő kör, maradék pozitív stoppal a nagy célig   // v5 körök: csak a saját lábaik és a saját céljuk (a többi kilépési szabály nem vonatkozik rájuk)
      if (t.limExp && t.state === "vár" && b.t > t.limExp) { t.state = "lejárt"; t.closeT = b.t; continue; }
      if (t.notBefore && t.state === "vár" && b.t < t.notBefore) continue;   // a kitevő gyertyán nem tölthet (előretekintés)
      // (2026-12-17, Zsófi: „Dca igen meg pozitív stop, tp nem” + „B”) élesben a TÁVOLSÁG alapú DCA-lábak (gyors szabadulás, „x $ / x %” létra) a
      //  VALÓDI tőzsdei belépőtől számolnak: a belépő csúszásával eltolódnak; az árszinthez kötött lábak (nyílhegy, fix/mély szint, likvidációs szint,
      //  golden pocket, OB, minta-szint) a helyükön maradnak. A visszatesztben nincs valódi belépő: ott nem változik semmi.
      if (cfg.realEntry && t.filled >= 1 && !t.rShift) { const r = cfg.realEntry(t, RBT); if (r > 0) { t.rShift = true; const dl = r - t.fills[0].p;
        if (Math.abs(dl) > 1e-9) for (let k = t.filled; k < (t.legs || []).length; k++) { const L = t.legs[k]; if (L && /gyors szabadulás|^DCA\d+ \(\d+([.,]\d+)? ?(\$|%)\)$/.test(L.why || "")) { L.p += dl; L.why += ` (a valódi belépőhöz igazítva: ${dl > 0 ? "+" : ""}${f3(dl)})`; } } } }
      if (t.pt && t.hs != null && t.state === "aktív" && t.lastFill !== b.t && (d > 0 ? b.l <= t.hs : b.h >= t.hs)) { closePart(t, t.open, t.hs - d * 2 * tk, b, "stop (1 ATR)", TAKER_); continue; }
      if (t.rec) {
        if (t.filled < 2 && b.l <= t.legs[1].p - tk) { fill(t, 1, b); recTp(t, b); }
        if (subLiqCheck(t.sub, b)) continue;
        if (t.lastFill !== b.t && b.h >= t.tp.p + tk) { closePart(t, t.open, t.tp.p, b, "TP (a veszteség visszahozva + plusz)", MAKER); hstat.recWin++; const z = hstat.list.find(x => x.id === t.id); if (z) z.tpT = b.t; }
        continue;
      }
      // a belépő nem teljesül, amíg a szűrő tiltja (volumendivergencia, RSI/KDJ nélkül)
      if (t.state === "vár" && halted) continue;                       // vészfék: új belépő nem teljesül
      if (t.state === "vár" && (d > 0 ? b.l <= t.legs[0].p - tk : b.h >= t.legs[0].p + tk)) {
        // kísérlet (Zsófi, 2026-12-03 – „nem nyílhatna ilyen közel ennyi”): az SB-rács limitje a teljesülés pillanatában
        //  V.sbSpace (arány, pl. 0.04): nem teljesül, ha már van azonos irányú nyitott kör (bármelyik számlán) ennél közelebb
        //  V.sbVb: nem teljesül short erős V-visszapattanás alatt (és long erős V-tető alatt) – az utolsó 6 lezárt 1h gyertya alapján
        if (!t.rk && !t.safe && !t.ext && (V.sbSpace || V.sbVb)) { let why = null;
          if (V.sbSpace) { const near = trades.find(x => x !== t && !x.ext && x.dir === d && x.state === "aktív" && x.open > 0 && Math.abs(x.avg / t.legs[0].p - 1) < V.sbSpace); if (near) why = `túl közel egy azonos irányú nyitott körhöz (${near.window}, átlag ${f3(near.avg)})`; }
          if (!why && V.sbVb) { const F = fltPrep(), T = b.t + 300000, k = F.idx.get(T - T % 3600000); if (k != null) for (let q = k; q > k - 6 && q >= 0; q--) if (F.vb[q] === -d) { why = d < 0 ? "erős V-visszapattanás közben – short most nem" : "erős V-tető közben – long most nem"; break; } }
          if (why) { t.state = "lejárt"; t.closeT = b.t; wlog(t, `${side(d)} limit törölve: ${why}`); continue; } }
        const f = flt.check(b.t, d, lines);
        if (f) { if (!t.fLog) { t.fLog = true; wlog(t, `${side(d)} belépő kivárva: ${f.why}`); } continue; }
      }
      if (t.state === "vár" && t.L) { const x = tpFor(d, t.target, t.L); if (x.p !== t.tp2.p) { setTp(t, x.p, x.why, b); wlog(t, `${side(d)} TP frissítve → ${f3(x.p)} (${x.why})`); } }
      let filled = false;
      // zuhanásőr (V.dcaGuard = arány, pl. 0.06): ha az utolsó 1 órában az ár ennyit ment ellenünk, a DCA-lábak nem töltenek
      // „késként” – kivár, és az első fordulójelre (5m gyertya a mi irányunkba zár, az előző gyertya csúcsán/alján túl) piaci
      // áron tölti azokat a lábakat, amelyeken az ár már túl van (jobb áron, a zuhanás alján)
      if (GPD === "at" && t.state === "aktív") gpPlace(t, b);
      const DG = V.dcaGuard ?? cfg.dcaGuard;
      if (DG && t.state === "aktív" && t.filled >= 1 && t.filled < (t.swgN ?? 4) && !t.tp1Hit) {
        const p0 = bars[i - 1];
        if (!t.gWait && panicAt(i, d) >= DG) { t.gWait = true; wlog(t, `${side(d)} DCA kivárva: zuhanás ${Math.round(100 * panicAt(i, d))} % / 1 óra – fordulójelre tölt`); if (CD) crashPlace(t, b); }
        if (t.gWait && t.cm) while (t.filled < t.cm && (d > 0 ? b.l <= t.legs[t.filled].p - tk : b.h >= t.legs[t.filled].p + tk)) { crashCapLeg(t, t.filled); fill(t, t.filled, b); filled = true; }
        if (t.gWait && (!t.cm || t.filled >= t.cm)) {
          if (p0 && d * (b.c - b.o) > 0 && d * (b.c - (d > 0 ? p0.h : p0.l)) > 0) {
            t.gWait = false;
            while (t.filled < (t.swgN ?? 4) && d * (t.legs[t.filled].p - b.c) > 0) { t.legs[t.filled].p = b.c; t.legs[t.filled].why += " → jelre, piaci"; gpAdjust(t, t.filled, b.c, b); fill(t, t.filled, b, TAKER_); filled = true; }
            if (filled) wlog(t, `${side(d)} fordulójel: a kivárt DCA-k piaci áron ${f3(b.c)}`);
          }
        }
      }
      // kísérlet (V.dcaSig): a DCA-láb nem limitre tölt, hanem ha az ár már túl van rajta, az első jelre (utolsó lezárt 15m:
      // RSI < 30 vagy J < 0, shortnál > 70 / > 100) piaci áron – a mérés szerint ezek a jelek adnak kis, de stabil előnyt
      if (V.dcaSig && !t.gWait && t.state === "aktív" && t.filled >= 1) {
        while (!t.tp1Hit && t.filled < (t.swgN ?? 4) && d * (t.legs[t.filled].p - b.c) > 0) {
          const kq = i15.get(Math.floor((b.t + 300000) / 900000) * 900000 - 900000);
          if (kq == null || !(d > 0 ? r15[kq] < 30 || J15[kq] < 0 : r15[kq] > 70 || J15[kq] > 100)) break;
          t.legs[t.filled].p = b.c; t.legs[t.filled].why += " → jelre, piaci"; fill(t, t.filled, b, TAKER_); filled = true;
        }
      } else if (!t.gWait) while (!t.tp1Hit && t.filled < (t.swgN ?? 4) && (d > 0 ? b.l <= t.legs[t.filled].p - tk : b.h >= t.legs[t.filled].p + tk)) {
        // kísérlet (V.sbL4, Zsófi 2026-12-03 – tükör-mélypont): az SB-rács 4. lába nem limitre tölt a felrántás/zuhanás közepén,
        //  hanem kivár, amíg egy 5m gyertya a mi irányunkba zár – akkor piaci áron (a lassulás jele)
        if (V.bbWait && t.filled >= 1 && !t.safe && !t.ext) { const pb = bb4At(b.t + 300000);
          if (pb != null && (d > 0 ? pb < 0 : pb > 1)) { if (!t.bbW) { t.bbW = true; wlog(t, `${side(d)} DCA kivárva: a 4h a Bollinger-szalagon kívül sétál`); } break; }
          if (t.bbW) { t.bbW = false; while (t.filled < (t.swgN ?? 4) && d * (t.legs[t.filled].p - b.c) > 0) { const j = t.filled; t.legs[j].p = b.c; t.legs[j].why += " → a szalagba visszatérve, piaci"; fill(t, j, b, TAKER_); filled = true; } break; } }
        // kísérlet (V.dynDca, Zsófi 2026-12-04 – dinamikus méretezés): a távoli lábak (DCA2, DCA3) nem limitre töltenek, hanem kivárnak
        //  a mélypontjelig: 5m fordulógyertya (a mi irányunkba zár, az előző gyertya csúcsán/alján túl) + volumencsúcs (V.dynVol × az előző
        //  2 óra átlaga) vagy 15m RSI < 30 / J < 0 (shortnál > 70 / > 100). Akkor piaci áron, V.dynW súllyal (pl. 1-1,5-3,5-8) töltenek,
        //  és a TP a legközelebbi pluszra kerül (átlagár + V.dynTp × ATR) – gyors kilépés
        if (V.dynDca && t.filled >= 2 && !t.safe && !t.ext && !t.swg) {
          const p0 = bars[i - 1], rev = p0 && d * (b.c - b.o) > 0 && d * (b.c - (d > 0 ? p0.h : p0.l)) > 0;
          let vol = false; if (rev && V.dynVol) { let sv = 0, n = 0; for (let q = i - 25; q < i - 1; q++) if (q >= 0) { sv += bars[q].v || 0; n++; } vol = n > 0 && Math.max(b.v || 0, p0.v || 0) >= V.dynVol * sv / n; }
          const kq = i15.get(Math.floor((b.t + 300000) / 900000) * 900000 - 900000), osc = kq != null && (d > 0 ? r15[kq] < 30 || J15[kq] < 0 : r15[kq] > 70 || J15[kq] > 100);
          if (!(rev && (vol || osc))) { if (t.dynW !== t.filled) { t.dynW = t.filled; wlog(t, `${side(d)} DCA${t.filled} kivárva: még nincs mélypontjel`); } break; }
          const W = V.dynW || [1, 1, 2, 4];
          while (t.filled < (t.swgN ?? 4) && d * (t.legs[t.filled].p - b.c) > 0) { const j = t.filled; t.legs[j].units = W[j]; t.legs[j].p = b.c; t.legs[j].why += ` → mélypontjelre, piaci (${W[j]} egység)`; fill(t, j, b, TAKER_); }
          filled = true; t.dynNow = true; break; }
        if (V.sbL4 && t.filled === 3 && !t.rk && !t.safe && !t.ext) {
          if (!(d * (b.c - b.o) > 0 && d * (t.legs[3].p - b.c) > 0)) { if (!t.l4w) { t.l4w = true; wlog(t, `${side(d)} 4. láb kivárva: a mozgás még nem lassult`); } break; }
          t.legs[3].p = b.c; t.legs[3].why += " → lassulásra, piaci"; fill(t, 3, b, TAKER_); filled = true; break; }
        if (CD) crashCapLeg(t, t.filled); gpAdjust(t, t.filled, t.legs[t.filled].p, b); fill(t, t.filled, b); filled = true; }
      if (t.state !== "aktív") continue;
      if (HG && d > 0 && t.hgT && !t.trig) { const P20 = t.avg - HDROP + 0.1; if (b.l <= P20) { hedgeTrigger(t, P20, b); continue; } }
      if (t.sub && (V.subLiq ?? cfg.subLiq) && subLiqCheck(t.sub, b)) continue;
      if (t.rk && !t.fixTp) { if (filled) { const x = rkTp(d, t.avg, lines, b.t, cmeOpt(t.window, t.avg, t.atr)); setTp(t, x.p, x.why, b); wlog(t, `${side(d)} DCA után a TP → ${f3(x.p)} (${x.why})`); } }
      else if (filled && t.filled >= 2 && t.safe) { const x = safeTp(d, t.avg, lines); setTp(t, x.p, x.why, b); wlog(t, `${side(d)} DCA után a TP → ${f3(x.p)} (${x.why})`); }
      else if (filled && t.filled >= 2) { const be = 0.5 * (t.atr || 0.4); t.noTp1 = true; setTp(t, t.avg + d * be, `DCA után: átlagár + ½ ATR (${f3(be)} $)`, b); wlog(t, `${side(d)} DCA után a TP → ${f3(t.tp.p)} (átlagár ${f3(t.avg)} + ½ ATR)`); }
      if (filled && V.rescueSB && t.filled >= 4) setTp(t, t.avg * (1 + d * 0.0006), "mentőöv (minden láb kitelt)", b);
      if (!t.safe && !t.rk && !V.sbTpFix && !t.dynX) refreshTp1(t, b);
      // kísérlet (V.sbTpFix): az SB-rács kör fix céllal zár az átlagártól (pl. 2 $)
      if (V.sbTpFix && !t.safe && !t.rk && t.avg != null) { const p = t.avg + d * V.sbTpFix; if (!t.tp || Math.abs(t.tp.p - p) > 1e-9) setTp(t, p, `fix ${V.sbTpFix} $ az átlagártól`, b); }
      if (t.ptStop != null && t.open > 0 && (d > 0 ? b.l <= t.ptStop - tk : b.h >= t.ptStop + tk)) { closePart(t, t.open, gapPx(t.ptStop, d, b) - d * 2 * tk, b, "Mintakereskedés: a minta érvénytelen (stop)", TAKER_); continue; }
      if (V.hardStop && d * (b.c - t.avg) * t.open < -V.hardStop * (cfg.bal || 17000)) { closePart(t, t.open, b.c - d * 2 * tk, b, `vészkijárat (−${Math.round(V.hardStop * 100)} %)`, TAKER_); continue; }
      // kísérlet (V.dynB, Zsófi 2026-12-04 – „ahol mélypontot látok, ott nagyobb DCA, aztán gyorsan ki”): a lábak a szokott módon
      //  töltenek; ha a kör már legalább a DCA2-ig kitelt és mínuszban van, egy ERŐS mélypontjelre (lezárt 1h fordulógyertya: a mi
      //  irányunkba zár az előző 1h gyertya csúcsán/alján túl + előtte 1h RSI < 30 / > 70 + volumencsúcs ≥ 1,5 × a napi átlag)
      //  egyszer egy plusz láb nyílik piaci áron (V.dynB egység, de legfeljebb annyi, hogy további V.dynRoom (10 %) mozgásnál se
      //  fogyjon el a számla), és a TP a legközelebbi pluszra kerül (átlagár + V.dynTp × ATR)
      if (V.dynB && !t.dynBoost && t.state === "aktív" && t.filled >= 3 && !t.safe && !t.ext && !t.hg && !t.ido && !t.rec && t.sub && d * (b.c - t.avg) < 0) {
        const T = b.t + 300000; if (T % 3600000 === 0) { const H = dynH(), k = H.ix.get(T - 3600000);
          if (k != null && k > 25) { const h = H.a[k], h0 = H.a[k - 1], rv = d * (h.c - h.o) > 0 && d * (h.c - (d > 0 ? h0.h : h0.l)) > 0;
            const ex = d > 0 ? Math.min(H.r[k - 1], H.r[k - 2]) < 30 : Math.max(H.r[k - 1], H.r[k - 2]) > 70;
            let sv = 0; for (let q = k - 25; q < k - 1; q++) sv += H.a[q].v; const vc = Math.max(h.v, h0.v) >= 1.5 * sv / 24;
            // V.dynSig (a mélypont-elemzés alapján, 2026-12-04): a két jelkombó, ami mindkét éven tartotta magát – (A) negatív funding
            //  + a BTC kevesebb mint fele annyit esett 24 óra alatt (HYPE-specifikus esés, a shortok zsúfoltak); (B) 1h J < 0 + az ár a
            //  teljes eddigi tartomány meridiánja alatt. Csak esésben (a 24 órás csúcs alatt legalább 8 %).
            let sg = rv && ex && vc;
            if (V.dynSig) { const c24 = Math.max(...H.a.slice(k - 23, k + 1).map(x => x.h)), dh = h.c / c24 - 1; sg = false;
              if (d > 0 && dh <= -0.08) { const fr = FUND ? FUND[T - 3600000] ?? FUND[String(T - 3600000)] : null, bb = dynBtc(T);
                const A = fr != null && fr < 0 && bb != null && bb > dh / 2, Bm = H.J[k] < 0 && h.c < (H.mx[k] + H.mn[k]) / 2; sg = A || Bm; if (sg) t.dynWhy = A ? "negatív funding + HYPE-specifikus esés" : "1h J < 0 a meridián alatt"; } }
            if (sg) { const P = b.c, R = V.dynRoom ?? 0.1, Pw = P * (1 - d * R), room = eqAt(t.sub, Pw) - mmAt(t.sub, Pw), qmax = room / (R * P + 0.01 * Pw);
              const q = Math.min(V.dynB * t.unit, Math.max(0, qmax)); t.dynBoost = true;
              if (q > 0) { const fee = q * P * TAKER_; rsAdd(t, -(fee)); { const na = t.open > 0 ? (t.avg * t.open + q * P) / (t.open + q) : P; t.qty += q; t.open += q; t.avg = na; t.cost = na * t.qty; } t.lastFill = b.t; t.fees += fee;
                t.fills.push({ t: b.t, p: P, qty: q, why: "mélypont-láb", fee }); real -= fee; events.push({ t: b.t, acc: "SB", sub: t.sub, pnl: -fee, trade: t.id, why: `SB ${side(d)} mélypont-láb díj` });
                wlog(t, `${side(d)} mélypont-láb ${f3(q)} db piaci ${f3(P)} (${t.dynWhy || "1h fordulógyertya, RSI, volumencsúcs"})`); t.dynNow = true; } } } } }
      if (t.dynNow) { t.dynNow = false; if (V.dynTp) { t.dynX = true; setTp(t, t.avg + d * V.dynTp * (t.atr || atr[i]), `gyors kilépés: átlagár + ${V.dynTp} ATR (mélypontjeles DCA után)`, b); } }
      const BE = S3 ? (V.sbBE ?? 0.5) : V.sbBE;
      if (BE != null && filled) t.be = null;                           // DCA után az új átlagárhoz kell újra elérnie
      // v3.0: az ablak után (London után is) a TP a közelebbi mai vagy tegnapi ablak-FVG széle lehet, ha közelebb van
      if (S3 && !t.safe && !t.rk && !V.sbTpFix && t.state === "aktív" && (b.t + 300000) % 900000 === 0 && b.t > t.from + 3600000) {
        let best = null;
        if (cfg.arrowTips) for (const x of cfg.arrowTips(b.t)) { const p2 = x.p - d * 2 * tick; if (d * (p2 - t.avg) >= Math.max(FL(0.3, t.avg), t.avg * (MAKER + TAKER_) * 2) && d * (t.tp.p - p2) > 2 * tick && (!best || d * (p2 - best.p) < 0)) best = { p: p2, why: `${x.why} – közelebbi cél (fordulópont)` }; }
        for (const src of [lv, lvPrev]) for (const k of TARGET) { const L2 = src[k]; if (!L2 || !L2.fvg) continue; const ed = d > 0 ? L2.fvg[0] : L2.fvg[1], p2 = ed - d * 2 * tick;
          if (d * (p2 - t.avg) >= Math.max(FL(0.3, t.avg), t.avg * (MAKER + TAKER_) * 2) && d * (t.tp.p - p2) > 2 * tick && (!best || d * (p2 - best.p) < 0)) best = { p: p2, why: `${k} FVG ${f3(ed)}${src === lvPrev ? " (tegnapi)" : ""} – közelebbi cél az ablak után` }; }
        if (best) { setTp(t, best.p, best.why, b); t.noTp1 = true; wlog(t, `${side(d)} TP → ${f3(best.p)} (${best.why})`); }
      }
      if (V.patTp && !t.pt && t.tp && t.avg != null) {
        const mn = Math.max(0.3 * (t.atr || 0.4), t.avg * (MAKER + TAKER_) * 2), x = ptPending(b.t, d).filter(o => d * (o.tgt - t.avg) >= mn && d * (t.tp.p - o.tgt) > 2 * tick).sort((p, q) => d * (p.tgt - q.tgt))[0];
        if (x && Math.abs(x.tgt - t.tp.p) > 1e-9) { setTp(t, x.tgt, `mintacél (${x.why}) – közelebbi kilépő`, b); t.noTp1 = true; t.tp1 = null; wlog(t, `${side(d)} TP → ${f3(x.tgt)} (mintacél: ${x.why})`); }
      }
      // kísérlet (V.maxAge = nap, V.ageExit = "be" | "cut"): a túl régóta nyitott DCA-s kör – "be": a cél az átlagár + díjak
      // (nullszaldós kiszállás az első visszatéréskor), "cut": piaci zárás a határidőn (a veszteség realizálva)
      if (t.gpTp != null && filled && d * (t.gpTp - posStop(ravg(t), d)) > 0) { setTp(t, t.gpTp, `golden pocket (10/10, friss) – az átlagár ide hozva`, b); t.noTp1 = true; t.tp1 = null; }
      if (t.ageBE && filled) { const p = posStop(ravg(t), d); setTp(t, p, `időkorlát: nullszaldó + díj (DCA után)`, b); t.noTp1 = true; t.tp1 = null; }
      // kísérlet (V.trimAge = nap, V.trimPct; Zsófi, 2026-12-02 – „tehercsökkentés”): a régóta nyitott DCA-s kör a visszapattanásoknál
      // leadja a legutóbbi DCA-lábakat (a legutóbb töltöttet először), ha az ár a láb töltési ára fölé ér V.trimPct-vel (alapból 1 %);
      // a belépő mennyisége megmarad, az a szokásos (nullszaldós / TP) célnál zár. A leadott láb nem töltődik újra.
      if (t.hs && t.state === "aktív" && t.open > 0 && !t.ext && (d > 0 ? b.l <= t.hs : b.h >= t.hs)) {
        const px = d > 0 ? Math.min(t.hs, b.o) : Math.max(t.hs, b.o); closePart(t, t.open, px, b, `stop a ${V.maxDca ?? 3}. DCA után (${f3(t.hs)})`, TAKER_);
        for (const l of t.legs) { l.off = true; l.units = 0; } t.reLegs = []; continue; }
      const TRA = V.trimAge ?? cfg.trimAge;
      // V.trimStr (Zsófi, 2026-12-05 – „a tehermentesítést ne kösd időhöz, mozgáserősség alapú”): a tehermentesítés akkor is
      //  bekapcsol (és bekapcsolva marad a kör végéig), ha az ellenünk menő mozgás az utolsó V.trimWin 5m gyertyában (alap 288 = 24 óra)
      //  legalább V.trimStr arányú (long: a csúcstól a mostani aljig) – a kor (V.trimAge) helyett vagy mellett (V.trimAgeOff: csak erősség)
      if (V.trimStr && !t.trimStrOn && t.state === "aktív" && t.filled >= 1) { const W = V.trimWin ?? 288; let x = d > 0 ? -Infinity : Infinity;
        for (let k = Math.max(0, i - W + 1); k <= i; k++) x = d > 0 ? Math.max(x, bars[k].h) : Math.min(x, bars[k].l);
        const mv = d > 0 ? (x - b.l) / x : (b.h - x) / x; if (mv >= V.trimStr) { t.trimStrOn = true; wlog(t, `${side(d)} erős ellenmozgás (${Math.round(mv * 100)} % / ${Math.round(W / 12)} óra) – tehermentesítés bekapcsolva`); } }
      // V.xtr (Zsófi: „egy igazán szélső helyen még egy entrykör”): a kör kap egy szélső belépőt a nagy tartomány V.xtrExt (1,25)
      //  kiterjesztésén (V.xtrOb: a közeli napi order blokkra igazítva), mérete a kör összes lábának V.xtrX-szerese (alap 1)
      if (V.xtr && !t.xtrSet && t.state === "aktív" && t.sub && !t.ext && !t.hg && t.legs && t.filled >= 1 && (cfg.bars4h || []).length) { t.xtrSet = true;
        let H = -Infinity, L = Infinity; const from = t.from - (V.merLook ?? 60) * 86400000;
        for (const x of cfg.bars4h) { if (x.t + 14400000 > t.from) break; if (x.t >= from) { H = Math.max(H, x.h); L = Math.min(L, x.l); } }
        if (H > L) { const R = H - L; let P = d > 0 ? H - (V.xtrExt ?? 1.25) * R : L + (V.xtrExt ?? 1.25) * R;
          if (V.xtrOb && cfg.ob1dAt) { const c = cfg.ob1dAt(b.t + 300000, d).filter(o => Math.abs(o - P) <= 0.1 * R).sort((x, y) => Math.abs(x - P) - Math.abs(y - P))[0]; if (c != null) P = c; }
          const last = t.legs[t.legs.length - 1].p, q = t.legs.reduce((y, l) => y + (l.units || 0), 0) * t.unit * (V.xtrX ?? 1);
          if (P > 0 && d * (last - P) > 0 && q > 0) { (t.reLegs = t.reLegs || []).push({ p: P, q, xtr: true }); wlog(t, `${side(d)} szélső belépő kihelyezve ${f3(P)} (${f3(q)} db)`); } } }
      if (TRA && t.state === "aktív" && t.lastFill !== b.t && (t.trimStrOn || (!V.trimAgeOff && b.t - t.from > TRA * 86400000)) && !t.ext && !t.hg && !t.ido && !t.rec) {
        const tp = V.trimPct ?? cfg.trimPct ?? 0.01; t.trimDone = t.trimDone || 0;
        const dca = t.fills.slice(1).filter(f => f.qty > 0), first = t.fills[0] ? t.fills[0].qty : 0;
        for (let j = dca.length - 1 - t.trimDone; j >= 0; j--) { const f = dca[j], px = f.p * (1 + d * tp);
          if (d > 0 ? b.h < px + tk : b.l > px - tk) break;
          const q = Math.min(f.qty, t.open - first); if (!(q > 0)) break;
          closePart(t, q, px, b, `tehercsökkentés: a DCA-láb (${f3(f.p)}) leadva ${Math.round(tp * 100)} %-kal fölötte`, MAKER); t.trimDone++; t.trimN = (t.trimN || 0) + 1; if (t.trimT == null) t.trimT = b.t; if (V.trueBe) t.be = null;
          // V.trimRe (pl. 0.06): a leadott láb újra kihelyezve mélyebben – a töltési ára alatt ennyivel (Zsófi: „még egyszer meg lehet dcázni mélyen”)
          const RE = V.trimRe ?? cfg.trimRe; if (RE != null && !V.trimNoRe && t.state === "aktív" && !(V.reMax != null && (t.reN || 0) >= V.reMax))   // V.reMax: körönként legfeljebb ennyi újra-DCA (2026-12-10)
            (t.reLegs = t.reLegs || []).push({ p: f.p * (1 - d * RE), q: q * (V.trimReX ?? cfg.trimReX ?? 1) }); }
        if (t.state !== "aktív") continue;
      }
      // V.resv (Zsófi, 2026-12-05 – „nem DCA tovább, plusz egy-egy entry alul és legalul”): veszélyben a kör nem tölt tovább a
      //  rendes DCA-lábain; a ki nem töltött lábak mennyisége két tartalék belépőbe kerül: „alul” a nagy tartomány 0,786-os szintjén,
      //  „legalul” az 1,25-ös kiterjesztésen (longnál a 60 napos 4h csúcs–mély tartományból a kör nyitásakor, shortnál tükörben);
      //  V.resvOb: a szinthez közeli (± 0,1 tartomány) napi order blokkra igazítva. Veszély: a számla tőkéje a saját tőkéje
      //  V.resvEq (0,6) része alá esik, VAGY az ár az első lábtól V.resvPx-szel (35 %) ellenünk ment. Arány: V.resvSplit (1/3 – 2/3).
      if (V.resv && !t.resvOn && t.state === "aktív" && t.sub && !t.ext && t.legs && t.filled >= 1 && t.filled < t.legs.length) {
        const eq0 = base(t.sub, b.t) + (realSub[t.sub] || 0), w = d > 0 ? b.l : b.h, l0 = t.legs[0].p;
        const bad = eqAt(t.sub, w) / eq0 <= (V.resvEq ?? 0.6) || d * (l0 - w) / l0 >= (V.resvPx ?? 0.35);
        const H4 = cfg.bars4h || [];
        if (bad && H4.length) { let H = -Infinity, L = Infinity; const from = t.from - (V.merLook ?? 60) * 86400000;
          for (const x of H4) { if (x.t + 14400000 > t.from) break; if (x.t >= from) { H = Math.max(H, x.h); L = Math.min(L, x.l); } }
          if (H > L) { const R = H - L, lvl = f => d > 0 ? H - f * R : L + f * R;
            const snap = p => { if (!V.resvOb || !cfg.ob1dAt) return p; const c = cfg.ob1dAt(b.t + 300000, d).filter(o => Math.abs(o - p) <= 0.1 * R && d * (w - o) > 0).sort((x, y) => Math.abs(x - p) - Math.abs(y - p))[0]; return c ?? p; };
            const P1 = snap(lvl(0.786)), P2 = snap(lvl(V.resvExt ?? 1.25)); const S = V.resvSplit ?? 1 / 3;
            let U = 0; for (let k = t.filled; k < t.legs.length; k++) { U += (t.legs[k].units || 0) * t.unit; t.legs[k].units = 0; t.legs[k].off = true; t.legs[k].p = d > 0 ? -1 : 1e12; }
            const out = []; if (d * (w - P1) > 0) out.push({ p: P1, q: U * S, resv: "alul" });
            out.push({ p: P2, q: out.length ? U * (1 - S) : U, resv: "legalul" });
            if (U > 0) { t.resvOn = true; (t.reLegs = t.reLegs || []).push(...out.filter(r => d * (w - r.p) > 0 && r.p > 0));
              wlog(t, `${side(d)} veszély – nincs tovább DCA; tartalék belépők: ${out.map(r => `${r.resv} ${f3(r.p)} (${f3(r.q)} db)`).join(", ")}`); } } }
      }
      if (t.reLegs && t.reLegs.length && t.state === "aktív" && t.lastFill !== b.t) for (let j = t.reLegs.length - 1; j >= 0; j--) { const r = t.reLegs[j];
        if (d > 0 ? b.l <= r.p - tk : b.h >= r.p + tk) { { const eqA = sizeEq(t.sub, b.t), used = trades.filter(x => !x.ext && x.sub === t.sub && x.state === "aktív").reduce((y, x) => y + x.open * r.p, 0); r.q = Math.max(0, Math.min(r.q, (10 * eqA - used) / r.p));
            // V.reCap (2026-12-07, a koncentráció javítása): az újra-DCA / tartalék / szélső belépő is a krach-keretbe tartozik – a számla azonos irányú
            //  köreinek stresszveszteségével együtt sem lépheti át a tőke crashEq-részét (eddig csak a 10×-es tőkeáttét korlátozta; a B-utakon ez vitte 20 %-ra)
            if (V.reCap && t.sub) { const cur = trades.filter(x => !SAJ(x, t.card) && !x.ext && !x.hg && (!x.hegy || !!t.hegy) && x.sub === t.sub && x.dir === d && (x.state === "aktív" || x.state === "vár")).reduce((y, x) => y + Math.max(0, crashLoss(x, r.p)), 0);
              const per = crashLoss({ dir: d, legs: [{ p: r.p, units: 1 }], unit: 1, filled: 0, open: 0, crashRef: t.crashRef ?? t.legs[0].p }, r.p);
              if (per > 0) { const q0 = r.q; r.q = Math.max(0, Math.min(r.q, ((V.crashEq ?? cfg.crashEq ?? 0.9) * eqA - cur) / per)); if (r.q < q0) wlog(t, `${side(d)} újra-DCA a krach-kerethez csökkentve: ${f3(q0)} → ${f3(r.q)} db`); } } }
          r.p = d > 0 ? Math.min(r.p, b.o) : Math.max(r.p, b.o);   // JAVÍTVA 2026-12-10 (független ellenőrző): ha a gyertya a limiten túl nyit, a limit a nyitóáron teljesül (nem a gyertyán kívül)
          const fee = r.q * r.p * MAKER; rsAdd(t, -(fee)); const na = (t.avg * t.open + r.q * r.p) / (t.open + r.q); t.qty += r.q; t.open += r.q; t.avg = na; t.cost = na * t.qty; t.fees += fee; t.lastFill = b.t;   // a NYITOTT rész átlaga (a részzárások után). JAVÍTVA 2026-12-05: a t.lastFill = b.t eddig a megjegyzésben volt → egy gyertyán több újra-DCA is töltött (dupla töltések)
          t.fills.push({ t: b.t, p: r.p, qty: r.q, why: "újra-DCA", fee }); real -= fee; events.push({ t: b.t, acc: "SB", sub: t.sub, pnl: -fee, trade: t.id, why: "újra-DCA díj" }); t.trimDone = Math.max(0, t.trimDone - 1); t.reN = (t.reN || 0) + 1;
          wlog(t, `${side(d)} újra-DCA mélyen ${f3(r.p)} (${f3(r.q)} db)`); t.reLegs.splice(j, 1); filled = true; break; } }   // egy gyertyán legfeljebb egy újra-DCA
      // kísérlet (Zsófi, 2026-12-12 – reális költséggel a V-visszapattanás long 52 napig beragadt és likvidált): a V.cutW ablakú (alap
      //  „V-visszapattanás”) kör kijárata – V.cutDays: ennyi nap után piaci zárás; V.cutPct: zárás, ha az ár az átlagártól ennyi aránnyal ellenünk megy
      if ((V.cutDays || V.cutPct) && t.state === "aktív" && t.open > 0 && new RegExp(V.cutW || "V-visszapattanás").test(t.window || "")) {
        if (V.cutDays && b.t - t.from > V.cutDays * 86400000) { closePart(t, t.open, b.c - d * 2 * tk, b, `kijárat: ${V.cutDays} nap után zárás`, TAKER_); continue; }
        if (V.cutPct && d * (b.c - t.avg) <= -V.cutPct * t.avg) { closePart(t, t.open, b.c - d * 2 * tk, b, `kijárat: ${Math.round(V.cutPct * 100)} % ellenünk – zárás`, TAKER_); continue; } }
      const MAXAGE = V.maxAge ?? cfg.maxAge, AGEX = V.ageExit ?? cfg.ageExit;
      if (MAXAGE && !t.ageDone && t.state === "aktív" && t.filled >= 1 && b.t - t.from > MAXAGE * 86400000) { t.ageDone = true;
        if (AGEX === "cut") { closePart(t, t.open, b.c - d * 2 * tk, b, `időkorlát (${MAXAGE} nap) – zárás`, TAKER_); continue; }
        const p = posStop(ravg(t), d); setTp(t, p, `időkorlát (${MAXAGE} nap): nullszaldó + díj`, b); t.noTp1 = true; t.tp1 = null; t.ageBE = true; wlog(t, `${side(d)} időkorlát: TP → ${f3(p)}`); }
      if (t.lastFill === b.t) continue;
      if (V.anchor && t.anchor) { if (t.sub && (V.subLiq ?? cfg.subLiq)) subLiqCheck(t.sub, b); continue; }   // a horgonynak nincs TP-je és stopja (a likvidáció-ellenőrzés marad)
      const hit = p => d > 0 ? b.h >= p + tk : b.l <= p - tk;
      if (t.rk) { t.xLo = Math.min(t.xLo ?? Infinity, b.l); t.xHi = Math.max(t.xHi ?? -Infinity, b.h); if (t.mfeF !== t.lastFill) { t.mfe = 0; t.mfeF = t.lastFill; } t.mfe = Math.max(t.mfe || 0, d * ((d > 0 ? b.h : b.l) - t.avg)); }
      if (t.be2 != null && t.be2F !== t.lastFill) t.be2 = null;               // DCA után a pozitív stop az új átlagárhoz újra kell
      // V.d1Inv (arány, pl. 0.15): az 1D mintacél-forduló érvénytelenítése – ha az ár ennyivel túlmegy a célon, a kör zár (biztosítás)
      if (t.d1 && V.d1Inv && t.d1tgt) { const lim = t.d1tgt * (1 - d * V.d1Inv); if (d < 0 ? b.h >= lim : b.l <= lim) { closePart(t, t.open, lim + (d < 0 ? 2 : -2) * tk, b, `érvénytelenítés: az ár ${Math.round(V.d1Inv * 100)} %-kal túlment az 1D célon`, TAKER_); continue; } }
      if (t.cmeFill && V.cmeExit && b.t + 300000 >= t.cmeFill && t.state === "aktív" && (V.cmeExit === "all" || d * (b.c - t.avg) >= t.avg * (MAKER + TAKER_) * 2)) { t.cmeFill = null; closePart(t, t.open, b.c, b, "a BTC kitöltötte a CME-rést", TAKER_); continue; }
      if (t.wl && t.wlI < t.wlN && hit(t.wl[t.wlI])) { const k = t.wlI, left = t.wlN - k, px = t.wl[k]; closePart(t, left > 1 ? t.open / left : t.open, px, b, `W-létra TP${k + 1}`, MAKER); t.wlI++; if (t.state !== "aktív") continue;
        if (k === 0) { t.tp1Hit = true; t.splitDone = true; t.be2 = posStop(ravg(t), d); t.be2T = b.t; t.be2F = t.lastFill; } setTp(t, t.wl[t.wlI], `W-létra TP${t.wlI + 1}`, b); continue; }
      // kísérlet V.milTp (Zsófi, 2026-12-14 – „futtasd le ezeket a tp-ket … milana indikátorvonalaival is (5m)”, „a tp miatt írom”): a kör első
      //  bárján a TP (V.milTp = "full") vagy a rész-TP (V.milTp = "part", V.milTpS rész, alap 50 %) a belépés irányában a legközelebbi 5 perces
      //  Milana-vonalra / -FVG-szélre kerül, ha az legalább V.milTpMin (alap 0,5 %) távolságra van és közelebb, mint a mostani cél.
      //  Előretekintés nélkül: a vonal a nyitógyertyától él, az FVG a harmadik gyertyája zárásától.
      if (V.milTp && t.rk && !t.milSet && t.state === "aktív" && t.filled >= 1 && t.tp) { t.milSet = true;
        const L = milNear(d, t.avg, b.t + 300000);
        if (L && d * (t.tp.p - L.p) > 0) { const why = `Milana 5m: ${L.n} ${f3(L.p)}`;
          if (V.milTp === "full") { setTp(t, L.p, why, b); t.noTp1 = true; t.tp1 = null; wlog(t, `${side(d)} TP → ${f3(L.p)} (${why})`); }
          else if (!t.ptp) { t.ptp = { p: L.p, share: V.milTpS ?? 0.5, why: `rész-TP (${why})` }; wlog(t, `${side(d)} rész-TP → ${f3(L.p)} (${why})`); } } }
      if (t.ptp && !t.ptpDone && hit(t.ptp.p)) { closePart(t, t.open * t.ptp.share, t.ptp.p, b, t.ptp.why || "részleges TP a likviditásnál", MAKER); t.ptpDone = true; t.be2 = trueBe(t, b.t, b.c) ?? posStop(ravg(t), d); t.be2T = b.t; t.be2F = t.lastFill; if (t.state !== "aktív") continue; }
      else if (t.be2 != null && !(V.sigNoBE && rkScope(t)) && b.t > t.be2T && (d > 0 ? b.l <= t.be2 - tk : b.h >= t.be2 + tk)) { closePart(t, t.open, gapPx(t.be2, d, b) - d * 2 * tk, b, "pozitív stop (rész-TP után)", TAKER_); continue; }
      // kísérlet (V.bnc = min. nyereség az átlagártól, pl. 0.01; Zsófi, 2026-12-03 – „mint egy dallamra táncolni”): a KDJ-csoport köre
      // a felpattanás tetején zár, ha a lezárt 15m gyertya fordulót mutat (hosszú kanóc a mi irányunkban + a test a gyertya túlsó felében,
      // vagy elnyelő gyertya), és – V.bncJ – a 15m J túlvett (long: > V.bncJ, short: < 100 − V.bncJ); V.bnc5: az 5m gyertya is fordul
      // (az előző 5m alja / csúcsa alatt / fölött zár); V.bncVol: a fordulógyertya volumene ≥ a 20 gyertyás átlag × V.bncVol.
      // V.bncRev: a zárással egyszerre ellenirányú kör (méret-arány); V.revPart: annak részleges TP-je a likviditásnál
      if (t.utInv != null && t.state === "aktív" && t.open > 0 && (b.t + 300000) % 900000 === 0 && d * (b.c - t.utInv) < 0) { closePart(t, t.open, b.c, b, `Elliott-érvénytelenítés (${f3(t.utInv)}) – záró túl rajta`, TAKER_); continue; }
      // kísérlet V.wrs (Zsófi, 2026-12-15 – „pluszban kijön a rosszabbik kör, esetleg poz stoppal”): ha egy később nyílt, azonos irányú, jobb átlagú
      //  kör fut V.wrsD [4 %]-on belül, a rosszabbik kör kiszáll: 1 = limit az átlag + V.wrsP [0,3 %]-nál; 2 = pozitív stop ott, miután az ár elérte az átlag + V.wrsQ [1 %]-ot
      if (V.wrs && t.state === "aktív" && t.open > 0 && !t.ext && !t.hg && t.fills.length && trades.some(x => x !== t && !x.ext && !x.hg && x.dir === d && x.state === "aktív" && x.open > 0 && x.fills.length && x.fills[0].t > t.fills[0].t && d * (t.avg - x.avg) > 0 && Math.abs(t.avg - x.avg) / t.avg < (V.wrsD ?? 0.04))) {
        const lv = t.avg * (1 + d * (V.wrsP ?? 0.003));
        if (V.wrs === 1) { if (d > 0 ? b.h >= lv : b.l <= lv) { closePart(t, t.open, d > 0 ? Math.max(lv, b.o) : Math.min(lv, b.o), b, "a rosszabbik kör pluszban kiszáll (jobb, újabb kör fut mellette)", MAKER); continue; } }
        else { const q = t.avg * (1 + d * (V.wrsQ ?? 0.01)); if (d > 0 ? b.h >= q : b.l <= q) t.wrsA = true;
          else if (t.wrsA && (d > 0 ? b.l <= lv : b.h >= lv)) { closePart(t, t.open, gapPx(lv, d, b), b, "a rosszabbik kör pozitív stopja (jobb, újabb kör fut mellette)", TAKER_); continue; } } }
      // kísérlet V.trend (2026-12-14 – trendkövető ág): a kör csak követő stoppal zár – a lezárt 4h gyertyán, ha a záró a kör óta elért
      //  legjobb ár − V.trM [3] × ATR(14, 4h) alatt van (short tükrözve); TP és DCA nincs, a gyors kilépések nem vonatkoznak rá
      if (t.trF && t.state === "aktív") { t.trX = t.trX == null ? b.c : d > 0 ? Math.max(t.trX, b.h) : Math.min(t.trX, b.l);
        if ((b.t + 300000) % 14400000 === 0) { const B = cfg.bars4h || []; let k = B.length - 1; while (k >= 0 && B[k].t + 14400000 > b.t + 300000) k--;
          if (k > 15) { let a = 0; for (let q = k - 13; q <= k; q++) a += Math.max(B[q].h - B[q].l, Math.abs(B[q].h - B[q - 1].c), Math.abs(B[q].l - B[q - 1].c)); a /= 14;
            const st = t.trX - d * (V.trM ?? 3) * a; if (d * (b.c - st) <= 0) { closePart(t, t.open, b.c, b, `követő stop: ${f3(st)} (a legjobb ár ${f3(t.trX)} − ${V.trM ?? 3} × 4h ATR)`, TAKER_); continue; } } } }
      // kísérlet V.sigExit (Zsófi, 2026-12-14 – „Igen”: jelre záró maradék): a KDJ-csoport köre NEM a fordulógyertyán zár, hanem ellenirányú
      //  indikátorjelre: "rsi" = a lezárt 15m RSI és J ellenkező szélsőértéke (long: RSI ≥ V.sigR [70] és J ≥ V.sigJ [85], short tükrözve),
      //  nyereségben (≥ a díjak) – a TP, a DCA és (V.sigNoBE nélkül) a pozitív stop változatlan
      if (V.sigExit === "rsi" && rkScope(t) && t.state === "aktív" && (b.t + 300000) % 900000 === 0) { const k = i15.get(b.t + 300000 - 900000);
        if (k != null) { const R = r15[k], J = J15[k], hR = V.sigR ?? 70, hJ = V.sigJ ?? 85;
          if ((d > 0 ? R >= hR && J >= hJ : R <= 100 - hR && J <= 100 - hJ) && d * (b.c - t.avg) >= t.avg * (MAKER + TAKER_) * 2 && (trueBe(t, b.t, b.c) == null || d * (b.c - trueBe(t, b.t, b.c)) >= 0)) {
            closePart(t, t.open, b.c, b, `jelre zárás: 15m RSI ${Math.round(R)} · J ${Math.round(J)} (ellenjel)`, TAKER_); continue; } } }
      //  "of" = order flow delta-divergencia a lezárt 15m-en: az ár új V.sigN [12] gyertyás csúcsa (long) / alja (short), de az összesített delta (CVD)
      //  nem erősíti meg (alacsonyabb, mint az előző csúcsnál) – nyereségben (≥ a díjak) zárja a maradékot; ahol nincs OF-adat, nincs jel
      if (V.sigExit === "of" && OF15 && rkScope(t) && t.state === "aktív" && (b.t + 300000) % 900000 === 0) { const k = i15.get(b.t + 300000 - 900000), N = V.sigN ?? 12;
        if (k != null && k >= N && OF15.cv[k] != null) { let j = -1; for (let q = k - N; q < k; q++) if (j < 0 || d * ((d > 0 ? b15[q].h : b15[q].l) - (d > 0 ? b15[j].h : b15[j].l)) > 0) j = q;
          const px = x => d > 0 ? x.h : x.l;
          if (OF15.cv[j] != null && d * (px(b15[k]) - px(b15[j])) > 0 && d * (OF15.cv[k] - OF15.cv[j]) < 0 && (!V.sigDl || d * OF15.dl[k] < 0)
            && d * (b.c - t.avg) >= t.avg * (MAKER + TAKER_) * 2) { closePart(t, t.open, b.c, b, `jelre zárás: OF delta-divergencia (15m, CVD ${Math.round(OF15.cv[k] - OF15.cv[j])})`, TAKER_); continue; } } }
      //  "mil" = ha a kör a fordulógyertya-küszöbig (V.bnc) nyereségben járt, a maradék célja a következő Milana-szint az ár előtt (lezárt 15m-en kijelölve, előretekintés nélkül)
      if (V.sigExit === "mil" && rkScope(t) && t.state === "aktív") {
        if (t.sigL && b.t > t.sigLT && hit(t.sigL.p)) { closePart(t, t.open, t.sigL.p, b, `jelre zárás: Milana 5m ${t.sigL.n} ${f3(t.sigL.p)}`, MAKER); continue; }
        if (!t.sigL && (b.t + 300000) % 900000 === 0 && t.mfe >= (V.bnc ?? 0.01) * t.avg) { const ref = d > 0 ? Math.max(b.c, t.avg) : Math.min(b.c, t.avg);
          const L = milNear(d, ref, b.t + 300000); if (L) { t.sigL = L; t.sigLT = b.t; wlog(t, `${side(d)} maradék cél → Milana ${L.n} ${f3(L.p)}`); } } }
      if (V.bnc && !V.sigExit && rkScope(t) && t.state === "aktív" && (b.t + 300000) % 900000 === 0 && t.mfe >= V.bnc * t.avg) {
        const k = i15.get(b.t + 300000 - 900000), x = k != null ? b15[k] : null, p = k ? b15[k - 1] : null;
        if (x && p && x.h > x.l) { const rng = x.h - x.l, top = Math.max(x.o, x.c), bot = Math.min(x.o, x.c);
          const wick = d > 0 ? (x.h - top) / rng >= 0.5 && x.c < (x.h + x.l) / 2 : (bot - x.l) / rng >= 0.5 && x.c > (x.h + x.l) / 2;
          const eng = d > 0 ? x.c < x.o && p.c > p.o && x.c <= p.o && x.o >= p.c : x.c > x.o && p.c < p.o && x.c >= p.o && x.o <= p.c;
          const jOk = !V.bncJ || (d > 0 ? J15[k] > V.bncJ : J15[k] < 100 - V.bncJ);
          const p5 = bars[i - 1], f5 = !V.bnc5 || (d > 0 ? b.c < p5.l : b.c > p5.h);
          let vOk = true; if (V.bncVol) { let sv = 0; for (let q = Math.max(0, k - 20); q < k; q++) sv += b15[q].v || 0; vOk = (x.v || 0) >= V.bncVol * sv / Math.max(1, Math.min(20, k)); }
          // kísérlet V.hedgeL (Zsófi, 2026-12-13 – „pozitív stoppal az a long is futhatott volna, kisebb lenne a margin lebegője”): a rész-TP után a long
          //  maradéka (V.hedgeL = 2: tükrözve a short maradéka is) nem zár a fordulógyertyán, ha közben ellenirányú kör van nyitva lebegő veszteségben
          const hedgeK = V.hedgeL && t.splitDone && (d > 0 || V.hedgeL === 2) && trades.some(u => u !== t && u.dir === -d && u.state === "aktív" && u.open > 0 && u.avg && -d * (b.c - u.avg) < 0);
          const keepL = (V.bncKeepL && d > 0 && t.splitDone) || hedgeK;   // kísérlet (Zsófi, 2026-12-13 – „az 57.5 eleve egy ajándék ár volt longnak”): a long maradéka a rész-TP után nem zár a fordulógyertyán (csak pozitív stop / cél)
          if (!keepL && (wick || eng) && jOk && f5 && vOk && d * (b.c - t.avg) >= t.avg * (MAKER + TAKER_) * 2 && (trueBe(t, b.t, b.c) == null || d * (b.c - trueBe(t, b.t, b.c)) >= 0)) {
            closePart(t, t.open, b.c, b, `felpattanás teteje: ${eng ? "elnyelő" : "kanócos"} 15m fordulógyertya`, TAKER_);
            if (V.bncRev) revOpen(t, b, V.bncRev, "Reverse (felpattanás)", `fordulógyertya a felpattanás tetején${V.bncJ ? `, 15m J ${Math.round(J15[k])}` : ""}`);
            continue; } }
      }
      if (V.szTp && szNow && rkScope(t) && t.state === "aktív" && t.open > 0 && d * (b.c - t.avg) >= t.avg * (MAKER + TAKER_) * 2) {
        const h = szNow.hyps.find(x => x.dir === -d && x.state === "a vonalon" && Math.abs(b.c / x.trigger - 1) <= 0.002);
        if (h) { closePart(t, t.open, b.c, b, `szerkezet-reteszt: ${h.tf} ${h.name}`, TAKER_);
          if (V.szRev) revOpen(t, b, V.szRev, "Reverse (szerkezet)", `${h.tf} ${h.name} – vonal-reteszt`); continue; } }
      if (rkScope(t) && (V.rkBE != null || V.rkKX != null)) {
        if (filled) t.rkBe = null;
        if (V.rkBE != null) {
          if (t.rkBe != null && b.t > t.rkBeT && (d > 0 ? b.l <= t.rkBe - tk : b.h >= t.rkBe + tk)) { const sub = t.sub; closePart(t, t.open, gapPx(t.rkBe, d, b) - d * 2 * tk, b, "pozitív stop (KDJ-kör)", TAKER_); if (V.rkRev && V.rkRevBE && kdjOpp(-d, b.t + 300000)) revOpen(t, b, V.rkRev, "Reverse (KDJ-forduló)", "pozitív stop után, KDJ fordulón"); continue; }
          if (t.rkBe == null && d * ((d > 0 ? b.h : b.l) - t.avg) >= V.rkBE * t.avg && (!V.beArm || d * (b.c - (posStop(ravg(t), d) + d * (V.rkBEk || 0) * V.rkBE * t.avg)) > 0)) { t.rkBe = posStop(ravg(t), d) + d * (V.rkBEk || 0) * V.rkBE * t.avg; t.rkBeT = b.t; wlog(t, `${side(d)} pozitív stop → ${f3(t.rkBe)}`); }
        }
        if (V.rkKX != null && (b.t + 300000) % 900000 === 0 && d * (b.c - t.avg) >= Math.max(V.rkKX * t.avg, t.avg * (MAKER + TAKER_) * 2) && (trueBe(t, b.t, b.c) == null || d * (b.c - trueBe(t, b.t, b.c)) >= 0) && kdjOpp(d, b.t + 300000)) {
          const sub = t.sub; closePart(t, t.open, b.c, b, "dinamikus TP: KDJ ellenjel nyereségben", TAKER_);
          if (V.rkRev) revOpen(t, b, V.rkRev, "Reverse (KDJ-forduló)", "a zárással egyszerre, KDJ ellenjelre"); continue; }
      }
      if (BE != null && !(V.sigNoBE && rkScope(t)) && !(t.bigH && V.bigHold === 2) && !t.trF && !(t.d1 && V.d1Hold) && !(t.cupS && V.cupHold)) {
        if (t.be != null && b.t > t.beT && (d > 0 ? b.l <= t.be - tk : b.h >= t.be + tk)) { closePart(t, t.open, gapPx(t.be, d, b) - d * 2 * tk, b, "pozitív stop", TAKER_); continue; }
        { const TB = trueBe(t, b.t, b.c), L = TB ?? posStop(ravg(t), d), ref = TB != null ? L : t.avg;
          if (t.be == null && d * ((d > 0 ? b.h : b.l) - ref) >= Math.max(BE * atr[i], FL(0.3, t.avg)) && (!V.beArm || d * (b.c - L) > 0)) { t.be = L; t.beT = b.t; wlog(t, `${side(d)} pozitív stop → ${f3(t.be)}${TB != null ? " (valódi nullszaldó, tehermentesítés után)" : ""}`); } }
      }
      { const TB = trueBe(t, b.t, b.c); if (TB != null) { if (t.tp1 && !t.tp1Hit && d * (t.tp1.p - TB) < 0) t.tp1 = null;
          if (t.tp2 && d * (t.tp2.p - TB) < 0) { setTp(t, TB, "valódi nullszaldó (a tehermentesítés vesztesége is visszajön)", b); t.noTp1 = true; } } }
      if ((V.sbNoRunner || S3) && t.tp1 && !t.tp1Hit && hit(t.tp1.p)) { closePart(t, t.open, t.tp1.p, b, `TP (${t.tp1.k} FVG, egyben – nincs swing)`, MAKER); continue; }
      // a TP1 után: pozitív stop (az átlagár + a díjak), piaci zárás 2 tick csúszással
      if (t.tp1Hit && (d > 0 ? b.l <= t.stop - tk : b.h >= t.stop + tk)) { closePart(t, t.open, gapPx(t.stop, d, b) - d * 2 * tk, b, "pozitív stop (TP1 után)", TAKER_); continue; }
      if (t.tp1 && !t.tp1Hit && hit(t.tp1.p)) {
        closePart(t, t.open * TP1_SHARE, t.tp1.p, b, `TP1 (60 %, ${t.tp1.k} FVG)`, MAKER);
        t.tp1Hit = true; t.tpHit = [0]; t.tp = t.tp2;
        t.stop = posStop(ravg(t), d); t.stopT = b.t;
        wlog(t, `${side(d)} a maradék pozitív stoppal (${f3(t.stop)}) fut a TP2-ig (${f3(t.tp2.p)})`);
      }
      // (2026-12-18, Zsófi: „A tp eltéréshez: írd meg, mérd le.”) a TP-n akkor zár, ha az a kör VALÓDI tőzsdei átlagárához (élesben cfg.realAvg)
      //  képest nyereséges – a tőzsdére kitett TP-limit ugyanígy teljesül; eddig a stratégia saját átlagárát nézte, így 12-18 07:53-kor a tőzsdén
      //  teljesült TP-t (63,742; valódi átlag 63,06) a stratégia nem zárta le (a saját átlaga 63,891 volt), és 09:00-kor visszavette a pozíciót
      if (t.state === "aktív" && d * (t.tp2.p - ravg(t)) > 0 && hit(t.tp2.p)) {
        const tpP = t.tp2.p; if (t.cupS && !t.hOpened) { t.hOpened = true; cupHandle(t, b, tpP); }
        // kísérlet (V.rkSplit = arány, pl. 0.5): a KDJ-csoport köre a TP-n csak részben zár, a maradék pozitív stoppal fut a 2. célig
        // (a t.tpB2, ha van – pl. a csésze TP2-je –, különben a TP + (TP − átlagár) × V.rkSplitX)
        if (V.rkSplit && rkScope(t) && !t.splitDone && !t.ptp) { const qRe = t.open * V.rkSplit; closePart(t, qRe, tpP, b, `rész-TP (${Math.round(V.rkSplit * 100)} %)`, MAKER); t.splitDone = true;
          // V.szExt (Zsófi, 2026-12-04 – „mindig kell a legextrémebb táv”): a maradék célja a szerkezetolvasó céljai közül (az ár irányába,
          //  a TP-n túl): "ext" = a legextrémebb, "near" = a legközelebbi, "cl" = ahol a legtöbb cél egybeesik; csak a 4h+ idősíkok céljai
          let szT = null; if (V.szExt && szNow) { const xs = szNow.hyps.filter(h => h.dir === d && h.tf !== "1h").flatMap(h => [h.target, h.target2]).filter(x => x != null && d * (x - tpP) > 0);
            if (xs.length) { if (V.szExt === "near") szT = d > 0 ? Math.min(...xs) : Math.max(...xs); else if (V.szExt === "cl") { let best = null; for (const x of xs) { const c = xs.filter(y => Math.abs(y - x) <= 0.01 * x); if (!best || c.length > best.n) best = { p: c.reduce((m, y) => m + y, 0) / c.length, n: c.length }; } szT = best.p; } else szT = d > 0 ? Math.max(...xs) : Math.min(...xs); } }
          // kísérlet V.gapTp2 (Zsófi, 2026-12-11 – „látszik, hogy mi volt a cél (ismét rés)”): a maradék célja a TP1-en túli legközelebbi nyitott,
          //  ellentétes rés széle (long: medvés rés alja, short: bikás rés teteje, 2 tickkel előtte), ha van ilyen a V.gapTp2 idősíkjain
          let gT = null; if (V.gapTp2) { const g = gapEdges(b.t, d, V.gapTp2 === 1 ? "15m,1h" : V.gapTp2).filter(e => d * (e.p - tpP) >= FL(0.3, tpP)).sort((x, y) => d * (x.p - y.p))[0]; if (g) gT = g.p - d * 2 * tick; }
          // V.gapTp2h (Zsófi, 2026-12-11 – „köztes megoldás”): a maradék előbb a résig (ott a fele zár), a többi a távoli célig fut pozitív stoppal
          let g2h = null; if (V.gapClTp2) { const g = strongLvls(b.t, d).filter(e => d * (e.p - tpP) >= FL(0.3, tpP)).sort((x, y) => d * (x.p - y.p))[0]; if (g) g2h = g.p - d * 2 * tick; }
          if (V.gapTp2h && (!V.gapTp2hW || new RegExp(V.gapTp2hW).test(t.window || ""))) { const g = gapEdges(b.t, d, V.gapTp2h === 1 ? "15m,1h" : V.gapTp2h).filter(e => d * (e.p - tpP) >= FL(0.3, tpP)).sort((x, y) => d * (x.p - y.p))[0]; if (g) g2h = g.p - d * 2 * tick; }
          if (t.state === "aktív") { let ext0 = gT ?? szT ?? t.tpB2 ?? tpP + (tpP - t.avg) * (V.rkSplitX ?? 1);
            // kísérlet V.ext2Cap (Zsófi, 2026-12-12 – „ezt az irreális célt javítani kell”: a maradék célja 4,122 / 89,601 volt): a maradék célja
            //  legfeljebb V.ext2Cap napi ATR-re lehet a TP1-től (az utolsó lezárt napig számolt 14 napos ATR)
            // kísérlet V.tp2 (Zsófi, 2026-12-12 – „valami épeszűbb tp2 kellene … a dca eleve változtatja az átlagárat, ott is épeszű tp2”), a részzáráskori
            //  (DCA utáni) átlagárból és TP1-ből: "nx" = a következő valódi szint a TP1-en túl (ugyanaz a jelöltlista, mint a TP1-nél, ≥ 0,3 $-ra a TP1-től),
            //  "sym" = TP1 + (TP1 − átlagár), szám = TP1 + ennyi napi ATR
            if (V.tp2 === "nx") ext0 = rkTp(d, tpP, curLines || [], b.t).p; else if (V.tp2 === "sym") ext0 = tpP + (tpP - t.avg); else if (V.tp2 > 0) { const a = d1Atr(b.t); if (a > 0) ext0 = tpP + d * V.tp2 * a; }
            if (V.ext2Cap) { const a = d1Atr(b.t); if (a > 0 && d * (ext0 - tpP) > V.ext2Cap * a) ext0 = tpP + d * V.ext2Cap * a; }
            if (g2h != null && d * (ext0 - g2h) > 0) t.g2 = { ext: ext0 }; const ext = t.g2 ? g2h : ext0; setTp(t, ext, "rész-TP után: a maradék a 2. célig, pozitív stoppal", b); t.noTp1 = true;
            // kísérlet V.ptpRe (Zsófi, 2026-12-11 – „a résztépéset kiegészítheti az első dca egészre, ahhoz mérten mehet a következő grid”): pozitív stop
            //  helyett visszatöltés – "a": az eladott rész limitje az átlagáron (a következő lábként), "b": az eredeti DCA1 nő meg az eladott résszel;
            //  a töltés után a kör újra a TP1-et célozza (és újra rész-TP-zhet). V.ptpReS: a töltés után a még nem töltött lábak az átlagár
            //  elmozdulásával tolódnak (longnál lejjebb – „kedvezőbb irányba tolódhat a gridentry”)
            if (V.ptpRe && t.unit > 0) { const u = qRe / t.unit, k0 = t.filled || 0;
              if (V.ptpRe === "b" && t.legs[k0]) { t.legs[k0].units += u; t.legs[k0].why = (t.legs[k0].why || "") + " + visszatöltés (rész-TP után)"; t.reK = k0; }
              else { t.legs.splice(k0, 0, { p: t.avg, units: u, why: "visszatöltés az átlagáron (rész-TP után)" }); t.reK = k0; }
              t.reTp = tpP; t.reAvg0 = t.avg; t.ptpRes = (t.ptpRes || 0) + 1; wlog(t, `${side(d)} rész-TP után visszatöltés-limit: ${f3(t.legs[t.reK].p)} (${f3(qRe)} db)`); }
            else { t.be2 = trueBe(t, b.t, b.c) ?? posStop(ravg(t), d); t.be2T = b.t; t.be2F = t.lastFill; } }
          continue; }
        if (t.g2 && !t.g2done) { closePart(t, t.open * 0.5, tpP, b, "rés-TP: a maradék fele a résnél", MAKER); t.g2done = true;
          if (t.state === "aktív") setTp(t, t.g2.ext, "a rés után: a negyed a távoli célig, pozitív stoppal", b); continue; }
        closePart(t, t.open, t.tp2.p, b, t.tp1Hit ? "TP2" : "TP", MAKER);
        t.tpHit = t.tp1 ? [0, 1] : [0];
        if (V.rkRev && V.rkRevTp && rkScope(t) && kdjOpp(d, b.t + 300000)) revOpen(t, b, V.rkRev, "Reverse (KDJ-forduló)", "TP-nél, KDJ ellenjelre");
      }
    }

    if (HG) { for (const h of trades) if (h.hg && h.state === "aktív" && h.open > 0 && h.par.state !== "aktív" && h.par.state !== "vár") { const ex = h.par.exits[h.par.exits.length - 1]; closePart(h, h.open, ex ? ex.p : b.c, b, "kísérő short zárás a longgal", TAKER_); }
      if (posOf(HACC).length) subLiqCheck(HACC, b); }
    // kísérlet: az SB kereskedések cross marginon – ha a számla tőkéje elfogy, mind likvidálódik, és több SB nem nyílik
    // v4.x-ben (S4) a körök a Fő/Al1… alszámlákon futnak, ott a számlánkénti likvidáció (subLiq) számol – ez a régi,
    // egyetlen SB számlára méretezett ellenőrzés ott hamisan „likvidálna” (az összes alszámla pozícióját a 17 000 $-hoz mérné)
    if ((V.sbLiq || V.extCross) && !sbDead && !S4) {
      const op = trades.filter(t => (V.extCross || !t.ext) && t.state === "aktív" && t.open > 0);
      if (op.length && (cfg.bal || 17000) + real + op.reduce((x, t) => x + t.dir * ((t.dir > 0 ? b.l : b.h) - t.avg) * t.open, 0) <= 0.01 * (cfg.bal || 17000)) {
        for (const t of op) if (t.ext) extClose(t, t.dir > 0 ? b.l : b.h, b, "LIKVIDÁLVA (cross: a számla tőkéje elfogyott)", TAKER_); else closePart(t, t.open, t.dir > 0 ? b.l : b.h, b, "LIKVIDÁLVA (a számla tőkéje elfogyott)", TAKER_);
        for (const t of trades) if (!t.ext && t.state === "vár") { t.state = "lejárt"; t.closeT = b.t; }
        sbDead = true;
      }
    }
    if (V.winTp || V.extWinTp || V.rsiWinTp) { const a = curWinTp(1), z = curWinTp(-1); if (a || z) winTp.push([b.t, a ? a.p : null, z ? z.p : null]); }
    extStep(i, b, lines);
    if (RK && S4) rkStep(i, b, lines);
    if ((V.cup || V.gapR) && S4) xStep(i, b);
    // kísérlet V.sqz (2026-12-14, a módszer-keresésből – volatilitás-összehúzódás): a V.sqz idősíkon ("1h"/"4h") a Bollinger (20, 2) legalább
    //  V.sqzN [6] gyertyán át a Keltner-csatornán (20, V.sqzK [1,5] ATR) belül volt, majd kilép belőle, és a záró a Bollinger-szalagon kívül van →
    //  belépő a kitörés irányába (a lezárt gyertyán), normál DCA-val és TP-vel; V.sqzX: méretarány
    // kísérlet V.trend (2026-12-14): Donchian-kitörés – a lezárt V.trend idősíkú gyertya ("1d" / "4h") zárója a megelőző V.trN [20] gyertya
    //  csúcsa fölött (long) / alja alatt (short) → trendkövető kör V.trX [0,5] mérettel, DCA nélkül, csak követő stoppal zár
    if (V.dep) V.dep.forEach((q, k) => { if (DEP.done[k]) return; if (b.h > q.px) DEP.armed[k] = true;
      if (DEP.armed[k] && b.l <= q.px) { DEP.done[k] = true; const A = cfg.sbAccs.length ? cfg.sbAccs : ["Fő"]; for (const x of A) DEP.a[x] = (DEP.a[x] || 0) + q.amt / A.length; DEP.tot += q.amt; let eqx = real, pos = 0; for (const t of [...live(), ...liveExt()]) if (t.state === "aktív") { eqx += t.dir * (q.px - t.avg) * t.open; pos += t.dir * t.open; }
        const rec = { t: b.t, px: q.px, amt: q.amt, before: START + DEP.tot - q.amt + eqx, after: START + DEP.tot + eqx, pos };
        DEP.log.push(rec); (globalThis.__dep = globalThis.__dep || []).push(rec); } });
    if (V.ut && S4) utStep(i, b);
    if (V.utRef && S4) utQStep(i, b);
    if (V.nyh && S4 && !halted && !V.noSB && !sbDead) nyhStep(i, b);
    if ((V.zs || V.zsL || V.zsD) && S4 && !halted && !V.noSB && !sbDead) zsStep(i, b);
    if (V.nyh && S4 && !halted && !V.noSB && !sbDead) nyhPendOut(i, b);
    if (V.depS && V.depS.dl && S4) rscStep(i, b);
    if (V.mnt && V.depS) mntStep(i, b);
    if (V.vbRt) vbqStep(i, b);
    if (V.elem) cardStep(i, b);
    if (V.msc && V.depS) mscStep(i, b);
    if (V.bst && V.depS) bstStep(b);
    if (V.depS && V.depS.back) depBack(b);
    if (V.trend && S4) { const tf = V.trend === "4h" ? 14400000 : 86400000; if ((b.t + 300000) % tf === 0) { const B = tf === 14400000 ? (cfg.bars4h || []) : d1From4h();
      let k = B.length - 1; while (k >= 0 && B[k].t + tf > b.t + 300000) k--; const N = V.trN ?? 20;
      if (k > N && B[k].t + tf === b.t + 300000) { let hh = -Infinity, ll = Infinity; for (let q = k - N; q < k; q++) { hh = Math.max(hh, B[q].h); ll = Math.min(ll, B[q].l); }
        const d = B[k].c > hh ? 1 : B[k].c < ll ? -1 : 0;
        if (d && !trades.some(x => x.trF && x.dir === d && x.state === "aktív")) { const t = openRk(d, b, b.c, null, V.trX ?? 0.5, "Trendkövetés", `${V.trend} Donchian ${N}: záró ${f3(B[k].c)} ${d > 0 ? "a csúcs " + f3(hh) + " fölött" : "az alj " + f3(ll) + " alatt"}`, atr[i], TAKER_, curLines);
          if (t) { t.trF = true; t.fixTp = true; setTp(t, d > 0 ? b.c * 100 : b.c / 100, "nincs TP – követő stop", b); for (let q = 1; q < t.legs.length; q++) t.legs[q].p = d > 0 ? 1e-9 : 1e9; } } } } }
    if (V.sqz && S4) { const o = sqzEv().get(b.t + 300000); if (o) openRk(o.d, b, b.c, null, V.sqzX ?? 1, "Squeeze kitörés", o.why, atr[i], TAKER_, curLines); }
    if ((V.cupGap || V.cupZs) && S4) cgStep(i, b);
    if (V.vob && S4) vobStep(i, b);
    if (V.cme && S4) cmeStep(i, b);
    if ((V.sigRs || V.sigVb) && S4) sigStep(i, b);
    if (V.ts && S4) tsStep(i, b);
    if (V.lsw && S4) lswStep(i, b);
    if (V.liqLim && S4) liqLimStep(i, b);
    if (V.etap && S4) etapStep(i, b);
    if (V.patGap && S4) patGapStep(i, b);
    if (V.rtUnload && S4) rtStep(i, b);
    // V.pnlG (Zsófi, 2026-12-06 – „két lépés előre, egy hátra”): ha a mínuszos körök lebegő vesztesége eléri az eddigi össznyereség
    //  pnlG-részét (de legalább a kezdőtőke pnlGF-részét), a mínuszos körök zárnak; a pluszosak futnak tovább. Óránként nézi.
    if (V.pnlG && b.t % 3600000 === 0) {
      let neg = 0; const L = [];
      for (const t of trades) if (!t.ext && t.state === "aktív" && t.open > 0) { const u = t.dir * (b.c - t.avg) * t.open; if (u < 0) { neg += u; L.push(t); } }
      const E0t = (cfg.sbAccs || []).reduce((s, a) => s + base(a, 0), 0) || 102000, lim = Math.max(V.pnlG * Math.max(0, real), (V.pnlGF ?? 0.1) * E0t);
      if (-neg >= lim) for (const t of L) closePart(t, t.open, b.c, b, `lebegő-korlát (a mínusz elérte az össznyereség ${Math.round(V.pnlG * 100)} %-át / a tőke ${Math.round((V.pnlGF ?? 0.1) * 100)} %-át)`, TAKER_);
    }
    // V.anchor (Zsófi, 2026-12-06 – horgonyok): oldalanként a jó helyen (a 60 napos tartomány szélső V.anchorZ = 15 %-ában)
    //  nyílt körök közül a legszélső a horgony: nincs TP-je és stopja (tőkevédelem), csak az összlebegős zárás viszi; ha egy új,
    //  még szélsőbb jó kör nyílik, az veszi át a szerepet, a régi visszakapja a rendes kezelést. Óránként nézi.
    // V.plusClose (Zsófi, 2026-12-06/07 – „az összlebegő bizonyos pluszon zár … legyen százalék”; lehűlés): ha a nyitott körök
    //  együttes lebegő nyeresége eléri a tőke (kezdőtőke + realizált) V.plusClose-részét, minden kör zár; utána V.coolH órán át
    //  nincs új belépő (kivéve a horgonyminőségű helyen), és az első ellenirányú belépő csak V.plusOpp (15 %) távolságból jöhet
    if ((V.anchor || V.plusClose) && b.t % 3600000 === 0) {
      const act = trades.filter(t => !t.ext && t.state === "aktív" && t.open > 0);
      if (V.anchor) for (const dd of [1, -1]) { const c = act.filter(t => t.dir === dd && t.jo); const a = c.length ? c.reduce((x, y) => dd * (y.avg - x.avg) < 0 ? y : x) : null;
        for (const t of act) if (t.dir === dd) { if (t.anchor && t !== a) wlog(t, `${side(dd)} már nem horgony – rendes kezelés`); if (!t.anchor && t === a) wlog(t, `${side(dd)} horgony (TP és stop nélkül)`); t.anchor = t === a; } }
      if (V.plusClose && act.length) { const upl = act.reduce((x, t) => x + t.dir * (b.c - t.avg) * t.open, 0), E0t = (cfg.sbAccs || []).reduce((x, a) => x + base(a, 0), 0) || 102000;
        if (upl >= V.plusClose * (E0t + real)) { const net = act.reduce((x, t) => x + t.dir * t.open, 0);
          for (const t of act) closePart(t, t.open, b.c, b, `összlebegő plusz (${Math.round(V.plusClose * 100)} % a tőkéhez) – minden zár`, TAKER_);
          PLC.until = b.t + (V.coolH ?? 0) * 3600000; PLC.opp = { p: b.c, d: net > 0 ? -1 : 1 }; } }
    }
    if (V.wdr) { const dt = new Date(b.t), mon = dt.getUTCFullYear() * 12 + dt.getUTCMonth(); if (WMON !== mon) { for (const a of cfg.sbAccs || []) { const g = (realSub[a] || 0) - (WM0[a] ?? 0); if (WMON != null && g > 0) { WD[a] = (WD[a] || 0) + V.wdr * g; wdSum += V.wdr * g; } if (WMON != null) (wdLog = wdLog || []).push({ t: b.t, a, g }); WM0[a] = realSub[a] || 0; } WMON = mon; } }
    if ((V.circ || V.stink || V.mom || V.reserve || V.tailL || V.tailS || V.tailOwn) && S4) v5Step(i, b);
    if ((V.sz || V.szTp || V.etap) && S4) szStep(i, b);
    if (V.szRt) szRtStep(i, b);
    if (V.cupGap && S4 && (V.cupAE || V.cupBO)) cgScenStep(i, b);
    if (V.aeL) aeStep(i, b);
    if (V.crtE) crtStep(i, b);
    if (V.d1Tgt && IDO && S4) d1Step(i, b);
    if (V.patRev && S4) ptStep(i, b, lines);
    if (IDO && S4) idoStep(i, b);
    if (IDO && S4 && V.idoUp) idoUpStep(i, b);
    if (BNC && IDO && S4) bounceStep(i, b);
    if ((V.gapPre || V.bncPre) && !halted) preStep(i, b);   // a gyertya végén: a gap- és first dip-belépők előre eldöntve (a következő gyertyára)
    if (cfg.manualClose && cfg.manualClose.length) mcStep(i, b);
    if (cfg.manualTp && cfg.manualTp.length) mtStep(i, b);
    if ((V.patEnt || (V.patTr != null && V.patTr !== false) || V.wyTr) && S4) peStep(i, b);
    if (V.patExt && PXi.size) pxStep(i, b);
    if (needLog && (b.t + 300000) % 3600000 === 0) for (const a of [...cfg.sbAccs, cfg.safeAcc]) { const x = statAt(a, b.c, b.t); if (x.need > 1) { const g = needLog[a] = needLog[a] || { h: 0, max: 0, crash: 0, margin: 0, both: 0 }; g.h++; g.max = Math.max(g.max, x.need); const c1 = x.crash - 0.9 * x.eq > 1, c2 = x.full / 10 - x.eq > 1; if (c1 && c2) g.both++; else if (c1) g.crash++; else g.margin++; } }

    // megbízások: az FVG után mindkét irányba, a cél (az ablak nyitóvonala) két oldalán
    const act = asia || halted ? null : win || lastWin;      // az ablak után is keres, amíg a következő ablak el nem indul
    // v2.6: ha az ablakban nem derült ki 15m FVG, az ablak vége után a cél (a nyitás FVG-je) maga a jel
    if (act && !act.fvg && act === lastWin) {
      const L0 = lv[TARGET[act.idx]];
      if (L0 && L0.fvg && L0.t >= act.t - 12 * 3600000) { act.fvg = L0.fvg; act.log.push(`nem volt 15m FVG az ablakban → a ${TARGET[act.idx]} FVG a jel (${L0.fvg.map(f3).join(" – ")})`); }
    }
    if (!act || !act.fvg || (act.placed[1] && act.placed[-1])) continue;
    const L = lv[TARGET[act.idx]];
    if (!L || L.t < act.t - 12 * 3600000 || !L.fvg) { if (!act.noTgt) { act.noTgt = true; act.log.push(`a cél (${TARGET[act.idx]} FVG) még nem ismert – várakozik`); } continue; }
    const [gb, gt] = L.fvg;
    if (!act.tgtLog) { act.tgtLog = true; act.log.push(`cél: ${TARGET[act.idx]} FVG ${f3(gb)} – ${f3(gt)}`); }
    for (const dir of [-1, 1]) {
      if (act.placed[dir]) continue;
      const edge = dir > 0 ? gb : gt, tx = tpFor(dir, TARGET[act.idx], L), tpP = tx.p, why = tx.why;
      let run = live().find(t => t.dir === dir && !t.safe && !(t.zs5 && V.zs5Asia) && (!MULTI || t.state === "vár"));   // sbMulti: több SB-kör is futhat egyszerre (rács)
      if (run && run.state === "vár" && run.wkey !== act.key) {        // a korábbi ablak várakozó megbízását az új váltja
        run.state = "lejárt"; run.closeT = b.t; wlog(run, `${side(dir)} törölve: az új ablak (${WNAME[act.idx]}) megbízása váltja`); run = null;
      }
      if (run) {
        act.placed[dir] = true;
        if (run.wkey !== act.key) {
          act.log.push(`fut egy korábbi ${side(dir)} – a TP2-je marad; ennek az ablaknak az FVG-je TP1 lehet (60 %), ha közelebb van`);
        }
        continue;
      }
      if (V.noSB || V.noGrid || sbDead) continue;   // kísérlet (V.noGrid, Zsófi 2026-12-03): csak az SB-rács kimarad, minden jelre nyíló kör megy
      if (V.trend && cfg.trend && cfg.trend(b.t) === -dir) continue;
      if (S3) {
        const { wy, wt } = wyType(b.t, "sb");
        if (dir < 0 ? /akkumul/i.test(wt) : /disztrib/i.test(wt)) { if (!act.wyLog) act.wyLog = {}; if (!act.wyLog[dir]) { act.wyLog[dir] = true; act.log.push(`${side(dir)}: nincs belépő – az indikátor Wyckoffja ${wt}${wy.target ? " (cél " + f3(wy.target) + ")" : ""}`); } continue; }
        const G = V.sbGuard ?? cfg.sbGuard;
        if (G && cfg.dailyAt) { const z = cfg.dailyAt(b.t); if (z) { const up = z.c > z.e20 && (G === 'ema' || z.e20 > z.e20p), dn = z.c < z.e20 && (G === 'ema' || z.e20 < z.e20p);
          if (dir < 0 ? up : (V.sbGuardBoth && dn)) { if (!act.gLog) act.gLog = {}; if (!act.gLog[dir]) { act.gLog[dir] = true; act.log.push(`${side(dir)}: nincs belépő – napi EMA20 szerint ${dir < 0 ? "emelkedő" : "eső"} trend`); } continue; } } }
        const ar = cfg.arrowDir ? cfg.arrowDir(b.t) : 0;
        if (ar === -dir) { if (!act.arLog) act.arLog = {}; if (!act.arLog[dir]) { act.arLog[dir] = true; act.log.push(`${side(dir)}: nincs belépő – a rajzolt nyíl ${side(-dir)}-t mutat`); } continue; }
      }
      // az FVG túloldalán (short: fölötte, long: alatta) a legvastagabb vonal, az ártól ≤ 2,5 ATR-re
      const c = lines.filter(g => -dir * (g.p - edge) >= 0.5 * atr[i] && -dir * (g.p - b.c) > 2 * tick && Math.abs(g.p - b.c) <= 2.5 * atr[i])
        .sort((x, y) => (y.n - x.n) || Math.abs(x.p - b.c) - Math.abs(y.p - b.c))[0];
      if (!c) { if (!act.miss[dir]) { act.miss[dir] = true; act.log.push(`${side(dir)}: nincs vastag vonal az FVG ${dir > 0 ? "alatt" : "fölött"} 2,5 ATR-en belül (ár ${f3(b.c)}) – keres tovább`); } continue; }
      // DCA-k (v2.4): a belépőn túli következő vastag (n ≥ 6) vonalakon, egymástól legalább 1 × 15m ATR-re; ha nincs, 1 ATR-es lépéssel (a 2 napos valódi adaton ez volt a legjobb arány)
      // v2.6: a belépő 0,1 ATR-rel a vonal előtt (az ár gyakran pont a vonal előtt fordul)
      const e = c.p + dir * 0.1 * atr[i], legs = [{ p: e, why: `entry (EGYEZÉS ${c.n}, 0,1 ATR-rel előtte)`, units: S3 ? U0 : SB_UNITS[0] }];
      const beyond = [...lines, ...(cfg.userLines ? cfg.userLines(b.t) : [])].filter(g => g.n >= 6 && -dir * (g.p - e) > 0).sort((x, y) => Math.abs(x.p - e) - Math.abs(y.p - e));
      let unit;
      if (S3) {
        // v3.0: 1-1-2-4 láb, mindegyik legalább 3 $-ra az előzőtől (vastag vonalra, ha 3–5 $ között van ilyen)
        legs[0].units = 1;
        for (let k = 1; k < 4; k++) {
          const prev = legs[k - 1].p, st = stepD(prev, 3), g = beyond.find(x => -dir * (x.p - prev) >= st && -dir * (x.p - prev) <= st * 5 / 3);
          legs.push(g ? { p: g.p, why: g.why === "rajzolt vonal" ? `DCA${k} (rajzolt vonal, ≥ 3 $)` : `DCA${k} (EGYEZÉS ${g.n}, ≥ 3 $)`, units: LU[k] } : { p: prev - dir * st, why: DP ? `DCA${k} (${Math.round(DP * 1000) / 10} %)` : `DCA${k} (3 $)`, units: LU[k] });
        }
        const eq = (cfg.bal || 14571) + real, wc = legs.reduce((x, l) => x + l.units * (-dir) * (legs[3].p - dir * stepD(legs[3].p, 3) - l.p) * -1, 0);   // a veszteség egységenként, ha minden láb kitelt és még 3 $-t megy
        const byRisk = RISK != null ? RISK * eq / Math.abs(wc) : Infinity;
        const byNot = V.sbNotPct != null ? V.sbNotPct * eq / legs.reduce((x, l) => x + l.units * l.p, 0) : Infinity;
        unit = cfg.sized ? Math.floor(Math.min(byRisk, byNot, (RISK == null && V.sbNotPct == null) ? 0.05 * eq / Math.abs(wc) : Infinity) * 10) / 10 : 1;
        if (dir < 0 && V.sbShortX != null) unit = Math.floor(unit * V.sbShortX * 10) / 10;
        if (V.mer && V.merGrid !== 0) unit = Math.floor(unit * merMul(dir, legs[0].p, b.t + 300000) * 10) / 10;
        if (V.szSize && V.szSizeGrid) unit = Math.floor(unit * szSizeMul(dir, legs[0].p, b.t + 300000).mul * 10) / 10;
        if (V.htf && !V.htfAll) { const c = htfCaution(dir, b.t + 300000); if (c <= 0) continue; unit = Math.floor(unit * c * 10) / 10; }
        if (unit <= 0) continue;
        // kísérlet (V.sbL4u, Zsófi 2026-12-03): az SB-rács 4. lába kisebb (pl. 2 egység 4 helyett); V.sbL4k = 1: a kockázat-alapú méret is újraszámolva (az első lábak nagyobbak)
        if (V.sbL4u != null) { const u0 = legs[3].units; legs[3].units = V.sbL4u; if (V.sbL4k && cfg.sized) unit = Math.floor(unit * Math.abs(wc) / Math.abs(wc - (u0 - V.sbL4u) * (-dir) * (legs[3].p - dir * stepD(legs[3].p, 3) - legs[3].p) * -1) * 10) / 10; }
      } else {
        for (let k = 1; k < 4; k++) {
          const prev = legs[k - 1].p, g = beyond.find(x => -dir * (x.p - prev) >= 1 * atr[i]);
          legs.push(g ? { p: g.p, why: `DCA${k} (EGYEZÉS ${g.n})`, units: SB_UNITS[k] } : { p: prev - dir * atr[i], why: `DCA${k} (1 ATR)`, units: SB_UNITS[k] });
        }
        unit = cfg.sized ? unitFor((cfg.bal || 14571) + real, dir, legs, cfg.swan || 70) : 1;
      }
      let sub = null, safe = false, L2 = L, legs2 = legs;
      if (S4) {
        if (V.dirOnly && dir !== V.dirOnly) continue;
        if (cfg.startT && b.t < cfg.startT) continue;   // élő Papír: a tényleges kezdés előtt nincs új kör
        if (V.noGrid4) continue;   // kísérlet: csak az RSI-KDJ-típusú körök (gyors esés, RSI-KDJ, pattanás) – SB-rács nélkül
        if (cfg.safeAcc && cfg.bigAt && cfg.bigAt(b.t, dir) && liveSub(cfg.safeAcc, dir) < 1) { sub = cfg.safeAcc; safe = true; }
        else for (let z = 0; z < cfg.sbAccs.length; z++) { const a2 = cfg.sbAccs[(rot + z) % cfg.sbAccs.length]; if (liveSub(a2, dir) < SLN) { sub = a2; rot = (rot + z + 1) % cfg.sbAccs.length; break; } }
        if (!sub) { if (!act.fullLog) { act.fullLog = true; act.log.push(`${side(dir)}: minden SB-rács számla foglalt – nincs új kör`); } continue; }
        let uFull;
        if (safe) { legs2 = obLegs(b.t, dir, e); unit = uFull = safeUnit(legs2, sub); if (V.safeCrash) unit = Math.floor(Math.min(unit, crashCapUnit(sub, dir, legs2, e, base(sub, b.t) + (realSub[sub] || 0))) * 10) / 10; L2 = null; }
        else { const eq2 = sizeEq(sub, b.t), wc2 = legs.reduce((x, l) => x + l.units * dir * (l.p - (legs[3].p - dir * stepD(legs[3].p, 3))), 0); uFull = (RISK ?? 0.25) * eq2 / Math.abs(wc2); unit = Math.floor(Math.min(uFull, crashCapUnit(sub, dir, legs, e, eq2)) * 10) / 10;
          // V.sbNotAcc (2026-12-04 – 40 %-os határ): a rácskör teljes névértéke (minden láb kitelve) legfeljebb V.sbNotAcc × a számla tőkéje
          if (V.sbNotAcc && (!V.sbNotShort || dir < 0)) { const u3 = legs.reduce((x, l) => x + l.units * l.p, 0); unit = Math.min(unit, Math.floor(V.sbNotAcc * eq2 / u3 * 10) / 10); } }
        if (unit <= 0) continue;
        if (unit < MINF * uFull) { if (!act.tinyLog) { act.tinyLog = true; act.log.push(`${side(dir)}: a ${sub} számlán az összeomlás-próba miatt csak ${f3(unit)} HYPE férne el (a normál méret ${Math.round(100 * unit / uFull)} %-a) – ilyen apró kör nem nyílik`); } continue; }
      }
      const t = { id: ++id, acc: "SB", sub, safe, dir, legs: legs2, unit, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: act.t, window: safe ? "Biztos: SB nagy mozgás után" : WNAME[act.idx],
        wkey: act.key, fvg: act.fvg, target: TARGET[act.idx], L: L2, atr: atr[i], fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [] };
      if (safe) { t.noTp1 = true; const x = safeTp(dir, e, lines); setTp(t, x.p, x.why, b); } else setTp(t, tpP, why, b);
      if (sub) act.log.push(`${side(dir)} → ${sub} számla${safe ? " (biztos belépő: nagy mozgás után, nagy méret, TP ≥ 1 $)" : ""}`);
      trades.push(htfAdj(t, b)); act.placed[dir] = true;
      act.log.push(`megbízás: ${side(dir)} limit ${f3(e)} (EGYEZÉS ${c.n}) → TP ${f3(t.tp.p)} (${t.tp.why})`);
    }
  }
  function idoClose(t, px, b, why, rate) { closePart(t, t.open, px, b, why, rate);
    const net = t.realized - t.fees; idoSt.pnl += net; idoSt.run = net < 0 ? idoSt.run + 1 : 0; if (idoSt.run >= 5) { idoSt.pause = b.t + 86400000; idoSt.run = 0; }
    if (idoSt.pnl < -0.1 * idoSt.start) idoSt.halt = true; const z = idoSt.list.find(x => x.id === t.id); if (z) { z.R = net / t.risk; z.end = b.t; } }
  function idoManage(t, b) {
    if (t.state !== "aktív" || t.lastFill === b.t) return;
    const d = t.dir;
    if (d > 0 ? b.l <= t.stop : b.h >= t.stop) { idoClose(t, (d > 0 ? Math.min(b.o, t.stop) : Math.max(b.o, t.stop)) - d * 2 * tk, b, t.be ? "pozitív stop" : "stop", TAKER_); return; }
    if (d > 0 ? b.h >= t.tp.p : b.l <= t.tp.p) { idoClose(t, t.tp.p, b, "TP (3R)", MAKER); return; }
    if (!t.be && d * ((d > 0 ? b.h : b.l) - t.avg) >= t.r) { t.be = true; t.stop = t.avg * (1 + d * 0.002); wlog(t, `pozitív stop → ${f3(t.stop)}`); }
    if (b.t - t.from >= 72 * 3600000) idoClose(t, b.c, b, "időstop (72 óra)", TAKER_);
  }
  // kísérlet (V.bounce = f, pl. 0.618; Zsófi, 2026-12-02; mérés: teszt/bounce.mjs): „sell the first bounce” és inverze. Nagy mozgás
  // (≥ 12 % / 24 h vagy ≥ 15 % / 48 h, a 48 órás csúcstól / aljtól) után 72 órán belül, ha az ár visszajön a mozgás f-szereséig
  // (L + f·(H − L)), a mozgással szemben – short a pattanáson / long a visszaesésen – DCA-s kör nyílik (a szokásos méretezés,
  // 6 %-os létra, zuhanásőr), cél: az alj / csúcs újratesztje (a vonal előtt). Egy mozgásra egy kör.
  // (2026-12-18) a „first dip / first bounce” kör felépítése próbaként (a bounceStep belépőjének másolata, tőzsdére kitett limithez)
  function buildBnc(o, b, i, lvl) { const m = o.m, dir = -m;
    let sub = null; for (let z = 0; z < cfg.sbAccs.length; z++) { const a2 = cfg.sbAccs[(rot + z) % cfg.sbAccs.length]; if (liveSub(a2, dir) < SLN) { sub = a2; rot = (rot + z + 1) % cfg.sbAccs.length; break; } }
    if (!sub || halted || V.noSB || sbDead) return null; if (V.noSFB && m > 0) return null;
    const e = lvl, legs = [{ p: e, why: `${m > 0 ? "sell the first bounce" : "buy the first dip"} (${BNC})`, units: U0 }];
    for (let q = 1; q < 4; q++) { const prev = legs[q - 1].p, st = stepD(prev, 4); legs.push({ p: prev - dir * st, why: `DCA${q}`, units: LU[q] }); }
    if (V.dynL) dynLegs(dir, legs);
    const worst = legs[3].p - dir * stepD(legs[3].p, 4), wl = legs.reduce((y, l) => y + l.units * dir * (l.p - worst), 0), eq2 = sizeEq(sub, b.t);
    const cap = 10 * eq2 / legs.reduce((y, l) => y + l.units * l.p, 0), uFull = Math.min((RISK ?? 0.25) * eq2 / wl, cap), unit = Math.floor(Math.min(uFull, crashCapUnit(sub, dir, legs, e, eq2)) * 10) / 10;
    if (!(unit > 0) || unit < MINF * uFull) return null;
    const t = { id: ++id, acc: "SB", sub, rk: true, bnc: true, dir, legs, unit, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: b.t, window: m > 0 ? "Sell the first bounce" : "Buy the first dip",
      wkey: "bnc" + o.T + m, fvg: null, target: null, L: null, atr: atr[i], fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [], noTp1: true };
    setTp(t, o.L * (1 + m * 0.001), `${m > 0 ? "az alj" : "a csúcs"} újratesztje`, b); return htfAdj(t, b); }
  // (2026-12-18) az előre eldöntött belépők (Gapzárás DCA, first dip / bounce) a gyertya végén – a következő gyertyán ezek a limitek „vannak kint”
  function preStep(i, b) { const a = atr[i] || 0;
    if (V.gapPre && V.gapDca) for (const g of gaps4) { if (!(g.sz >= V.gapDca && (!V.gapDir || g.d === V.gapDir))) { g.preT = null; continue; } const e = g.lvl + g.d * 0.02;
      g.preT = (g.d > 0 ? b.c > e : b.c < e) ? dryRun(() => prep(openRk(g.d, b, e, null, V.gapX || 1, "Gapzárás DCA", `4h gap (${g.sz.toFixed(1)} ATR) zárva ${f3(g.lvl)}`, a, "DRY", curLines), b)) : null; }
    if (V.bncPre && BNC && IDO && S4) for (const o of bAct) { if (o.done || b.t >= o.T + 72 * 3600000 || o.T > b.t) { o.preT = null; continue; } const lvl = o.L + BNC * (o.H - o.L);
      o.preT = (o.m > 0 ? b.c < lvl : b.c > lvl) ? dryRun(() => prep(buildBnc(o, b, i, lvl), b)) : null; }
    if (cfg.pendOut && i === bars.length - 1 && !halted) { NYH.out = NYH.out || [];
    // (2026-12-18, Zsófi: „Igen.”) az előre eldöntött Gapzárás DCA és Buy/Sell the first dip/bounce belépők is limitként mennek ki
    for (const g of (V.gapPre ? gaps4 : [])) if (g.preT) NYH.out.push({ dir: g.preT.dir, px: g.preT.legs[0].p, qty: +((g.preT.legs[0].units || 1) * g.preT.unit).toFixed(2), sub: g.preT.sub, exp: 0, why: `Gapzárás DCA – függő limit: ${g.preT.why || ""}`.slice(0, 120) });
    for (const o2 of (V.bncPre ? bAct : [])) if (o2.preT && !o2.done) NYH.out.push({ dir: o2.preT.dir, px: o2.preT.legs[0].p, qty: +((o2.preT.legs[0].units || 1) * o2.preT.unit).toFixed(2), sub: o2.preT.sub, exp: 0, why: `${o2.preT.window} – függő limit` }); } }
  function bounceStep(i, b) {
    if (cfg.startT && b.t < cfg.startT) return;
    const T = b.t + 300000, k = IHi.get(T);
    if (k != null && k >= 48) for (const m of [1, -1]) {        // m = 1: nagy esés után short; m = −1: nagy emelkedés után long
      const x = IH[k]; let ext = m > 0 ? -Infinity : Infinity, ext24 = ext, lo = m > 0 ? Infinity : -Infinity;
      for (let q = k - 47; q <= k; q++) { const y = IH[q]; ext = m > 0 ? Math.max(ext, y.h) : Math.min(ext, y.l); if (q > k - 24) ext24 = m > 0 ? Math.max(ext24, y.h) : Math.min(ext24, y.l); lo = m > 0 ? Math.min(lo, y.l) : Math.max(lo, y.h); }
      const mv = e => m * (e - x.c) / e;
      if ((mv(ext24) >= 0.12 || mv(ext) >= 0.15) && !bAct.some(o => o.m === m && T - o.T < 48 * 3600000)) bAct.push({ m, T, H: ext, L: lo, done: false });
    }
    for (const o of bAct) { if (o.done || b.t >= o.T + 72 * 3600000) { o.done = true; continue; }
      if (o.T > b.t) continue;
      // V.bncPre (2026-12-18): a döntés és a méret az előző gyertya végén (o.preT) – érintéskor az előre kitett limit tölt, utána nincs újraszámolás
      if (V.bncPre) { const pt = o.preT; if (pt && (o.m > 0 ? b.h >= pt.legs[0].p : b.l <= pt.legs[0].p)) { o.done = true; commitPre(pt, b, `előre kitett limit ${f3(pt.legs[0].p)}`); continue; }
        if (V.bncTrack && !o.hit) { const nl = o.m > 0 ? Math.min(o.L, b.l) : Math.max(o.L, b.h); if (nl !== o.L) { o.L = nl; o.T2 = b.t; } } continue; }
      // V.bncTrack (Zsófi, 2026-12-03 – „így tettem fel a fibet”): a fib alja / teteje a mozgás tényleges szélső pontja – amíg az ár
      // tovább megy, a szint vele vándorol (nem a jel pillanatában rögzített alj)
      if (V.bncTrack && !o.hit) { const nl = o.m > 0 ? Math.min(o.L, b.l) : Math.max(o.L, b.h); if (nl !== o.L) { o.L = nl; o.T2 = b.t; } }
      const lvl = o.L + BNC * (o.H - o.L), m = o.m;
      if (m > 0 ? b.h >= lvl : b.l <= lvl) { o.done = true; const dir = -m;
        let sub = null; for (let z = 0; z < cfg.sbAccs.length; z++) { const a2 = cfg.sbAccs[(rot + z) % cfg.sbAccs.length]; if (liveSub(a2, dir) < SLN) { sub = a2; rot = (rot + z + 1) % cfg.sbAccs.length; break; } }
        if (!sub || halted || V.noSB || sbDead) continue;
        if (V.noSFB && m > 0) continue;   // kísérlet (Zsófi, 2026-12-12: „Ez a sell the first bounce jövedelmező?”): a Sell the first bounce kikapcsolva
        const e = lvl, legs = [{ p: e, why: `${m > 0 ? "sell the first bounce" : "buy the first dip"} (${BNC})`, units: U0 }];
        for (let q = 1; q < 4; q++) { const prev = legs[q - 1].p, st = stepD(prev, 4); legs.push({ p: prev - dir * st, why: `DCA${q}`, units: LU[q] }); }
        if (V.dynL) dynLegs(dir, legs);   // Zsófi mély, fix helyű létrája (2026-12-07)
        if (V.bncClose) { legs[0].p = b.c; legs[0].why += " – a gyertya záróárán (mérés: ahogy a robot most belép)"; }   // mérés V.bncClose (2026-12-18)
        const worst = legs[3].p - dir * stepD(legs[3].p, 4), wl = legs.reduce((y, l) => y + l.units * dir * (l.p - worst), 0), eq2 = sizeEq(sub, b.t);
        const cap = 10 * eq2 / legs.reduce((y, l) => y + l.units * l.p, 0), uFull = Math.min((RISK ?? 0.25) * eq2 / wl, cap), unit = Math.floor(Math.min(uFull, crashCapUnit(sub, dir, legs, e, eq2)) * 10) / 10;
        if (!(unit > 0) || unit < MINF * uFull) continue;
        const t = { id: ++id, acc: "SB", sub, rk: true, bnc: true, dir, legs, unit, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: b.t, window: m > 0 ? "Sell the first bounce" : "Buy the first dip",
          wkey: "bnc" + o.T + m, fvg: null, target: null, L: null, atr: atr[i], fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [], noTp1: true };
        setTp(t, o.L * (1 + m * 0.001), `${m > 0 ? "az alj" : "a csúcs"} újratesztje`, b); trades.push(htfAdj(t, b)); fill(t, 0, b, MAKER); }
    }
  }
  // kísérlet (V.idoUp; Zsófi, 2026-12-03 – „minden technikának van inverze”): gyors emelkedés short, a gyors esés long tükörképe:
  // 1h záráskor, ha 24 órán belül ≥ 12 % vagy 48 órán belül ≥ 15 % volt az emelkedés az aljtól → DCA-s short piaci áron, cél −3 %;
  // egyszerre legfeljebb 2, 4 óránként legfeljebb 1. V.idoUpGuard: nincs short, ha a napi zárás az EMA20 fölött van
  function idoUpStep(i, b) {
    const T = b.t + 300000, k = IHi.get(T); if (k == null || k < 48 || halted || V.noSB || sbDead) return;
    const op = trades.filter(t => t.idoU && t.state === "aktív"); if (op.length >= 2 || op.some(t => T - t.from < 4 * 3600000)) return;
    const x = IH[k]; let l24 = Infinity, l48 = Infinity; for (let q = k - 47; q <= k; q++) { l48 = Math.min(l48, IH[q].l); if (q > k - 24) l24 = Math.min(l24, IH[q].l); }
    if (!((x.c - l24) / l24 >= 0.12 || (x.c - l48) / l48 >= 0.15)) return;
    if (V.idoUpGuard && cfg.dailyAt) { const z = cfg.dailyAt(T); if (z && z.c > z.e20) return; }
    const dir = -1; let sub = null; for (let z = 0; z < cfg.sbAccs.length; z++) { const a2 = cfg.sbAccs[(rot + z) % cfg.sbAccs.length]; if (liveSub(a2, dir) < SLN) { sub = a2; rot = (rot + z + 1) % cfg.sbAccs.length; break; } }
    if (!sub) return; const e = b.c, legs = [{ p: e, why: "gyors emelkedés short (piaci)", units: U0 }];
    for (let q = 1; q < 4; q++) { const prev = legs[q - 1].p, st = stepD(prev, 4); legs.push({ p: prev - dir * st, why: `DCA${q}`, units: LU[q] }); }
    if (V.dynL) dynLegs(dir, legs);   // Zsófi mély, fix helyű létrája (2026-12-07)
    const worst = legs[3].p - dir * stepD(legs[3].p, 4), wl = legs.reduce((y, l) => y + l.units * dir * (l.p - worst), 0), eq2 = sizeEq(sub, T);
    const cap = 10 * eq2 / legs.reduce((y, l) => y + l.units * l.p, 0), uFull = Math.min((RISK ?? 0.25) * eq2 / wl * (V.idoUpX ?? 1), cap), unit = Math.floor(Math.min(uFull, crashCapUnit(sub, dir, legs, e, eq2)) * 10) / 10;
    if (!(unit > 0) || unit < MINF * uFull) return;
    const t = { id: ++id, acc: "SB", sub, rk: true, idoU: true, dir, legs, unit, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: b.t, window: "Gyors emelkedés short (DCA)",
      wkey: "idou" + T, fvg: null, target: null, L: null, atr: x.atr, fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [], noTp1: true };
    setTp(t, e * (1 - IDOTP), `gyors emelkedés: −${Math.round(IDOTP * 100)} %`, b); trades.push(htfAdj(t, b)); fill(t, 0, b, TAKER_);
    logs.push({ key: t.wkey, idx: -2, t: b.t, fvg: null, placed: {}, miss: {}, log: [`Gyors emelkedés short → ${sub}: belépő ${f3(e)}, cél ${f3(t.tp.p)}`] });
  }
  function idoStep(i, b) {
    if (cfg.startT && b.t < cfg.startT) return;
    const T = b.t + 300000, k = IHi.get(T); if (k == null || k < 48) return;
    const mo = new Date(T).getUTCFullYear() * 12 + new Date(T).getUTCMonth();
    if (mo !== idoSt.month) { idoSt.month = mo; idoSt.start = allEq(T); idoSt.pnl = 0; idoSt.halt = false; }
    if (idoSt.halt || T < idoSt.pause || halted) return;
    const op = trades.filter(t => (t.ido || t.idoD) && t.state === "aktív"); if (op.length >= 2 || op.some(t => T - t.from < 4 * 3600000)) return;
    const x = IH[k]; let h24 = 0, h48 = 0; for (let q = k - 47; q <= k; q++) { h48 = Math.max(h48, IH[q].h); if (q > k - 24) h24 = Math.max(h24, IH[q].h); }
    if (!((h24 - x.c) / h24 >= 0.12 || (h48 - x.c) / h48 >= 0.15)) return;
    if (IDOM === "dca") {      // a jel DCA-s körként (RSI-KDJ-szerű méretezés, v4.53 létra + zuhanásőr) az SB-rács számlákon
      const dir = 1; { const v = fltVeto(dir, T); if (v) { (globalThis.__veto = globalThis.__veto || []).length < 5000 && globalThis.__veto.push({ t: b.t, dir, window: "Gyors esés", v }); return; } } let sub = null; for (let z = 0; z < cfg.sbAccs.length; z++) { const a2 = cfg.sbAccs[(rot + z) % cfg.sbAccs.length]; if (liveSub(a2, dir) < SLN + (V.bigSlot ? 1 : 0)) { sub = a2; rot = (rot + z + 1) % cfg.sbAccs.length; break; } }
      if (!sub) return; let e = b.c, lim = false;
      // kísérlet (V.ido2Lim; Zsófi, 2026-12-03): ha 24 órán belül már volt gyors esés long, az újabb nem piaci áron, hanem limittel
      // a likviditásra (a 48 órás alj fölé 0,1 %-kal) kerül, 24 óráig él
      if (V.ido2Lim && trades.some(t => t.idoD && T - t.from < 86400000)) { if (trades.some(t => t.idoD && t.state === "vár")) return;
        let lo = Infinity; for (let q = k - 47; q <= k; q++) lo = Math.min(lo, IH[q].l); if (lo < b.c * 0.997) { e = lo * 1.001; lim = true; } }
      const legs = [{ p: e, why: lim ? "gyors esés long (limit a likviditáson)" : "gyors esés long (piaci)", units: U0 }];
      for (let q = 1; q < 4; q++) { const prev = legs[q - 1].p, st = stepD(prev, 4); legs.push({ p: prev - dir * st, why: `DCA${q}`, units: LU[q] }); }
      if (V.dynL) dynLegs(dir, legs);   // Zsófi mély, fix helyű létrája (2026-12-07)
      const worst = legs[3].p - dir * stepD(legs[3].p, 4), wl = legs.reduce((y, l) => y + l.units * dir * (l.p - worst), 0), eq2 = sizeEq(sub, T);
      const cap = 10 * eq2 / legs.reduce((y, l) => y + l.units * l.p, 0), uFull = Math.min((RISK ?? 0.25) * eq2 / wl, cap), unit = Math.floor(Math.min(uFull, crashCapUnit(sub, dir, legs, e, eq2)) * 10) / 10;
      if (!(unit > 0) || unit < MINF * uFull) return;
      const t = { id: ++id, acc: "SB", sub, rk: true, idoD: true, dir, legs, unit, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: b.t, window: "Gyors esés long (DCA)",
        wkey: "idod" + T, fvg: null, target: null, L: null, atr: x.atr, fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [], noTp1: true };
      setTp(t, e * (1 + IDOTP), `gyors esés: +${Math.round(IDOTP * 100)} %`, b); trades.push(htfAdj(t, b)); if (lim) t.limExp = b.t + 86400000; else fill(t, 0, b, TAKER_); idoSt.n++; return;
    }
    const a = x.atr, lo = Math.min(IH[k].l, IH[k - 1].l, IH[k - 2].l), stop = lo - 0.1 * a, e = b.c, r = e - stop;
    if (!(r > 0.05 * a) || r > 5 * a) return;
    const eqT = allEq(T), risk = IDO * eqT, eqA = base(IACC, T) + (realSub[IACC] || 0), qty = Math.floor(Math.min(risk / r, 10 * eqA / e) * 10) / 10; if (!(qty > 0)) return;
    const t = { id: ++id, acc: "SB", sub: IACC, ido: true, dir: 1, legs: [{ p: e, why: "gyors esés long (piaci)", units: 1 }], unit: qty, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: b.t, window: "Gyors esés long",
      wkey: "ido" + T, fvg: null, target: null, L: null, atr: a, fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [], noTp1: true, stop, r, risk };
    setTp(t, e + 3 * r, "3R", b); trades.push(htfAdj(t, b)); fill(t, 0, b, TAKER_); idoSt.n++; idoSt.list.push({ id: t.id, t: T, e, stop, risk });
    logs.push({ key: t.wkey, idx: -2, t: b.t, fvg: null, placed: {}, miss: {}, log: [`Gyors esés long → ${IACC}: belépő ${f3(e)}, stop ${f3(stop)}, cél ${f3(t.tp.p)} (3R), kockázat ${Math.round(risk)} $`] });
  }
  let ptAt = 0;
  function ptStep(i, b, lines) {
    if (halted || V.noSB || sbDead) return;
    for (const o of PT) { if (!o.rev || o.used || o.hitT !== b.t) continue; o.used = true;
      const dir = -o.d; let sub = null; for (let z = 0; z < cfg.sbAccs.length; z++) { const a2 = cfg.sbAccs[(rot + z) % cfg.sbAccs.length]; if (liveSub(a2, dir) < SLN) { sub = a2; rot = (rot + z + 1) % cfg.sbAccs.length; break; } }
      if (!sub) continue;
      const e = o.tgt, legs = [{ p: e, why: `mintacél-forduló belépő (${o.why})`, units: U0 }];
      // V.patRevStop (pl. 0.02): DCA nélkül, kemény stop 1 ATR-rel túl, kockázat a számla tőkéjének ennyi része – ahogy mérve volt
      if (V.patRevStop) { for (let q = 1; q < 4; q++) legs.push({ p: e - dir * 1e6, why: "nincs DCA (stoppal)", units: 0 }); const eq2 = sizeEq(sub, b.t), q = Math.min(V.patRevStop * eq2 / o.A, 10 * eq2 / e), unit = Math.floor(q * 10) / 10; if (!(unit > 0)) continue;
        const t = { id: ++id, acc: "SB", sub, rk: true, pt: true, hs: e - dir * o.A, dir, legs, unit, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: b.t, window: "Mintacél-forduló (stoppal)",
          wkey: "pt" + b.t + dir, fvg: null, target: null, L: null, atr: o.A, fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [], noTp1: true, why: o.why };
        setTp(t, e + dir * 2 * o.A, `2 ATR (${o.tf}) a mintacéltól`, b); trades.push(htfAdj(t, b)); fill(t, 0, b, MAKER); continue; }
      for (let q = 1; q < 4; q++) { const prev = legs[q - 1].p, st = stepD(prev, 4); legs.push({ p: prev - dir * st, why: `DCA${q}`, units: LU[q] }); }
      if (V.dynL) dynLegs(dir, legs);   // Zsófi mély, fix helyű létrája (2026-12-07)
      const worst = legs[3].p - dir * stepD(legs[3].p, 4), wl = legs.reduce((x, l) => x + l.units * dir * (l.p - worst), 0), eq2 = sizeEq(sub, b.t);
      const cap = 10 * eq2 / legs.reduce((x, l) => x + l.units * l.p, 0), uFull = Math.min((RISK ?? 0.25) * eq2 / wl, cap), unit = Math.floor(Math.min(uFull, crashCapUnit(sub, dir, legs, e, eq2)) * 10) / 10;
      if (!(unit > 0) || unit < MINF * uFull) continue;
      const t = { id: ++id, acc: "SB", sub, rk: true, pt: true, dir, legs, unit, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: b.t, window: "Mintacél-forduló",
        wkey: "pt" + b.t + dir, fvg: null, target: null, L: null, atr: o.A, fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [], noTp1: true, why: o.why };
      setTp(t, e + dir * 2 * o.A, `2 ATR (${o.tf}) a mintacéltól`, b);
      trades.push(htfAdj(t, b)); logs.push({ key: t.wkey, idx: -2, t: b.t, fvg: null, placed: {}, miss: {}, log: [`Mintacél-forduló ${side(dir)} → ${sub} (${o.why} célja ${f3(e)} elérve), TP ${f3(t.tp.p)}`] });
      fill(t, 0, b, MAKER);
    }
  }
  // kísérlet (Zsófi, 2026-12-03): általános DCA-s kör nyitása (reverse / gapzárás) – ugyanaz a lábkiosztás és méretezés, mint az RSI-KDJ-nél
  // kísérlet (V.mer, Zsófi 2026-12-04 – sávos/meridiános méretezés): a kör mérete a két tartományban elfoglalt helyhez igazodik –
  //  (1) a teljes eddigi tartomány (ATH–ATL), (2) a nagy mozgás tartománya (az utolsó V.merLook nap csúcsa–mélye, 4h gyertyákból).
  //  Mindkettőn a kör irányába mért mélység fib-szintekkel: long a csúcstól lefelé 0,5 / 0,618 / 0,786 / 0,886-on túl egyre nagyobb,
  //  0,382 fölött kisebb (shortnál fordítva). A két szorzó összeszorozva, V.merMin–V.merMax közé vágva. V.mer = "up": csak növel.
  // a két méretjel: (A) meridián / fib – a kör iránya szerint a teljes vagy a 60 napos tartomány 0,618-on túli mélysége;
  //  (B) kimerülési zóna – egy ellenirányú 4h+ minta mért célja az elmúlt 3 napban teljesült, és az ár a cél 3 %-án belül van.
  //  Egy jel: V.szSizeA (1,15×), mindkettő: V.szSizeB (1,4×)
  var BEARC = null; function bearAt(T) { if (!szNow || szNow.trend !== -1) return false; if (V.bear === "hype") return true;
    const B = cfg.btc1h || globalThis.szezsoBtc1h || []; if (!BEARC) BEARC = { bt: B.map(x => x.t), bc: B.map(x => x.c), H4: cfg.bars4h || [] };
    const at = (ts, cs, t) => { let lo = 0, hi = ts.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (ts[m] <= t) { k = m; lo = m + 1; } else hi = m - 1; } return k < 0 ? null : cs[k]; };
    const H4 = BEARC.H4, h4t = BEARC.h4t || (BEARC.h4t = H4.map(x => x.t + 14400000)), h4c = BEARC.h4c || (BEARC.h4c = H4.map(x => x.c));
    if (V.bear === "dec") { const h0 = at(h4t, h4c, T - 30 * 86400000), h1 = at(h4t, h4c, T), b0 = at(BEARC.bt, BEARC.bc, T - 30 * 86400000 - 3600000), b1 = at(BEARC.bt, BEARC.bc, T - 3600000);
      if (!h0 || !h1 || !b0 || !b1) return true; return (h1 / h0) / (b1 / b0) - 1 < (V.bearDec ?? 0.15); }
    if (V.bear === "btc") { let sm = 0, c = 0; for (let d = 1; d <= 50; d++) { const x = at(BEARC.bt, BEARC.bc, T - d * 86400000 - 3600000); if (x) { sm += x; c++; } }
      const b1 = at(BEARC.bt, BEARC.bc, T - 3600000); return c > 30 && b1 != null && b1 < sm / c; }
    return true; }
  function szSizeMul(dir, P, T) { let A = false, Bf = false, nm = "";
    const H4 = cfg.bars4h; if (H4 && H4.length > 50) { let mx = -Infinity, mn = Infinity, mx60 = -Infinity, mn60 = Infinity;
      for (const x of H4) { if (x.t + 14400000 > T) break; mx = Math.max(mx, x.h); mn = Math.min(mn, x.l); if (x.t >= T - 60 * 86400000) { mx60 = Math.max(mx60, x.h); mn60 = Math.min(mn60, x.l); } }
      const r = (H, L) => H > L ? (dir > 0 ? (H - P) / (H - L) : (P - L) / (H - L)) : 0; A = r(mx, mn) >= 0.618 || r(mx60, mn60) >= 0.618; }
    const g = szTg.find(g => g.dir === -dir && g.hit && T - g.hit <= 3 * 86400000 && Math.abs(P / g.p - 1) <= 0.03); if (g) { Bf = true; nm = g.name; }
    let C = false; if (V.htf) { const x = htfAt(T); C = dir > 0 ? x.os : x.ob; }
    const n = (A ? 1 : 0) + (Bf ? 1 : 0) + (C ? 1 : 0), MUL = V.szSizeM || [1, 1.15, 1.3, 1.5];
    // kísérlet (V.bear, Zsófi 2026-12-05 – medvepiaci fék): megerősített medvepiacban a long nem kap méretnövelést; a mérvadó a HYPE
    //  saját nagy szerkezete (heti/napi folyosó esik). "dec": nem fékez, ha a HYPE 30 nap alatt V.bearDec-kel (15 %) erősebb volt a
    //  BTC-nél (elszakadás = altszezon); "btc": csak ha a BTC is a napi 50-es átlaga alatt van. V.bearX: a long alapmérete is ennyiszeres.
    let mul = MUL[n], br = false; if (dir > 0 && V.bear && bearAt(T)) { br = true; mul = Math.min(mul, 1) * (V.bearX ?? 1); }
    if (br) return { mul, why: `medvepiaci fék (a HYPE nagy szerkezete esik)${mul < 1 ? " – kisebb long" : ""}` };
    return { mul, why: mul > 1 ? `méret ${mul}× (${[A ? "fib/meridián mélyen" : "", Bf ? "kimerülési zóna: " + nm + " célja teljesült" : "", C ? (dir > 0 ? "nagy idősíkon túladott" : "nagy idősíkon túlvett") : ""].filter(Boolean).join(" + ")})` : "" }; }
  // ellenirányú óvatosság: túladott piacon a short, túlvett piacon a long kisebb (vagy nem nyílik)
  // V.htfAll: az óvatosság MINDEN új körre (rács, jelre nyíló, felpattanás, gyors emelkedés, minta…) egy helyen, a létrehozáskor
  // V.noShortZ (Zsófi, 2026-12-05 – „bizonyos árakat tényleg nem szabadna shortolni”): nem nyílik ÚJ short (semmilyen típus),
  //  ha az ár a nagy tartomány(ok) aljánál van – a 4h-s ATH–ATL és az utolsó V.merLook (60) nap tartományában is az alsó
  //  V.noShortZ részben (pl. 0,3: a 0,7-es visszahúzáson túl = a korrekciós dobozon túl, mélyen diszkontban). V.noLongZ: tükörben.
  function rng60(T) { const H4 = cfg.bars4h; if (!H4 || H4.length < 50) return null; let H = -Infinity, L = Infinity; const from = T - 60 * 86400000;
    for (const x of H4) { if (x.t + 14400000 > T) break; if (x.t >= from) { H = Math.max(H, x.h); L = Math.min(L, x.l); } } return H > L ? { H, L } : null; }
  function zoneBlock(dir, P, T) { const Z = dir < 0 ? V.noShortZ : V.noLongZ; if (!Z) return false; const H4 = cfg.bars4h; if (!H4 || H4.length < 50) return false;
    let M = -Infinity, N = Infinity, H = -Infinity, L = Infinity; const from = T - (V.merLook ?? 60) * 86400000;
    for (const x of H4) { if (x.t + 14400000 > T) break; M = Math.max(M, x.h); N = Math.min(N, x.l); if (x.t >= from) { H = Math.max(H, x.h); L = Math.min(L, x.l); } }
    const r = (Hh, Ll) => Hh > Ll ? (dir < 0 ? (P - Ll) / (Hh - Ll) : (Hh - P) / (Hh - Ll)) : 1;
    return V.zoneAny ? (r(M, N) < Z || r(H, L) < Z) : (r(M, N) < Z && r(H, L) < Z); }
  // v4.8-kísérlet (Zsófi, 2026-12-06 – „max 2 DCA-val ki kell jönnie, de komolyan”): V.blockT = ["London:1", …] (ablak-név eleje:irány)
  //  nem nyílik; V.maxDca = 2: a 3. lábtól nincs DCA; V.dcaW: a DCA-lábak távolsága a belépőtől ennyiszeres (tágabb);
  //  V.dcaStop: az utolsó engedett láb után ennyivel (arány) stop (a régi V.hardStop „vészkijárat” mással ütközne); V.riskPct: a kör mérete úgy, hogy a teljesen kitöltött kör
  //  vesztesége a stopnál legfeljebb a számla tőkéjének ennyi része legyen (így a tőkeáttétel szabadabb, de likvidáció nem lehet)
  var CDL = null;   // var: a fő ciklus korábban fut, mint ez a sor (TDZ)
  function cdlDir(T, d) {
    if (!CDL) { CDL = []; const mk = ms => { const o = []; for (const x of bars) { const k = x.t - x.t % ms, g = o[o.length - 1]; if (!g || g.t !== k) o.push({ t: k, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v || 0 }); else { g.h = Math.max(g.h, x.h); g.l = Math.min(g.l, x.l); g.c = x.c; g.v += x.v || 0; } } return o; };
      for (const [tf, ms] of [["15m", 900000], ["1h", 3600000], ["4h", 14400000]]) { const B = mk(ms), good = CANDLE_GOOD.filter(x => x.tf === tf && x.R >= (V.cdlR ?? 0.2));
        for (const sg of candleScan(B)) for (const [nm, dd] of [[sg.name, sg.dir], [sg.name + " (fordítva)", -sg.dir]]) { if (!dd) continue;
          const g = good.find(x => x.name === nm && (x.f === "mind" || (x.f === "szinten" && sg.lvl) || (x.f === "volumen" && sg.vol) || (x.f === "szint+vol" && sg.strong))); if (g) CDL.push({ t: B[sg.i].t + ms, dir: dd }); } }
      CDL.sort((a, c) => a.t - c.t); }
    const W = (V.cdlWin ?? 4) * 3600000; let r = 0; for (let k = CDL.length - 1; k >= 0; k--) { const x = CDL[k]; if (x.t > T) continue; if (x.t < T - W) break; if (x.dir === d) return d; r = x.dir; } return r; }
  function riskAdj(t, b) {
    if (!t || t.ext || !t.legs || !t.legs.length) return;
    if (V.blockT && V.blockT.some(x => { const [w, dd] = x.split(":"); return (t.window || "").startsWith(w) && (!dd || +dd === t.dir); })) { t.state = "lejárt"; t.closeT = b.t; t.zoneBlocked = true; return; }
    // V.boostT (Zsófi, 2026-12-06 – „a hasznos típusok a lehető maximum méretet kapják, ami belefér a korlátainkba”): { "ablak-név eleje": szorzó }
    if (V.boostT && t.unit > 0) { for (const [w, x] of Object.entries(V.boostT)) if ((t.window || "").startsWith(w)) { const u0 = t.unit; t.unit *= x;
      if (V.boostCap && t.sub) t.unit = Math.max(u0, Math.min(t.unit, Math.floor(crashCapUnit(t.sub, t.dir, t.legs, t.legs[0].p, sizeEq(t.sub, b.t)) * 10) / 10));   // a krach-próba fölé nem
      t.boost = t.unit / u0; break; } }
    // V.zoneSz (Zsófi, 2026-12-07 – a meridiános ötlet pontosítása): 60 alatt a long a nagyobb, 60–90 semleges, 90 fölött a short
    //  a nagyobb. A kedvezett irány V.zoneSz-szeres (a krach-próba fölé nem), a másik V.zoneMin-szeres (0,5). V.zoneLv = [60, 90].
    //  A tükrözött piacon (globalThis.SZ_ZMIR = C, ár → C/ár) a zónák is tükrözve: C/90 alatt long, C/60 fölött short.
    if (V.zoneSz && t.unit > 0) { const [L0, H0] = V.zoneLv || [60, 90], C = globalThis.SZ_ZMIR, lo = C ? C / H0 : L0, hi = C ? C / L0 : H0, e0 = t.legs[0].p;
      const fav = e0 < lo ? 1 : e0 > hi ? -1 : 0;
      if (fav) { const u0 = t.unit; if (fav === t.dir) { t.unit *= V.zoneSz; if (t.sub) t.unit = Math.max(u0, Math.min(t.unit, Math.floor(crashCapUnit(t.sub, t.dir, t.legs, e0, sizeEq(t.sub, b.t)) * 10) / 10)); }
        else t.unit = Math.max(0.1, Math.floor(u0 * (V.zoneMin ?? 0.5) * 10) / 10);
        t.zone = t.unit / u0; } }
    const d = t.dir, e = t.legs[0].p, T = b.t + 300000;
    if (V.vesz && veszRed(b.t)) { t.state = "lejárt"; t.closeT = b.t; t.zoneBlocked = true; return; }
    // V.patFilt (Zsófi, 2026-12-06 – „a kialakuló mintákat tessék komolyan venni”): nem nyílik kör egy alakuló 4h/1D minta ellen,
    //  amelynek célja legalább 5 %-ra van; V.patTp: a cél a legközelebbi azonos irányú (alakuló vagy kitört) 4h/1D minta célja (≥ 3 %);
    //  V.patStop: a stop az azonos irányú minta érvénytelenítési szintje (ha a belépő mögött van, 25 %-on belül) – a mögötte lévő
    //  DCA-lábak kimaradnak; a kör mérete ebből a kockázatból (V.riskPct)
    const H = szNow ? szNow.hyps.filter(h => h.tf === "4h" || h.tf === "1D") : [];
    if (V.patFilt && H.some(h => h.state === "alakul" && h.dir === -d && Math.abs(h.target / e - 1) >= 0.05)) { t.state = "lejárt"; t.closeT = b.t; t.zoneBlocked = true; return; }
    if (V.cdl) { const c = cdlDir(T, d); if (V.cdl === "conf" && c !== d) { t.state = "lejárt"; t.closeT = b.t; t.zoneBlocked = true; return; }
      if (V.cdl === "boost" && t.unit > 0) t.unit *= c === d ? (V.cdlX ?? 1.25) : c === -d ? 0.5 : 1; }
    // V.vote (Zsófi, 2026-12-06 – „a belépés irányát az együttállás döntse el”): irányszavazás [−1, 1] – szerkezetolvasó (minták,
    //  zászló, ék, Wyckoff-olvasatok; súly V.voteW[0]), volumendivergencia (cfg.vdAt), Wyckoff (megerősítve), nagy idősíkú RSI,
    //  gyertyaformák. A többséggel szemben (≤ −V.vote) nem nyílik kör; erős egyetértésnél (≥ V.voteBig) a méret V.voteX-szeres.
    // V.zoneN (Zsófi, 2026-12-06 – „azt a láncszemet, amit már kétszer lekereskedtek rövid időn belül, szkippelni kell”)
    if (V.zoneN) { const W = (V.zoneWin ?? 24) * 3600000, tol = V.zoneTol ?? 0.01;
      const n = trades.filter(x => x !== t && !x.ext && x.dir === d && x.fills && x.fills.length && x.fills[0].t >= b.t - W && Math.abs(x.fills[0].p / e - 1) <= tol).length;
      if (n >= V.zoneN) { t.state = "lejárt"; t.closeT = b.t; t.zoneBlocked = true; return; } }
    if (V.vote) { const W = V.voteW || [2, 1, 1, 1, 0.5]; let sc = 0, sw = 0; const add = (w, x) => { if (x == null || !isFinite(x)) return; sc += w * x; sw += w; };
      const sm = szNow && szNow.sum; if (sm && sm.bull + sm.bear > 0) add(W[0], (sm.bull - sm.bear) / (sm.bull + sm.bear));
      if (cfg.vdAt) add(W[1], Math.sign(cfg.vdAt(T) || 0));
      { const { wt } = wyType(T, "vote"), w0 = cfg.wyAt ? cfg.wyAt(T) : null, ev = (w0 && w0.events) || [];
        if (/akkumul/i.test(wt) && ev.includes("Spring") && ev.includes("SOS")) add(W[2], 1); else if (/disztrib/i.test(wt) && ev.includes("UTAD") && ev.includes("SOW")) add(W[2], -1); else add(W[2], 0); }
      { const x = htfAt(T); add(W[3], x.os && !x.ob ? 1 : x.ob && !x.os ? -1 : 0); }
      if (W[4]) add(W[4], cdlDir(T, d));
      const v = sw ? sc / sw : 0; t.vote = +v.toFixed(2);
      if (d * v <= -V.vote) { t.state = "lejárt"; t.closeT = b.t; t.zoneBlocked = true; return; }
      if (V.voteBig && d * v >= V.voteBig && t.unit > 0) { t.unit *= (V.voteX ?? 1.5);
        // v5 swing: ultraerős belépőnél a cél a szerkezetolvasó legtávolabbi célja (ha legalább V.swing, pl. 10 %), rögzítve
        if (V.swing && sm) { const x = d > 0 ? sm.extUp : sm.extDn; if (x != null && d * (x - e) / e >= V.swing) { setTp(t, x - d * 2 * tick, "swing: a legtávolabbi mintacél", b); t.fixTp = true; t.swing = true; } } } }
    const same = H.filter(h => h.dir === d && (h.state === "alakul" || h.state === "kitört"));
    if (V.patTp) { const c = same.map(h => h.target).filter(p => d * (p - e) / e >= 0.03).sort((x, y) => d * (x - y))[0]; if (c != null) setTp(t, c - d * 2 * tick, "minta célja (4h/1D)", b); }
    // V.letraTp / V.letraFlt (Zsófi, 2026-12-06 – céllétra: ék TP1, zászló 2. legközelebbi cél, csésze 0,382–0,618 fül 50%):
    //  az események (globalThis.SZ_LETRA, a tesztkörnyezet tölti be: teszt/gen_letra_ev.py) T-ben akkor élnek, ha t ≤ T < end
    //  (end = a cél vagy az érvénytelenítés első érintése – a T-ig lezajlott árból ismert). letraFlt: nem nyílik kör egy élő,
    //  ellenirányú esemény ellen, amelynek célja legalább V.letraFltMin (1 %) távolságra van; letraTp: a TP a legközelebbi élő,
    //  azonos irányú esemény célja, ha legalább V.letraMin (1 %) távolságra van a belépőtől
    if (V.anchor || V.plusClose) { const R = rng60(T); if (R) { const pos = (e - R.L) / (R.H - R.L), Z = V.anchorZ ?? 0.15; t.jo = d > 0 ? pos <= Z : pos >= 1 - Z; }
      if (V.plusClose && T < PLC.until && !t.jo) { t.state = "lejárt"; t.closeT = b.t; t.zoneBlocked = true; return; }
      if (V.plusClose && PLC.opp && PLC.opp.d === d) { const o = V.plusOpp ?? 0.15; if (d < 0 ? e < PLC.opp.p * (1 + o) : e > PLC.opp.p * (1 - o)) { t.state = "lejárt"; t.closeT = b.t; t.zoneBlocked = true; return; } PLC.opp = null; } }
    if ((V.letraTp || V.letraFlt) && globalThis.SZ_LETRA) { const LE = globalThis.SZ_LETRA.filter(x => x.t <= T && T < x.end);
      if (V.letraFlt && LE.some(x => x.dir === -d && -d * (x.tgt - e) / e >= (V.letraFltMin ?? 0.01))) { t.state = "lejárt"; t.closeT = b.t; t.zoneBlocked = true; return; }
      if (V.letraTp) { const c = LE.filter(x => x.dir === d && d * (x.tgt - e) / e >= (V.letraMin ?? 0.01)).sort((x, y) => d * (x.tgt - y.tgt))[0];
        if (c) { setTp(t, c.tgt - d * 2 * tick, `céllétra: ${c.kind} célja`, b); t.letra = c.kind; } } }
    let ps = null; if (V.patStop) { const c = same.map(h => h.stop).filter(p => p > 0 && d * (e - p) > 0 && d * (e - p) / e <= 0.25).sort((x, y) => d * (y - x))[0]; if (c != null) ps = c; }
    if (V.dcaW && V.dcaW !== 1) for (let k = 1; k < t.legs.length; k++) t.legs[k].p = e + (t.legs[k].p - e) * V.dcaW;
    if (V.maxDca != null) for (let k = V.maxDca + 1; k < t.legs.length; k++) { t.legs[k].units = 0; t.legs[k].off = true; t.legs[k].p = d > 0 ? -1 : 1e12; }
    if (ps != null) for (let k = 1; k < t.legs.length; k++) if (!t.legs[k].off && d * (t.legs[k].p - ps) <= 0) { t.legs[k].units = 0; t.legs[k].off = true; t.legs[k].p = d > 0 ? -1 : 1e12; }
    if (V.dcaStop || ps != null) { const lastK = Math.min(t.legs.length - 1, V.maxDca ?? 3); let j = lastK; while (j > 0 && t.legs[j].off) j--; t.hs = ps != null ? ps : t.legs[j].p * (1 - d * V.dcaStop);
      if (V.riskPct && t.sub && t.unit > 0) { let lossU = 0; for (let k = 0; k <= j; k++) lossU += (t.legs[k].units || 0) * d * (t.legs[k].p - t.hs);
        const eqR = sizeEq(t.sub, b.t); if (lossU > 0) { const cap = V.riskPct * eqR / lossU; if (t.unit > cap) t.unit = Math.max(0.0001, cap); } } }
    if (V.swg && t.unit > 0 && t.legs.length > 1) swgAdj(t, b);
    if (V.mr && t.unit > 0 && t.legs.length > 1 && t.state !== "lejárt") mrAdj(t, b);
    if (V.anc && t.unit > 0 && t.legs && t.legs.length && t.state !== "lejárt" && !t.ext) ancAdj(t, b);
  }
  // V.swg (Zsófi, 2026-12-08 – „swing + dinamikus átlagár + tág DCA, a rács alternatívájaként”): a v4.81 jelei, helyei, irányszűrői
  //  és krach-kerete változatlanok; csak a kör pozíciókezelése más: belépő + legfeljebb 2 TÁG DCA a kör saját MÉRT lábszintjei közül
  //  (a v4.81 létrájának egyezési/OB/rés-szintjei): DCA1 az első láb, ami legalább V.swgD1 (4 %) távol van, DCA2 az első, ami legalább
  //  V.swgD2 (10 %) távol van (ha nincs ilyen, a legtávolabbi láb). Súlyozás: V.swg = "w124" → 1-2-4; V.swg = "fix" → a lábak mérete úgy,
  //  hogy kitöltés után az átlag a láb és az előző átlag közé, a lábtól V.swgF (0,375) arányra essen (Zsófi példája: 2000 / 1960 → 1975,
  //  1920 → 1950, azaz a lábtól a belépő felé 0,375-re): q = (Q·A − C) / (P − A). Stop: az utolsó láb mögött V.swgSt (2 %). Méret: a teljesen kitöltött kör vesztesége a stopnál
  //  = a (közös) tőke V.swgR része (1 / 2 / 3 %), a krach-keret és a 10× tőkeáttétel fölé nem. A TP-logika a v4.81-é (rész-TP, 2. cél).
  // V.mr (Zsófi, 2026-12-08 este – „2-2-es mobil rács”): a v4.81 jelei/helyei/irányszűrői/krach-kerete változatlanok, a pozíciókezelés:
  //  belépő (1 egység) + EGY tág DCA a kör saját mért lábszintjei közül (az első, ami legalább V.mrD (4 %) távol van; a mobil rács
  //  következő köre V.mrNW-szer (1,5) távolabb) – 3-szoros, 4-szeres, ha a DCA-szint erős egyezés (EGYEZÉS ≥ V.mrC (7) vagy napi OB);
  //  NINCS fix stop. TP1 = a kör saját (kis minta / FVG) célja: ott 60 % zár, és UGYANABBA az irányba nyílik a következő kör (ha
  //  az irányban 2-nél kevesebb fut); a maradék 40 % pozitív stoppal (átlag + díjak) a nagy (4h/1D) mintacélig fut. Irányonként
  //  legfeljebb 2 kör (2-2). Alapméret: a belépő kötési értéke a közös tőke V.mrB része (0,25 / 0,5 / 1); árzóna (V.mrZ): 60 alatt
  //  a long, 90 fölött a short V.mrZ-szeres, a másik irány 0,5-szörös (V.mrZm: "fix" | "mer" meridián | "both"); a krach-keret és a
  //  10× tőkeáttétel fölé soha.
  var MRN = false, MRG = null, MR4 = null;
  function mrEq(sub, T) { return V.oneAcct ? (SUBS1().reduce((x, a) => x + sizeEq(a, T), 0) || sizeEq(sub, T)) : sizeEq(sub, T); }
  function mrSz(T) { if (szNow && (V.sz || V.szTp || V.etap)) return szNow; if (!SZS) SZS = makeSz(fltPrep().H, { wy: V.szWy || V.szSpring }); return SZS.at(Math.floor(T / 14400000) * 14400000); }   // a nagy (4h/1D) minták a szerkezetolvasóból – akkor is, ha a v4.81-ben ki van kapcsolva
  function mrZone(d, e, T) { if (!V.mrZ) return 1; const Z = V.mrZ, m = V.mrZm || "fix", C = globalThis.SZ_ZMIR; let f = 0;
    if (m === "fix" || m === "both") { const [L0, H0] = V.zoneLv || [60, 90], lo = C ? C / H0 : L0, hi = C ? C / L0 : H0; f = e < lo ? 1 : e > hi ? -1 : 0; }
    let x = f === 0 ? 1 : f === d ? Z : (V.zoneMin ?? 0.5);
    if (m === "mer" || m === "both") { const R = rng60(T); if (R) { const pos = (e - R.L) / (R.H - R.L), k = Math.max(-1, Math.min(1, (0.5 - pos) * 2)) * d;   // +1: a kedvezett szélen
      const y = k >= 0 ? 1 + k * (Z - 1) : 1 + (-k) * ((V.zoneMin ?? 0.5) - 1); x = m === "both" ? Math.max(Math.min(x * y, Z), V.zoneMin ?? 0.5) : y; } }
    return x; }
  function mrAdj(t, b, nextOf) {
    const d = t.dir, e = t.legs[0].p, T = b.t + 300000;
    const live2 = trades.filter(x => x !== t && x.mr && x.dir === d && (x.state === "aktív" || x.state === "vár")).length;
    if (live2 >= 2) { t.state = "lejárt"; t.closeT = b.t; t.zoneBlocked = true; return; }
    // 1. pont (Zsófi: „láttam, hogy a minta hova mutat” – az irány a nagy 4h/1D minta mért célja felé): ha alakuló/kitört 4h/1D minta
    //  célja ELLENÜNK mutat (legalább 3 %-ra), és velünk egy sem, nem nyílik kör (V.mrDir, alapból be)
    if (V.mrDir ?? 1) { const SN = mrSz(T), HH = SN ? SN.hyps.filter(h => (h.tf === "4h" || h.tf === "1D") && (h.state === "alakul" || h.state === "kitört") && h.target != null) : [];
      // a „nagy minta iránya”: súlyozott szavazás a legalább 3 %-os célú 4h/1D mintákból (1D kétszeres, kitört kétszeres súly) –
      //  egyszerre szinte mindig van mindkét irányú alakuló minta, ezért nem elég, hogy van-e ellenirányú
      let vt = 0; for (const h of HH) if (h.dir * (h.target - e) / e >= 0.03) vt += h.dir * (h.tf === "1D" ? 2 : 1) * (h.state === "kitört" ? 2 : 1);
      if (vt * d < 0) { t.state = "lejárt"; t.closeT = b.t; t.zoneBlocked = true; t.mrDirBlock = true; return; } }
    const P = t.legs.slice(1).filter(l => !l.off && l.p > 0 && l.p < 1e11 && d * (e - l.p) > 0).sort((x, y) => d * (y.p - x.p));
    const D = (V.mrD ?? 0.04) * (nextOf || MRN ? (V.mrNW ?? 1.5) : 1); let L1 = P.find(l => d * (e - l.p) / e >= D) || P[P.length - 1];
    let p1 = L1 ? L1.p : e * (1 - d * D); if (d * (e - p1) / e < D) p1 = e * (1 - d * D);
    const m = L1 && /EGYEZÉS (\d+)/.exec(L1.why || ""), strong = (m && +m[1] >= (V.mrC ?? 7)) || /order blokk/.test((L1 && L1.why) || ""), w = strong ? 4 : 3;
    const proto = t.legs[0]; t.legs = [Object.assign({}, proto, { p: e, units: 1, off: false }), { p: p1, why: `mobil rács DCA (${w}×${strong ? ", erős egyezés" : ""})`, units: w, off: false }, { p: d > 0 ? -1 : 1e12, why: "–", units: 0, off: true }, { p: d > 0 ? -1 : 1e12, why: "–", units: 0, off: true }];
    t.mr = true; t.swg = "mr"; t.swgN = 2; t.hs = null; t.mrW = w;
    { const nx = P.find(l => d * (p1 - l.p) / e >= 0.02); t.mrNext = nx ? nx.p : p1 * (1 - d * (V.mrInvD ?? 0.10)); }
    // célok: TP1 = a kör saját célja; TP2 = a legközelebbi, TP1-en túli azonos irányú 4h/1D mintacél (különben TP1 + a TP1-ig tartó táv)
    const tp1 = t.tp && t.tp.p > 0 && d * (t.tp.p - e) > 0 ? t.tp.p : e * (1 + d * 0.03);
    const SN2 = mrSz(T), H = SN2 ? SN2.hyps.filter(h => (h.tf === "4h" || h.tf === "1D") && h.dir === d && (h.state === "alakul" || h.state === "kitört")) : [];
    const big = H.map(h => h.target).filter(x => x != null && d * (x - tp1) > 0).sort((x, y) => d * (x - y))[0];
    t.mrT1 = tp1; t.mrT2 = big ?? tp1 + (tp1 - e); t.mrBig = big != null;
    const eq = mrEq(t.sub, b.t), z = mrZone(d, e, T); t.mrZx = z;
    let unit = (V.mrB ?? 0.25) * eq / e * z; const notU = t.legs.reduce((x, l) => x + (l.off ? 0 : l.units * l.p), 0);
    unit = Math.min(unit, 10 * eq / notU); if (t.sub) unit = Math.min(unit, crashCapUnit(t.sub, d, t.legs, e, sizeEq(t.sub, b.t)));
    t.unit = Math.floor(unit * 10) / 10; if (!(t.unit > 0)) { t.state = "lejárt"; t.closeT = b.t; t.zoneBlocked = true; }
    t.mrLegs = t.legs; t.mrUnit = t.unit;
  }
  function mrManage(t, b, i) { const d = t.dir;
    if (t.state === "vár") { if (t.limExp && b.t > t.limExp) { t.state = "lejárt"; t.closeT = b.t; return; }
      if (d > 0 ? b.l <= t.legs[0].p - tick : b.h >= t.legs[0].p + tick) fill(t, 0, b, MAKER); else return; }
    if (t.state !== "aktív") return;
    if (t.sub && (V.subLiq ?? cfg.subLiq ?? true) && subLiqCheck(t.sub, b)) return;
    if (!t.mrHit && t.filled < 2 && (d > 0 ? b.l <= t.legs[1].p - tick : b.h >= t.legs[1].p + tick)) { fill(t, 1, b, MAKER); t.mrDca = true; }
    // V.mrInv (Zsófi 8. pont – „ha a minta érvénytelenné válik: 50 % tehermentesítés, majd jó helyen teljesre kiegészítő DCA”):
    //  érvénytelenedés = egy 4h gyertya TESTE a kör DCA-szintjén túl zár (a DCA kitöltve, a szerkezet letört) → a nyitott mennyiség
    //  50 %-a piaci áron zár; a kiegészítő DCA a következő mért szintre kerül (V.mrInvD, 10 %-kal a záróáron túl), a leadott mennyiségig
    //  – a krach-keret fölé nem. Újabb 4h testzárás a kiegészítő szinten túl → ismét 50 % (ismétlődik).
    // V.mrInv módjai (Zsófi, 2026-12-09: „próbáld ki mindhármat”): mi jelzi, hogy a beragadt kör tényleg rossz helyen van –
    //  "dir": a nagy (4h/1D) minták súlyozott iránya megfordult a kör ellen; "lvl": egy 4h zárás a DCA utáni KÖVETKEZŐ mért szinten
    //  (a v4.81-létra következő lába, különben +10 %) is túl van; "pat": a kör saját mintája érvénytelen (4h testzárás a minta
    //  érvénytelenítési szintjén túl – csak a minta + rés köröknél van ilyen szint); 1 / "body": a régi (4h testzárás a DCA-szinten túl).
    //  Ekkor a nyitott mennyiség 50 %-a piaci áron zár; a kiegészítő DCA a következő mért szintre kerül, a leadott mennyiségig (krach-keret alatt).
    if (V.mrInv && t.filled >= 2 && (b.t + 300000) % 14400000 === 0 && cfg.bars4h && t.lastFill !== b.t) {
      if (!MR4) { MR4 = new Map(); for (const x of cfg.bars4h) MR4.set(x.t + 14400000, x); }
      const x = MR4.get(b.t + 300000), M = V.mrInv; let trig = false, why = "";
      if (x) {
        if (M === 1 || M === "body") { const lvl = t.mrInvLvl ?? t.legs[1].p; trig = d * (lvl - x.c) > 0 && d * (x.o - x.c) > 0; why = "4h testzárás a DCA-szinten túl"; }
        else if (M === "lvl") { const lvl = t.mrInvLvl ?? t.mrNext; trig = lvl != null && d * (lvl - x.c) > 0; why = "a következő mért szint is áttörve (4h zárás)"; }
        else if (M === "pat") { const lvl = t.mrInvLvl ?? t.mrPatStop; trig = lvl != null && d * (lvl - x.c) > 0 && d * (x.o - x.c) > 0; why = "a kör mintája érvénytelen (4h testzárás a vonalon túl)"; }
        else if (M === "dir") { const SN = mrSz(b.t + 300000); let vt = 0; if (SN) for (const h of SN.hyps) if ((h.tf === "4h" || h.tf === "1D") && (h.state === "alakul" || h.state === "kitört") && h.target != null && h.dir * (h.target - b.c) / b.c >= 0.03) vt += h.dir * (h.tf === "1D" ? 2 : 1) * (h.state === "kitört" ? 2 : 1);
          const against = vt * d < 0; trig = against && !t.mrAgainst; t.mrAgainst = against; why = "a nagy minta iránya megfordult a kör ellen"; } }
      if (trig) {
        const q = t.open * 0.5; closePart(t, q, b.c, b, `mobil rács: ${why} – 50 % tehermentesítés`, TAKER_); t.mrInvN = (t.mrInvN || 0) + 1;
        const P2 = M === "lvl" && t.mrNext != null && d * (b.c - t.mrNext) > 0 ? t.mrNext : b.c * (1 - d * (V.mrInvD ?? 0.10));
        let add = q; const cu = crashCapUnit(t.sub, d, [{ p: P2, units: 1 }], P2, sizeEq(t.sub, b.t)); if (isFinite(cu)) add = Math.min(add, Math.max(0, cu));
        t.mrInvLvl = P2 * (1 - d * (V.mrInvD ?? 0.10)); t.mrAdd = add > 0 ? { p: P2, q: add } : null; return; } }
    if (t.mrAdd && (d > 0 ? b.l <= t.mrAdd.p - tick : b.h >= t.mrAdd.p + tick)) { const a = t.mrAdd; t.mrAdd = null;
      const fee = a.q * a.p * MAKER; t.cost += a.q * a.p; t.qty += a.q; t.open += a.q; t.avg = (t.avg * (t.open - a.q) + a.p * a.q) / t.open; t.fees += fee; if (t.sub) rsAdd(t, -(fee)); real -= fee;
      t.fills.push({ t: b.t, p: a.p, qty: a.q, why: "kiegészítő DCA (érvénytelenedés után)", fee }); t.lastFill = b.t; t.mrStop = posStop(ravg(t), d); events.push({ t: b.t, acc: "SB", sub: t.sub, pnl: -fee, trade: t.id, why: "SB kiegészítő DCA díj" }); return; }
    if (t.open <= 0 || t.lastFill === b.t) return;
    const hit = p => d > 0 ? b.h >= p + tick : b.l <= p - tick;
    if (!t.mrHit) { if (!hit(t.mrT1)) return;
      closePart(t, t.open * 0.6, t.mrT1, b, "mobil rács TP1 (60 %)", MAKER); t.mrHit = true; t.mrStop = posStop(ravg(t), d); t.mrStopT = b.t;
      // a következő kör ugyanabba az irányba, a TP1-nél (piaci), távolabbi DCA-val
      MRN = true; const n = openRk(d, b, t.mrT1, null, 1, "Mobil rács – következő", `a(z) #${t.id} TP1-énél`, atr[i], TAKER_, curLines); MRN = false;
      if (n) { n.mrPrev = t.id; } return; }
    if (b.t > t.mrStopT && (d > 0 ? b.l <= t.mrStop - tick : b.h >= t.mrStop + tick)) { closePart(t, t.open, gapPx(t.mrStop, d, b) - d * 2 * tick, b, "mobil rács pozitív stop", TAKER_); return; }
    if (hit(t.mrT2)) closePart(t, t.open, t.mrT2, b, t.mrBig ? "mobil rács nagy cél (4h/1D minta)" : "mobil rács 2. cél", MAKER);
  }
  // V.anc (Zsófi, 2026-12-09 – horgonyrendszer): irányonként a LEGSZÉLSŐ kör a horgony: TP és DCA nélkül, fix méret (a közös tőke V.ancB
  //  része, 0,1 / 0,2 / 0,3). Megengedett mínusz: a horgonytól ellenirányban a következő 1D Volumatic OB (long: az alatta lévő legközelebbi
  //  bika blokk teteje; short: a fölötte lévő legközelebbi medve blokk alja; ha nincs, ±15 %). Ott a horgony cserélődik: ha van nyitott kör,
  //  amelynek a nyeresége fedezi a horgony veszteségét (+ díjak), a kettő EGYÜTT zár (nullán vagy fölötte); ha nincs, a horgony a
  //  veszteséggel zár (Zsófi: „A”); és az OB-nál új horgony nyílik. Először mindig horgony épül (az irány első köre), utána jönnek a rendes
  //  körök: irányonként legfeljebb 3 a horgonyok között (4-4 összesen), a v4.81 jeleivel és DCA-jával; a horgonyon túl rendes kör nem nyílik.
  var ANCR = false, AVOB = null;
  function ancVob(d, e, T) { if (!AVOB) { const D = agg(86400000).map(x => ({ ...x, done: true })); AVOB = volumaticOB(D, 86400000); }
    let best = null; for (const o of AVOB) { if (o.known > T || (o.dead != null && o.dead <= T) || o.bull !== (d > 0)) continue; const lv = d > 0 ? o.top : o.bot; if (d * (e - lv) / e < 0.01) continue; if (best == null || d * (lv - best) > 0) best = lv; }
    return best ?? e * (1 - d * 0.15); }
  function ancAdj(t, b) { const d = t.dir, e = t.legs[0].p, T = b.t + 300000;
    const live = x => x !== t && !x.ext && x.dir === d && (x.state === "aktív" || x.state === "vár");
    const A = trades.find(x => live(x) && x.anc);
    if (!A || ANCR) { // horgony lesz
      const eq = mrEq(t.sub, b.t), proto = t.legs[0];
      t.legs = [Object.assign({}, proto, { p: e, units: 1, off: false })].concat([1, 2, 3].map(() => ({ p: d > 0 ? -1 : 1e12, why: "–", units: 0, off: true })));
      t.anc = true; t.swg = "anc"; t.swgN = 1; t.hs = null; t.ancLim = ancVob(d, e, T); t.ancLim2 = V.ancR ? ancVob(d, t.ancLim, T) : null;   // V.ancR: "2" – csere csak a MÁSODIK 1D OB-nál; "pair" – az elsőnél csak nyereséges párral, a másodiknál mindenképp t.tp = { p: d > 0 ? 1e9 : 1e-9, why: "horgony – nincs TP" }; t.noTp1 = true;
      t.unit = Math.floor((V.ancB ?? 0.2) * eq / e * 10) / 10; t.ancLegs = t.legs; t.ancUnit = t.unit;
      if (!(t.unit > 0)) { t.state = "lejárt"; t.closeT = b.t; t.zoneBlocked = true; } return; }
    // rendes kör: a horgonyon túl nem, és irányonként legfeljebb V.ancN (3)
    const N = trades.filter(x => live(x) && !x.anc), gap = V.ancGap ?? 0.02;   // Zsófi: „azért nem egy dollárra kellene lenniük egymástól”
    if (d * (A.legs[0].p - e) > 0 || N.length >= (V.ancN ?? 3) || N.some(x => Math.abs((x.avg || x.legs[0].p) - e) / e < gap)) { t.state = "lejárt"; t.closeT = b.t; t.zoneBlocked = true; } }
  function ancManage(t, b, i) { const d = t.dir;
    if (t.state === "vár") { if (t.limExp && b.t > t.limExp) { t.state = "lejárt"; t.closeT = b.t; return; } if (d > 0 ? b.l <= t.legs[0].p - tick : b.h >= t.legs[0].p + tick) fill(t, 0, b, MAKER); else return; }
    if (t.state !== "aktív" || t.open <= 0) return;
    if (t.sub && (V.subLiq ?? cfg.subLiq ?? true) && subLiqCheck(t.sub, b)) return;
    // a horgony nyereséges zárása (V.ancX): "b" – a túloldali nagy (4h/1D) mintacél (a HYPE ott fordul); "c" – a túloldali következő 1D
    //  Volumatic OB (a csere tükörképe); "a" – ha az összlebegő pozitív és a horgony nyereségben van, minden kör zár, a rács újrakezd
    if (t.lastFill !== b.t && t.open > 0) { const X = V.ancX || "b";
      if (t.ancTp == null && X !== "a") { if (X === "c") t.ancTp = ancVob(-d, t.avg, b.t + 300000); else { const SN = mrSz(b.t + 300000); const H = SN ? SN.hyps.filter(h => (h.tf === "4h" || h.tf === "1D") && h.dir === d && h.target != null && d * (h.target - t.avg) / t.avg >= 0.03) : []; t.ancTp = H.length ? H.map(h => h.target).sort((x, y) => d * (x - y))[0] : null; t.ancTpT = b.t; } }
      if (X === "b" && t.ancTp == null && b.t - (t.ancTpT || 0) >= 14400000) { const SN = mrSz(b.t + 300000); const H = SN ? SN.hyps.filter(h => (h.tf === "4h" || h.tf === "1D") && h.dir === d && h.target != null && d * (h.target - t.avg) / t.avg >= 0.03) : []; t.ancTp = H.length ? H.map(h => h.target).sort((x, y) => d * (x - y))[0] : null; t.ancTpT = b.t; }
      if (t.ancTp != null && (d > 0 ? b.h >= t.ancTp + tick : b.l <= t.ancTp - tick)) { closePart(t, t.open, t.ancTp, b, X === "c" ? "horgony nyereséges zárása: a túloldali 1D Volumatic OB" : "horgony nyereséges zárása: a túloldali nagy mintacél", MAKER); return; }
      if (X === "a" && d * (b.c - t.avg) > 0) { const op = trades.filter(x => !x.ext && x.state === "aktív" && x.open > 0); const fl = op.reduce((x, q) => x + q.dir * (b.c - q.avg) * q.open - q.open * b.c * TAKER_, 0);
        if (fl > 0 && op.length >= 2) { for (const q of op) closePart(q, q.open, b.c, b, "rács újrakezd: az összlebegő pozitív (horgony nyereségben)", TAKER_); for (const q of trades) if (!q.ext && q.state === "vár") { q.state = "lejárt"; q.closeT = b.t; } return; } } }
    if (t.lastFill === b.t) return;
    const at1 = d > 0 ? b.l <= t.ancLim : b.h >= t.ancLim, at2 = t.ancLim2 != null && (d > 0 ? b.l <= t.ancLim2 : b.h >= t.ancLim2);
    if (!at1) return; if (V.ancR === "2" && !at2) return;
    const px = at2 ? t.ancLim2 : V.ancR === "pair" ? (d > 0 ? Math.min(b.c, t.ancLim) : Math.max(b.c, t.ancLim)) : t.ancLim, loss = d * (t.avg - px) * t.open + t.open * px * TAKER_;
    // pár: a legnagyobb nyereségű nyitott kör, ha fedezi a horgony veszteségét
    let pair = null, best = 0; for (const x of trades) { if (x === t || x.ext || x.state !== "aktív" || !(x.open > 0)) continue; const g = x.dir * (px - x.avg) * x.open - x.open * px * TAKER_; if (g >= loss && g > best) { best = g; pair = x; } }
    if (V.ancR === "pair" && !pair && !at2) return;   // az első OB-n túl: csak nyereséges párral cserél, különben a második OB-ig vár
    closePart(t, t.open, gapPx(px, -d, b), b, pair ? "horgonycsere: a következő 1D Volumatic OB-nál, egy nyereséges körrel együtt nullán" : "horgonycsere: a következő 1D Volumatic OB-nál, veszteséggel (nem volt nullás pár)", TAKER_);
    if (pair) closePart(pair, pair.open, px, b, "horgonycsere párja: a horgonnyal együtt zár", TAKER_);
    ANCR = true; const n = openRk(d, b, px, null, 1, "Horgony (csere)", `a(z) #${t.id} horgony helyett`, atr[i], TAKER_, curLines); ANCR = false; if (n) n.ancPrev = t.id; }
  function swgAdj(t, b) {
    const d = t.dir, e = t.legs[0].p, P = t.legs.slice(1).filter(l => !l.off && l.p > 0 && l.p < 1e11).map(l => l.p).filter(p => d * (e - p) > 0).sort((x, y) => d * (y - x));
    if (!P.length) return;
    const far = x => d * (e - x) / e, D1 = V.swgD1 ?? 0.04, D2 = V.swgD2 ?? 0.10;
    const p1 = P.find(x => far(x) >= D1) ?? P[P.length - 1]; let p2 = P.find(x => far(x) >= D2 && d * (p1 - x) > 0);
    if (p2 == null) { const r = P.filter(x => d * (p1 - x) > 0); p2 = r.length ? r[r.length - 1] : null; }
    const lv = [e, p1].concat(p2 != null ? [p2] : []), u = [1];
    if (V.swg === "fix") { let Q = 1, C = e; const F = V.swgF ?? 0.375; for (let k = 1; k < lv.length; k++) { const A = lv[k] + F * (e - lv[k]), q = (Q * A - C) / (lv[k] - A); u.push(q > 0 && isFinite(q) ? q : 1); Q += u[k]; C += u[k] * lv[k]; } }
    else for (let k = 1; k < lv.length; k++) u.push(k === 1 ? 2 : 4);
    const n0 = t.legs.length; t.legs = t.legs.map((l, k) => k < lv.length ? Object.assign(l, { p: lv[k], units: u[k], off: false }) : Object.assign(l, { units: 0, off: true, p: d > 0 ? -1 : 1e12 }));
    while (t.legs.length < 4) t.legs.push({ ...t.legs[0], units: 0, off: true, p: d > 0 ? -1 : 1e12 });
    t.hs = lv[lv.length - 1] * (1 - d * (V.swgSt ?? 0.02)); t.swg = V.swg; t.swgN = lv.length;
    const eq = V.oneAcct ? (SUBS1().reduce((x, a) => x + sizeEq(a, b.t), 0) || sizeEq(t.sub, b.t)) : sizeEq(t.sub, b.t);
    let lossU = 0, notU = 0; t.legs.forEach(l => { if (l.off) return; lossU += l.units * d * (l.p - t.hs); notU += l.units * l.p; });
    let unit = (V.swgR ?? 0.02) * eq / lossU; unit = Math.min(unit, 10 * eq / notU);
    if (t.sub) unit = Math.min(unit, crashCapUnit(t.sub, d, t.legs, e, sizeEq(t.sub, b.t)));
    t.unit = Math.max(0.1, Math.floor(unit * 10) / 10);
  }
  // V.cfD1 / V.cfHM (2026-12-08 – Zsófi: „mérd le” az arany→HYPE gyertyamérés után): szűrők az ÚJ körökre.
  //  cfD1: a legutóbb lezárt NAPI gyertya szökőgyertya (test ≥ 1 ATR14) → vele szemben nem nyílik új kör (a HYPE-on 3/4 félévben jobb a kontrollnál).
  //  cfHM: az utolsó V.cfHMh (4) lezárt 1h gyertyában akasztott ember (candles2) → nem nyílik új long (a HYPE-on 4/4 félévben jobb).
  var CF1 = null;
  function cfBlock(dir, T) { if (!V.cfD1 && !V.cfHM) return false;
    if (!CF1) { CF1 = { d: [], hm: [] }; const agg = ms => { const o = []; for (const x of bars) { const k = x.t - x.t % ms, g = o[o.length - 1]; if (!g || g.t !== k) o.push({ t: k, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v || 0, done: true }); else { g.h = Math.max(g.h, x.h); g.l = Math.min(g.l, x.l); g.c = x.c; g.v += x.v || 0; } } return o; };
      const D1 = agg(86400000); let s = 0, a = NaN; for (let i = 0; i < D1.length; i++) { const x = D1[i], pc = i ? D1[i - 1].c : NaN, tr = i ? Math.max(x.h - x.l, Math.abs(x.h - pc), Math.abs(x.l - pc)) : x.h - x.l;
        const prevA = a; if (i < 14) { s += tr; a = i === 13 ? s / 14 : NaN; } else a = (a * 13 + tr) / 14; const d = Math.sign(x.c - x.o); if (d && prevA > 0 && Math.abs(x.c - x.o) >= prevA) CF1.d.push({ t: x.t + 86400000, dir: d }); }
      const H1 = agg(3600000); CF1.hm = candleScan(H1).filter(sg => sg.name === "Akasztott ember").map(sg => H1[sg.i].t + 3600000); }
    if (V.cfD1) { let last = null; for (const x of CF1.d) { if (x.t > T) break; last = x; } if (last && T - last.t < 86400000 && last.dir === -dir) return true; }
    if (V.cfHM && dir > 0) { const W = (V.cfHMh ?? 4) * 3600000; for (const t0 of CF1.hm) { if (t0 > T) break; if (T - t0 < W) return true; } }
    return false; }
  function htfAdj(t, b) { riskAdj(t, b); if (t && t.zoneBlocked) return t; if (t && !t.ext && (V.cfD1 || V.cfHM) && t.legs && t.legs[0] && cfBlock(t.dir, b.t + 300000)) { t.state = "lejárt"; t.closeT = b.t; t.zoneBlocked = true; return t; }
    if (t && !t.ext && (V.noShortZ || V.noLongZ) && t.legs && t.legs[0] && zoneBlock(t.dir, t.legs[0].p, b.t + 300000)) { t.state = "lejárt"; t.closeT = b.t; t.zoneBlocked = true; return t; }
    if (V.htf && V.htfAll && t && t.unit > 0 && !t.ext) { const c = htfCaution(t.dir, b.t + 300000); if (c > 0 && c < 1) { t.unit = Math.max(0.1, Math.floor(t.unit * c * 10) / 10); t.htfC = c; } } return t; }
  function htfCaution(dir, T) { if (!V.htf || V.htf === "size") return 1; const x = htfAt(T); if (dir < 0 ? x.os : x.ob) return V.htf === "block" ? 0 : (V.htfX ?? 0.5); return 1; }
  // V.htf (Zsófi, 2026-12-05 – „nagyobb időtávú RSI harmadik jelnek … óvatosan a shorttal, bármi shortjával”): napi és heti RSI(14)
  //  a HYPE-on és a BTC-n (lezárt gyertyák). Túladott: bármelyiken napi < 30 vagy heti < 35; túlvett: napi > 70 vagy heti > 65.
  //  Túladottnál a short (bármilyen) V.htfX-szel (0,5) kisebb, V.htf = "block" esetén nem nyílik; a long ilyenkor egy méretjelet kap.
  //  Túlvettnél fordítva.
  var HTF = null;
  function htfAt(T) { if (!HTF) { const mk = pts => { const D = new Map(); for (const x of pts) { const k = x.t - x.t % 86400000; D.set(k, x.c); } const days = [...D.keys()].sort((a, b) => a - b);
        const dc = days.map(k => D.get(k)), W = new Map(); days.forEach((k, j) => { const wk = k - ((new Date(k).getUTCDay() + 6) % 7) * 86400000; W.set(wk, dc[j]); }); const wks = [...W.keys()].sort((a, b) => a - b);
        const rD = rsi(dc), rW = rsi(wks.map(k => W.get(k))); return { days, rD, wks, rW }; };
      const H4 = cfg.bars4h || [], B1 = cfg.btc1h || globalThis.szezsoBtc1h || [];
      HTF = { h: mk(H4.map(x => ({ t: x.t, c: x.c }))), b: B1.length ? mk(B1) : null }; }
    const pick = (S, T) => { if (!S) return {}; let d = null, w = null; for (let j = S.days.length - 1; j >= 0; j--) if (S.days[j] + 86400000 <= T) { d = S.rD[j]; break; }
      for (let j = S.wks.length - 1; j >= 0; j--) if (S.wks[j] + 7 * 86400000 <= T) { w = S.rW[j]; break; } return { d, w }; };
    const h = pick(HTF.h, T), bt = pick(HTF.b, T), xs = [h, bt];
    const os = xs.some(x => (x.d != null && x.d < 30) || (x.w != null && x.w < 35)), ob = xs.some(x => (x.d != null && x.d > 70) || (x.w != null && x.w > 65));
    return { os, ob, txt: `RSI napi/heti HYPE ${h.d?.toFixed(0)}/${h.w?.toFixed(0)}, BTC ${bt.d?.toFixed(0)}/${bt.w?.toFixed(0)}` }; }
  var MERI = null;   // var: a fő ciklus korábban fut, mint ez a sor (TDZ)
  function merMul(dir, P, T) { if (!V.mer) return 1; const H4 = cfg.bars4h; if (!H4 || H4.length < 50) return 1;
    if (!MERI) { const t = [], mx = [], mn = []; let M = -Infinity, N = Infinity; for (const x of H4) { M = Math.max(M, x.h); N = Math.min(N, x.l); t.push(x.t + 14400000); mx.push(M); mn.push(N); } MERI = { t, mx, mn }; }
    let lo = 0, hi = MERI.t.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (MERI.t[m] <= T) { k = m; lo = m + 1; } else hi = m - 1; } if (k < 30) return 1;
    const F = V.merF || [0.75, 1, 1.15, 1.3, 1.5, 1.75], one = (H, L) => { if (!(H > L)) return 1; const r = dir > 0 ? (H - P) / (H - L) : (P - L) / (H - L);
      const f = r >= 0.886 ? F[5] : r >= 0.786 ? F[4] : r >= 0.618 ? F[3] : r >= 0.5 ? F[2] : r >= 0.382 ? F[1] : F[0]; return V.mer === "up" ? Math.max(1, f) : f; };
    const n = Math.round((V.merLook ?? 60) * 6); let H = -Infinity, L = Infinity; for (let q = Math.max(0, k - n + 1); q <= k; q++) { H = Math.max(H, H4[q].h); L = Math.min(L, H4[q].l); }
    const m = one(MERI.mx[k], MERI.mn[k]) * one(H, L); return Math.min(V.merMax ?? 2, Math.max(V.merMin ?? 0.6, m)); }
  // ===== v5 (Zsófi, 2026-12-05/06 – rácsstratégia a fő szimulátorban; minden elem kapcsoló, alapból KI) =====
  //  V.circ: körkörös DCA – a DCA-láb a következő számlán nyílik külön körként (egy lábas, saját céllal; V.circTp: a cél, ha a
  //   szülő célja 3 %-nál közelebb van); V.circUnload (pl. 0.2): ha 24 órán belül ekkora az ellenmozgás, a csoport LEGROSSZABB
  //   helyen lévő lába zárul (tehermentesítés), a felszabadult számlán hullám-belépő nyílik DCA nélkül (a leadott mennyiség fele,
  //   +5 %), és ha a hullámok nyeresége fedezte a tehermentesítés veszteségét, a leadott mennyiség újra beáll (újra-DCA).
  //  V.stink = "Al4": stink bid számla – V.stinkMove (0,3) elmozdulásnál 72 órán belül A) szélső limit az 1,25-ös kiterjesztésen
  //   (+10 %), B) piaci belépő + egy DCA −15 %-on (+20 %); tömegelés: ha egy körkörös csoport mínuszban van és a 4h szerkezet
  //   a csoport irányába fordult, piaci kör +5 %-ra. Méret: a stink számla long −50 % / short +150 % mozgást is túléljen.
  //  V.reserve (pl. 0.1): a napi realizált nyereség ekkora része tartalék – a rendes méretezés a tőke mínusz a tartalék alapján.
  //  V.mom: trendkövető kör extrém intenzitású mozgásra (4 óra alatt ≥ V.momMove, 10 %, és ≥ 2× volumen) a mozgás irányába,
  //   DCA nélkül, cél ≥ 10 %; intenzitás-kilépés: ha 2 órán belül V.momRev (5 %) visszaugrás jön nagy volumennel, zár, és
  //   V.momFlip esetén fordított kör nyílik (+5 %). Méret: a számla tőkéjének V.momFrac (0,5) része.
  //  V.vesz: vészjelző a gyertyákból – piros, ha az 5 perces elmozdulás ≥ 5× a 24 órás átlag, vagy a BTC 1 óra alatt ≥ 3,5 %-ot
  //   mozdul; utána 2 óráig piros. Pirosban nincs új DCA-láb és nem nyílik új kör (a meglévőkhöz nem nyúl).
  function mkTrade(sub, dir, legs, unit, window, why, b, atrv) {
    while (legs.length < 4) legs.push({ p: dir > 0 ? -1 : 1e12, why: "–", units: 0, off: true });   // a 4 lábas ciklusok miatt (a kikapcsolt láb nem tölt)
    const t = { id: ++id, acc: "SB", sub, rk: true, v5k: true, fixTp: true, dir, legs, unit, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: b.t, window,
      wkey: "v5" + b.t + dir + window + id, fvg: null, target: null, L: null, atr: atrv || 0.4, fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [], noTp1: true, why };
    trades.push(t); logs.push({ key: t.wkey, idx: -2, t: b.t, fvg: null, placed: {}, miss: {}, log: [`${window} ${side(dir)} → ${sub} (${why})`] }); return t;
  }
  function v5Acc() { return (cfg.sbAccs || []).filter(a => a !== V.stink); }
  function usedNot(a) { return trades.filter(x => !x.ext && x.sub === a && x.state === "aktív" && x.open > 0).reduce((y, x) => y + x.open * x.avg, 0); }
  function nextAcc(sub) { const A = v5Acc(); if (A.length < 2) return null; const k = A.indexOf(sub); return A[(k + 1 + A.length) % A.length]; }
  function grpOf(t) { const g = t.grp || (t.grp = t.id); if (!GRP.has(g)) GRP.set(g, { id: g, d: t.dir, mem: [t], loss: 0, used: 0, q: [], lastU: -1e18, tp: t.tp ? t.tp.p : null }); return GRP.get(g); }
  function capQty(sub, d, p, q, legs) { const eqS = sizeEq(sub, tNow), c1 = crashCapUnit(sub, d, legs, p, eqS), c2 = Math.max(0, ((V.v5Lev ?? 3) * eqS - usedNot(sub)) / p); return Math.max(0, Math.min(q, c1, c2)); }
  function circChild(t, k, b, rate) {
    const l = t.legs[k], d = t.dir; t.filled = k + 1; t.lastFill = b.t;
    const sub = nextAcc(t.sub); if (!sub) return;
    const ref0 = t.crashRef ?? t.legs[0].p, legs = [{ p: l.p, why: `körkörös DCA${k} (#${t.id})`, units: 1 }], q = capQty(sub, d, l.p, l.units * t.unit, [{ p: ref0, units: 0 }, { p: l.p, units: 1 }]);
    if (!(q > 0)) { wlog(t, `${side(d)} körkörös DCA${k}: a(z) ${sub} számlán nincs hely`); return; }
    const g = grpOf(t), c = mkTrade(sub, d, legs, q, (t.window || "kör") + " · körkörös DCA", `a #${t.id} kör ${k}. lába`, b, t.atr);
    c.grp = g.id; c.par = t; c.crashRef = ref0; g.mem.push(c);
    if (t.rk) { const op = g.mem.filter(x => x.state === "aktív" && x.open > 0).concat(c.open > 0 ? [] : []), Q = op.reduce((y, x) => y + x.open, 0) + q, A = (op.reduce((y, x) => y + x.avg * x.open, 0) + q * l.p) / Q, x0 = rkTp(d, A, curLines, b.t); setTp(t, x0.p, "a körkörös csoport átlagára: " + x0.why, b); }
    const tp = t.tp && t.tp.p;
    setTp(c, tp && d * (tp - l.p) / l.p >= 0.03 ? tp : l.p * (1 + d * (V.circTp ?? 0.05)), "körkörös láb célja", b);
    fill(c, 0, b, rate);
  }
  function veszRed(T) {
    if (!VZ) { const n = bars.length, red = new Uint8Array(n); let s = 0; const W = 288, BT = cfg.btc1h || globalThis.szezsoBtc1h || [], bm = new Map(BT.map(x => [x.t, x.c]));
      const r = new Float64Array(n); for (let k = 1; k < n; k++) r[k] = Math.abs(bars[k].c / bars[k - 1].c - 1);
      for (let k = 1; k < n; k++) { s += r[k]; if (k > W) s -= r[k - W]; const m = s / Math.min(k, W); let hot = k > 50 && r[k] >= 5 * m;
        if (!hot && bars[k].t % 3600000 === 3300000) { const h0 = bars[k].t - 3300000, c0 = bm.get(h0 - 3600000), c1 = bm.get(h0); if (c0 && c1 && Math.abs(c1 / c0 - 1) >= 0.035) hot = true; }
        if (hot) for (let z = k; z < Math.min(n, k + 24); z++) red[z] = 1; }
      VZ = { red, t: bars.map(x => x.t) }; }
    let lo = 0, hi = VZ.t.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (VZ.t[m] <= T) { k = m; lo = m + 1; } else hi = m - 1; } return k >= 0 && VZ.red[k] === 1;
  }
  function v5Manage(t, b) { const d = t.dir;
    if (t.par && t.state === "aktív" && t.open > 0 && t.par.state === "lezárva" && t.lastFill !== b.t) { const ex = t.par.exits[t.par.exits.length - 1];
      closePart(t, t.open, ex && ex.t === b.t ? Math.min(b.h, Math.max(b.l, ex.p)) : b.o, b, "a körkörös csoport zárult (a szülő kör kilépésével együtt)", TAKER_); return; }
    if (t.state === "vár") { if (t.limExp && b.t > t.limExp) { t.state = "lejárt"; t.closeT = b.t; return; }
      if (d > 0 ? b.l <= t.legs[0].p - tick : b.h >= t.legs[0].p + tick) fill(t, 0, b, MAKER); else return; }
    if (t.state !== "aktív") return;
    if (t.sub && (V.subLiq ?? cfg.subLiq) && subLiqCheck(t.sub, b)) return;
    while (t.filled < t.legs.length && !t.legs[t.filled].off && (d > 0 ? b.l <= t.legs[t.filled].p - tick : b.h >= t.legs[t.filled].p + tick)) fill(t, t.filled, b, MAKER);
    if (t.open > 0 && t.tp && t.lastFill !== b.t && (d > 0 ? b.h >= t.tp.p + tick : b.l <= t.tp.p - tick)) closePart(t, t.open, t.tp.p, b, `cél (${t.tp.why || ""})`, MAKER);
  }
  function v5Step(i, b) {
    const T = b.t + 300000; if (T % 3600000 !== 0 || halted || V.noSB || sbDead || (cfg.startT && b.t < cfg.startT)) return;
    const F = fltPrep(), k = F.idx.get(T); if (k == null || k < 100) return; const H = F.H, c = b.c, tk2 = 2 * tick;
    if (V.reserve) { const day = Math.floor(b.t / 86400000); if (RDAY !== day) { for (const a of Object.keys(realSub)) { const g = (realSub[a] || 0) - (RD0[a] ?? (realSub[a] || 0)); if (RDAY != null && g > 0) RESV[a] = (RESV[a] || 0) + V.reserve * g; RD0[a] = realSub[a] || 0; } RDAY = day; } }
    // V.tailL / V.tailS (Zsófi, 2026-12-07 – vészmegoldás, „hozam maradjon”): ha az 1h zárás a legmélyebb valószerű szint (long 25, short 150)
    //  alatt/fölött van, a legrosszabb helyen lévő azonos irányú kör 50 %-át leadja; minden további V.tailStep (10 %) után a következőt.
    //  Ultra stink bid (V.reserve mellett): ugyanott a tartalék V.ultraX-szeres (2×) értékű, DCA nélküli kör a fordulás irányába, cél +10 %.
    // V.tailOwn (2026-12-07, Zsófi: „mindent csinálj meg úgy, ahogyan írtad”): a farokszabály a kör SAJÁT stresszáránál is él – ha az 1h zárás
    //  túlment rajta (long alatta, short fölötte), a kör 50 %-a leadva; minden további V.tailStep (10 %) után a maradék fele. Ez a kereten
    //  kívüli eset (pl. a tükörpiac +162 %-a), ahol a régi feltétel (60 napos csúcs ≥ a szint kétszerese) nem kapcsolt be.
    if (V.tailOwn) for (const t of trades) { if (t.ext || t.hg || t.ultra || t.state !== "aktív" || !(t.open > 0) || !t.sub) continue;
      const d = t.dir, cp = crashPx(t), n = t.tailN || 0, thr = d > 0 ? cp * (1 - (V.tailStep ?? 0.1) * n) : cp * (1 + (V.tailStep ?? 0.1) * n);
      if (d > 0 ? c < thr : c > thr) { closePart(t, t.open * 0.5, c - d * tk2, b, `vészmegoldás: a kör saját stresszárán (${f3(cp)}) túl – 50 % leadva`, TAKER_); t.tailN = n + 1; } }
    if (V.tailL || V.tailS) for (const d of [1, -1]) { const lim = d > 0 ? V.tailL : V.tailS; if (!lim) continue; const st = V.tailStep ?? 0.1;
      // csak a mostani árszinten él: long – a 60 napos csúcs legalább a szint kétszerese (onnan zuhant ide); short – a 60 napos alj legfeljebb a fele
      { const R6 = rng60(T); if (!R6 || (d > 0 ? R6.H < 2 * lim : R6.L > lim / 2)) { TAILN[d] = 0; continue; } }
      TAILN[d] = TAILN[d] || 0; const thr = d > 0 ? lim * (1 - st * TAILN[d]) : lim * (1 + st * TAILN[d]);
      if (d > 0 ? c > lim * 1.1 : c < lim / 1.1) TAILN[d] = 0;           // visszajött a szint fölé/alá: a számláló újraindul
      else if (d > 0 ? c < thr : c > thr) { const op = trades.filter(x => !x.ext && x.dir === d && x.state === "aktív" && x.open > 0 && !x.ultra);
        if (op.length) { const w = op.reduce((a2, x) => d * (x.avg - c) > d * (a2.avg - c) ? x : a2); closePart(w, w.open * 0.5, c - d * tk2, b, `vészmegoldás: ${d > 0 ? "25 alatt" : "150 fölött"} a legrosszabb kör 50 %-a leadva`, TAKER_); }
        TAILN[d]++;
        if (V.reserve && !trades.some(x => x.ultra && x.state === "aktív")) for (const a of Object.keys(RESV)) { const rv = RESV[a] || 0; if (!(rv > 0)) continue;
          const q = capQty(a, d, c, (V.ultraX ?? 2) * rv / c, [{ p: c, units: 1 }]); if (!(q > 0)) continue;
          const u = mkTrade(a, d, [{ p: c, why: "ultra stink bid a tartalékból", units: 1 }], q, "Ultra stink bid", `${d > 0 ? "25 alatt" : "150 fölött"} – a tartalék ${Math.round(rv)} $`, b, atr[i]);
          u.ultra = true; setTp(u, c * (1 + d * 0.10), "ultra stink bid: +10 %", b); fill(u, 0, b, TAKER_); } } }
    // tehermentesítés a legrosszabb lábbal + hullám + újra-DCA
    if (V.circUnload) for (const g of GRP.values()) {
      const open = g.mem.filter(x => x.state === "aktív" && x.open > 0); if (!open.length) continue; const d = g.d;
      let ext = d > 0 ? -Infinity : Infinity; for (let z = Math.max(0, k - 23); z <= k; z++) ext = d > 0 ? Math.max(ext, H[z].h) : Math.min(ext, H[z].l);
      const mv = d > 0 ? (ext - c) / ext : (c - ext) / ext, base0 = open.filter(x => !x.wave);
      if (mv >= V.circUnload && T - g.lastU > 86400000 && base0.length) { const w = base0.reduce((a, x) => d * (x.avg - c) > d * (a.avg - c) ? x : a);
        if (d * (w.avg - c) > 0) { const q = w.open, r0 = w.realized - w.fees; closePart(w, q, c - d * tk2, b, "tehermentesítés (a csoport legrosszabb lába)", TAKER_); g.loss += -((w.realized - w.fees) - r0); g.q.push({ sub: w.sub, q }); g.lastU = T;
          const hq = capQty(w.sub, d, c, q * 0.5, [{ p: c, units: 1 }]);
          if (hq > 0) { const h = mkTrade(w.sub, d, [{ p: c, why: "hullám-belépő (DCA nélkül)", units: 1 }], hq, "Hullám", `tehermentesítés után (#${g.id})`, b, w.atr); h.grp = g.id; h.wave = true; h.crashRef = g.mem[0].crashRef ?? g.mem[0].legs[0].p; g.mem.push(h); setTp(h, c * (1 + d * 0.05), "hullám: +5 %", b); fill(h, 0, b, TAKER_); } } }
      const wp = g.mem.filter(x => x.wave && x.state === "lezárva").reduce((y, x) => y + x.realized - x.fees, 0) - g.used;
      if (g.q.length && g.loss > 0 && wp >= g.loss) { const x = g.q.shift(), q = capQty(x.sub, d, c, x.q, [{ p: c, units: 1 }]); g.used += wp; g.loss = 0;
        if (q > 0) { const r = mkTrade(x.sub, d, [{ p: c, why: "újra-DCA a hullámnyereségből", units: 1 }], q, "Újra-DCA", `a #${g.id} csoport`, b, 0.4); r.grp = g.id; r.crashRef = g.mem[0].crashRef ?? g.mem[0].legs[0].p; g.mem.push(r);
          setTp(r, g.tp && d * (g.tp - c) / c >= 0.03 ? g.tp : c * (1 + d * 0.05), "a csoport célja", b); fill(r, 0, b, TAKER_); } }
    }
    // stink bid számla
    if (V.stink) { const S = V.stink, busy = trades.some(x => x.sub === S && (x.state === "aktív" || x.state === "vár"));
      if (!busy) { const eqS = sizeEq(S, b.t); let H72 = -Infinity, L72 = Infinity, H60 = -Infinity, L60 = Infinity;
        for (let z = Math.max(0, k - 71); z <= k; z++) { H72 = Math.max(H72, H[z].h); L72 = Math.min(L72, H[z].l); }
        for (let z = Math.max(0, k - 1439); z <= k; z++) { H60 = Math.max(H60, H[z].h); L60 = Math.min(L60, H[z].l); }
        const dn = (H72 - c) / H72, up = (c - L72) / L72, MV = V.stinkMove ?? 0.3, d = dn >= MV ? 1 : up >= MV ? -1 : 0;
        if (d && eqS > 0) { let lvl = d > 0 ? H60 - 1.25 * (H60 - L60) : L60 + 1.25 * (H60 - L60); if (d > 0 ? !(lvl > 0 && lvl < c * 0.98) : !(lvl > c * 1.02)) lvl = c * (1 - d * 0.15);
          const Wl = p => d > 0 ? p * 0.5 : p * 2.5;
          const qa = 0.5 * 0.9 * eqS / Math.abs(lvl - Wl(lvl)), A = mkTrade(S, d, [{ p: lvl, why: "stink bid A (szélső limit)", units: 1 }], qa, "Stink bid A", `nagy elmozdulás (${Math.round(100 * Math.max(dn, up))} % / 72 óra)`, b, atr[i]);
          A.limExp = b.t + 7 * 86400000; setTp(A, lvl * (1 + d * 0.10), "stink bid A: +10 %", b);
          const Ed = c * (1 - d * 0.15), Wb = Wl(Ed), qb = 0.5 * 0.9 * eqS / (Math.abs(c - Wb) + Math.abs(Ed - Wb));
          const B = mkTrade(S, d, [{ p: c, why: "stink bid B belépő", units: 1 }, { p: Ed, why: "stink bid B DCA (−15 %)", units: 1 }], qb, "Stink bid B", "nagy elmozdulás – swing DCA-val", b, atr[i]);
          setTp(B, c * (1 + d * 0.20), "stink bid B: +20 %", b); fill(B, 0, b, TAKER_); }
        else { // tömegelés: mínuszban lévő csoport, és a 4h szerkezet a csoport irányába fordult
          const sm = szNow && szNow.sum; for (const g of GRP.values()) { const op = g.mem.filter(x => x.state === "aktív" && x.open > 0); if (!op.length || !sm || sm.dir !== g.d) continue;
            const avg = op.reduce((y, x) => y + x.avg * x.open, 0) / op.reduce((y, x) => y + x.open, 0); if (g.d * (avg - c) / c < 0.05) continue;
            if (T - (g.lastM || -1e18) < 86400000) continue; g.lastM = T;
            if (!(eqS > 0)) break;   // 2026-12-06 javítás: kiürült (negatív tőkéjű) számlán nem nyílik kör – a negatív méret örökké nyitva maradt
            const q = capQty(S, g.d, c, 0.5 * 0.9 * eqS / (c * (g.d > 0 ? 0.5 : 1.5)), [{ p: c, units: 1 }]); if (!(q > 0)) break; const m = mkTrade(S, g.d, [{ p: c, why: "tömegelés (a szerkezet megfordult)", units: 1 }], q, "Tömegelés", `a #${g.id} csoport mellé`, b, atr[i]);
            setTp(m, c * (1 + g.d * 0.05), "tömegelés: +5 %", b); fill(m, 0, b, TAKER_); break; } } } }
    // trendkövető kör + intenzitás-kilépés
    if (V.mom) { const MV = V.momMove ?? 0.10, va = (() => { let s2 = 0, n2 = 0; for (let z = Math.max(0, k - 168); z < k - 4; z++) { s2 += H[z].v || 0; n2++; } return n2 ? s2 / n2 : 0; })();
      const push = c / H[Math.max(0, k - 4)].c - 1, v4 = H.slice(Math.max(0, k - 3), k + 1).reduce((y, x) => y + (x.v || 0), 0) / 4, d = push >= MV ? 1 : push <= -MV ? -1 : 0;
      for (const t of trades) if (t.mom && t.state === "aktív" && t.open > 0) { const dd = t.dir; t.momX = dd > 0 ? Math.max(t.momX ?? t.avg, H[k].h) : Math.min(t.momX ?? t.avg, H[k].l);
        const back = dd > 0 ? (t.momX - c) / t.momX : (c - t.momX) / t.momX, vh = H[k].v || 0;
        if (back >= (V.momRev ?? 0.05) && vh >= 2 * va) { closePart(t, t.open, c - dd * tk2, b, "intenzitás-kilépés (erős visszaugrás)", TAKER_);
          if (V.momFlip) { const a2 = t.sub, q2 = capQty(a2, -dd, c, (V.momFrac ?? 0.5) * sizeEq(a2, b.t) / c, [{ p: c, units: 1 }]);
            if (q2 > 0) { const r = mkTrade(a2, -dd, [{ p: c, why: "fordulás az intenzitás okán", units: 1 }], q2, "Lendület-fordulás", "erős visszaugrás", b, atr[i]); r.mom = true; setTp(r, c * (1 - dd * 0.05), "fordulás: +5 %", b); fill(r, 0, b, TAKER_); } } } }
      if (d && v4 >= 2 * va && !trades.some(x => x.mom && x.dir === d && x.state === "aktív")) { const A = v5Acc(); let a = null;
        for (let z = 0; z < A.length; z++) { const a2 = A[(rot + z) % A.length]; if (liveSub(a2, d) < SLN) { a = a2; rot = (rot + z + 1) % A.length; break; } }
        if (a) { const q = capQty(a, d, c, (V.momFrac ?? 0.5) * sizeEq(a, b.t) / c, [{ p: c, units: 1 }]);
          if (q > 0) { const r = mkTrade(a, d, [{ p: c, why: `lendület: ${Math.round(push * 100)} % / 4 óra, ${(v4 / va).toFixed(1)}× volumen`, units: 1 }], q, "Lendület", "extrém intenzitású mozgás", b, atr[i]); r.mom = true;
            setTp(r, c * (1 + d * Math.max(0.10, MV)), "lendület: legalább +10 %", b); fill(r, 0, b, TAKER_); } } } }
  }
  // V.evt – ESEMÉNYKERESKEDÉS (Zsófi, 2026-12-09: „ezt nevezzük el eseménykereskedésnek … dca-val … le is kereskedjük”).
  //  FOMC-napokon a sajtótájékoztató kezdetétől (a döntés + 30 perc) 2 óráig figyel: a döntés előtti 4 óra + a közlemény utáni 30 perc
  //  sávját kisöpri az ár (5m gyertya a sáv szélén túl, a volumene ≥ az előző 2 óra átlagának V.evtVx (2)-szerese), és 30 percen belül
  //  5m záróval visszazár → belépő a söprés ELLEN, piaci áron. DCA1 2× a söprés kanócán túl ugyanakkora távra, mint a belépő–kanóc táv
  //  (legalább 1 %), DCA2 4× a DCA1-en túl kétszeres távra. TP: DCA nélkül 50 % a sáv közepén, a maradék a túloldalon; DCA1 után 50 % az
  //  eredeti belépőnél, a maradék a sáv közepén; DCA2 után 50 % a DCA1 szintjén, a maradék a belépőnél; a rész-TP után a stop az átlagra
  //  (+ díjak). Méret: a v4.81 egységnyi kockázatából, a közös krach-keret alá. Eseményenként egy kötés. Múlt (15 FOMC, 2025-01 – 2026-10): 8 kötés, mind nyereséggel zárt.
  function EVTL() { return EVT0 || (EVT0 = [Date.UTC(2025,0,29,19), Date.UTC(2025,2,19,18), Date.UTC(2025,4,7,18), Date.UTC(2025,5,18,18), Date.UTC(2025,6,30,18), Date.UTC(2025,8,17,18), Date.UTC(2025,9,29,18), Date.UTC(2025,11,10,19),
    Date.UTC(2026,0,28,19), Date.UTC(2026,2,18,18), Date.UTC(2026,3,29,18), Date.UTC(2026,5,17,18), Date.UTC(2026,6,29,18), Date.UTC(2026,8,16,18), Date.UTC(2026,9,28,18), Date.UTC(2026,11,9,19), Date.UTC(2027,0,27,19), Date.UTC(2027,2,17,18), Date.UTC(2027,3,28,18), Date.UTC(2027,5,9,18), Date.UTC(2027,6,28,18), Date.UTC(2027,8,15,18), Date.UTC(2027,10,17,19), Date.UTC(2028,0,26,19)].concat(V.evtFut ? [Date.UTC(2028,2,15,18), Date.UTC(2028,3,26,18), Date.UTC(2028,5,7,18), Date.UTC(2028,6,26,18), Date.UTC(2028,8,13,18), Date.UTC(2028,10,15,19)] : [])); }   // 2027: a Fed hivatalos naptára (okt. 27. stratégiai ülés, döntés nélkül); 2028: V.evtFut – becsült, csak méréshez
  // amerikai makroközlések (hivatalos BLS/BEA/Census naptár; UTC ms, név) – a ISM feldolgozóipar és a housing starts kimarad (a múltban vesztes kötés és mély lebegő mínusz)
  //  V.evtM: a FOMC mellett ezek is (2026-12-09, Zsófi kérésére: a múltban jó aránnyal lekereskedhetők). A sáv a közlés előtti 4 óra, az ablak a közléstől 2 óra.
  function EVML() { return [[1735824600000,"heti segély"], [1736175600000,"ISM szolg."], [1736429400000,"heti segély"], [1736515800000,"NFP"], [1736861400000,"PPI"], [1736947800000,"CPI"], [1737034200000,"kiskereskedelem+heti segély"], [1737639000000,"heti segély"], [1737990000000,"új lakás eladás"], [1738243800000,"GDP+heti segély"], [1738330200000,"PCE"], [1738767600000,"ISM szolg."], [1738848600000,"heti segély"], [1738935000000,"NFP"], [1739367000000,"CPI"], [1739453400000,"PPI+heti segély"], [1739539800000,"kiskereskedelem"], [1740058200000,"heti segély"], [1740582000000,"új lakás eladás"], [1740663000000,"GDP+heti segély"], [1740749400000,"PCE"], [1741186800000,"ISM szolg."], [1741267800000,"heti segély"], [1741354200000,"NFP"], [1741701600000,"JOLTS"], [1741782600000,"CPI"], [1741869000000,"PPI+heti segély"], [1742214600000,"kiskereskedelem"], [1742473800000,"heti segély"], [1742911200000,"új lakás eladás"], [1743078600000,"GDP+heti segély"], [1743165000000,"PCE"], [1743516000000,"JOLTS"], [1743683400000,"heti segély"], [1743688800000,"ISM szolg."], [1743769800000,"NFP"], [1744288200000,"CPI+heti segély"], [1744374600000,"PPI"], [1744806600000,"kiskereskedelem"], [1744893000000,"heti segély"], [1745416800000,"új lakás eladás"], [1745497800000,"heti segély"], [1745935200000,"JOLTS"], [1746016200000,"GDP"], [1746021600000,"PCE"], [1746102600000,"heti segély"], [1746189000000,"NFP"], [1746453600000,"ISM szolg."], [1746707400000,"heti segély"], [1747139400000,"CPI"], [1747312200000,"PPI+kiskereskedelem+heti segély"], [1747917000000,"heti segély"], [1748008800000,"új lakás eladás"], [1748521800000,"GDP+heti segély"], [1748608200000,"PCE"], [1748959200000,"JOLTS"], [1749045600000,"ISM szolg."], [1749126600000,"heti segély"], [1749213000000,"NFP"], [1749645000000,"CPI"], [1749731400000,"PPI+heti segély"], [1750163400000,"kiskereskedelem"], [1750336200000,"heti segély"], [1750860000000,"új lakás eladás"], [1750941000000,"GDP+heti segély"], [1751027400000,"PCE"], [1751378400000,"JOLTS"], [1751545800000,"NFP+heti segély"], [1751551200000,"ISM szolg."], [1752150600000,"heti segély"], [1752582600000,"CPI"], [1752669000000,"PPI"], [1752755400000,"kiskereskedelem+heti segély"], [1753360200000,"heti segély"], [1753365600000,"új lakás eladás"], [1753797600000,"JOLTS"], [1753878600000,"GDP"], [1753965000000,"PCE+heti segély"], [1754051400000,"NFP"], [1754402400000,"ISM szolg."], [1754569800000,"heti segély"], [1755001800000,"CPI"], [1755174600000,"PPI+heti segély"], [1755261000000,"kiskereskedelem"], [1755779400000,"heti segély"], [1756130400000,"új lakás eladás"], [1756384200000,"GDP+heti segély"], [1756470600000,"PCE"], [1756908000000,"JOLTS"], [1756989000000,"heti segély"], [1756994400000,"ISM szolg."], [1757075400000,"NFP"], [1757507400000,"PPI"], [1757593800000,"CPI+heti segély"], [1758025800000,"kiskereskedelem"], [1758198600000,"heti segély"], [1758722400000,"új lakás eladás"], [1758803400000,"GDP+heti segély"], [1758889800000,"PCE"], [1759240800000,"JOLTS"], [1759500000000,"ISM szolg."], [1761309000000,"CPI"], [1762354800000,"ISM szolg."], [1763645400000,"NFP+heti segély"], [1764077400000,"PPI+kiskereskedelem"], [1764163800000,"heti segély"], [1764774000000,"ISM szolg."], [1764855000000,"heti segély"], [1764946800000,"PCE"], [1765292400000,"JOLTS"], [1765459800000,"heti segély"], [1765891800000,"NFP+kiskereskedelem"], [1766064600000,"CPI+heti segély"], [1766496600000,"GDP"], [1766583000000,"heti segély"], [1767187800000,"heti segély"], [1767711600000,"ISM szolg."], [1767798000000,"JOLTS"], [1767879000000,"heti segély"], [1767965400000,"NFP"], [1768311000000,"CPI"], [1768316400000,"új lakás eladás"], [1768397400000,"PPI+kiskereskedelem"], [1768483800000,"heti segély"], [1769088600000,"GDP+heti segély"], [1769094000000,"PCE"], [1769693400000,"heti segély"], [1769779800000,"PPI"], [1770217200000,"ISM szolg."], [1770298200000,"heti segély"], [1770303600000,"JOLTS"], [1770730200000,"kiskereskedelem"], [1770816600000,"NFP"], [1770903000000,"heti segély"], [1770989400000,"CPI"], [1771507800000,"heti segély"], [1771594200000,"GDP+PCE"], [1771599600000,"új lakás eladás"], [1772112600000,"heti segély"], [1772199000000,"PPI"], [1772636400000,"ISM szolg."], [1772717400000,"heti segély"], [1772803800000,"NFP+kiskereskedelem"], [1773232200000,"CPI"], [1773318600000,"heti segély"], [1773405000000,"GDP+PCE"], [1773410400000,"JOLTS"], [1773837000000,"PPI"], [1773923400000,"heti segély"], [1773928800000,"új lakás eladás"], [1774528200000,"heti segély"], [1774965600000,"JOLTS"], [1775046600000,"kiskereskedelem"], [1775133000000,"heti segély"], [1775219400000,"NFP"], [1775224800000,"ISM szolg."], [1775737800000,"GDP+PCE+heti segély"], [1775824200000,"CPI"], [1776169800000,"PPI"], [1776342600000,"heti segély"], [1776774600000,"kiskereskedelem"], [1776947400000,"heti segély"], [1777552200000,"GDP+PCE+heti segély"], [1777989600000,"JOLTS+új lakás eladás+ISM szolg."], [1778157000000,"heti segély"], [1778243400000,"NFP"], [1778589000000,"CPI"], [1778675400000,"PPI"], [1778761800000,"kiskereskedelem+heti segély"], [1779366600000,"heti segély"], [1779971400000,"GDP+PCE+heti segély"], [1779976800000,"új lakás eladás"], [1780408800000,"JOLTS"], [1780495200000,"ISM szolg."], [1780576200000,"heti segély"], [1780662600000,"NFP"], [1781094600000,"CPI"], [1781181000000,"PPI+heti segély"], [1781699400000,"kiskereskedelem"], [1781785800000,"heti segély"], [1782309600000,"új lakás eladás"], [1782390600000,"GDP+PCE+heti segély"], [1782828000000,"JOLTS"], [1782995400000,"NFP+heti segély"], [1783346400000,"ISM szolg."], [1783600200000,"heti segély"], [1784032200000,"CPI"], [1784118600000,"PPI"], [1784205000000,"kiskereskedelem+heti segély"], [1784809800000,"heti segély"], [1784901600000,"új lakás eladás"], [1785414600000,"GDP+PCE+heti segély"], [1785852000000,"JOLTS"], [1785938400000,"ISM szolg."], [1786019400000,"heti segély"], [1786105800000,"NFP"], [1786537800000,"CPI"], [1786624200000,"PPI+heti segély"], [1786710600000,"kiskereskedelem"], [1787229000000,"heti segély"], [1787666400000,"új lakás eladás"], [1787747400000,"GDP+PCE"], [1787833800000,"heti segély"], [1788271200000,"JOLTS"], [1788438600000,"heti segély"], [1788444000000,"ISM szolg."], [1788525000000,"NFP"], [1789043400000,"PPI+heti segély"], [1789129800000,"CPI"], [1789561800000,"kiskereskedelem"], [1789648200000,"heti segély"], [1790253000000,"heti segély"], [1790258400000,"új lakás eladás"], [1790690400000,"JOLTS"], [1790771400000,"GDP+PCE"], [1790857800000,"heti segély"], [1790944200000,"NFP"], [1791208800000,"ISM szolg."], [1791462600000,"heti segély"], [1791981000000,"CPI"], [1792067400000,"PPI+kiskereskedelem+heti segély"], [1792672200000,"heti segély"], [1793109600000,"új lakás eladás"], [1793277000000,"GDP+PCE+heti segély"], [1793718000000,"JOLTS"], [1793804400000,"ISM szolg."], [1793885400000,"heti segély"], [1793971800000,"NFP"], [1794317400000,"CPI"], [1794490200000,"heti segély"], [1794576600000,"PPI"], [1794922200000,"kiskereskedelem"], [1795095000000,"heti segély"], [1795613400000,"GDP+PCE+heti segély"], [1795618800000,"új lakás eladás"], [1796137200000,"JOLTS"], [1796304600000,"heti segély"], [1796310000000,"ISM szolg."], [1796391000000,"NFP"], [1796909400000,"CPI+heti segély"], [1797341400000,"PPI"], [1797427800000,"kiskereskedelem"], [1797514200000,"heti segély"], [1798032600000,"GDP+PCE"], [1798038000000,"új lakás eladás"], [1798119000000,"heti segély"], [1798723800000,"heti segély"], [1799247600000,"ISM szolg."], [1799328600000,"heti segély"], [1799415000000,"NFP"], [1799847000000,"CPI"], [1799933400000,"PPI+heti segély"]].concat([[1800538200000,"heti segély"], [1801143000000,"heti segély"], [1801580400000,"JOLTS"], [1801666800000,"ISM szolg."], [1801747800000,"heti segély"], [1801834200000,"NFP"], [1802352600000,"CPI+heti segély"], [1802439000000,"PPI"], [1802957400000,"heti segély"], [1803562200000,"heti segély"], [1804086000000,"ISM szolg."], [1804167000000,"heti segély"], [1804253400000,"NFP"], [1804604400000,"JOLTS"], [1804685400000,"CPI"], [1804771800000,"heti segély"], [1804858200000,"PPI"], [1805373000000,"heti segély"], [1805977800000,"heti segély"], [1806415200000,"JOLTS"], [1806582600000,"heti segély"], [1806669000000,"NFP"], [1806933600000,"ISM szolg."], [1807187400000,"heti segély"], [1807619400000,"CPI"], [1807705800000,"PPI"], [1807792200000,"heti segély"], [1808397000000,"heti segély"], [1809001800000,"heti segély"], [1809439200000,"JOLTS"], [1809525600000,"ISM szolg."], [1809606600000,"heti segély"], [1809693000000,"NFP"], [1810125000000,"CPI"], [1810211400000,"PPI+heti segély"], [1810816200000,"heti segély"], [1811421000000,"heti segély"], [1811944800000,"JOLTS"], [1812025800000,"heti segély"], [1812031200000,"ISM szolg."], [1812112200000,"NFP"], [1812630600000,"CPI+heti segély"], [1812717000000,"PPI"], [1813235400000,"heti segély"], [1813840200000,"heti segély"], [1814277600000,"JOLTS"], [1814445000000,"heti segély"], [1814531400000,"NFP"], [1814882400000,"ISM szolg."], [1815049800000,"heti segély"], [1815568200000,"CPI"], [1815654600000,"PPI+heti segély"], [1816259400000,"heti segély"], [1816864200000,"heti segély"], [1817301600000,"JOLTS"], [1817388000000,"ISM szolg."], [1817469000000,"heti segély"], [1817555400000,"NFP"], [1817901000000,"PPI"], [1817987400000,"CPI"], [1818073800000,"heti segély"], [1818678600000,"heti segély"], [1819283400000,"heti segély"], [1819720800000,"JOLTS"], [1819888200000,"heti segély"], [1819974600000,"NFP"], [1819980000000,"ISM szolg."], [1820493000000,"heti segély"], [1820579400000,"PPI"], [1820925000000,"CPI"], [1821097800000,"heti segély"], [1821702600000,"heti segély"], [1822307400000,"heti segély"], [1822744800000,"JOLTS+ISM szolg."], [1822912200000,"heti segély"], [1822998600000,"NFP"], [1823517000000,"CPI+heti segély"], [1823603400000,"PPI"], [1824121800000,"heti segély"], [1824726600000,"heti segély"], [1825164000000,"JOLTS"], [1825250400000,"ISM szolg."], [1825331400000,"heti segély"], [1825417800000,"NFP"], [1825853400000,"CPI"], [1825939800000,"heti segély"], [1826026200000,"PPI"], [1826544600000,"heti segély"], [1827063000000,"heti segély"], [1827673200000,"JOLTS"], [1827754200000,"heti segély"], [1827840600000,"NFP"], [1827846000000,"ISM szolg."], [1828359000000,"heti segély"], [1828445400000,"CPI"], [1828877400000,"PPI"], [1828963800000,"heti segély"], [1829568600000,"heti segély"], [1830173400000,"heti segély"]], V.evtFut ? [[1802179800000,"kiskereskedelem"], [1803043800000,"GDP+PCE"], [1803049200000,"új lakás eladás"], [1804253400000,"kiskereskedelem"], [1804858200000,"GDP+PCE"], [1805378400000,"új lakás eladás"], [1806496200000,"kiskereskedelem"], [1807187400000,"GDP+PCE"], [1808224200000,"kiskereskedelem"], [1809001800000,"GDP+PCE"], [1809439200000,"új lakás eladás"], [1810211400000,"kiskereskedelem"], [1811421000000,"GDP+PCE"], [1811426400000,"új lakás eladás"], [1813149000000,"kiskereskedelem"], [1813759200000,"új lakás eladás"], [1813840200000,"GDP+PCE"], [1815654600000,"kiskereskedelem"], [1816351200000,"új lakás eladás"], [1816864200000,"GDP+PCE"], [1818160200000,"kiskereskedelem"], [1819116000000,"új lakás eladás"], [1819197000000,"GDP+PCE"], [1821011400000,"kiskereskedelem"], [1821708000000,"új lakás eladás"], [1822221000000,"GDP+PCE"], [1823517000000,"kiskereskedelem"], [1824559200000,"új lakás eladás"], [1824726600000,"GDP+PCE"], [1826371800000,"kiskereskedelem"], [1827063000000,"GDP+PCE"], [1827068400000,"új lakás eladás"], [1828877400000,"kiskereskedelem"], [1829482200000,"GDP+PCE"], [1829487600000,"új lakás eladás"], [1830697200000,"ISM szolg."], [1830778200000,"heti segély"], [1831383000000,"heti segély"], [1831987800000,"heti segély"], [1832592600000,"heti segély"], [1833030000000,"JOLTS"], [1833197400000,"heti segély"], [1833202800000,"ISM szolg."], [1833283800000,"NFP"], [1833629400000,"kiskereskedelem"], [1833802200000,"CPI+heti segély"], [1833888600000,"PPI"], [1834407000000,"heti segély"], [1834493400000,"GDP+PCE"], [1834498800000,"új lakás eladás"], [1835011800000,"heti segély"], [1835616600000,"heti segély"], [1835703000000,"NFP+kiskereskedelem"], [1835708400000,"ISM szolg."], [1836054000000,"JOLTS"], [1836135000000,"CPI"], [1836221400000,"heti segély"], [1836307800000,"PPI+GDP+PCE"], [1836822600000,"heti segély"], [1836828000000,"új lakás eladás"], [1837427400000,"heti segély"], [1837864800000,"JOLTS"], [1837945800000,"kiskereskedelem"], [1838032200000,"heti segély"], [1838118600000,"NFP"], [1838556000000,"ISM szolg."], [1838637000000,"GDP+PCE+heti segély"], [1839069000000,"CPI"], [1839155400000,"PPI"], [1839241800000,"heti segély"], [1839673800000,"kiskereskedelem"], [1839846600000,"heti segély"], [1840451400000,"GDP+PCE+heti segély"], [1840888800000,"JOLTS+új lakás eladás"], [1840975200000,"ISM szolg."], [1841056200000,"heti segély"], [1841142600000,"NFP"], [1841574600000,"CPI"], [1841661000000,"PPI+kiskereskedelem+heti segély"], [1842265800000,"heti segély"], [1842870600000,"GDP+PCE+heti segély"], [1842876000000,"új lakás eladás"], [1843394400000,"JOLTS"], [1843475400000,"heti segély"], [1843561800000,"NFP"], [1843826400000,"ISM szolg."], [1844080200000,"CPI+heti segély"], [1844166600000,"PPI"], [1844598600000,"kiskereskedelem"], [1844685000000,"heti segély"], [1845208800000,"új lakás eladás"], [1845289800000,"GDP+PCE+heti segély"], [1845727200000,"JOLTS"], [1845894600000,"heti segély"], [1845981000000,"NFP"], [1846499400000,"heti segély"], [1846504800000,"ISM szolg."], [1847017800000,"CPI"], [1847104200000,"PPI+kiskereskedelem+heti segély"], [1847709000000,"heti segély"], [1847800800000,"új lakás eladás"], [1848313800000,"GDP+PCE+heti segély"], [1848751200000,"JOLTS"], [1848918600000,"heti segély"], [1848924000000,"ISM szolg."], [1849005000000,"NFP"], [1849350600000,"PPI"], [1849437000000,"CPI"], [1849523400000,"heti segély"], [1849609800000,"kiskereskedelem"], [1850128200000,"heti segély"], [1850565600000,"új lakás eladás"], [1850646600000,"GDP+PCE"], [1850733000000,"heti segély"], [1851170400000,"JOLTS"], [1851337800000,"heti segély"], [1851424200000,"NFP"], [1851861600000,"ISM szolg."], [1851942600000,"heti segély"], [1852029000000,"PPI"], [1852374600000,"CPI"], [1852461000000,"kiskereskedelem"], [1852547400000,"heti segély"], [1853152200000,"heti segély"], [1853157600000,"új lakás eladás"], [1853670600000,"GDP+PCE"], [1853757000000,"heti segély"], [1854194400000,"JOLTS"], [1854280800000,"ISM szolg."], [1854361800000,"heti segély"], [1854448200000,"NFP"], [1854966600000,"CPI+kiskereskedelem+heti segély"], [1855053000000,"PPI"], [1855571400000,"heti segély"], [1856008800000,"új lakás eladás"], [1856176200000,"GDP+PCE+heti segély"], [1856613600000,"JOLTS"], [1856781000000,"heti segély"], [1856867400000,"NFP"], [1856872800000,"ISM szolg."], [1857303000000,"CPI"], [1857389400000,"heti segély"], [1857475800000,"PPI"], [1857821400000,"kiskereskedelem"], [1857994200000,"heti segély"], [1858512600000,"GDP+PCE+heti segély"], [1858518000000,"új lakás eladás"], [1859122800000,"JOLTS"], [1859203800000,"heti segély"], [1859290200000,"NFP"], [1859641200000,"ISM szolg."], [1859808600000,"heti segély"], [1859895000000,"CPI"], [1860327000000,"PPI+kiskereskedelem"], [1860413400000,"heti segély"], [1860931800000,"GDP+PCE"], [1860937200000,"új lakás eladás"], [1861018200000,"heti segély"], [1861623000000,"heti segély"]] : []); }   // 2027: BLS hivatalos (CPI, PPI, NFP, JOLTS) + szabályos (heti segély csütörtök, ISM 3. munkanap); V.evtFut: becsült (GDP/PCE, kiskereskedelem, új lakás 2027-ben, minden 2028-ban) – csak méréshez
  var EVS, EVT0, EVA, CCX;   // CCX: a krach-keret számításából az eseménykötések kimaradnak (V.evtGX)   // lustán töltve: a főciklus e sorok előtt fut (var-emelés)
  function EVAL() { return EVA || (EVA = EVTL().map(x => ({ a: x - 4 * 3600e3, w: x + 1800e3, nm: "FOMC" })).concat(V.evtM ? EVML().map(([x, nm]) => ({ a: x - 4 * 3600e3, w: x, nm })) : []).sort((p, q) => p.w - q.w)); }
  // (2026-12-10 javítás) az élő kezdés előtt eseménykötés sem nyílik – korábban a többi belépővel ellentétben ez nem nézte, így az élő
  //  Papír / robot / forgatókönyv-teszt tőkéjébe a kezdés előtti hónapok eseménykötései is beszámítottak
  function evtStep(i, b) { if (cfg.startT && b.t < cfg.startT) return; const T = b.t + 300000; for (const ev of EVAL()) { if (ev.w >= T) break; if (T <= ev.w + 7200e3) evtOne(i, b, T, ev); } }
  function evtOne(i, b, T, ev) {
    const M = EVS || (EVS = {}), E = M[ev.w] || (M[ev.w] = { done: false, sw: null });
    if (E.done) return;
    if (!E.rng) { let hi = -Infinity, lo = Infinity; for (let k = i; k >= 0 && bars[k].t >= ev.a; k--) { if (bars[k].t + 300000 > ev.w) continue; hi = Math.max(hi, bars[k].h); lo = Math.min(lo, bars[k].l); } if (!isFinite(hi)) { E.done = true; return; } E.rng = { hi, lo, mid: (hi + lo) / 2 }; }
    const { hi, lo, mid } = E.rng;
    if (!E.sw) { if (b.h > hi || b.l < lo) { let av = 0, n = 0; for (let k = i - 24; k < i; k++) if (k >= 0) { av += bars[k].v || 0; n++; } av = n ? av / n : 0;
        if (!(av > 0) || (b.v || 0) < (V.evtVx ?? 2) * av) { if (!V.evtWait) E.done = true; return; }   // kis volumenű átszúrás: v4.83-ig lezárta az eseményt; V.evtWait (2026-12-09): kivár, az ablakon belül a következő ≥ 2×-es söprésre lép
        E.sw = { side: b.h > hi ? 1 : -1, k: i, ext: b.h > hi ? b.h : b.l }; } else return; }
    const S = E.sw; S.ext = S.side > 0 ? Math.max(S.ext, b.h) : Math.min(S.ext, b.l);
    if (i - S.k > 5) { E.done = true; return; }
    if (!(S.side > 0 ? b.c < hi : b.c > lo)) return;
    E.done = true; const dir = -S.side, e = b.c, dist = Math.max(Math.abs(e - S.ext), (V.evtDmin ?? 0.01) * e); let p1 = S.ext - dir * dist, p2 = p1 - dir * 2 * dist, k1 = null;
    // V.evtKey (Zsófi, 2026-12-10 – „a dcát már most meg kellene változtatni … előtte van a trendvonal” / OB-törzs): a DCA1 a közeli OB-törzs szélére (1,5 $-on belül)
    if (V.evtKey) { const sv = V.obDca; V.obDca = 1; const sn = obSnap(dir, e, p1); V.obDca = sv; if (sn) { p1 = sn.p; k1 = sn.why; p2 = p1 - dir * 2 * dist; } }
    const sub = cfg.sbAccs[0]; if (!sub) return;
    const legs = [{ p: e, why: "entry (eseménykereskedés)", units: 1 }, { p: p1, why: k1 ? `DCA1 (${k1})` : "DCA1 (a söprés kanócán túl)", units: 2 }, { p: p2, why: "DCA2", units: 4 }, { p: dir > 0 ? -1 : 1e12, why: "–", units: 0, off: true }];
    const eq2 = sizeEq(sub, T), worst = p2 - dir * dist, wl = legs.reduce((x, l) => x + (l.off ? 0 : l.units * dir * (l.p - worst)), 0);
    const cap = 10 * eq2 / legs.reduce((x, l) => x + (l.off ? 0 : l.units * l.p), 0); let unit = Math.floor(Math.min((RISK ?? 0.25) * eq2 / wl, cap, crashCapUnit(sub, dir, legs, e, eq2)) * 10) / 10;
    const CE = cardAny(T), ce = CE && CE.evt && +CE.evt.qty > 0 && +CE.evt.qty <= 400 && (CE.evt.dirs || [1, -1]).includes(dir) ? CE.evt : null; if (ce) unit = +ce.qty; else if (CE) return;
    if (!(unit > 0)) return;
    const t = { id: ++id, acc: "SB", sub, rk: true, evt: true, evtC: !!ce, swg: "evt", swgN: 3, dir, legs, unit, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: b.t, window: `Eseménykereskedés (${ev.nm})`,
      wkey: "ev" + b.t + dir, fvg: null, target: null, L: null, atr: atr[i], fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [], noTp1: true,
      why: `${ev.nm}: ${ev.nm === "FOMC" ? "a sajtótájékoztató" : "a közlés"} után a sáv ${S.side > 0 ? "teteje" : "alja"} kisöpörve (${f3(S.side > 0 ? hi : lo)}), ≥ ${V.evtVx ?? 2}× volumennel, és visszazárt`, evR: { hi, lo, mid, e }, evKey: ev.w };
    t.evW = worst;
    if (V.evtFull) t.evFull = true;
    // V.evtG (Zsófi, 2026-12-09): ha az esemény idején nincs nyitott (vagy függő) gridkör, az eseménykötés DCA1-szintjén a grid első tagja is belép (limit), és onnan a v4.81 szerint halad; ha van, az eseménykötés csak plusz kötés
    // V.evtGS: csak az AZONOS irányú nyitott gridkör tartja vissza; V.evtGX: a grid tag méretét az eseménykötés nem csökkenti (a krach-keretből kimarad)
    const gridOn = trades.some(x => !x.evt && (!V.evtGS || x.dir === dir) && (x.state === "aktív" || x.state === "vár"));
    setTp(t, mid, `eseménykereskedés: a sáv közepe (${t.evFull ? "100" : "50"} %)`, b); trades.push(t); fill(t, 0, b, TAKER_);
    if (V.evtG && !gridOn) { CCX = !!V.evtGX; const g = openRk(dir, b, p1, null, 1, `Eseménygrid (${ev.nm})`, `az eseménykereskedés DCA1-szintjén (${f3(p1)}) induló gridkör`, atr[i], "LIMIT", []); CCX = false; if (g) g.limExp = b.t + (V.evtGH ?? 24) * 3600e3; }
    logs.push({ key: t.wkey, idx: -2, t: b.t, fvg: null, placed: {}, miss: {}, log: [`Eseménykereskedés ${side(dir)} → ${sub}: belépő ${f3(e)}, DCA1 ${f3(p1)}, DCA2 ${f3(p2)}, TP ${f3(mid)}`] }); }
  function evtManage(t, b) { const d = t.dir, R = t.evR;
    if (t.state !== "aktív" || t.open <= 0) return;
    // V.evtMaxH (2026-12-09): időkorlát – ennyi óra után a maradék piaci áron zár (a független Python-ellenőrzés 48 órával számolt; v4.83-ban nem volt, egy kivárásos mérésben egy short hónapokig nyitva maradt és likvidált)
    // V.evtBeH (2026-12-09): ennyi óra után nullszaldós kiszállás – az első érintésnél az átlagár + 2× díj szintjén zár (mint a grid 14 napos szabálya)
    if (V.evtBeH && b.t + 300000 - t.from >= V.evtBeH * 3600e3) { const be = t.avg * (1 + d * 2 * TAKER_); if (d > 0 ? b.h >= be : b.l <= be) { closePart(t, t.open, be, b, `eseménykereskedés: ${Math.round(V.evtBeH / 24)} nap után nullszaldós kiszállás`, MAKER); return; } }
    // V.evtSL (2026-12-09): árstop a méretezés legrosszabb szintjén (DCA2-n túl egy távnyival)
    if (V.evtSL && t.evW != null && (d > 0 ? b.l <= t.evW : b.h >= t.evW)) { closePart(t, t.open, t.evW, b, "eseménykereskedés: árstop (a méretezés legrosszabb szintje)", TAKER_); return; }
    if (V.evtMaxH && b.t + 300000 - t.from >= V.evtMaxH * 3600e3) { closePart(t, t.open, b.c, b, `eseménykereskedés: ${V.evtMaxH} órás időkorlát`, TAKER_); return; }
    if (t.sub && (V.subLiq ?? cfg.subLiq ?? true) && subLiqCheck(t.sub, b)) return;
    if (!t.evHalf) for (let k = t.filled; k < 3; k++) { const l = t.legs[k]; if (l.off) break; if (d > 0 ? b.l <= l.p - tick : b.h >= l.p + tick) { fill(t, k, b, MAKER); t.evStage = k; } else break; }
    if (t.lastFill === b.t) return;
    const st = t.evStage || 0, T1 = st === 0 ? R.mid : st === 1 ? R.e : t.legs[1].p, T2 = st === 0 ? (d > 0 ? R.hi : R.lo) : st === 1 ? R.mid : R.e;
    // KÉZI DÖNTÉS (Zsófi, 2026-12-10 16:26 – „Én most is oda tenném a tp-t. Előtte van a trendvonal is.”): a 12.10. 14:30-as CPI-eseménykör
    //  maradékának célja a sáv alja (62,02) helyett a narancssárga emelkedő trendvonal elé, 62,25-re. Egyszeri, csak erre a körre.
    const TPOV = { [Date.UTC(2026, 11, 10, 13, 30)]: 62.30 }, T2o = st === 0 && t.evKey != null && TPOV[t.evKey] != null && d * (TPOV[t.evKey] - R.mid) > 0 ? TPOV[t.evKey] : null;
    // V.evtKey: a maradék célja (T2) a sáv túloldala helyett az útjában álló első OB-törzs széle előtt (2 tickkel), ha az közelebb van
    let T2k = null; if (V.evtKey && t.evHalf && T2o == null) { if (t.evK2 === undefined) { const c = obEdges(b.t + 300000, d).filter(q => d * (q.p - t.avg) > 0 && d * (T2 - q.p) > 0).sort((x, y) => d * (x.p - y.p))[0]; t.evK2 = c ? { p: c.p - d * 2 * tick, why: c.why } : null; } if (t.evK2) T2k = t.evK2.p; }
    // a robot ugyanezt lássa: a TP-megbízás mindig az aktuális szakasz célja (a rész előtt 50 %, utána a teljes maradék), a rész után a stop az átlagon, és nincs több DCA
    if (!t.evHalf) { if (!t.tp || t.tp.p !== T1) t.tp = { p: T1, why: `eseménykereskedés: ${t.evFull ? "TP (100 %)" : "rész-TP"} ${st === 0 ? "a sáv közepén" : st === 1 ? "az eredeti belépőnél" : "a DCA1 szintjén"}` }; }
    else { const T2f = T2o ?? T2k ?? T2; if (!t.tp || t.tp.p !== T2f) t.tp = { p: T2f, why: T2o != null ? "eseménykereskedés: a maradék célja – kézi: a trendvonal előtt (Zsófi)" : T2k != null ? `eseménykereskedés: a maradék célja – ${t.evK2.why} előtt` : "eseménykereskedés: a maradék célja" }; t.splitDone = true; t.tp1Hit = true; t.stop = t.evStop; }
    const hit = p => d > 0 ? b.h >= p + tick : b.l <= p - tick;
    if (t.evHalf && (d > 0 ? b.l <= t.evStop - tick : b.h >= t.evStop + tick)) { closePart(t, t.open, gapPx(t.evStop, d, b), b, "eseménykereskedés: nullás stop (átlag + díj) a rész-TP után", TAKER_); return; }
    // V.evtFull (Zsófi, 2026-12-09): a TP1-en a teljes eseménykötés zár (nincs 50–50)
    if (t.evFull && hit(T1) && d * (T1 - t.avg) > 0) { closePart(t, t.open, T1, b, `eseménykereskedés: TP (100 %) ${st === 0 ? "a sáv közepén" : st === 1 ? "az eredeti belépőnél" : "a DCA1 szintjén"}`, MAKER); return; }
    if (!t.evHalf && hit(T1) && d * (T1 - t.avg) > 0) { closePart(t, t.open * 0.5, T1, b, `eseménykereskedés: rész-TP (50 %) ${st === 0 ? "a sáv közepén" : st === 1 ? "az eredeti belépőnél" : "a DCA1 szintjén"}`, MAKER); t.evHalf = true; t.evStop = t.avg * (1 + d * 2 * TAKER_); }
    const T2c = T2o ?? T2k ?? T2; if (hit(T2c) && d * (T2c - t.avg) > 0) closePart(t, t.open, T2c, b, `eseménykereskedés: TP ${T2o != null ? "a trendvonal előtt (kézi, Zsófi)" : st === 0 ? "a sáv túloldala" : st === 1 ? "a sáv közepe" : "az eredeti belépő"}`, MAKER); }
  // lábtávolság-őr (2026-12-19, a dupla töltés ellen): minden DCA-láb legalább g-vel az előző láb után (a kör iránya szerint)
  function legFix(t, g) { if (!t || !t.legs) return t; for (let q = 1; q < t.legs.length; q++) { const P = t.legs[q - 1].p, m = P * (1 - t.dir * g); if (t.dir * (t.legs[q].p - m) > 0) { t.legs[q].p = m; t.legs[q].why = (t.legs[q].why || "") + ` · lábtávolság-őr (${(g * 100).toFixed(1)} %)`; } } return t; }
  function legW(t) { return t && V.nyhLegGap && /^Nyílhegy/.test(t.window || "") ? legFix(t, V.nyhLegGap) : t; }
  function openRk(dir, b, e, sub, frac, window, why, atrv, fee, lines) {
    if (halted || V.noSB || sbDead || (cfg.startT && b.t < cfg.startT)) return null;
    if (V.shMin && dir < 0 && e < V.shMin) return null;   // V.shMin (Zsófi, 2026-12-16: „egyszerűen nem shortolunk 50 alatt”)
    if (V.mkF && !(cfg.startT && b.t < cfg.startT)) { const M = mkDir(b.t + 300000); if (M.d && M.d === -dir) { if (!V.mkFx) return null; frac *= V.mkFx; why += ` · kis méret: az 1h mintakép (${M.nm}) ellenirányú`; } }
    if (V.utRef && !UTREF && !/^Útvonal/.test(window) && !(cfg.startT && b.t < cfg.startT)) { const T0 = b.t + 300000, D = V.utRefD ?? 0.04;
      const near0 = trades.some(x => !x.ext && !x.hg && x.dir === dir && x.state === "aktív" && x.open > 0 && Math.abs(x.avg / e - 1) < D);
      if (near0) { const z = utRefZone(dir, e, T0, atrv || 0);
        if (z) { if (!UTQ.some(o => o.d === dir && Math.abs(o.p / z.p - 1) < 0.003)) UTQ.push({ d: dir, p: z.p, zw: z.why, frac, window, why, exp: T0 + (V.utRefH ?? 48) * 3600000, tp: null });
          return null; }
        if (V.utRef === 2) return null; } }
    // kísérlet V.friL (Zsófi, 2026-12-11 – „péntek van, fognak valahonnan lepakolni”): pénteken (NY idő) a long mérete × V.friL (0 = nincs pénteki long)
    // kísérlet V.wkS (Zsófi, 2026-12-11 – „a hétvégén csak retail lesz, péntek után általában feljebb viszik”): szombaton–vasárnap (UTC) nyíló short mérete × V.wkS (0 = nincs)
    if (V.wkS != null && dir < 0 && new Date(b.t).getUTCDay() % 6 === 0) { if (!V.wkS) return null; frac *= V.wkS; }
    if (V.friL != null && dir > 0 && new Date(b.t + nyOffset(b.t)).getUTCDay() === 5) { if (!V.friL) return null; frac *= V.friL; }
    // kísérlet V.regS (Zsófi, 2026-12-13 – „ez egy akkumuláció volt, a hype bullish alapból”): bullish rezsimben a short mérete × V.regS
    //  (0 = nincs short). V.regM: "ema" = napi záró az EMA20 fölött és az EMA20 emelkedik; "wy" = a Wyckoff-olvasó akkumulációt / re-akkumulációt lát; "both" = bármelyik
    // kísérlet V.lowS (Zsófi, 2026-12-13 – „az alsó short tpje gyakorlatilag a sow környékén van, ami a wyckoff legalja … ilyen helyen nem érdemes shortolni”):
    //  nincs short, ha a belépő az utolsó V.lowSd (alap 7) nap tartományának alsó V.lowS részében van; V.lowSw: csak ha a 4h Wyckoff-olvasó közben
    //  megerősített EMELKEDŐ (akkumulációs) tartományt lát
    if (V.lowS && dir < 0) { if (!LOWC.a) { const G = agg(3600000), n = G.length, W = (V.lowSd || 7) * 24; LOWC.t = G.map(x => x.t + 3600000); LOWC.hi = new Array(n); LOWC.lo = new Array(n);
        for (let k = 0; k < n; k++) { let h = -Infinity, l = Infinity; for (let j = Math.max(0, k - W + 1); j <= k; j++) { if (G[j].h > h) h = G[j].h; if (G[j].l < l) l = G[j].l; } LOWC.hi[k] = h; LOWC.lo[k] = l; }
        LOWC.sp = []; if (V.lowSw) { try { LOWC.sp = wyRules(agg(14400000)).spans || []; } catch { LOWC.sp = []; } } LOWC.a = true; }
      let lo2 = 0, hi2 = LOWC.t.length - 1, k = -1; while (lo2 <= hi2) { const m = (lo2 + hi2) >> 1; if (LOWC.t[m] <= b.t + 300000) { k = m; lo2 = m + 1; } else hi2 = m - 1; }
      if (k >= 0 && LOWC.hi[k] > LOWC.lo[k] && (e - LOWC.lo[k]) / (LOWC.hi[k] - LOWC.lo[k]) < V.lowS && (!V.lowSw || LOWC.sp.some(q => q.dir > 0 && q.from <= b.t && b.t < q.to))) return null; }
    if (V.regS != null && dir < 0) { const M = V.regM || "ema"; let bull = false;
      if (M !== "wy" && cfg.dailyAt) { const z = cfg.dailyAt(b.t); if (z && z.c > z.e20 && z.e20 > z.e20p) bull = true; }
      if (!bull && M !== "ema") { const { wt } = wyType(b.t, "reg"); if (/akkum/i.test(wt)) bull = true; }
      if (bull) { if (!V.regS) return null; frac *= V.regS; } }
    { const v = fltVeto(dir, b.t + 300000); if (v) { (globalThis.__veto = globalThis.__veto || []).length < 5000 && globalThis.__veto.push({ t: b.t, dir, window, v }); return null; } frac *= fltSize(dir, b.t + 300000); }
    // V.zsNy = [szembe, egyirányú] (Zsófi 16:44: „legalább az entryt pontosítani”): a tapasztalattal bevált minták (V.zs5obs) élő zónái
    //  a Nyílhegy-kör méretét hangolják: ha egy bevált, a kör irányába mutató minta belépő-zónája a kör belépőjének ±V.zsNyB [1 %]-án belül van → × V.zsNy[1];
    //  ha egy bevált, ellenirányú minta célja a belépőn túl mutat (a kör ellen) → × V.zsNy[0]
    if (V.zsNy && /^Nyílhegy/.test(window) && ZP.live && !(cfg.startT && b.t < cfg.startT)) { const T0 = b.t + 300000; ZP.live = ZP.live.filter(x => x.until >= T0);
      const same = ZP.live.find(x => x.d === dir && Math.abs(x.e / e - 1) <= (V.zsNyB ?? 0.01)), opp = ZP.live.find(x => x.d === -dir && -dir * (x.tp - e) > 0 && -dir * (e - x.iv) < 0);
      if (same) { frac *= V.zsNy[1]; why += ` · bevált minta egyezik (${same.nm}, ${Math.round(100 * same.r)} %) × ${V.zsNy[1]}`; }
      else if (opp) { if (!V.zsNy[0]) return null; frac *= V.zsNy[0]; why += ` · bevált minta ellene (${opp.nm}) × ${V.zsNy[0]}`; } }
    if (V.zsKifF && /^Nyílhegy/.test(window) && !(cfg.startT && b.t < cfg.startT)) { const T0 = b.t + 300000; if (!ZS.A) ZS.A = [["15m", 900000, 1], ["1h", 3600000, 2], ["4h", 14400000, 3], ["1D", 86400000, 4]].map(([n, ms, w]) => ({ n, ms, w, B: agg(ms) }));
      const h = Math.floor(T0 / 3600000) * 3600000; if (ZS.kT !== h) { ZS.kT = h; const t4 = zsTf("4h", h), tD = zsTf("1D", h); let tW = 0; zlKeys; 
        if (!ZS.W) { const o = []; for (const x of bars) { const k = x.t - (((x.t - 4 * 86400000) % (7 * 86400000)) + 7 * 86400000) % (7 * 86400000), g = o[o.length - 1]; if (!g || g.t !== k) o.push({ t: k, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v || 0 }); else { g.h = Math.max(g.h, x.h); g.l = Math.min(g.l, x.l); g.c = x.c; g.v += x.v || 0; } } ZS.W = { n: "1W", ms: 7 * 86400000, B: o }; }
        { const W = ZS.W; let k = -1; for (let j = W.B.length - 1; j >= 0; j--) if (W.B[j].t + W.ms <= h) { k = j; break; } if (k >= 60) { let sw = 0; try { for (const r of matchShapes(W.B.slice(Math.max(0, k - 399), k + 1), W.ms / 1000, { max: 6, minSim: 0.8 })) if (r.done || r.k >= r.K - 1) sw += r.dir * r.sim; } catch (e) { } tW = Math.sign(sw); } }
        ZS.kd = t4 && t4 === tD && tD === tW ? t4 : 0; }
      if (ZS.kd && ZS.kd === dir) return null; }
    if (V.zsL && (V.zsFall || /^Nyílhegy/.test(window)) && ZS.lr && !(cfg.startT && b.t < cfg.startT)) { const sc = ZS.lr.sc, th = V.zsTh ?? 0.1; if (Math.abs(sc) >= th) { const m = Math.sign(sc) === dir ? (V.zsL[1] ?? 1.5) : (V.zsL[0] ?? 0); if (!m) return null; frac *= m; why += ` · tapasztalat ${sc > 0 ? "fel" : "le"} (${sc.toFixed(2)}) × ${m}`; } }
    if (V.zsF && (V.zsFall || /^Nyílhegy/.test(window)) && !(cfg.startT && b.t < cfg.startT)) { const g = zsAgree(b.t + 300000); if (g) { const m = g === dir ? V.zsF[1] : V.zsF[0]; if (!m) return null; frac *= m; why += ` · egyezés (1h+4h+1D ${g > 0 ? "fel" : "le"}) × ${m}`; } }
    if (!sub) { for (let z = 0; z < cfg.sbAccs.length; z++) { const a2 = cfg.sbAccs[(rot + z) % cfg.sbAccs.length]; if (liveSub(a2, dir) < SLN) { sub = a2; rot = (rot + z + 1) % cfg.sbAccs.length; break; } } }
    else if (liveSub(sub, dir) >= SLN) return null;
    if (!sub) return null;
    // V.merSolo: a meridiános nagyítás csak akkor, ha a számlán nincs másik azonos irányú nyitott kör (nem halmozódik)
    if (V.mer && (!V.merSolo || liveSub(sub, dir) === 0)) frac *= merMul(dir, e, b.t + 300000);
    if (V.szSize) { const m = szSizeMul(dir, e, b.t + 300000); frac *= m.mul; if (m.why) why += " · " + m.why; }
    if (V.htf && !V.htfAll) { const c = htfCaution(dir, b.t + 300000); if (c <= 0) return null; if (c < 1) { frac *= c; why += ` · óvatos méret (${dir < 0 ? "túladott" : "túlvett"} nagy idősíkon)`; } }
    const T = b.t + 300000, pool = [...(cfg.ob1dAt ? cfg.ob1dAt(T, dir) : []), ...(cfg.userLines ? cfg.userLines(T).map(x => x.p) : []), ...(V.vobDca ? vobAlive(T, dir).map(o => o.poc) : [])], legs = [{ p: e, why: "entry", units: U0 }];
    for (let q = 1; q < 4; q++) { const prev = legs[q - 1].p, st = stepD(prev, 4), g = pool.filter(p => dir * (prev - p) >= st).sort((x, y) => dir * (y - x))[0];
      legs.push({ p: g ?? prev - dir * st, why: g != null ? `DCA${q} (1d order blokk / rajzolt vonal, ≥ 4 $)` : DP ? `DCA${q} (${Math.round(DP * 1000) / 10} %)` : `DCA${q} (4 $)`, units: LU[q] }); }
    if (V.dynL) dynLegs(dir, legs);   // Zsófi mély, fix helyű létrája (2026-12-07)
    const worst = legs[3].p - dir * stepD(legs[3].p, 4), wl = legs.reduce((x, l) => x + l.units * dir * (l.p - worst), 0), eq2 = sizeEq(sub, T);
    const cap = 10 * eq2 / legs.reduce((x, l) => x + l.units * l.p, 0), uFull = Math.min((RISK ?? 0.25) * eq2 / wl * frac, cap), unit = Math.floor(Math.min(uFull, crashCapUnit(sub, dir, legs, e, eq2), NYHCAP && V.nyhC ? V.nyhC * sbal(sub) / legs.reduce((x, l) => x + l.units * l.p, 0) : Infinity) * 10) / 10;   // V.nyhC (2026-12-16): a nyílhegyes kör teljes (minden lépcső) mérete ≤ V.nyhC × a számla INDULÓ saját tőkéje – nem a felhalmozott nyereségből
    if (!(unit > 0)) return null;
    const t = { id: ++id, acc: "SB", sub, rk: true, dir, legs, unit, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: b.t, window,
      wkey: "rx" + b.t + dir + window, fvg: null, target: null, L: null, atr: atrv, fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [], noTp1: true, why };
    const x0 = rkTp(dir, e, lines || [], T, cmeOpt(window, e, atrv)); setTp(t, x0.p, x0.why, b);
    wApply(t, b);
    if (fee === "DRY") return legW(htfAdj(t, b));   // (2026-12-17) próbaméretezés: a kör nem jön létre (a függő nyílhegy-limit méretéhez)
    trades.push(legW(htfAdj(t, b))); logs.push({ key: t.wkey, idx: -2, t: b.t, fvg: null, placed: {}, miss: {}, log: [`${window} ${side(dir)} → ${sub} (${why}), belépő ${f3(e)}, TP ${f3(t.tp.p)}`] });
    if (fee === "LIMIT") { t.limExp = b.t + (V.liqLimH ?? 4) * 3600000; t.liqLim = true; return t; }   // előre kitett limit: a láb-kitöltő tölti, ha az ár odaér
    // kísérlet V.entLim (Zsófi, 2026-12-12 – „meg kellene próbálni limittel”): a piaci belépő helyett limit a záróáron, V.entLim percig él
    //  (maker díj, csúszás nélkül); ha addig az ár nem jön vissza a záróárig, a belépő elmarad
    if (V.entLim && (fee ?? TAKER_) === TAKER_) { t.limExp = b.t + V.entLim * 60000; t.liqLim = true; return t; }
    fill(t, 0, b, fee ?? TAKER_); return t;
  }
  // kísérlet (V.liqLim, Zsófi, 2026-12-05 – az éjszakai kanóc, amit gyertyazáráskor egyetlen jel sem látott): óránként egy előre
  //  kitett vételi (és tükörben eladási) limit az ár alatti legerősebb likviditási zsebhez (egyenlő aljak, ≥ V.liqLimN pivot, még ki
  //  nem söpörve, 2–8 %-ra az ártól), V.liqLimOff-fal a zseb fölé (a söprés gyakran előtte megáll); TP V.liqLimTp (3 %), utána a
  //  szokásos DCA-létra. A régi, ki nem töltött limitet minden órában lecseréli.
  // V.dynL (Zsófi, 2026-12-07 – „a dcázáson kell változtatni … az első dca a gyorsabb szabadulás, 10 dollárral lejjebb, 2-es fixen 56.6,
  //  3-as 38.8, 4-es 28.8 … az átlagár legyen fix a dcákkal … a c, ahol keveredhet … az entry méretét is meghatározhatja, a dcákét
  //  is, és a helyüket is; az optimális átlagárat te mondd meg”): mély, fix helyű létra. Helyek: V.dlAbs (a mostani árszint fix szintjei:
  //  long 56,6 / 38,8 / 28,8, short 90 / 110 / 150; az 1. DCA a belépő ∓ 10 $ és az első fix szint közül a közelebbi), különben arányosan
  //  (long −10 % / −37,4 % / −53,5 %, short +10 % / +45 % / +77 % – a 62-es árhoz mért fix szintek). Méretek (a „c” keverék): az 1. DCA
  //  akkora, hogy utána az átlag a belépő és a DCA1 közti V.dlF-pontra (0,5) kerüljön (gyors szabadulás); a mélyebb lábak az addigi
  //  pozíció 1-szerese és 2-szerese (1-1-2-4 jellegű). Az alapláb a meglévő kockázat- és krach-korlátból (a mély lábakkal számolva).
  // V.obDca (Zsófi, 2026-12-10 – „ob-törzshatárokkal mint tp, entry (azaz kicsit fölé, alá)”): a DCA1 a legközelebbi támasz-OB törzsére
  //  kerül (long: bikás OB / letört medvés OB törzs-teteje + 2 tick; short tükrözve), ha az V.obDcaW $-on belül (alap 3 $) van a szabály szerinti DCA1-hez
  // V.szHold segédje: a belépő „irányában” (short: alatta, long: fölötte) V.szHoldW-n belül van-e megtartó szint
  var SZP;   // var: a fő ciklus a deklaráció előtt is hívhatja
  function szHeld(dir, px, T) { const W = (V.szHoldW ?? 0.008) * px, m = V.szHold;
    if (m & 1) { if (obSupport(T, -dir).some(x => dir * (px - x.p) > 0 && Math.abs(px - x.p) <= W)) return true; }
    if (m & 4) { // az utolsó (vagy a mostani) Ázsia-sáv (20:00–00:00 NY) alja/teteje
      let lo = Infinity, hi = -Infinity, seen = false; for (let q = bars.length - 1; q >= 0 && bars[q].t > T - 2 * 86400000; q--) { const x = bars[q]; if (x.t + 300000 > T) continue;
        const mm = ((x.t + nyOffset(x.t)) % 86400000) / 60000; if (mm >= ASIA) { seen = true; lo = Math.min(lo, x.l); hi = Math.max(hi, x.h); } else if (seen) break; }
      const y = dir < 0 ? lo : hi; if (isFinite(y) && dir * (px - y) > 0 && Math.abs(px - y) <= W) return true; }
    if (m & 2) { if (!SZP) { const H = agg(3600000), lo = [], hi = [];
        for (let k = 2; k < H.length - 2; k++) { const x = H[k], kn = H[k + 2].t + 3600000;
          if (x.l < H[k - 1].l && x.l < H[k - 2].l && x.l <= H[k + 1].l && x.l <= H[k + 2].l) lo.push({ t: x.t, p: x.l, kn, k });
          if (x.h > H[k - 1].h && x.h > H[k - 2].h && x.h >= H[k + 1].h && x.h >= H[k + 2].h) hi.push({ t: x.t, p: x.h, kn, k }); }
        SZP = { H, lo, hi }; }
      const P = (dir < 0 ? SZP.lo : SZP.hi).filter(q => q.kn <= T && q.t >= T - 7 * 86400000).slice(-12), H = SZP.H;
      for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) { const a = P[i], c = P[j];
        if (dir < 0 ? c.p <= a.p : c.p >= a.p) continue;   // short: emelkedő támasz, long: ereszkedő ellenállás
        const sl = (c.p - a.p) / (c.t - a.t), at = t => a.p + sl * (t - a.t), y = at(T);
        if (!(dir * (px - y) > 0 && Math.abs(px - y) <= W)) continue;
        let ok = true; for (let k = a.k + 1; k < H.length && H[k].t + 3600000 <= T; k++) { const x = H[k]; if (dir < 0 ? Math.min(x.o, x.c) < at(x.t) - 1e-9 : Math.max(x.o, x.c) > at(x.t) + 1e-9) { ok = false; break; } }
        if (ok) return true; } }
    return false; }
  // kísérlet V.vsrTp / V.vsrDca (2026-12-14, Zsófi: „Igen” – a szintadó indikátorok méréséből a legerősebb): BigBeluga „Volumatic S/R
  //  Levels” – a V.vsrTf (alap 15m) gyertyák közül, ahol a normált gyertyatest ((test − 200-as átlag) / 200-as szórás) és a normált előjeles
  //  volumen egyszerre > V.vsrK (alap 2,4) vagy < −V.vsrK, szint a test közepén ((nyitó + záró) / 2); a legutóbbi V.vsrN (alap 10) él.
  //  Mérés (HYPE 2 év, 15m): az első érintés után 62–64 % visszapattan (véletlen szintek: 54–55 %), mindkét évben és tükrözve is.
  //  V.vsrTp: TP-jelöltként a többi kulcsszint mellé; V.vsrDca: a DCA1-igazítás (obSnap) jelöltje is (long: a szint alatt / short: fölötte 2 tick)
  // kísérlet V.cisdTp (Zsófi, 2026-12-14 – „Először a kettes”): a LuxAlgo CISD 4h célvetítése (az árcélos mérés legjobbja, 2,5× cél: +10 pp a véletlen
  //  felett, mindkét évben) TP-jelöltként. Futás = egymást követő azonos irányú zárások; CISD = a futás nyitóárán túli zárás az ellenkező irányba,
  //  ha a futás alja/teteje a 20 gyertyás szélső volt; cél = a futás túlsó széle + V.cisdK (alap 2,5) × a futás terjedelme; 7 napig él
  var CISDL;
  function cisdLvls(T, d) { if (!CISDL) { const ms = 14400000, B = agg(ms), K = V.cisdK ?? 2.5, n = B.length, runs = []; CISDL = [];
      const lo20 = i => { let m = Infinity; for (let q = Math.max(0, i - 19); q <= i; q++) m = Math.min(m, B[q].l); return m; }, hi20 = i => { let m = -Infinity; for (let q = Math.max(0, i - 19); q <= i; q++) m = Math.max(m, B[q].h); return m; };
      const bull = i => i > 0 && B[i].c >= B[i - 1].c, bear = i => i > 0 && B[i].c < B[i - 1].c;
      const chk = (r, i) => { if (r.trig || r.bars < 2) return; if (!((r.bias < 0 && r.bottom === r.lowest) || (r.bias > 0 && r.top === r.highest))) return;
        const bt = r.bias < 0 && bull(i) && B[i].c > r.open && B[i - 1].c <= r.open, st = r.bias > 0 && bear(i) && B[i].c < r.open && B[i - 1].c >= r.open; if (!bt && !st) return;
        r.trig = true; if (r.bias > 0) r.top = Math.max(runs[runs.length - 1].top, r.top); else r.bottom = Math.min(runs[runs.length - 1].bottom, r.bottom);
        const rg = r.top - r.bottom; if (rg > 0) CISDL.push({ kn: B[i].t + ms, d: r.bias < 0 ? 1 : -1, p: r.bias < 0 ? r.top + K * rg : r.bottom - K * rg }); };
      for (let i = 1; i < n; i++) { const nr = (bull(i) && bear(i - 1)) || (bear(i) && bull(i - 1));
        if (nr) { if (runs.length) { const r = runs[runs.length - 1]; r.highest = hi20(i - 1); r.lowest = lo20(i - 1); chk(r, i); }
          runs.push({ open: B[i].o, top: B[i].h, bottom: B[i].l, bias: bull(i) ? 1 : -1, trig: false, bars: 1 }); if (runs.length > 50) runs.shift(); }
        else if (runs.length) { const r = runs[runs.length - 1]; if (!r.trig) { r.bars++; r.top = Math.max(B[i].h, r.top); r.bottom = Math.min(B[i].l, r.bottom); } if (runs.length >= 2) chk(runs[runs.length - 2], i); } } }
    return CISDL.filter(x => x.d === d && x.kn <= T && T - x.kn <= 7 * 86400000).map(x => ({ p: x.p, why: `CISD 4h cél (${V.cisdK ?? 2.5}×)` })); }
  // kísérlet V.liqTp / V.liqDca (Zsófi, 2026-12-14 – „a belépőt, a DCA-kat, a TP-ket az erősebb likviditású helyekhez, a likvidációs árakhoz, kicsit elé”):
  //  likviditási medencék az 1h gyertyákból: érintetlen swing-csúcs/alj (5-5 gyertyás pivot, 30 napon belül), V.liqTp = 1 mind, 2 csak az egyenlő
  //  csúcsok/aljak (0,15 %-on belül), 3 a becsült likvidációs szintek (a swing-aljon nyitott longok / swing-csúcson nyitott shortok 25×/50×/100×-os
  //  likvidációja, 0,9/tőkeáttét távolságra). TP: a szint ELÉ V.liqElo (alap 0,2 %); DCA (obSnap): a szinten TÚL V.liqTul (alap 0,3 %)
  var LIQP;
  function liqLvls(T, d) { if (!LIQP) { const H = agg(3600000), L = 5; LIQP = { H, hi: [], lo: [] };
      for (let k = L; k < H.length - L; k++) { let ph = true, pl = true;
        for (let q = k - L; q <= k + L; q++) { if (q === k) continue; if (H[q].h >= H[k].h) ph = false; if (H[q].l <= H[k].l) pl = false; }
        const kn = H[k + L].t + 3600000; if (ph) LIQP.hi.push({ k, kn, p: H[k].h }); if (pl) LIQP.lo.push({ k, kn, p: H[k].l }); } }
    const { H } = LIQP, mode = V.liqTp || V.liqDca || 1, out = [];
    let e = H.length; { let lo = 0, hi = H.length; while (lo < hi) { const m = (lo + hi) >> 1; if (H[m].t + 3600000 <= T) lo = m + 1; else hi = m; } e = lo; }
    for (const side of [1, -1]) { const P = (side > 0 ? LIQP.hi : LIQP.lo).filter(x => x.kn <= T && x.kn >= T - 30 * 86400000);
      for (const x of P) { let ok = true; for (let q = x.k + 1; q < e; q++) if (side > 0 ? H[q].h > x.p : H[q].l < x.p) { ok = false; break; } if (!ok) continue;
        if (mode === 1) out.push({ p: x.p, s: side, why: side > 0 ? "likviditás: érintetlen swing-csúcs" : "likviditás: érintetlen swing-alj" });
        else if (mode === 2) { if (P.some(y => y !== x && Math.abs(y.k - x.k) >= 3 && Math.abs(y.p - x.p) <= 0.0015 * x.p)) out.push({ p: x.p, s: side, why: side > 0 ? "likviditás: egyenlő csúcsok" : "likviditás: egyenlő aljak" }); }
        else for (const lev of [25, 50, 100]) { const lp = x.p * (1 + side * 0.9 / lev); let ok2 = true; for (let q = x.k + 1; q < e; q++) if (side > 0 ? H[q].h > lp : H[q].l < lp) { ok2 = false; break; }
          if (ok2) out.push({ p: lp, s: side, why: `likvidációs szint ${lev}× (becsült)` }); } } }
    return out.filter(x => x.s === d); }
  var VSR;
  function vsrLvls(T) { if (!VSR) { const ms = V.vsrTf === "1h" ? 3600000 : V.vsrTf === "4h" ? 14400000 : 900000, B = agg(ms), N = 200, K = V.vsrK ?? 2.4;
      const nrm = a => { const o = new Array(a.length).fill(NaN); for (let i = N - 1; i < a.length; i++) { let m = 0; for (let q = i - N + 1; q <= i; q++) m += a[q]; m /= N;
        let v = 0; for (let q = i - N + 1; q <= i; q++) v += (a[q] - m) ** 2; o[i] = (a[i] - m) / (Math.sqrt(v / N) || Infinity); } return o; };
      const nb = nrm(B.map(x => x.c - x.o)), nv = nrm(B.map(x => x.c > x.o ? x.v : -x.v)); VSR = [];
      for (let i = 0; i < B.length; i++) if ((nb[i] > K && nv[i] > K) || (nb[i] < -K && nv[i] < -K)) VSR.push({ kn: B[i].t + ms, p: (B[i].o + B[i].c) / 2 }); }
    let lo = 0, hi = VSR.length; while (lo < hi) { const m = (lo + hi) >> 1; if (VSR[m].kn <= T) lo = m + 1; else hi = m; }
    return VSR.slice(Math.max(0, lo - (V.vsrN ?? 10)), lo).map(x => ({ p: x.p, why: `Volumatic S/R (${V.vsrTf || "15m"})` })); }
  function obSupport(T, d) { obEdges(T, d); const out = []; for (const { o, ms, nm } of OBE) { const kn = o.known + ms; if (kn > T) continue; const fl = o.flip ? o.flip.t + ms : Infinity, dd = o.dead != null ? o.dead + ms : Infinity; if (dd <= T) continue;
      const sup = fl <= T ? o.dir < 0 : o.dir > 0; if (d > 0 && sup) out.push({ p: o.top, nm }); if (d < 0 && !sup) out.push({ p: o.bot, nm }); } return out; }
  // V.gapSnap (2026-12-11, Zsófi: „breaker block / FVG a stratégiában”; JAVÍTVA: eredetileg V.gapDca néven – az a név a „Gapzárás DCA” élő kapcsolója, ütközött): a DCA1-igazításnál a nyitott, támasz-oldali rések széle is jelölt
  //  (long: bikás rés teteje, short: medvés rés alja) a V.gapDca idősíkjain – az OB-törzs mellé
  function obSnap(dir, e, p) { if (!V.obDca && !V.vsrDca && !V.liqDca) return null; const W = V.obDcaW ?? 3, c = (V.obDca ? obSupport(tNow, dir) : []).concat(V.gapSnap ? gapEdges(tNow, -dir, V.gapSnap === 1 ? "15m,1h" : V.gapSnap).map(g => ({ p: g.p, nm: g.why })) : [], V.vsrDca ? vsrLvls(tNow).map(x => ({ p: x.p, nm: x.why })) : [], V.liqDca ? liqLvls(tNow, -dir).map(x => ({ p: x.p * (1 - dir * (V.liqTul ?? 0.003)) - dir * 2 * tick, nm: x.why })) : []).filter(x => dir * (e - x.p) >= 0.03 * e && Math.abs(x.p - p) <= W).sort((x, y) => Math.abs(x.p - p) - Math.abs(y.p - p))[0];
    return c ? { p: c.p + dir * 2 * tick, why: /^likvid/.test(c.nm) ? `${c.nm} – túl` : /^Volumatic/.test(c.nm) ? `${c.nm} ${dir > 0 ? "fölött" : "alatt"}` : `OB-törzs ${c.nm} ${dir > 0 ? "teteje" : "alja"} fölött/alatt` } : null; }
  function dynLegs(dir, legs) { const e = legs[0].p, rel = dir > 0 ? (V.dlL || [0.10, 0.374, 0.535]) : (V.dlS || [0.10, 0.45, 0.77]);
    let P = rel.map(r => e * (1 - dir * r));
    if (V.dlAbs) { const fx = (dir > 0 ? (V.dlAbsL || [56.6, 38.8, 28.8]) : (V.dlAbsS || [90, 110, 150])).filter(x => dir * (e - x) >= 0.03 * e).sort((x, y) => dir * (y - x));
      if (fx.length) { const near = e - dir * (V.dlStep ?? 10), d1 = dir > 0 ? Math.max(near, fx[0]) : Math.min(near, fx[0]); const rest = fx.filter(x => dir * (d1 - x) > 0.02 * e);
        P = [d1, ...rest, ...P.filter(x => dir * ((rest.length ? rest[rest.length - 1] : d1) - x) > 0.02 * e)].slice(0, 3); } }
    const F = V.dlF ?? 0.5, q1 = (1 - F) / F, c2 = 1 + q1, U = legs[0].units || 1;
    legs.length = 1;
    const sn = obSnap(dir, e, P[0]); if (sn) P[0] = sn.p;
    // kísérlet V.gapDcaD (Zsófi, 2026-12-18 – „Mérd meg.”: a napi rések és a spring mint DCA-szint): a DCA2 és a DCA3 a DCA1 alatti (short: fölötti)
    //  legközelebbi NYITOTT napi rés szélére kerül (long: bikás rés teteje + 2 tick), egymástól és a DCA1-től legalább 3 %-ra, legfeljebb a fix DCA3
    //  mélységéig; ha nincs ilyen rés, marad a fix szint. A méretek nem változnak.
    let gw = null; if (V.gapDcaD) { const G = [...new Set(gapEdges(tNow, -dir, "1D").map(g => +g.p.toFixed(3)))].map(p => p + dir * 2 * tick).sort((x, y) => dir * (y - x)), lim = P[2]; let prev = P[0]; const out = [];
      for (const g of G) { if (out.length >= 2) break; if (dir * (prev - g) >= 0.03 * prev && dir * (g - lim) >= -1e-9) { out.push(g); prev = g; } }
      if (out[0] != null) { P[1] = out[0]; gw = 1; } if (out[1] != null) { P[2] = out[1]; gw = 2; } else if (out[0] != null && dir * (P[1] - P[2]) < 0.03 * P[1]) P[2] = P[1] * (1 - dir * 0.03); }
    legs.push({ p: P[0], why: sn ? `DCA1 (${sn.why})` : "DCA1 (gyors szabadulás – az átlag a belépő és a DCA1 közé)", units: U * q1 }, { p: P[1], why: gw ? "DCA2 (napi rés)" : "DCA2 (mély, fix szint)", units: U * c2 }, { p: P[2], why: gw === 2 ? "DCA3 (napi rés)" : "DCA3 (legmélyebb, fix szint)", units: U * 2 * c2 }); }
  // V.patGap (Zsófi, 2026-12-07 – „dca shortot is lehet betenni, ha a minták és a jelek indokolják (a trendvonaláttörés is az, és a felt
  //  a 15m piros rés állította meg) … az nem lehetett diszkont szint, az egy kisebb timeframe prémiumja volt”): a 15m/1h minta-indikátor
  //  (Minták v2) lefelé/felfelé törő vonalas mintája (ék, háromszög, csatorna, zászló, fej-váll) belépő, ha (1) előtte 6 órán belül az
  //  ár egy nyitott, ellentétes színű 1h rést érintett és ott megállt (short: piros rés fölötte; long: zöld alatta), és (2) a belépő a
  //  minta idősíkján a BigBeluga Premium & Discount (struct2.premiumDiscount, „sr”: az utolsó 50 gyertya, egyensúly a közép) szerint a jó
//  félben van – Zsófi: „ott a belugás diszkont és prémiumszűrő a kódban” (short prémiumban, long diszkontban). Fél méret,
  //  sekély DCA (belépő, a minta érvénytelenítési szintje, +4 %, +8 %), cél a minta mért célja (rés elé igazítva), haszonkulccsal.
  var PGS = null, PGI = 0;
  var PG4 = {};
  function patGapStep(i, b) { const T = b.t + 300000; if (T % 900000 !== 0 || halted || V.noSB || sbDead) return;
    if (!PGS) { PGI = 0; PGS = []; /* 2026-12-08 javítás: a „var PGI = 0” sor csak a szimuláció UTÁN fut le – addig PGI undefined volt, ezért a minta-belépő sosem nyílt */ for (const [ms, sec, W] of [[900000, 900, 50], [3600000, 3600, 50]]) { const B = agg(ms), r = patterns2(B, sec, 1e9);
        for (const x of r.sig) { if (!/ék|háromszög|csatorna|zászló|fej-váll/.test(x.name) || x.belepo === "visszateszt") continue; const k = B.findIndex(y => y.t === x.t); if (k < W) continue;
          let H = -Infinity, L = Infinity; for (let q = k - W; q <= k; q++) { H = Math.max(H, B[q].h); L = Math.min(L, B[q].l); }
          let ext = x.dir < 0 ? -Infinity : Infinity; for (let q = Math.max(0, k - Math.round(21600 / sec)); q <= k; q++) ext = x.dir < 0 ? Math.max(ext, B[q].h) : Math.min(ext, B[q].l);
          PGS.push({ t: x.t + ms, dir: x.dir, e: x.entry, stop: x.stop, tgt: x.target, name: `${sec === 900 ? "15m" : "1h"} ${x.name}`, H, L, ext, from: x.t - 21600000 }); } }
      PGS.sort((a, c) => a.t - c.t); }
    while (PGI < PGS.length && PGS[PGI].t < T) PGI++;
    for (let z = PGI; z < PGS.length && PGS[z].t === T; z++) { const x = PGS[z], d = x.dir, e = b.c, rg = x.H - x.L; if (!(rg > 0)) continue;
      if (d < 0 ? (e - x.L) / rg < 0.5 : (x.H - e) / rg < 0.5) continue;           // BigBeluga P&D (sr, 50 gyertya) a minta idősíkján
      const gp = etapGaps().filter(g => g.from <= x.from + 21600000 && g.to > x.from && (d < 0 ? g.lo <= x.ext && g.hi >= x.ext * 0.997 : g.hi >= x.ext && g.lo <= x.ext * 1.003));
      if (!gp.length) continue;                                                      // nem rés állította meg
      let tp = x.tgt; const MIN = V.etapMin ?? 0.015; if (d * (tp - e) / e < MIN) continue;
      // kísérlet V.pgLowX (Zsófi, 2026-12-13 – „a mostani jelkombónál nyílt short nem volt jó helyen (alsó)” … „a tömegelésben igazad van”): ha a belépő a 4h
      //  utolsó 50 gyertyájának rossz felében van (short: alsó, long: felső), a méret × V.pgLowX
      let pgF = V.pgX ?? 0.5; if (V.pgLowX != null) { PG4 = PG4 || {}; if (!PG4.B) { PG4.B = agg(14400000); }
        let lo3 = 0, hi3 = PG4.B.length - 1, k4 = -1; while (lo3 <= hi3) { const m = (lo3 + hi3) >> 1; if (PG4.B[m].t + 14400000 <= T) { k4 = m; lo3 = m + 1; } else hi3 = m - 1; }
        if (k4 >= 50) { let H4 = -Infinity, L4 = Infinity; for (let q = k4 - 49; q <= k4; q++) { H4 = Math.max(H4, PG4.B[q].h); L4 = Math.min(L4, PG4.B[q].l); }
          const ps = H4 > L4 ? (e - L4) / (H4 - L4) : 0.5; if (d < 0 ? ps < 0.5 : ps > 0.5) { if (!V.pgLowX) continue; pgF *= V.pgLowX; } } }
      // kísérlet V.pgMin / V.pgAtD2 (Zsófi, 2026-12-15 – „a második grid akkor nyisson, ha 4 százalék a táv minimum, illetve az első második dcajával egy áron”):
      //  ha már fut azonos irányú „Minta + rés” kör, új csak akkor nyílik, ha a belépő legalább V.pgMin aránnyal jobb a legközelebbi futó kör belépőjénél,
      //  illetve (V.pgAtD2) ha az ár elérte a futó kör DCA2-jének szintjét
      if (V.pgMin != null || V.pgAtD2) { const run = trades.filter(q => q.state === "aktív" && q.dir === d && /^Minta \+ rés/.test(q.window || "") && q.filled > 0);
        if (run.length && !run.every(q => (V.pgMin == null || d * (q.fills[0].p - e) >= V.pgMin * q.fills[0].p) && (!V.pgAtD2 || (q.legs[2] && d * (q.legs[2].p - e) >= 0)))) continue; }
      const t = openRk(d, b, e, null, pgF, d > 0 ? "Minta + rés long" : "Minta + rés short", `${x.name} – a mozgást egy rés állította meg (${f3(gp[0].lo)}–${f3(gp[0].hi)})`, atr[i], TAKER_, curLines);
      if (!t) continue; const S = d > 0 ? Math.min(x.stop, e * 0.99) : Math.max(x.stop, e * 1.01);
      t.legs = [{ p: e, why: "minta + rés belépő", units: 1 }, { p: S, why: "DCA1 (a minta érvénytelenítési szintje)", units: 1 }, { p: S * (1 - d * 0.04), why: "DCA2 (+4 %)", units: 2 }, { p: S * (1 - d * 0.08), why: "DCA3 (+8 %)", units: 4 }];
      { const cu = crashCapUnit(t.sub, d, t.legs, e, sizeEq(t.sub, b.t)); if (isFinite(cu)) t.unit = Math.max(0, Math.min(t.unit, Math.floor(cu * 10) / 10)); }
      if (V.swg && t.unit > 0) swgAdj(t, b);
      if (t.mr) { t.legs = t.mrLegs; t.unit = t.mrUnit; t.mrPatStop = S; }
      if (t.anc) { t.legs = t.ancLegs; t.unit = t.ancUnit; }   // a mobil rács köre már az openRk-ban megkapta a lábait és a méretét (a belépő is töltött) – a minta + rés létrája nem írja felül   // a minta + rés köre a saját lábait az openRk UTÁN kapja – a swing-változat itt is érvényes
      t.fixTp = true; setTp(t, tp, `a minta mért célja (${x.name})`, b); } }
  // V.rtUnload (Zsófi, 2026-12-07 – „bele kell számolni, hogy az ár vissza fogja tesztelni eséskor is a kulcstámasz és ellenállás szinteket”):
  //  visszateszt-tehermentesítés. Kulcsszintek: VPOC (1h, 100), leggyakoribb ár (1h, 200), RBME/POI, a nyitott 1h rések szélei, a korrekciók
  //  kanóca (a 72 órás szélső), és Zsófi fix szintjei. Ha egy mínuszos long alatt az ár egy kulcsszintet 72 órán belül letört, majd alulról
  //  visszateszteli (az 1h gyertya eléri, de alatta zár), a legrosszabb long V.rtUnload-részét (0,5) ott zárja – nem lent az aljon. Tükrözve.
  var RTP = null, RTU = null;
  function rtStep(i, b) { const T = b.t + 300000; if (T % 3600000 !== 0 || halted) return; const F = fltPrep(), k = F.idx.get(T); if (k == null || k < 250) return; const H = F.H, x = H[k - 1], c = x.c;
    if (!RTU) RTU = new Set(); if (!RTP) { try { RTP = poiEvents(H, 3600, nyClock(H)); } catch { RTP = []; } }
    const W = H.slice(k - 200, k), vp = volumeProfile(W.slice(-100), tick), lv = [vp && vp.poc, mostTouched(W, 200), ...RTP.filter(p => p.active <= T && p.hitT >= T - 3600000 && p.active > T - 30 * 86400000).map(p => p.lvl),
      ...etapGaps().filter(g => g.from <= T && T < g.to).flatMap(g => [g.lo, g.hi]), ...(V.dlAbs ? [...(V.dlAbsL || [56.6, 38.8, 28.8]), ...(V.dlAbsS || [90, 110, 150])] : [])].filter(v => v > 0);
    for (const d of [1, -1]) { const op = trades.filter(t => !t.ext && t.dir === d && t.state === "aktív" && t.open > 0 && d * (t.avg - c) > 0); if (!op.length) continue;
      let hx = d > 0 ? -Infinity : Infinity; for (let q = k - 72; q < k - 1; q++) hx = d > 0 ? Math.max(hx, H[q].h) : Math.min(hx, H[q].l); lv.push(hx * (d > 0 ? 0.98 : 1.02));
      for (const L of lv) { if (d > 0 ? !(L > c && x.h >= L * 0.997 && c < L) : !(L < c && x.l <= L * 1.003 && c > L)) continue;
        let broke = false; for (let q = k - 72; q < k - 1; q++) if (d > 0 ? H[q].c > L : H[q].c < L) { broke = true; break; } if (!broke) continue;
        const w = op.filter(t => d * (t.avg - L) > 0 && !RTU.has(t.id + ":" + Math.round(L * 100))).reduce((a2, t) => !a2 || d * (t.avg - a2.avg) > 0 ? t : a2, null); if (!w) continue;
        RTU.add(w.id + ":" + Math.round(L * 100)); closePart(w, w.open * (V.rtUnload ?? 0.5), Math.min(x.h, L) * (d > 0 ? 1 : 1) - d * 2 * tick, b, `visszateszt-tehermentesítés a ${f3(L)} kulcsszintnél`, TAKER_); break; } } }
  // V.etap (Zsófi, 2026-12-07 – etapkereskedés: a mozgást szakaszokban kereskedjük): minden impulzusláb (1h, A → B, legalább V.etapLeg
  //  = 6 %) után a korrekcióban (ABC / mini reakk) előre kitett létra: belépő a láb közepén (50 %), DCA 0,618-nál és 0,786-nál (1-1-2),
  //  és az A söprésénél (Spring, 1-1-2-4), mindegyik egy nyitott rés széle fölé igazítva (long: a rés teteje fölé; short: az alja alá). Cél a tervezett közeli: a láb csúcsa (B),
  //  a rés szabály szerint elé igazítva (long: a rés alja alá). Haszonkulcs: a cél legalább V.etapMin (1,5 %) a belépőtől, különben nincs
  //  etap. Az élő minták (Szerkezetek 4h/1D): ellenirányú, ≥ 3 %-os céllal, ha az összesítés is arra mutat → nincs etap; azonos irányú cél a B-n túl (legfeljebb B + láb)
  //  → az a cél. Short csak a 60 napos tartomány felső felében (diszkontban nincs új short). Érvénytelen, ha az ár A-n túl zár.
  var ETG = null, ETK = null;
  function etapGaps() { if (ETG) return ETG; const B = fltPrep().H, AA = atrG(B), ev = [], out = [];
    const G = computeGaps(B, 3600, AA, { ...GAP_DEFAULTS, max: 1e9 }, ev), end = new Map(); for (const e of ev) if (e.k === "close") end.set(e.g, B[e.i].t + 3600000);
    const all = new Set([...G, ...ev.map(e => e.g)]); for (const g of all) out.push({ lo: g.bot, hi: g.top, from: B[g.i].t + 3600000, to: end.get(g) ?? Infinity });
    ETG = out; return out; }
  function etapStep(i, b) { const T = b.t + 300000; if (T % 3600000 !== 0 || halted || V.noSB || sbDead) return; const F = fltPrep(), k = F.idx.get(T); if (k == null || k < 300) return; const H = F.H;
    const LEG = V.etapLeg ?? 0.06, MIN = V.etapMin ?? 0.015, gp = etapGaps().filter(g => g.from <= T && T < g.to), px = H[k - 1].c, R = rng60(T);
    for (const d of [1, -1]) {
      // a láb: B = a szélső pont az utolsó 48 órában (legalább 3 gyertyája lezárva), A = az ellentétes szélső a B előtti 96 órában
      let iB = -1; for (let q = k - 4; q >= k - 48; q--) if (iB < 0 || (d > 0 ? H[q].h > H[iB].h : H[q].l < H[iB].l)) iB = q;
      const DG = globalThis.__etapDiag = globalThis.__etapDiag || {}; const dg = k2 => DG[k2] = (DG[k2] || 0) + 1;
      if (iB < 0) continue; const Bp = d > 0 ? H[iB].h : H[iB].l; let ok = true; for (let q = iB + 1; q < k; q++) if (d > 0 ? H[q].h > Bp : H[q].l < Bp) { ok = false; break; } if (!ok) continue;
      let iA = iB; for (let q = iB; q >= Math.max(0, iB - 96); q--) if (d > 0 ? H[q].l < H[iA].l : H[q].h > H[iA].h) iA = q;
      const Ap = d > 0 ? H[iA].l : H[iA].h, L = Math.abs(Bp - Ap); if (L / Ap < LEG) { dg('rövid láb'); continue; }
      if (!ETK) ETK = new Map(); const key = d + ":" + H[iB].t, old = ETK.get(d);
      // érvénytelen: az ár az A-n túl zárt → a várakozó létra törlődik
      if (d * (px - Ap) <= 0) { if (old && old.t.state === "vár") { old.t.state = "lejárt"; old.t.closeT = b.t; } continue; }
      if (old && old.key === key) continue;
      if (d < 0 && R && (px - R.L) / (R.H - R.L) < 0.5) { dg('short diszkontban'); continue; }
      const snap = lv => { const c = gp.map(g => d > 0 ? g.hi : g.lo).filter(x => d * (lv - x) >= 0 && Math.abs(lv - x) / lv <= 0.004).sort((x, y) => d * (y - x))[0]; return c != null ? c + d * 3 * tick : lv; };
      const E = snap(Bp - d * 0.5 * L), D1 = snap(Bp - d * 0.618 * L), D2 = snap(Bp - d * 0.786 * L);
      if (d * (px - E) <= 0) { dg('a belépő az ár másik oldalán'); continue; }                  // a belépő már az ár másik oldalán: nem limit
      // a tervezett közeli cél: B, a rés elé igazítva; élő minták
      let tp = Bp, why = "a láb csúcsa (B)";
      const hy = szNow ? szNow.hyps.filter(h => (h.tf === "4h" || h.tf === "1D") && (h.state === "alakul" || h.state === "kitört")) : [];
      if (szNow && szNow.sum && szNow.sum.dir === -d && hy.some(h => h.dir === -d && d * (E - h.target) / E >= 0.03)) { dg('ellenirányú élő minták (az összesítés is)'); continue; }
      const same = hy.filter(h => h.dir === d && d * (h.target - Bp) > 0 && d * (h.target - Bp) <= L).sort((x, y) => d * (x.target - y.target))[0];
      if (same) { tp = same.target; why = `élő ${same.tf} ${same.name} célja`; }
      const gb = gp.map(g => d > 0 ? g.lo : g.hi).filter(x => d * (x - E) > 0 && d * (tp - x) >= 0).sort((x, y) => d * (x - y))[0];
      if (gb != null && d * (gb - E) / E >= MIN) { tp = gb - d * 2 * tick; why += " (a rés elé)"; }
      if (d * (tp - E) / E < MIN) { dg('nincs haszonkulcs'); continue; }             // nincs meg a haszonkulcs
      if (old && old.t.state === "vár") { old.t.state = "lejárt"; old.t.closeT = b.t; }
      const t = openRk(d, b, E, null, V.etapX ?? 1, d > 0 ? "Etap long" : "Etap short", `etap: láb ${f3(Ap)} → ${f3(Bp)} (${(100 * L / Ap).toFixed(1)} %), belépő a közép, cél ${f3(tp)}`, atr[i], "LIMIT", curLines);
      if (!t) { dg('openRk elutasította'); continue; } dg('létra kitéve');
      t.legs = [{ p: E, why: "etap belépő (a láb közepe)", units: 1 }, { p: D1, why: "etap DCA1 (0,618)", units: 1 }, { p: D2, why: "etap DCA2 (0,786)", units: 2 }, { p: Ap - d * 0.002 * Ap, why: "etap DCA3 (az A söprése – Spring)", units: 4 }];
      { const cu = crashCapUnit(t.sub, d, t.legs, E, sizeEq(t.sub, b.t)); if (isFinite(cu)) t.unit = Math.max(0, Math.min(t.unit, Math.floor(cu * 10) / 10)); }   // 2026-12-07 javítás: a méret a saját (sekély) létrájával is férjen bele a krach-próbába
      if (!(t.unit > 0)) { t.state = "lejárt"; t.closeT = b.t; continue; }
      t.limExp = b.t + (V.etapH ?? 72) * 3600000; t.etap = true; t.fixTp = true; setTp(t, tp, `etap: ${why}`, b); ETK.set(d, { key, t });
    } }
  function liqLimStep(i, b) { const T = b.t + 300000; if (T % 3600000 !== 0 || halted || V.noSB || sbDead) return; const F = fltPrep(), k = F.idx.get(T); if (k == null || k < 650) return; const H = F.H;
    if (!LSW) lswStep(i, b);   // a zseb-előkészítés (LSW) egyszeri
    if (!LSW) return; const a = LSW.a[k - 1], NN = V.liqLimN ?? 2, px = b.c;
    for (const dir of (V.liqLim === "long" ? [1] : [1, -1])) {
      for (const t of trades) if (t.liqLim && t.dir === dir && t.state === "vár") { t.state = "lejárt"; t.closeT = b.t; }
      const idx = dir > 0 ? LSW.lo : LSW.hi, out = [];
      for (const q of idx) { if (q < k - 600 || q > k - 6) continue; const p = dir > 0 ? H[q].l : H[q].h, g = out.find(o => Math.abs(o.p - p) <= 0.15 * a);
        if (g) { g.n++; g.p = dir > 0 ? Math.min(g.p, p) : Math.max(g.p, p); g.last = q; } else out.push({ p, n: 1, last: q }); }
      const ok = out.filter(g => { if (g.n < NN) return false; const dd = dir * (px - g.p) / px; if (dd < 0.02 || dd > 0.08) return false;
        for (let z = g.last + 1; z <= k; z++) if (dir > 0 ? H[z].l < g.p - 0.05 * a : H[z].h > g.p + 0.05 * a) return false; return true; }).sort((x, y) => y.n - x.n || dir * (y.p - x.p));
      const g = ok[0]; if (!g) continue; const e = g.p * (1 + dir * (V.liqLimOff ?? 0.002));
      // V.liqLimGate: csak bikás (shortnál medvés) nagyobb képben – a szerkezet-összesítés egyetért, vagy reakkumuláció (redisztribúció)
      //  van az értelmezések között; V.liqLimTf: kiegészítésként az idősíkok (1h / 4h / 1D) közül legalább kettőn az ár az EMA20 fölött (alatt)
      if (V.liqLimGate) { const sm = szNow && szNow.sum, rk = szNow && szNow.hyps.some(h => h.dir === dir && /Reakkumuláció|Redisztribúció/.test(h.name)); if (!((sm && sm.dir === dir) || rk)) continue; }
      if (V.liqLimTf) { const em = (arr, n) => { let e2 = null; const a2 = 2 / (n + 1); for (const x of arr) e2 = e2 == null ? x.c : e2 + a2 * (x.c - e2); return e2; };
        const H4 = (cfg.bars4h || []).filter(x => x.t + 14400000 <= T), D1 = []; for (const x of H4) { const kk = x.t - x.t % 86400000; if (!D1.length || D1[D1.length - 1].t !== kk) D1.push({ t: kk, c: x.c }); else D1[D1.length - 1].c = x.c; }
        const green = [H.slice(Math.max(0, k - 200), k), H4.slice(-200), D1.slice(-200)].filter(a2 => a2.length > 20 && dir * (px - em(a2, 20)) > 0).length; if (green < 2) continue; }
      const r = openRk(dir, b, e, null, V.liqLimX ?? 0.5, dir > 0 ? "Likviditás-limit long" : "Likviditás-limit short", `előre kitett limit ${f3(e)} – ${g.n}× ${dir > 0 ? "egyenlő alj" : "egyenlő csúcs"} ${f3(g.p)} fölött`, atr[i], "LIMIT", curLines);
      if (r) setTp(r, e * (1 + dir * (V.liqLimTp ?? 0.03)), `likviditás-limit: +${Math.round((V.liqLimTp ?? 0.03) * 100)} %`, b); } }
  // kísérlet (V.mag; Zsófi, 2026-12-03 – „a reversal kereskedések oda vissza szoktak menni”): a reverse kör célja az első „mágnes”
  // a nyitás irányában, legalább 0,5 %-ra: V.mag tartalmazza, mely forrásokat nézzük – "R" nyitott 1h rések (≥ 0,2 ATR, a Rések réteg
  // szerint), "K" kerek (lélektani) árak (V.magStep, alapból 5 $), "F" az utolsó 5 nap 4h swingjének fib szintjei (0,382–0,786),
  // "V" 1h VPOC (100 gyertya), "L" kisöpöretlen EQH/EQL likviditás (1h). A TP 0,1 ATR-rel a szint előtt.
  function magnets(T, d, e, a) { const src = V.mag || "", out = [];
    if (!MAGH) { MAGH = agg(3600000); MAGHi = new Map(MAGH.map((x, k) => [x.t + 3600000, k])); if (src.includes("R")) { const AA = atrG(MAGH), ev = [], open = computeGaps(MAGH, 3600, AA, { ...GAP_DEFAULTS, max: 1e9 }, ev);
        MAGG = []; for (const x of ev) if (x.k === "close") MAGG.push({ g: x.g, t1: MAGH[x.i].t }); for (const g of open) MAGG.push({ g, t1: Infinity }); MAGG = MAGG.filter(z => (z.g.top - z.g.bot) >= 0.2 * (AA[z.g.i] || 0)); } }
    const k = MAGHi.get(T - T % 3600000); if (k == null || k < 120) return null;
    if (src.includes("R")) for (const z of MAGG) { if (MAGH[z.g.i].t + 3600000 > T || z.t1 <= T) continue; out.push({ p: d > 0 ? z.g.bot : z.g.top, why: "rés" }); }
    if (src.includes("K")) { const st = V.magStep || 5; out.push({ p: d > 0 ? Math.ceil(e / st) * st : Math.floor(e / st) * st, why: "kerek ár" }); out.push({ p: d > 0 ? Math.ceil(e / st) * st + st : Math.floor(e / st) * st - st, why: "kerek ár" }); }
    if (src.includes("F")) { let hi = -Infinity, lo = Infinity; for (let q = k - 119; q <= k; q++) { hi = Math.max(hi, MAGH[q].h); lo = Math.min(lo, MAGH[q].l); }
      for (const f of [0.382, 0.5, 0.618, 0.786]) out.push({ p: d < 0 ? hi - f * (hi - lo) : lo + f * (hi - lo), why: `fib ${f}` }); }
    if (src.includes("V")) { const v = volumeProfile(MAGH.slice(k - 99, k + 1), tick); if (v && v.poc) out.push({ p: v.poc, why: "VPOC 1h" }); }
    if (src.includes("L")) for (const g of liquidityPools(MAGH.slice(Math.max(0, k - 599), k + 1), 5, 600)) out.push({ p: g.p, why: g.hi ? "EQH" : "EQL" });
    const ok = out.filter(x => d * (x.p - e) >= Math.max(0.005 * e, e * (MAKER + TAKER_) * 2 + 0.1 * a)).sort((x, y) => d * (x.p - y.p));
    return ok[0] ? { p: ok[0].p - d * 0.1 * a, why: `mágnes: ${ok[0].why} ${f3(ok[0].p)}` } : null; }
  // reverse nyitása + (V.revPart) részleges TP a likviditásnál: a szülő kör szélső pontja (long után az alja) – a maradék pozitív stoppal fut
  function revOpen(t, b, frac, window, why) { if (t.hegy) return null;   // (2026-12-18) a külön hegy-körből nem indul fordított kör
    const nd = -t.dir, T = b.t + 300000;
    // V.revGuard: a reverse is ugyanazokon a biztonsági szűrőkön megy át, mint a rendes RSI-KDJ belépő (EMA20-őr shortnál, Wyckoff-fázis)
    if (V.revGuard) { if (cfg.dailyAt && (nd < 0 || V.revGuard === "sym")) { const z = cfg.dailyAt(T); if (z && (nd < 0 ? z.c > z.e20 : z.c < z.e20)) return null; }   // "sym": a long is tiltva, ha a napi zárás az EMA20 alatt van
      const { wy, wt } = wyType(T, "rev"); if (nd < 0 ? /akkumul/i.test(wt) : /disztrib/i.test(wt)) return null; }
    const r = openRk(nd, b, b.c, t.sub, frac, window, why, t.atr, TAKER_, curLines); if (!r) return null;
    if (V.mag) { const m = magnets(b.t + 300000, nd, b.c, t.atr || 0); if (m) { setTp(r, m.p, m.why, b); r.magTp = true; } }
    const liq = t.dir > 0 ? t.xLo : t.xHi; if (V.revPart && liq != null && t.dir * (b.c - liq) >= 0.005 * b.c) { r.ptp = { p: liq - nd * 2 * tick, share: V.revPart }; wlog(r, `${side(nd)} részleges TP a likviditásnál: ${f3(r.ptp.p)} (${Math.round(V.revPart * 100)} %)`); }
    return r; }
  function kdjOpp(d, T) { const k = i15.get(Math.floor(T / 900000) * 900000 - 900000); if (k == null) return false; return d > 0 ? r15[k] > 70 && J15[k] > 85 : r15[k] < 30 && J15[k] < 15; }
  function rkScope(t) { return t.rk && !t.bigH && !t.trF && !(t.d1 && V.d1Hold) && !(t.cupS && V.cupHold) && (!V.rkOnlyKdj || t.window === "RSI-KDJ + alakzat" || t.window === "Reverse (KDJ-forduló)"); }
  function hegySize(dir, e, T, sub) {
    const legs = [{ p: e, why: "entry (piaci, a 15m záráskor)", units: U0 }];
    for (let q = 1; q < 3; q++) { const prev = legs[q - 1].p; legs.push({ p: prev - dir * stepD(prev, 4), why: DP ? `DCA${q} (${Math.round(DP * 1000) / 10} %)` : `DCA${q} (4 $)`, units: LU[q] }); }
    const lz = legs[legs.length - 1].p, worst = lz - dir * stepD(lz, 4), wl = legs.reduce((x, l) => x + l.units * dir * (l.p - worst), 0), eq2 = sizeEq(sub, T);
    const cap = 10 * eq2 / legs.reduce((x, l) => x + l.units * l.p, 0), uFull = Math.min((RISK ?? 0.25) * eq2 / wl, cap);
    HEGYCC = true; let unit; try { unit = Math.floor(Math.min(uFull, crashCapUnit(sub, dir, legs, e, eq2)) * (V.hegyX ?? 1) * 10) / 10; } finally { HEGYCC = false; }   // a végső méret × V.hegyX
    if (!(unit > 0)) return { fail: true, rot }; return { sub, legs, unit, boost: 1, rot }; }
  // a kör számlája, lábai és mérete (mellékhatás nélkül – a rot-ot a hívó állítja); a V.hegyRk gyors ága ugyanezt számolja előre (hegyPrep)
  function rkSize(dir, e, T, hz) {
    // (2026-12-18, Zsófi: „Egytized. És plusz kör. Ez nem szól bele a maradék körökbe. Teljesen külön kereskedés.”) a hegy-kör: nincs helykorlát,
    //  nem lépteti a számla-forgást, a mérete × V.hegyX; a többi kör helyét és krach-keretét nem foglalja (liveSub, crashCapUnit)
    if (hz) { const sub = cfg.sbAccs[rot % cfg.sbAccs.length]; return hegySize(dir, e, T, sub); }
    let sub = null, rot2 = rot; for (let z = 0; z < cfg.sbAccs.length; z++) { const a2 = cfg.sbAccs[(rot + z) % cfg.sbAccs.length]; if (liveSub(a2, dir) < SLN) { sub = a2; rot2 = (rot + z + 1) % cfg.sbAccs.length; break; } }
    if (!sub) return null;
    const pool = [...(cfg.ob1dAt ? cfg.ob1dAt(T, dir) : []), ...(cfg.userLines ? cfg.userLines(T).map(x => x.p) : []), ...(V.vobDca ? vobAlive(T, dir).map(o => o.poc) : [])], legs = [{ p: e, why: "entry (piaci, a 15m záráskor)", units: U0 }];
    for (let q = 1; q < (hz ? 3 : 4); q++) { const prev = legs[q - 1].p, st = stepD(prev, 4), g = pool.filter(p => dir * (prev - p) >= st).sort((x, y) => dir * (y - x))[0];
      legs.push({ p: g ?? prev - dir * st, why: g != null ? `DCA${q} (1d order blokk / rajzolt vonal, ≥ 4 $)` : DP ? `DCA${q} (${Math.round(DP * 1000) / 10} %)` : `DCA${q} (4 $)`, units: LU[q] }); }
    if (V.dynL && !hz) dynLegs(dir, legs);   // V.hegyRk: a hegy-körnél 2 DCA 6 %-onként (Zsófi: „Egy plusz dca, vagy 2.”); máskor Zsófi mély, fix helyű létrája (2026-12-07)
    const lz = legs[legs.length - 1].p, worst = lz - dir * stepD(lz, 4), wl = legs.reduce((x, l) => x + l.units * dir * (l.p - worst), 0);
    const eq2 = sizeEq(sub, T), vd = cfg.vdAt ? cfg.vdAt(T) : 0, boost = vd === dir ? VDB : 1;
    const cap = 10 * eq2 / legs.reduce((x, l) => x + l.units * l.p, 0);          // teljes kitöltésnél se legyen több 10× áttétnél
    const uFull = Math.min((RISK ?? 0.25) * eq2 / wl * boost * fltSize(dir, T), cap), unit = Math.floor(Math.min(uFull, crashCapUnit(sub, dir, legs, e, eq2)) * 10) / 10; if (!(unit > 0) || unit < MINF * uFull) return { fail: true, rot: rot2 };   // a számla megvolt (a rot ugyanúgy lép, mint eddig), a méret kevés
    return { sub, legs, unit, boost, rot: rot2 };
  }
  // V.hegyRk gyors ág: a Tn-kor (a következő 15m záráskor) nyíló hegy-kör számlája és mérete – ugyanaz a számla-választás, láb-kiosztás és a
  //  töltéskori méretnagyítás (prep: erős támasznál × V.lgB), próbaként, mellékhatás nélkül; az árfüggő mérethez az e is visszajön
  function hegyPrepAt(bar, Tn) { const o = { T: Tn, used: [...HEGY] };
    for (const d of [1, -1]) o[d] = trades.some(t => t.hegy && t.dir === d && (t.state === "aktív" || t.state === "vár")) ? null : dryRun(() => { const Z = rkSize(d, bar.c, Tn, true); if (!Z || Z.fail) return null;
      const t = { id: ++id, acc: "SB", sub: Z.sub, rk: true, dir: d, legs: Z.legs.map(l => ({ ...l })), unit: Z.unit, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: Tn - 300000, day: Tn - 300000,
        window: "Hegy + RSI-KDJ", hegy: true, rajzNy: true, wkey: "hegyprep", fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [], why: "" };
      const r = prep(t, { ...bar, t: Tn - 300000 });
      return r ? { sub: r.sub, unit: r.unit, u0: r.legs[0].units || 1, e: bar.c, lgB: 1, L: null } : null; });   // a hegy-körnél nincs ×V.lgB
    return o; }
  // V.hegyRk (Zsófi, 2026-12-18: „a robot rsikdjt használhat a megerősítéshez” – „ha ez a kettő stimmel, akkor megnyithatja” – „Egytized. És plusz kör.
  //  Ez nem szól bele a maradék körökbe. Teljesen külön kereskedés.”): ha a 15m zárás egy rajzolt nyíl hegyzónájában (±0,5 %) van, és a nyíl az
  //  utolsó 4 órában ért ide, a nyíllal szemben az RSI-KDJ jel elég. KÜLÖN kör: nem foglal helyet, nem lépteti a számla-forgást, a többi kör
  //  krach-keretébe nem számít; irányonként egyszerre egy hegy-kör, nyilanként egy; mérete × V.hegyX; legfeljebb 2 DCA 6 %-onként
  function hegyStep(i, b, lines) {
    const T = b.t + 300000, k = i15.get(T - 900000); if (k == null || k < 30) return;
    for (const dir of [1, -1]) {
      if (!(dir > 0 ? r15[k] < 30 && J15[k] < 15 : r15[k] > 70 && J15[k] > 85)) continue;
      // (v5.09, Zsófi 2026-12-21 20:41–21:12: „Lehet, hogy a nyílhegynél is nézni kellene ezeket?” – „Igen”) a hegy-kör csak ELNYELŐ deltánál nyílik:
      //  a lezárt 15m delta a belépő irányába mutat (long: vételi, short: eladói). Mérés (99 nap order flow): szélső RSI-KDJ + a mozgás irányába mutató
      //  delta után a fordulós belépő 4–8 órán át rendre ellenünk ment (short: 8 eset, 24h-nál 25 % nyert; long: 51 eset, 8h −0,18 %), elnyelésnél jobb volt
      { if (typeof cfg.ofAt !== "function") continue; const o3 = [T - 900000, T - 600000, T - 300000].map(t => cfg.ofAt(t)); if (o3.some(x => !x)) continue;
        if (!(dir * o3.reduce((a2, x) => a2 + x.buy - x.sell, 0) > 0)) continue; }
      if (trades.some(t => t.hegy && t.dir === dir && (t.state === "aktív" || t.state === "vár"))) continue;
      const hz = cfg.arrowsZone(T).find(a => a.dir === -dir && !HEGY.has(a.id) && (dir < 0 ? b15[k].c >= a.tip * 0.995 : b15[k].c <= a.tip * 1.005)); if (!hz) continue;
      if (V.dirOnly && dir !== V.dirOnly) continue;
      const Z = rkSize(dir, b15[k].c, T, hz); if (!Z || Z.fail) continue;
      const { sub, legs, unit } = Z, e = b15[k].c;
      const t = { id: ++id, acc: "SB", sub, rk: true, dir, legs, unit, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: b.t, window: "Hegy + RSI-KDJ", hegy: true, rajzNy: true,
        wkey: "hg" + T + dir, fvg: null, target: null, L: null, atr: at15[k], fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [], noTp1: true,
        why: `15m RSI ${Math.round(r15[k])}, J ${Math.round(J15[k])} a rajzolt nyíl hegyénél (${f3(hz.tip)})` };
      const x0 = rkTp(dir, e, lines, T); setTp(t, x0.p, x0.why, b); wApply(t, b);
      trades.push(htfAdj(t, b)); logs.push({ key: t.wkey, idx: -2, t: b.t, fvg: null, placed: {}, miss: {}, log: [`Hegy + RSI-KDJ ${side(dir)} → ${sub} számla (${t.why}), belépő ${f3(e)}, TP ${f3(t.tp.p)} (${x0.why})`] });
      // a töltéskori ellenőrzések a shortzóna gyorsítótárát (SZ) is állítanák – a többi kör döntését ez ne befolyásolja
      HEGY.add(hz.id); { const sz0 = { ...SZ }; try { fill(t, 0, b, TAKER_); } finally { for (const q of Object.keys(SZ)) delete SZ[q]; Object.assign(SZ, sz0); } }
    } }
  function rkStep(i, b, lines) {
    if ((b.t + 300000) % 900000 !== 0 || halted || V.noSB || sbDead || (cfg.startT && b.t < cfg.startT)) return;
    if (V.hegyRk && cfg.arrowsZone) hegyStep(i, b, lines);
    const T = b.t + 300000, k = i15.get(T - 900000); if (k == null || k < 30) return;
    for (const dir of [1, -1]) {
      if (!(dir > 0 ? r15[k] < 30 && J15[k] < 15 : r15[k] > 70 && J15[k] > 85)) continue;
      const DB = globalThis.__dbg ? (w => globalThis.__dbg.push({ t: T, k: "rk", dir, w, r: Math.round(r15[k]), j: Math.round(J15[k]), p: b15[k].c })) : () => {};
      // V.hegyRk (Zsófi, 2026-12-18 – „a robot rsikdjt használhat a megerősítéshez” – „Elvileg, ha ez a kettő stimmel, akkor megnyithatja”):
      //  ha a 15m zárás egy rajzolt nyíl hegyzónájában (±0,5 %) van, és a nyíl az utolsó 4 órában ért ide, a nyíllal szemben az RSI-KDJ jel
      //  elég – a chartminta, az EMA20-őr, a nyíl- és Wyckoff-szűrő és a szűrő-vétó nem tiltja; nyilanként egy kör, legfeljebb 2 DCA
      const hz = null;   // (2026-12-18 15:12) a hegy-kör külön ágon nyílik (hegyStep) – a rendes RSI-KDJ kör ettől függetlenül, változatlanul dől el
      if (!hz) {
      const ch = cfg.chAt ? cfg.chAt(T) : []; if (!ch || !ch.includes(dir)) { DB("nincs egyirányú 1h chartminta"); continue; }
      if (dir < 0 && cfg.dailyAt && (V.sbGuard ?? cfg.sbGuard)) { const z = cfg.dailyAt(T); if (z && z.c > z.e20) { DB("EMA20-őr (napi zárás az EMA20 fölött)"); continue; } }
      if (cfg.arrowDir && cfg.arrowDir(T) === -dir) { DB("rajzolt nyíl ellen"); continue; }
      const { wy, wt } = wyType(T, "rsi");
      if (dir < 0 ? /akkumul/i.test(wt) : /disztrib/i.test(wt)) { DB("Wyckoff: " + wt); continue; }
      }
      DB("jel rendben (szlot/méret dönt)");
      if (V.dirOnly && dir !== V.dirOnly) return;
      if (!hz) { const v = fltVeto(dir, T); if (v) { (globalThis.__veto = globalThis.__veto || []).length < 5000 && globalThis.__veto.push({ t: b.t, dir, window: "RSI-KDJ", v }); continue; } }
      const Z = rkSize(dir, b15[k].c, T, hz); if (!Z) continue; rot = Z.rot; if (Z.fail) continue;
      const { sub, legs, unit, boost } = Z; const e = b15[k].c;
      const t = { id: ++id, acc: "SB", sub, rk: true, dir, legs, unit, filled: 0, qty: 0, cost: 0, avg: null, open: 0, state: "vár", from: b.t, day: b.t, window: hz ? "Hegy + RSI-KDJ" : "RSI-KDJ + alakzat", hegy: !!hz, rajzNy: !!hz,
        wkey: "rk" + T + dir, fvg: null, target: null, L: null, atr: at15[k], fills: [], exits: [], fees: 0, realized: 0, closeT: null, lastFill: -1, tpHit: [], shares: [1], tpLog: [], noTp1: true,
        why: hz ? `15m RSI ${Math.round(r15[k])}, J ${Math.round(J15[k])} a rajzolt nyíl hegyénél (${f3(hz.tip)})` : `15m RSI ${Math.round(r15[k])}, J ${Math.round(J15[k])}, 1h chartminta${boost > 1 ? `, egyirányú volumendivergencia → ×${VDB} méret` : ""}` };
      const x0 = rkTp(dir, e, lines, T); setTp(t, x0.p, x0.why, b); wApply(t, b);
      trades.push(htfAdj(t, b)); logs.push({ key: t.wkey, idx: -2, t: b.t, fvg: null, placed: {}, miss: {}, log: [`RSI-KDJ + alakzat ${side(dir)} → ${sub} számla (${t.why}), belépő ${f3(e)}, TP ${f3(t.tp.p)} (${x0.why})`] });
      if (hz) HEGY.add(hz.id); fill(t, 0, b, TAKER_);
    }
  }
  function d0(t, p) { return t.dir * (p - t.avg) > 0; }
  const last = bars[bars.length - 1];
  for (const t of trades) t.unreal = t.state === "aktív" ? t.dir * (last.c - t.avg) * t.open : 0;
  for (const w of logs) if (!w.fvg && w.idx >= 0) w.log.push("nem alakult ki FVG az ablakban");
  const windows = logs.map(w => ({ t: w.t, window: w.idx === -2 ? "RSI-KDJ + alakzat" : w.idx < 0 ? "Biztos: gapzárás 4h" : WNAME[w.idx], log: w.log }));
  // az extrém jel mostani állása (a Papír fül „Extrém izo” nézetéhez)
  const extNow = b15.length > 1 && b1h.length > 1 ? { r15: r15[b15.length - 2], r1h: r1h[b1h.length - 2], j15: J15[b15.length - 2], t15: b15[b15.length - 2].t } : null;
  // v4.2: számlánkénti tőke és a teljes kitöltéshez szükséges margin (10×) – ha nem fér bele, a Papír fül átpakolást javasol
  const subStat = {};
  if (S4) for (const a of [...cfg.sbAccs, cfg.safeAcc].filter(Boolean)) subStat[a] = statAt(a, last.c, Infinity);
  let fltNow = null; try { if (V.sigVb || V.sigRs || V.flt) { const T = last.t + 300000, k = fltPrep().idx.get(T - T % 3600000); const F = FLT; if (k != null) fltNow = { t: F.H[k].t, rs: F.rsZ[k], vb: F.vb[k], mtf: F.mtf[k] }; } } catch { }
  // V.hegyRk gyors ág (2026-12-18): a következő 15m záráskor nyíló hegy-kör számlája és mérete előre (a robot a zárás után ezzel nyit azonnal)
  const hegyPrep = (() => { const lb = bars[bars.length - 1]; if (!V.hegyRk || !lb || halted || V.noSB || sbDead) return null; const Tn = lb.t + 600000; if (Tn % 900000 !== 0) return null; if (cardOnly(Tn)) return null;
    return hegyPrepAt(lb, Tn); })();
  if (V.elem && cfg.cardNow) cardNowRun(cfg.cardNow); else if (V.elem && cfg.cardPrev) cardPreview(cfg.cardPrev);   // (v5.10) a most érkezett kártya: csak a robotnál, a megjelenített / kitett szintekhez
  RBT = Infinity; for (const t of trades) if (t.state === "aktív" && t.open > 0) t.ravgNow = t.card && !t.lanc && t.filled > 1 && t.lastFill === last.t ? t.avg : ravg(t); /* (2026-12-31) a DCA gyertyáján a tőzsdei átlag még a DCA előtti: enélkül a DCA utáni TP csak a következő zárásnál került ki */   // a robot TP-limitjéhez: csak a valódi átlaghoz képest nyereséges TP megy ki
  return { oneAcct: !!V.oneAcct, fltNow, pendLim: [...(NYH.out || []), ...CARDP], hegyPrep, hegyParna: HEGYP, hegyLog: V.hegyLog ? HPLOG : null, trades, events, last, windows, curve, start: START,   // start: a görbe (curve = realizált + lebegő EREDMÉNY) alapja – a tőke = start + curve
    halts, extNow, winTp, subStat, liqs: liqs || [], floorHits: floorHits || [], wdSum, wdLog, needLog, minEq, hstat, fundSum, ido: IDO ? idoSt : null, wob: CD ? WOB.map(o => ({ bull: o.bull, poc: +o.poc.toFixed(2), top: +o.top.toFixed(2), bot: +o.bot.toFixed(2), delta: Math.round(o.delta), from: new Date(o.from).toISOString().slice(0, 10), dead: o.dead === Infinity ? null : new Date(o.dead).toISOString().slice(0, 10) })) : null };
}
