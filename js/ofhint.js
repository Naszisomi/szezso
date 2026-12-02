// Order flow jelzés a Papír fül megbízásaihoz és pozícióihoz (Zsófi, 2026-12-02): belépő, DCA és kilépés mellé, mit mutat
// MOST a rögzített order flow (ofsignals.js) és a mély könyv (orderflow.js walls). MÉG NEM MÉRT – csak jelzés, a terv nem
// változik tőle; a mérés 2–3 hét felvétel után jön.
//  • Belépő / DCA (a kör irányában tölt): a megbízás ára körül (±0,5 %) álló fal a mi oldalunkon (long: vételi fal) – ez tarthatja
//    az árat; az utolsó 30 perc (6 db 5m) OF-jelei: a mi irányunkba = megerősít, ellenkező = ellene; stacked zóna az ár körül.
//  • Kilépés (TP, stop): a TP előtt (±0,5 %) álló fal a túloldalon (long: eladási fal) – a zárás elé érdemes tenni; az utolsó
//    30 perc ellenirányú jelei (pl. „vevők kifulladtak” long alatt) = zárás-jel; befejezetlen aukció a TP közelében.
import { ofAggregate, ofSignals } from "./ofsignals.js";

let cache = { t: 0, ctx: null };
export function ofContext(instIds) {
  const F = globalThis.szezsoFlow; if (!F) return null;
  if (Date.now() - cache.t < 5000 && cache.ctx) return cache.ctx;
  let id = null, src = null;
  for (const x of instIds) { const a = F.bars && F.bars.get(x); if (a && a.filter(b => b.n).length > 12) { id = x; src = a; break; } }
  if (!src) { cache = { t: Date.now(), ctx: null }; return null; }
  const A = ofAggregate(src.slice(-400), 300, 0.01), S = A.length >= 10 ? ofSignals(A, 0.01) : null, w = F.walls ? F.walls(id) : null;
  cache = { t: Date.now(), ctx: { id, A, S, w } }; return cache.ctx;
}
const fx = p => (+p).toFixed(2);
// kind: "entry" | "dca" | "tp" | "stop"; dir: a kör iránya; p: a megbízás ára
export function ofHint(ctx, kind, dir, p) {
  if (!ctx || !ctx.S) return "–";
  const { A, S, w } = ctx, n = A.length, out = [], near = (x, pct = 0.005) => Math.abs(x - p) <= p * pct;
  const recent = [...S.sig, ...S.combo].filter(s => s.i >= n - 6);
  const fills = kind === "entry" || kind === "dca";
  if (w) {
    if (fills) { const lst = dir > 0 ? w.B : w.A, x = lst.filter(([q]) => near(q)).sort((a, b) => b[1] - a[1])[0]; if (x) out.push(`${dir > 0 ? "vételi" : "eladási"} fal ${fx(x[0])} (${x[1]})`); }
    else { const lst = dir > 0 ? w.A : w.B, x = lst.filter(([q]) => near(q) && dir * (q - p) <= 0.002 * p).sort((a, b) => b[1] - a[1])[0]; if (x) out.push(`${dir > 0 ? "eladási" : "vételi"} fal ${fx(x[0])} (${x[1]}) – zárás elé`); }
  }
  if (fills) {
    const pro = recent.filter(s => s.dir === dir), con = recent.filter(s => s.dir === -dir);
    if (pro.length) out.push("megerősít: " + [...new Set(pro.map(s => s.k))].join(", "));
    if (con.length) out.push("ellene: " + [...new Set(con.map(s => s.k))].join(", "));
    const z = S.zones.find(z => z.dir === dir && p >= z.lo * 0.997 && p <= z.hi * 1.003); if (z) out.push(`stacked ${dir > 0 ? "vételi" : "eladási"} zóna ${fx(z.lo)}–${fx(z.hi)}`);
  } else {
    const con = recent.filter(s => s.dir === -dir); if (con.length) out.push("zárás-jel: " + [...new Set(con.map(s => s.k))].join(", "));
    const u = S.ua.find(u => near(u.p, 0.003)); if (u && kind === "tp") out.push(`befejezetlen aukció ${fx(u.p)}`);
  }
  return out.length ? out.join(" · ") + " <span class=\"muted\">(még nem mért)</span>" : "–";
}
