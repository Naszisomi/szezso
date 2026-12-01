# szezso – átadási dokumentum egy új Claude-beszélgetéshez

> **Új Claude, ezt olvasd el először, teljes egészében.** Ez a dokumentum mindent tartalmaz, ami eddig egy másik
> fiókban, hosszú közös munkában (2026. november – december 1.) összegyűlt. A célod: zökkenőmentesen folytatni.
> Állapot: **2026-12-01**, szabályverzió **RULES v4.52 (reset 21)**, utolsó commit a `fejlesztes` ágon.

---

## 1. Kik vagyunk, hogyan dolgozunk

- **Zsófi** (Zsófia) – a kereskedő. Ő ír neked. **Mindig magyarul válaszolj, „Zsófi”-nak szólítsd.** HYPE-ot kereskedik
  OKX-en (főszámla + alszámlák, általában 10×, hedge mód: long és short egyszerre). Évek óta kereskedik, erős a Wyckoffban,
  ICT/silver bulletben, gyertyamintákban, rajzolt formákban (nyilak, trendvonalak, cup and handle). Az elmúlt évben valódi
  kereskedésben szinte csak elkattintásból veszített.
- **Soma** – a fia, fejlesztő, ő építette veled az appot (GitHub: `Naszisomi`). Néha ő ír (angolul vagy magyarul).
- **Munkamód (kötelező):**
  1. **Előbb strukturált terv + rövid összefoglaló, és csak jóváhagyás után fejlesztés.** („Mehet” = jóváhagyás.)
  2. **Ne találj ki semmit.** Ha nem tudod vagy bizonytalan vagy: kérdezz, vagy mérd le. Számot csak mérésből mondj.
  3. Nézd meg, van-e megfelelő skill a feladathoz.
  4. Minden indikátort/szabályt **le kell mérni** az adatokon (18 hónap HYPE), és a jobban teljesítő jelek számítsanak erősebbnek.
  5. Őszinte eredmények: ha valami a véletlen szintjén van, mondd meg (pl. a Gann szezonális dátumai).
  6. A megjelenítés lehet letisztult (rétegek kikapcsolhatók), de **a rendszernek mindig mindent figyelnie kell**.

## 2. Biztonsági szabályok (soha ne szegd meg)

- **OKX API-kulcs soha nem kerül a chatbe, a repóba vagy a felhőbe.** Ha egyszer lesz, csak az eszközön, PIN-nel titkosítva.
  (Jelenleg nincs API-kulcs-tárolás az appban – a rendszer nyilvános piaci adatokkal fut.)
- **Kivonási (withdraw) jog soha.** A későbbi robotnál sem.
- **Most nincs automatikus kereskedés.** A robotizálás („önjáró”) csak akkor jön, ha a rendszer kész és Zsófi jóváhagyja.
- A mentésből (backup.js) a `szezso.cloud.*`, `szezso.okx.*`, `szezso.secret.*`, `szezso.apikey.*` kulcsok kimaradnak.

## 3. Az app

- **Repó:** `Naszisomi/szezso`, ág: **`fejlesztes`**. GitHub Pages: **https://naszisomi.github.io/szezso** (a `fejlesztes` ágból).
  A `main` ág csak egy kezdő commit – oda ne dolgozz.
- **Tiszta böngészős app** (szerver nélkül, ES-modulok, build nincs): `index.html` + `js/`. Chart: Lightweight Charts (vendor/).
  Zsófi Samsung Android tableten használja (és laptopon). Service worker (`sw.js`) hálózat-először; frissítés után a
  felhasználónak **teljesen be kell zárnia és újra megnyitnia a lapot**, különben a régi verzió fut (ez már előfordult!).
- **Hangszer:** OKX `HYPE-USD_UM_XPERP-310523` (HYPE X-Perp). Mellette HYPE-USDT-SWAP és BTC X-Perp a referenciához
  (BTC/1000 összevetés: a HYPE 2026 júniusa óta ≈ BTC/1000).
- **Fülek:** chart (rétegek, rajzeszközök), Adat (tervek, Gann-naptár, saját Gann-dátumok), **Papír** (papírkereskedés:
  Élő / 180 nap + élő / 18 hónap + élő nézet; számlák; elemzés; beállítások; mentés; felhőszinkron).

### Fájltérkép (js/)
| Fájl | Mit csinál |
|---|---|
| `app.js` | belépési pont, adatkezelés (OKX REST/WS), DataSet, motor-worker hívás, FlowRecorder indítás, felhő indítás |
| `okx.js`, `hl.js` | OKX adatok; hosszú export forrásai (MEXC, Binance, KuCoin, Bitget, Hyperliquid – az utóbbi hármat böngészőben még nem igazoltuk) |
| `engine/index.js` | indikátor-motor (workerben fut): LAYERS lista, `runEngine` – minden réteg itt áll össze |
| `engine/*.js` | rétegek: kz (killzone), milana, gaps (rések), crt, vp, fib, tgif, voldiv, crt3, wyckoff/wyckoff2, ipa (intézményi), liqmap, candles2 (~55 gyertyaminta), patterns (chartminták), confluence (EGYEZÉS-vonalak), gann, struct/struct2, narrative, st (supertrend) |
| `plans.js` | **napi tervek** (long/short belépő, DCA, TP) + **RULES** (verziótörténettel) + a papír-szimuláció összerakása (`v4cfg`, `prepOssz`) |
| `sb.js` | **a fő szimulátor**: SB-rács, RSI-KDJ, Biztos körök; méretezés, összeomlás-próba, likvidáció, pozitív stop, zuhanásőr |
| `grid.js` | a régi szintrács (V4-ben ki van kapcsolva) |
| `paperview.js` | Papír fül UI; `journal.js` – élő napló |
| `drawings.js`, `draw.js` | rajzeszközök és rajzolás |
| `orderflow.js`, `ofsignals.js` | élő order flow felvétel (OKX publikus WS: trades + books5) és jelei |
| `backup.js` | teljes mentés/visszatöltés (localStorage `szezso.*` + IndexedDB order flow) |
| `cloud.js` | **Google Drive szinkron** (lásd 7.) |
| `store.js` | `getPref/setPref` (localStorage `szezso.` előtag), IndexedDB gyertyák |
| `_bt_plans.js` | **ne commitold** – helyi tesztmásolat volt |

### Adat a tesztekhez
- **`data/h18-hype.json`** (~9,4 MB): 542 nap HYPE (2025-06-08 – 2026-12-01): `b5`, `b1h`, `b4h`, `d1` gyertyák és `days`
  (a napi tervek karcsúsítva, a v4.52-es Gann-motorral újragenerálva). A 18 hónapos és a 180 napos nézet is ebből számol.
- **`node teszt/sim18.mjs`** – a 18 hónapos szimuláció parancssorból, csak a repóból (Node 20+). Változatok:
  `VJ='{"dcaGuard":0.06}' node teszt/sim18.mjs`. Ellenőrzött kimenet ma: nettó ≈ +102 755 $ (az app ugyanezt +103 121 $-nak
  mutatja – a különbség az élő farok).
- Zsófi exportjai: „Adat export” (tervek, napló, rajzok), „Hosszú adat export” (hosszabb történet több tőzsdéről, BTC is),
  „Teljes mentés”. Ha friss adat kell, kérd tőle.

## 4. A kereskedési rendszer (RULES v4.52)

**Számlák (v4.5 óta):** **Fő 42 500 $ + Al1 42 500 $ (rácsszámlák) + SB 17 000 $**, Al2–Al4 = 0 $ (tartalék). Összesen 102 000 $.
Az „Összes” nézet mindig a 102 000 $-hoz mér.

**Három kereskedéstípus:**
1. **SB-rács** (Fő, Al1): silver bullet ablakok (London 09–10, TNY 14:30–15:30, NY AM 16–17, NY PM 20–21 magyar idő)
   FVG-jére limit belépő egy vastag EGYEZÉS-vonal (n ≥ 5–6) előtt 0,1 ATR-rel; lábak **1-1-2-4**, **3 $** távolság;
   TP: ablak-FVG (2 tickkel előtte); DCA után átlagár + ½ ATR; **pozitív stop** ½ ATR (min. 0,3 $) nyereségtől, ami valóban
   pozitív (díj + csúszás + 0,1 $); nincs swing; számlánként és irányonként max. 2 kör (1 cross + 1 izo).
   Szűrők: nincs short Wyckoff-akkumulációban / long disztribúcióban; **napi EMA20-őr** (nincs short, ha a napi zárás az EMA20 felett van).
2. **RSI-KDJ + alakzat** (Fő, Al1): 15m RSI < 30 és J < 15 + egyirányú 1h chartminta (short: > 70, > 85), piaci belépő,
   DCA 1d order blokkon ≥ 4 $ (1-1-2-4), TP a legközelebbi szint ≥ 0,3 $-ra, pozitív stop, EMA20-őr.
3. **Biztos** (SB-számla): SB nagy mozgás után és 4h gapzárás (1h supertrend + PD egyirányú), DCA 1d/4h OB-n ≥ 4 $,
   TP ≥ 1 $ szint, a teljes pozíció ≤ 170 000 $.

**Méretezés:** kör-kockázat 50 % + **összeomlás-próba**: egy új kör csak akkora lehet, hogy a számla egyirányú körei együtt
túléljenek egy −50 %-os esést (long) / +30 %-os emelkedést (short) az első lábtól, a tőke 90 %-áig (`crashCapUnit`);
egyirányú 1h volumendivergenciánál (3 gyertyás is) ×1,5 méret; a normál méret 10 %-ánál kisebb kör nem nyílik (v4.52);
számlánkénti cross likvidáció a szimulációban (fenntartás 1 %, pesszimista gyertyán belüli sorrend); dátumozott átpakolások.

**Rajzok jelként (v4.52):** Zsófi rajzai a rajzolásuk pillanatától (lezárás nélkül) számítanak: vízszintes vonal/sugár,
Fib 0,382/0,5/0,618/0,786, csatorna széle/közepe, trendvonal (meghosszabbítva) = DCA-/TP-jelölt (vastag vonal, n = 9);
nyílhegy = TP-jelölt, amíg az ár el nem éri (utána a nyíl eltűnik); Long/Short doboz célja = TP-jelölt. A nyilak **nem tiltanak** belépőt.

**Gann v2 (v4.52):** csak nagy csúcsoktól/aljaktól (±30 nap) számol; súlyok: 90/180/270/360 = 3, 120/144/240 = 2,
30/45/60 = 1, hónap 2-a ±1 = 2, évforduló/saját dátum = 2, szezonális = 1; **erős ablak (súly ≥ 4) = IDŐ-tényező** az egyezésben.
Holdfázis és Merkúr-retrográd csak információ. Mérés: HYPE nagy fordulóinak 42 %-a esett erős ablakba (a napok 24 %-a erős),
BTC-n nincs hatás; szezonális dátumok a véletlen szintjén; a hónap 2-a mindkét eszközön ~1,5× (irányt nem mutat).

## 5. Fő mérési eredmények (18 hónap, 2025-06-08 – 2026-12-01)

| Felállás | Nettó | Megjegyzés |
|---|---|---|
| **Mostani v4.52** (2×42 500 + SB 17 000) | **+103 121 $** | likvidáció nincs, DE lásd lent ⚠ |
| SB-számla nélkül (2×51 000) | +114 865 $ | nagyobb kockázat |
| Köztes (2×46 750 + SB 8 500) | +109 054 $ | |
| 3×34 000 rács, SB nélkül | +77 257 $ | |

Típusonként (mostani): SB-rács +74 020 $ (657 kör, 1 vesztes −1 $), RSI-KDJ +19 160 $ (169 kör), Biztos +9 941 $ (57 kör, 0 vesztes; +58 % a 17 000-en).

**⚠ Kritikus felfedezés (dec. 1.):** 2025.10.10-én este a HYPE egy óra alatt ~44 → 21,03 $ (−52 %) zuhant. A fix 3 $-os
DCA-lábak 20 perc alatt mind kiteltek; **az Al1 tartaléka a likvidáció felett csak 864 $ volt** (53 651 $-ból). A próba
−50 %-ra méretezett az első lábtól (44,60 → 22,30), a kanóc 1,3 $-ral túlment rajta. Vizsgált javítások:

| Változat (2×42 500 + SB 17 000) | Nettó | Legrosszabb nyitott mínusz | Al1 tartalék 10.10. |
|---|---|---|---|
| mostani | +103 121 | −99 100 | 864 ⚠ |
| **zuhanásőr 6 %** (`dcaGuard: 0.06`) | **+101 781** | **−43 700** | **44 656** |
| zuhanásőr 4 % / 8 % | +100 064 / +101 806 | −43 300 / −44 900 | 43 645 / 36 775 |
| próba −60 % (`crashDn: 0.6`) | +86 007 | −75 000 | 12 022 |
| próba −65 % | +80 463 | −66 800 | 15 789 |
| tőke 75 %-áig (`crashEq: 0.75`) | +88 992 | −80 600 | 9 417 |
| zuhanásőr 6 % + −60 % | +84 112 | −33 100 | 45 164 |
| −60 %, köztes / SB nélkül | +90 225 / +93 073 | | 13 223 / 14 262 |

**Zuhanásőr** (Zsófi ötlete, `js/sb.js`, `V.dcaGuard`): ha az utolsó 1 órában az ár ≥ X %-ot ment a kör ellen, a DCA-lábak
nem töltenek „késként”, hanem az első fordulójelre (5m gyertya a mi irányunkba zár az előző gyertya csúcsán/alján túl)
piaci áron töltenek. **Kódban megvan, de ALAPBÓL KI VAN KAPCSOLVA** – élesítéshez Zsófi jóváhagyása kell (lásd 8.).

Egyéb mérések: BTC–HYPE 1h korreláció 0,58, béta 1,3; Zsófi „2. piros gyertya nagy volumennel → 3. zöld” szabálya 53–57 %
(alap 50 %); CRT önmagában gyenge; IPA-ból csak a 15m 2S fakeout pozitív; legjobb gyertyák (mindkét félévben pozitív, n ≥ 30):
15m Dark cloud cover szinten + volumen +0,51R, 1h medvés belt hold volumennel +0,45R, 4h bikás belt hold +0,40R;
fordított hatás (Bulkowskival egyezően): three-line strike, hanging man (felfelé), inverted hammer (lefelé).
Elvetett változatok: SB-rács fix 2/3 $ TP, szintrács 7 $ céllal (DD ~170 ezer), nagyobb első láb, BTC ugyanezekkel a szabályokkal.

## 6. Zsófi szabályai és ötletei (amit mindig tarts szem előtt)

- Nincs swing; minden körnek legyen **valóban pozitív** stopja (fedezze a díjat). Inkább ritkább, de nagyobb belépők.
- Nagy esés után long (DCA-val), nagy emelkedés után short. Ne shortolj az indikátor (pl. Wyckoff re-akkumuláció) vagy a nyilai ellen.
- SB DCA-k legalább 3 $ (SB-rács) / 4 $ (OB-n) távolságra; az SB a London után a közelebbi (pl. tegnapi) FVG-n zárjon.
- Szökőgyertya: két egyirányú gyertya, a 2. teste az 1. **csúcsa** felett zár → a 3. legalább a 2. kanócáig megy.
- Klasszikus kereskedései: cup and handle gapzárás (1d/4h gap, 0,382, 3 DCA OB-n, TP-lépcső 0,236/0,382/0,5/OB),
  Ázsia csúcs/alj (short a csúcson, long az aljon, 3 DCA, cél a TAO FVG széle).
- Fontosnak tartja: volumendivergencia (már 3 gyertyán is), order flow, likviditás- és likvidációs térkép, Wyckoff (saját
  nagy HYPE-terve van), heti/havi zárás, hétfői csúcs, Gann (dátumokat ő is figyel: pl. dec. 2 ±2).
- Ötletei a későbbre (**csak a HYPE-rendszer befejezése és robotizálása után**): OKX legforgalmasabb párjait figyelő
  „extrém jel” szkenner (biztonsági réteg), és egy csak aranyra (OKX XAU-USDT-SWAP) épülő változat.
  Megbeszéltük: páronként kell kalibrálni (%/ATR, nem $), a kriptopárok együtt mozognak → összkockázati plafon kell;
  az aranynál napszaki viselkedés és hétvégi vékony likviditás. Kivét esetén a robot méretezzen újra automatikusan.

## 7. Felhőszinkron (Google Drive) – kész, élesben

- `js/cloud.js`, Client ID: `502474100433-0kt5v13qn5piv4l1dj8uofl9mqcs1bm7.apps.googleusercontent.com` (nem titkos),
  Google Cloud projekt `szezso` (Soma fiókján), scope **`drive.file`**, tesztüzem, Zsófi Gmail-címe tesztfelhasználó,
  engedélyezett origin `https://naszisomi.github.io`.
- Látható **„szezso”** mappa: `szezso-mentes-ÉÉÉÉ-HH-NN-<eszköz>-<id>.json` (eszközönként naponta egy, **7 nap marad**),
  order flow külön napi fájlokban `szezso-of-…` (megmaradnak). Szinkron: 15 percenként (ha változott), 2 perccel rajz után,
  háttérbe kerüléskor. Másik eszköz frissebb mentését felajánlja („Betöltés (összefésül)”). A belépés óránként lejár;
  következő koppintásra csendben újra belép. Valódi Google-fiókkal **még nem igazoltuk** – kérdezd meg, működik-e.

## 8. Nyitott kérdések / következő lépések (Zsófi jóváhagyására várnak)

Az utolsó javaslat (dec. 1. este), **válaszra vár**:
1. **6 %-os zuhanásőr élesítése (v4.53)** – mindhárom típus DCA-jára. (Erősen javasolt: a 10.10-i majdnem-likvidáció miatt.)
2. A három felosztás (mostani / köztes / SB nélkül) **újramérése a zuhanásőrrel**, utána felosztás-döntés.
3. **Biztosabb belépő-kombinációk mérése** (söprés + visszazárás + FVG/CHoCH; divergencia + RSI-kereszt; volumencsúcs +
   kanóc), és hogy a napi EMA20 short-tiltás nem túl szigorú-e (Zsófi dec. 1-jén 69,4-nél sikeresen shortolt kézzel, a rendszer nem).
4. **Jelre kilépés mérése** (ellenjel, RSI-visszatérés, követő stop az első TP után) a mostani TP-hez képest.

Korábbról nyitott:
- **Cup and handle felismerés** a trendvonalaira építve (most a rendszer nem ismeri fel!) – a klasszikus chartminták újraírása
  (trendvonal-illesztés, a ❗/rajzolt trendvonalak használata, mért célár, volumen). Utána: intézményi minták 2. köre
  (QM árnyék, Flag A/B, Diamond, Can-Can, Ruler, V Twin…), CRT/TBS Model #1.
- Struktúra-alap (HH/HL/LH/LL, BOS/CHoCH), és a gyertyajelek mérése megerősítésként a körökön belül.
- A többi indikátor optimalizálása (Milana kivételével – az már optimális): Rések, CRT szín, VP nyíl, Auto Fib, TGIF,
  Vol. div., Wyckoff, Likv. térkép, Egyezés, RSI-jel, Killzone.
- **Jelösszesítő** doboz (aktív jelek idősíkonként, Gann-napokkal) – jóváhagyásra vár.
- **Rajzeszközök 2–3. kör:** háromszög, görbe, callout, kép; háromszög-minta, three drives, Elliott 1-5 és ABC, anchored VP
  (az 1. kör kész: szabadkézi, csatorna, Fib, árkülönbség, Long/Short – tableten még nem igazolva).
- Elemzés fül: a „Legnagyobb visszaesés” mérőszámba a nem realizált mínusz is kerüljön bele (megígértük).
- Order flow: 2–3 hét felvétel után lemérni a jeleit.
- „Hosszú adat export” – meg kell nézni, működik-e a KuCoin/Bitget forrás, és ha igen, bővíteni az adatot.

## 9. Fejlesztési tudnivalók

- Ellenőrzés: `node -e 'import("./js/plans.js")'` (a `node --check` egyszer nem fogott meg egy hibát), és `node teszt/sim18.mjs`.
- Minden szabályváltozás: `RULES` verzió + `reset` növelése + változásnapló-bejegyzés a `plans.js`-ben (magyarul), a
  napló ilyenkor elejétől újraszámol. Változáskapcsolók a `V.*`/`cfg.*` mintával (`js/sb.js`), alapból kikapcsolva, mérés után élesítve.
- Commit: a `fejlesztes` ágra, magyar üzenettel; push után a Pages pár perc alatt frissül.
- A `teszt/sim18.mjs` gyors elemzésekhez: `DUMP=/tmp/tr.json` kiírja a köröket (fills, exits, sub, rk/safe jelölés).
