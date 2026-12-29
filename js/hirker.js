// HÍRKERESKEDÉS (Zsófi 2026-12-29 23:54: „legyen hírkereskedés … az ict is, crt is … order flow, footprint, volumendivergencia, deltavolumen, mintakombó”). A döntés helye; megbízást NEM küld.
//  Sáv = a hír előtti 4 óra. Söprés a sáv szélén túl → 5p törzszárás az utolsó 5p csúcson / aljon túl (szerkezetváltás), a hírtől 2 órán belül → belépő a záróáron. Cél: a sáv túlsó vége.
//  LONG: DCA1 a söprés alján túl (≥1 %), DCA2 háromszor annyira, 1:2:4, stop nincs; cél DCA1 után a sáv közepe, DCA2 után a belépő. SHORT: egy láb, stop a söprés csúcsán. Mérés: munka/hir-1230
const M5 = 3e5; export const HIRABL = 24, HIRSAV = 48;
// b: LEZÁRT 5p gyertyák {t,o,h,l,c} időrendben, hézag nélkül a sávtól; w: a hír ideje; d: ±1. Vissza: null (nincs / még nincs) vagy a jel
export function hirJel(b, w, d) { const i0 = b.findIndex(x => x.t === w); if (i0 < HIRSAV) return null; const ro = k => d > 0 ? b[k].l : -b[k].h, jo = k => d > 0 ? b[k].h : -b[k].l, za = k => d * b[k].c; let al = Infinity, cel = -Infinity; for (let k = i0 - HIRSAV; k < i0; k++) { al = Math.min(al, ro(k)); cel = Math.max(cel, jo(k)); }
  let x = Infinity, li = -1; for (let z = i0; z < Math.min(b.length, i0 + HIRABL); z++) { if (ro(z) < al && ro(z) < x) { x = ro(z); li = z; } if (li < 0 || z <= li || za(z) <= al) continue;
    let q = -1; for (let k = Math.min(li, z - 2); k > Math.max(i0 - HIRSAV, li - 40); k--) if ([1, 2].every(j => jo(k - j) <= jo(k) && jo(k + j) <= jo(k))) { q = k; break; } if (q < 0 || za(z) <= jo(q)) continue;
    const e = za(z), R = e - x; if (cel - e < 0.5 * R || R / Math.abs(e) < 0.001) return null;   // túl közel a cél: ez a hír ebben az irányban kimarad
    const D = Math.max(R, 0.01 * Math.abs(e)), f = v => +(d * v).toFixed(3); return { w, d, t: b[z].t + M5, e: f(e), sopres: f(x), ts: b[li].t, szint: f(jo(q)), alja: f(al), cel: f(cel), kozep: f((al + cel) / 2), dca: d > 0 ? [f(x - D), f(x - 3 * D)] : [], stop: d > 0 ? null : f(x), rr: (cel - e) / R }; }
  return null; }
