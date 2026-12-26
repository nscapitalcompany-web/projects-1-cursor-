/**
 * Compatibility shim — AI logic lives in ai-core/.
 * Prefer: createAiCore / createChatRouter from ./ai-core
 */
const { createAiCore, loadEnvFile } = require("./ai-core");
const { SYSTEM_PROMPT } = require("./ai-prompt");
const { catalog, pricing, lead } = require("./ai-functions");

let _standaloneCore = null;

function getStandaloneCore(getProducts) {
  if (_standaloneCore) return _standaloneCore;
  _standaloneCore = createAiCore({
    systemPrompt: SYSTEM_PROMPT,
    attachmentEmptyHint:
      "Пользователь прикрепил файл(ы). Разбери содержимое и дай консультацию как финансовый консультант NS Capital.",
    getProducts: typeof getProducts === "function" ? getProducts : () => [],
    whatsappUrl: "https://wa.me/77777700915",
  });
  _standaloneCore.register(catalog);
  _standaloneCore.register(pricing);
  _standaloneCore.register(lead);
  return _standaloneCore;
}

async function getConsultantReply(userMessage, history = [], attachments = []) {
  return getStandaloneCore().getReply(userMessage, history, attachments);
}

module.exports = {
  loadEnvFile,
  getConsultantReply,
  SYSTEM_PROMPT,
};
