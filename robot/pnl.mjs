// Eredmény-összesítő a robotnak (2026-12-05, Zsófi kérése): mekkora pozíció van bent, mennyi a lebegő, a realizált plusz/mínusz,
//  a díj és a finanszírozás – NEM visszaszámolva, hanem az OKX saját adataiból:
//   • nyitott pozíció: /api/v5/account/positions (avgPx, markPx, upl, realizedPnl = a pozíció eddig realizált része díjjal és
//     finanszírozással együtt, fee, fundingFee, liqPx)
//   • lezárt pozíciók: /api/v5/account/positions-history (realizedPnl, pnl, fee, fundingFee, openAvgPx, closeAvgPx, closeTotalPos)
//  A Papír fül „Robot – eredmény” része és a Robot fül ebből mutat. Csak kijelzés: a kereskedést nem befolyásolja.

const num = x => { const v = +x; return Number.isFinite(v) ? v : 0; };

// a magyar idő szerinti mai nap kezdete (ms) – a „ma zárt” összeghez
export function dayStartBudapest(now = Date.now()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Budapest", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(now)).map(x => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second), off = asUtc - Math.floor(now / 1000) * 1000;
  return Date.UTC(+p.year, +p.month - 1, +p.day) - off;
}

// pos: az OKX positions válasza (egy termékre), hist: a positions-history sorai, ctVal: 1 kontraktus hány HYPE,
// since: ettől számít a „realizált az indulás óta”, eq0/eq: tőke az indulásnál / most, flowsNet: be- és kifizetés azóta (+ = be)
export function pnlSummary({ pos = [], hist = [], ctVal, price = null, since = 0, now = Date.now(), eq = null, eq0 = null, flowsNet = 0, orders = [] }) {
  const open = [];
  for (const p of pos) {
    const c = Math.abs(num(p.pos)); if (!(c > 0)) continue;
    const side = p.posSide === "short" || (p.posSide === "net" && num(p.pos) < 0) ? "short" : "long", dir = side === "long" ? 1 : -1;
    const avg = num(p.avgPx), mark = num(p.markPx) || num(price), hype = c * ctVal;
    open.push({ posId: p.posId, side, contracts: c, hype, avgPx: avg, markPx: mark, value: hype * mark,
      upl: num(p.upl), movePct: avg > 0 && mark > 0 ? dir * (mark - avg) / avg * 100 : null,
      realized: num(p.realizedPnl), fee: num(p.fee), funding: num(p.fundingFee), liqPx: num(p.liqPx) || null, opened: num(p.cTime) || null });
  }
  // lezárt pozíciók: pozíciónként (posId) a legutolsó sor; ami még nyitva van, azt a nyitott pozíció realizált része már tartalmazza
  const openIds = new Set(open.map(o => o.posId)), last = new Map();
  for (const h of hist) { const t = num(h.uTime); if (t < since || openIds.has(h.posId)) continue; const k = `${h.posId || h.posSide}|${h.cTime}`;   // JAVÍTVA 2026-12-11: az OKX az oldalankénti posId-t újrahasználja – egy posId több lezárt kört is jelent, a nyitás ideje (cTime) választja szét őket
    if (!last.has(k) || num(last.get(k).uTime) < t) last.set(k, h); }
  const today = dayStartBudapest(now);
  const closed = [...last.values()].sort((a, b) => num(b.uTime) - num(a.uTime)).map(h => ({ t: num(h.uTime), side: h.posSide === "short" || h.direction === "short" ? "short" : "long",
    hype: num(h.closeTotalPos) * ctVal, openPx: num(h.openAvgPx), closePx: num(h.closeAvgPx), pnl: num(h.pnl), fee: num(h.fee), funding: num(h.fundingFee),
    realized: num(h.realizedPnl), liq: h.type === "3" || h.type === "4" }));
  const sum = (A, f) => A.reduce((s, x) => s + f(x), 0);
  const realOpen = sum(open, o => o.realized), realClosed = sum(closed, c => c.realized);
  const wins = closed.filter(c => c.realized > 0), losses = closed.filter(c => c.realized < 0);
  return {
    t: now, since, open, orders,
    upl: sum(open, o => o.upl), value: sum(open, o => o.value),
    realized: realOpen + realClosed,                         // az indulás óta, díjjal és finanszírozással együtt (nettó)
    realizedPlus: sum(wins, c => c.realized) + Math.max(0, realOpen), realizedMinus: sum(losses, c => c.realized) + Math.min(0, realOpen),
    fee: sum(open, o => o.fee) + sum(closed, c => c.fee), funding: sum(open, o => o.funding) + sum(closed, c => c.funding),
    today: { realized: sum(closed.filter(c => c.t >= today), c => c.realized), n: closed.filter(c => c.t >= today).length },
    closedN: closed.length, wins: wins.length, losses: losses.length, closed: closed.slice(0, 10),
    eq, eq0, flowsNet, change: eq != null && eq0 != null ? eq - eq0 - flowsNet : null,
  };
}
