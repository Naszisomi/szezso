// WYCKOFF EGYÜTT (Zsófi, 2026-12-28 13:48: „Ott van rengeteg wyckoffminta … tessék egységesíteni”): az öt külön motor egy szavazásban, idősíkonként.
//  1. egyszerű sáv (wyckoff.js) 2. eseménysor (wyckoff2.js) 3. szabályok (wyrules.js) 4. sémák alakja (wysem.js) 5. a mostani sáv kirázása (tortenet.js). Csak szöveg és mérés; nem nyit, nem zár.
import { wyckoff } from "./wyckoff.js"; import { wyckoffNow } from "./wyckoff2.js"; import { wyRules } from "./wyrules.js"; import { wyckoffSchema } from "./wysem.js"; import { SavMotor } from "./tortenet.js";
const irG = g => /^(re-)?akkum/.test(g) ? 1 : /disztrib/.test(g) ? -1 : 0, NEV = { "-1": "disztribúció", 0: "nem dönt", 1: "akkumuláció" };
export function wyckoffKozos(G, tf, sec) { const v = [], add = (m, d, sz) => v.push({ m, d, sz }), pr = f => { try { f(); } catch (e) { /* egy motor hibája nem viszi el a többit */ } };
  pr(() => { const w = wyckoff(G); if (w) add("sáv", w.dir || 0, [w.type, w.phase].filter(Boolean).join(", ")); });
  pr(() => { const w = wyckoffNow(G); if (w) add("eseménysor", w.dir || 0, `${w.type || "tartomány"} ${w.phase || ""}: ${w.events.slice(-3).join(" → ")}`); });
  pr(() => { const w = wyRules(G).R; if (w) add("szabály", w.dir, `${w.typ}${w.done.length ? ": " + w.done.join(", ") : ""}`); });
  pr(() => { const w = wyckoffSchema(G, [], [[tf, sec, 2.5]]); if (w) { const s = Object.entries(w.groups).reduce((a, [g, x]) => a + irG(g) * x, 0); add("séma", s > 0.15 ? 1 : s < -0.15 ? -1 : 0, `${w.best.name} (eltérés ${(100 * w.best.d).toFixed(0)} %), itt tart: ${w.best.at}`); } });
  pr(() => { const M = new SavMotor(); for (const g of G.slice(-1000)) M.be(g); if (M.S && M.S.v) add("kirázás", M.S.v.d, M.S.v.d > 0 ? "Spring" : "UTAD"); });
  const net = v.reduce((s, x) => s + Math.sign(x.d), 0), n = v.filter(x => x.d).length, d = Math.sign(net); return { tf, net, n, d: Math.abs(net) >= 2 ? d : 0, v, szo: `${tf} Wyckoff: ${NEV[d]} (${v.filter(x => d && Math.sign(x.d) === d).length} mellette, ${v.filter(x => d && Math.sign(x.d) === -d).length} ellene)` }; }
