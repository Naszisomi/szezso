// Egyeztetés: kívánt állapot ↔ az OKX valós állapota (egy számlára). Csak a KÜLÖNBSÉG megy ki, saját azonosítókkal (clOrdId
//  „sz…”), így újraindításkor sem duplikál. A más (kézi) megbízásokhoz nem nyúl.
// inst: { ctVal, lotSz, minSz, tickSz } (az OKX termékadatai), qty → kontraktus = qty / ctVal, a lotSz-hez kerekítve.
export const PREFIX = "sz";
const roundTo = (x, s) => Math.round(x / s) * s;
const dec = s => Math.max(0, (String(s).split(".")[1] || "").length);
export function fmt(x, s) { return roundTo(x, s).toFixed(dec(s)); }

export function idOf(o) { return (PREFIX + o.tid + o.kind + Math.round(o.px * 1000)).replace(/[^A-Za-z0-9]/g, "").slice(0, 32); }

// actual: { pos: { long: kontraktus, short: kontraktus }, orders: [{ clOrdId, px, sz, posSide }], algos: [{ algoClOrdId, algoId, px, sz, posSide }] }
export function plan(desired, actual, inst, { posTol = 0.02, price = null, cross = false } = {}) {
  const ct = q => roundTo(q / inst.ctVal, inst.lotSz), acts = [];
  for (const side of ["long", "short"]) {
    const want = ct(desired.pos[side] || 0), have = actual.pos[side] || 0, dq = want - have;
    if (Math.abs(dq) >= inst.minSz && Math.abs(dq) > posTol * Math.max(want, have)) {
      const open = dq > 0; acts.push({ type: "market", posSide: side, side: (side === "long") === open ? "buy" : "sell", reduceOnly: !open, sz: Math.abs(dq),
        why: `pozíció-igazítás a stratégiához: ${side} ${have} → ${want} kontraktus` });
    }
  }
  const want = new Map();
  for (const o of desired.orders) { const sz = ct(o.qty); if (sz < inst.minSz) continue; want.set(idOf(o), { ...o, sz }); }
  // 2026-12-08 javítás (a robot 08:05–08:45 között minden ciklusban törölte és újra kitette a London TP-t – „méret változott”): az OKX a
  //  csökkentő (reduce-only) limitek összegét a pozíció méretére vágja. Ha a pozíció a tűrésen belül kisebb, mint a stratégiáé (pl. 1764 vs 1766),
  //  a TP-k összege (1764 + 1) túllépte, az OKX lecsípte, a robot pedig visszaállította – végtelenül. Ezért a csökkentő limitek összegét
  //  oldalanként a valós pozícióhoz igazítjuk (arányosan, lefelé kerekítve), így a kért méret és a tőzsdei méret egyezik.
  for (const side of ["long", "short"]) { const R = [...want.values()].filter(o => o.reduce && !o.stop && o.side === side), tot = R.reduce((x, o) => x + o.sz, 0),
      // (2026-12-20, Zsófi 11:19 „Igen.”) ha ebben a körben piaci nyitás is megy erre az oldalra, a TP-t a nyitás utáni pozícióhoz mérjük – eddig a
      //  belépés ciklusában a 0-s pozíció miatt a TP kimaradt, és csak a következő ciklusban (5 perc múlva) ment ki
      opn = acts.filter(a => a.type === "market" && a.posSide === side && !a.reduceOnly).reduce((x, a) => x + a.sz, 0), cap = (actual.pos[side] || 0) + opn;
    if (tot > cap + 1e-9 && tot > 0) { const f = cap / tot; for (const o of R) { o.sz = Math.floor((o.sz * f) / inst.lotSz + 1e-9) * inst.lotSz; if (o.sz < inst.minSz) for (const [k, v] of want) if (v === o) want.delete(k); } } }
  const haveO = new Map(actual.orders.filter(o => (o.clOrdId || "").startsWith(PREFIX)).map(o => [o.clOrdId, o]));
  const haveA = new Map(actual.algos.filter(o => (o.algoClOrdId || "").startsWith(PREFIX)).map(o => [o.algoClOrdId, o]));
  for (const [id, o] of haveO) if (!want.has(id) || want.get(id).stop) acts.push({ type: "cancel", clOrdId: id, why: "már nem kell" });
  for (const [id, o] of haveA) if (!want.has(id) || !want.get(id).stop) acts.push({ type: "cancelAlgo", algoId: o.algoId, algoClOrdId: id, why: "már nem kell" });
  for (const [id, o] of want) {
    const side = o.side === "long" ? (o.reduce ? "sell" : "buy") : (o.reduce ? "buy" : "sell");
    if (o.stop) { if (price != null && (side === "sell" ? o.px >= price : o.px <= price)) continue;   // a stop már átlépve: a stratégia zárja, a pozíció-igazítás hozza be
      const h = haveA.get(id); if (h && Math.abs(h.sz - o.sz) < inst.lotSz / 2) continue; if (h) acts.push({ type: "cancelAlgo", algoId: h.algoId, algoClOrdId: id, why: "méret változott" });
      acts.push({ type: "stop", algoClOrdId: id, posSide: o.side, side, sz: o.sz, px: fmt(o.px, inst.tickSz), why: o.why }); continue; }
    const h = haveO.get(id); if (h && Math.abs(h.sz - o.sz) < inst.lotSz / 2) continue; if (h) acts.push({ type: "cancel", clOrdId: id, why: "méret változott" });
    // ha az ár már túl van a szinten, nem tesszük ki (a post-only úgyis elutasítaná) – a stratégia ilyenkor kötést számol, és azt
    //  a pozíció-igazítás hozza be piaci áron
    //  (v5.10) kivétel a most érkezett kártya (cross): ott a szintet az ár a kártya előtt lépte át, ezért rögtön mehet – sima limitként: a szintnél rosszabb áron nem tölt
    const at = price != null && (side === "buy" ? o.px >= price : o.px <= price); if (at && !(cross && o.card)) continue;
    acts.push({ type: "limit", ...(at ? { taker: true } : {}), clOrdId: id, posSide: o.side, side, reduceOnly: !!o.reduce, sz: o.sz, px: fmt(o.px, inst.tickSz), why: o.why });
  }
  // sorrend: előbb törlés, aztán pozíció-igazítás, végül az új megbízások
  const rank = a => a.type.startsWith("cancel") ? 0 : a.type === "market" ? 1 : 2;
  return acts.sort((a, b) => rank(a) - rank(b));
}

// a terv végrehajtása egy számlán (ex: Okx példány); hibánként tovább megy, a hibákat visszaadja
export async function execute(ex, instId, acts, inst) {
  const res = [];
  for (let a of acts) {
    try {
      if (a.type === "cancel") await ex.cancel(instId, a.clOrdId);
      else if (a.type === "cancelAlgo") await ex.cancelAlgo([{ instId, algoId: a.algoId }]);
      else if (a.type === "market") {
        // (2026-12-05) piaci megbízás részletekben: az OKX-nek szerződésenként van felső korlátja (maxMktSz db; a demóban kisebb,
        //  esetleg összegkorlát is) – fölötte 51202 „Market order amount exceeds the maximum amount”. A korlát alatti részletekben
        //  küldjük; ha mégis 51202, a részletet felezzük, és a bevált méretet megjegyezzük (inst.mktCap). Ha csak részben megy át,
        //  a következő ciklus a kívánt és a valós pozíció különbségéből pótolja.
        const lot = +inst.lotSz || 1, min = +inst.minSz || lot, cap0 = +inst.mktCap || +inst.maxMktSz || 0;
        a = { ...a, mkId: a.mkId || "szm" + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36) };   // (2026-12-10) a kitöltés-naplóhoz: a részletek clOrdId-je mkId + "p" + sorszám
        let left = Math.round(a.sz / lot) * lot, chunk = cap0 > 0 ? Math.min(left, cap0) : left, sent = 0, parts = 0, tries = 0;
        while (left >= min && tries++ < 60) {
          const q = Math.max(min, Math.floor(Math.min(chunk, left) / lot) * lot);
          try { await ex.order({ instId, tdMode: "cross", side: a.side, posSide: a.posSide, ordType: "market", sz: fmt(q, lot), clOrdId: a.mkId + "p" + parts, ...(a.reduceOnly ? { reduceOnly: true } : {}) }); left -= q; sent += q; parts++; }
          catch (e) {
            if (/51202/.test(e.message) && chunk > min) { chunk = Math.max(min, Math.floor(chunk / 2 / lot) * lot); inst.mktCap = chunk; continue; }
            if (sent) throw new Error(`részben teljesült: ${fmt(sent, lot)} / ${fmt(a.sz, lot)} (${parts} részlet) – a többit a következő ciklus pótolja – ${e.message}`);
            throw e;
          }
        }
        if (left >= min) throw new Error(`részben teljesült: ${fmt(sent, lot)} / ${fmt(a.sz, lot)} (${parts} részlet) – a többit a következő ciklus pótolja`);
        if (parts > 1) a = { ...a, why: `${a.why || ""} (${parts} részletben, részlet ≤ ${fmt(chunk, lot)})` };
      }
      else if (a.type === "limit") await ex.order({ instId, tdMode: "cross", side: a.side, posSide: a.posSide, ordType: a.reduceOnly || a.taker ? "limit" : "post_only", px: a.px, sz: fmt(a.sz, inst.lotSz), clOrdId: a.clOrdId, ...(a.reduceOnly ? { reduceOnly: true } : {}) });
      else if (a.type === "stop") await ex.algo({ instId, tdMode: "cross", side: a.side, posSide: a.posSide, ordType: "conditional", sz: fmt(a.sz, inst.lotSz), slTriggerPx: a.px, slOrdPx: "-1", slTriggerPxType: "last", reduceOnly: true, algoClOrdId: a.algoClOrdId });
      res.push({ ...a, ok: true });
    } catch (e) { res.push({ ...a, ok: false, err: e.message }); }
  }
  return res;
}

// a valós állapot beolvasása egy számláról
export async function readActual(ex, instId) {
  const [pos, ord, alg] = await Promise.all([ex.positions(instId), ex.pending(instId), ex.algoPending(instId)]);
  const p = { long: 0, short: 0 }; for (const x of pos) { if (x.posSide === "long") p.long += Math.abs(+x.pos); else if (x.posSide === "short") p.short += Math.abs(+x.pos); else if (+x.pos > 0) p.long += +x.pos; else p.short += -x.pos; }
  return { pos: p, orders: ord.map(o => ({ clOrdId: o.clOrdId, px: +o.px, sz: +o.sz - +(o.accFillSz || 0), posSide: o.posSide, side: o.side })),
    algos: alg.map(o => ({ algoClOrdId: o.algoClOrdId, algoId: o.algoId, px: +(o.slTriggerPx || o.triggerPx), sz: +o.sz, posSide: o.posSide, side: o.side })), raw: { pos } };
}
