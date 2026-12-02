// Order flow rögzítő: az OKX nyilvános kötés-csatornája (kulcs nélkül) – minden kötés ára, mennyisége és oldala
// (a kezdeményező vevő vagy eladó). Ebből 5 perces gyertyánként: vételi és eladási volumen, delta, kumulált delta (CVD),
// kötésszám és egyszerű footprint (árszintenként vétel/eladás). Csak akkor gyűjt, amikor az app nyitva van.
// v2: a könyv legjobb 5 szintje is (books5): ebből 5 percenként OFI (Cont–Kukanov–Stoikov order flow imbalance a legjobb
// vételi/eladási ajánlaton), átlagos spread, átlagos mélység (bid/ask, 5 szint) és a legnagyobb fal (ár, méret) mindkét oldalon.
// v3 (2026-12-02): a mély könyv is (books, 400 szint oldalanként, 100 ms-os változásokkal, nyilvános, kulcs nélkül): a helyi
// könyvből percenként a legnagyobb falak (5 tickes sávokba összevonva, ±10 %-on belül, oldalanként 5) és a mélység ±1 / 3 / 10 %-on,
// a vödör `dw` listájába (percenként egy minta) – ebből mérhető, hogy a falak tartották-e az árat, vagy eltűntek előtte.
// Tárolás a tableten/laptopon (IndexedDB, „OF:<instId>” kulcson, legfeljebb ~100 nap 5 perces gyertya), export a Papír fülön.
import { loadCandles, saveCandles } from "./store.js";

const WS_PUBLIC = "wss://ws.okx.com:8443/ws/v5/public";
const BUCKET = 300000;

export class FlowRecorder {
  // insts: [{ instId, step }] – step: a footprint árszint-lépése (HYPE 0,01 $, BTC 10 $)
  constructor(insts) {
    this.insts = insts; this.bars = new Map(); this.status = new Map(); this.retry = 0; this.dirty = new Set();
    this.ready = Promise.all(insts.map(async x => { this.bars.set(x.instId, await loadCandles("OF:" + x.instId, "5m")); this.status.set(x.instId, { n: 0, last: null, err: null }); }));
    this.ready.then(() => this.connect());
    setInterval(() => this.flush(), 30000);
    // v4 (2026-12-02): a 400 szint HYPE-on csak kb. ±0,4 %-ot fed le – percenként a teljes könyv (books-full, 5000 szint, REST,
    // nyilvános) és a nyitott kamat (public/open-interest) is, a HYPE termékekre; a teljes könyv falai a vödör `dwF` listájába,
    // az OI a vödör `oi` mezőjébe kerül (így az OI-nak is lesz saját előzménye – az OKX rubik OI-előzménye a böngészőből nem érhető el)
    this.ready.then(() => { this.pollFull(); setInterval(() => this.pollFull(), 60000); });
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (document.hidden) this.flush(); });
  }
  connect() {
    let ws; try { ws = new WebSocket(WS_PUBLIC); } catch { return; }
    this.ws = ws;
    ws.onopen = () => { this.retry = 0; ws.send(JSON.stringify({ op: "subscribe", args: this.insts.flatMap(x => [{ channel: "trades", instId: x.instId }, { channel: "books5", instId: x.instId }, { channel: "books", instId: x.instId }]) }));
      this.deep = new Map();
      clearInterval(this.ping); this.ping = setInterval(() => { if (ws.readyState === 1) ws.send("ping"); }, 25000); };
    ws.onmessage = ev => {
      if (ev.data === "pong") return;
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.event === "error" && /books(?!5)/.test(String(m.msg || "") + JSON.stringify(m.arg || {}))) { this.deepErr = m.msg || m.code; return; }
      if (m.event === "error") { const id = (m.arg && m.arg.instId) || (String(m.msg || "").match(/[A-Z]+-[\w-]+/) || [])[0]; for (const [k, s] of this.status) if (!id || k === id) s.err = m.msg || m.code; return; }
      if (m.data && m.arg && m.arg.channel === "books5") { for (const r of m.data) this.book(m.arg.instId, r); return; }
      if (m.data && m.arg && m.arg.channel === "books") { for (const r of m.data) this.deepBook(m.arg.instId, r, m.action); return; }
      if (!m.data || !m.arg || m.arg.channel !== "trades") return;
      for (const r of m.data) this.add(m.arg.instId, +r.ts, +r.px, +r.sz, r.side, +(r.count || 1));
    };
    ws.onclose = () => { clearInterval(this.ping); this.retry++; setTimeout(() => this.connect(), Math.min(30000, 1000 * this.retry)); };
    ws.onerror = () => { try { ws.close(); } catch {} };
  }
  add(instId, ts, px, sz, side, cnt) {
    const inst = this.insts.find(x => x.instId === instId), b = this.bucket(instId, ts, px);
    if (!b) return;                                            // késve érkező régi kötés: kihagyjuk
    if (!b.n) { b.o = b.h = b.l = px; }                        // a könyv nyitotta a vödröt: az OHLC a kötésekből jön
    b.h = Math.max(b.h, px); b.l = Math.min(b.l, px); b.c = px; b.n += cnt;
    const lv = (Math.round(px / inst.step) * inst.step).toFixed(inst.step < 1 ? 2 : 0), f = b.fp[lv] || (b.fp[lv] = [0, 0]);
    if (side === "buy") { b.buy += sz; f[0] += sz; b.cvd += sz; } else { b.sell += sz; f[1] += sz; b.cvd -= sz; }
    const s = this.status.get(instId); s.n++; s.last = ts; s.err = null; this.dirty.add(instId);
  }
  // a gyertya (5 perces vödör) előkészítése – a kötések és a könyv is ide ír
  bucket(instId, ts, px) {
    const arr = this.bars.get(instId); if (!arr) return null;
    const t = Math.floor(ts / BUCKET) * BUCKET; let b = arr[arr.length - 1];
    if (!b || b.t < t) { if (px == null) return null; const cvd0 = b ? b.cvd : 0; b = { t, o: px, h: px, l: px, c: px, buy: 0, sell: 0, n: 0, cvd: cvd0, fp: {}, gap: !!(arr.length && arr[arr.length - 1].t < t - BUCKET) }; arr.push(b); }
    else if (b.t > t) return null;
    return b;
  }
  // books5: [[ár, méret, …], …] a bids és asks listában; az OFI a legjobb szintek változásából
  book(instId, r) {
    const bids = r.bids || [], asks = r.asks || []; if (!bids.length || !asks.length) return;
    const pb = +bids[0][0], qb = +bids[0][1], pa = +asks[0][0], qa = +asks[0][1], ts = +r.ts || Date.now();
    const b = this.bucket(instId, ts, (pb + pa) / 2); if (!b) return;
    const st = this.status.get(instId), prev = st.bbo;
    if (prev) {
      const e = (pb >= prev.pb ? qb : 0) - (pb <= prev.pb ? prev.qb : 0) - (pa <= prev.pa ? qa : 0) + (pa >= prev.pa ? prev.qa : 0);
      b.ofi = (b.ofi || 0) + e;
    }
    st.bbo = { pb, qb, pa, qa };
    const dB = bids.reduce((x, y) => x + +y[1], 0), dA = asks.reduce((x, y) => x + +y[1], 0);
    b.bk = (b.bk || 0) + 1; b.spr = (b.spr || 0) + (pa - pb); b.dB = (b.dB || 0) + dB; b.dA = (b.dA || 0) + dA;
    for (const [lst, key] of [[bids, "wB"], [asks, "wA"]]) for (const y of lst) if (!b[key] || +y[1] > b[key][1]) b[key] = [+y[0], +y[1]];
    this.dirty.add(instId);
  }
  // mély könyv: snapshot után a változások (méret 0 = a szint törlődik)
  deepBook(instId, r, action) {
    if (!this.deep) this.deep = new Map();
    let k = this.deep.get(instId);
    if (!k || action === "snapshot") { k = { bids: new Map(), asks: new Map(), lastS: 0 }; this.deep.set(instId, k); }
    for (const [lst, m] of [[r.bids || [], k.bids], [r.asks || [], k.asks]]) for (const y of lst) { const p = +y[0], q = +y[1]; if (q > 0) m.set(p, q); else m.delete(p); }
    k.ts = +r.ts || Date.now();
    if (k.ts - k.lastS >= 60000) { k.lastS = k.ts; const w = this.wallsOf(this.insts.find(x => x.instId === instId), k); if (w) { const b = this.bucket(instId, k.ts, w.mid); if (b) { (b.dw = b.dw || []).push(w); this.dirty.add(instId); } } }
  }
  // a mostani mély könyv összefoglalója: falak (5 tickes sávok, ±10 %, oldalanként 5 legnagyobb), mélység ±1 / 3 / 10 %
  walls(instId) {
    const f = this.full && this.full.get(instId); if (f && Date.now() - f.t < 180000) return f;   // ha van friss teljes könyv, az a pontosabb
    const k = this.deep && this.deep.get(instId), inst = this.insts.find(x => x.instId === instId); return k ? this.wallsOf(inst, k) : null;
  }
  wallsOf(inst, k) {
    if (!k || !k.bids.size || !k.asks.size) return null;
    let bb = -Infinity, ba = Infinity; for (const p of k.bids.keys()) if (p > bb) bb = p; for (const p of k.asks.keys()) if (p < ba) ba = p;
    const mid = (bb + ba) / 2, bin = inst.step * 5, r2 = x => +x.toFixed(inst.step < 1 ? 2 : 0);
    const side = (m, sgn) => { const bins = new Map(), dep = [0, 0, 0];
      for (const [p, q] of m) { const dist = sgn * (mid - p) / mid; if (dist < 0 || dist > 0.1) continue; const kk = Math.floor(p / bin) * bin; bins.set(kk, (bins.get(kk) || 0) + q);
        if (dist <= 0.01) dep[0] += q; if (dist <= 0.03) dep[1] += q; dep[2] += q; }
      return { top: [...bins].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([p, q]) => [r2(p), Math.round(q)]), dep: dep.map(Math.round) }; };
    const B = side(k.bids, 1), A = side(k.asks, -1);
    return { t: k.ts, mid: r2(mid), B: B.top, A: A.top, dB: B.dep, dA: A.dep, nB: k.bids.size, nA: k.asks.size };
  }
  async pollFull() {
    if (typeof fetch === "undefined" || (typeof document !== "undefined" && document.hidden)) return;
    for (const x of this.insts.filter(i => i.instId.startsWith("HYPE"))) {
      try {
        const r = await fetch(`https://www.okx.com/api/v5/market/books-full?instId=${encodeURIComponent(x.instId)}&sz=5000`), j = await r.json();
        const d = j && j.data && j.data[0]; if (!d) { this.fullErr = (j && j.msg) || "üres válasz"; continue; }
        const k = { bids: new Map(d.bids.map(y => [+y[0], +y[1]])), asks: new Map(d.asks.map(y => [+y[0], +y[1]])), ts: +d.ts || Date.now() };
        const w = this.wallsOf(x, k); if (w) { w.full = true; const b = this.bucket(x.instId, k.ts, w.mid); if (b) { (b.dwF = b.dwF || []).push(w); this.dirty.add(x.instId); } (this.full = this.full || new Map()).set(x.instId, w); }
        this.fullErr = null;
      } catch (e) { this.fullErr = String(e.message || e); }
      try {
        const r = await fetch(`https://www.okx.com/api/v5/public/open-interest?instId=${encodeURIComponent(x.instId)}`), j = await r.json(), d = j && j.data && j.data[0];
        if (d) { const st = this.status.get(x.instId), b = st && st.bbo ? this.bucket(x.instId, +d.ts || Date.now(), (st.bbo.pb + st.bbo.pa) / 2) : null;
          if (b) { b.oi = [+d.oi, +d.oiCcy, d.oiUsd != null ? +d.oiUsd : null]; this.dirty.add(x.instId); } this.oiErr = null; }
      } catch (e) { this.oiErr = String(e.message || e); }
    }
  }
  flush() { for (const id of this.dirty) saveCandles("OF:" + id, "5m", this.bars.get(id)); this.dirty.clear(); }
  // összefoglaló a kijelzéshez
  summary() {
    return this.insts.map(x => { const a = this.bars.get(x.instId) || [], s = this.status.get(x.instId) || {}, b = a[a.length - 1];
      return { instId: x.instId, bars: a.length, since: a.length ? a[0].t : null, live: s.last && Date.now() - s.last < 120000, err: s.err, n: s.n, delta: b ? b.buy - b.sell : null, cvd: b ? b.cvd : null }; });
  }
  export() { this.flush(); return Object.fromEntries(this.insts.map(x => [x.instId, this.bars.get(x.instId) || []])); }
}
