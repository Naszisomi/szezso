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
