// Telegram-riasztás (2026-12-08, Zsófi: „a robot maga figyelmeztessen”) – a robot Soma gépéről küld üzenetet a telefonra: új kör, DCA, zárás (tradeNews) és baj esetén.
// A bot-token titkosítva a keys.enc-ben (node robot/keys.mjs telegram); a tokent soha nem írjuk naplóba, státuszba vagy repóba.
export class Tg {
  constructor({ token, chat }) { if (!/^\d+:[\w-]{30,}$/.test(token || "")) throw new Error("a bot-token formátuma nem jó"); if (!/^-?\d+$/.test(String(chat || ""))) throw new Error("a chat-azonosító nem szám"); this.token = token; this.chat = String(chat); }
  async send(text) {
    const r = await fetch(`https://api.telegram.org/bot${this.token}/sendMessage`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ chat_id: this.chat, text: text.slice(0, 3900), disable_web_page_preview: true }) });
    const j = await r.json().catch(() => ({})); if (!j.ok) throw new Error(`Telegram: ${j.description || r.status}`); return true; }
  // a /start-ot küldő chat azonosítója (beállításkor): a felhasználó előbb ír egyet a botnak
  async findChat() { const r = await fetch(`https://api.telegram.org/bot${this.token}/getUpdates`); const j = await r.json(); if (!j.ok) throw new Error(`Telegram: ${j.description}`);
    const u = (j.result || []).reverse().find(x => x.message && x.message.chat); return u ? String(u.message.chat.id) : null; }
}
