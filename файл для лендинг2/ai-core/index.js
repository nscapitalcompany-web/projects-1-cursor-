const { FunctionRegistry } = require("./registry");
const { getReply } = require("./engine");
const { loadEnvFile } = require("./env");

const DEFAULT_SYSTEM_PROMPT =
  "Ты — полезный ИИ-ассистент. Отвечай кратко и по делу. Используй доступные функции, когда они помогают дать точный ответ.";

/**
 * @param {object} [config]
 * @param {string} [config.systemPrompt]
 * @param {string} [config.attachmentEmptyHint]
 * @param {() => object[]} [config.getProducts]
 * @param {string} [config.whatsappUrl]
 * @param {(lead: object) => void} [config.persistLead]
 */
function createAiCore(config = {}) {
  const registry = new FunctionRegistry();
  const core = {
    config: {
      ...config,
      systemPrompt: config.systemPrompt || DEFAULT_SYSTEM_PROMPT,
      attachmentEmptyHint:
        config.attachmentEmptyHint ||
        "Пользователь прикрепил файл(ы). Разбери содержимое и дай консультацию.",
      getProducts: typeof config.getProducts === "function" ? config.getProducts : () => [],
      whatsappUrl: config.whatsappUrl || "https://wa.me/77777700915",
    },
    registry,

    /**
     * @param {import("./types").FunctionDefinition} def
     */
    register(def) {
      registry.register(def);
      return core;
    },

    /**
     * @param {string} userMessage
     * @param {Array<{role:string,content:string}>} [history]
     * @param {import("./types").ChatAttachment[]} [attachments]
     * @param {{ request?: import("express").Request }} [extras]
     */
    async getReply(userMessage, history, attachments, extras) {
      return getReply(core, userMessage, history, attachments, extras);
    },
  };

  return core;
}

module.exports = {
  createAiCore,
  loadEnvFile,
  FunctionRegistry,
  createChatRouter: (...args) => require("./createChatRouter").createChatRouter(...args),
};
