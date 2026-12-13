// GitHub-állapot a robotnak (2026-12-07, Zsófi: „Az lenne a jó, ha monitorozni tudnád állandóan a szezsot.”): a robot óránként
//  (és szünetnél, induláskor) a saját állapotát egy PRIVÁT GitHub-tárolóba írja (allapot.json; a git-előzmény maga a napló), hogy
//  Claude egy óránként futó ütemezett feladatból olvashassa – a Google Drive mellett, amely Zsófi telefonos bejelentkezése miatt nem
//  köthető Claude-hoz. Biztonság: OKX-kulcs SOHA nem kerül bele (csak az állapot: tőke, pozíciók, megbízások, napló); a GitHub-token
//  finomhangolt (fine-grained), CSAK ehhez az egy privát tárolóhoz, CSAK „Contents: read and write” joggal; a keys.enc-ben, PIN-nel
//  titkosítva (node robot/keys.mjs github). A hiba a kereskedést nem érinti (csak naplózza, egyszer).
const API = "https://api.github.com";
// tokenek kiszűrése (Telegram bot-token, GitHub-token, OKX-kulcs-szerű hosszú hex/uuid) – a naplóba elvileg sem kerülhet, ez a biztosíték
export const redact = t => String(t).replace(/bot\d{5,}:[\w-]{30,}/g, "bot<token>").replace(/\b(github_pat_|ghp_|gho_)[\w]{20,}/g, "<token>")
  .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<azonosító>").replace(/\b[A-F0-9]{32}\b/g, "<kulcs>");

export class GhState {
  constructor({ token, repo, path = "allapot.json", branch = "main" }) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo || "")) throw new Error("A GitHub-tároló neve tulajdonos/név alakú legyen (pl. Naszisomi/szezso-allapot).");
    this.token = token; this.repo = repo; this.path = path; this.branch = branch; this.sha = null; this.last = 0;
  }
  async api(p, opt = {}) {
    const r = await fetch(API + p, { ...opt, headers: { Authorization: "Bearer " + this.token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "szezso-robot", ...(opt.headers || {}) } });
    if (r.status === 404 && opt.allow404) return null;
    if (!r.ok) throw new Error(`GitHub ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return r.status === 204 ? null : r.json();
  }
  // a tároló privát-e – nyilvános tárolóba nem ír (a számlaállás ne legyen látható)
  async check() {
    const j = await this.api(`/repos/${this.repo}`);
    if (!j.private) throw new Error(`A(z) ${this.repo} tároló NYILVÁNOS – a robot csak privát tárolóba írja az állapotot.`);
    return j.full_name;
  }
  // (2026-12-10, Zsófi: „Soma log.jsonl-je automatikusan a felhőbe menjen”) tetszőleges szövegfájl a tárolóba (pl. a napi napló);
  //  fájlonként megjegyzett sha. Kulcs / token nem lehet benne: a hívó szűri (redact), itt még egyszer.
  async putText(p, text, msg) {
    this.shas = this.shas || {};
    if (!this.shas[p]) { const cur = await this.api(`/repos/${this.repo}/contents/${p}?ref=${this.branch}`, { allow404: true }); this.shas[p] = cur && cur.sha || null; }
    const body = { message: msg || `napló ${p}`, branch: this.branch, content: Buffer.from(redact(text)).toString("base64"), ...(this.shas[p] ? { sha: this.shas[p] } : {}) };
    let j;
    try { j = await this.api(`/repos/${this.repo}/contents/${p}`, { method: "PUT", body: JSON.stringify(body) }); }
    catch (e) { if (!/ 409| 422/.test(e.message) || this.retry) throw e; this.shas[p] = null; this.retry = true; try { return await this.putText(p, text, msg); } finally { this.retry = false; } }
    this.shas[p] = j.content && j.content.sha; return true;
  }
  // (2026-12-13) egy szövegfájl olvasása a tárolóból (nincs: null)
  async getText(p) { const cur = await this.api(`/repos/${this.repo}/contents/${p}?ref=${this.branch}`, { allow404: true }); if (!cur) return null;
    this.shas = this.shas || {}; this.shas[p] = cur.sha; return Buffer.from(cur.content || "", "base64").toString("utf8"); }
  async put(obj, msg) {
    if (!this.sha) { const cur = await this.api(`/repos/${this.repo}/contents/${this.path}?ref=${this.branch}`, { allow404: true }); this.sha = cur && cur.sha || null; }
    const body = { message: msg || `állapot ${new Date().toISOString().slice(0, 16)}`, branch: this.branch,
      content: Buffer.from(JSON.stringify(obj, null, 1)).toString("base64"), ...(this.sha ? { sha: this.sha } : {}) };
    let j;
    try { j = await this.api(`/repos/${this.repo}/contents/${this.path}`, { method: "PUT", body: JSON.stringify(body) }); }
    catch (e) { if (!/ 409| 422/.test(e.message)) throw e; this.sha = null; return this.put(obj, msg); }   // elavult sha: újraolvasás
    this.sha = j.content && j.content.sha; this.last = Date.now(); return true;
  }
}
