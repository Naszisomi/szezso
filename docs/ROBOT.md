# szezso robot – terv (2026-12-03, Zsófival egyeztetve)

Cél: dec. 12-től éles kereskedés az OKX EU-n (102 000 $, Fő + alszámlák), a Papíron élesben futó **B** szabályokkal
(v4.67+). Soma 6 000 USDC-s számlája ugyanezzel a programmal, a saját eszközén, lezárt változatban.

## Biztonsági alapelvek (változatlanok)
- API-kulcs **csak olvasás + kereskedés**, kivonás soha. Alszámlánként külön kulcs.
- A kulcs csak az eszközön, PIN-nel titkosítva – soha a chatbe, a repóba vagy a felhőbe.
- Mobilnet miatt nincs IP-kötés: az OKX az IP-hez nem kötött kereskedési kulcsot 14 nap **inaktivitás** után törli –
  a folyamatos használat ezt megelőzi.

## Részek
1. **Végrehajtó** (Samsung tablet, Termux + Node, éjjel-nappal; ébren tartás, akkumulátor-optimalizálás és
   „alvó alkalmazások” alól kivéve, töltőn, 85 %-os akkumulátorvédelem):
   - adat: OKX HYPE X-Perp + BTC gyertyák, order book; helyi előzmény
   - stratégia: ugyanaz a motor (js/sb.js), 5 percenként, a teljes előzménnyel
   - egyeztető: kívánt megbízások ↔ OKX valós állapot; csak a különbség megy ki; saját clOrdId (nincs duplikálás)
   - a körök a **tényleges kötésekből** mennek tovább (részteljesülés, el nem ért limit), a stratégia a jeleket és a szinteket adja
2. **Kijelző**: a szezso app új „Robot” füle – állapot, életjel, kapcsolat, alszámlánként tőke/margin/pozíció/megbízás,
   tevékenységnapló okkal, eltérés a Papírtól, vészjelző. A kettő a tableten belül, helyben kommunikál.

## Gombok
- Vészleállító: minden megbízás törlése, új nem nyílik (a pozíciók maradnak)
- Minden lezárása: külön, dupla megerősítéssel, piaci áron
- Szünet / Folytatás (PIN)
- Üzemmód (csak Zsófi példányában, PIN): száraz futás → demó (OKX demo, x-simulated-trading: 1) → éles

## Korlátok és szünet (Zsófi döntései)
- Értesítés **csak az érintett eszközön** (Android-értesítés)
- Figyelmeztetés, ha a saját tőke a csúcs **70 %-ára** esik, utána **minden további 1 %-nál**
- Szünet, ha a tőke a csúcs **50 %-ára** esik: új kör nem nyílik, **kivéve** gyors esés long, V-visszapattanás long,
  buy the first dip (ezek az esés alján kincset érhetnek; az összeomlás-korlát és a 10× plafon rájuk is érvényes).
  Szünetben a meglévő körök teljes kezelése megy tovább (DCA, TP, pozitív stop); semmit nem zár magától.
- Vészjelző piros: **csak figyelmeztet** (még nem mért); pár hét napló után döntünk
- Elavult adat (> 2 perc) vagy nincs kapcsolat → nincs új megbízás; ismétlődő OKX-elutasítás → magától szünet + értesítés
- Újraindításkor először az OKX állapotának beolvasása

## Lezárt változat (Soma és mások – ingyen, hálából)
- Csak tőke, alszámlák, saját kulcs állítható; a szabályok aláírva Zsófitól; manipulált fájlokkal nem indul
- Vészleállító és szünet nekik is; a folytatáshoz kód kell
- Kísérőlevél: nem befektetési tanács, veszteség lehetséges, saját döntés és felelősség, bármikor leállítható

## Ütemterv
- dec. 4–6.: végrehajtó + Robot fül
- dec. 6–7.: telepítés a tabletre (Termux), száraz futás
- dec. 8–11.: OKX demó-kereskedés
- dec. 12.: éles (a kezdő kockázati szint még nyitott: teljes vagy az első 1–2 hétben fél)
- közben: a közbelépés szabályainak írásba foglalása

## Állapot (2026-12-04 este)
- Kész: `robot/` – OKX-kliens (aláírás, demó-fejléc, jogellenőrzés: kivonási joggal nem indul), PIN-es kulcstár
  (scrypt + AES-256-GCM), motor Node-ban (ugyanaz, mint a Papír Élő nézete), kívánt állapot, egyeztetés, védőkorlátok,
  életjel, napló, állapot-szerver; az app **Robot** füle (állapot, napló, gombok). Telepítés: `robot/README.md`.
- Helyi adatokkal tesztelve (száraz futás: a stratégia → kívánt megbízások). Valódi OKX-kapcsolatot innen nem lehet
  tesztelni – a demó a tableten indul.
- Következik: telepítés a tabletre, száraz futás 1–2 napig (a Robot fülön látszik, mit tenne), majd demó.
- Nyitott: az OKX lépcsőzetes fenntartási letétje (MMR) a 102 000 $-os méretnél – a demó első napján a valós
  `account/positions` adatokból (mmr, liqPx) ellenőrizzük; a kezdő kockázati szint (teljes vagy fél).

## Befizetés, kivét (2026-12-05)
- A robot minden ciklusban olvassa az OKX-számlakivonat átvezetéseit (`/api/v5/account/bills?type=1`, csak olvasás) a funkció
  bekapcsolása óta (`flowSince`). Befizetés: Külső → számla, kivét: számla → Külső (`paper.transfers`, mint a Papír fülön).
- A stratégia a mozgás pillanatától számol vele: az új körök az új tőkéhez méreteződnek, a nyitott körök változatlanok; a vészfék
  alapja is igazodik. A csúcs (riasztás, szünet) a mozgással együtt korrigálódik, így egy kivét nem „visszaesés”.
- Robot fül: „Biztonságosan kivehető” = a tőke mínusz a mostani pozíciók és ellenirányban töltő megbízások összeomlás-vesztesége
  (long −50 %, short +30 %) / 0,9 – ugyanaz a szabály, amivel a stratégia méretez. Ha egy kivét után ez negatív lenne, értesít.
- Kézi rögzítés és téves tétel törlése PIN-nel (`/flow`, `/flowdel`), ha a kivonat nem olvasható (pl. demóban).
- Mérés: kivét/befizetés nélkül a visszateszt változatlan (2 év 2 450k = S4).

## Eredmény-összesítő (2026-12-05)
- A robot minden ciklusban az OKX-ből olvassa számlánként: nyitott pozíció (`account/positions`: átlagár, jelölőár, lebegő,
  a pozíció eddig realizált része díjjal/finanszírozással, likvidációs ár) és a lezárt pozíciók (`account/positions-history`).
  Kód: `robot/pnl.mjs`; a Drive-ra menő állapotban `accounts[sub].pnl`.
- A követés üzemmódonként és szerződésenként egyszer indul (`S.pnl0`); a kezdő tőke a már nyitott pozíció eredménye nélkül
  rögzül, így „tőke változása” = realizált + lebegő (a be/kifizetés külön).
- Papír fül: külön „📊 Robot – eredmény” rész (számlánként: nyitott pozíció HYPE-ban, lebegő, realizált plusz/mínusz, díj,
  finanszírozás, ma zárt, tőke, élő megbízások okkal, utolsó lezárt pozíciók). A Robot fülön egy rövid sor. A „Valós”
  oszlop mostantól HYPE-ban (mint a „Kívánt”), nem kontraktusban.
