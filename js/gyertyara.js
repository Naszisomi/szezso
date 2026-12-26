// A rajzok pontjai a KÉPERNYŐN annak a gyertyának a közepére kerülnek, amelyikben vannak – minden idősíkon, ahogy a TradingView is teszi
//  (Zsófi, 2026-12-26 00:57: „Ugyanúgy elcsúszik a vonal.”). A tárolt pont a kanóc valódi, 5 perces idején van; nagyobb idősíkon viszont a gyertya a
//  NYITÓ idejénél áll, ezért a vonal a kanóc mellől indult (pl. a 23:15-ös csúcs 1h-n a 23:00-s gyertya mellett).
//  Csak megjelenítés: a tárolt rajz, a robotoknak küldött rajz és minden számítás változatlan. Az árhoz nem nyúl.
//  Csak a gyertyán ülő pontokra hat (5 percre kerek idő, és az ár a gyertya alja és teteje között van); a szabadon vagy a jövőbe húzott végek maradnak.
export function gyertyaIdo(t, bars, sec, p = null) {
  const l = bars.length - 1, ms = sec * 1000, be = b => p == null || (p >= b.l * 0.99999 && p <= b.h * 1.00001) ? b.t : t; if (t % 300000) return t;
  if (t < bars[0].t) return ms <= 86400000 ? Math.floor(t / ms) * ms : t;
  if (t >= bars[l].t) return t < bars[l].t + ms ? be(bars[l]) : t;
  let lo = 0, hi = l; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (bars[m].t <= t) lo = m; else hi = m; }
  return ms <= 86400000 && t >= bars[lo].t + ms ? t : be(bars[lo]);   // adatlyukban nincs gyertyája
}
export function lathato(d, bars, sec) {
  const P = d.pts; if (!P || !P.length || !bars || !bars.length || !(sec > 0) || d.type === "brush" || d.type === "hline") return P;
  const Q = P.map(q => ({ ...q, t: gyertyaIdo(q.t, bars, sec, q.p) }));
  // ha két egymás utáni pont egy gyertyába esne (függőlegessé válna) vagy helyet cserélne, az a kettő a valódi idején marad
  for (let v = true; v;) { v = false; for (let i = 1; i < P.length; i++) if (P[i].t !== P[i - 1].t && (P[i].t - P[i - 1].t) * (Q[i].t - Q[i - 1].t) <= 0) { Q[i].t = P[i].t; Q[i - 1].t = P[i - 1].t; v = true; } }
  if (d.type === "channel" && P.length > 2 && P[0].t !== P[1].t) { const e = (a, b, t) => a.p + (b.p - a.p) * (t - a.t) / (b.t - a.t); Q[2].p = e(Q[0], Q[1], Q[2].t) + P[2].p - e(P[0], P[1], P[2].t); }   // a csatorna szélessége nem változik
  return Q;
}
