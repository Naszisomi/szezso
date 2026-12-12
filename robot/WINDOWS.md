# szezso robot Soma asztali gépén (Windows) – Zsófi a tabletről látja és irányítja

A robot Soma gépén fut, Soma OKX-kulcsával, Soma otthoni hálózatán – az OKX csak ezt látja. Zsófi tabletje NEM az OKX-szel
beszél, hanem Tailscale-en (privát, titkosított hálózat) a robottal. **A tableten soha ne nyíljon meg Soma OKX-fiókja.**

## 1. Telepítés Soma gépén (egyszer)
1. **Node.js LTS**: https://nodejs.org → „LTS” → telepítő (minden alapbeállítás jó).
2. **Git for Windows**: https://git-scm.com/download/win (alapbeállítások).
3. PowerShell-ben:
   ```
   cd $HOME
   git clone -b fejlesztes https://github.com/naszisomi/szezso.git
   cd szezso
   ```
   Frissítés később: `git pull` (a robot újraindítása előtt).
4. **Energiagazdálkodás**: Beállítások → Rendszer → Energia → Alvó állapot: **Soha** (hálózati tápnál).
   Windows Update → Speciális beállítások → aktív órák / újraindítás csak kérésre (ne induljon újra magától éjjel).

## 2. Kulcs (Soma csinálja, a saját gépén)
OKX → Profil → API → Új kulcs: jogok **csak „Olvasás” és „Kereskedés”** (kivonás SOHA – azzal a robot el sem indul).
Alszámlánként külön kulcs (az alszámlán belül létrehozva). Aztán PowerShell-ben:
```
node robot\keys.mjs add Fő demo      # először demó-kulccsal
node robot\keys.mjs check
```
A PIN-t Soma választja; a kulcs csak ezen a gépen van, titkosítva (robot\data\keys.enc).
**EU-s (EEA) fióknál** (az OKX a `my.okx.com` címen nyílik) a `robot\data\config.json`-ba kell: `"rest": "https://eea.okx.com"` –
az EU-s kulcs csak ott érvényes. (A `keys.mjs` is ezt használja, ezért ez a beállítás a kulcs hozzáadása előtt kell.)

### 2b. Állapot-tükör Claude figyeléséhez (2026-12-07, privát GitHub-tároló)
A robot óránként a saját **állapotát** (tőke, pozíciók, megbízások, napló – **kulcs soha**) egy privát tárolóba írja, hogy Claude
óránként ellenőrizni tudja. Soma csinálja, egyszer:
1. GitHub → **New repository** → név: `szezso-allapot`, **Private** (fontos: nyilvánosba a robot nem ír) → Create.
2. GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token:
   - Repository access: **Only select repositories** → `szezso-allapot`
   - Permissions → Repository permissions → **Contents: Read and write** (minden más: No access)
   - lejárat: 90 nap (lejárat előtt újat kell adni ugyanígy)
3. PowerShell-ben: `node robot\keys.mjs github` → tároló: `Naszisomi/szezso-allapot`, token: a most kapott (nem látszik gépelés közben).
   A program kipróbálja (privát-e, tud-e írni), csak akkor menti, titkosítva, a PIN-nel.
4. A robot újraindítása után óránként ír. Claude-nak a tárolóhoz olvasási hozzáférés kell (a claude.ai GitHub-kapcsolatán).

## 3. Indítás
```
node robot\main.mjs
```
Az első indítás létrehozza a `robot\data\config.json`-t – benne: `mode` ("dry" → "demo" → "live"), `accounts`
(számla → tőke, pl. `{"Fő": 6000}`), `start`. Indításkor kiírja a **hozzáférési kódot** – ezt kell beírni a tableten.
Az ablak maradjon nyitva (a robot benne fut). Újraindítás után újra el kell indítani (a PIN miatt nem indul magától).

## 4. Távoli nézés a tabletről (Tailscale)
1. https://tailscale.com/download – telepítés **Soma gépére** és **Zsófi tabletjére**, ugyanabba a Tailscale-hálózatba
   (Soma létrehozza, Zsófi tabletjét meghívja).
2. A Tailscale admin oldalon: DNS → **MagicDNS** és **HTTPS Certificates** bekapcsolása.
3. Soma gépén PowerShell-ben (egyszer): `tailscale serve --bg 8787` – kiírja a címet, pl. `https://soma-pc.xxxx.ts.net`.
4. A tableten **Chrome-ban** a fenti cím (pl. `https://soma-pc.xxxx.ts.net/`) → egyszer a hozzáférési kód → ⋮ menü →
   „Hozzáadás a kezdőképernyőhöz”. Ez a robot saját Robot-oldala (ugyanaz, mint az app Robot füle), a robot címéről jön, így a
   böngésző nem blokkolja. (Az app Robot fülén „+ robot”-tal hozzáadva a Chrome a github.io → Tailscale-cím kérést letiltja.)
Így a vezérlés csak a ti két eszközötök között, titkosítva megy; az internetre semmi nincs kinyitva.

## 2c. Riasztás Zsófi Telegramjára (2026-12-08)

A robot csak baj esetén ír, plusz reggel 8-kor egy napi életjelet (ha ez elmarad, a robot vagy a gép leállt).
Riaszt: lebegő mínusz a tőke 40 %-a fölött (55 % fölött RIASZTÁS), likvidálás, vészleállítás, 3 ciklus óta eltérő kívánt/valós pozíció, 3 egymás utáni hibás ciklus. Ugyanazt legfeljebb óránként egyszer.

1. **Zsófi a saját telefonján**, Telegramban: `@BotFather` → `/newbot` → név (pl. „szezso riasztás”) → felhasználónév (pl. `szezso_zsofi_bot`) → a BotFather küld egy **tokent**.
2. Zsófi megnyitja az új botot, és ír neki egy üzenetet (pl. „szia”). Ebből tudja a robot, hogy KINEK küldjön – ezért fontos, hogy Zsófi írjon, ne Soma.
3. A tokent Zsófi személyesen adja át Somának (ne chatben, ne e-mailben, ne Claude-nak).
4. Soma a robot gépén: `node robot/keys.mjs telegram` → beírja a tokent. A robot megkeresi Zsófi üzenetét, küld egy próbaüzenetet Zsófinak, és titkosítva elmenti.
5. A robot újraindítása után a naplóban: „Telegram-riasztás: be”.

## 2d. Egy cross számla (v4.81, 2026-12-08 – Zsófi döntése)

A stratégia virtuálisan továbbra is két számlával (Fő, Al1) számol, de a valóságban MINDEN kör egyetlen OKX cross számlán fut
(közös fedezet, közös 60 %-os krach-keret). Átállás demóban:

1. Robot oldal → **Mindent lezár (PIN)** (minden pozíció zárva, a robot megáll).
2. OKX demóban: az **Al1 teljes egyenlegét át kell vezetni a Fő számlára** (alszámla → fő számla átvezetés).
3. `robot/data/config.json`-ba egy új sor: `"oneAccount": "Fő",` (az `accounts` marad: `{ "Fő": 51000, "Al1": 51000 }` – ezek a virtuális számlák).
4. A robot újraindítása (vagy a frissítés megvárása). Induláskor a naplóban: „EGY CROSS SZÁMLA: Fő – virtuális számlák: Fő …, Al1 …”
   (a robot a Fő mostani tőkéjét osztja fel egyenlően a két virtuális számla között).
5. Robot oldal → **Folytatás (PIN)**.

Ha a config.json-ban nincs `oneAccount`, a robot a régi módon, számlánként fut, és számlánkénti kerettel méretez.

## Order flow visszatöltés (2026-12-12)

Az elmúlt ~3 hónap order flow adatát az OKX nyilvános adataiból tölti le (kulcs nem kell, a kulcsokhoz nem nyúl). Egy **külön** PowerShell-ablakban, a robot mellett:

```
cd E:\tradingappthing\szezso
node robot\ofbackfill.mjs
```
(Soma gépén a szezso mappa: E:\tradingappthing\szezso – ugyanaz, ahonnan a robot fut.)

Órákig futhat; fél percenként kiírja, hol tart. Megszakítható (Ctrl+C), újraindításkor onnan folytatja. A kész napokat a futó robot óránként feltölti (naplo/ofbf/).
