// A stratégia (szimuláció) mostani állapotából a KÍVÁNT tőzsdei állapot számlánként:
//  • pozíció irányonként (long / short – az OKX „long_short_mode”-ban, mert egy számlán egyszerre lehet mindkét irányú kör)
//  • függő limit megbízások: a következő ki nem töltött DCA-láb (vagy a belépő, ha még nincs kötés) – maker (post-only)
//  • TP: reduce-only limit a kör nyitott mennyiségére (rész-TP-nél csak a részre)
//  • stop: feltételes (algo) reduce-only stop a kör stopszintjén (pozitív stop / BE / stop)
// Ami a szimulációban gyertyazáráskor, piaci áron történik (új kör jelre, zárás jelre, piaci láb), azt a pozíció-egyeztetés
//  hozza be piaci megbízással (reconcile.mjs).
export const slOf = t => t.stop ?? t.be2 ?? t.rkBe ?? t.be ?? null;

export function desiredState(sim, { rkSplit = 0.5, keep = null } = {}) {
  const out = {};
  const acc = sub => out[sub] || (out[sub] = { pos: { long: 0, short: 0 }, orders: [] });
  for (const t of sim.sb.trades) {
    if (t.state !== "aktív" || !t.sub || (keep && !keep(t))) continue;
    const a = acc(t.sub), side = t.dir > 0 ? "long" : "short", open = t.open || 0;
    a.pos[side] += open;
    // következő láb (limit)
    const k = t.filled || 0, L = t.legs && t.legs[k];
    if (L && !L.off && L.p > 0 && t.unit > 0 && k < 4 && !t.tp1Hit) a.orders.push({ tid: t.id, kind: "L" + k, side, reduce: false, px: L.p, qty: (L.units || 1) * t.unit, why: `${t.window || "kör"} – ${L.why || "láb " + k}` });
    if (open > 0) {
      const tp = t.tp && t.tp.p, part = t.evt ? (t.evHalf || t.evFull ? 1 : 0.5) : t.rk && rkSplit && !t.splitDone && !t.ptp ? rkSplit : 1;
      if (tp > 0) a.orders.push({ tid: t.id, kind: "T", side, reduce: true, px: tp, qty: open * part, why: `${t.window || "kör"} – TP${part < 1 ? " (rész)" : ""}: ${t.tp.why || ""}` });
      const sl = slOf(t);
      if (sl > 0) a.orders.push({ tid: t.id, kind: "S", side, reduce: true, stop: true, px: sl, qty: open, why: `${t.window || "kör"} – stop` });
    }
  }
  return out;
}
