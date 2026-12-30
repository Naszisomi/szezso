// A stratégia (szimuláció) mostani állapotából a KÍVÁNT tőzsdei állapot számlánként:
//  • pozíció irányonként (long / short – az OKX „long_short_mode”-ban, mert egy számlán egyszerre lehet mindkét irányú kör)
//  • függő limit megbízások: a következő ki nem töltött DCA-láb (vagy a belépő, ha még nincs kötés) – maker (post-only)
//  • TP: reduce-only limit a kör nyitott mennyiségére (rész-TP-nél csak a részre)
//  • stop: feltételes (algo) reduce-only stop a kör stopszintjén (pozitív stop / BE / stop)
// Ami a szimulációban gyertyazáráskor, piaci áron történik (új kör jelre, zárás jelre, piaci láb), azt a pozíció-egyeztetés
//  hozza be piaci megbízással (reconcile.mjs).
export const slOf = t => t.stop ?? t.be2 ?? t.rkBe ?? t.be ?? null;

export const LABT = globalThis.SZEZSO_LABT || 1798576200000;   // (2026-12-29) innentől nyílt kártyás körnél minden hátralévő DCA egyszerre kint van (js/sb.js LABT)
export const labId = (key, k, p) => `szk${String(key).replace(/[^A-Za-z0-9]/g, "")}L${k}x${Math.round(p * 1000)}`.slice(0, 32);

export function desiredState(sim, { rkSplit = 0.5, keep = null, noPend = false } = {}) {
  const out = {};
  const acc = sub => out[sub] || (out[sub] = { pos: { long: 0, short: 0 }, orders: [] });
  for (const t of sim.sb.trades) {
    // (2026-12-17) az előre kitett nyílhegy-limit (függő kör) is kimegy a tőzsdére – ugyanott tölt, ahol a stratégia számol vele
    if (!(t.state === "aktív" || (t.state === "vár" && (t.nyh || t.zs5) && t.limExp)) || !t.sub || (keep && !keep(t))) continue;
    const a = acc(t.sub), side = t.dir > 0 ? "long" : "short", open = t.open || 0;
    a.pos[side] += open;
    // (2026-12-27) a 8 jeles rendszer köre: minden hátralévő DCA egyszerre kint van, a TP a jel szerinti rész, a záró szint feltételes stop
    //  (2026-12-30) a hírkereskedés köre ugyanígy; n8: a DCA-őr körönként védi, hir: a 8 jeles könyvelés kihagyja
    if (t.n8 || t.hir) { const q = t.tpq || open, hj = t.hir ? { hir: true } : {}; for (let k = t.filled; k < t.legs.length; k++) { const L = t.legs[k]; if (L.p > 0 && L.units * t.unit >= 0.05) a.orders.push({ ...hj, tid: t.id, kind: "L" + (L.n ?? k), side, reduce: false, n8: true, px: L.p, qty: L.units * t.unit, why: `${t.window} – ${L.why}` }); }
      if (open > 0 && t.tp) a.orders.push({ ...hj, tid: t.id, kind: "T", side, reduce: true, n8: true, px: t.tp.p, qty: q, part: q < open, why: `${t.window} – TP: ${t.tp.why}` }); if (open > 0 && t.stop > 0) a.orders.push({ ...hj, tid: t.id, kind: "S", side, reduce: true, stop: true, n8: true, px: t.stop, qty: open, why: `${t.window} – ${t.stopW}` }); continue; }
    // következő láb (limit)
    const k = t.filled || 0, L = t.legs && t.legs[k];
    if (t.card && t.cardKey && !t.lanc && !t.cKieg && !t.harmD && t.fills && t.fills[0] && t.fills[0].t >= LABT && !t.tp1Hit) { for (let j = k; j < t.legs.length; j++) { const l = t.legs[j]; if (!l.off && l.p > 0 && t.unit > 0) a.orders.push({ tid: t.id, oid: labId(t.cardKey, j, l.p), kind: "L" + j, side, reduce: false, card: true, px: l.p, qty: (l.units || 1) * t.unit, why: `${t.window || "kör"} – ${l.why || "láb " + j}` }); } }
    else if (L && !L.off && L.p > 0 && t.unit > 0 && (k < 4 || t.card) && !t.tp1Hit) a.orders.push({ tid: t.id, kind: "L" + k, side, reduce: false, px: L.p, qty: (L.units || 1) * t.unit, ...(t.card ? { card: true } : {}), why: `${t.window || "kör"} – ${L.why || "láb " + k}` });
    if (open > 0) {
      // (v5.04) az Elemzés kártya köre: a saját TP-lépcsője (cTp / cTpPart) és stopja (cStop) megy ki a tőzsdére
      if (t.card) { if (t.cTp > 0 && !(t.ravgNow > 0 && (t.dir > 0 ? t.cTp <= t.ravgNow : t.cTp >= t.ravgNow))) a.orders.push({ tid: t.id, kind: "T", side, reduce: true, card: true, px: t.cTp, qty: open * (t.cTpPart || 1), part: t.cTpPart < 1, why: `Elemzés – TP${t.cTpI + 1}${t.cTpPart < 1 ? ` (${Math.round(t.cTpPart * 100)} %)` : ""}` });
        if (t.cStop > 0) a.orders.push({ tid: t.id, kind: "S", side, reduce: true, stop: true, px: t.cStop, qty: open, why: "Elemzés – stop" }); continue; }
      const tp = t.tp && t.tp.p, part = t.evt ? (t.evHalf || t.evFull ? 1 : 0.5) : t.rk && rkSplit && !t.splitDone && !t.ptp ? rkSplit : 1;
      // (2026-12-18) TP-limit csak akkor, ha a kör valódi átlagárához képest nyereséges – a stratégia is csak ekkor zár ott (sb.js)
      if (tp > 0 && !(t.ravgNow > 0 && (t.dir > 0 ? tp <= t.ravgNow : tp >= t.ravgNow))) a.orders.push({ tid: t.id, kind: "T", side, reduce: true, px: tp, qty: open * part, why: `${t.window || "kör"} – TP${part < 1 ? " (rész)" : ""}: ${t.tp.why || ""}` });
      const sl = slOf(t);
      if (sl > 0) a.orders.push({ tid: t.id, kind: "S", side, reduce: true, stop: true, px: sl, qty: open, why: `${t.window || "kör"} – stop` });
    }
  }
  // (2026-12-17) a stratégia függő nyílhegy-belépői: limit a stratégia szintjén, előre kiszámolt mérettel – ott tölt, ahol a stratégia számol
  for (const p of (noPend ? [] : sim.sb.pendLim || [])) {   // szünetben / vészleállítva nincs új függő belépő
    if (!p.sub || !(p.qty > 0) || !(p.px > 0)) continue;   // (átnézés 2026-12-18: ez a sor eddig a megjegyzésbe csúszott)
    acc(p.sub).orders.push({ tid: p.tid || "nyh:" + p.dir + ":" + p.px, ...(p.n8 ? { n8: true } : {}), kind: "L0", side: p.dir > 0 ? "long" : "short", reduce: false, px: p.px, qty: p.qty, ...(p.key ? { card: true, key: p.key } : {}), why: p.why });
    // a kártya DCA-i a belépővel együtt mennek ki: a mélyebb vételi limit a belépő előtt nem teljesülhet (shortnál tükrözve)
    if (p.key) for (const l of p.labak || []) acc(p.sub).orders.push({ tid: p.tid || "nyh:" + p.dir + ":" + p.px, oid: labId(p.key, l.k, l.p), kind: "L" + l.k, side: p.dir > 0 ? "long" : "short", reduce: false, card: true, key: p.key, px: l.p, qty: l.q, why: `Elemzés – DCA${l.k} (a ${p.px} belépőhöz)` }); }
  return out;
}

// (2026-12-29 21:15) RÉSZZÁRÁS ELŐRE MEGADOTT ÁRON, VALÓDI LIMITTEL: a kör TP-je kettéválik (rész a beállított áron, a maradék a TP-n); összegük a nyitott méret.
//  L: S.reszAr; d: a számla kívánt állapota (helyben módosítja). Ha a TP közelebb van, mint a beállított ár (DCA után), a TP marad egészben.
export const reszQ = (m, open) => Math.min(m.q > 0 ? m.q : Math.round(open * m.pct / 10) / 10, open);
export const reszId = m => `szr${Math.round(m.T).toString(36)}x${Math.round(m.p * 1000)}`;
export function reszLimit(d, trades, L) { const uj = [];
  for (const m of L || []) { if (m.le) continue; const t = trades.find(t => t.state === "aktív" && t.open > 0 && t.dir === m.dir && t.fills && t.fills[0] && t.fills[0].t === m.t0); if (!t) continue;
    const T = d.orders.find(o => o.tid === t.id && o.kind === "T"), q = +reszQ(m, t.open).toFixed(4); if (!(q >= 0.1) || (T && !(m.dir * (T.px - m.p) > 0))) continue;
    if (T && T.qty > t.open - q + 1e-6) { T.qty = +(t.open - q).toFixed(4); T.part = true; } if (T && !(T.qty >= 0.05)) d.orders.splice(d.orders.indexOf(T), 1);
    const id = reszId(m); d.orders.push({ tid: t.id, oid: id, kind: "P", side: m.dir > 0 ? "long" : "short", reduce: true, part: true, ...(t.n8 ? { n8: true } : {}), ...(t.card ? { card: true } : {}), px: m.p, qty: q, why: `${t.window} – részzárás ${m.p}-on (Robot fül, PIN)` }); if (!(m.ids || []).includes(id)) uj.push([m, id]); }
  return uj; }
