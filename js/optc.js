// A robot közös adatai a Papír és a Robot nézethez (2026-12-08): az első mérési szakasz kezdete és az optimalizációs költség tételei.
export const FIRST0 = { "Fő": { t: 1796490557959, eq0: 50984.624316755224 }, "Al1": { t: 1796490558610, eq0: 50984.70901207622 } };
  // Optimalizációs költség (új rendszer bevezetése) – Zsófi döntése (2026-12-08): a v4.75 → v4.76 → v4.77 átállás piaci igazításai,
  //  tételesen, a robot óránkénti állapotaiból (szezso-allapot) számolva; csak rögzített tétel kerülhet ide, becslés nem
export const OPTC = [
    { t: 1796670300000, acc: "Al1", amt: -368.44, text: "London long: 148 HYPE piaci áron leadva a v4.76 átméretezésekor (12.07. 20:05)" },
    { t: 1796672940000, acc: "Fő", amt: -15.24, text: "v4.76 short a Fő-n, a v4.77 átálláskor piaci áron zárva (12.07. 20:05–20:49)" },
    { t: 1796673840000, acc: "Al1", amt: -11.76, text: "a short az Al1-re áthelyezve, 21:04 előtt zárva (12.07. 20:49–21:04)" },
    { t: 1796673931000, acc: "Al1", amt: -4.56, text: "short a frissítés utáni első ciklusban nyitva, 18 mp múlva zárva (12.07. 21:05)" } ];
