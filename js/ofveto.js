// Élő order book vétó (Zsófi, 2026-12-03 – „a” változat): az élő Papírban egy új kör (KDJ-csoport, gyors esés, minden DCA-s belépő)
// NEM nyílik, ha a rögzített order flow (orderflow.js vödrei) ERŐSEN ellentmond a belépés pillanatában:
//  • ellenirányú piaci nyomás: az utolsó 15 percben (3 vödör) az ellenoldal részaránya ≥ 70 % ÉS a volumen ≥ 2× a 24 órás medián, vagy
//  • ellenirányú nyomás ≥ 60 % ÉS a teljes könyvben ±0,5 %-on belül az ellenoldalon kiugró fal (≥ 3× a 24 órás legnagyobb falak mediánja).
// Csak ott dönt, ahol van rögzített adat (2026.11.30-tól); a 2 éves visszatesztben nincs hatása, mert ott nincs order flow.
// MÉG NEM MÉRT: a vétók a naplóba kerülnek (az élő Papír „Miért nem nyílt” listája), pár hét után kiértékeljük.
const B5 = 300000, med = a => { const s = a.filter(isFinite).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
export function ofVeto(T, dir) {
  const F = globalThis.szezsoFlow; if (!F || !F.bars) return null;
  const id = F.insts.map(x => x.instId).find(x => x.startsWith("HYPE") && !x.includes("USDT")) || F.insts[0].instId, A = F.bars.get(id); if (!A || A.length < 30) return null;
  let j = A.length - 1; while (j >= 0 && A[j].t + B5 > T) j--; if (j < 24 || T - A[j].t > 3 * B5) return null;
  const R = A.slice(j - 2, j + 1), P = A.slice(Math.max(0, j - 288), j - 2), buy = R.reduce((x, b) => x + (b.buy || 0), 0), sell = R.reduce((x, b) => x + (b.sell || 0), 0), tot = buy + sell;
  if (!(tot > 0)) return null; const opp = (dir > 0 ? sell : buy) / tot, vr = tot / 3 / Math.max(1e-9, med(P.map(b => (b.buy || 0) + (b.sell || 0))));
  if (opp >= 0.7 && vr >= 2) return `ellenirányú piaci nyomás ${Math.round(opp * 100)} %, volumen ${vr.toFixed(1)}×`;
  if (opp >= 0.6) { const W = A.slice(Math.max(0, j - 288), j + 1).flatMap(b => b.dwF || []), w = W[W.length - 1];
    if (w && W.length > 10) { const side = dir > 0 ? w.A : w.B, ref = med(W.map(x => ((dir > 0 ? x.A : x.B)[0] || [0, 0])[1])), big = side.filter(([p, q]) => Math.abs(p - w.mid) <= w.mid * 0.005 && q >= 3 * ref)[0];
      if (big) return `ellenirányú nyomás ${Math.round(opp * 100)} % és ${dir > 0 ? "eladási" : "vételi"} fal ${big[0]} (${big[1]}) a belépő előtt`; } }
  return null;
}
