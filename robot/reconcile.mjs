// Egyeztetés: kívánt állapot ↔ az OKX valós állapota (egy számlára). Csak a KÜLÖNBSÉG megy ki, saját azonosítókkal (clOrdId
//  „sz…”), így újraindításkor sem duplikál. A más (kézi) megbízásokhoz nem nyúl.
// inst: { ctVal, lotSz, minSz, tickSz } (az OKX termékadatai), qty → kontraktus = qty / ctVal, a lotSz-hez kerekítve.
export const PREFIX = "sz";
const roundTo = (x, s) => Math.round(x / s) * s;
const dec = s => Math.max(0, (String(s).split(".")[1] || "").length);
export function fmt(x, s) { return roundTo(x, s).toFixed(dec(s)); }

// (2026-12-29) oid: saját, állandó azonosító (a kártya előre kitett DCA-i: a belépő töltése előtt és után ugyanaz; az előre beállított részzárás limitje)
export function idOf(o) { return o.oid || (PREFIX + o.tid + o.kind + Math.round(o.px * 1000)).replace(/[^A-Za-z0-9]/g, "").slice(0, 32); }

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
  for (const [id, o] of haveO) if (!want.has(id) || want.get(id).stop) acts.push({ type: "cancel", clOrdId: id, oldal: o.posSide, why: "már nem kell" });
  for (const [id, o] of haveA) if (!want.has(id) || !want.get(id).stop) acts.push({ type: "cancelAlgo", algoId: o.algoId, algoClOrdId: id, why: "már nem kell" });
  for (const [id, o] of want) {
    const side = o.side === "long" ? (o.reduce ? "sell" : "buy") : (o.reduce ? "buy" : "sell");
    if (o.stop) { if (price != null && (side === "sell" ? o.px >= price : o.px <= price)) continue;   // a stop már átlépve: a stratégia zárja, a pozíció-igazítás hozza be
      const h = haveA.get(id); if (h && Math.abs(h.sz - o.sz) < inst.lotSz / 2) continue; if (h) acts.push({ type: "cancelAlgo", algoId: h.algoId, algoClOrdId: id, why: "méret változott" });
      acts.push({ type: "stop", algoClOrdId: id, posSide: o.side, side, sz: o.sz, px: fmt(o.px, inst.tickSz), why: o.why }); continue; }
    const h = haveO.get(id); if (h && Math.abs(h.sz - o.sz) < inst.lotSz / 2) continue; if (h) acts.push({ type: "cancel", clOrdId: id, oldal: h.posSide, why: "méret változott" });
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
  const res = [], telt = new Set();
  for (let a of acts) {
    // (v5.33) ha egy saját limit törlését az OKX elutasítja (közben teljesült vagy már nincs), ezen az oldalon ebben a ciklusban új megbízás nem megy ki – a következő ciklus már a töltéssel számol
    if (telt.has(a.posSide) && (a.type === "limit" || (a.type === "market" && !/^kézi zárás/.test(a.why || "")))) { res.push({ ...a, ok: false, varj: true, err: "közben egy régi limit teljesült – a következő ciklusban, a töltéssel számolva" }); continue; }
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
    } catch (e) { if (a.type === "cancel" && a.oldal && /514\d\d|filled|does not exist/i.test(e.message)) telt.add(a.oldal); res.push({ ...a, ok: false, err: e.message }); }
  }
  return res;
}

// (v5.33, Zsófi 2026-12-25 11:09: „Ezt küszöböld ki.”) TÖLTÉS A SZÁMOLÁS KÖZBEN: a stratégia az utolsó LEZÁRT gyertyáig lát; ami utána (a zárás és a megbízások
//  kiküldése között, kb. 10 mp) a tőzsdén teljesült, arról nem tud. 11:05:01–05-kor a TP1 (30 HYPE) így teljesült, a robot 11:05:10-kor újra kitette, és az a maradék
//  20-at is lezárta. A saját limitjeink (TP, DCA, függő belépő) e gyertyabeli töltéseit ezért beszámítjuk: a kívánt pozíció azokkal módosul, a már
//  teljesült rész pedig nem megy ki újra. d: a kívánt állapot, rows: az OKX töltései a zárás óta. A d-t nem írja át, újat ad vissza.
export function toltesUtan(d, rows, inst, konyvelt = () => false) {
  const by = new Map(); for (const f of rows || []) { const c = f.clOrdId || ""; if (/^sz/.test(c) && +f.fillSz > 0) by.set(c, (by.get(c) || 0) + +f.fillSz); }
  const pos = { ...d.pos }, orders = [], volt = [], korok = new Set(d.orders.map(o => String(o.tid))), uton = new Map();
  // a megbízás ára közben átíródott (DCA utáni új TP, „TP átállítása”; az azonosítóban az ár is benne van): a töltés ugyanannak a körnek ugyanahhoz a TP-jéhez / DCA-lábához számít,
  //  a kint lévő új megbízás ennyivel kisebb. Ha a kör már nincs a kívánt állapotban (kézi zárás), vagy a stratégia az utolsó lezárt gyertyán már könyvelte, nem számít.
  const ids0 = new Set(d.orders.map(idOf)); for (const [id, sz] of [...by]) { if (ids0.has(id)) continue; const viv = (rows || []).some(f => f.viv && f.clOrdId === id);
    const o = d.orders.find(o => { if (o.stop) return false; const e = idOf({ ...o, px: 0 }).slice(0, -1); return id.startsWith(e) && /^\d+$/.test(id.slice(e.length)) && Math.abs(+id.slice(e.length) / 1000 / o.px - 1) < 0.2; });
    if (o && (viv || !konyvelt(o.tid, !!o.reduce))) { by.set(idOf(o), (by.get(idOf(o)) || 0) + sz); by.delete(id); uton.set(id, idOf(o)); } }
  for (const o of d.orders) { const f = o.stop ? 0 : Math.min(by.get(idOf(o)) || 0, Math.round(o.qty / inst.ctVal / inst.lotSz) * inst.lotSz); if (!(f > 0)) { orders.push(o); continue; }
    const q = f * inst.ctVal; pos[o.side] = Math.max(0, +((pos[o.side] || 0) + (o.reduce ? -q : q)).toFixed(6)); volt.push({ o, q });
    const m = +(o.qty - q).toFixed(6); if (m >= inst.minSz * inst.ctVal - 1e-9) orders.push({ ...o, qty: m }); }
  // egy korábbi gyertyában teljesült, de a stratégia által még nem könyvelt töltés, amelynek a megbízása azóta más áron van: csak a méret igazodik
  const ids = new Set(d.orders.map(idOf)); for (const f of rows || []) if (f.viv && !ids.has(f.clOrdId) && !uton.has(f.clOrdId) && korok.has(String(f.tid)) && +f.fillSz > 0) { const q = +f.fillSz * inst.ctVal; pos[f.side] = Math.max(0, +((pos[f.side] || 0) + (f.ki ? -q : q)).toFixed(6)); volt.push({ o: { side: f.side, reduce: f.ki, px: "(régi ár)" }, q, id: f.clOrdId }); }
  return { d: volt.length ? { ...d, pos, orders } : d, volt, uton }; }

// a valós állapot beolvasása egy számláról
export async function readActual(ex, instId) {
  const [pos, ord, alg] = await Promise.all([ex.positions(instId), ex.pending(instId), ex.algoPending(instId)]);
  const p = { long: 0, short: 0 }; for (const x of pos) { if (x.posSide === "long") p.long += Math.abs(+x.pos); else if (x.posSide === "short") p.short += Math.abs(+x.pos); else if (+x.pos > 0) p.long += +x.pos; else p.short += -x.pos; }
  return { pos: p, orders: ord.map(o => ({ clOrdId: o.clOrdId, px: +o.px, sz: +o.sz - +(o.accFillSz || 0), posSide: o.posSide, side: o.side })),
    algos: alg.map(o => ({ algoClOrdId: o.algoClOrdId, algoId: o.algoId, px: +(o.slTriggerPx || o.triggerPx), sz: +o.sz, posSide: o.posSide, side: o.side })), raw: { pos } };
}
