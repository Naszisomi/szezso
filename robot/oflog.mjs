// Order flow napló a roboton (Zsófi, 2026-12-10: „az order flow-nál jó lenne figyelni a jeleket is, nem csak az adatot” – „Naplózd”).
// A robot 0–24-ben fut, ezért itt is gyűjtjük, nem csak az appban (az csak nyitva tartva rögzít). Nyilvános OKX-csatornák, kulcs nélkül:
//  kötések (trades) és a könyv legjobb 5 szintje (books5). Ebből 5 perces vödrök (OHLC, vétel/eladás, footprint 1 tickes szintenként,
//  OFI), ugyanúgy, mint a js/orderflow.js-ben. Minden lezárt 5 perces vödör után a js/ofsignals.js jelei 5m / 15m / 1h idősíkon:
//  delta- és CVD-divergencia, elnyelés, kifulladás, stacked imbalance, befejezetlen aukció, kombinált jel.
// Fájlok (robot/data/):
//  of-<instId>-5m.jsonl – a lezárt vödrök (nyers adat, a későbbi méréshez és újraszámoláshoz)
//  of-jelek.jsonl       – minden jel egyszer (idősík, jel, irány, szint, az ár a jelzéskor) – ebből mérjük majd, melyik működik
// (2026-12-24 10:50, Zsófi: „Igen, csináld most.”) SPOT és OI: az x.raw termék (HYPE-USDT spot) csak nyers 5 perces vétel / eladás napló – nincs belőle jel,
//  könyv, és a méret HYPE-ban van (nem szerződésben); a határidős termékek vödrében oi = a nyitott állomány (HYPE) a gyertya végén, oi0 = az elején.
//  Külön feliratkozás-üzenetben, így ha a tőzsde visszautasítja, a meglévő order flow akkor is megy tovább.
// Kereskedni NEM kereskedik belőle: csak napló és kijelzés.
import fs from "fs";
import path from "path";
import { pathToFileURL } from "url";

const BUCKET = 300000, WS_PUBLIC = "wss://ws.okx.com:8443/ws/v5/public";
const TFS = [["5m", 300], ["15m", 900], ["1h", 3600]];

export async function startOfLog({ dataDir, root, insts, log, onBdd }) {
  if (typeof WebSocket === "undefined") { log("figyelmeztetés", "order flow napló: ebben a Node-ban nincs WebSocket (Node 22+ kell) – kikapcsolva"); return null; }
  const { ofAggregate, ofSignals } = await import(pathToFileURL(path.join(root, "js/ofsignals.js")).href);
  const S = { insts, cur: new Map(), hist: new Map(), all: new Map(), seen: new Set(), last: [], bdd: [], n: 0, lastTs: null, err: null, retry: 0 };
  const fileOf = id => path.join(dataDir, `of-${id}-5m.jsonl`), SIG_F = path.join(dataDir, "of-jelek.jsonl");
  // az előzmény (utolsó ~2 nap) visszaolvasása, hogy újraindulás után is legyen mihez mérni a jeleket
  for (const x of insts) { let h = [];
    // (2026-12-24 javítás) a söprés utáni és a hegy-kör az order flow-ból dönt, és a stratégia minden ciklusban elölről számol: 600 vödörrel (50 óra) a kör
    //  ~38–50 óra után „eltűnt” volna, és a robot lezárja. Ezért a teljes naplófájl vétel / eladás adata megmarad (at), nem csak az utolsó 600 vödör.
    const M = new Map(); let L = []; try { L = fs.readFileSync(fileOf(x.instId), "utf8").trim().split("\n"); } catch { }
    for (const l of L) { try { const o = JSON.parse(l); if (o && o.t && !M.has(o.t)) M.set(o.t, { t: o.t, buy: o.buy, sell: o.sell }); } catch { } }
    for (const l of L.slice(-600)) try { h.push(JSON.parse(l)); } catch { }
    S.all.set(x.instId, M); S.hist.set(x.instId, h); }
  try { for (const l of fs.readFileSync(SIG_F, "utf8").trim().split("\n").slice(-3000)) { const j = JSON.parse(l); S.seen.add(j.key); } } catch { }

  const step = id => insts.find(x => x.instId === id).step;
  function bucket(id, ts, px) { let b = S.cur.get(id); const t = Math.floor(ts / BUCKET) * BUCKET;
    if (b && b.t < t) { close(id, b); b = null; }
    if (!b) { if (px == null) return null; b = { t, o: px, h: px, l: px, c: px, buy: 0, sell: 0, n: 0, fp: {}, ofi: 0 }; S.cur.set(id, b); }
    return b.t === t ? b : null; }
  function close(id, b) {
    if (!b.n) return;                                       // kötés nélküli (csak könyv) vödör: nincs mit menteni
    const H = S.hist.get(id); H.push(b); if (H.length > 600) H.shift(); const M = S.all.get(id); if (M && !M.has(b.t)) M.set(b.t, { t: b.t, buy: b.buy, sell: b.sell });
    try { fs.appendFileSync(fileOf(id), JSON.stringify(b) + "\n"); } catch (e) { S.err = "írás: " + e.message; }
    if (!insts.find(x => x.instId === id).raw) signals(id); }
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
        // (2026-12-29 22:20) a NAGY piac (HYPE-USDT-SWAP) jelei látszanak: az X-Perp deltája alig mozog együtt vele (0,12); a naplóba mindkettő bekerül
        // (2026-12-11, Zsófi: „a medvés delta divergenciát most is veheti jelecskének … írjuk még csak”) – külön lista, csak kijelzéshez
        if (e.k === "delta-div ▼" && id === "HYPE-USDT-SWAP") { S.bdd.push(e); if (S.bdd.length > 20) S.bdd.shift(); if (onBdd) try { onBdd(e); } catch { }
        else if (e.k === "delta-div ▲" && id === "HYPE-USDT-SWAP" && onBdd) try { onBdd(e); } catch { } } } } }
  function connect() {
    let ws; try { ws = new WebSocket(WS_PUBLIC); } catch (e) { S.err = e.message; return; }
    ws.onopen = () => { S.retry = 0; S.err = null; ws.send(JSON.stringify({ op: "subscribe", args: insts.filter(x => !x.raw).flatMap(x => [{ channel: "trades", instId: x.instId }, { channel: "books5", instId: x.instId }]) }));
      for (const x of insts) try { ws.send(JSON.stringify({ op: "subscribe", args: [{ channel: x.raw ? "trades" : "open-interest", instId: x.instId }] })); } catch { }
      clearInterval(S.ping); S.ping = setInterval(() => { if (ws.readyState === 1) ws.send("ping"); }, 25000); };
    ws.onmessage = ev => { if (ev.data === "pong") return; let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.event === "error") { S.err = m.msg || m.code; return; }
      if (!m.data || !m.arg) return; const id = m.arg.instId;
      if (m.arg.channel === "books5") { for (const r of m.data) { const bids = r.bids || [], asks = r.asks || []; if (!bids.length || !asks.length) continue;
          const pb = +bids[0][0], qb = +bids[0][1], pa = +asks[0][0], qa = +asks[0][1], b = bucket(id, +r.ts || Date.now(), (pb + pa) / 2); if (!b) continue;
          const pr = S["bbo" + id]; if (pr) b.ofi += (pb >= pr.pb ? qb : 0) - (pb <= pr.pb ? pr.qb : 0) - (pa <= pr.pa ? qa : 0) + (pa >= pr.pa ? pr.qa : 0);
          S["bbo" + id] = { pb, qb, pa, qa }; } return; }
      if (m.arg.channel === "open-interest") { const b = S.cur.get(id), d = m.data[m.data.length - 1], v = +d.oiCcy, ts = +d.ts; if (b && v > 0 && ts >= b.t && ts < b.t + BUCKET) { if (b.oi0 == null) b.oi0 = v; b.oi = v; } return; }
      if (m.arg.channel !== "trades") return;
      for (const r of m.data) { const ts = +r.ts, px = +r.px, sz = +r.sz, b = bucket(id, ts, px); if (!b) continue;
        if (!b.n) { b.o = b.h = b.l = px; } b.h = Math.max(b.h, px); b.l = Math.min(b.l, px); b.c = px; b.n += +(r.count || 1);
        const st = step(id), lv = (Math.round(px / st) * st).toFixed(st < 1 ? 2 : 0), f = b.fp[lv] || (b.fp[lv] = [0, 0]);
        if (r.side === "buy") { b.buy += sz; f[0] += sz; } else { b.sell += sz; f[1] += sz; }
        if (!insts.find(x => x.instId === id).raw) { S.n++; S.lastTs = ts; } } };   // az „él” jelzést csak a határidős adat adja
    ws.onclose = () => { clearInterval(S.ping); S.retry++; setTimeout(connect, Math.min(30000, 1000 * S.retry)); };
    ws.onerror = () => { try { ws.close(); } catch { } };
  }
  // ha egy ideig nem jön kötés, a nyitott vödör akkor is záruljon le (percenként ellenőrizve)
  setInterval(() => { for (const [id, b] of S.cur) if (b && Date.now() >= b.t + BUCKET + 15000) { S.cur.delete(id); close(id, b); } }, 60000);
  connect();
  // (2026-12-21 13:52–13:53, Zsófi: „nem csak a divergenciára utalok, hanem bizonyos nagyobb megbízásokra is. Ugyanis az ár azokat a helyeket keresi meg.” – „Igen.”)
  //  MÉLY KÖNYV NAPLÓ: percenként a nyilvános OKX-könyv (books-full, legfeljebb 5000 szint; ha az nem megy, books 400 szint), kulcs nélkül.
  //  Nem a teljes könyvet mentjük, hanem 0,05 $-os sávokba összegezve: a FALAKAT (a sáv mérete ≥ 5 × az oldal sávmediánja, oldalanként a 12 legnagyobb),
  //  a lefedett ártartományt és a mélységet ±1 / ±2 / ±5 %-on belül. Fájl: robot/data/konyv/konyv-<instId>-<nap>.jsonl (UTC-nap) – ebből mérjük majd,
  //  hogy az ár odamegy-e a falakhoz, és az inverzét (visszafordul-e előttük), illetve hogy a falat elhúzzák-e, mielőtt odaér. Kereskedni NEM kereskedik belőle.
  const KDIR = path.join(dataDir, "konyv"); try { fs.mkdirSync(KDIR, { recursive: true }); } catch { }
  S.book = { n: 0, err: null, last: null };
  async function bookOnce(id) {
    let j = null;
    for (const u of [`https://www.okx.com/api/v5/market/books-full?instId=${id}&sz=5000`, `https://www.okx.com/api/v5/market/books?instId=${id}&sz=400`]) {
      try { const r = await fetch(u, { signal: AbortSignal.timeout(15000) }); const x = await r.json(); if (x && x.code === "0" && x.data && x.data[0] && (x.data[0].bids || []).length) { j = x.data[0]; break; } } catch (e) { S.book.err = e.message; } }
    if (!j) return;
    const bids = j.bids.map(r => [+r[0], +r[1]]), asks = j.asks.map(r => [+r[0], +r[1]]); if (!bids.length || !asks.length) return;
    const mid = (bids[0][0] + asks[0][0]) / 2, BIN = 0.05;
    const side = (L, dir) => { const m = new Map(); for (const [p, q] of L) { const k = (dir > 0 ? Math.floor(p / BIN) : Math.ceil(p / BIN)) * BIN; m.set(k, (m.get(k) || 0) + q); }
      const A = [...m.entries()], v = A.map(x => x[1]).sort((a, b) => a - b), med = v.length ? v[v.length >> 1] : 0;
      const walls = A.filter(x => med > 0 && x[1] >= 5 * med).sort((a, b) => b[1] - a[1]).slice(0, 12).map(x => [+x[0].toFixed(2), +x[1].toFixed(1)]);
      const dep = f => +L.filter(([p]) => Math.abs(p / mid - 1) <= f).reduce((a, x) => a + x[1], 0).toFixed(1);
      return { walls, med: +med.toFixed(1), d1: dep(0.01), d2: dep(0.02), d5: dep(0.05), ext: L[L.length - 1][0] }; };
    const t = +j.ts || Date.now(), e = { t, inst: id, mid: +mid.toFixed(4), bb: bids[0][0], ba: asks[0][0], nb: bids.length, na: asks.length, b: side(bids, 1), a: side(asks, -1) };
    try { fs.appendFileSync(path.join(KDIR, `konyv-${id}-${new Date(t).toISOString().slice(0, 10)}.jsonl`), JSON.stringify(e) + "\n"); S.book.n++; S.book.last = t; S.book.err = null; } catch (er) { S.book.err = "írás: " + er.message; } }
  setInterval(async () => { for (const x of insts) { if (x.raw) continue; try { await bookOnce(x.instId); } catch (e) { S.book.err = e.message; } } }, 60000);
  log("indulás", `order flow napló: ${insts.map(x => x.instId).join(", ")} → ${path.join(dataDir, "of-jelek.jsonl")} (jelek 5m/15m/1h), nyers 5 perces adat is`);
  // (2026-12-21) a lezárt 5 perces vödrök a kártyás söprés-megerősítéshez (js/sb.js, u.kind = "sopres"): at(id, t) → a t-kor kezdődő vödör
  // hist: a jelzésekhez – a most letelt, de még le nem zárt (új kötésre váró) vödör is benne van
  return { hist: id => { const H = S.hist.get(id) || [], c = S.cur.get(id); return c && c.n && c.t + BUCKET <= Date.now() ? [...H, c] : H; }, mind: id => S.all.get(id) || new Map(), at: (id, t) => { const M = S.all.get(id); return M && M.get(t) || null; }, summary: () => ({ live: !!S.lastTs && Date.now() - S.lastTs < 120000, n: S.n, err: S.err, book: S.book, last: S.last.slice(-12).map(({ key, ...e }) => e), bdd: S.bdd.slice(-10).map(({ key, ...e }) => e) }) };
}
