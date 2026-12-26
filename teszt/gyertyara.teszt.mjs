// a rajzpontok a képernyőn a gyertyájuk közepén (Zsófi, 2026-12-26 00:57)
import { lathato, gyertyaIdo } from "../js/gyertyara.js";
let j = 0, r = 0; const ok = (n, x) => { x ? j++ : r++; console.log(x ? "✓" : "✗", n); }, T = s => Date.parse("2026-12-25T" + s + ":00+01:00");
const B = (sec, a, n) => Array.from({ length: n }, (_, i) => ({ t: T(a) + i * sec * 1000, h: 71, l: 68 })), h1 = B(3600, "18:00", 6), m15 = B(900, "18:00", 24), m5 = B(300, "18:00", 72);
const d = { id: "a", type: "trend", pts: [{ t: T("18:55"), p: 68.58 }, { t: T("23:15"), p: 70.432 }] }, S = JSON.stringify(d);
ok("1h: a 18:55-ös alj a 18:00-s, a 23:15-ös csúcs a 23:00-s gyertyán", lathato(d, h1, 3600)[0].t === T("18:00") && lathato(d, h1, 3600)[1].t === T("23:00"));
ok("15m: 18:45 és 23:15", lathato(d, m15, 900)[0].t === T("18:45") && lathato(d, m15, 900)[1].t === T("23:15"));
ok("5m: változatlan", JSON.stringify(lathato(d, m5, 300)) === JSON.stringify(d.pts));
ok("az ár és a tárolt rajz változatlan", JSON.stringify(d) === S && lathato(d, h1, 3600).every((q, i) => q.p === d.pts[i].p));
const f = { ...d, pts: [d.pts[0], { t: T("23:15") + 9e6 + 7, p: 69.5 }] }; ok("jövőbe húzott szabad vég marad", lathato(f, h1, 3600)[1].t === f.pts[1].t);
const l = { ...d, pts: [d.pts[0], { t: T("22:20"), p: 75 }] }; ok("a gyertyán kívüli ár (szabad vég) marad", lathato(l, h1, 3600)[1].t === T("22:20"));
const e = { ...d, pts: [{ t: T("18:05"), p: 69 }, { t: T("18:55"), p: 70 }] }; ok("egy gyertyába eső vonal nem válik függőlegessé", JSON.stringify(lathato(e, h1, 3600)) === JSON.stringify(e.pts));
const u = { ...d, type: "path", pts: [{ t: T("18:55"), p: 69 }, { t: T("20:05"), p: 70 }, { t: T("20:40"), p: 69 }, { t: T("22:35"), p: 70 }] }, U = lathato(u, h1, 3600); ok("törött vonal: csak az egy gyertyába eső két pont marad a helyén", U[0].t === T("18:00") && U[1].t === T("20:05") && U[2].t === T("20:40") && U[3].t === T("22:00"));
ok("adatlyukban lévő pont nem ugrik el", gyertyaIdo(T("20:25"), h1.filter(b => b.t !== T("20:00")), 3600) === T("20:25"));
const c = { ...d, type: "channel", pts: [...d.pts, { t: T("20:30"), p: 71.5 }] }, Q = lathato(c, h1, 3600), v = (P, t) => P[0].p + (P[1].p - P[0].p) * (t - P[0].t) / (P[1].t - P[0].t);
ok("a csatorna szélessége változatlan", Math.abs(Q[2].p - v(Q, Q[2].t) - (71.5 - v(c.pts, T("20:30")))) < 1e-9);
ok("üres gyertyalista, vízszintes és szabadkézi: változatlan", lathato(d, [], 3600) === d.pts && lathato({ ...d, type: "hline" }, h1, 3600) === d.pts && lathato({ ...d, type: "brush" }, h1, 3600) === d.pts);
ok("a betöltött adatnál régebbi pont is a gyertyájára kerül", gyertyaIdo(T("10:25"), h1, 3600) === T("10:00"));
console.log(j, "jó", r, "rossz"); process.exit(r ? 1 : 0);
