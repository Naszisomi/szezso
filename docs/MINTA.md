# Több-értelmezéses mintafelismerő – állapot

Zsófi kérése (2026-12-04): ugyanazt a szerkezetet egyszerre több mintaként olvasni (csésze ↔ fej-váll ↔ inverz Ádám & Éva ↔
ék/folyosó oldal ↔ zászló/pennant az aljból ↔ Elliott-átfedés), több idősíkon, és távnak mindig a legextrémebb célt venni.

## Szakaszok
1. **Szerkezetolvasó** – `js/engine/structs.js` (kész, v1): 1h / 4h / 1D, cikcakk-pivotok (2 ATR), értelmezések:
   dupla alj / Ádám & Éva, fordított fej-váll ferde nyakvonallal, csésze (+fül, TP1/TP2 Zsófi szerint), inverz Ádám & Éva
   (söprés a csésze alja alatt), ék / csatorna (szélről = vonal-reteszt) / háromszög, zászló / zászlócska, Elliott 5. hullám és
   kész 1–5 → ABC. Mind tükrözve is (medvés). Chart-réteg: „Szerkezetek”.
2. **Összesítés** – `combine()` (kész, v1): irány-pontszám (1h 1, 4h 2, 1D 3; kitört 1,5×), legextrémebb cél fel/le,
   legközelebbi cél, egybeeső célok (1 ATR-en belül).
3. **Zsófi ellenőrzi a grafikonon** – 1. kör megvolt (12 kép, 2026-12-04): beépítve a több rúdhosszú zászló (0,786-ig),
   tripla alj, táguló formák (eső táguló ék, szélről), reakkumuláció/redisztribúció (rugó), két lépték (2 ATR és 5 ATR „nagy”),
   irreális célok ki (1h 20 %, 4h 40 %, 1D 80 %). Hiányzik még: a régi, már elhagyott minta retesztje (sárga ék), a jövőbe
   vetített forgatókönyvek (pl. söprés 55,7 alá → inverz fej-váll), a csésze jobb oldalának „épül” állapota.
4. Beépítés a kereskedésbe – v4.70: kitörés-belépő (4h+, összesítés egyetért, fél méret) élesben; V.szExt (a rész-TP utáni
   maradék a legextrémebb célig) mérve: 2 év +9 %, 18 hónap +5 %, stressz +8 %, tükör −1 %, mélypontok ≥ 40 % (tükör 32 %) – élesben v4.71; egybeesések (diszkont/prémium, OTE, VOB) v4.72; forgatókönyvek v4.73.
   Nem vált be: minden kitörésre belépni, vonal-szél / elhagyott alakzat retesztje belépőként, TP a vonal-reteszten.
   Eredeti terv: (kapcsolóval): nyakvonal- és trendvonal-reteszt TP-ként és reverse-ként, kitörés belépő,
   a kör egy része a legextrémebb célig, prémium/diszkont + VOB egybeesés a minta hatótávjával.
5. Mérés: 2 év (vakteszt: 1. év választ, 2. év ellenőriz), 18 hónap, tükör, stressz.

## Teszt
`node /tmp/st.mjs <ISO-dátum>` mintájára: az adatfájl 1h/4h/1D gyertyáin egy adott pillanat értelmezései.

## Wyckoff (2026-12-05)
- Olvasó: akkumuláció SC → AR → ST → spring → teszt → SOS (tükörben disztribúció: BC, AR, ST, UTAD, SOW). Cél: TP1 az AR, TP2 AR + sávmagasság.
- A grafikon Szerkezetek rétege mutatja. A szimulátor alapból NEM használja (`szWy`, `szSpring` kapcsolók, alapból ki).
- Mérés (v4.74 alapon, nyitottakkal): kereskedésbe véve 2 év +99k, de stressz −143k, tükör −9k, 18 hó −2k → vegyes, nem élesítve.
  Önálló spring-belépő: 2 év −2k, 18 hó −9k, tükör −57k, mélypont 28 % → elvetve.

## Medvepiaci fék (2026-12-05, kísérlet, kapcsoló: `bear`, alapból ki)
- Megerősített medvepiacban (a HYPE heti/napi nagy folyosója esik) a long nem kap méretnövelést.
- "hype": 2 év = , 18 hó −3k, tükör +42k, de a tükörben új mélypont 33 % (Fő számla, 2026-09) → elvetve.
- "dec" (nem fékez, ha a HYPE 30 nap alatt ≥15 %-kal erősebb a BTC-nél): 2 év =, 18 hó =, tükör +4k → semleges.
- "btc" (a BTC is a napi 50-es átlaga alatt): 2 év =, 18 hó −3k, tükör −1k → semleges.
- Stressz (−71 %): mindhárom változatlan. A valódi adatban 2 év alatt csak 8-szor fogott volna.
