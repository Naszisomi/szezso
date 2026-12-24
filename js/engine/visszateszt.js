// VISSZATESZT – a letört vonal visszatesztje és elutasítása 15 percen (Zsófi, 2026-12-24 14:13: „Közben az ár megmutatta a reteszttel, hogy melyik forma helyes.” ·
//  14:14: „jó metódus a formák hangsúlyozásánál” · 14:40: „Építsd be.”). Önmagában nem jel (2 év: 52 %), a harmonikus formával egy irányban igen (56–57 %; 158 kör, 70 % nyerő).
//  1) vonal két fordulóponton (3-3 gyertya): emelkedő vagy eső támasz az aljakon, ellenállás a csúcsokon; a két pont közt egy zárás sem ment át rajta;
//  2) törés: 15 perces zárás a vonalon túl (0,1 ATR); 3) az ár legalább 0,5 ATR-re eltávolodik; 4) visszatér a vonalhoz (0,1 ATR-en belül), és a törés oldalán zár: elutasítás.
//  (v5.26, Zsófi 2026-12-24 15:05: „Amikor csak egyszer halad át egy trendvonalon az ár, az nem veszti érvényét, csak akkor, ha visszafelé törzzsel töri át az ár.”) a letört vonal
//  MINDEN visszatesztje számít (a kanóc hossza nem), amíg egy gyertya törzzsel vissza nem zár rajta – onnan a vonal érvénytelen. 2 év, formával: 206 kör, 72 % nyerő, +1 186 $
//  (eddig csak az első visszateszt: 158 kör, +792 $); a 2. és további visszatesztek 79 %. Csak lezárt gyertyákból számol, jövőbeli adat nélkül.
export const VT = { len: 3, elozo: 4, max: 200, tor: 0.1, tav: 0.5, erint: 0.1, ora: 4 };
export function vtMost(b15, P = VT) {   // az utolsó lezárt gyertyán elutasított vonalak: [{ dir, p (a vonal értéke most), t1, p1, t2, p2, tT }]
  const B = b15.filter(b => b.done !== false).slice(-1400), n = B.length, out = []; if (n < 60) return out;
  const A = []; let a = null; for (let i = 0; i < n; i++) { const b = B[i], p = i ? B[i - 1].c : b.c, tr = Math.max(b.h, p) - Math.min(b.l, p); a = a == null ? tr : (a * 13 + tr) / 14; A.push(a); }
  const z = n - 1;
  for (const s of [1, -1]) { const lo = i => s > 0 ? B[i].l : -B[i].h, hi = i => s > 0 ? B[i].h : -B[i].l, c = i => s * B[i].c, F = [];
    for (let i = P.len; i < n - P.len; i++) { let ok = true; for (let k = 1; k <= P.len && ok; k++) if (lo(i - k) <= lo(i) || lo(i + k) < lo(i)) ok = false; if (ok) F.push(i); }
    for (let q = 1; q < F.length; q++) for (let r = Math.max(0, q - P.elozo); r < q; r++) { const i = F[r], j = F[q], sp = j - i; if (sp < 2 * P.len || sp > P.max || z > j + P.len + 2 * sp + Math.max(12, 2 * sp)) continue;
      const L = k => lo(i) + (lo(j) - lo(i)) / sp * (k - i); if (hi(z) < L(z) - P.erint * A[z] || c(z) > L(z)) continue;   // gyors szűrés: az utolsó gyertya elutasít-e
      let k = i, ok = true; for (; k <= j + P.len; k++) if (c(k) < L(k) - P.tor * A[k]) { ok = false; break; } if (!ok) continue;
      let br = -1; for (k = j + P.len + 1; k < Math.min(z, j + 2 * sp + P.len); k++) if (c(k) < L(k) - P.tor * A[k]) { br = k; break; } if (br < 0 || z >= br + Math.max(12, 2 * sp)) continue;
      let el = false, db = 1; for (k = br + 1; k < z; k++) { if (c(k) > L(k)) { ok = false; break; } if (!el) { if (hi(k) < L(k) - P.tav * A[k]) el = true; continue; } if (hi(k) >= L(k) - P.erint * A[k]) { db++; el = false; } }
      if (ok && el) out.push({ dir: -s, p: s * L(z), t1: B[i].t, p1: s * lo(i), t2: B[j].t, p2: s * lo(j), tT: B[br].t, db }); } }
  return out; }
