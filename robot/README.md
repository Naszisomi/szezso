# szezso robot – telepítés és használat (Samsung tablet, Termux)

**Biztonság:** az OKX-kulcs csak „Olvasás + Kereskedés” jogú lehet (kivonás SOHA – a robot ilyen kulccsal el sem indul).
A kulcs csak a tableten van, PIN-nel titkosítva (`robot/data/keys.enc`); soha nem kerül a chatbe, a repóba vagy a felhőbe.

## 1. Telepítés (egyszer)
1. F-Droidról: **Termux** és **Termux:API** (az értesítésekhez). A Play áruházas Termux elavult.
2. Termuxban:
   ```
   pkg update && pkg install nodejs git termux-api
   termux-wake-lock
   git clone -b fejlesztes https://github.com/naszisomi/szezso.git
   cd szezso
   ```
3. Android-beállítások: a Termux „Akkumulátor → Korlátlan”, kivéve az „alvó alkalmazások” alól; a tablet töltőn, 85 %-os akkumulátorvédelemmel.

## 2. Kulcsok
```
node robot/keys.mjs add Fő demo      # OKX demó-kulcs a főszámlához
node robot/keys.mjs add Al1 demo     # és az alszámlához (az alszámlán belül létrehozott kulccsal)
node robot/keys.mjs check            # jogok ellenőrzése
```
Élesben ugyanez `demo` nélkül.

## 3. Beállítás – `robot/data/config.json` (az első indításkor létrejön)
- `mode`: `"dry"` (száraz futás: csak számol és megmutatja, mit tenne) → `"demo"` → `"live"`
- `accounts`: számla → kezdő tőke (pl. `{"Fő": 51000, "Al1": 51000}`)
- `start`: ettől az időponttól (ms) nyit új kört (a korábbi papír-körökkel nem foglalkozik)
- `warnPct` 0.70 (figyelmeztetés a csúcs 70 %-ánál, utána minden 1 %-nál), `pausePct` 0.50 (szünet)
- v4.95 – tőketerv (egy cross számlánál):
  - `indulo`: az induló tőke USDC-ben (a számla Trading részén ennyi legyen induláskor). A méretezés ennek a 23/12-szerese.
    Ha eltér a tárolttól, a robot induláskor átveszi (új mérési szakasz). A löket UTÁN ne írd át.
  - `loket`: a löket összege USDC-ben – ugyanezen az alszámlán a **Funding** részben vár (nem fedezet, nem likvidálható).
    Ha a likvidációs ár 15 %-on belül van, a robot egyszer magától átvezeti Fundingból Tradingbe (ehhez a „Trade” jog elég,
    kivonási jog nem kell; más átvezetést a robot nem tud). 25 %-nál előre szól Telegramon.
  - `loketAuto`: `false` = ne vezessen át magától, csak szóljon.

## 4. Indítás
```
node robot/main.mjs
```
PIN-t kér, majd 5 percenként fut. Az app **Robot** fülén (ugyanazon a tableten) látszik az állapot, a napló és a gombok:
Vészleállító · Szünet · Folytatás (PIN) · Mindent lezár (PIN, dupla megerősítés).
Vészleállítás a Termuxból is: `touch robot/data/STOP`.

## Mit csinál egy ciklusban
friss gyertyák az OKX-ről → a Papírral azonos stratégia (`js/plans.js` + `js/sb.js`) → kívánt állapot számlánként
(pozíció irányonként, következő DCA-láb post-only limitként, TP reduce-only limitként, stop feltételes megbízásként) →
egyeztetés az OKX valós állapotával → csak a különbség megy ki (saját `sz…` azonosítókkal, kézi megbízáshoz nem nyúl) →
életjel (`cancel-all-after` 15 perc: ha a robot leáll, a függő limitek törlődnek; a stopok maradnak).
Elavult adatnál (> 2 perc) új megbízás nem megy ki; ismétlődő OKX-elutasításnál magától szünet + értesítés.
