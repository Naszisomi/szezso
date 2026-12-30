// Napi kereskedési tervek: Ázsia végén (00:00 NY) rögzítve, az 1 órás adatokból, mindkét irányra.
// London végén (05:00 NY) egyszer frissülhet az az irány, amelynek az entryje még nem jött meg.
// A tervekből a grid.js folyamatos rácsot játszik végig a 15 perces gyertyákon (számlák, szerepek, TP-k
// idősíkonként, napváltás, méretezés) – ez a papírkereskedés és a chart rajza is.
// RSI-jel (70/30, választható idősíkon): nyereséges, nyitott pozíciónál „RSI ✋” a következő TP mellett.
// A tervek a tabletre mentődnek (localStorage), a gyertyák az IndexedDB-be.
import { makeFilter, to15 } from "./filters.js";
import { simulateRSI } from "./rsitrade.js";
import { nyToUtc, nyDate } from "./ind/milana.js";
import { computeGaps, atr } from "./engine/gaps.js";
import { rsi } from "./engine/osc.js";
import { simulate, ACC_NAMES } from "./grid.js";
import { simulateSBGen } from "./sb.js";
import { cmeGaps } from "./engine/cmegap.js";
import { ofVeto } from "./ofveto.js";
import { nyClock } from "./engine/ny.js";
import { wyckoff } from "./engine/wyckoff.js";
import { supertrend } from "./engine/st.js";
import { premiumDiscount } from "./engine/struct2.js";
import { orderBlocks } from "./engine/struct.js";
import { allPatterns } from "./engine/patterns.js";
import { volDivergence } from "./engine/extra.js";
import { vol3 } from "./engine/crt3.js";
import { loadDrawings } from "./drawings.js";
import { updateJournal } from "./journal.js";
import { saveCandles, getPref, setPref, simGet, simPut } from "./store.js";
import { hlFunding } from "./hl.js";
import { okxFunding } from "./okx.js";
export { ACC_NAMES };

const H = 3600000, DAY = 86400000, KEEP_DAYS = 30, TV = 7;
const COL = { long: "#089981", short: "#F23645", done: "#9E9E9E", old: "#8D6E63", pos: "#2962FF" };   // long zöld, short piros, teljesült szürke, előző napi barna
const fmtDay = new Intl.DateTimeFormat("hu-HU", { timeZone: "Europe/Budapest", month: "short", day: "numeric" });
// méretezés: ekkora esés (long, legfeljebb 0-ig) / emelkedés (short) se likvidálja a számlát, mind a 4 láb kitelve
export const SWAN = 50;
export const DEFAULT_BAL = 102000 / 6;
// v4.5: a 18 hónapos szimuláció szerint kevesebb, nagyobb rácsszámla hoz többet (2 × 42 500 $: +102 000 $, likvidáció nélkül);
// az SB számlán 17 000 $ elég (a biztos kör legfeljebb 170 000 $ értékű). A 0 $-os számla nem kereskedik.
export const DEF_ALLOC = { "Fő": 51000, Al1: 51000, Al2: 0, Al3: 0, Al4: 0, SB: 0 };   // v4.55: az SB 17 000 $-ja a Fő és az Al1 közt elosztva (2 év: +460 900 $ a +387 550 $ helyett)
const OLD_ALLOC = { "Fő": 42500, Al1: 42500, SB: 17000 };   // 6 OKX-számla: Fő, Al1–Al4 (rács) és Al5 = SB (silver bullet + extrém izo) – 17 000 $ mindegyik
export const ALL_ACC = [...ACC_NAMES, "SB"];
// szabályverzió: minden szabályváltozásnál nő; az élő napló eseményei ezt is rögzítik
// napi trend (a lezárt napi gyertyákból): +1, ha a záró az EMA(n) fölött van és az EMA 5 nap alatt emelkedett; −1 fordítva; különben 0
function trendFn(daily, n = 20) {
  n = n === true || n === 1 ? 20 : n;
  const e = []; let v = null;
  for (const b of daily) { v = v == null ? b.c : v + 2 / (n + 1) * (b.c - v); e.push(v); }
  return t => {
    let k = -1; for (let i = daily.length - 1; i >= 0; i--) if (daily[i].t + 86400000 <= t) { k = i; break; }
    if (k < 5) return 0;
    const c = daily[k].c, up = e[k] > e[k - 5];
    return c > e[k] && up ? 1 : c < e[k] && !up ? -1 : 0;
  };
}
// a 180 napos teszt nyertese (2026-11-29): csak extrém izo, mindkét irányban irányonként 2 (a 2. legalább 2 ATR-rel az első
// átlagára után), napi trendszűrő (20 napos EMA), korai zárás csak RSI ≥ 80 / J > 100 (short: ≤ 20 / < 0); egy 102 000 $-os számla
export const WIN_V = { noGrid: 1, noSB: 1, noRSI: 1, extTrend: 20, extExR: 80, extExJ: 100, extMax: 2, extGap: 2, extLiq: 1 };   // extLiq: az izolált pozíció likvidálódik, ha elfogy a margin
// az összimulációban is a valóság szerint: a cross számlák (rács, SB) és az izolált extrém izo is likvidálódhat
export const REAL_V_475 = { gridLiq: 1, sbLiq: 1, extLiq: 1 };
// v4.76 (Zsófi, 2026-12-07 – „mindent csinálj meg úgy, ahogyan írtad”): a 14 piacos mérés nyertese (R60) élesben – fix DCA-létra
//  (DCA1 = belépő −10 $, aztán 56,6 / 38,8 / 28,8; short +10 $ / 90 / 110 / 150), krach-keret: a lebegő mínusz legfeljebb a tőke 60 %-a
//  (long stresszár −75 %, de legalább −50 % és legfeljebb a 25-ös szintig; short kevert: 60 alatt +150 %, fölötte 150, de legalább +100 %),
//  az újra-DCA is a keretben, farokszabály 25 / 150, etapkereskedés, nincs short a nagy tartomány alsó 30 %-ában
export const NEW_V_476 = { levCap: 2, skip0: 1, cupTp: 1, gapClTp2: 1, gapInv: 1, noGrid4: 1, sbRiskPct: 1, patTr: 1, patTrF: 1, patTrCo: 1, patTrFull: 1, obDca: 1, obDcaW: 1.5, crashDn: 0.75, crashUp: 1.0, noShortZ: 0.3, dynL: 1, dlAbs: 1, crashAbsL: 25, crashAbsS: 150, sClamp: "mix", reCap: 1, crashEq: 0.6, beArm: 1, patGap: 1, oneAcct: 1, evt: 1, evtM: 1, liqDca: 3, nyh: 1, shZ: 2, tkX: 23 / 12, shZp: 81.3, shZa: 1, cushP: 1, arw2: 1, elem: 1, lgB: 1.5, gpBud: 1, maker: 0.0009, taker: 0.0009, nyhPre: 1 };   // v4.98: long erős támasznál (az L sáv fölött legfeljebb 3 %) × 1,5; a golden pocket DCA-láb nem növelheti a kör krach-veszteségét (gpBud)   // v4.97 (Zsófi, 2026-12-16): nyílhegy BE, 23 milliós méretezés; SHORT a horgonyzott volumenzóna (most ≈ 81,4 $) alatt csak NAGYON ERŐS jelre (1h és 4h RSI > 80, J > 100), többször tesztelt szint ellen soha
// v5.02 (Zsófi, 2026-12-18 14:06–14:33): hegyzóna + RSI-KDJ belépő (a rajzolt nyíl hegyénél a nyíllal szemben, 2 DCA, gyors ág a robotban)
export const NEW_V_502 = { hegyRk: 1, hegyX: 0.1 };   // (2026-12-18 15:12, Zsófi: „Egytized. És plusz kör.”) induláskor a mért méret tizede, külön kereskedésként
// v5.03 (Zsófi, 2026-12-19 23:07: „Akkor írd meg.”): a folyamatos rajz lehetséges út (altSegments)
export const NEW_V_503 = { altUt: 1 };
// v5.05 (Zsófi, 2026-12-20 21:58: „Igen.”): a 6 legmegbízhatóbb kereskedéstípus kétszeres mérettel (a többi változatlan)
export const NEW_V_505 = { wX: { "Gyors esés long (DCA)": 2, "Mintakereskedés": 2, "CME gap long": 2, "Szerkezet long": 2, "Relatív erő long": 2, "Gapzárás DCA": 2 } };
// v5.11 (Zsófi, 2026-12-22 23:12–23:24: „Az a célom, hogy a robot azt lássa, amit én.” · „Most is megírhatod.” · „Most is feltölthetjük.”) nyíl ↔ vonal, két irány
const NEW_V_511 = { arwVon: 1 };
export const REAL_V = { ...NEW_V_511, ...REAL_V_475, ...NEW_V_476, ...NEW_V_502, ...NEW_V_503, ...NEW_V_505 };
export const WIN_BAL = { Fő: 0, Al1: 0, Al2: 0, Al3: 0, Al4: 0, SB: 102000 };
// v4.68: mikor kell újraszámolni egy összesítő nézetet – a rögzített (180 nap / 18 hónap / 2 év) nézetek naponta egyszer
//  (a „Számold újra” gomb bármikor), az Élő óránként; addig az eltárolt eredmény látszik
// v4.69: az összehasonlító papír-változat a K2 = élő (K1) + meridián/fib méretezés (Zsófi: „K1 éles, K2 papír”)
// 2026-12-06 (Zsófi: „rendesen mutasd meg a nyertest, ahogyan a papírfülön szokott lenni”): a K2 most az éjszakai mérés nyertese,
//  az F9 – mélyebb méretezés (long −75 %, short +100 % az első lábtól) + nem nyílik short a nagy tartomány alsó 30 %-ában.
//  A tíz piaci változaton likvidáció nélkül (teszt/eredmenyek/ejszakai-2026-12-06.txt). A korábbi K2 (meridián/fib): ALT_V_MER.
export const ALT_V = { crashDn: 0.75, crashUp: 1.0, noShortZ: 0.3 };
// 2026-12-14 (Zsófi: „Igen” – a v4.93-jelölt papíron, a v4.92 mellett, összehasonlításnak): K2 = élő + a mintakereskedés megerősítés-küszöbe 1
//  (3 helyett). Mérés: 14 piac mind jobb vagy egyenlő; vak próba 2. év 168 624 $ (v4.92: 152 203 $), legkisebb tőke 79 % mindkettőnél.
// 2026-12-14 (Zsófi: „váltani is lehet a verziót, ha az optimálisabb”): a v4.93-jelölt (patTr: 1) élesítve → a K2 most megegyezik az élővel
// 2026-12-19 (Zsófi 21:37: „Tedd fel” – az alapítvány-csomag PAPÍRON, a v5.02 mellett): K2 = élő + ALAPÍTVÁNY (mintafüzér: a nagy idősík
//  mintájának következő pontja a cél, a kis idősík mintájának belépő- és DCA-zónája a belépő; vak tapasztalat sablon×idősík szerint, ≥ 30 eset, ≥ 50 %;
//  72 órás limit, a silver bullet-ablak / Ázsia nem törli; a párna FELÉBŐL saját krach-kerettel; nem nyit, ha egy fő kör ≥ 3 lábon tölt; hír nem tiltja;
//  lábtávolság-őr 0,5 %). A párna a mérések szerint 2 × 32 258 $. Mérés: munka/meresek.txt (szezso-allapot), 12 pálya: 10-en jobb, 2-n kicsit rosszabb.
//  CSAK PAPÍR – a robot a REAL_V-vel (v5.02) fut, ezt nem használja. (A korábbi K2: tkX 25/12.)
export const CAND_V = { depS: { amts: [32258, 32258], r: 0, l: 0.15 }, zs: 6, zs5H: 72, zs5Asia: 1, zsSub: "P", zsEv: 1, zsSepP: 1, zs5R: 0.5, zs5N: 30, zsPx: 0.5, zsPfree: 3, zsLeg: 0.005 };   // K2 = v4.98 általános méret +9 % (25/12) – összehasonlításnak, papíron
export const CAND_NAME = "K2 (v4.98 + 9 % nagyobb méret)";
export const ALT_V_MER = { mer: "up", merSolo: 1, merF: [1, 1, 1.1, 1.2, 1.3, 1.4], merMax: 1.5 };
const osszBucket = (kind, t) => /^elo/.test(kind) ? Math.floor(t / 3600000) : Math.floor(t / 86400000);
// a szimulátor javításainak sorszáma (2026-12-10): ha nő, a tárolt Papír-eredmény magától újraszámolódik (szabályváltozás nélkül is)
const SIM_FIX = 4;   // 4: a minta-belépők a kezdés előtt nem nyitnak kört; 3: újra-DCA a nyitóáron, ha a gyertya a limiten túl nyit; 1: az 1h-s összerakás utolsó órája; 2: eseménykötés az élő kezdés előtt
// v5.03 (Zsófi, 2026-12-19): a folyamatos rajz (törött vonalas nyíl, szabadkézi rajz) lehetséges útként – szakasz-nyilakra bontva, amint
//  az ár eléri az első fordulóját. A szabadkézi rajz fordulói: legalább ALT_ZZ (1,5 %) ármozgás után visszaforduló pontok (zigzag).
const ALT_ZZ = 0.015;
export function altTurns(x) {
  const P = x.pts.filter((q, i, a) => i === 0 || q.t !== a[i - 1].t || q.p !== a[i - 1].p); if (x.type !== "brush" || P.length < 3) return P;
  const out = [P[0]]; let dir = 0, ext = P[0];
  for (const q of P.slice(1)) {
    if (dir === 0) { if (q.p >= P[0].p * (1 + ALT_ZZ)) { dir = 1; ext = q; } else if (q.p <= P[0].p * (1 - ALT_ZZ)) { dir = -1; ext = q; } }
    else if (dir > 0) { if (q.p > ext.p) ext = q; else if (q.p <= ext.p * (1 - ALT_ZZ)) { out.push(ext); dir = -1; ext = q; } }
    else { if (q.p < ext.p) ext = q; else if (q.p >= ext.p * (1 + ALT_ZZ)) { out.push(ext); dir = 1; ext = q; } } }
  if (dir !== 0) out.push(ext); return out; }
export function altSegments(all, bars5, kt) {
  const out = [];
  for (const x of all) { if ((x.type !== "path" && x.type !== "brush") || !x.pts || x.pts.length < 2) continue;
    const T = altTurns(x), a0 = kt(x), past = T.filter(q => q.t < a0); let P = T.filter(q => q.t >= a0); if (past.length) P = [past[past.length - 1], ...P];
    let from = a0;
    for (let k = 1; k < P.length - 1; k++) { const q = P[k], dr = Math.sign(q.p - P[k - 1].p); if (!dr || P[k + 1].p === q.p) break;
      let h = null; for (const b of bars5) { if (b.t + 1 < from || b.done === false) continue; if (dr > 0 ? b.h >= q.p * 0.995 : b.l <= q.p * 1.005) { h = b.t; break; } }
      if (h == null) break;
      out.push({ id: `${x.id}#${k}`, type: "arrow", alt: true, color: x.color, pts: [q, P[k + 1]], at: h, fin: h }); from = h; } }
  return out; }
export const RULES = { v: 5.33, name: "Hegy + RSI-KDJ belépő, gyors ág, lehetséges utak, bővített Elemzés kártya, megbízható típusok 2×, söprés-megerősítéses kártyabelépő, DCA utáni dinamikus TP, mély könyv napló, a kártya-módosítás nem élesíti újra a teljesült TP-t, söprés-belépő csak zónán belüli záróval, kártya TP-biztosíték, hegy-kör elnyelő deltával, azonnali kártya, nyíl és vonala, két irányú nyíl nem tilt, egy gyertyán belül több kártya, eseménykereskedés a kártya mellett, 4 órás és napi zárás a kártyán, horgony rész", date: "2026-12-23", reset: 58,   // reset 45: javítás – a pozitív stop résnél a nyitóáron teljesül (a független ellenőrző találta)
  note: "felosztás (v4.55-től): Fő és Al1 51 000–51 000 $ – SB-rács, RSI-KDJ-csoport, gapzárás és reverse körök; SB és Al2–Al4 0 $. A részleteket a változásnapló sorolja fel",
  changes: [
    { v: 5.33, note: "Javítás (Zsófi 2026-12-25 11:09: „Ezt küszöböld ki.”): ami a gyertyazárás és a megbízások kiküldése között (kb. 10 mp) a tőzsdén teljesült – TP, DCA vagy függő belépő –, azt a robot beszámítja, és nem küldi ki újra. Ha a pozíció változását a töltések nem magyarázzák, azon az oldalon nem küld új megbízást, amíg nem egyezik. A stratégia nem változik." },
    { v: 5.32, note: "Zsófi kérése (2026-12-25 08:54): egy PIN-es kártyaterv a shortot és a longot együtt is tartalmazhatja, és minden DCA után látszik az átlag és a TP-lépcső. Javítás: a nyitott kört módosító terv az 1-től eltérő első arányú körnél is a kiírt méretet teszi ki (eddig nagyobbat tett volna). Kártyaterv nélkül semmi nem változik." },
    { v: 5.31, note: "Zsófi kérése (2026-12-25 04:51, 08:00–08:07): a PIN-es kártyaterv egy már NYITOTT kör DCA-it és TP-jét is átírhatja (új belépő nélkül; csak ha a kör közben nem változott), és új lehetőség a visszatöltő DCA: részzárás után a megadott szinten a megadott méretre egészíti ki a kört, és a TP-lépcső újraindul. Kártyaterv nélkül semmi nem változik." },
    { v: 5.30, note: "Zsófi kérése (2026-12-24 este, 2026-12-25 04:24): „Kártya élesítése (PIN)” gomb. A Claude által írt kártyaterv a Robot fülön látszik, de nem él; csak Zsófi PIN-jére indul. Ellenőrzi, hogy a terv 24 órán belüli, az ár 1 %-on belül van, és közben nem lett más élő kártya. A kereskedési szabályok nem változnak." },
    { v: 5.29, note: "Javítás (Zsófi 2026-12-24 18:57: 68,88-as TP): a „TP átállítása” az átlagárhoz közeli, de nyereséges szintet is beállítja (eddig a stratégia 0,36 %-os óvatossági küszöbe csendben kihagyta). A robot a zárás után ellenőrzi, hogy a beírt TP él-e, és szól, ha nem; az elutasítás oka a naplóba kerül. A kereskedési szabályok nem változnak." },
    { v: 5.28, note: "Zsófi (2026-12-24 19:01: „Azért zártam, mert nem tette ki a tpt.”): a „TP átállítása (PIN)” azonnal kikerül az OKX-re, nem vár az 5 perces zárásra; ha még ugyanabban a gyertyában teljesül, a kör a tényleges áron lezártnak számít. A kézi körzárásokat a robot 7 nap helyett 90 napig megjegyzi (különben egy 7 napnál régebben kézzel zárt kör az újraszámoláskor nyitottnak látszana). A kereskedési szabályok nem változnak." },
    { v: 5.27, note: "Zsófi szabálya a jelekre (2026-12-16: „Shortolni biztonságosan 81,3 $ fölött lehet, alatta csak nagyon erős jelzésre”): a kártya harm.vs szintje alatt FORMA + VISSZATESZT jelre nem nyílik új short. A NAGYON ERŐS jelre, a longra, a kártya saját shortjaira és a már nyitott körökre nem vonatkozik. A szint nélküli kártyán semmi nem változik. Új gomb a Robot fülön (2026-12-24 18:39): „TP átállítása (PIN)” – a kártyás kör egész maradékára egyetlen, nyereséges TP; a következő 5 perces záráskor kerül ki." },
    { v: 5.26, note: "Zsófi (2026-12-24 15:05: „Amikor csak egyszer halad át egy trendvonalon az ár, az nem veszti érvényét, csak akkor, ha visszafelé törzzsel töri át az ár.”). A visszateszt-jelnél (harm.vt) a letört vonal minden visszatesztje számít, a kanóc hossza nem; a vonal csak akkor érvénytelen, ha egy 15 perces gyertya törzzsel visszazár rajta. 2 év, formával: 792 → 1 186 $." },
    { v: 5.25, note: "Zsófi (2026-12-24 14:12: „Igen.”). (1) Az ERŐS 🔥 jelzés order flow-ja apró kötés nélkül számol (a túlsúlyos oldal legalább a gyertya volumenének 1 %-a, csak szomszédos szintek): 47 → 57 % (100 nap). A NAGYON ERŐS 🔥🔥 – ebből kereskedik a robot – változatlan. (2) Elliott-rajz: táguló lapos csak 105 % fölött (eddig 100 %). (3) Zsófi (14:14 „jó metódus a formák hangsúlyozásánál” · 14:40 „Építsd be.”): FORMA + VISSZATESZT jel (js/engine/visszateszt.js) – a letört vonal 15 perces visszatesztje és elutasítása 4 órán belüli harmonikus formával egy irányba; Telegram 🔶, és ha a kártyán harm.vt = 1, a NAGYON ERŐS-sel azonos kezelés. Kapcsoló nélkül a kereskedés nem változik." },
    { v: 5.24, note: "Zsófi (2026-12-24 12:56: „hogyan olvassa a robot a jeleket … lehet, hogy azt is lehet pontosítani”). A harmonikus figyelő minden idősík formáját a most zárt 15 perces árral ellenőrzi (eddig az 1h / 4h / 1D formát a saját utolsó zárt gyertyájáig látta): ha a TP1 már megvolt, 0,3 %-on belül van, vagy a forma közben érvénytelen lett, nincs jel. 100 nap: a NAGYON ERŐS jelek közül ±1,5 % előbb jó irányba 61 % helyett 75 %, 34 helyett 17 jel; a csúszó láncban nincs bizonyított többlet." },
    { v: 5.23, note: "Zsófi (2026-12-24 12:12: „Majd a twst is építsd be.” · „volt olyan is, amikor egy ideig csakis tbs, twseket kereskedtem le kisebb és nagyobb időtávon.”). TBS / TWS (Turtle Body / Wick Soup) a CRT-n, a 2026-12-20-i képei szerint: régi csúcs vagy alj, 2–6 gyertya bent, söprés testtel (TBS) vagy csak kanóccal (TWS), visszazárás a Model #1 mögé; TP1 a CRT közepe, TP2 a túlsó vége. Új réteg az appban (TBS · TWS: 5m→1h, 15m→4h, 1h→1D, 4h→1W), és Telegram-jelzés a robotból a 4h, 1D és 1W CRT-re. CSAK JELZÉS: kört nem nyit, TP-t, DCA-t és méretet nem változtat." },
    { v: 5.22, note: "Zsófi (2026-12-24 11:02–11:11: „Legkésőbb 74.5nél vissza fog esni minimum 71.6ig az ár.” · „71.65ön a 80 százaléka zár.” · „használja a robot az ictprofilt, amikor az egyértelmű” · „csakis a fő stratégia mentén”). 1) DCA UTÁNI TP (tpDca): a kártya megadhatja, hogy a k-adik DCA töltése után hol és mennyit zárjon a kör. 2) ICT-PROFIL (harm.prof): London vége után a robot megnevezi a napot; ha London felfelé tört és az ázsiai csúcs fölött zárt, a bent lévő kártyás long 0,3–1 %-kal a londoni csúcs mögötti TP-je a csúcs elé kerül New York-i 17:00-ig (mérés: HYPE, BTC, ETH, mindkét félévben jobb). Új kört nem nyit, DCA-t és méretet nem változtat, a tpmin szint alá nem megy. A többi profilra nincs mért előny, ezekre nem tesz semmit." },
    { v: 5.21, note: "Zsófi (2026-12-24 10:50: „Igen, csináld most.”) SPOT ÉS OI NAPLÓ (csak napló, a kereskedést nem változtatja): a robot az OKX HYPE-USDT spot vételeit és eladásait is naplózza 5 percenként (of-HYPE-USDT-5m.jsonl), és a határidős termékek 5 perces soraiba beírja a nyitott állományt (oi0 = a gyertya elején, oi = a végén, HYPE-ban). Cél: később mérhető legyen, hogy egy mozgás mögött spot vétel vagy csak tőkeáttétel van. Jelet, belépőt, méretet nem ad." },
    { v: 5.19, note: "Zsófi (2026-12-24 08:28 és 10:07: „a meglévő kereskedéseket is figyelembe kellene vennie” · „Jelre 14 hype … a méret a gond, ellene megy a könnyű dcázásnak, pedig az a szabály”). 1) KIS BELÉPŐ JELRE (harm.kb): a nagyon erős jelre nyíló kör a kártya kis méretével nyit, a függő limit és a DCA-i a saját, nagyobb méretükkel maradnak. 2) MÉRET CSÖKKENTÉSE KÉRÉSRE (meret): a jelre nyílt kör egyszeri csökkentése piacon. 3) A robot saját köre (ha a kártya engedi) nem megy szembe a bent lévő kártyás körrel annak TP1-e előtt. 4) A kártya Telegram-üzenete a jelre vonatkozó szabályokat is kiírja. Mind csak a kártya engedélyével; a már nyitott körök és a visszateszt nem változnak." },
    { v: 5.18, note: "Zsófi (2026-12-24 08:48: „A limiteltűnést megnézted?”) – RÉSZ-TP UTÁN A LIMITEK KINT MARADNAK: eddig a DCA-őr minden csökkenésnél levette az azonos oldali nyitó limiteket a következő 5 perces zárásig. Mostantól a kártya függő belépői és a nyitva maradt kártyás kör DCA-ja a helyén marad; csak a teljesen lezárt kör DCA-ja kerül le. A stratégia és a visszateszt nem változik." },
    { v: 5.17, note: "Zsófi (2026-12-24 08:11: „szinte alig kereskedünk le bármit. Ha igen, azt nagyon kicsiben. Erre lenne jó a robot jó jelekkel” · 2026-12-22 09:33: „a kártya mellett mehetne a robot, persze tiszteletben tartva a kártyát”) – A ROBOT A KÁRTYA MELLETT: csak a kártya engedélyével (sajat.k). A robot saját körei is nyílnak, de csak a kártya irányába és a kártya célja alatt; méret × k. A kártyás és a saját körök krach-kerete és áttétkorlátja külön számolódik, egyik sem veszi el a másik DCA-it. Hírre továbbra is csak a kártya evt engedélyével nyit. Kártya nélkül és a visszatesztben semmi nem változik." },
    { v: 5.16, note: "Zsófi (2026-12-24 07:09–07:31): „arról volt szó, hogy kiegészítjük a meglévőt” · „A formaváltást a kereskedéses jelzéseknél is nézni kell.” – A MEGLÉVŐ KÖR A LÁNC: csak a kártya engedélyével (harm.egy), NAGYON ERŐS harmonikus jelre. 1) Azonos irányú jel: a bent lévő kör első DCA-ja (vagy legfeljebb egy belépőnyi láb) jön a jel árán, ha az jobb az átlagnál és a belépőtől 5 $-on belül van; a mélyebb DCA-k fixek. Amíg azonos irányú kártyás kör nyitva van, a jel nem nyit külön kört. 2) A TP1-en lezárt rész a részzárásnál legalább harm.re %-kal jobb áron, jelre visszatöltődik (legfeljebb egy teljes belépőre), és ugyanaz a TP1 újra él. 3) Ellenirányú jelre a TP1 korábban is zárhat, de csak a setup tpmin szintje fölött és nyereségben. 4) FORMAVÁLTÁS: a forma neve is a jel része – ha a Gartleyből AB=CD lesz, új jelzés (üzenet és kereskedés is); a jelre nyílt lánc céljai a forma új csúcsát / alját követik. A visszateszt nem változik." },
    { v: 5.15, note: "Zsófi szabályai (2026-12-24 00:44–01:19) – A CSÚSZÓ LÁNC: csak a kártya engedélyével (harm.lanc), NAGYON ERŐS harmonikus jelre. 1) A jel áránál nyit; a függő azonos irányú limit („a 74es limit váljon a dcajává”) és annak DCA-i a lánc lépcsői. 2) TP1 60 %, TP2 25 %, 15 % bent marad; mínuszban soha nem zár. 3) A TP fix szinten és erős jelre is teljesülhet. 4) DCA után a forma teteje / alja a cél, 2 DCA után részzárás erős jelre. 5) A részzárás árától a lánc ugyanazokkal a távolságokkal újraindul, és csak a lezárt részt pótolja; az első DCA jelre jön. 6) Azonos irányban új lánc csak 5 $-ra. 7) A nyitott kártyás kör 5 $-on belül: a kisebb DCA-ja előrejön (azonos jel), vagy a forma TP2 / TP3 szintjére kerül (ellenirányú jel), a TP nem változik. 8) TP1 a közép előtti résnél, ha van. A visszateszt azonos az 5.14-gyel." },
    { v: 5.14, note: "Zsófi kérései (2026-12-23 21:49 – 12-24 00:18: „írja ki és riasszon” · „mindegyik harmonikus fornát, az a dolga” · „Kereskedni is kellene ezekkel, valamelyik kereskedéstípusunkhoz hozzárendelve.”). 1) HARMONIKUS RÉTEG a charton: minden forma, három TP (közepe / rövidebb oldal OB-törzse / forma széle). 2) TELEGRAM: harmonikus forma, ERŐS (+ RSI-KDJ + order flow) és NAGYON ERŐS (+ order flow + a tegnapi 1D teteje / alja kiszedve) jelzés, kész tervvel. 3) HARMONIKUS KÖR a söprés utáni kártyabelépő mintájára, csak a kártya engedélyével (harm): piaci belépő, két DCA (1 : 1 : 2), TP 40 / 50 / 100 %, DCA után a forma teteje / alja a cél; irányonként egyszerre egy. 4) JAVÍTÁS: a söprés utáni és a hegy-kör order flow előzménye nem csak 50 óra – eddig egy ilyen kör ~38–50 óra után eltűnt volna a stratégiából, és a robot lezárta volna. A visszateszt azonos az 5.13-mal." },
    { v: 5.13, note: "Zsófi döntése (2026-12-23 09:32–09:34: „A 65.3as egyórás zárás szerintem kis idő.” · „Kódmódosítás kell, figyelnie kell a 4h, 1dt is.”). 4 ÓRÁS ÉS NAPI ZÁRÁS A KÁRTYÁN: a kártya köréhez 4 órás és napi érvénytelenítő szint is adható (eddig csak 1 órás volt). Ha a 4 órás vagy a napi gyertya a szint túloldalán ZÁR, a fix TP-k helyett dinamikus TP él (az első 15 perces RSI-KDJ ellenjel, csak nyereségben). A kanóc nem számít. HORGONY (11:10: „Ha nagy esés van, mindig a legalsó long a horgony. Ha ez feljebb van, kiszedheti.”): a kör megadott részét a dinamikus TP nem zárja, amíg ez a legalsó nyitott kártyás long; ha lejjebb már nyitva van egy másik, ezt egészben kiszedheti, csak nyereségben. A horgony legfeljebb az eredeti belépő 40 %-a (11:18), a DCA-k nem számítanak bele. Ahol a kártya nem ad ilyet, minden bitre azonos a v5.12-vel." },
    { v: 5.12, note: "Zsófi döntése (2026-12-23 06:31–06:41: „És ezt miért nem lehetett azonnal?” · „Igen, írd meg.”). EGY 5 PERCES GYERTYÁN BELÜL TÖBB KÁRTYA: eddig gyertyánként egy kártya mehetett ki azonnal, a következő a zárásig várt. Most egymás után többen is, és gyertya közbeni töltés után is: a robot az OKX töltéseit előbb elkönyveli, és csak akkor teszi ki a kártyát, ha a könyvelt méret pontosan egyezik a tőzsdeivel (különben 3 próba után a zárásig vár). Az új kártyába átmásolt limit nem nyit még egyszer ott, ahol a köre már nyitva van. ESEMÉNYKERESKEDÉS A KÁRTYA MELLETT (07:45: „Lesz ma eseménykereskedés is, azt be kellene iktatni valahogyan.” · 08:16: „Igen.”): ha a kártya engedi (evt: méret és irány), az amerikai adatoknál élő kártya mellett is nyílhat eseménykötés, a v4.83 szabályaival; a mérete a kártyáé, nem a stratégiáé. A stratégia szabályai nem változtak (h18 446 066 $, h24 1 414 941 $ – azonos)." },
    { v: 5.11, note: "Zsófi döntése (2026-12-22 23:12–23:24: „Az a célom, hogy a robot azt lássa, amit én.” · „Most is megírhatod.” · „Most is feltölthetjük.”). NYÍL ÉS VONALA: 1) a rajzolt nyíl a saját színű vonalához tartozik: akkor él, ha az ár 15 perces záróval átment a vonalon, és érvényét veszti, ha záróval visszatöri. 2) Ha felfelé és lefelé is van élő nyíl, mindkettő lehetséges út, a robot egyik irányt sem tiltja (eddig a legutóbb rajzolt nyíl döntött). Mérés (12-02 – 12-22, a rajzok időhű állapotával, kártya nélkül): 11 133 $ → 16 504 $, legnagyobb visszaesés −3 528 → −2 882 $. Rajz nélkül a stratégia bitre azonos a v5.10-zel. 3) A már ismert kártyák nem esnek ki a robot memóriájából, amikor új jön (eddig az utolsó 20 maradt; egy régi, saját kör utólag nyitottnak látszhatott volna). Amíg Elemzés kártya él, a robot csak azt kereskedi, ezért addig ez nem változtat." },
    { v: 5.1, note: "Zsófi kérése (2026-12-22 17:35, 21:29–21:31: „Csak ilyen lassússággal ezt nem lehet.” · „Olyan későn teszi ki?” · „Most írd meg.”) – AZONNALI KÁRTYA (v5.10). 1) A robot 10 mp-enként nézi a kártyát, és az átvétel után rögtön kiteszi az új TP-t, DCA-t és belépőt (eddig a következő 5 perces zárásnál, az új TP pedig még egy gyertyával később). Ha a szinten az ár már túl van, sima limitként megy: a szintnél rosszabb áron nem tölt. A gyertya közbeni töltéseket a tőzsde saját adata alapján könyveli. 2) Gyertyánként egy kártya; ha a gyertyán belül már volt töltés, a kártya a zárásig vár. 3) A nyitott kör nyitó kártyája nem eshet ki az utolsó 20-ból (2026-12-22 15:35: emiatt zárta le a robot tévesen a longot). 4) Gyertya közbeni indítás vagy gombnyomás nem adja vissza piaci áron a közben teljesült DCA-t. 5) Egy hosszabb ciklus miatt nem marad ki a zárás utáni ciklus. 6) A módosító kártyán megadható, pontosan melyik nyitott kört írja át (eddig mindig a legutóbb nyíltat, több nyitott longnál ez a rossz kör is lehetett). Kártya nélkül a stratégia bitre azonos a v5.09-cel." },
    { v: 5.09, note: "Zsófi döntése (2026-12-21 20:11–21:12: „De akkor 72nél is belép majd, nem?” · „Oké.” · „Lehet, hogy a nyílhegynél is nézni kellene ezeket?” · „Igen, aztán ha jó, bekerül.”). 1) A söprés-megerősítéses kártyabelépő (pl. a fő short a 73,20–78 zónában) csak akkor nyílik, ha a 15 perces ZÁRÓ is a zónán belül van – egy hosszú kanóc után (csúcs a zónában, záró 72-n) nem lép be. 2) Kártya TP-biztosíték: ha egy TP a belépő (módosításnál az átlagár) rossz oldalára esik vagy a díjakon belül van, az a TP kimarad, és a következő lesz az első. 3) A Hegy + RSI-KDJ kör csak elnyelő deltánál nyílik (a lezárt 15m delta a belépő irányába mutat); mérés 99 nap order flow-n: szélső RSI-KDJ + a mozgás irányába mutató delta után a fordulós belépő rendre ellenünk ment. 4) A robot a kártya minden árát (belépő, DCA, TP, stop, érvénytelenítés) akkor fogadja el, ha a mostani ár fele és kétszerese között van (eddig belépő/TP ±20 %, DCA/érvénytelenítés ±40 %) – a rács mély long körei (44-ig) és a magas short (82,31) így 41,2 és 88 között együtt élnek; az elírást továbbra is megfogja. Ellenőrzés: kártya nélkül a stratégia eredménye bitre azonos a v5.08-cal." },
    { v: 5.08, note: "Zsófi döntése (2026-12-21 16:32–16:36: „Pontosan így, mehet.” · „Mindent csinálj meg.”). JAVÍTÁS: az Elemzés kártya módosítása (upd) eddig a nyitott kör TP-lépcsőjét elölről indította, így egy már teljesült TP (pl. a 16:15-kor teljesült 67,23-as TP1) újra élesedett, és az ár visszatérésekor a maradék egy részét ott újra lezárta volna. Mostantól a módosítás új lépcsőjéből kimarad minden szint, amelyen a kör már zárt. Ellenőrzés: kártya nélkül a stratégia eredménye bitre azonos a v5.07-tel (18 hó 448 979 $, 2 év 1 445 619 $); próbakártyán (long 87,01, TP1 88,05, módosítás a TP1 után) a régi kód 2026-11-04 15:05-kor másodszor is zárt 88,05-ön (7,2 HYPE), az új nem." },
    { v: 5.07, note: "Zsófi döntései (2026-12-21 13:36–13:37: „Ha lejjebb megy az átlagár, illetve az ár, akkor majd ha szükség lehet dinamikus tpre is ám.” – „B”; 13:52–13:53: a nagyobb megbízások – „Igen.”). 1) Elemzés kártya: u.dynLeg = k – ha a létra k-adik DCA-lába töltött, a fix TP-k MELLETT a dinamikus TP is él (az első 15 perces RSI-KDJ ellenjel, ha a kör a valódi átlagárhoz képest legalább 2 × (maker + taker) nyereségben van), az érvénytelenedéstől függetlenül; mínuszban soha nem zár. Új körre és módosító kártyával (upd) a nyitott körre is megadható. 2) JAVÍTÁS: a módosító kártya (upd) eddig nem írta át a dinamikus TP-t és a stopot, mert a sor egy megjegyzés végére csúszott (a mostani köröket nem érintette: módosító kártyán nem volt dinamikus TP vagy stop). 3) Telegram: a kártyaátvétel szövege a söprés-megerősítéses belépőt külön jelöli („SÖPRÉS UTÁN (zóna …; nem limit)”), és kiírja a DCA utáni dinamikus TP-t. 4) MÉLY KÖNYV NAPLÓ: a robot percenként lekéri a nyilvános OKX-könyvet (legfeljebb 5000 szint, kulcs nélkül), és 0,05 $-os sávokban menti a falakat (a sáv ≥ 5 × az oldal mediánja, oldalanként a 12 legnagyobb), a lefedett tartományt és a ±1 / 2 / 5 %-os mélységet; óránként feltölti a privát tárolóba (naplo/<robot>/konyv/). Kereskedni nem kereskedik belőle – pár hét adat után mérjük, hogy az ár odamegy-e a falakhoz (és az inverzét), illetve elhúzzák-e őket. Ellenőrzés: a stratégia eredménye bitre azonos a v5.06-tal (18 hó 448 979 $, 2 év 1 445 619 $); próbakártyán (long 80 → DCA 75 / 70, dynLeg 1) a dinamikus TP 2026-11-13 13:10-kor 74,254-en zárt nyereségben (átlag 73,75), új körként és módosító kártyával is." },
    { v: 5.06, note: "Zsófi döntése (2026-12-21 10:21–10:23: „Főméret short söprés utános.” · „Kódváltoztatás.”). Elemzés kártya: új belépőfajta, a SÖPRÉS-MEGERŐSÍTÉS (setup kind = \"sopres\"). Nem limit: a kör csak 15 perces záráskor nyílik, a záróáron, ha az a gyertya a megadott zónában kisöpörte az előző 24 óra csúcsát (shortnál) vagy alját (longnál), vagy egy megadott szintet (pl. 72,088), és visszazárt alá/fölé, miközben az élő order flow szerint a söprés gyertyáján a delta a söprés irányába mutatott (short: a vevők voltak többen – fent elnyelték őket) és a volumen legalább kétszerese az előző 24 óra 15 perces mediánjának. A DCA-k közül csak a belépőn túliak maradnak. Mérés (99 nap order flow, 2026-09-13 – 12-21): a 24 órás csúcs ilyen söprése után 49 esetben 4 óra múlva az ár mediánban 0,65 %-kal lejjebb volt (63 %), 8 óránál 65 %; a tükre (aljsöprés → long) nem volt jobb a véletlennél. A robot az élő order flow naplójából számol; a visszatesztben nincs order flow, ott ez a belépő nem nyílik – a stratégia eredménye bitre azonos (18 hó 448 979 $, 2 év 1 445 619 $). Próba a valódi order flow adaton: short söprés 2026-11-03 14:55 (86,418 söprés, delta +13 269, volumen 44 791 ≥ 2 × 9 782), long tükör 2026-11-02 13:40. JAVÍTÁS a v5.05 leírásában: egy számlán a legmélyebb pont 32 % (az alap 34 %), nem 49 / 51 % – a korábbi ellenőrző szkript a párnát kétszer számolta." },
    { v: 5.05, note: "Zsófi döntése (2026-12-20 19:59–21:58: „Egymás mellett most mennyi kereskedéstípus megy? Mert ha van megbízhatóbb, akkor azt kellene nagyobb mérettel.” · „Mérd le a 6 legbiztonságosabbat nagyobb mérettel.” · „Igen.”). A 6 legmegbízhatóbb típus – Gyors esés long (DCA), Mintakereskedés, CME gap long, Szerkezet long, Relatív erő long, Gapzárás DCA – kétszeres mérettel (a DCA-lábak is), a többi típus változatlan. Mérve (élőhű): 18 hónap 334 903 → 448 979 $, 2 év 897 389 → 1 445 619 $, mélyebb zuhanás 823 128 → 1 290 546 $, tükörpiac 95 094 → 113 196 $, a 11 útvonalterv mindegyikén jobb; egy számlán (párnákkal) a legmélyebb pont 49 % (alap 51 %). A „csak a 6 típus” változat (1–4×) kevesebbet hozott, 4× fölött összeomlott." },
    { v: 5.04, note: "Zsófi döntése (2026-12-20 07:37–07:45: „Eztva 2 tervet meg tudod írni a robotnak?” · „Bővítsd, legyen kisebb méret is, oldd meg, hogy te meg tudd mondani neki.” · „Tehát, ha van határozott terve(i)m, akkor megmutatom neked, leelemezzük, aztán a jóváhagyásommal (itt) közlöd a robottal. Ha nincs terv, megy a saját beállításaival.”). Elemzés kártya bővítve: egy kártyán több belépő (long és short is), belépőnként limit vagy kitörés, DCA-k, stop és TP-lépcső (pl. 71-nél 60 %, a maradék 72-nél; TP1 után a maradék fut, a DCA marad); méret: a belépő láb névértéke = x × a számla tőkéje (alap 1×, fél 0,5×, negyed 0,25×; a kör legfeljebb 4 × tőke; az áttétkorlát továbbra is érvényes) – eddig a stopig vett kockázat × tőke volt (szűk stopnál ~2700 HYPE). A limit-belépő előre kimegy a tőzsdére, a TP-lépcső és a stop is. Claude-kártyák: a jóváhagyásod után Claude a privát tárolóba írja a kártyát (kartyak/Zsofirobot.json), a robot 5 percenként átveszi (ár ±20 %, méret ≤ 1×), és Telegramon jelzi. Amíg él egy belépőt tartalmazó kártya, a robot saját új körei nem nyílnak (nyílhegy, RSI-KDJ, SB-rács, gyors ág – a már nyitottakat kezeli tovább): „ha van kártyás kereskedés, akkor a robot csak azt kereskedi. Ha nincs, akkor az ő programja szerint megy.” (08:02–08:12); a lábak aránya megadható (pl. 1:2). Kártya nélkül a stratégia változatlan (a 18 hónapos visszateszt bitre azonos)." },
    { v: 5.03, note: "Zsófi döntése (2026-12-19 22:59–23:07: „Azt hittem, hogy a folyamatos nyíl útvonalterv is lehet.” · „Mindegyik folyamatos alternatíva, a ceruzás rajz is.” · „Az alternatívának is van iránya, az egy minta.” · „Ezek a robotnak mutatnak lehetséges utakat.” · „Akkor írd meg.”). A törött vonalas nyíl és a szabadkézi (ceruzás) rajz LEHETSÉGES ÚT: amíg az ár nem indul el rajta, nem ad irányt, nem tilt és nem lép be belőle (eddig a törött vonalas nyíl az első és utolsó pontja alapján egy nagy nyílként tiltott – így tűnt el 22:00 körül a 64,82-es long limit). Ha az ár eléri az első fordulóját (±0,5 %), onnan szakaszonként egyenes nyílként számít (irány, tiltás, hegyzóna-belépő, cél), fordulóról fordulóra továbblépve; több igazolt út közül a később igazolt számít. A szabadkézi rajz fordulói: legalább 1,5 %-os visszafordulások. Az egyenes nyíl változatlan. A 2 éves visszateszt nem változik (abban nincs rajz). Robot: (1) DCA-őr – ha a tőzsdén stop / TP csökkenti a pozíciót, az azon az oldalon nyitó limiteket (DCA) 15 mp-en belül leveszi (2026-12-20 05:42–05:45 a 64,886-os DCA pozíció nélkül kint maradt); (2) a befizetés nem emeli kétszer a csúcsot (Soma: 8352 helyett 6352)." },
    { v: 5.02, note: "Zsófi döntése (2026-12-18: „Annyi, hogy a robot rsikdjt használhat a megerősítéshez.” · „Elvileg, ha ez a kettő stimmel, akkor megnyithatja, csak itt gyorsnak kell lenni” · „Egy plusz dca, vagy 2.” · „Mérd le.” · „Kezelhetné egy kereskedés cseréjének is, illetve külön kereskedésként” · „B válasz.” · „Csinálhatod.”). ÚJ BELÉPŐ: ha egy rajzolt nyíl hegyét (±0,5 %) az ár az utolsó 4 órában elérte, és a 15m zárás a hegyzónában van, a nyíllal szemben elég az RSI-KDJ jel (long: RSI < 30 és J < 15 a lefelé mutató nyíl hegyénél; short: RSI > 70 és J > 85 a felfelé mutatónál) – chartminta, EMA20-őr, nyíl-, Wyckoff-szűrő és shortzóna nem tiltja; nyilanként egy kör, legfeljebb 2 DCA 6 %-onként; a zárás a szokásos (pozitív stop, fordulógyertya, TP). GYORS ÁG: a robot a 15m zárás után az adatletöltés után azonnal nyit az előző ciklusban előre számolt mérettel (külön kereskedésként); a stratégia utána ugyanezt a kört a sajátjának veszi, az erős támasznál járó ×1,5-ös méretet a rendes ciklus pótolja. Mérés 11-30 – 12-18, a rajzokkal, 2 × 17 403 $: 45 649 $ → 46 209 $, 50 → 60 kör, 16 hegy-kör mind nyerő (+1 778 $), legrosszabb lebegő −2 552 → −2 588 $; a gyors ág 1772 záráson 16/16-szor ugyanazt döntötte, mint a stratégia, a méret 14 esetben 1,6 %-on belül. MÓDOSÍTVA (15:12 – „Egytized. És plusz kör. Ez nem szól bele a maradék körökbe. Teljesen külön kereskedés.” · 15:15 – „a saját eredményét a párnába teszi”): a hegy-kör a mért méret 1/10-e (V.hegyX), nem foglal helyet, nem lép bele a többi kör krach-keretébe, nincs ×1,5 és fordított kör, az eredménye a párnába megy – a többi 50 kör így a hegy nélküli futással AZONOS; 17 hegy-kör, mind nyerő, +104 $; a gyors ág 17/17. TP-JAVÍTÁS (15:45 – „A tp eltéréshez: írd meg, mérd le.”): a stratégia a TP-n a kör VALÓDI tőzsdei átlagárához képest dönt (élesben), és csak az ehhez képest nyereséges TP-limit megy ki – 12-18 07:53-kor a tőzsdén teljesült TP-t a stratégia a saját (63,891) átlaga miatt nem zárta, és 09:00-kor visszavette. A visszatesztben (valódi átlag nélkül) minden változatlan. Telegram: a ZÁRÁS-üzenet részenként is mutatja a zárásokat." },
    { v: 5.01, note: "Zsófi (2026-12-18: „De nem úgy volt, hogy csak nagyon indokolt helyzetben shortolunk?” · „Ahogyan optimálisabb, és ismét nézd át hibára.” · „Igen.”). Hiba: az előre kitett nyílhegy-limit a töltéskori szűrők (shortzóna, Elemzés kártya, rajzolt nyíl) nélkül ment ki, így a tőzsde 4 shortot teljesített, amit a stratégia elutasított (ma −18,04 $). Javítás: a függő limit csak akkor megy ki, ha kitételkor átment minden töltéskori szűrőn, a ×1,5 méret is ekkor számol; ami előre nem dönthető el, az nem megy ki előre. A Gapzárás DCA és a Buy the first dip előre kitétele mérve, nem vettük át (5 pályán rosszabb). Mérés (záró egyenleg, v5.00 → v5.01): 2 év 978 065 → 980 756 $; 18 hó 444 753 → 448 210 $; vj-le 306 582 → 305 385 $; vj-fel 227 636 → 235 802 $; B2 154 153 → 154 562 $; upg 208 618 → 219 372 $; A 166 937 → 167 961 $; B 156 246 → 157 516 $ (párna 14 189 $); likvidáció nincs; független ellenőrző (B, 18 hó): nincs eltérés. Elutasított töltés zárása: mérve (56 324 gyertya), a limit a belépőn + 5 perc várakozás nem jobb (átlag +0,002 %, rosszabb legrosszabb eset) – marad az azonnali piaci zárás." },
    { v: 5.00, note: "Zsófi döntése (2026-12-17 este – 2026-12-18: „Dca igen meg pozitív stop, tp nem” · „B” · „csak oldd meg ezt a hibát úgy, hogy közben ne menjen el a profit zöme … a megfelelő áron legyen az entry” · „Igen.”). Az esti nyílhegy-long a stratégia 63,564-es szintje helyett piaci áron, 63,919-en töltött, és a pozitív stop a stratégia átlagához igazodva −80,05 $ valódi veszteséggel zárt. 1) Nyílhegy-belépő: a döntés és a méret az ELŐZŐ gyertya végén születik (V.nyhPre), és a robot irányonként a legközelebbi függő belépőt előre kitett LIMITKÉNT teszi ki az OKX-re – ott tölt, ahol a stratégia számol. Mérés (8 pálya, valós költséggel, záró egyenleg; eddigi visszateszt → limit előre → a robot eddigi végrehajtása, piaci a gyertya végén): 2 év 948 821 → 978 065 → 489 651 $; 18 hó 444 751 → 444 753 → 223 589 $; vj-le 304 486 → 306 582 → 305 235 $; vj-fel 213 161 → 227 636 → 252 739 $; B2 157 832 → 154 153 → 143 572 $; upg 211 981 → 208 618 → 178 886 $; A 172 533 → 166 937 → 179 986 $; B 152 400 → 156 246 → 149 686 $; likvidáció nincs; független ellenőrző (B, A): nincs eltérés. 2) Élesben a pozitív stop a kör VALÓDI tőzsdei átlagárából számol, a távolság alapú DCA-lábak (gyors szabadulás, x $ / x % létra) a valódi belépőtől; az árszinthez kötött lábak és a TP maradnak. 3) Telegram: a BELÉPÉS a robot észlelésétől számítva vár a tőzsdei töltésre; szünetben „PAPÍR – a tőzsdén NEM nyílt” üzenet jön." },
    { v: 4.99, note: "Zsófi döntése (2026-12-17 – „Nem ártana a valódi entryvel dolgozni.” … „Tehát leállít, javít.”): az első éles kör (Minta + rés long, 16:30) a stratégia szerint +22,46 $, valójában −14,41 $ lett – a robot a gyertyazárás után piaci áron 65,579-en töltött a 65,436 helyett, és a pozitív stop a stratégia belépőjéhez igazodott. 1) A stratégia minden töltést a VALÓDI költséggel számol: piaci díj 0,05 % + a Somarobot 25 éles töltéséből mért átlagos csúszás 0,04 % = 0,09 % (eddig a limites lábak 0,02 %-kal, csúszás nélkül) – így a pozitív stop kb. 0,18 %-kal az átlagár fölött van, átlagos csúszásnál nem zár mínuszban. Mérés (8 pálya, valós költséggel; záró egyenleg): 2 év 913 347 → 948 821 $, 18 hó 429 496 → 444 751 $, vj-le 278 833 → 304 486 $, vj-fel 199 451 → 213 161 $, B2 148 015 → 157 832 $, upg 188 751 → 211 981 $, A 172 923 → 172 533 $, B 149 724 → 152 400 $; likvidáció nincs. 2) A Telegram ZÁRÁS-üzenet elöl a valódi (OKX-töltésekből, díjjal) eredményt mutatja, a stratégia szerintit összevetésként." },
    { v: 4.98, note: "Zsófi döntései (2026-12-17): 1) a shortzóna FIX 81,3 $ (Zsófi horgonyzott volume profile-ja; a gép az augusztus 27-i horgonytól 81,4-et számol): alatta short csak nagyon erős jelre (1h és 4h RSI > 80, J > 100); fölötte csak egy ellenállás ELSŐ tesztjénél vagy nagyon erős jelre, többször tesztelt szint ellen soha. Ok: a v4.97 dinamikus zónája szinte mindig közvetlenül az ár fölé került, így 12-17-én egy 64,31-es nyílhegy-short nyílt a bull flag kitörésébe. 2) Párnaszámla: a párnák a cross számlán külön virtuális számlán (P) ülnek – fedezet, de a méretezésbe és a krach-keretbe nem számítanak, nem kell ki-be pakolni (config.json „parna”: a Tradingben lévő párna induláskor; minden későbbi be- és kifizetés a párnát módosítja). 3) A robot is látja a rajzaidat és az Elemzés kártyát (Robot fül, PIN): a nyíl a hegyéig a mozgás iránya – vele szemben nincs belépő, a hegyénél (±0,5 %) és azon túl a nyíl irányába sincs új kör; a kártya iránya ellen nincs belépő, a céljainál nincs új kör, a szerkezeti belépője saját körként nyílik. 4) A Telegram csak az 1 órás delta-divergenciát küldi. Mérve (v4.97 → v4.98, két párnával): 2 év 1 760 555 → 1 223 053 $, 18 hó 389 395 → 358 967 $, valós le 239 518 → 224 426 $, valós fel 284 820 → 252 242 $, B2 97 444 → 119 819 $, upg 236 262 → 176 660 $; likvidáció nincs; a független ellenőrző hibát nem talált. Kipróbálva és elvetve: tömeges skalp a párnával (B2-n és B-n likvidált; a szűkített változatok is veszteségesek), V-visszateszt belépő (5 pályán rosszabb), valódi nullszaldó (vegyes). 5) Long erős támasznál (a belépő az L sáv fölött legfeljebb 3 %-ra) × 1,25 (Zsófi döntése: „Az 1.25, aztán még amúgyis pontosodik majd a rendszer”). Mérve (v4.98 alap → × 1,25, két párnával): 2 év 1 223 053 → 1 365 197 $, 18 hó 358 967 → 400 409 $, valós le 224 426 → 221 154 $, valós fel 252 242 → 265 871 $, B2 119 819 → 124 104 $, upg 176 660 → 187 538 $, A 103 205 → 115 149 $, B 68 463 → 72 952 $; a legrosszabb pont szinte változatlan (valós le 65 → 55 %), likvidáció nincs. A K2 papíron: v4.98 + 1,5× long (többet hoz, de a valós 18 hónapon a tőke 76 453 $-ig, a 35 %-os határig mélyül). MÓDOSÍTVA (Zsófi döntése, 13:14 – „Igen”): 6) HIBAJAVÍTÁS: a golden pocket DCA-láb eddig a krach-kereten túl is megnőhetett (a 2026-12-07-i védelem a gpBud kapcsolóhoz volt kötve, ami nem élt) – a B pályán így lett egy 3 854 HYPE-os kör 118 ezer $ stresszveszteséggel a megengedett ~62 ezer helyett. Most él (gpBud). 7) A long erős támasznál × 1,5 (a védelemmel a valós 18 hónap mélypontja 113 902 $, nem 76 453). Mérve (védelem + × 1,5, záróegyenleg 99 707 $-ból): 2 év 1 210 481 $, 18 hó 563 029 $, valós le 408 272 $, valós fel 303 078 $, B2 176 956 $, upg 296 304 $, A 214 202 $, B 170 430 $; a párnából legfeljebb 13 306 $ fogy (B), a valós 2 éven 5 882 $ (2025. 04. 07.); likvidáció nincs, egy párnával sem (B). A K2 papíron: + 9 % általános méret. Kipróbálva és elvetve még: relatív erő szűrő (a 81,3-as szabály mellett már csak elvesz), célőr (a valós adaton sokat elvesz; a vj-fel és B legrosszabb pontját viszont javítja – később szűkebb változatban)." },
    { v: 4.97, note: "Zsófi döntése (2026-12-16): a nyílhegy marad (23 milliós méretezés), de a SHORT óvatos: a program a legutóbbi, legalább 30 %-os esést indító csúcstól horgonyzott volume profile-ból számolja az ár fölötti legerősebb forgalmi csomót (most ≈ 81,4 $). Fölötte a short szabad; alatta csak nagyon erős jelre (1h és 4h RSI > 80 és J > 100), és többször tesztelt szint ellen soha. Ok: a valós visszajátszásokon a régi nyílhegy egy 43 $-os, illetve egy 148 $-os, többször tesztelt szint elleni shorttal ragadt be hónapokra. A 14 piacon és a stresszpályákon ez a pontos változat még nincs végigmérve (a hasonló, „első ellenállásteszt”-et is engedő változat a 14 piacon likvidáció nélkül, mind pluszban zárt)." },
    { v: 4.95, note: "Zsófi döntése (2026-12-15 – „maradjon a 23”): 1) nyílhegy-kereskedés: a 15m (óránként) és 1h (4 óránként) formák kitörésénél a 2. nyílhegy elé (0,15 ATR-rel) ellenirányú limit-belépő, DCA a következő hegynél és a teljes formamagasságnál, TP a kitörés pontja; 12 óra után lejár; adatközlés előtt 1 órától utána 2 óráig szünet; egy már futó kör TP-je a következő nyíl. 2) Tőketerv: a méretezés az induló tőke 23/12-szerese (Zsófinál 12 millió a számlán, 23 millióhoz méretezve; 341 Ft/USDC: 35 191 $ → 67 449 $); ha a likvidáció 15 %-on belül van, a robot Telegramon kér 11 milliót (32 258 $); a második 11 milliót Zsófi kézzel teszi be plusz kereskedésre. Mérés (14 piac, 341 Ft/USDC, 12 millió + 23 millióhoz méretezve, a löket a mérésben is likvidációs közelségnél): valós 18 hó 505 454 $, 2 év 1 834 069 $, mélyebb zuhanás 1 823 615 $, tükör 223 801 $, A 126 801 $, B 32 133 $, B SOW 11 862 $, B2 43 677 $, B UT 20 864 $, B2 UT 26 115 $, C1R 112 738 $, C1D 65 525 $, C2R 118 518 $, C2D 75 958 $; likvidáció sehol, a harmadik rész (az utolsó 11 millió) sehol nem kellett; a legmélyebb pont a befizetett tőke 31 %-a (B SOW). Soma robotja ugyanígy tagolva (6 400 USDC: 2 259 indulás, 2 071 löket, 2 071 tartalék): valós 18 hó 31 873 $, 2 év 118 761 $, likvidáció sehol. Elvetve: mentő DCA (likvidáció a 18 hónapon), 28 és 34 milliós méret (34-nél a B2 a befizetett tőke 3 %-áig esett). Független ellenőrzés: ellenor.py, nincs eltérés." },
    { v: 1, note: "napló-indító: rács + SB (London/TNY/NY AM/NY PM), szűrők, C2, vészfék 20 %, tick-átütés, csúszás" },
    { v: 1.1, note: "javítás: TP1 a legközelebbi vastag egyezésvonalon (mai terv), pozitív SL 1 $ nyereségtől (nem swing)" },
    { v: 1.2, note: "extrém visszafordulás izolált kereskedés az SB számlán (RSI 15m+1h 20/80, J 15m; GP 9–10/10; 2 DCA; margin ≤ 10 %, +20 $ védelem)" },
    { v: 1.3, note: "rács: számlánként és irányonként cross + izo; az izo kör az utolsó cross indulása után, a cross méretével" },
    { v: 2, note: "6 számla (5 rács + SB), 17 000 $ / számla" },
    { v: 2.1, note: "extrém izo jel: 15m RSI 20/80 + 1h RSI 30/70 + 15m J (C változat, az 55 napos valódi adat alapján)" },
    { v: 2.2, note: "az egyezésvonalakba (DWM) a heti és a havi zárás is bekerül; az ICT-ablakok hétvégén is futnak" },
    { v: 2.3, note: "rács: a napközben felszabadult számla azonnal a lánc végére áll; a swing-maradékot tartó számla nem kap új rács-kereskedést (a várakozó lánc a többi számlával újraépül)" },
    { v: 2.4, note: "silver bullet: DCA legalább 1 × 15m ATR-re, csak vastag (n ≥ 6) vonalon; DCA után a TP átlagár + ½ ATR; lábak 1/1/1/2" },
    { v: 2.5, note: "új: RSI kereskedés (F változat) az Al4-en – 15m RSI 30/70 + J 15/85, előző 4h alj/tető áttörve, 4h RSI 35/65; cél az előző 1h; DCA 4h jel és napi alj/tető; végső kilépés 5 $-ral a 2. DCA után. A napló a v2.4-es SB-vel és az RSI-vel újraszámolva" },
    { v: 2.6, note: "SB javítás: a belépő 0,1 ATR-rel a vonal előtt; ha az ablakban nincs 15m FVG, az ablak után a nyitás FVG-je a jel. A napló ezzel újraszámolva" },
    { v: 2.7, note: "SB rész-TP: TP1 a legközelebbi másik ablak FVG-je (60 %), utána pozitív stop, a maradék az eredeti célig (TP2); ha a TP1 előtt DCA jön, a régi szabály (átlagár + ½ ATR, egyben). Ez váltja a korábbi ablakváltáskori TP-átírást. A napló ezzel újraszámolva" },
    { v: 2.8, note: "rács swing-cél: a rajzolt nyíl nem cél (több idősík formái); a jelöltek közül a legközelebbi, amelyik az átlagártól legalább 10 $-ra van, ha nincs ilyen: átlagár ± 10 $. A napló ezzel újraszámolva" },
    { v: 2.9, note: "hibajavítás: a rács láncában egy messze beragadt kereskedés nem tolhatja a többiek TP1-ét a sajátjuknál 1 rácsköznél (3 $) messzebb. Extrém izo lazítva (az 55 napon mérve): 15m RSI < 25, 1h RSI < 40, 15m J < 10 (short: > 75, > 60, > 90). Új Papír-nézet: Összimuláció (55 nap + élő). A napló ezzel újraszámolva" },
    { v: 3.0, note: "SB javítás (Zsófi): 1-1-2-4 láb, DCA-k legalább 3 $-ra; méret: ha minden láb kitelt és még 3 $-t megy, a veszteség ≤ az SB-számla 5 %-a; nincs short Wyckoff-akkumulációban / long disztribúcióban, és a rajzolt nyíllal szemben sem; nincs futtatott maradék (egy TP); pozitív stop ½ ATR (min. 0,3 $) nyereségtől; az ablak után a TP a közelebbi mai vagy tegnapi ablak-FVG; a napló a kezdetétől ezzel újraszámolva" },
    { v: 3.1, note: "SB EMA20-őr: nincs short, ha a napi zárás a napi EMA20 fölött van (a 18 hónapos teszten a két beragadt shortot megfogta); a napló a kezdetétől ezzel újraszámolva" },
    { v: 3.2, note: "nincs swing sehol: a rácsban az egyedül futó és a legtávolabbi kereskedés sem swing (TP1-nél egyben, több kereskedésnél 60/25/15 %), mindegyik pozitív stopot kap; az extrém izo is pozitív stopot kap ½ ATR (min. 0,3 $) nyereségtől; a napló a kezdetétől ezzel újraszámolva" },
    { v: 3.3, note: "az RSI-kereskedés (Al4) kikerült; a pozitív stop valóban pozitív: az átlagár + 2 × piaci díj + csúszás + 0,1 $ (rács, SB, extrém izo); a napló a kezdetétől ezzel újraszámolva" },
    { v: 4.0, note: "új felosztás (18 hónapos teszt): a régi rács és az extrém izo kikerült; Fő + Al1–Al4 = SB-rács (körkörösen, számlánként irányonként 2 kör, kör-kockázat 25 %); SB-számla = biztos belépők: SB nagy mozgás után és 4h gapzárás (1h supertrend + PD egyirányú), DCA 1d/4h order blokkon ≥ 4 $, TP ≥ 1 $ szint, a teljes pozíció ≤ 170 000 $; a napló a kezdetétől ezzel újraszámolva" },
    { v: 4.1, note: "javítás: az SB-rács körei a saját számlájukon (Fő, Al1–Al4) könyvelődnek – a teljes 102 000 $ látszik; a „❗” gomb: csak a lezárt rajzok számítanak, a lezárás pillanatától (nyíl = irány, vízszintes vonal/sugár = DCA-jelölt); a napló a kezdetétől ezzel újraszámolva" },
    { v: 4.2, note: "az SB-rács számláin (Fő, Al1–Al4) RSI-KDJ + alakzat körök is: 15m RSI < 30 és J < 15 + egyirányú 1h chartminta (short: > 70, > 85), piaci belépő, DCA 1d order blokkon ≥ 4 $ (1-1-2-4), TP a legközelebbi szint ≥ 0,3 $-ra, pozitív stop, EMA20-őr; egyirányú volumendivergenciánál ×1,5 méret; a rajzolt nyilak hegye TP-jelölt (fordulópont); számlánkénti likvidáció a szimulációban (a 18 hónapos teszten 35 %-os kör-kockázatnál a 2025.10.10-i kanóc likvidálta volna az Al2-t – ezért marad 25 %, állítható), teljes kitöltésnél legfeljebb 10× áttét, átpakolási figyelmeztetés (összeomlás-próba: long −50 %, short +30 %); a napló a kezdetétől ezzel újraszámolva" },
    { v: 4.3, note: "kör-kockázat 50 % összeomlás-korláttal: egy új kör csak akkora lehet, hogy a számla egyirányú körei együtt is túléljenek egy −50 %-os esést (long) / +30 %-os emelkedést (short), a tőke 90 %-áig (18 hónapos teszt: +47 946 $, likvidáció és mínuszos hónap nélkül); az átpakolás dátummal rögzül és csak onnantól számít (a kezdőegyenleget nem írja át); a figyelmeztetés csak olyan forrásszámlát javasol, amelyik utána is bírja a saját köreit; a napló a kezdetétől ezzel újraszámolva" },
    { v: 4.4, note: "a volumendivergencia már 3 gyertyán is számít (3 egymás utáni magasabb csúcs / alacsonyabb mélypont csökkenő volumennel, 1h): az egyirányú körök ×1,5 mérettel (18 hónapos teszt: +48 385 $, 14 helyett 46 ilyen kör); a chartra új jelölők: CRT 3 gyertyás minták, 3 gyertyás volumendivergencia, Wyckoff-tartomány fázisokkal; HYPE mellett a BTC/1000 és az eltérés tőle; a Papír Elemzés fülön kereskedéstípusonkénti táblázat; a napló a kezdetétől ezzel újraszámolva" },
    { v: 4.5, note: "számlák: 2 rácsszámla (Fő, Al1) × 42 500 $ + SB 17 000 $ (Al2–Al4 0 $) – a 18 hónapos teszten +102 371 $, legnagyobb visszaesés 36 425 $, likvidáció nélkül; a rajzolt nyilak lezárás (!) nélkül is számítanak a rajzolásuk pillanatától, és már nem tiltanak belépőt – csak TP-jelöltek (fordulópont); a napló a kezdetétől ezzel újraszámolva" },
    { v: 4.51, note: "javítás: a régi, egyetlen SB számlára méretezett likvidációs ellenőrzés a 18 hónapos és a 180 napos nézetben hamisan „likvidálta” a Fő/Al1 köröket (az összes alszámla pozícióját a 17 000 $-hoz mérte), ami a vészféket is beindította; most csak a számlánkénti likvidáció számol – a 18 hónapos eredmény így +102 371 $; a napló újraszámolva" },
    { v: 4.52, note: "Gann v2: csak a nagy csúcsoktól/aljaktól számol, súlyozva, a hónap 2-a is benne; IDŐ-tényező csak az erős Gann-ablakban (több vetítés egybeesése) (önmagában −736 $ a 18 hónapos teszten, elhanyagolható); a holdfázis és a Merkúr-retrográd csak információ. Minden rajz jelként számít a rajzolásától: vízszintes vonal, Fib-szintek, csatorna, trendvonal (DCA-/TP-jelölt), a Long/Short doboz célja TP-jelölt. A normál méret 10 %-ánál kisebb kör nem nyílik (18 hónapos teszt összesen: +103 121 $, likvidáció nélkül). A napló újraszámolva" },
    { v: 4.53, note: "Zuhanásőr: ha az ár 1 órán belül 6 %-ot megy ellenünk, a DCA-lábak nem töltenek, hanem az első fordulójelre (5m gyertya a mi irányunkba zár az előző csúcsán/alján túl) piaci áron, az alján. A DCA-lábak távolsága az előző láb árának 6 %-a a fix 3 $ / 4 $ helyett. 2 éves teszt (2024.12–2026.12): +196 878 $ (v4.52: +162 006 $); a legmélyebb pont számlánként 5m-en a tőke 51 %-a (v4.52: 3 %, 2025.10.10.); a 10.10-i zuhanás 10 / 20 %-kal mélyebb változatán sincs likvidáció (v4.52-vel mindkettőn likvidáció). A napló újraszámolva" },
    { v: 4.54, note: "Gyors esés long: 1h záráskor, ha 24 órán belül ≥ 12 % vagy 48 órán belül ≥ 15 % volt az esés a csúcstól, long kör nyílik piaci áron a Fő/Al1 számlán (RSI-KDJ-szerű méretezés, 6 %-os DCA-létra, zuhanásőr), cél +3 %. Egyszerre legfeljebb 2, 4 óránként legfeljebb 1. 2 éves teszt: +387 550 $ (v4.53: +196 878 $), a legmélyebb pont változatlan (51 %), a 10.10-i zuhanás 10/20 %-kal mélyebb változatán sincs likvidáció; a küszöb az 1. évből választva, a 2. évben vakon is pozitív. A napló újraszámolva" },
    { v: 4.55, note: "Felosztás: az SB számla 17 000 $-ja a Fő és az Al1 közt elosztva (51 000 + 51 000 $, SB 0) – a Biztos kör 2 év alatt csak +9 041 $-t hozott. 2 éves teszt: +460 900 $ (v4.54: +387 550 $), a legmélyebb pont változatlan (51 %), a 10.10-i zuhanás 20 %-kal mélyebb változatán sincs likvidáció. Az SB 0 egyenlegénél Biztos kör nem nyílik, az SB-rács körei a Fő/Al1-en futnak. Az OKX-en az átvezetés kézzel történik. A napló újraszámolva" },
    { v: 4.56, note: "Időkorlát: a 14 napnál régebben nyitott DCA-s kör célja az átlagár + díjak (nullszaldós kiszállás az első visszatéréskor, a messzi TP helyett); DCA után is ez marad. 2 éves teszt: realizált +469 768 $ (v4.55: +460 900 $), a 12.02-i nyitott körrel együtt +426 100 $ (v4.55: +417 232 $); a piaci kényszerzárás rosszabb volt (+347–376 ezer). A napló újraszámolva" },
    { v: 4.57, note: "1) DCA a friss golden pocketre: ha a mostani ár alatt (long) / fölött (short) legfeljebb 8 %-ra van friss (érintetlen), legalább 8/10-es GP, a következő DCA-láb oda kerül (a vonal elé), akkora mérettel, hogy az átlagár ≈ 1 %-ra a GP fölé kerüljön (felső határ: a hátralévő tervezett lábak). 2) Tehercsökkentés: a 14 napnál régebbi kör a visszapattanásokon leadja a legutóbbi DCA-lábakat (a töltési áruk fölött 1 %-kal); a leadott láb 3 %-kal mélyebben, 1,5× mérettel újra kihelyezve (legfeljebb 10× tőkeáttétig). 3) Sell the first bounce / buy the first dip: nagy mozgás (≥ 12 % / 24 h vagy ≥ 15 % / 48 h) után 72 órán belül a mozgás 0,618-as visszapattanásán ellenirányú DCA-s kör, cél az alj / csúcs újratesztje. 2 éves teszt: +564 620 $ (v4.56: +426 100 $ a nyitott körrel), beragadt kör nincs, legmélyebb pont 49–51 %; a 10.10-i zuhanás 10/20 %-kal mélyebb változatán és a tükrözött (2 évig eső) piacon sincs likvidáció (a v4.56 a tükrözött piacon likvidálódott). A napló újraszámolva" },
    { v: 4.58, note: "Zsófi, 2026-12-03: 1) Dinamikus TP: az RSI-KDJ-csoport köre (RSI-KDJ, gyors esés, buy the first dip / sell the first bounce) zár, ha legalább 1 %-os nyereségben van, és a lezárt 15 perces gyertyán ellenirányú KDJ-jel jön (long: RSI > 70 és J > 85, short: RSI < 30 és J < 15). 2) Reverse: ilyenkor – és a rendes TP-nél is, ha ott ellenirányú KDJ-jel van – a zárással egyszerre teljes méretű, ellenirányú DCA-s kör nyílik ugyanazon a számlán. 3) Nagy 4h gapzárás: ha az ár bezár egy legalább 1 ATR-es 4 órás rést, a záródás irányába DCA-s kör nyílik (gap fölülről zárva → short, alulról → long), a Fő/Al1 számlán. Pozitív stop nincs (mérve rontott: −37 000 $). 2 éves teszt fundinggal: +638 464 $ (v4.57: +536 066 $), mindkét év jobb, beragadt kör nincs, legmélyebb pont 49 %; a −61 % / −71 %-os stresszen +593 / +599 ezer $, likvidáció nincs; a tükrözött piacon +313 ezer $ (v4.57: +290 ezer). A napló újraszámolva" },
    { v: 4.59, note: "Zsófi, 2026-12-03 („mint egy dallamra táncolni”): 1) Felpattanásos reverse: a KDJ-csoport köre (és a reverse kör maga is) zár, ha legalább 0,5 %-ot ment a javára és a lezárt 15 perces gyertya fordulót mutat (hosszú kanóc a mi irányunkban és a záróár a gyertya túlsó felében, vagy elnyelő gyertya); a zárással egyszerre teljes méretű ellenirányú DCA-s kör, ugyanazokkal a biztonsági szűrőkkel, mint a rendes RSI-KDJ belépő (nincs short, ha a napi zárás az EMA20 fölött van; Wyckoff-fázis). 2) Csésze + jobb oldali gapzárás short: ha egy régi (≥ 3 napos), érintetlen 1h rést a csésze jobb oldala zár be (a csésze ≥ 12 % mély, a rés a felső negyedében), 6 órán belül az első 15m fordulógyertyára short, cél a fül alja (perem − 0,382 × mélység); a fül aljánál long a csésze irányába, TP1 = a jobb oldal mélysége. 3) Rész-TP: a KDJ-csoport köre a TP-n 50 %-ot zár, a maradék pozitív stoppal fut a 2. célig. 4) 1D mintacél-forduló: a legalább 30 napos, ≥ 25 %-os mért távú 1D alakzat (háromszög, ék, megafon, csatorna, fej-váll, csésze, dupla alj/tető) kitörési céljának első elérésekor az első 1h fordulógyertyára ellenirányú DCA-s kör, cél a mozgás 0,382-es visszahúzása (a gyors kilépések ezekre nem vonatkoznak). 2 éves teszt fundinggal: +934 174 $ (v4.58: +639 828 $), mindkét év jobb; a −71 %-os stresszen +927 128 $, a tükrözött (eső) piacon +333 100 $ (v4.58: +313 189 $); likvidáció és beragadt kör nincs. Érvénytelenítési határ az 1D körön nincs (15 %-kal mérve rontott). A napló újraszámolva" },
    { v: 4.6, note: "Zsófi, 2026-12-03 – a csésze három lehetséges forgatókönyve: a csésze + jobb oldali gapzárás jele után 14 napig 1) Ádám & Éva: ha az ár visszajön a csésze aljához (a mélység 25 %-án belül), long – TP1 a perem (nyakvonal), a maradék a rész-TP után a perem + mélységig; 2) zászló / háromszög kitörés: egy visszahúzás után az 1h zárás a perem fölött → long, cél a perem + mélység. 2 éves teszt fundinggal: +966 307 $ (v4.59: +934 174 $); a −71 % / −61 %-os stresszen +975 464 / +910 410 $, a tükrözött (eső) piacon +342 703 $ (v4.59: +333 100 $); likvidáció és beragadt kör nincs. Kis minta: 8 + 13 kör, mind nyerő. A napló újraszámolva" },
    { v: 4.61, note: "Zsófi, 2026-12-03 – Volumatic order blokk jelként: az 1D blokk (BigBeluga-minta a napi gyertyákból: rés felfelé / lefelé > 0,5 %, a blokk 1 ATR, benne a POC és a delta) csak akkor számít, ha egy akkor érvényes, azonos irányú 1W blokkal átfed (heti megerősítés). Az érvényes blokk POC-jának első érintésekor 24 órán belül az első 15m fordulógyertyára (kanóc / elnyelés) DCA-s kör a blokk irányába (bika → long, medve → short; shortnál az EMA20-őr). 2 éves teszt fundinggal: +1 000 172 $ (v4.60: +966 307 $), mindkét év jobb; a −71 %-os stresszen +1 001 280 $, a tükrözött (eső) piacon +343 130 $ (v4.60: +342 703 $); a legmélyebb pont változatlan (48 / 45 %), likvidáció és beragadt kör nincs. A heti megerősítés nélküli változat a Fő számlát 28 %-ig vitte le (2025.09.), ezért nem az került be. Kis minta: 15 kör. A napló újraszámolva" },
    { v: 4.62, note: "Zsófi, 2026-12-03 – CME gap mint jel (az ő Pine scriptje alapján): a BTC CME-ülésszünete (napi 16–17 CT, hétvége péntek 16 – vasárnap 17 CT) előtti záróár és az újranyitás közti rés (≥ 0,3 %) – a rések 82 %-a 24 órán belül kitöltődik –, az újranyitás utáni első 5 percben a HYPE-on DCA-s kör a kitöltés irányába (a BTC felfelé nyitott → short, lefelé → long; shortnál az EMA20-őr); amikor a BTC kitölti a rést, a kör zár, ha nyereségben van. A BTC árát az OKX BTC-USDT-SWAP adja (a CME határidős ár közelítése). 2 éves teszt fundinggal: +1 117 669 $ (v4.61: +1 000 172 $), mindkét év jobb, mínuszos hónap nincs; a −71 %-os stresszen +1 139 084 $; a tükrözött piacon (ahol a BTC-jel nem illik a HYPE-hoz) +339 247 $ (v4.61: +343 130 $); a legmélyebb pont változatlan (48 / 45 %), likvidáció nincs. A napló újraszámolva" },
    { v: 4.63, note: "A CME-jel küszöbe 0,3 % helyett 0,2 % (a BTC újranyitási rése legalább ennyi). 2 éves teszt fundinggal: +1 173 208 $ (v4.62: +1 117 669 $), mindkét év jobb; a −71 %-os stresszen +1 193 729 $, a tükrözött piacon +343 428 $; a legmélyebb pont 49 / 45 %, likvidáció nincs. A 0,1 %-os és a küszöb nélküli változat a normál adaton még többet hozott (+1,23 / +1,27 millió), de a tükrözött piacon a Fő számlát 2 %-ig vitte le – ezért nem az került be. A napló újraszámolva" },
    { v: 4.64, note: "Zsófi, 2026-12-03 – két új jel BELÉPŐKÉNT, fél mérettel (szakirodalom: relatív erő – Mansfield / Weinstein, Fidelity RSC, BTC-semleges alfa; V-alakú visszapattanás – sebesség és volumenváltás, SentimenTrader, Altrady; többidősíkú együttállás – Elder Triple Screen): 1) visszapattanás-minőség: ha egy ≥ 6 %-os esés aljától 6 órán belül az ár legalább a felét visszahozza, a visszapattanás óránkénti volumene legalább akkora, mint az esésé → long; ha 6–12 óra alatt negyedét sem hozza vissza gyenge volumennel → short (tükrözve emelkedés után); 2) relatív erő: ha a BTC 24 óra alatt ≥ 3 %-ot esik, de a HYPE BTC-semleges hozama ≥ +2σ (elszakad felfelé) → long; tükrözve short. Shortnál az EMA20-őr, jelenként 24 óránként legfeljebb egy kör. Szűrőként (vétó) mindhárom jel rontott, ezért csak belépők; a többidősíkú együttállás csak kijelzés. 3) Élő order book vétó: az élő Papírban nem nyílik új DCA-s kör, ha a rögzített order flow erősen ellentmond (ellenirányú piaci nyomás ≥ 70 % és ≥ 2× volumen, vagy ≥ 60 % és kiugró fal a belépő előtt) – a 2 éves tesztben nincs hatása (nincs adat), még nem mért. 2 éves teszt fundinggal: +1 915 578 $ (v4.63: +1 173 208 $); teljes mérettel +2 321 633 $ lett volna, de a legmélyebb pont 34 %-ra ment volna – fél mérettel 43 / 39 %. Likvidáció nincs. A napló újraszámolva" },
    { v: 4.65, note: "Zsófi, 2026-12-03 – a „sell the first bounce / buy the first dip” fibje a mozgás tényleges szélső pontjától számol (ahogy Zsófi a fibet felteszi: a csúcstól a végső aljig, kanóctól kanócig): amíg az ár tovább esik / emelkedik, a 0,618-as szint vele vándorol (eddig a jel pillanatában rögzített aljtól számolt). A dec. 3-i visszapattanás pont a 0,618-ig (66,32) ment – ezzel ott short nyílt volna. 2 éves teszt: +1 997 696 $ (v4.64 ugyanazon az adaton: +1 974 055 $); a tükrözött piacon (tükrözött BTC-vel) +500 724 $ (+515 928 $ helyett) – összességében semleges, a logika szerint helyes. Papíron párhuzamosan fut a B változat is (az új jelek teljes mérettel) összehasonlításként. A napló újraszámolva" },
    { v: 4.66, note: "Papír: az „Élő” a tényleges papír-kezdéstől (2026.11.26., a Papír fülön átállítható) indul a beállított kezdőegyenleggel – előtte nincs új kör, a jelzők a teljes előzményből számolnak. Új szabály – távolság-őr (Zsófi, 2026-12-03: „nem nyílhatna ilyen közel ennyi”): az SB-rács előre kihelyezett limitje nem teljesül, ha már van azonos irányú nyitott kör (bármelyik számlán) 4 %-on belül – a dec. 3-i V-visszapattanásban három short nyílt egymás után 59,97 / 63,12 / 65,68-on. 2 éves teszt: +1 753 948 $ (v4.65: +1 997 696 $, −12 %), a tükrözött (eső) piacon +564 279 $ (v4.65: +500 724 $, +13 %), a legmélyebb pont 50 / 43 % (v4.65: 49 / 39 %), likvidáció nincs. A B változat (az új jelek teljes mérettel) a Papír fülön teljes részletességgel is megnézhető (A / B gomb)." },
    { v: 4.67, note: "Zsófi döntése (2026-12-03): élesben (papíron) a B változat fut – a visszapattanás-minőség és a relatív erő belépői teljes mérettel (2 éves teszt a távolság-őrrel együtt, fundinggal: +2 129 832 $ – az A-val +1 753 948 $; a tükrözött piacon +553 442 $; a legmélyebb pont 40 / 34 % – az A-nál 50 / 43 %; likvidáció nincs). Az A (az új jelek fél mérettel) összehasonlításként fut mellette. A napló újraszámolva" },
    { v: 4.68, note: "Zsófi döntése (2026-12-03): a gyenge visszapattanás SHORT jel kikerül, a V-jelek csak long irányban nyitnak – mindkét változatban. Ok: a 18 hónapos nézetben (2025 júniusától) a teljes méretű gyenge visszapattanás short 2025-10-26-án likvidálta az Al1-et (a fél méretű A is likvidálódott). Mérés fundinggal – B: 18 hónap +356 307 $ (előtte +124 691 $ likvidációval), 2 év +1 559 589 $ (előtte +2 129 832 $), tükrözött piac +541 011 $, stressz (−71%) +1 549 369 $, legmélyebb pont 2 év 40 / 49 %, tükör 29 %; A: 18 hónap +333 292 $, 2 év +1 472 092 $, tükör +554 520 $. Likvidáció egyik tesztben sincs. A napló újraszámolva" },
    { v: 4.69, note: "Zsófi döntése (2026-12-04): zajszűrés + két új jel + három célzott fék (a „B8” változat; határ: a lebegő mínusz legfeljebb 60 %). Ki: volumendivergencia-szorzó, csésze-fül, reverse a TP-n (a kivételük nem rontott). Be: teknősleves (20 napos hamis kitörés, long és short), likviditás-söprés erős zsebnél (≥3 egyenlő alj/csúcs kisöpörve, visszazárás). Fékek: az SB-rács 4. lába 2 egység (4 helyett), a csésze-rés kör 75 % mérettel, egyszerre csak egy azonos irányú CME-kör. Mérés fundinggal, nyitott pozíciókkal együtt – 2 év 1 794 198 $ (előtte 1 565 743 $; 1. év 695k, 2. év 1 093k), 18 hónap +10 %, tükrözött eső piac +8 %, stressz (−71 %) 1 727 246 $; legmélyebb pont 2 év 40 / 49 %, 18 hónap 39 / 48 %, stressz 40 %, tükör 32 % (a tükör csak durva közelítés), likvidáció sehol. Az összehasonlító papír-változat a K2 (ugyanez + meridián/fib méretezés). A „Miért nyílt” az SB-rács köreinél is kiír indoklást. A napló újraszámolva" },
    { v: 4.70, note: "Zsófi döntése (2026-12-04): a több-értelmezéses szerkezetolvasó (1h / 4h / 1D, két lépték, heti folyosó-háttér, fej-váll ↔ Elliott ↔ Wyckoff összekötve) belépőt ad, amikor egy 4h-s vagy nagyobb minta frissen kitör (az ár ≤ 1,5 % a kitörési szinttől) ÉS az összes értelmezés összesítve is erre mutat – fél mérettel. Mérés fundinggal, nyitott pozíciókkal együtt – 2 év 1 961k (előtte 1 794k; 1. év és 2. év is javul), 18 hónap 421k (előtte 390k), tükrözött eső piac 608k (előtte 583k), stressz (−71 %) 1 874k (előtte 1 727k); legmélyebb pont 40 / 49 %, 18 hónap 39 / 43 %, stressz 40 / 43 %, tükör 32 %; likvidáció sehol. Nem vált be (ki maradt): minden kitörésre belépni (likvidáció), a vonal-szélekről / elhagyott alakzat retesztjéről belépni (likvidáció), TP a vonal-reteszten (−10 %). A napló újraszámolva" },
    { v: 4.71, note: "Zsófi döntése (2026-12-04) – „mindig kell a legextrémebb táv”: a rész-TP utáni maradék célja a szerkezetolvasó legextrémebb célja a kör irányában (4h+ idősíkok mintáiból), ha van ilyen a TP-n túl; különben a régi 2. cél. Mérés fundinggal, nyitott pozíciókkal együtt – 2 év 2 136k (előtte 1 961k; 1. év 768k, 2. év 1 362k), 18 hónap 443k (előtte 421k), stressz (−71 %) 2 027k (előtte 1 874k), tükrözött eső piac 602k (előtte 608k); legmélyebb pont 55 / 40 %, 18 hónap 48 / 39 %, stressz 43 / 40 %, tükör 32 %; likvidáció sehol. A napló újraszámolva" },
    { v: 4.72, note: "Zsófi („minden mehet”, 2026-12-04) – egybeesések a szerkezet-kitörésnél: diszkont/prémium fél (a 60 napos nagy mozgáshoz), OTE-zóna (0,618–0,786), azonos irányú élő volumatic OB a kitörési és az érvénytelenítő szint között; egybeesésenként +50 % méret (fél méretről). A „Miért nyílt” kiírja: „egybeesik: …”. Mérés – 2 év 2 212k (előtte 2 136k; 1. év 778k, 2. év 1 427k), 18 hónap 462k (előtte 443k), tükör 619k (előtte 602k), stressz 2 102k (előtte 2 027k); legmélyebb pont 55 / 41 %, 18 hónap 48 / 39 %, stressz 43 / 41 %, tükör 32 %; likvidáció sehol. A napló újraszámolva" },
    { v: 4.73, note: "Zsófi („minden mehet”, 2026-12-04) – jövőbe vetített forgatókönyvek a szerkezetolvasóban: „fordított fej-váll, ha a bal váll alá söpör” (a fej becsült helyével és a céllal) és „csésze, a jobb oldal épül” (+ tükörben a medvés párjuk). Belépőt nem adnak, az összesített irányban fél súllyal számítanak, a reakkumuláció forduló-jelöltjei között is megjelennek. Mérés – 2 év 2 211k (előtte 2 212k), 18 hónap 473k (előtte 462k), tükör 635k (előtte 619k), stressz 2 214k (előtte 2 102k); legmélyebb pont 41 / 49 %, 18 hónap 48 / 39 %, stressz 47 / 41 %, tükör 32 %; likvidáció sehol. A napló újraszámolva" },
    { v: 4.74, note: "Zsófi (2026-12-05) – dinamikus méretezés három jellel: (1) meridián/fib – a kör iránya szerint a teljes vagy a 60 napos tartomány 0,618-on túli mélysége; (2) minta-hatótáv – egy ellenirányú 4h+ minta mért célja (rúd, ékszélesség) az elmúlt 3 napban teljesült, az ár a cél 3 %-án belül; (3) nagy idősíkú RSI – napi < 30 / heti < 35 (longnak), napi > 70 / heti > 65 (shortnak), a HYPE-on vagy a BTC-n. Egy jel 1,15×, kettő 1,3×, három 1,5× méret; a „Miért nyílt” kiírja. Fékként (a túladott piacon kisebb / tiltott short) mérve drága volt (−23 / −30 %), ezért csak méretjel. Mérés (adatsor dec. 5-ig) – 2 év 2 450k (előtte 2 227k; 1. év 806k, 2. év 1 645k), 18 hónap 515k (előtte 473k), tükör 633k (előtte 635k), stressz 2 434k (előtte 2 214k); legmélyebb pont 41 / 42 %, 18 hónap 40 / 39 %, stressz 41 / 42 %, tükör 32 %; likvidáció sehol. A napló újraszámolva" },
    { v: 4.75, note: "Zsófi (2026-12-05) – a Wyckoff-tiltás az RSI-KDJ belépőnél csak MEGERŐSÍTETT tartományban: disztribúció (long-tiltás) csak UTAD + SOW után, akkumuláció (short-tiltás) csak Spring + SOS után; előtte semleges, mert az UT-ig a re-akkumuláció és a disztribúció ugyanúgy néz ki. Az SB-rácsnál, a reverse-nél és a csészeőrnél marad a régi (korai) címke – a reverse-nél a lazítás likvidációt hozott. Mérés: 18 hónap +557 331 → +678 271 $, 2 év +2,62 → +3,47 M $, a legkisebb tőke változatlan (teszt/eredmenyek/wyckoff-megerosites-2026-12-05.txt); a napló a kezdetétől újraszámolva" },
    { v: 4.76, note: "Zsófi döntése (2026-12-07): élesben a 14 piacos mérés nyertese (R60) – fix DCA-létra (DCA1 = belépő −10 $, aztán 56,6 / 38,8 / 28,8; short +10 $ / 90 / 110 / 150), a lebegő mínusz legfeljebb a tőke 60 %-a (tartalék helyett), short stresszár kevert (60 alatt +150 %, fölötte 150, de legalább +100 %), az újra-DCA is a krach-keretben, farokszabály, etapkereskedés. 14 piacon likvidáció nélkül, a valós 2 éven +382 k. K2 mostantól a régi K1 (v4.75) összehasonlításnak." },
    { v: 4.77, note: "Zsófi döntése (2026-12-07 – „az optimumra törekszünk biztonságosan, mindent kivehetsz, ami ez ellen van”): az etapkereskedés kikerül a K1-ből – a 14 piacból 12-n rontott (valós 2 év 382 k → etap nélkül 392 k), és a két független féléves próbán is (1. év 253 k vs 261 k, 2. év 66 k vs 67 k); a mélypontok etap nélkül ugyanazok vagy jobbak. A tartalék és a saját-stresszáras farokszabály sem került be (mérve: rontanak)." },
    { v: 4.78, note: "Javítás (Zsófi kérdése, 2026-12-07 – „ez miért lett ilyen negatív?”): a pozitív stop csak akkor élesedik, ha a gyertya ZÁRÁSA még a stop nyereséges oldalán van. Eddig a gyertyán belüli csúcs alapján a piac fölé (long) / alá (short) is kikerült, és a következő gyertya nyitóján azonnal mínuszban zárt (a valós 2 éven 834 pozitív stopos zárásból 31, összesen −5 768 $). Élő szakasz (11.26–12.07): +3 662 $ → +4 500 $." },
    { v: 4.79, note: "Zsófi (2026-12-08 – „mindent kivehetsz, ami az optimum ellen van”): a fix 25 / 150-es farokszabály kikerül – a valós 2 éven egyetlen körnél (2025 tavasz, átlag 32) 24,9-en és 22,5-ön leadta a felét, összesen −36,8 k, és az ár utána visszajött. Nélküle a valós 2 év 405 k → 460 k, a stresszpályák mélypontja változatlan (≥ 37 %), a valós piac mélypontja 65 % → 57 %. Javítás: a minta + rés belépő (patGap) eddig sosem nyílt (inicializálási hiba) – külön mérés folyik." },
    { v: 4.80, note: "Zsófi („a cél a nagyobb nyereség relatíve biztonsággal”, 2026-12-08): bekapcsol a 15m/1h minta + rés belépő (patGap – a minta iránya, a BigBeluga prémium/diszkont a minta idősíkján, és egy ellenszínű rés állította meg a mozgást; fél méret, a minta mért célja). 14 piacon: valós 2 év 460 k → 477 k, 18 hó 148 k → 169 k, mélyebb zuhanás 445 k → 480 k, a stresszpályák mélypontja változatlan; két független félévben is javít (1. év +1,4 k, 2. év +9,6 k)." },
    { v: 4.84, note: "Eseménynaptár 2027-re (Zsófi, 2026-12-09): FOMC 2027 (a Fed hivatalos, nov. 12-én módosított naptára; okt. 27. döntés nélküli stratégiai ülés; 2028. jan. 26.), CPI/PPI/NFP/JOLTS a BLS 2027-es naptárából, heti segély csütörtökönként, ISM szolgáltatás a 3. munkanapon. A logika változatlan (v4.83). Mérés a jövőbe rajzolt forgatókönyveken (a 2028-as becsült időpontokkal): A 69,6→76,8 k, B mosttól 19,4→26,0 k, B SOW után 12,2→21,5 k, B2 mosttól 11,9→18,1 k, B UT után 6,9→16,5 k, B2 UT után 8,0→15,9 k, C1R/C1D/C2R/C2D 44/86/47/92→53/97/60/102 k; valós piacok változatlanok; likvidáció 0. Mérve és elvetve: a kivárás (V.evtWait – 4 B/B2 forgatókönyvön likvidáció), a 48 órás időkorlát (V.evtMaxH – minden változaton rosszabb, 2 év 567→534 k)." },
    { v: 4.85, note: "Valódi nullszaldó a tehermentesítés után (Zsófi, 2026-12-10 – „elvileg nem zárhatott volna mínuszban”): ha egy körnél volt tehermentesítés (leadott DCA-láb), a pozitív stop, a TP, a felpattanás-tetején és a KDJ-ellenjelre zárás a kör VALÓDI nullszaldós pontjához igazodik (a leadott lábak vesztesége és a díjak is), nem a megmaradt pozíció átlagárához (V.trueBe). Mérve (v4.84 → v4.85): valós 2 év 581 848 → 661 443 $, 18 hó 190 365 → 203 937 $, mélyebb zuhanás 547 187 → 616 985 $, A 71 081 → 90 999 $, B 24 668 → 91 503 $, B2 17 447 → 84 536 $, C1R/C2R 36,7/42,7 → 71,4/70,7 ezer $, C1D/C2D 80,5/86,1 → 93,0/89,5 ezer $; a tükrözött piac 138 187 → 109 154 $ (Zsófi döntése: irreális piac, jelnek jó). A legmélyebb pont mindenhol változatlan, likvidáció nincs; a független ellenőrző hibát nem talált. A mínuszban záró tehermentesített körök a valós 2 éven 8 → 1 (−15 $). Kipróbálva és elvetve: 14/30 napos időkorlát, 10/20 %-os távolsági korlát." },
    { v: 4.94, note: "Zsófi döntése (2026-12-14 este – „a belépőt, a DCA-kat, a TP-ket az erősebb likviditású helyekhez, a likvidációs árakhoz”; „tedd fel élesbe”): a DCA-jelöltek közé bekerülnek a becsült likvidációs szintek (az érintetlen 1h swing-csúcson/aljon nyitott 25×/50×/100×-os pozíciók likvidációs ára), 0,3 %-kal a szinten TÚL. Mérés (v4.93 → v4.94, nettó; legmélyebb pont az eredeti tőkéhez): valós 18 hó 376 551 → 396 683 $ (86 % → 86 %); valós 2 év 1 036 352 → 1 097 775 $ (84 % → 86 %); mélyebb zuhanás 1 047 822 → 1 114 126 $ (84 % → 86 %); tükrözött piac 181 934 → 168 792 $ (54 % → 54 %); vak 2. év 168 115 → 181 483 $ (89 % → 97 %). Likvidáció egyiknél sem. Pont a szinten (túl nélkül) mind rosszabb; a TP a likviditás elé semleges. Ellenőrzés: 200/200 likvidációs DCA-szint Pythonban újraszámolva." },
    { v: 4.93, note: "Zsófi döntése (2026-12-14 – „a robotnál most nincs pozíció, így váltani is lehet a verziót, ha az optimálisabb”): a mintakereskedés (Minták v2 kitörés/reteszt) megerősítés-küszöbe 1 (3 helyett). Mérés (v4.92 → v4.93, nettó): valós 18 hó 351 890 → 376 551 $; valós 2 év 994 123 → 1 036 352 $; mélyebb zuhanás 945 110 → 1 047 822 $; tükrözött piac 152 044 → 181 934 $; vak próba 2. év (friss 102 000 $) 152 203 → 168 624 $. Likvidáció egyiknél sem. Ár: a 2 éves futás legkisebb együttes tőkéje 52 % → 47 % (2025.04.07); a vak 2. évben mindkettő 79 %. Az átállás pozíció nélkül történt, így nincs átrendező megbízás." },
    { v: 4.92, note: "Zsófi döntése (2026-12-13 – „a likvidációt kellene önmagában kiküszöbölni … a logikusabbat készítsd elő”): áttétkorlát 2×. DCA-töltéskor a közös számla összes azonos irányú nyitott pozíciójának értéke a lábbal együtt legfeljebb a tőke (Fő + Al1 realizált) kétszerese lehet; ha több lenne, a láb csökken (vagy kimarad). Ok: a golden pocket DCA egy lépésben a hátralévő teljes keretet egy szűk szintre tehette (2025-12: 7 egység, a tőke ~8-szorosa), ami a plusz belépős stresszben likvidációhoz vezetett. Mérés (reális költség, ~102 000 $ tőke): valós 18 hó 351 890 $ (v4.91: 356 491 $), 2 év 994 123 $ (1 126 401 $), mélyebb zuhanás 914 269 $ (1 086 907 $), tükör 151 009 $ (198 604 $), forgatókönyvek 8 404–98 912 $; likvidáció sehol; stressz: plusz belépő 329 717 $ (v4.91: likvidáció), magas költség 305 683 $. A független ellenőrző nem talált eltérést. Elvetve: krach-keret minden töltésnél, likvidációs távolság, GP-keret korlátozása (drágábbak), vészfék és kivét (nem szünteti meg az okot)." },
    { v: 4.91, note: "Zsófi döntése (2026-12-12): két javítás együtt. 1) A 0 méretű DCA-láb kimarad („a nem töltött dca 1 miért számít? Ilyenkor a dca2 lesz a dca1”): ha a krach-keret egy lábat 0 darabra csökkent, nem lép a DCA-számláló és a TP sem ugrik közelebb; a következő valódi láb lesz a DCA1. 2) Csésze-TP („az éket is lehet take profitilag cupként értelmezni”): a 15m/1h csésze füllel (és tükrözve a fordított csésze) célja – a fül alja + a csésze mélysége (bal perem − alj), Zsófi mérése – TP-jelölt, ha közelebb van a választott TP-nél. Mérés a v4.90-hez képest (a kettő együtt): valós 18 hó +22,6k, 2 év +75,7k, mélyebb zuhanás +80,2k, tükör +14,3k; a forgatókönyvek −0,4…+0,3k; likvidáció nincs, a legkisebb tőke sehol nem változik. A független ellenőrző a 2 éves és a 18 hónapos elszámolásban nem talált eltérést. A TP kitolása a csésze céljáig elvetve (2 év −99k)." },
    { v: 4.90, note: "Zsófi döntése (2026-12-12 – „azért a dupla rés tudott hatni” … „plusz azt is, ahol gyakorlatilag inverz a rés” … „élesítsd a 4.9et”): a rész-TP után a maradék FELE a következő DUPLA résnél zár (±0,15 %-on belül legalább 2 forrás: 15m/1h/4h nyitott rés vagy INVERZ rés – a testtel áttört rés a lezárás után 7 napig fordított szerepben), a negyede a távoli célig fut pozitív stoppal. Mérve 14 piacon: valós 18 hó +14,4k, 2 év +18,9k, mélyebb zuhanás +8,1k, A/B/C 0…+0,6k, tükör −1,2k; likvidáció nincs, a tőkepadló sehol nem változik; a valós 2 éven 84 kör használta, egy sem lett vesztes. Független ellenőrzés: egyezik." },
    { v: 4.89, note: "Zsófi döntése (2026-12-10 – „ob-törzshatárokkal mint tp, entry (azaz kicsit fölé, alá)” … „Igen.”): a DCA1 a legközelebbi TÁMASZ-OB TÖRZSÉRE kerül (1h/4h, js/engine/obbb.js; long: bikás OB vagy letört medvés OB (BB/MB) törzs-teteje + 2 tick, short tükrözve), ha az 1,5 $-on belül van a szabály szerinti DCA1-hez. Mérés (v4.88-hoz, javított szimulátorral, független ellenőrzővel 14/14): valós 2 év 1 095 354 → 1 141 753 $, 18 hó +26 k, mélyebb zuhanás +25 k, tükör +20 k, A/B/B SOW/B UT/B2 +0…+3,9 k, C1R +4,0 k, C1D +1,8 k; rosszabb: C2R −2,8 k, C2D −6,7 k, B2 UT −0,2 k. Likvidáció 0. Mérve, nem élesítve: 3 $ (2 év +200 k, de 7 forgatókönyvön rosszabb), 5 $ (tükör −44 k), OB-törzs mint TP (vegyes)." },
    { v: 4.88, note: "Zsófi döntése (2026-12-10 – „A 0 vesztes kell.” … „a biztos mintakereskedések is futhatnak, amennyiben full lábbal van rájuk keret” … „Igen.”): MINTAKERESKEDÉS – a Minták v2 kitörés/reteszt jelei 15m/1h/4h-n, ha a 4 megerősítésből (CRT, színezett volumengyertya, volumendivergencia, kulcsár) legalább 3 megvan; szűrő: a nagyobb idősík EMA50-iránya (15m: 1h és 4h, 1h: 4h) és a Wyckoff-fázis (disztribúcióban nincs long, akkumulációban nincs short); társjel: relatív erő a BTC-hez ≥ +1σ a minta irányában és többidősíkú együttállás ≥ 2; csak akkor nyílik, ha a krach-keretben TELJES lábbal (csonkítás nélkül) van rá hely; TP a minta célja, DCA a szokásos létra. Mérés (v4.87-hez, független ellenőrzővel): valós 2 év 1 070 201 → 1 095 354 $, 18 hó 326 982 → 330 278 $, B SOW/UT után, B2 UT után kicsit jobb, A/B/B2/C változatlan, mélyebb zuhanás 1 077 764 → 1 075 701 $ (Zsófi: belefér), tükör 205 → 178 k (csak jel). A mintás körök: 14 piacon 0 vesztes." },
    { v: 4.87, note: "Zsófi döntése (2026-12-10 – „Az sb rácsnak mennyi értelme van?” … „mekkorára lehet növelni a kdj-t” … „Belefér.”): az SB-RÁCS KIKERÜL (V.noGrid4), a kör-kockázat 50 % → 100 % (V.sbRiskPct = 1). A krach-keret (60 %), a 10× áttétkorlát és minden más szabály változatlan. Mérés (14 piac, független ellenőrzővel): valós 2 év 581 848 → 1 070 201 $, 18 hó 190 365 → 326 982 $, mélyebb zuhanás 547 187 → 1 077 764 $, tükör 138 187 → 205 184 $, A 71 → 92 k, B 24,7 → 38,1 k, B SOW után 11,6 → 17,7 k, B UT után 5,8 → 8,2 k, B2 17,4 → 40,7 k, B2 UT után 7,2 → 16,5 k, C1D 80 → 94 k, C2R 42,7 → 50,8 k, C2D 86 → 113 k; egyedül C1R 36,7 → 33,4 k (Zsófi: belefér). Likvidáció 0; a legnagyobb lebegő mínusz a valós piacokon 35 % (eddig 43 %), C1R 60 %, C2R 52 %, tükör 70 % (eddig 74 %; a tükör csak jel). Közbülső mérés: rács nélkül 70 % – minden piacon jobb a v4.86-nál (2 év 818 673 $). A Mintakereskedés társjellel / szűrővel / stoppal, és az eseménykör távolabbi DCA-ja mérve, nem élesítve (teszt/eredmenyek/)." },
    { v: 4.86, note: "A v4.85 (valódi nullszaldó) VISSZAVONVA – a szabályok ismét a v4.84-éi (Zsófi alapszabálya: soha nem likvidálódhat). Ok (2026-12-10): a valódi nullszaldó a tehermentesített kört nagy ellenmozgásban is nyitva tartja; az újra-DCA-k körönkénti korlátjával (V.reMax 2) mérve a C1R forgatókönyvben egy 57-es RSI-KDJ short a 144-es rallyban LIKVIDÁLÓDOTT (−101 ezer $), és a Mintakereskedés próbájában is likvidáció jött. A v4.85 a mért utakon szerencsével úszta meg (körönként 50–79 újra-DCA). A V.trueBe / V.reMax / V.patTr kapcsolók kísérletként megmaradnak (alapból ki)." },
    { v: 4.83, note: "Zsófi döntése (2026-12-09 – „Amiket jó aránnyal tudott lekereskedni a múlton, azt most is le kell. Ugyanúgy 2 dca.”): az ESEMÉNYKERESKEDÉS az amerikai makroadatokra is: CPI, NFP, PPI, PCE, GDP, JOLTS, heti munkanélküli-segély, ISM szolgáltatás, új lakás eladás, kiskereskedelem (hivatalos BLS/BEA/Census időpontok, 2027-01-14-ig). Kimarad az ISM feldolgozóipar és a housing starts (a múltban vesztes kötés, −15/−12 % lebegő). Ugyanaz a logika, mint a FOMC-nál, csak a sáv a közlés előtti 4 óra, az ablak a közléstől 2 óra. Mérés (v4.82-höz képest): 2 év 490→567 k, 18 hó 167→190 k, mélyebb zuhanás 479→547 k, tükör 121→138 k, A 60→70 k, B 16,6→19,4 k, B2 8,5→11,9 k, C 36–81→44–92 k; egyedül „B: az UT után” −26 $ (6 893→6 867, gyakorlatilag azonos); likvidáció sehol, a legmélyebb pont 26–89 %. 2 éven 72 eseménykötés (FOMC-kal), mind nyerő, +64,8 k; a belépők 63/63 egyeztek a független Python-számítással." },
    { v: 4.82, note: "Zsófi döntése (2026-12-09 – „ezt nevezzük el eseménykereskedésnek … dca-val … nem csak figyeljük, hanem le is kereskedjük”): ESEMÉNYKERESKEDÉS FOMC-napokon. A sajtótájékoztató kezdetétől 2 óráig: ha az ár kisöpri a döntés előtti 4 óra + a közlemény utáni 30 perc sávját ≥ 2× volumenű 5m gyertyával, és 30 percen belül visszazár, kör nyílik a söprés ELLEN (piaci); DCA1 2× a kanócon túl, DCA2 4× kétszeres távra; a TP-k az átlaghoz igazodnak (rész-TP 50 % a sáv közepén / az eredeti belépőnél / a DCA1-nél, a maradék a túloldalon / a sáv közepén / a belépőnél, utána a stop az átlagra). Méret a krach-keret alatt. Mérés: 15 FOMC (2025-01 – 2026-10), a szimulátorban 7 kötés, mind nyereséggel zárt (a független Python-számolás 8 kötésből 8-at); a teljes 2 éves eredmény gyakorlatilag változatlan (490k)." },
    { v: 4.81, note: "Zsófi döntése (2026-12-08 – „a valóságban egy számlán, virtuálisan az eredeti koncepció szerint”, „maradjon a 60 %”): EGY cross számla – a virtuális számlák (Fő, Al1) köreit a közös tőke fedezi, a krach-keret (60 %) a teljes tőkére és minden azonos irányú körre szól, a likvidáció is közös. 14 piacon: valós 2 év 477 k → 492 k, tükörpiac 100 k → 123 k, a rajz 49 k → 59 k, a B2 pálya mínuszból pluszba; a mélypontok változatlanok (a 35 %-os padló mindenhol, kivéve a stresszáron túli tükörpiacot). 65 % / 70 %: 543 k / 618 k, de a B-pályákon 32 % / 26 % – elvetve. A robot cfg.oneAccount-tal egy valós számlán vezeti az összes kört." }] };
export const RISK_DEF = 0.5;
// Tőzsde a papírszámoláshoz (2026-12-02): díjak és funding. OKX: maker 0,02 % / taker 0,05 %, funding 8 óránként (az OKX csak
// kb. 3 hónapnyi előzményt ad – előtte a Hyperliquid óránkénti rátái közelítésként); Hyperliquid: maker 0,015 % / taker 0,045 %
// (alapsáv), funding óránként.
export const VENUES = { okx: { name: "OKX", maker: 0.0002, taker: 0.0005 }, hl: { name: "Hyperliquid", maker: 0.00015, taker: 0.00045 } };
export const venue = () => VENUES[getPref("paper.venue", "okx")] ? getPref("paper.venue", "okx") : "okx";
// görbe [[t, érték]] → függvény: az utolsó t-ig ismert érték
function curveAt(c) { return t => { let lo = 0, hi = c.length - 1, r = 0; while (lo <= hi) { const m = (lo + hi) >> 1; if (c[m][0] <= t) { r = c[m][1]; lo = m + 1; } else hi = m - 1; } return r; }; }

export function asiaClose(ms, back = 0) {           // a NY-nap kezdete (= az Ázsia-killzone vége), back nappal korábban
  const d = nyDate(ms), u = new Date(Date.UTC(d.y, d.m - 1, d.d - back));
  return nyToUtc(u.getUTCFullYear(), u.getUTCMonth() + 1, u.getUTCDate(), 0, 0);
}
export function londonClose(T) { const x = nyDate(T + H); return nyToUtc(x.y, x.m, x.d, 5, 0); }

// tároláshoz: a stratégiai szintekből csak az entry közeliek maradnak
export function slim(p) {
  if (!p) return p;
  const o = { ...p };
  for (const k of ["long", "short"]) if (p[k]) {
    const e = p[k].entry.p;
    o[k] = { ...p[k], levels: p[k].levels.filter(x => Math.abs(x.p - e) <= e * 0.4).sort((a, b) => Math.abs(a.p - e) - Math.abs(b.p - e)).slice(0, 150).map(x => ({ p: x.p, why: x.why })) };
  }
  return o;
}

// 4h volumenprofil legnagyobb forgalmú szintje (a gyertyák forgalma a tartományukra egyenletesen szétosztva)
function vpoc(bars) {
  if (bars.length < 20) return null;
  let lo = Infinity, hi = -Infinity;
  for (const b of bars) { lo = Math.min(lo, b.l); hi = Math.max(hi, b.h); }
  const N = 120, step = (hi - lo) / N || 1, v = new Float64Array(N);
  for (const b of bars) {
    const a = Math.max(0, Math.floor((b.l - lo) / step)), z = Math.min(N - 1, Math.floor((b.h - lo) / step));
    for (let k = a; k <= z; k++) v[k] += (b.v || 0) / (z - a + 1);
  }
  let m = 0; for (let k = 1; k < N; k++) if (v[k] > v[m]) m = k;
  return lo + (m + 0.5) * step;
}

// TP-jelöltek idősíkonként a terv idejében: nyitott rések [alja, teteje] és CRT (az utolsó 3 lezárt gyertya csúcsa/alja)
function candidates(bars, sec, T, ref) {
  const b = bars.filter(x => x.t + sec * 1000 <= T).map(x => ({ ...x, done: true }));
  if (b.length < 30) return { gaps: [], crt: [] };
  const gaps = computeGaps(b, sec, atr(b)).filter(g => Math.abs(g.bot - ref) <= ref * 0.35).map(g => [g.bot, g.top, g.bull ? 1 : 0]);
  const crt = b.slice(-3).flatMap(x => [x.h, x.l]);
  return { gaps, crt };
}

export class PlanManager {
  constructor({ engine, fetchLatest, fetchOlder, merge, loadCandles, insts, onChange }) {
    Object.assign(this, { engine, fetchLatest, fetchOlder, merge, loadCandles, insts, onChange });
    this.data = new Map(); this.busy = new Set(); this.seq = 0; this.rsiTf = "1h"; this.sims = new Map();
    setInterval(() => this.tickAll(), 60000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) this.tickAll(); });
  }
  store(key) { try { return JSON.parse(localStorage.getItem("szezso.plans." + key)) || { days: {} }; } catch { return { days: {} }; } }
  save(key, st) {
    const keys = Object.keys(st.days).map(Number).sort((a, b) => b - a);
    for (const k of keys.slice(KEEP_DAYS)) delete st.days[k];
    try { localStorage.setItem("szezso.plans." + key, JSON.stringify(st)); } catch {}
  }
  watch(key) { if (!this.data.has(key)) { this.data.set(key, { bars: [], bars4: [], bars15: [], daily: [] }); this.tick(key); } }
  tickAll() { for (const k of this.data.keys()) this.tick(k); }

  // gyertyák: a tárolt + a legfrissebb, szükség esetén régebbi lapokkal, amíg el nem éri a `from` időpontot / `want` darabot
  async series(inst, tf, have, want, from = Infinity) {
    let bars = have.length ? have : await this.loadCandles(inst.instId, tf);
    bars = this.merge(bars, await this.fetchLatest(inst.instId, tf));
    for (let k = 0; k < 40 && (bars.length < want || bars[0].t > from); k++) {
      const older = await this.fetchOlder(inst.instId, tf, bars[0].t);
      if (!older.length) break;
      bars = this.merge(older, bars);
    }
    bars = bars.filter(b => !b.ext);
    saveCandles(inst.instId, tf, bars);
    return bars;
  }
  // (2026-12-30, Zsófi 17:34: „ameddig az x perp múltja megvan, ott az, ahol nincs, ott a letöltött kiegészítés”) Idősíkok lapja: X-Perp, az indulása előtt a nagy piac (HYPE-USDT); mindig ugyanakkora múlttal, mert rövid múltból a felismerő más formát lát
  async lapAdat(inst, volt = {}, van = {}) { const o = {}, ker = async (i, tf, b, want) => { for (let q = 0; q < 14 && b.length && b.length < want; q++) { const r = await this.fetchOlder(i, tf, b[0].t); if (!r.length) break; b = this.merge(r, b); } return b; };
    for (const [k, tf, want] of [["5p", "5m", 500], ["15p", "15m", 1000], ["1h", "1h", 1000], ["4h", "4h", 1000], ["1D", "1D", 1000]]) { const kesz = van[k] && van[k].length > 300, uj = kesz ? van[k].filter(x => !x.ext).slice(-want) : await this.fetchLatest(inst.instId, tf); let b = volt[k] || []; if (!b.length || !uj.length || uj[0].t > b[b.length - 1].t) b = await ker(inst.instId, tf, uj, want); else b = this.merge(b, uj);
      if (b.length < want && b.length && !(volt[k] && volt[k].length >= b.length - 5)) { const t0 = b[0].t, r = await this.fetchOlder("HYPE-USDT-SWAP", tf, t0); if (r.length) b = this.merge((await ker("HYPE-USDT-SWAP", tf, r, want - b.length)).filter(x => x.t < t0), b); } o[k] = b.slice(-want); } return o; }
  async load(key) {
    const inst = this.insts[key], d = this.data.get(key), st = this.store(key);
    const from = (st.start || asiaClose(Date.now(), 1)) - 2 * DAY;
    d.bars = await this.series(inst, "1h", d.bars, 900);
    d.bars4 = await this.series(inst, "4h", d.bars4, 600);
    d.bars15 = await this.series(inst, "15m", d.bars15, 400, from);
    if (inst.short === "HYPE") d.bars5 = await this.series(inst, "5m", d.bars5 || [], 400, from);   // a silver bullethez
    d.daily = await this.fetchLatest(inst.instId, "1D");
    // nem várunk rá: a terv és a rács nem késhet miatta; hiba esetén a lap marad a régi, 1 perc múlva újra
    if (inst.short === "HYPE" && !(d.lapT > Date.now() - 24e4)) { d.lapT = Date.now(); (async () => { d.lap = await this.lapAdat(inst, d.lap, { "5p": d.bars5, "15p": d.bars15, "1h": d.bars, "4h": d.bars4 }); this.onChange(key); })().catch(e => { d.lapT = Date.now() - 18e4; console.warn("[szezso] idősíklap:", e); }); }
  }

  // TP-célok idősíkonként a terv idejében: TP1 15m, TP2 1h, TP3 4h, swing 1D; mindegyikhez az idősík egyezésvonalai is
  async addGaps(key, p, T) {
    const d = this.data.get(key);
    if (!p || p.tv === TV) return p;
    const ref = p.entry.p;
    p.cand = { m15: candidates(d.bars15, 900, T, ref), h1: candidates(d.bars, 3600, T, ref), h4: candidates(d.bars4, 14400, T, ref), d1: candidates(d.daily, 86400, T, ref) };
    p.cand.m15.cf = (await this.cfAt(key, d.bars15, 900, T)).cf || [];
    const i4 = await this.cfAt(key, d.bars4, 14400, T);
    p.cand.h4.cf = i4.cf || []; p.cand.h4.pat = i4.pat || [];
    // swing-célok: 4h VPOC (30 nap), a 10/10-es golden pocket, POI (1h), az 1D legvastagabb egyezésvonala
    const i1 = await this.cfAt(key, d.bars, 3600, T), iD = await this.cfAt(key, d.daily, 86400, T), sw = [];
    const vp = vpoc(d.bars4.filter(x => x.t + 14400000 <= T).slice(-180));
    if (vp != null) sw.push({ p: vp, why: "4h VPOC" });
    for (const z of i4.gpz || []) if (z.strength >= 10) sw.push({ p: (z.upper + z.lower) / 2, why: "golden pocket 10/10" });
    for (const q of i1.poi || []) sw.push({ p: q, why: "POI" });
    const thick = (iD.cf || []).slice().sort((a, b) => b.n - a.n)[0];
    if (thick) sw.push({ p: thick.p, why: `1D legvastagabb egyezés (${thick.n})` });
    p.cand.sw = sw;
    p.cand.gpz = (i4.gpz || []).filter(z => z.strength >= 9).map(z => ({ upper: z.upper, lower: z.lower, strength: z.strength }));   // az extrém izo belépőjéhez
    p.cand.h1.cf = p.levels.filter(x => /^EGYEZÉS/.test(x.why || "")).map(x => { const m = /^EGYEZÉS (\d+) \((.*)\)/.exec(x.why) || []; return { p: x.p, n: +m[1] || 5, codes: (m[2] || "").split("·") }; });
    p.tick = this.insts[key].tick; p.atr = (p.tpGap || 0) * 4;
    delete p.gapTps; delete p.gapTps2; delete p.crtTps;
    p.tv = TV;
    return p;
  }
  // egy idősík egyezésvonalai a T időpontban (a motorból)
  cfAt(key, bars, sec, T) {
    const inst = this.insts[key], b = bars.filter(x => x.t + sec * 1000 <= T).map(x => ({ ...x, done: true }));
    if (b.length < 100) return Promise.resolve({});
    const id = "cf:" + key + ":" + sec + ":" + T + ":" + (++this.seq);
    return new Promise(res => this.engine.send({ id, seq: 1, bars: b, daily: this.data.get(key).daily.filter(x => x.t < T), barSec: sec, layers: {}, tick: inst.tick, info: true },
      r => { this.engine.drop(id); res((r && r.info) || {}); }));
  }

  run(key, T) {
    const d = this.data.get(key), inst = this.insts[key];
    const bars = d.bars.filter(b => b.t + H <= T).map(b => ({ ...b, done: true }));
    if (bars.length < 200) return Promise.resolve(null);
    const minGap = inst.short === "HYPE" ? 3 : bars[bars.length - 1].c * 0.05;
    const id = "plan:" + key + ":" + T + ":" + (++this.seq);
    return new Promise(res => this.engine.send({ id, seq: 1, bars, daily: d.daily.filter(x => x.t < T), barSec: 3600, layers: {}, tick: inst.tick, plan: true, minGap, gannUser: getPref("gann.user", []) },
      async r => {
        this.engine.drop(id);
        const pl = r && r.plans;
        if (pl) for (const k of ["long", "short"]) if (pl[k]) { pl[k].gap = pl[k].gap || minGap; await this.addGaps(key, pl[k], T); }
        res(pl);
      }));
  }

  // az adatfülhöz: a motor összefoglalója az 1 órás adatokból (a mostani állapot)
  info(key, src, sec = 3600) {
    const d = this.data.get(key), inst = this.insts[key], all = src || d.bars;
    if (all.length < 200) return Promise.resolve(null);
    const id = "info:" + key + ":" + sec + ":" + (++this.seq), bars = all.map((b, i) => i < all.length - 1 ? { ...b, done: true } : b);
    return new Promise(res => this.engine.send({ id, seq: 1, bars, daily: d.daily, barSec: sec, layers: {}, tick: inst.tick, info: true },
      r => { this.engine.drop(id); res(r && r.info); }));
  }

  async tick(key) {
    if (this.busy.has(key)) return;
    this.busy.add(key);
    try {
      await this.load(key);
      const d = this.data.get(key), now = Date.now(), st = this.store(key);
      let changed = false;
      if (!st.start) {                                     // egyszeri tiszta kezdés: a korábbi napok törlése, az előzmény innen gyűlik
        st.start = asiaClose(now);
        for (const k of Object.keys(st.days)) if (+k < st.start) delete st.days[k];
        changed = true;
      }
      for (const back of [1, 0]) {                         // tegnapi (ha hiányzik) és mai terv
        const T = asiaClose(now, back);
        if (T < st.start) continue;
        if (!st.days[T]) { const p = await this.run(key, T); if (p) { st.days[T] = { T, ...slim(p), rev: false }; changed = true; } }
      }
      // a korábban (rés-TP nélkül) mentett tervek kiegészítése
      for (const day of Object.values(st.days)) for (const k of ["long", "short"]) if (day[k] && day[k].tv !== TV) {
        day[k].gap = day[k].gap || (this.insts[key].short === "HYPE" ? 3 : day[k].entry.p * 0.05);
        await this.addGaps(key, day[k], day[k].from || day.T); changed = true;
      }
      const T0 = asiaClose(now), day = st.days[T0], L = nyToUtc(...(() => { const x = nyDate(T0 + H); return [x.y, x.m, x.d]; })(), 5, 0);
      if (day && !day.rev && now >= L) {
        const p = slim(await this.run(key, L));
        if (p) {
          const hit = q => d.bars15.some(b => b.t >= T0 && b.t < L && (q.dir > 0 ? b.l <= q.entry.p : b.h >= q.entry.p));
          for (const k of ["long", "short"]) if (day[k] && p[k] && !hit(day[k])) { day[k] = { ...p[k], revised: true, from: L }; }
          day.primary = p.primary || day.primary;
        }
        day.rev = true; changed = true;
      }
      if (changed) this.save(key, st);
      // v4.68 (Zsófi, 2026-12-04 – „az állandó újraszámolásoktól akadozik”): az élő szimuláció csak új 5m gyertyánál vagy
      //  tervváltozásnál fut újra (eddig percenként)
      const sig = (d.bars5 && d.bars5.length ? d.bars5[d.bars5.length - 1].t : 0) + ":" + this.sims.size;
      if (!changed && this.liveSig && this.liveSig[key] === sig && this.sims.has(key)) { this.onChange(key); return; }
      (this.liveSig = this.liveSig || {})[key] = sig;
      const sim = this.runSim(key);
      // az élő napló minden frissítéskor a friss szimulációból bővül (nem csak a Papír fül megnyitásakor)
      if (sim && sim.hype) try { updateJournal(sim, this.balances(), RULES); } catch (e) { console.warn("[szezso] napló:", e); }
      d.info = await this.info(key);
      d.info15 = await this.info(key, d.bars15, 900);
      this.onChange(key);
    } catch (e) { console.warn("[szezso] terv:", e); }
    finally { this.busy.delete(key); }
  }

  // RSI(14) jelzés a választott idősíkon: ≥ 70 → a long zárását segíti, ≤ 30 → a shortét
  rsiFlag(key) {
    const d = this.data.get(key), tf = this.rsiTf || "1h";
    const bars = tf === "4h" ? d && d.bars4 : tf === "15m" ? d && d.bars15 : d && d.bars;
    if (!bars || bars.length < 30) return null;
    const r = rsi(bars.map(b => b.c), 14), v = r[r.length - 1];
    return v >= 70 ? { dir: 1, v, tf } : v <= 30 ? { dir: -1, v, tf } : null;
  }
  setRsiTf(tf) { this.rsiTf = tf; this.tickAll(); }

  // papírszámlák egyenlege (a tableten, számlánként szerkeszthető)
  balances() {
    // v4.55 egyszeri átállás: ha a mentett felosztás még a régi alapértelmezés (42 500 / 42 500 / 17 000), az új felosztásra vált;
    // a kézzel beállított (eltérő) egyenlegekhez nem nyúl
    if (!getPref("paper.alloc455", 0)) { const o = getPref("paper.bal7", null);
      if (o && Object.entries(OLD_ALLOC).every(([a, v]) => +o[a] === v)) setPref("paper.bal7", { ...o, "Fő": 51000, Al1: 51000, SB: 0 });
      setPref("paper.alloc455", 1); }
    const b = getPref("paper.bal7", {}); return Object.fromEntries(ALL_ACC.map(a => [a, b[a] != null && isFinite(+b[a]) ? +b[a] : DEF_ALLOC[a] ?? DEFAULT_BAL])); }

  // a folyamatos rács végigjátszása a 15m gyertyákon (csak HYPE-pal kereskedünk: a többinél méretezés nélkül)
  // src: { d, st } – más adatokon (pl. az összimuláció: 55 nap + élő) is lefuttatható; ilyenkor nem kerül a gyorsítótárba
  runSim(key, src) { const g = this.runSimGen(key, src); let r = g.next(); while (!r.done) r = g.next(); return r.value; }
  // darabolt futtatás (v4.68): a számolás közben a felület él; prog(0–1) a folyamatjelzőnek
  async runSimAsync(key, src, prog) { const g = this.runSimGen(key, src); let r = g.next(), t0 = Date.now();
    while (!r.done) { if (Date.now() - t0 > 40) { if (prog) try { prog(r.value); } catch {} await new Promise(res => setTimeout(res, 0)); t0 = Date.now(); } r = g.next(); } return r.value; }
  *runSimGen(key, src) {
    const d = src ? src.d : this.data.get(key), st = src ? src.st : this.store(key), hype = this.insts[key].short === "HYPE";
    if (!d || !d.bars15.length) return null;
    const days = Object.values(st.days).sort((a, b) => a.T - b.T).map(x => ({ ...x, L: londonClose(x.T) }));   // v2.8: a rajzolt nyíl nem swing-cél
    const bars = d.bars15.filter(b => b.t >= (days[0] ? days[0].T : Infinity));
    // belépési szűrő (volumendivergencia 5m/15m + RSI/KDJ): a rácsra és a silver bulletre is
    const b5 = d.bars5 ? d.bars5.filter(b => b.t >= (days[0] ? days[0].T - 86400000 : 0)) : null;
    const filter = makeFilter(b5, b5 ? to15(b5) : d.bars15);
    const bal = (src && src.bal) || this.balances(), tick = this.insts[key].tick, V = (src && src.v) || this.variant || (RULES.v >= 4.76 ? REAL_V : {}), X = V.stake || 1;   /* 2026-12-08 javítás: az Élő nézet K1-e eddig üres változattal ({}) számolt, nem a REAL_V-vel – így a papír nem azt számolta, amit a robot */
    const trend = V.trend || V.extTrend ? trendFn(d.daily, V.trend || V.extTrend) : null;
    const gridCfg = { v: V, noSwing: RULES.v >= 3.2, bePlus: RULES.v >= 3.3 ? 0.1 : null, trend, filter, tick, bal, remMode: getPref("paper.remMode", "a"), swan: SWAN, six: hype ? 6 : null, sized: hype, minTp2: (avg, p) => hype ? 2 : Math.max(2 * ((p && p.atr) || avg * 0.004), avg * 0.004) };
    // v3.0 SB: az indikátor Wyckoffja (1h, óránként, csak lezárt gyertyákból) és a rajzolt nyilak iránya
    const wyC = new Map(), H1 = d.bars || [];
    const wyAt = t => { const h = Math.floor(t / 3600000); if (wyC.has(h)) return wyC.get(h); let lo = 0, hi = H1.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (H1[m].t + 3600000 <= t) { k = m; lo = m + 1; } else hi = m - 1; }
      let w = null; if (k >= 200) { try { w = wyckoff(H1.slice(Math.max(0, k - 1499), k + 1).map(b => ({ ...b, done: true })), 80); } catch { w = null; } } wyC.set(h, w); return w; };
    const all = (() => { try { return loadDrawings(key).filter(x => x.pts && x.pts.length); } catch { return []; } })();
    const drw = all.filter(x => x.fin);   // v4.1: a vonalak csak a „!”-lel lezárva, a lezárás pillanatától
    // v4.5: a nyilak lezárás nélkül is számítanak, a rajzolásuk pillanatától (régi nyílnál, ahol ez nincs meg: a lezárástól, vagy a nyíl utolsó pontjától)
    const kt = x => x.at ?? x.fin ?? Math.max(...x.pts.map(q => q.t));
    // v5.03 V.altUt (Zsófi, 2026-12-19 22:59–23:07: „Azt hittem, hogy a folyamatos nyíl útvonalterv is lehet.” · „Mindegyik folyamatos alternatíva,
    //  a ceruzás rajz is.” · „Az alternatívának is van iránya, az egy minta.” · „Ezek a robotnak mutatnak lehetséges utakat.” · „Akkor írd meg.”):
    //  a törött vonalas nyíl és a szabadkézi rajz LEHETSÉGES ÚT (minta). Amíg az ár nem indul el rajta, nem tilt és nem lép be belőle; ha eléri
    //  az első fordulóját (±0,5 %), onnan szakaszonként egyenes nyílként számít (irány, tiltás, hegyzóna-belépő, cél), és fordulónként lép tovább.
    //  Több igazolt út közül a később igazolt számít (arrowAct: a legutóbbi). Az egyenes nyíl változatlan.
    const arrows = (RULES.v >= 4.5 ? all : drw).filter(x => (x.type === "arrow" || (!V.altUt && x.type === "path")) && x.pts.length >= 2).map(x => ({ ...x, fin: kt(x) }))
      .concat(V.altUt ? altSegments(all, d.bars5 || [], kt) : []);
    // v4.52: minden rajz jelként számít a rajzolásától (lezárás nélkül): vízszintes vonal/sugár, Fib-szintek, csatorna széle és közepe,
    // trendvonal (jobbra meghosszabbítva) – DCA- és TP-jelöltek; a Long/Short doboz célja TP-jelölt (amíg nem teljesült), a belépője vonal
    const V452 = RULES.v >= 4.52, since = x => V452 ? kt(x) : x.fin;
    const lnAt = (a, b, t) => b.t === a.t ? b.p : a.p + (b.p - a.p) * (t - a.t) / (b.t - a.t);
    const posHit = new Map();
    const posDone = (x, t) => { if (!posHit.has(x.id)) { const [e, , tp] = x.pts, dir = x.type === "long" ? 1 : -1; let h = Infinity; for (const b of d.bars5 || []) if (b.t >= Math.max(e.t, kt(x)) && (dir > 0 ? b.h >= tp.p : b.l <= tp.p)) { h = b.t; break; } posHit.set(x.id, h); } return posHit.get(x.id) <= t; };
    const drawLines = t => { const out = [];
      for (const x of (V452 ? all : drw)) { const s0 = since(x); if (!(s0 <= t)) continue; const P = x.pts;
        if (x.type === "hline" || x.type === "ray") out.push({ p: P[0].p, n: 9, why: "rajzolt vonal" });
        else if (!V452) continue;
        else if (x.type === "fib" && P.length === 2) for (const lv of [0.382, 0.5, 0.618, 0.786]) out.push({ p: P[1].p + (P[0].p - P[1].p) * lv, n: 9, why: `rajzolt Fib ${lv}` });
        else if (x.type === "channel" && P.length === 3) { const off = P[2].p - lnAt(P[0], P[1], P[2].t), b0 = lnAt(P[0], P[1], t); out.push({ p: b0, n: 9, why: "rajzolt csatorna széle" }, { p: b0 + off, n: 9, why: "rajzolt csatorna széle" }, { p: b0 + off / 2, n: 9, why: "rajzolt csatorna közepe" }); }
        else if (x.type === "trend" && P.length === 2 && t >= Math.min(P[0].t, P[1].t)) out.push({ p: lnAt(P[0], P[1], t), n: 9, why: "rajzolt trendvonal" });
        else if ((x.type === "long" || x.type === "short") && P.length === 3) out.push({ p: P[0].p, n: 9, why: "rajzolt belépő" });
      }
      return out.filter(z => isFinite(z.p) && z.p > 0); };
    const arrowTips = t => arrows.filter(a => kt(a) <= t && (a.hitAt == null || a.hitAt > t)).map(a => ({ p: a.pts[a.pts.length - 1].p, why: "nyílhegy" }))   // a teljesült nyíl utána már nem cél
      .concat(V452 ? all.filter(x => (x.type === "long" || x.type === "short") && x.pts.length === 3 && kt(x) <= t && !posDone(x, t)).map(x => ({ p: x.pts[2].p, why: "rajzolt cél" })) : []);
    const userLines = drawLines;
    // a hozzá időben legközelebbi (±24 óra) nyíl: lefelé mutató nyíl = long belépő (a hegyénél), felfelé = short
    const arrowDir = t => { let best = null; for (const a of arrows) { const q = a.pts[a.pts.length - 1], p0 = a.pts[a.pts.length - 2]; if (kt(a) > t || q.p === p0.p || Math.abs(q.t - t) > 86400000) continue; if (!best || Math.abs(q.t - t) < Math.abs(best.q.t - t)) best = { q, dir: q.p < p0.p ? 1 : -1 }; } return best ? best.dir : 0; };
    // v4.98 (Zsófi, 2026-12-17 – „lefelé is van még nyilam … nézem az irányváltást, szedek ki nyilakat”): a most élő nyíl – a rajzolás óta, amíg az ár
    //  el nem érte a hegyét (hitAt), és a hegy ideje + 24 óra le nem telt; több élő közül a legutóbb rajzolt. Iránya = a mozgás iránya a hegyéig.
    // (2026-12-18, Zsófi: „Az is szabály, hogy nem pont a nyíl vége.” – „Igen”) a nyíl a hegye körüli ±0,5 %-os zónában már elértnek számít
    //  (ott a fordulós belépő engedett) – a robot is a saját 5m gyertyáiból számolja, nem csak a chart által megjelölt pontos érintést (hitAt)
    const ZH = new Map(), zHit = a => { if (ZH.has(a)) return ZH.get(a); const P = a.pts, q = P[P.length - 1], pr = P[P.length - 2], dr = Math.sign(q.p - pr.p); let h = a.hitAt ?? Infinity;
      if (dr) { const from = a.at ?? a.fin ?? P[0].t; for (const b of d.bars5 || []) { if (b.t + 1 < from || b.done === false || b.t >= h) continue; if (dr > 0 ? b.h >= q.p * 0.995 : b.l <= q.p * 1.005) { h = b.t; break; } } }
      ZH.set(a, h); return h; };
    // (2026-12-18, javítás) a nyíl a RAJZOLÁS idejétől (at) él – eddig a „fin” mezőt nézte, ami sok nyílnál hiányzott, így azok a múltban is
    //  élőnek számítottak (a mérésben előretekintés), és a „legutóbb rajzolt” sorrend véletlenszerű lett
    // v5.11 V.arwVon (Zsófi, 2026-12-22 19:18: „Zöld nyilak érvényesek, mert még nem törte át az ár a trendvonalukat, feketék is, mert még nem ért le az ár
    //  a trendvonalig.”) 1) NYÍL ↔ VONAL: a nyíl a saját vonaláról indul (azonos szín, a kezdőpontnál 1 %-on belül; ha nincs, bármely szín 0,3 %-on belül).
    //  Várakozik, amíg az ár 15 perces záróval a nyíl oldalára nem kerül; onnantól él; ha záróval (0,1 %-nál jobban) visszatöri a vonalat, érvényét veszti.
    //  Vonal nélküli nyíl: a régi szabály. 2) KÉT IRÁNY: ha felfelé és lefelé is van élő nyíl, mindkettő lehetséges út – egyik sem tilt.
    //  Mérés (12-02 – 12-22, a rajzok időhű állapotával, a robot kártya nélkül): eddigi 11 133 $ → 16 504 $, legnagyobb visszaesés −3 528 → −2 882 $
    const vonalai = V.arwVon ? all.filter(x => (x.type === "trend" && x.pts.length === 2 && x.pts[0].t !== x.pts[1].t) || x.type === "hline") : [];
    const vAt = (l, t) => l.type === "hline" ? l.pts[0].p : lnAt(l.pts[0], l.pts[1], t);
    const par = a => { const s0 = a.pts[0], C = vonalai.map(l => ({ l, d: Math.abs(vAt(l, s0.t) / s0.p - 1), same: l.color === a.color }))
      .filter(z => z.l.type === "hline" ? z.d < 0.003 : s0.t >= Math.min(z.l.pts[0].t, z.l.pts[1].t) - 3600000 && z.d < (z.same ? 0.01 : 0.003)).sort((p, q) => (q.same - p.same) || p.d - q.d); return C[0] ? C[0].l : null; };
    let zarok = null; const zar15 = () => { if (!zarok) { const m = new Map(); for (const b of d.bars5 || []) if (b.done !== false) m.set(Math.floor(b.t / 900000) * 900000 + 900000, b.c); zarok = [...m.entries()]; } return zarok; };
    const ERV = new Map(), erv = a => { if (ERV.has(a)) return ERV.get(a); const l = par(a); let r = { from: -Infinity, to: Infinity };
      if (l) { const dr = Math.sign(a.pts[a.pts.length - 1].p - a.pts[0].p), ka = kt(a), s0 = Math.min(a.pts[0].t, ka); let from = Infinity, to = Infinity;
        for (const [zt, zc] of zar15()) { if (zt < s0) continue; const v = vAt(l, zt), k = dr * (zc - v) / v; if (from === Infinity) { if (k > 0.001) from = Math.max(zt, ka); } else if (k < -0.001) { if (zt <= ka) { from = Infinity; continue; } to = zt; break; } }
        r = { from, to }; } ERV.set(a, r); return r; };
    const ervOk = (a, t) => { if (!V.arwVon) return true; const e = erv(a); return t >= e.from && t < e.to; };
    const arrowAct = t => { if (V.arwVon) { let f = 0, l = 0; for (const a of arrows) { const q = a.pts[a.pts.length - 1], p0 = a.pts[0]; if (kt(a) > t || q.p === p0.p || !ervOk(a, t) || zHit(a) <= t || Math.max(...a.pts.map(z => z.t)) + 86400000 < t) continue; if (q.p > p0.p) f++; else l++; } if (f && l) return null; }
      let best = null; for (const a of arrows) if (ervOk(a, t)) { const q = a.pts[a.pts.length - 1], p0 = a.pts[0], ka = kt(a); if (ka > t || q.p === p0.p) continue;
        if (zHit(a) <= t) continue; if (Math.max(...a.pts.map(z => z.t)) + 86400000 < t) continue;
        if (!best || ka > best.k) best = { k: ka, dir: q.p > p0.p ? 1 : -1, tip: q.p }; } return best; };
    // V.nyhRajz (Zsófi, 2026-12-18 13:34 / 13:41 / 13:53: „A nyíl a célnál tiltson, mert akkor ott fordulhat a mozdulat.” – „A nyilak hegye körüli
    //  zóna az érdekes!” – „ott fordulhat az ár”): a t-kor élő rajzolt nyilak (rajzolva, a hegy ±0,5 %-a még nem teljesült, a hegy ideje + 24 óra
    //  nem telt le) – a stratégia nyílhegy-belépője (V.nyh) ezek hegyénél is belép a nyíllal szemben
    const arrowsLive = t => { const out = []; for (const a of arrows) { if (!ervOk(a, t)) continue; const q = a.pts[a.pts.length - 1], p0 = a.pts[0], ka = kt(a); if (ka > t || q.p === p0.p) continue;
        if (zHit(a) <= t) continue; if (Math.max(...a.pts.map(z => z.t)) + 86400000 < t) continue;
        out.push({ id: a.id, k: ka, dir: q.p > p0.p ? 1 : -1, tip: q.p, o: p0.p, exp: Math.max(...a.pts.map(z => z.t)) + 86400000 }); } return out; };
    // V.hegyRk (Zsófi, 2026-12-18 14:06–14:20: „a robot rsikdjt használhat a megerősítéshez” – „ha ez a kettő stimmel, akkor megnyithatja”):
    //  azok a rajzolt nyilak, amelyek hegyét (±0,5 %) az ár az utolsó 4 órában érte el (a nyíl élete alatt) – a hegyzónás RSI-KDJ belépőhöz
    const arrowsZone = t => { const out = []; for (const a of arrows) { if (kt(a) > t || !ervOk(a, Math.min(t, zHit(a)))) continue; const q = a.pts[a.pts.length - 1], p0 = a.pts[0]; if (kt(a) > t || q.p === p0.p) continue;
        const h = zHit(a); if (!(h <= t && t <= h + 4 * 3600000) || h > Math.max(...a.pts.map(z => z.t)) + 86400000) continue;
        out.push({ id: a.id, dir: q.p > p0.p ? 1 : -1, tip: q.p, o: p0.p, hit: h }); } return out; };
    // v4.98 Elemzés kártya (Zsófi, 2026-12-17 – „a tegnapi elemzésem általad leírt verzióját kellett volna megkapnia” → „Megépíthetjük most”):
    //  szezso.elemzes.<key> = [{ id, at, dir (1/-1), inval, conf, targets: [], days, setups: [{ dir, entry, dcas: [], tp, stop }], note }]. Élő kártya:
    //  a legutóbbi, amelyet t előtt rögzítettek, nem járt le (at + days), és az ára nem zárt 1h-n az érvénytelenítő szint túloldalán.
    const cards = (() => { try { return (JSON.parse(localStorage.getItem("szezso.elemzes." + key)) || []).filter(c => c && c.at && c.dir); } catch { return []; } })().sort((a, b) => a.at - b.at);
    const invAt = new Map(); for (const c of cards) { let T = Infinity; if (c.inval > 0) for (const b of H1) if (b.t >= c.at && b.done !== false && (c.dir > 0 ? b.c < c.inval : b.c > c.inval)) { T = b.t + 3600000; break; } invAt.set(c.id, T); }
    const elemAct = t => { for (let q = cards.length - 1; q >= 0; q--) { const c = cards[q]; if (c.at > t) continue; if (t > c.at + (c.days || 3) * 86400000 || t >= invAt.get(c.id)) return null; return c; } return null; };
    // (v5.10, 2026-12-22) azonnali kártya – csak a robot tölti (szezso.elemzes.<key>.live = { prev: a most érkezett kártya, run: { id: { bar, fills } } }); az appban üres
    const cardLive = (() => { try { const L = JSON.parse(localStorage.getItem("szezso.elemzes." + key + ".live") || "null"); if (!L) return {};
      return { cardPrev: L.prev ? cards.find(c => c.id === L.prev) || null : null, cardRun: (id, bar) => { const r = (L.run || {})[id]; return r && r.bar === bar && r.v !== 2 ? r : null; },
        // (v5.12) egy gyertyán belül több kártya: a gyertya szakaszai sorrendben – [{ C: null, fills: az első kártya előtti töltések }, { C: kártya, fills: az alatta történt töltések }, …]
        cardSegs: bar => { const R = Object.entries(L.run || {}).filter(([, r]) => r.v === 2 && r.bar === bar && r.done).sort((a, b) => a[1].t - b[1].t); if (!R.length) return null;
          return [{ C: null, fills: R[0][1].pre || [] }, ...R.map(([id, r]) => ({ C: cards.find(c => c.id === id) || null, fills: r.fills || [] }))]; },
        cardById: id => cards.find(c => c.id === id) || null,
        cardNow: L.now ? { bar: L.now.bar, segs: L.now.segs.map(x => ({ C: x.id ? cards.find(c => c.id === x.id) || null : null, fills: x.fills || [] })) } : null }; } catch { return {}; } })();
    // napi EMA20 (lezárt napi gyertyákból) a short-őrhöz
    const DYc = (d.daily || []).filter(b => b.done !== false), e20 = []; { let v = DYc.length ? DYc[0].c : 0; for (const b of DYc) { v = b.c * 2 / 21 + v * 19 / 21; e20.push(v); } }
    const dailyAt = t => { let lo = 0, hi = DYc.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (DYc[m].t + 86400000 <= t) { k = m; lo = m + 1; } else hi = m - 1; } return k >= 25 ? { c: DYc[k].c, h: DYc[k].h, l: DYc[k].l, e20: e20[k], e20p: e20[k - 5] } : null; };
    // v4.0: a „biztos” belépők jelzői – 1h supertrend és PD (óránként), nagy mozgás (3 nap ≥ 1,5 napi ATR a belépő ellen), 1d/4h order blokkok
    const V4 = RULES.v >= 4, stC = new Map(), h1At = t => { let lo = 0, hi = H1.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (H1[m].t + 3600000 <= t) { k = m; lo = m + 1; } else hi = m - 1; } return k; };
    const engAt = t => { const h = Math.floor(t / 3600000); if (stC.has(h)) return stC.get(h); const k = h1At(t); let r = null;
      if (k >= 200) { const sl = H1.slice(Math.max(0, k - 1499), k + 1).map(b => ({ ...b, done: true })); try { const st = supertrend(sl), pd = premiumDiscount(sl); r = { st: st ? st.trend : 0, pd: pd && pd.sr ? (pd.sr.premium ? -1 : 1) : 0 }; } catch { r = null; }
        if (r && V4) { try { const n = sl.length, ch = (allPatterns(sl).chart || []).map(x => x.dir ?? (x.bull ? 1 : x.bull === false ? -1 : 0)), vd = volDivergence(sl, 5, 6, atr(sl, 14)).filter(v => v.b >= n - 7).pop();
          r.ch = ch; r.vd = vd ? (vd.bear ? -1 : 1) : 0;
          if (!r.vd && (V.vd3 ?? RULES.v >= 4.4)) { const v3 = vol3(sl, n - 3).pop(); if (v3) r.vd = v3.bear ? -1 : 1; }   /* v4.4: 3 gyertyás volumendivergencia is számít */ } catch { r.ch = []; r.vd = 0; } } }
      stC.set(h, r); return r; };
    const aD = []; { let v = 0; for (let k = 0; k < DYc.length; k++) { const x = DYc[k], p = DYc[k - 1] || x, tr = Math.max(x.h - x.l, Math.abs(x.h - p.c), Math.abs(x.l - p.c)); v = k < 14 ? (v * k + tr) / (k + 1) : (v * 13 + tr) / 14; aD.push(v); } }
    const bigAt = (t, dir) => { let lo = 0, hi = DYc.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (DYc[m].t + 86400000 <= t) { k = m; lo = m + 1; } else hi = m - 1; } return k >= 15 && dir * (DYc[k].c - DYc[k - 3].c) < -1.5 * aD[k]; };
    const obC = new Map(), B4c = (d.bars4 || []).filter(b => b.done !== false);
    const obAt = (t, dir) => { const key = Math.floor(t / 14400000); let o = obC.get(key);
      if (!o) { const f4 = B4c.filter(b => b.t + 14400000 <= t).slice(-1000).map(b => ({ ...b, done: true })), d1 = DYc.filter(b => b.t + 86400000 <= t).map(b => ({ ...b, done: true }));
        const a = f4.length > 210 ? orderBlocks(f4) : { bulls: [], bears: [] }, c = d1.length > 210 ? orderBlocks(d1) : { bulls: [], bears: [] };
        o = { 1: [...a.bulls, ...c.bulls].map(x => x.top), [-1]: [...a.bears, ...c.bears].map(x => x.bot) }; obC.set(key, o); }
      return o[dir] || []; };
    const ob1C = new Map(), ob1dAt = (t, dir) => { const key = Math.floor(t / 86400000); let o = ob1C.get(key);
      if (!o) { const d1 = DYc.filter(b => b.t + 86400000 <= t).map(b => ({ ...b, done: true })), c = d1.length > 210 ? orderBlocks(d1) : { bulls: [], bears: [] }; o = { 1: c.bulls.map(x => x.top), [-1]: c.bears.map(x => x.bot) }; ob1C.set(key, o); }
      return o[dir] || []; };
    const RISKP = V.sbRiskPct ?? +getPref("paper.risk2", RISK_DEF);
    const XF = V.transfers ?? (() => { const x = getPref("paper.transfers", []); return Array.isArray(x) ? x : []; })();
    // (2026-12-10, Zsófi: „Építsd be.”) kézi körzárás a Robot fülről (PIN): [{ t0: az első töltés ideje, dir, T: a kérés ideje }]
    const MCL = (() => { const x = getPref("paper.manualClose", []); return Array.isArray(x) ? x : []; })();
    const MTP = (() => { const x = getPref("paper.manualTp", []); return Array.isArray(x) ? x : []; })();   // (v5.27) TP átállítása a Robot fülről
    const RAVG = (() => { const x = getPref("paper.realAvg", {}); return x && typeof x === "object" ? x : {}; })();   // (2026-12-17) a robot valódi tőzsdei átlagárai körönként
    const v4cfg = V4 ? { pendOut: true, arrowAct, arrowsLive, arrowsZone, elemAct, ...cardLive, ofAt: typeof globalThis.szezsoOfAt === "function" ? globalThis.szezsoOfAt : null, harmAt: typeof globalThis.szezsoHarm === "function" ? globalThis.szezsoHarm : null, profAt: typeof globalThis.szezsoProf === "function" ? globalThis.szezsoProf : null, manualClose: MCL, manualTp: MTP, realAvg: (t, T) => { const x = RAVG[`${t.window || ""}|${t.dir}|${t.fills && t.fills[0] ? t.fills[0].t : ""}|${t.sub || ""}`]; return x && !(T != null && x.t != null && T <= x.t) ? x.a ?? null : null; }, realEntry: (t, T) => { const x = RAVG[`${t.window || ""}|${t.dir}|${t.fills && t.fills[0] ? t.fills[0].t : ""}|${t.sub || ""}`]; return x && !(T != null && x.t != null && T <= x.t) ? x.e ?? null : null; }, sbAccs: V.sbAccs ?? (RULES.v >= 4.5 ? ACC_NAMES.filter(a => bal[a] > 0) : ACC_NAMES.slice(0, 5)), safeAcc: V.safeAcc !== undefined ? V.safeAcc : (bal.SB > 0 ? "SB" : null), sbRisk: RULES.v >= 4.2 ? RISKP : 0.25, rsiK: RULES.v >= 4.2, crashCap: RULES.v >= 4.3, xfer: (a, t) => XF.reduce((x, f) => x + (f.t <= t ? (f.to === a ? f.amt : f.from === a ? -f.amt : 0) : 0), 0), xferExt: t => XF.reduce((x, f) => x + (f.t <= t ? (f.from === "Külső" ? f.amt : f.to === "Külső" ? -f.amt : 0) : 0), 0), subLiq: RULES.v >= 4.2, vdBoost: RULES.v >= 4.69 ? 1 : RULES.v >= 4.2 ? 1.5 : 1, minFrac: RULES.v >= 4.52 ? 0.1 : 0, dcaGuard: RULES.v >= 4.53 ? 0.06 : 0, dcaPct: RULES.v >= 4.53 ? 0.06 : 0, ido: RULES.v >= 4.54 ? 0.01 : 0, idoMode: "dca", idoTp: 0.03, maxAge: RULES.v >= 4.56 ? 14 : 0, ageExit: "be", gpDca: RULES.v >= 4.57 ? "at" : 0, gpDist: 0.08, gpMin: 8, trimAge: RULES.v >= 4.57 ? 14 : 0, trimRe: 0.03, trimReX: 1.5, bounce: RULES.v >= 4.57 ? 0.618 : 0, rkKX: RULES.v >= 4.58 ? 0.01 : undefined, rkRev: RULES.v >= 4.69 ? 0 : RULES.v >= 4.58 ? 1 : 0, rkRevTp: RULES.v >= 4.58, gapDca: RULES.v >= 4.58 ? 1 : 0, gapDir: 0, bnc: RULES.v >= 4.59 ? 0.005 : 0, bncRev: RULES.v >= 4.59 ? 1 : 0, revGuard: RULES.v >= 4.59, cupGap: RULES.v >= 4.59 ? 0.12 : 0, cupDir: -1, cupH: RULES.v >= 4.69 ? 0 : RULES.v >= 4.59 ? "full" : 0, rkSplit: RULES.v >= 4.59 ? 0.5 : 0, d1Tgt: RULES.v >= 4.59, d1Hold: RULES.v >= 4.59, d1Min: 30, cupAE: RULES.v >= 4.6, cupBO: RULES.v >= 4.6, vob: RULES.v >= 4.61 ? "wc" : 0, vobGuard: RULES.v >= 4.61, cme: RULES.v >= 4.62, cmeGuard: RULES.v >= 4.62, cmeExit: RULES.v >= 4.62, cmeMin: RULES.v >= 4.63 ? 0.002 : 0.003, sigVb: RULES.v >= 4.64, sigRs: RULES.v >= 4.64, sigX: RULES.v >= 4.67 ? 1 : 0.5, bncTrack: RULES.v >= 4.65, sbSpace: RULES.v >= 4.66 ? 0.04 : 0, sigVbDir: RULES.v >= 4.68 ? 1 : 0, ts: RULES.v >= 4.69 ? 1 : 0, lsw: RULES.v >= 4.69 ? 1 : 0, lswN: 3, sbL4u: RULES.v >= 4.69 ? 2 : null, cupX: RULES.v >= 4.69 ? 0.75 : 1, cmeOne: RULES.v >= 4.69 ? 1 : 0, sz: RULES.v >= 4.70 ? 1 : 0, szOnly: RULES.v >= 4.70 ? "agree" : null, szX: 0.5, szExt: RULES.v >= 4.71 ? "ext" : null, szConf: RULES.v >= 4.72 ? 1 : 0, szSize: RULES.v >= 4.74 ? 1 : 0, htf: RULES.v >= 4.74 ? "size" : null, wyConf: RULES.v >= 4.75 ? "rsi" : null, ofVeto: RULES.v >= 4.64 ? ofVeto : null, btc1h: this.cmeBars || null, cmeList: this.cmeList || [], ob1dAt, arrowTips, chAt: t => { const r = engAt(t); return r && r.ch || []; }, vdAt: t => { const r = engAt(t); return r && r.vd || 0; }, subBal: a => (V.subBals && V.subBals[a] != null ? V.subBals[a] : bal[a]) * X, bigAt, obAt, stAt: t => { const r = engAt(t); return r ? r.st : 0; }, pdAt: t => { const r = engAt(t); return r ? r.pd : 0; }, bars4h: d.bars4 } : {};
    const VEN = VENUES[venue()], FM = this.fundMaps && this.fundMaps[venue()];
    if (hype && !FM) this.loadFund();
    if (hype && RULES.v >= 4.62 && !(this.cmeList && Date.now() - this.cmeT < 240000)) this.loadCme();
    // Zsófi, 2026-12-03: az „Élő” a tényleges papír-kezdéstől (pref paper.liveStart; alapból 2026.11.26. 00:00) – előtte nincs új kör, a jelzők a teljes előzményből számolnak
    const startT = !src && RULES.v >= 4.66 ? +getPref("paper.liveStart", 1795647600000) : (src && src.startT) || 0;
    const sbRun = hype && d.bars5 && days[0] ? extEq => simulateSBGen(d.bars5.filter(b => b.t >= days[0].T && b.done !== false), { ...v4cfg, startT, maker: VEN.maker, taker: VEN.taker, fund: FM || null, userLines, v: V4 ? { noExt: 1, ...V } : V, sb3: RULES.v >= 3, bePlus: RULES.v >= 3.3 ? 0.1 : null, extBE: RULES.v >= 3.2 ? 0.5 : null, sbGuard: RULES.v >= 3.1 ? 'ema' : null, wyAt, arrowDir: RULES.v >= 4.5 ? null : arrowDir, dailyAt, trend, filter, tick, sized: true, bal: bal.SB * X, swan: SWAN, extStart: ACC_NAMES.reduce((s, a) => s + bal[a], 0), extEq, bars1h: (d.bars || []).filter(b => b.done !== false),
      // vastag egyezésvonalak a silver bullet belépőjéhez: az adott nap tervéből (15m, 1h, 4h)
      gpz: t => { const day = days.filter(x => x.T <= t).pop() || days[0]; return (day.long && day.long.cand && day.long.cand.gpz) || (day.short && day.short.cand && day.short.cand.gpz) || []; },
      cfLines: t => { const day = days.filter(x => x.T <= t).pop() || days[0]; return ["long", "short"].flatMap(k => day[k] && day[k].cand ? ["m15", "h1", "h4"].flatMap(f => (day[k].cand[f] && day[k].cand[f].cf) || []) : []).filter(g => g.n >= 5); } }) : null;
    // vészfék a teljes fiókra (rács + SB): az SB előzetes görbéje a rácsnak, a rács görbéje az SB-nek
    const noGrid = V.noGrid ?? RULES.v >= 4;   // v4.68: rács nélkül az első (extEq nélküli) SB-futás csak a rácsnak kellett – kihagyva, fele annyi számolás
    const sb0 = sbRun && !noGrid ? yield* sbRun(null) : null;
    const sim = simulate(noGrid ? [] : days, bars, { ...gridCfg, extStart: hype ? bal.SB : 0, extEq: sb0 ? curveAt(sb0.curve) : null }, Date.now());
    sim.days = days; sim.key = key; sim.hype = hype; sim.rules = RULES;
    if (sbRun) sim.sb = yield* sbRun(curveAt(sim.curve));
    // RSI kereskedés: mindig a legalsó rácsnak fenntartott számlán (Al4); a vészfék itt is megállítja az új belépőt
    if (hype && days[0] && (V.noRSI ?? RULES.v >= 3.3)) sim.rsi = { trades: [], events: [] };   // v3.3: az RSI-kereskedés kikerült (nullás volt)
    else if (hype && days[0]) {
      const acc = ACC_NAMES[ACC_NAMES.length - 1], hs = sim.halts || [];
      const halted = t => { let on = false; for (const h of hs) { if (h.t > t) break; on = h.on; } return on; };
      const wt = (sim.sb && sim.sb.winTp) || [];
      const winAt = (t, dd) => { let lo = 0, hi = wt.length - 1, r = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (wt[m][0] <= t + 600000) { r = m; lo = m + 1; } else hi = m - 1; } return r >= 0 && wt[r][0] >= t - 900000 ? wt[r][dd > 0 ? 1 : 2] : null; };
      const cfLines = t => { const day = days.filter(x => x.T <= t).pop() || days[0]; return ["long", "short"].flatMap(k => day[k] && day[k].cand ? ["m15", "h1", "h4"].flatMap(f => (day[k].cand[f] && day[k].cand[f].cf) || []) : []).filter(g => g.n >= 5); };
      sim.rsi = simulateRSI(d.bars15, d.bars, d.bars4, d.daily, { v: V, trend, winAt, cfLines, tick, sized: true, bal: bal[acc] * X, swan: SWAN, acc, from: days[0].T, halted });
    }
    if (!src) this.sims.set(key, sim);
    return sim;
  }

  // ── Összimuláció: a 10.07–11.28-i (55 napos) visszamérés + az élő adat, a mostani szabályokkal végigjátszva ──
  // A múlt a data/h18-hype.json-ból jön (18 hónap: gyertyák és a tervek úgy, ahogy a tablet elkészítette volna őket), utána az élő.
  // kind: "ossz" – az utolsó 180 nap; "h18" – a teljes 18 hónap (mindkettő a mostani szabályokkal)
  // funding-tábla (óra → ráta) a választott tőzsdéhez; egyszer töltődik le munkamenetenként, utána újraszámol
  loadFund() {
    const v = venue(); this.fundMaps = this.fundMaps || {}; this.fundInfo = this.fundInfo || {};
    if (this.fundMaps[v] || (this.fundLoading && this.fundLoading[v])) return (this.fundLoading || {})[v];
    (this.fundLoading = this.fundLoading || {})[v] = (async () => {
      const from = Date.UTC(2024, 11, 1), m = {};
      const hl = await hlFunding("HYPE", from, Date.now()).catch(e => { this.fundInfo[v] = "hiba: " + (e.message || e); return []; });
      for (const x of hl) m[Math.floor(x.t / 3600000) * 3600000] = x.rate;
      let info = `Hyperliquid óránkénti funding (${hl.length} óra)`;
      if (v === "okx") { const inst = (this.insts.HYPE && this.insts.HYPE.instId) || "HYPE-USD_UM_XPERP-310523";
        const ok = await okxFunding(inst).catch(() => []);
        if (ok.length) { const t0 = ok[0].t; for (const k of Object.keys(m)) if (+k >= t0) delete m[k]; for (const x of ok) m[Math.floor(x.t / 3600000) * 3600000] = x.rate;
          info = `OKX 8 órás funding ${new Date(t0).toISOString().slice(0, 10)}-től (${ok.length} elszámolás), előtte a Hyperliquid óránkénti rátái közelítésként`; }
        else info = "az OKX funding nem jött le – a Hyperliquid óránkénti rátái közelítésként"; }
      this.fundMaps[v] = m; this.fundInfo[v] = info; this.sims.clear(); this.osszSims = {};
      if (typeof document !== "undefined" && document.dispatchEvent && typeof CustomEvent !== "undefined") document.dispatchEvent(new CustomEvent("szezso:fund"));
      return m;
    })();
    return this.fundLoading[v];
  }
  // v4.62: a BTC CME-rései (a CME ülésrendjével a BTC-USDT-SWAP 1h gyertyáiból) – a 2 éves alap a data/h24-btc.json, utána az élő gyertyák
  loadCme() {
    if (this.cmeList && Date.now() - this.cmeT < 240000) return Promise.resolve(this.cmeList);
    if (this.cmeLoading) return this.cmeLoading;
    this.cmeLoading = (async () => {
      try { const j = this.btcBase || (this.btcBase = await (await fetch("data/h24-btc.json")).json());
        let bars = j.b1h.map(x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: x[5], done: true }));
        try { const live = await this.fetchLatest("BTC-USDT-SWAP", "1h"); if (live && live.length) bars = this.merge(bars, live); } catch { /* élő adat nélkül is megy */ }
        // JAVÍTVA 2026-12-11: a még nyitott órás gyertya is kell – a CME-rés a nyitóárából már az óra elején ismert (eddig a robot csak 1 órával később látta, és visszamenőleg „nyitott” kört)
        this.cmeBars = bars.map(b => ({ t: b.t, c: b.c }));
        const ny = nyClock(bars), r = cmeGaps(bars, ny), idx = new Map(bars.map((b, i) => [b.t, i]));
        const had = this.cmeList ? this.cmeList.length : -1;
        this.cmeList = r.gaps.map(g => { const i = idx.get(g.tRes); return { tRes: g.tRes, lvl: g.lvl, o: bars[i].o, fill: g.fill, wk: ny.wd[i] === 0 }; }); this.cmeT = Date.now();
        if (had !== this.cmeList.length) { this.sims.clear(); this.osszSims = {}; if (typeof document !== "undefined" && document.dispatchEvent && typeof CustomEvent !== "undefined") document.dispatchEvent(new CustomEvent("szezso:fund")); }
      } catch (e) { this.cmeErr = String(e.message || e); this.cmeList = this.cmeList || []; this.cmeT = Date.now(); }
      this.cmeLoading = null; return this.cmeList; })();
    return this.cmeLoading;
  }
  // A / B párhuzamos papír (Zsófi, 2026-12-03): B = a v4.64 új jelei (visszapattanás-minőség, relatív erő) teljes mérettel
  simB(key) { const d = this.data.get(key); if (!d || !d.bars15.length) return null; const lt = d.bars15[d.bars15.length - 1].t;
    if (this.simBc && this.simBc.key === key && this.simBc.lt === lt && this.simBc.n === this.sims.size) return this.simBc.sim;
    const sim = this.runSim(key, { d, st: this.store(key), v: RULES.v >= 4.76 ? { ...REAL_V, ...CAND_V } : { ...(this.variant || {}), ...(RULES.v >= 4.69 ? ALT_V : { sigX: RULES.v >= 4.67 ? 0.5 : 1 }) }, startT: RULES.v >= 4.66 ? +getPref("paper.liveStart", 1795647600000) : 0 }); this.simBc = { key, lt, sim, n: this.sims.size }; return sim; }
  // v4.68: egy nézet egyszerre csak egyszer számol (a darabolt futás alatt jövő újrarajzolások ugyanarra várnak)
  prepOssz(key, kind = "ossz") { this.osszPend = this.osszPend || {}; if (this.osszPend[kind]) return this.osszPend[kind];
    const pr = this._prepOssz(key, kind).finally(() => { delete this.osszPend[kind]; }); this.osszPend[kind] = pr; return pr; }
  async _prepOssz(key, kind = "ossz", force = false) {
    if (key === "HYPE") { await this.loadFund(); if (RULES.v >= 4.62) await this.loadCme(); }
    if (this.insts[key].short !== "HYPE") return null;
    // v4.55: „2 év + élő” (kind "h24") a data/h24-hype.json-ból (2024.12.18-tól); a 180 nap és a 18 hónap a h18-ból
    const kB = /B$/.test(kind), kb = kind.replace(/B$/, ""), ELO = kb === "elo", Y1 = kb === "y1", LS = +getPref("paper.liveStart", 1795647600000);
    // „elo” (v4.66): az Élő nézet ugyanazzal a hosszú előzménnyel számol, mint a 2 éves (a kezdés előtti 200 nap a jelzők bemelegítése, új kör csak a kezdéstől)
    const FILE = kb === "h24" || ELO || Y1 ? "data/h24-hype.json" : "data/h18-hype.json";
    this.osszBases = this.osszBases || {};
    if (!this.osszBases[FILE]) {
      const r = await fetch(FILE, { cache: "no-cache" });
      if (!r.ok) throw new Error((kind === "h24" ? "a 2 éves" : "a 18 hónapos") + " adatfájl nem tölthető be (" + r.status + ")");
      const j = await r.json(), dec = a => a.map(x => ({ t: x[0], o: x[1], h: x[2], l: x[3], c: x[4], v: x[5] }));
      const b5 = dec(j.b5), b15 = [];                                // a 15m gyertyák az 5m-ből
      for (const b of b5) { const t = Math.floor(b.t / 900000) * 900000, y = b15[b15.length - 1];
        if (y && y.t === t) { y.h = Math.max(y.h, b.h); y.l = Math.min(y.l, b.l); y.c = b.c; y.v += b.v; } else b15.push({ ...b, t }); }
      this.osszBases[FILE] = { ...j, bars5: b5, bars15: b15, bars: dec(j.b1h), bars4: dec(j.b4h), daily: dec(j.d1) };
    }
    const d = this.data.get(key), B = this.osszBases[FILE], st = this.store(key);
    const lastLive = d && d.bars15.length ? d.bars15[d.bars15.length - 1].t : 0;
    this.osszSims = this.osszSims || {};
    const c = this.osszSims[kind], BK = osszBucket(kind, lastLive);
    if (!force && c && c.lastLive === BK) return c.sim;
    // v4.68: az eszközön tárolt eredmény – ha ugyanabból az órából/napból van, azonnal kész; ha régebbi, azonnal megmutatja,
    //  és a háttérben (darabolva) újraszámol, utána frissül a nézet
    let SK = null; try { SK = "ossz|" + kind + "|v" + RULES.v + "|r" + RULES.reset + "|k" + SIM_FIX + "|" + JSON.stringify([getPref("paper.liveStart", 1795647600000), getPref("paper.bal7", {}), getPref("paper.transfers", []), getPref("paper.manualClose", []), getPref("paper.manualTp", []), getPref("paper.realAvg", {}), REAL_V, (() => { try { return loadDrawings(key).map(x => x.id + ":" + (x.hitAt || "")).join(","); } catch { return 0; } })(), (() => { try { return localStorage.getItem("szezso.elemzes." + key) || ""; } catch { return ""; } })()]); } catch { SK = null; }
    if (SK && !force) { const hit = await simGet(SK);
      if (hit && hit.sim) { this.osszSims[kind] = { lastLive: BK, sim: hit.sim };
        if (hit.bk !== BK) setTimeout(() => { this._prepOssz(key, kind, true).then(() => { if (typeof document !== "undefined") document.dispatchEvent(new CustomEvent("szezso:fund")); }).catch(() => {}); }, 3000);
        return hit.sim; } }
    const m = (a, b) => this.merge(a, b || []);
    // 180 nap: ugyanabból az adatból, csak az utolsó 180 nap tervei (a jelzők a teljes előzményből számolnak)
    const Y1T = Y1 ? B.until - 365 * DAY : 0, from = ELO ? LS - 200 * DAY : Y1 ? Y1T - 200 * DAY : kb === "h18" || kb === "h24" ? (B.from ?? Math.min(...Object.values(B.days).map(x => x.T))) : B.until - 180 * DAY, bd = Object.fromEntries(Object.entries(B.days).filter(([, x]) => x.T >= from));
    const src = { d: { bars5: m(B.bars5, d.bars5), bars15: m(B.bars15, d.bars15), bars: m(B.bars, d.bars), bars4: m(B.bars4, d.bars4), daily: m(B.daily, d.daily) },
      st: { days: { ...bd, ...st.days } }, v: kB ? (RULES.v >= 4.76 ? { ...REAL_V, ...CAND_V } : { ...REAL_V, ...(RULES.v >= 4.69 ? ALT_V : { sigX: RULES.v >= 4.67 ? 0.5 : 1 }) }) : REAL_V, startT: ELO ? LS : Y1 ? Y1T : 0 };
    await new Promise(r => setTimeout(r, 30));                     // a „számolás…” felirat kirajzolódhasson
    const sim = await this.runSimAsync(key, src, p => { if (typeof document === "undefined") return; const e = document.getElementById("ossz-prog-" + kind); if (e) e.textContent = Math.round(p * 100) + " %"; });
    if (sim) { sim.calcT = Date.now(); sim.ossz = { from, until: B.until, synth: kb === "h18" || kb === "h24" ? B.synth : null, kind }; sim.balUsed = null; }
    this.osszSims[kind] = { lastLive: BK, sim };
    if (SK && sim) simPut(SK, { bk: BK, sim });
    return sim;
  }
  simOssz(key, kind = "ossz") { const d = this.data.get(key), lastLive = d && d.bars15.length ? d.bars15[d.bars15.length - 1].t : 0, c = (this.osszSims || {})[kind]; return c && c.lastLive === osszBucket(kind, lastLive) ? c.sim : null; }
  sim(key) { return this.sims.get(key) || this.runSim(key); }

  // az adatfülhöz: a napok tervei és a hozzájuk tartozó kereskedések
  history(key) {
    const s = this.sim(key);
    if (!s) return [];
    const out = [];
    for (const day of s.days.slice().reverse()) for (const k of ["long", "short"]) if (day[k])
      out.push({ T: day.T, day: fmtDay.format(day.T), plan: day[k], primary: day.primary === day[k].dir, trades: s.trades.filter(t => t.day === day.T && t.dir === day[k].dir) });
    return out;
  }

  // a chart rajzai egy számlához (null = Fő)
  items(key, lastT, barSec, account) {
    // JAVÍTVA 2026-12-12 (Zsófi: „sehol nincs a sárga pöttyös jelölés, entry, dca, tp”): a chart ugyanazt a számítást rajzolja, mint a papír
    //  „Élő” nézete és a robot (a 200 napos előzménnyel bemelegített „elo”) – eddig a rövid előzményű régi számításból rajzolt, abban a futó kör hiányzott
    const E = RULES.v >= 4.66 && this.osszSims && this.osszSims.elo, s = (E && E.sim) || this.sim(key);
    if (!s) return [];
    const acc = account || "Fő", T0 = asiaClose(Date.now()), items = [], bs = barSec * 1000;
    const t2 = lastT + 6 * bs, f = p => +p.toPrecision(6);
    const rsiFlag = this.rsiFlag(key), last = s.last ? s.last.c : NaN;
    const ALLV = acc === "Összes";   // (2026-12-10, Zsófi) egy számlaként: a két virtuális számla körei együtt
    const sbT = s.sb ? s.sb.trades.filter(t => ALLV ? (t.sub || "SB") !== "SB" : (t.sub || "SB") === acc).filter(t => t.state === "vár" || t.state === "aktív" || (t.state === "lezárva" && t.closeT >= T0)) : [];
    const rsT = s.rsi ? s.rsi.trades.filter(t => (ALLV || t.acc === acc) && (t.state === "aktív" || (t.state === "lezárva" && t.closeT >= T0))) : [];
    for (const t of [...s.trades, ...sbT, ...rsT]) {
      if (!ALLV && (t.sub || t.acc) !== acc) continue;
      const open = t.state === "aktív" || t.state === "részben" || t.state === "védett", today = t.day === T0;
      // nyitott, várakozó, és a ma lezárt kereskedések (szürkén); a lejárt megbízások nem
      // (2026-12-12, Zsófi: „a már lezárt kereskedésnek nem kell bent lennie”) – csak a futó és a várakozó kör
      if (!(open || t.state === "vár")) continue;
      const sb = t.acc === "SB", sd = (t.evt ? "Esemény " : t.window === "Mintakereskedés" ? "Minta " : t.rk ? "RSI " : t.safe ? "Biztos " : sb ? (t.sub && t.sub !== "SB" ? "Rács-SB " : "SB ") : "") + (t.dir > 0 ? "L" : "S"), old = !today && !sb, pre = old ? `${fmtDay.format(t.day)} ` : "";
      const t1 = Math.min(Math.max(t.from, lastT - 40 * bs), lastT - 12 * bs);
      const day = s.days.find(x => x.T === t.day), primary = day && day.primary === t.dir;
      // (2026-12-12) a futó kör minden felirata irányszínű (long zöld, short piros) – az előző napi is
      const w = !old && primary && !sb ? 3 : 2, base = open ? (t.dir > 0 ? COL.long : COL.short) : sb ? "#9C27B0" : old ? COL.old : t.dir > 0 ? COL.long : COL.short;
      const rows = [];
      t.legs.forEach((l, i) => { const nul = i > 0 && !((l.units || 0) > 0); if (!l.off) rows.push({ y: l.p, text: `${pre}${sd}${i ? "DCA" + i : "E"} ${f(l.p)}${nul ? (i < t.filled ? " (0 db – nem töltött)" : " (0 db)") : ""}`, done: i < t.filled && !nul, width: i ? Math.max(1, w - 1) : w, style: i ? "dotted" : "solid" }); });   // (2026-12-10) a kikapcsolt láb (off, pl. eseménykör 4. lába) nem rajzolódik
      if (t.tps) t.tps.forEach((x, i) => { if (t.shares[i]) rows.push({ y: x.p, text: sb ? `${sd}${t.tps.length > 1 ? "TP" + (i + 1) : "TP"} ${f(x.p)}${t.tps.length > 1 ? " · " + Math.round(t.shares[i] * 100) + "%" : ""}` : `${pre}${sd}${i < 3 ? "TP" + (i + 1) : "SWING"} ${f(x.p)} · ${Math.round(t.shares[i] * 100)}%`, done: t.tpHit.includes(i), width: Math.max(1, w - 1), style: "dashed" }); });
      if (t.stop != null) rows.push({ y: t.stop, text: `${pre}${sd}SL+ ${f(t.stop)}`, done: t.exits.some(e => /^pozitív stop/.test(e.why)), width: 1, style: "dashed", color: "#616161" });
      if (open && t.open > 0) items.push({ type: "dot", t: Math.max(t.fills[0].t, t1), p: t.avg, r: 7, color: "#B8860B", fill: "#FFD700" });   // arany pötty: a futó pozíció átlagára (a látható szakaszon)
      if (open && t.open > 0) {                                     // pozíció-vonal, mint a TradingView papírkereskedésénél
        const u = t.dir * (last - t.avg) * t.open;
        rows.push({ y: t.avg, text: `${sd} ${s.hype ? +t.open.toFixed(1) + " HYPE · " : ""}átl. ${f(t.avg)} · ${u >= 0 ? "+" : ""}${u.toFixed(2)}${s.hype ? " $" : ""}`, done: false, width: 2, style: "solid", color: base });
      }
      if (rsiFlag && !old && open && rsiFlag.dir === t.dir && (last - t.avg) * t.dir > 0 && t.tps) {
        const k = [0, 1, 2, 3].find(i => t.shares[i] && !t.tpHit.includes(i));
        if (k != null) rows.push({ y: t.tps[k].p, text: `RSI ${Math.round(rsiFlag.v)} ✋ (${rsiFlag.tf})`, done: false, width: 0, style: "solid", color: "#6A1B9A", noLine: true });
      }
      // korábbi napról futó kereskedésnél a múlt (teljesült lábak, elért TP-k) nem kell, csak ami még él
      if (old && !open) for (let k = rows.length - 1; k >= 0; k--) if (rows[k].done) rows.splice(k, 1);   // (2026-12-12) a futó kör belépője (✓) akkor is látszik, ha előző napi
      // lezárt kereskedésnél a nem teljesült lábak / el nem ért TP-k már nem élnek – ne maradjanak a charton
      if (t.state === "lezárva") for (let k = rows.length - 1; k >= 0; k--) if (!rows[k].done) rows.splice(k, 1);
      rows.sort((x, y) => x.y - y.y);
      let lastY = null, shift = 0;
      for (const row of rows) {
        // egymáshoz nagyon közeli szinteknél a címke vízszintesen elcsúszik
        shift = lastY != null && Math.abs(row.y - lastY) < row.y * 0.004 ? shift + 1 : 0; lastY = row.y;
        const color = row.done && !open ? COL.done : row.color || base, text = row.text + (row.done ? " ✓" : "");   // (2026-12-12) a futó kör teljesült szintje is irányszínű (✓-lel)
        if (!row.noLine) items.push({ type: "line", t1, p1: row.y, t2, p2: row.y, color, width: row.width, style: row.style });
        const lt = t.dir > 0 ? t1 + shift * 9 * bs : t2 - shift * 9 * bs;
        items.push({ type: "label", t: lt, p: row.y, text, color, size: 12, align: t.dir > 0 ? "left" : "right", vAlign: "above", bold: row.width > 2, bg: "rgba(255,255,255,0.85)", prio: 3 });   // prio: a kereskedés szintjei elsőbbséget kapnak a feliratok közül
      }
    }
    return items;
  }
}
