// Közös motor: minden építőelemet egyszer számol ki a gyertyákból, és ebből rajzolja
// a bekapcsolt rétegeket. A rétegek csak rajzolnak – a számítás akkor is lefut, ha egy réteg ki van kapcsolva,
// mert a motor (célár, EGYEZÉS, narratíva) használja.
import { nyClock } from "./ny.js";
import { kzSessions, kzLayer, KZ_DEFAULTS } from "./kz.js";
import { milana, MILANA_DEFAULTS } from "../ind/milana.js";
import { atr, computeGaps, gapLayer, crtColors } from "./gaps.js";
import { vobLayer } from "./vob.js";
import { cmeLayer } from "./cmegap.js";
import { structsNow, structsLayer } from "./structs.js";
import { volumeProfile, vpArrowLayer, vpSzoLayer } from "./vp.js";
import { orderBlocks, liquidity, volumaticFvg, htfLevels } from "./struct.js";
import { oscillators } from "./osc.js";
import { gannEvents, gannTimeScore, gannDays, GANN_YEARS } from "./gann.js";
import { autoFib, gann, fibLayer, FIB_DEFAULTS, kozosFibLayer, nagyLabLayer, fibSavLayer } from "./fib.js";
import { supertrend } from "./st.js";
import { allPatterns } from "./patterns.js";
import { patterns2, patterns2Layer } from "./patterns2.js";
import { wyckoff } from "./wyckoff.js";
import { weeklyProfile, profil } from "./profil.js";   // (2026-12-24) ICT-profilok szabályból, a HYPE múltjával és a Milánával; a régi weekly.js már nem számít
import { confluence, confluenceLayer } from "./confluence.js";
import { narrativeLayer } from "./narrative.js";
import { gannLayer } from "./gannter.js"; import { smcLayer } from "./smc.js"; import { lenduletLayer } from "./lendulet.js"; import { wyEgysegLayer } from "./wyegyseg.js"; import { wyEloLayer } from "./wyelo.js"; import { jelKomboLayer } from "./jelkombo.js"; import { egyezesLayer } from "./egyezes2.js"; import { formaLayer } from "./formaegy.js"; import { aljLayer } from "./aljforma.js"; import { obReteg, kulcsSzintek } from "./obreteg.js"; import { zonaLayer } from "./zonak.js";
import { nagyResLayer } from "./resek-htf.js";
import { hetiKep, hetiLayer } from "./heti.js";
import { planPair } from "./trade.js";
import { dgtMove, mostTouched, premiumDiscount, goldenPocketZones, elliott, oteAbc, pois, angleStructure } from "./struct2.js";
import { tgif, tgifLayer, volDivergence, volDivLayer, volDivUjLayer, volDivSor } from "./extra.js";
import { crtSignals, vol3, crtLayer, crtLapLayer } from "./crt3.js";
import { wyckoffScan, wyckoffLayer } from "./wyckoff2.js";
import { wyckoffSchemaAll, wyckoffSchemaLayer } from "./wysem.js";
import { wyComboLayer } from "./wycombo.js";
import { wyRulesLayer } from "./wyrules.js";
import { ipaScan, ipaLayer, ipaIkonLayer } from "./ipa.js";
import { obbbLayer } from "./obbb.js";
import { liqLayer } from "./liqmap.js";
import { candleLayer } from "./candles2.js";
import { scenarioLayer } from "./scenario.js";
import { vsrLayer } from "./vsr.js";
import { bizLayer } from "./bizmintak.js";
import { ewMulti, ewLayer } from "./elliott2.js";
import { matchShapes, shapeLayer } from "./mintakep.js";
import { harmLayer } from "./harmonik.js";
import { tbsLayer } from "./tbs.js";
import { zsvonalLayer } from "./zsreteg.js";
import { osszLayer } from "./osszecsen.js";
import { kepLayer } from "./egeszkep.js";
import { bigShapes, bigLayer, bigSummary, bigConfluence, resample as rs4 } from "./vonalak.js";

export const LAYERS = [
  { key: "kz",     label: "Killzone",  def: true },
  { key: "milana", label: "Milana",    def: true },
  { key: "gaps",   label: "Rések",     def: true },
  // (2026-12-14, mintaoptimalizálás – teszt/eredmenyek/mintaopt-2026-12-14.txt) a zajos mintarétegek alapból ki: CRT szín, Vol. div., CRT 3 gy.,
  //  Wy-jelkombó, Intézményi, Minták v2, Gyertyaminták – egyik sem ment át az 1. év → 2. év + tükrözött piac próbán. Bekapcsolhatók.
  { key: "crt",    label: "CRT szín",  def: false },
  { key: "vp",     label: "VP nyíl",   def: true },
  { key: "fib",    label: "Auto Fib",  def: false },
  { key: "tgif",   label: "TGIF",      def: true },
  { key: "voldiv", label: "Vol. div.", def: false },
  { key: "crt3",   label: "CRT 3 gy.", def: false },
  { key: "wy",     label: "Wyckoff",   def: true },
  { key: "wk",     label: "Jelkombó", def: false },
  { key: "ipa",    label: "Intézményi", def: false },
  { key: "fe",     label: "Formák", def: true },   // egy réteg a hat mintafelismerőből: forma, minden vonal és alj külön nyila, karikák (js/engine/formaegy.js, 2026-12-31)
  { key: "mt",     label: "Minták v2", def: false },
  { key: "sz",     label: "Szerkezetek", def: true },
  { key: "liq",    label: "Likv. térkép", def: true },
  { key: "of",     label: "Order flow", def: true },
  { key: "vob",    label: "Volumatic OB", def: true },
  { key: "zona",   label: "Zónák", def: true },   // golden pocket, RBME, VPOC, prémium / diszkont deltával (js/engine/zonak.js, 2026-12-31)
  { key: "obbb",   label: "OB·BB·FVG", def: true },   // gyertyatörzs szerinti OB / breaker / FVG (Zsófi, 2026-12-10)
  { key: "vsr",    label: "Volumatic S/R", def: false },   // (Zsófi, 2026-12-14) BigBeluga Volumatic S/R – mérve a legerősebb szintadó
  { key: "bm",     label: "Bizonyított minták", def: true },   // (2026-12-14) a mintaoptimalizálásból megmaradt 3 minta (js/engine/bizmintak.js)
  { key: "vt",     label: "Vonaltérkép", def: false },
  { key: "ew2",    label: "Elliott-útvonal", def: false },
  { key: "mk",     label: "Mintakép", def: false },   // (Zsófi, 2026-12-15) képi mintakönyvtár + alakillesztés minden idősíkon (js/engine/mintakep.js)   // (Zsófi, 2026-12-15) teljes Elliott-szabályrendszer, fokok, útvonal (js/engine/elliott2.js)   // (Zsófi, 2026-12-15) 4h/1D nagy vonalak, formák, vonalsűrűség, kereszteződések (js/engine/vonalak.js)
  { key: "hm",     label: "Harmonikus", def: true },   // (Zsófi, 2026-12-23) minden harmonikus forma rajza a három TP-vel (js/engine/harmonik.js)
  { key: "tb",     label: "TBS · TWS", def: true },   // (Zsófi, 2026-12-24 12:12) Turtle Body / Wick Soup a CRT-n: 5m→1h, 15m→4h, 1h→1D, 4h→1W (js/engine/tbs.js)
  { key: "zv",     label: "Saját vonalak", def: false },   // (Zsófi, 2026-12-28 13:02) kanócvégi vonalak, formák, irány (forma + CRT) és nyilak 5p–1D (js/engine/zsreteg.js)
  { key: "nyl",    label: "Nyílmérés", def: false },   // (Zsófi, 2027-01-01 06:21) a letört saját vonalakról a kanócátló-nyilak, ✂ az elévült vonalon; az app rajzolja a saját rajzokból (js/engine/sajatnyil.js)
  { key: "smc",    label: "Szerkezet · ICT-modellek", def: false },   // (2027-01-01 07:01) BOS · CHOCH · MSS, erős / gyenge szélső, csali, Unicorn, Silver Bullet, Quasimodo, megfordult rés (js/engine/smc.js)
  { key: "len",    label: "Lendület", def: false },   // (2027-01-01 07:01) Bollinger, Hull, RSI-KDJ, mozgóátlagok idősíkonként (js/engine/lendulet.js)
  { key: "gann",   label: "Gann", def: false },   // (2027-01-01 07:01) legyező a nagy lábból, Square of 9 két horgonyból, időablakok, évzárás-szabály (js/engine/gannter.js)
  { key: "cme",    label: "CME gap",   def: false },
  { key: "gy",     label: "Gyertyaminták", def: false },   // az app rajzolja a rögzített kötésekből (ofsignals.js), a motor nem
  { key: "cf",     label: "Egyezés",   def: true },
  { key: "ict",    label: "ICT-rajz",  def: true },
  { key: "hict",   label: "Heti ICT",  def: true },   // (Zsófi, 2026-12-31 20:39) a 12 heti sablon, a hátralévő napok kivetítése, heti táv (js/engine/heti.js)
  { key: "plan",   label: "Javaslat",  def: true },
  { key: "fk",     label: "Forgatókönyv", def: false },   // Zsófi C-terve (csak HYPE)
];

// (2026-12-31) a nehéz rétegek csak új gyertyánál vagy 0,1 %-os elmozdulásnál számolnak újra (a telefonon így nem lassul az élő chart); kulcs: termék, idősík, gyertyák, múlt, ár 0,1 %-ra
const TARM = new Map(); let TARK = "";
function tarolt(nev, fn) { const k = TARK + nev, v = TARM.get(k); if (v) return v; const r = fn(); if (TARM.size > 60) for (const q of [...TARM.keys()].slice(0, 30)) TARM.delete(q); TARM.set(k, r); return r; }
// input: { bars, barSec, daily, layers:{kz:true,...} } -> { items, ctx, barColors }
export function runEngine({ bars, barSec, daily, layers, tick, plan, minGap, gannUser, ofSig, of5, hist }) {
  const items = [];
  if (!bars.length) return { items, ctx: null };
  const ny = nyClock(bars);
  { const e = bars[bars.length - 1], H = hist ? ["1h", "4h", "1D"].map(k => hist[k] ? hist[k].length + "/" + hist[k][hist[k].length - 1].t : "").join() : ""; TARK = [tick, barSec, bars[0].t, bars.length, e.t, e.done !== false, Math.round(Math.log(e.c) * 1000), H].join("|") + "|"; }
  const sessions = kzSessions(bars, ny, KZ_DEFAULTS);
  const atr14 = atr(bars, 14);
  const gaps = computeGaps(bars, barSec, atr14);
  const vp = volumeProfile(bars, tick);
  const ctx = { ny, sessions, atr14, gaps, vp,
    ob: orderBlocks(bars), liq: liquidity(bars), vfvg: volumaticFvg(bars), htf: htfLevels(bars, barSec, daily),
    osc: oscillators(bars, daily) };
  const now = bars[bars.length - 1].t;
  ctx.gann = gannEvents(daily, now - 30 * 86400000, now + 120 * 86400000, 2, gannUser || []);
  ctx.gannNow = gannTimeScore(ctx.gann, now);
  ctx.gannYear = GANN_YEARS[new Date(now).getUTCFullYear()] || null;
  ctx.fib = autoFib(bars);
  ctx.gannBox = gann(bars, ctx.fib);
  ctx.st = supertrend(bars);
  ctx.tgif = barSec <= 3600 ? tgif(bars, barSec, ny) : [];
  ctx.voldiv = volDivergence(bars, 5, 6, atr14);
  // 3 gyertyás volumendivergencia és CRT-minták (az utolsó 300 gyertyán, hogy ne zsúfolja a chartot)
  ctx.vol3 = vol3(bars, Math.max(0, bars.length - 300)).slice(-8);
  ctx.crt3 = crtSignals(bars, atr14, Math.max(0, bars.length - 300));
  ctx.move = dgtMove(bars);
  ctx.touched = mostTouched(bars);
  ctx.pd = premiumDiscount(bars);
  ctx.gpz = goldenPocketZones(daily);
  ctx.ew = elliott(bars);
  ctx.ote = oteAbc(bars, barSec);
  ctx.poi = pois(bars, barSec, ny);
  ctx.ams = angleStructure(bars);
  ctx.pat = allPatterns(bars);
  try { ctx.pat2 = patterns2(bars, barSec, 150, { flag2: true }); }   // (2026-12-11) a testalapú zászló / zászlócska is látszik (alakulóban is)
  catch (e) { ctx.pat2 = null; }
  ctx.wy = wyckoff(bars);
  try { ctx.profil = profil(bars, barSec, ny); } catch (e) { ctx.profil = null; }
  ctx.week = ctx.profil && weeklyProfile(bars, barSec, ny, ctx.profil); try { ctx.heti = hetiKep(bars, barSec, ny); } catch (e) { ctx.heti = null; }
  ctx.dwm = dwmLevels(daily, now);
  const milItems = milana(bars, barSec, MILANA_DEFAULTS).items;
  ctx.cf = confluence(bars, ctx, milItems);
  ctx.n = bars.length;
  ctx.daily = daily;   // (2026-12-15) a Heti terv nagy vonalaihoz (ctxInfo)
  ctx.milanaTargets = milItems.flatMap(it => it.type === "line" && it.p1 === it.p2 ? [it.p1] : it.type === "box" ? [it.p1, it.p2] : []);
  const nr = narrativeLayer(bars, barSec, ny, ctx);
  ctx.nr = nr.info;
  ctx.nrPast = nr.past;
  if (plan) ctx.plans = planPair(bars, ctx, milItems, minGap);

  if (layers.kz) items.push(...kzLayer(bars, barSec, ny, sessions, daily, KZ_DEFAULTS));
  if (layers.milana) items.push(...milana(bars, barSec, { ...MILANA_DEFAULTS, sors: true }).items);   // sorsfelirat csak a rajzon
  if (layers.gaps) { items.push(...gapLayer(bars, barSec, gaps)); try { items.push(...tarolt("nres", () => nagyResLayer(bars, barSec, hist))); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.vp) items.push(...vpArrowLayer(bars, vp), ...vpSzoLayer(bars, barSec, vp));
  if (layers.fib) items.push(...fibLayer(bars, barSec, autoFib(bars, { ...FIB_DEFAULTS, szelso: true, elo: true })));   if (layers.fib) { try { items.push(...tarolt("kf", () => kozosFibLayer(bars, barSec, hist))); items.push(...tarolt("nl", () => nagyLabLayer(bars, barSec, hist))); items.push(...tarolt("fs", () => fibSavLayer(bars, barSec, hist))); } catch (e) { /* ne állítsa meg a motort */ } }   // a rajz a valódi szélsőktől; a többi réteg (ctx.fib) változatlan
  if (layers.tgif) items.push(...tgifLayer(bars, barSec, ctx.tgif));
  if (layers.voldiv) { items.push(...volDivUjLayer(bars, barSec < 3600 ? 130 : 300, barSec === 300 ? 2 : barSec === 900 ? 4 : 14)); try { items.push(...volDivSor(bars, barSec, hist, daily)); } catch (e) { /* a többi rajz maradjon */ } }
  if (layers.crt3) { try { items.push(...crtLapLayer(bars, barSec, ctx.crt3.filter(x => x.i >= bars.length - 90), kulcsSzintek(bars, barSec, hist), hist)); } catch (e) { items.push(...crtLayer(bars, ctx.crt3)); } }
  if (layers.gy) { try { items.push(...candleLayer(bars.filter(b => b.done !== false), barSec)); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.liq) { try { items.push(...tarolt("liq", () => liqLayer(bars.filter(b => b.done !== false), { hist, barSec }))); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.gann) { try { items.push(...tarolt("gann", () => gannLayer(bars, barSec, hist, daily, gannUser))); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.smc) { try { items.push(...tarolt("smc", () => smcLayer(bars, barSec, hist, daily))); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.len) { try { items.push(...tarolt("len", () => lenduletLayer(bars, barSec, hist, daily))); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.fe) { try { items.push(...tarolt("fe", () => formaLayer(bars, barSec, hist))); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.fe) { try { items.push(...tarolt("alj", () => aljLayer(bars, barSec))); } catch (e) { /* ne állítsa meg a motort */ } }   // (2027-01-01) egy forma több névvel: íves alj / tető
  if (layers.zona) { try { items.push(...tarolt("zona", () => zonaLayer(bars, barSec, ny, daily, hist))); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.obbb) { try { items.push(...tarolt("ob", () => obReteg(bars, barSec, hist))); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.ipa) { try { items.push(...ipaLayer(bars, ipaScan(bars.filter(b => b.done !== false)), 10)); items.push(...tarolt("ipi", () => ipaIkonLayer(bars, barSec))); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.wy) { try { items.push(...wyckoffLayer(bars, wyckoffScan(bars.filter(b => b.done !== false)), 2)); } catch (e) { /* a Wyckoff-réteg hibája ne állítsa meg a motort */ } }
  // Wyckoff-sémakövető (2026-12-10): alak-alapú illesztés a sémákhoz és Zsófi rajzaihoz, a mintafelismerő belső alakzataival – csak kijelzés
  if (layers.wy) { try { let hy = []; try { hy = structsNow(bars, barSec, daily).hyps; } catch (e) { /* belső minták nélkül is megy */ }
    ctx.wysem = wyckoffSchemaAll(bars, hy, barSec); if (!hist) items.push(...wyckoffSchemaLayer(bars, ctx.wysem)); /* ha van teljes múlt, az egységes sor (wyegyseg.js) mondja meg */ } catch (e) { /* ne állítsa meg a motort */ } }
  // Wyckoff-események szabály szerint (SC/BC, AR, ST, Spring/UTAD, Test, SOS/SOW, LPS/LPSY) a chart idősíkján
  if (layers.wy) { try { items.push(...wyRulesLayer(bars, barSec, barSec <= 900 ? "15m" : barSec <= 3600 ? "1h" : barSec <= 14400 ? "4h" : "1D")); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.wy) { try { items.push(...tarolt("wyel", () => wyEloLayer(bars, barSec, hist, daily))); } catch (e) { /* ne állítsa meg a motort */ } }   // (2026-12-31) az épp alakuló sáv: PSY · BC · AR · ST …
  if (layers.wy) { try { items.push(...tarolt("wye", () => wyEgysegLayer(bars, barSec, hist, daily))); } catch (e) { /* ne állítsa meg a motort */ } }
  // Wyckoff-jelkombó (Zsófi, 2026-12-10): a várt fázispontokhoz mi áll össze (minta, gyertya, CRT, volumen, voldiv, fib, likviditás, Gann, kisebb TF, OF)
  if (layers.wk) { try { if (!ctx.wysem) ctx.wysem = wyckoffSchemaAll(bars, [], barSec);
    const wk = wyComboLayer(bars, barSec, ctx, { ofSig }); ctx.wycombo = wk.res; let uj = null; try { uj = tarolt("wk", () => jelKomboLayer({ bars, barSec, hist, ctx, ofSig, ny, daily, sessions, tgif: ctx.tgif, milItems })); } catch (e) { uj = null; } items.push(...(uj && uj.length ? uj : wk.items)); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.mt && ctx.pat2) { try { items.push(...patterns2Layer(bars, barSec, ctx.pat2)); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.fk && tick === 0.001) { try { items.push(...scenarioLayer(bars)); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.cme) { try { items.push(...cmeLayer(bars, ny)); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.sz) { try { items.push(...structsLayer(bars, barSec, structsNow(bars, barSec, daily))); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.vob) { try { items.push(...vobLayer(bars, daily)); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.vsr) { try { items.push(...vsrLayer(bars)); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.bm) { try { items.push(...bizLayer(bars, barSec)); } catch (e) { /* ne állítsa meg a motort */ } }
  // Elliott-útvonal: a Wyckoff-irány és a napi ICT-forgatókönyv iránya pontosítja (+2 pont annak a számolásnak, amelynek a következő lába arra mutat)
  try { const top = ctx.nr && ctx.nr.scenarios && ctx.nr.scenarios[0], wyd = ctx.wy && ctx.wy.dir, ictd = top && top.dir && top.id !== 4 ? top.dir : 0;
    const bias = (wyd || 0) + (ictd || 0); ctx.ew2 = ewMulti(bars, barSec, { bias: Math.sign(bias), biasSrc: [wyd ? "Wyckoff" : "", ictd ? "napi ICT" : ""].filter(Boolean).join(" + ") || "" }); } catch (e) { ctx.ew2 = null; }
  if (layers.ew2 && ctx.ew2) items.push(...ewLayer(bars, barSec, ctx.ew2));
  // Mintakép: a chart idősíkja és a nagyobbak (1h / 4h a chart gyertyáiból, 1D a napiból) – a legnagyobb idősík elöl
  try { const rsM = [], add = (tf, B, sec) => { if (B && B.length >= 60) rsM.push({ tf, r: matchShapes(B, sec) }); };
    if (daily && daily.length >= 60) add("1D", daily, 86400);
    if (barSec <= 14400) add("4h", barSec === 14400 ? bars : rs4(bars, 14400000), 14400);
    if (barSec <= 3600) add("1h", barSec === 3600 ? bars : rs4(bars, 3600000), 3600);
    if (barSec < 3600) add(barSec === 900 ? "15m" : "5m", bars, barSec);
    ctx.mk = rsM; if (layers.mk) items.push(...shapeLayer(bars, barSec, rsM)); } catch (e) { ctx.mk = null; }
  if (layers.vt) { try { const rs = [];
      // (Zsófi, 2026-12-15 – a sárga 5m-es forma: a kis formák átlói adják a közeli célt) 5m / 15m nézetben a kis idősík is
      if (barSec === 300 && bars.length >= 60) rs.push({ tf: "5m", w: 0.5, r: bigShapes(bars, 300, { look: 96, k: 2 }) });
      if (barSec <= 900) { const B15 = barSec === 900 ? bars : rs4(bars, 900000); if (B15.length >= 60) rs.push({ tf: "15m", w: 1, r: bigShapes(B15, 900, { look: 160, k: 2 }) }); }
      const B1 = barSec === 3600 ? bars : barSec < 3600 ? rs4(bars, 3600000) : null, B4 = barSec === 14400 ? bars : barSec < 14400 ? rs4(bars, 14400000) : null;
      if (B1 && B1.length >= 60) rs.push({ tf: "1h", w: 2, r: bigShapes(B1, 3600) });
      if (B4 && B4.length >= 60) rs.push({ tf: "4h", w: 4, r: bigShapes(B4, 14400) }); else rs.push({ tf: "4h (ehhez a nézethez kevés a gyertya – 1h vagy 4h nézetben látszik)", w: 0, r: null });
      if (daily && daily.length >= 60) rs.push({ tf: "1D", w: 8, r: bigShapes(daily, 86400) });
      ctx.big = bigSummary(rs); items.push(...bigLayer(bars, barSec, rs)); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.zv) { try { items.push(...zsvonalLayer(bars, barSec, hist)); } catch (e) { /* ne állítsa meg a motort */ } try { items.push(...osszLayer(bars, barSec, ctx, ctxInfo(ctx, bars))); } catch (e) { /* ne állítsa meg a motort */ } try { items.push(...kepLayer(bars, barSec, daily, hist)); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.tb) { try { items.push(...tbsLayer(bars, barSec)); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.hm) { try { items.push(...harmLayer(bars, barSec, of5)); } catch (e) { /* ne állítsa meg a motort */ } }
  if (layers.cf) { try { items.push(...tarolt("cf", () => egyezesLayer({ bars, barSec, ny, daily, hist, sessions, tgif: ctx.tgif, milItems }))); } catch (e) { items.push(...confluenceLayer(bars, barSec, ctx.cf)); } }
  if (layers.ict) items.push(...nr.items);
  if (layers.hict && barSec <= 3600) try { items.push(...tarolt("hict", () => hetiLayer(bars, barSec, ctx.heti))); } catch (e) { /* ne állítsa meg a motort */ }
  const barColors = layers.crt ? crtColors(bars) : null;
  return { items, ctx, barColors };
}

// előző nap / hét / hónap H, L, közép és a nap/hét nyitója a napi gyertyákból (UTC), az EGYEZÉS-hez
function dwmLevels(daily, now) {
  if (!daily || !daily.length) return [];
  const out = [], d0 = new Date(now);
  const dayS = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), d0.getUTCDate());
  const wkS = dayS - ((d0.getUTCDay() + 6) % 7) * 86400000, moS = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), 1);
  const prevMo = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() - 1, 1);
  for (const [a, b] of [[dayS - 86400000, dayS], [wkS - 7 * 86400000, wkS], [prevMo, moS]]) {
    let h = -Infinity, l = Infinity;
    for (const x of daily) if (x.t >= a && x.t < b) { h = Math.max(h, x.h); l = Math.min(l, x.l); }
    if (isFinite(h)) out.push(h, l, (h + l) / 2);
  }
  const dOpen = daily.find(x => x.t === dayS), wOpen = daily.find(x => x.t === wkS);
  if (dOpen) out.push(dOpen.o);
  if (wOpen) out.push(wOpen.o);
  // heti és havi zárás: az előző hét / hónap utolsó napi záróára (a kriptónál a hétvége is számít)
  const lastBefore = T => { let r = null; for (const x of daily) if (x.t < T && (!r || x.t > r.t)) r = x; return r; };
  const wClose = lastBefore(wkS), mClose = lastBefore(moS);
  if (wClose) out.push(wClose.c);
  if (mClose) out.push(mClose.c);
  return out;
}

// az adatfülhöz: a számított állapot kis, átküldhető összefoglalója
export function ctxInfo(ctx, bars) {
  if (!ctx) return null;
  const now = bars[bars.length - 1].t, o = ctx.osc || {};
  const top = ctx.nr && ctx.nr.scenarios && ctx.nr.scenarios[0];
  let dir = top && top.dir && top.id !== 4 ? top.dir : 0, src = top && dir ? "ICT-forgatókönyv" : "";
  if (!dir && ctx.week && ctx.week.list && ctx.week.list[0]) { dir = ctx.week.list[0].dir; src = "heti profil"; }
  if (!dir && ctx.st) { dir = ctx.st.trend; src = "Supertrend"; }
  const close = bars[bars.length - 1].c;
  const tgts = [top && top.dir === dir ? top.target : null, ...((ctx.cf && ctx.cf.forecast) || []).map(f => f.p), ctx.wy && ctx.wy.dir === dir ? ctx.wy.target : null]
    .filter(x => x != null && isFinite(x) && (dir > 0 ? x > close : x < close)).sort((a, b) => Math.abs(a - close) - Math.abs(b - close));
  return JSON.parse(JSON.stringify({
    t: now, close, bias: { dir, src, target: tgts[0] ?? null },
    nr: ctx.nr, nrPast: ctx.nrPast || [],
    forecast: (ctx.cf && ctx.cf.forecast) || [],
    week: ctx.week && ctx.week.list ? ctx.week.list.slice(0, 3) : [], profil: ctx.profil || null,
    st: ctx.st ? { trend: ctx.st.trend, line: ctx.st.line } : null,
    osc: { rsi: o.rsi, rsiState: o.rsiState, k: o.k, d: o.d, j: o.j, ema: o.ema },
    wy: ctx.wy, pd: ctx.pd && ctx.pd.sr,
    gannNow: ctx.gannNow, gannYear: ctx.gannYear,
    gann: (ctx.gann || []).filter(e => e.t2 >= now && e.weight > 0).slice(0, 8),
    gannDays: ctx.gann ? gannDays(ctx.gann, now, 60).filter(d => d.strong) : [],
    gannInfo: (ctx.gann || []).filter(e => e.t2 >= now && e.weight === 0).slice(0, 6),
    voldiv: (ctx.voldiv || []).slice(-1).map(v => ({ bear: v.bear, t: bars[v.b] ? bars[v.b].t : null })),
    cf: ((ctx.cf && ctx.cf.all) || []).map(g => ({ p: g.p, n: g.n, codes: g.codes })),
    nyrev: nyReversal(ctx, bars),
    weekRest: ctx.week ? { days: ctx.week.days, dir: ctx.week.dir, restPath: ctx.week.restPath, top: ctx.week.list && ctx.week.list[0] } : null,
    gannWeek: ctx.gann ? gannDays(ctx.gann, now, 8).map(d => ({ t: d.t, w: d.w, strong: d.strong, why: d.why })) : [],
    big: bigInfo(bars, ctx.daily),
    mk: ctx.mk ? ctx.mk.map(({ tf, r }) => ({ tf, r: r.slice(0, 4).map(x => ({ id: x.id, name: x.name, dir: x.dir, sim: x.sim, done: x.done, k: x.k, K: x.K, zones: x.zones, next: x.next, rest: x.rest, t0: x.pts[0].t, t1: x.pts[x.pts.length - 1].t })) })) : [],
    ew2: ctx.ew2 ? ctx.ew2.counts.slice(0, 2).map(c => ({ type: c.type, dir: c.dir, sc: c.sc, notes: c.notes, pts: c.pts, path: c.path, inval: c.inval, next: c.next })) : [],
    gpz: (ctx.gpz || []).map(z => ({ upper: z.upper, lower: z.lower, strength: z.strength })),
    poi: (ctx.poi || []).map(q => q.lvl),
    pat: ((ctx.pat && ctx.pat.chart) || []).filter(x => x.target != null && isFinite(x.target)).map(x => ({ name: x.name, dir: x.dir, target: x.target })),
  }));
}

// NY reversal jel: a NY AM killzone-ban (09:30–11:00 NY) egy nagy volumenű (≥ 2× átlag) gyertya kisöpör egy erős
// (LIQ tényezős) egyezésvonalat és visszazár mögé; ha előtte ellenirányú volumen-divergencia volt, az megerősíti.
function nyReversal(ctx, bars) {
  const N = bars.length, ny = ctx.ny, lines = ((ctx.cf && ctx.cf.all) || []).filter(g => g.codes.includes("LIQ"));
  if (!ny || !ny.min || !lines.length) return null;
  const now = bars[N - 1].t;
  for (let i = N - 1; i >= Math.max(20, N - 200); i--) {
    if (now - bars[i].t > 16 * 3600000) break;
    const m = ny.min[i];
    if (!(m >= 570 && m < 660)) continue;
    let av = 0; for (let k = i - 20; k < i; k++) av += bars[k].v; av /= 20;
    const b = bars[i];
    if (!(b.v >= 2 * av)) continue;
    for (const g of lines) {
      const dir = b.l < g.p && b.c > g.p ? 1 : b.h > g.p && b.c < g.p ? -1 : 0;
      if (!dir) continue;
      const vd = (ctx.voldiv || []).filter(v => bars[v.b] && b.t - bars[v.b].t < 24 * 3600000 && bars[v.b].t <= b.t).pop();
      return { dir, t: b.t, line: g.p, n: g.n, codes: g.codes, vol: b.v / av, div: vd ? (vd.bear ? -1 : 1) === dir : false };
    }
  }
  return null;
}


// (2026-12-15, Heti terv) nagy vonalak 1h / 4h / 1D: célegyezés, irány, kereszteződések, a vonalak dinamikus szintje előre (most, +12, +24, +48 óra)
function bigInfo(bars, daily) {
  try { const sec = bars.length > 1 ? (bars[bars.length - 1].t - bars[bars.length - 2].t) / 1000 : 3600; if (sec > 3600) return null;
    const B1 = sec === 3600 ? bars : rs4(bars, 3600000), rs = [];
    if (B1.length >= 60) rs.push({ tf: "1h", w: 2, r: bigShapes(B1, 3600) });
    const B4 = rs4(B1, 14400000); if (B4.length >= 60) rs.push({ tf: "4h", w: 4, r: bigShapes(B4, 14400) });
    if (daily && daily.length >= 60) rs.push({ tf: "1D", w: 8, r: bigShapes(daily, 86400) });
    const now = bars[bars.length - 1].t, P = bars[bars.length - 1].c, cf = bigConfluence(rs, P);
    const lines = rs.flatMap(({ tf, w, r }) => r.lines.map(l => { const k = (l.p2 - l.p1) / Math.max(1, l.t2 - l.t1);
      return { tf, w, side: l.side, n: l.n, broken: l.broken, third: l.third, base: l.base, at: [0, 12, 24, 48].map(h => l.p2 + k * (now + h * 3600000 - l.t2)) }; }))
      .filter(l => Math.abs(l.at[0] / P - 1) < 0.1);
    const cross = rs.flatMap(({ tf, r }) => r.cross.filter(c => c.t > now && c.t < now + 72 * 3600000).map(c => ({ tf, t: c.t, p: c.p, n: c.n }))).sort((a, b) => a.t - b.t);
    return { sum: bigSummary(rs).text, zones: cf.zones.slice(0, 8).map(z => ({ lo: z.lo, hi: z.hi, d: z.d, n: z.n, w: z.w, tfs: z.tfs })), dirs: cf.dirs, lead: cf.lead, lines, cross,
      forms: rs.flatMap(({ tf, r }) => r.forms.map(f => ({ tf, name: f.name, dir: f.dir, state: f.state, up: f.up, dn: f.dn, tUp: f.tUp, tDn: f.tDn, probe: f.probe, tP1: f.tP1, tP2: f.tP2, bo: f.bo, dec: f.dec }))) }; }
  catch (e) { return null; } }
