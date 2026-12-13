// Szezonális figyelmeztetés (Zsófi, 2026-12-13 – „amit ma a santa ralliról megtudtunk, az figyelmeztetési alapon legyen bent a progiban”).
// CSAK JELZÉS: a kereskedést nem változtatja (a HYPE-ra csak két év adat van, ebből szabály nem építhető).
// Amit mértünk (2026-12-13; saját adat, napi záróárak):
//   BTC  dec. 24. → jan. 2.: 2024/25 +0,6 %, 2025/26 +1,3 %   ·  dec. 31. → jan. 7.: +10,4 %, +5,0 %
//   HYPE dec. 24. → jan. 2.: 2024/25 −6,7 %, 2025/26 +0,2 %   ·  dec. 31. → jan. 7.: −4,4 %, +6,8 %   (2025 decembere egészben −15 %)
//   A BTC hosszú távon (2011 óta) a Santa-időszakban átlagosan pozitív, nagy szórással; elemzések szerint december utolsó napjai inkább
//   gyengék (adóoptimalizáló eladások, profitrealizálás, vékony likviditás), az újév első hete inkább erős („újévi rally”).
// Ablakok (budapesti idő): dec. 24. 00:00 – dec. 31. 24:00 „év végi gyengeség”, jan. 1. 00:00 – jan. 7. 24:00 „újévi rally”;
//  3 nappal előtte „közeleg”.
const BP = 3600000;   // CET (télen UTC+1) – az ablakok télre esnek
const at = (y, m, d) => Date.UTC(y, m - 1, d) - BP;
export function szezonAblakok(y) {
  return [
    { k: "ev-vege", from: at(y, 12, 24), to: at(y + 1, 1, 1), nev: "Év végi gyengeség (karácsony – szilveszter)",
      szoveg: "a BTC-nél december utolsó napjai inkább gyengék (adóoptimalizálás, profitrealizálás, vékony likviditás); a HYPE dec. 24. → jan. 2.: −6,7 % (2024/25), +0,2 % (2025/26). Csak két év – figyelmeztetés, nem szabály." },
    { k: "ujev", from: at(y + 1, 1, 1), to: at(y + 1, 1, 8), nev: "Újévi rally (jan. 1–7.)",
      szoveg: "a BTC dec. 31. → jan. 7.: +10,4 % (2024/25), +5,0 % (2025/26); a HYPE ugyanekkor −4,4 % és +6,8 %. Ha a BTC felfelé megy, a HYPE többnyire követi, de nem mindig. Csak két év – figyelmeztetés, nem szabály." } ];
}
// az aktív vagy 3 napon belül kezdődő ablak (t: ms)
export function szezonJel(t = Date.now()) {
  const y = new Date(t + BP).getUTCFullYear(), W = [...szezonAblakok(y - 1), ...szezonAblakok(y)];
  for (const w of W) if (t >= w.from && t < w.to) return { ...w, allapot: "most" };
  for (const w of W) if (t < w.from && w.from - t <= 3 * 86400000) return { ...w, allapot: "közeleg", napmulva: Math.ceil((w.from - t) / 86400000) };
  return null;
}
export function szezonSor(t = Date.now()) {
  const s = szezonJel(t); if (!s) return "";
  return s.allapot === "most" ? `🎄 Szezon most: ${s.nev} – ${s.szoveg}` : `🎄 Szezon ${s.napmulva} nap múlva: ${s.nev} – ${s.szoveg}`;
}
