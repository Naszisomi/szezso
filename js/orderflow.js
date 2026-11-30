// Order flow rögzítő: az OKX nyilvános kötés-csatornája (kulcs nélkül) – minden kötés ára, mennyisége és oldala
// (a kezdeményező vevő vagy eladó). Ebből 5 perces gyertyánként: vételi és eladási volumen, delta, kumulált delta (CVD),
// kötésszám és egyszerű footprint (árszintenként vétel/eladás). Csak akkor gyűjt, amikor az app nyitva van.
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
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (document.hidden) this.flush(); });
  }
  connect() {
    let ws; try { ws = new WebSocket(WS_PUBLIC); } catch { return; }
    this.ws = ws;
    ws.onopen = () => { this.retry = 0; ws.send(JSON.stringify({ op: "subscribe", args: this.insts.map(x => ({ channel: "trades", instId: x.instId })) }));
      clearInterval(this.ping); this.ping = setInterval(() => { if (ws.readyState === 1) ws.send("ping"); }, 25000); };
    ws.onmessage = ev => {
      if (ev.data === "pong") return;
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.event === "error") { const id = (m.arg && m.arg.instId) || (String(m.msg || "").match(/[A-Z]+-[\w-]+/) || [])[0]; for (const [k, s] of this.status) if (!id || k === id) s.err = m.msg || m.code; return; }
      if (!m.data || !m.arg || m.arg.channel !== "trades") return;
      for (const r of m.data) this.add(m.arg.instId, +r.ts, +r.px, +r.sz, r.side, +(r.count || 1));
    };
    ws.onclose = () => { clearInterval(this.ping); this.retry++; setTimeout(() => this.connect(), Math.min(30000, 1000 * this.retry)); };
    ws.onerror = () => { try { ws.close(); } catch {} };
  }
  add(instId, ts, px, sz, side, cnt) {
    const arr = this.bars.get(instId); if (!arr) return;
    const inst = this.insts.find(x => x.instId === instId), t = Math.floor(ts / BUCKET) * BUCKET;
    let b = arr[arr.length - 1];
    if (!b || b.t < t) { const cvd0 = b ? b.cvd : 0; b = { t, o: px, h: px, l: px, c: px, buy: 0, sell: 0, n: 0, cvd: cvd0, fp: {}, gap: !!(arr.length && arr[arr.length - 1].t < t - BUCKET) }; arr.push(b); }
    else if (b.t > t) return;                                  // késve érkező régi kötés: kihagyjuk
    b.h = Math.max(b.h, px); b.l = Math.min(b.l, px); b.c = px; b.n += cnt;
    const lv = (Math.round(px / inst.step) * inst.step).toFixed(inst.step < 1 ? 2 : 0), f = b.fp[lv] || (b.fp[lv] = [0, 0]);
    if (side === "buy") { b.buy += sz; f[0] += sz; b.cvd += sz; } else { b.sell += sz; f[1] += sz; b.cvd -= sz; }
    const s = this.status.get(instId); s.n++; s.last = ts; s.err = null; this.dirty.add(instId);
  }
  flush() { for (const id of this.dirty) saveCandles("OF:" + id, "5m", this.bars.get(id)); this.dirty.clear(); }
  // összefoglaló a kijelzéshez
  summary() {
    return this.insts.map(x => { const a = this.bars.get(x.instId) || [], s = this.status.get(x.instId) || {}, b = a[a.length - 1];
      return { instId: x.instId, bars: a.length, since: a.length ? a[0].t : null, live: s.last && Date.now() - s.last < 120000, err: s.err, n: s.n, delta: b ? b.buy - b.sell : null, cvd: b ? b.cvd : null }; });
  }
  export() { this.flush(); return Object.fromEntries(this.insts.map(x => [x.instId, this.bars.get(x.instId) || []])); }
}
