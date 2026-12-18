// Forgatókönyv-réteg (Zsófi, 2026-12-07 – „a rajzolt Wyckoffokat potenciális tervként csatolni kellene, igazából az árszintek
//  a fontosak, illetve az irány”). Csak HYPE. A C-terv (teszt/forgatokonyv.py C1R/C1D/C2R/C2D, ugyanezek a pontok): december a
//  VPOC-ig (~81), januári SOW (C1: 38-ig, C2: 54), Spring a jan. 27–febr. 3-i Gann-ablakban, Test, kitörés 77 fölött (SOS ~90),
//  LPS ~78, ST ~108; utána két ág: reakk (a kék „lehetséges”, 2028-ra 135–150) vagy disztribúció a rajz szintjein, a 38–48-as
//  zónáig. Tervrajz, nem jel: a robot nem ebből kereskedik.
const D = s => Date.parse(s.length > 10 ? s : s + "T00:00:00Z");
const COMMON = (low, test) => [["2026-12-13", 70.5, ""], ["2026-12-17", 64.0, ""], ["2026-12-23", 81.3, "VPOC"], ["2027-01-15", 66.0, ""],
  ["2027-01-21", 72.0, ""], ["2027-01-31", low, "SOW / Spring"], ["2027-02-10", test, "Test"], ["2027-03-22", 90.0, "SOS"], ["2027-04-08", 78.0, "LPS"],
  ["2027-04-29", 108.0, "ST"]];
const REAKK = [["2027-06-18", 82.0, ""], ["2027-07-26", 118.0, ""], ["2027-09-18", 88.0, "LPS"], ["2028-02-02", 135.0, ""], ["2028-05-01", 110.0, "LPS"], ["2028-10-07", 150.0, "markup"]];
const DISZT = [["2027-06-18", 79.1, ""], ["2027-07-26", 96.1, ""], ["2027-09-18", 59.2, "SOW"], ["2027-10-16", 76.8, ""], ["2027-11-14", 102.5, ""], ["2027-12-19", 85.3, ""],
  ["2028-01-01", 116.7, "UT"], ["2028-03-12", 58.9, "LPSY"], ["2028-04-24", 90.7, "LPSY"], ["2028-07-25", 47.3, ""], ["2028-09-04", 74.4, "LPSY"], ["2028-10-07", 43.0, "markdown"]];
export const SCEN = {
  C2: { name: "C2 (SOW 54)", pts: COMMON(54.0, 58.0), color: "#2962FF" },
  C1: { name: "C1 (SOW 38)", pts: COMMON(38.0, 48.0), color: "#F23645" },
  R: { name: "reakk", pts: REAKK, color: "#089981" },
  D: { name: "disztribúció", pts: DISZT, color: "#9C27B0" },
};
// (2026-12-18, Zsófi: „Stratégiához a wyckoff verziók mellé.” – a 15m rajza 11:58-kor, rajzok/forgatokonyv/2026-12-18_1158): rövid távú pálya –
//  a kis szimmetrikus háromszögből (63,0–63,6) lefelé: zöld nyíl ~61,0, lila támasz ~60,5, nyílhegyek ~59,8; felfelé ág: a sárga nyíl ~64,7.
//  Az időpontok a chartról becsültek (UTC). Tervrajz, nem jel.
export const SCEN_SHORT = {
  le: { name: "12-18 rajz – lefelé", pts: [["2026-12-18T15:30:00Z", 61.0, "zöld nyíl"], ["2026-12-18T21:00:00Z", 60.5, "lila támasz"], ["2026-12-19T06:00:00Z", 59.8, "nyílhegyek"]], color: "#F23645" },
  fel: { name: "12-18 rajz – felfelé", pts: [["2026-12-18T15:00:00Z", 64.7, "sárga nyíl"]], color: "#FBC02D" },
};
// (2026-12-18, Zsófi: „És a te wyckoff elemzésed?”) Claude olvasata a napi chartról (10:36–10:45): novemberi esés = SC ~55, AR ~72, ST 55–59,
//  a sávban lejjebb kerülő csúcsok (72 → 68 → 67); előbb a ~59,7-es rés kitöltése, Spring 55 alá (~54), Test ~58, SOS a 72 fölött, LPS a sáv
//  tetején (~68), aztán a nyitott rések: ~77,4, majd 88–91 (a 97–98-as dupla csúcs alatt). Ha a Spring nem tart: a 45,5–49,5-ös napi réscsoport.
//  Az időpontok becsültek. Tervrajz, nem jel.
export const SCEN_CLAUDE = {
  fo: { name: "Claude – Wyckoff (12-18)", pts: [["2026-12-20", 59.7, "rés 59,7"], ["2026-12-28", 54.0, "Spring"], ["2027-01-05", 58.0, "Test"], ["2027-01-15", 73.0, "SOS"], ["2027-01-22", 68.0, "LPS"], ["2027-02-01", 77.4, "rés 77,4"], ["2027-03-01", 90.0, "rések 88–91"]], color: "#00897B" },
  le: { name: "Claude – ha a Spring nem tart", pts: [["2027-01-10", 47.5, "napi réscsoport 45,5–49,5"]], color: "#8D6E63" },
};
export const SCEN_LEVELS = [[81.3, "VPOC (1D)"], [90, "90 – fölötte a short a nagyobb"], [60, "60 – alatta a long a nagyobb"], [51.06, "51 – az 1. reakk alja (söprés?)"],
  [48, "SOW-zóna teteje (48)"], [38, "SOW-zóna alja (38)"], [110, "a folyosó teteje (110)"]];

// bars: a chart gyertyái; a pálya az utolsó gyertyától indul, és csak a jövőbe rajzol
export function scenarioLayer(bars) {
  const items = [];
  if (!bars.length) return items;
  const last = bars[bars.length - 1], start = { t: last.t, p: last.c };
  const path = (pts, from, color, width, style, labels) => {
    let a = from;
    for (const [d, p, n] of pts) { const t = D(d); if (t <= a.t) { a = { t, p }; continue; }
      items.push({ type: "line", t1: a.t, p1: a.p, t2: t, p2: p, color, width, style });
      if (labels && n) items.push({ type: "label", t, p, text: `${n} ${p.toFixed(1)}`, color, size: 11 });
      a = { t, p }; }
    return a;
  };
  const endC2 = path(SCEN.C2.pts, start, SCEN.C2.color, 2, "dashed", true);
  // C1 csak ott tér el (a januári SOW-tól a Testig), halványabban
  const c1 = SCEN.C1.pts, k = c1.findIndex(x => x[2].startsWith("SOW"));
  const prev = SCEN.C2.pts[k - 1], next = SCEN.C2.pts[k + 2];
  path([c1[k], c1[k + 1], next], { t: D(prev[0]), p: prev[1] }, SCEN.C1.color, 1, "dotted", true);
  path(SCEN.R.pts, endC2, SCEN.R.color, 1, "dashed", true);
  path(SCEN.D.pts, endC2, SCEN.D.color, 1, "dashed", true);
  path(SCEN_SHORT.le.pts, start, SCEN_SHORT.le.color, 2, "dashed", true);
  path(SCEN_SHORT.fel.pts, start, SCEN_SHORT.fel.color, 1, "dotted", true);
  { const eC = path(SCEN_CLAUDE.fo.pts.slice(0, 2), start, SCEN_CLAUDE.fo.color, 2, "dashed", true); path(SCEN_CLAUDE.fo.pts.slice(2), eC, SCEN_CLAUDE.fo.color, 2, "dashed", true);
    path(SCEN_CLAUDE.le.pts, eC, SCEN_CLAUDE.le.color, 1, "dotted", true); }
  for (const [p, text] of SCEN_LEVELS) items.push({ type: "hline", p, color: "#787B86", style: "dotted", width: 1, text: `Forgatókönyv: ${text}`, t1: last.t });
  return items;
}
