// Order flow napló a roboton (Zsófi, 2026-12-10: „az order flow-nál jó lenne figyelni a jeleket is, nem csak az adatot” – „Naplózd”).
// A robot 0–24-ben fut, ezért itt is gyűjtjük, nem csak az appban (az csak nyitva tartva rögzít). Nyilvános OKX-csatornák, kulcs nélkül:
//  kötések (trades) és a könyv legjobb 5 szintje (books5). Ebből 5 perces vödrök (OHLC, vétel/eladás, footprint 1 tickes szintenként,
//  OFI), ugyanúgy, mint a js/orderflow.js-ben. Minden lezárt 5 perces vödör után a js/ofsignals.js jelei 5m / 15m / 1h idősíkon:
//  delta- és CVD-divergencia, elnyelés, kifulladás, stacked imbalance, befejezetlen aukció, kombinált jel.
// Fájlok (robot/data/):
//  of-<instId>-5m.jsonl – a lezárt vödrök (nyers adat, a későbbi méréshez és újraszámoláshoz)
//  of-jelek.jsonl       – minden jel egyszer (idősík, jel, irány, szint, az ár a jelzéskor) – ebből mérjük majd, melyik működik
// Kereskedni NEM kereskedik belőle: csak napló és kijelzés.
import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";

const BUCKET = 300000, WS_PUBLIC = "wss://ws.okx.com:8443/ws/v5/public";
const TFS = [["5m", 300], ["15m", 900], ["1h", 3600]];

export async function startOfLog({ dataDir, root, insts, log, onBdd }) {
  if (typeof WebSocket === "undefined") { log("figyelmeztetés", "order flow napló: ebben a Node-ban nincs WebSocket (Node 22+ kell) – kikapcsolva"); return null; }
  const { ofAggregate, ofSignals } = await import(pathToFileURL(path.join(root, "js/ofsignals.js")).href);
  const S = { insts, cur: new Map(), hist: new Map(), seen: new Set(), last: [], bdd: [], n: 0, lastTs: null, err: null, retry: 0 };
  const fileOf = id => path.join(dataDir, `of-${id}-5m.jsonl`), SIG_F = path.join(dataDir, "of-jelek.jsonl");
  // az előzmény (utolsó ~2 nap) visszaolvasása, hogy újraindulás után is legyen mihez mérni a jeleket
  for (const x of insts) { let h = [];
    try { h = fs.readFileSync(fileOf(x.instId), "utf8").trim().split("\n").slice(-600).map(l => JSON.parse(l)); } catch { }
    S.hist.set(x.instId, h); }
  try { for (const l of fs.readFileSync(SIG_F, "utf8").trim().split("\n").slice(-3000)) { const j = JSON.parse(l); S.seen.add(j.key); } } catch { }

  const step = id => insts.find(x => x.instId === id).step;
  function bucket(id, ts, px) { let b = S.cur.get(id); const t = Math.floor(ts / BUCKET) * BUCKET;
    if (b && b.t < t) { close(id, b); b = null; }
    if (!b) { if (px == null) return null; b = { t, o: px, h: px, l: px, c: px, buy: 0, sell: 0, n: 0, fp: {}, ofi: 0 }; S.cur.set(id, b); }
    return b.t === t ? b : null; }
  function close(id, b) {
    if (!b.n) return;                                       // kötés nélküli (csak könyv) vödör: nincs mit menteni
    const H = S.hist.get(id); H.push(b); if (H.length > 600) H.shift();
    try { fs.appendFileSync(fileOf(id), JSON.stringify(b) + "\n"); } catch (e) { S.err = "írás: " + e.message; }
    signals(id); }
  function signals(id) {
    const H = S.hist.get(id), st = step(id), px = H[H.length - 1].c;
    for (const [tf, sec] of TFS) {
      // csak lezárt idősíkú gyertya: a 15m/1h utolsó (még épülő) gyertyáját kihagyjuk
      let A = ofAggregate(H, sec, st); if (!A.length) continue;
      const endT = H[H.length - 1].t + BUCKET; if (A[A.length - 1].t + sec * 1000 > endT) A = A.slice(0, -1);
      if (A.length < 25) continue;
      const R = ofSignals(A, st), rows = [];
      for (const s of R.sig) rows.push({ k: s.k, dir: s.dir, p: s.p, i: s.i });
      for (const c of R.combo || []) rows.push({ k: c.k, dir: c.dir, p: c.p, i: c.i });
      for (const z of R.zones) rows.push({ k: "stacked imbalance", dir: z.dir, p: (z.lo + z.hi) / 2, lo: z.lo, hi: z.hi, i: z.i });
      for (const u of R.ua) rows.push({ k: "befejezetlen aukció (" + u.side + ")", dir: u.side === "csúcs" ? 1 : -1, p: u.p, i: u.i });
      for (const r of rows) { const b = A[r.i]; if (!b) continue; if (A.length - 1 - r.i > 3) continue;   // csak friss jel (a régiek már naplózva)
        const key = `${id}|${tf}|${b.t}|${r.k}|${r.dir}`; if (S.seen.has(key)) continue; S.seen.add(key);
        const e = { key, t: b.t, tf, inst: id, k: r.k, dir: r.dir, p: +(+r.p).toFixed(4), lo: r.lo, hi: r.hi, px, delta: +(b.delta || 0).toFixed(1), v: +(b.v || 0).toFixed(1), cvd: +(b.cvd || 0).toFixed(1), ofi: +(b.ofi || 0).toFixed(1), logT: Date.now() };
        try { fs.appendFileSync(SIG_F, JSON.stringify(e) + "\n"); } catch (er) { S.err = "írás: " + er.message; }
        S.last.push(e); if (S.last.length > 30) S.last.shift();
        // (2026-12-11, Zsófi: „a medvés delta divergenciát most is veheti jelecskének … írjuk még csak”) – külön lista, csak kijelzéshez
        if (e.k === "delta-div ▼" && /XPERP/.test(id)) { S.bdd.push(e); if (S.bdd.length > 20) S.bdd.shift(); if (onBdd) try { onBdd(e); } catch { } } } } }
  function connect() {
    let ws; try { ws = new WebSocket(WS_PUBLIC); } catch (e) { S.err = e.message; return; }
    ws.onopen = () => { S.retry = 0; S.err = null; ws.send(JSON.stringify({ op: "subscribe", args: insts.flatMap(x => [{ channel: "trades", instId: x.instId }, { channel: "books5", instId: x.instId }]) }));
      clearInterval(S.ping); S.ping = setInterval(() => { if (ws.readyState === 1) ws.send("ping"); }, 25000); };
    ws.onmessage = ev => { if (ev.data === "pong") return; let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.event === "error") { S.err = m.msg || m.code; return; }
      if (!m.data || !m.arg) return; const id = m.arg.instId;
      if (m.arg.channel === "books5") { for (const r of m.data) { const bids = r.bids || [], asks = r.asks || []; if (!bids.length || !asks.length) continue;
          const pb = +bids[0][0], qb = +bids[0][1], pa = +asks[0][0], qa = +asks[0][1], b = bucket(id, +r.ts || Date.now(), (pb + pa) / 2); if (!b) continue;
          const pr = S["bbo" + id]; if (pr) b.ofi += (pb >= pr.pb ? qb : 0) - (pb <= pr.pb ? pr.qb : 0) - (pa <= pr.pa ? qa : 0) + (pa >= pr.pa ? pr.qa : 0);
          S["bbo" + id] = { pb, qb, pa, qa }; } return; }
      if (m.arg.channel !== "trades") return;
      for (const r of m.data) { const ts = +r.ts, px = +r.px, sz = +r.sz, b = bucket(id, ts, px); if (!b) continue;
        if (!b.n) { b.o = b.h = b.l = px; } b.h = Math.max(b.h, px); b.l = Math.min(b.l, px); b.c = px; b.n += +(r.count || 1);
        const st = step(id), lv = (Math.round(px / st) * st).toFixed(st < 1 ? 2 : 0), f = b.fp[lv] || (b.fp[lv] = [0, 0]);
        if (r.side === "buy") { b.buy += sz; f[0] += sz; } else { b.sell += sz; f[1] += sz; }
        S.n++; S.lastTs = ts; } };
    ws.onclose = () => { clearInterval(S.ping); S.retry++; setTimeout(connect, Math.min(30000, 1000 * S.retry)); };
    ws.onerror = () => { try { ws.close(); } catch { } };
  }
  // ha egy ideig nem jön kötés, a nyitott vödör akkor is záruljon le (percenként ellenőrizve)
  setInterval(() => { for (const [id, b] of S.cur) if (b && Date.now() >= b.t + BUCKET + 15000) { S.cur.delete(id); close(id, b); } }, 60000);
  connect();
  log("indulás", `order flow napló: ${insts.map(x => x.instId).join(", ")} → ${path.join(dataDir, "of-jelek.jsonl")} (jelek 5m/15m/1h), nyers 5 perces adat is`);
  // (2026-12-21) a lezárt 5 perces vödrök a kártyás söprés-megerősítéshez (js/sb.js, u.kind = "sopres"): at(id, t) → a t-kor kezdődő vödör
  return { at: (id, t) => { const H = S.hist.get(id) || []; for (let q = H.length - 1; q >= 0; q--) { if (H[q].t === t) return H[q]; if (H[q].t < t) break; } return null; }, summary: () => ({ live: !!S.lastTs && Date.now() - S.lastTs < 120000, n: S.n, err: S.err, last: S.last.slice(-12).map(({ key, ...e }) => e), bdd: S.bdd.slice(-10).map(({ key, ...e }) => e) }) };
}
