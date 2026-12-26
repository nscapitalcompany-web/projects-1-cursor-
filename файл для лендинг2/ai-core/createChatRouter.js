const crypto = require("crypto");
const express = require("express");
const path = require("path");
const multer = require("multer");
const { detectDocKind, extractDocumentText } = require("./extract-docs");

const TEXT_FILE_RE = /\.(txt|csv|tsv|md|json|log)$/i;
const MARKUP_FILE_RE = /\.(xml|html?)$/i;
const IMAGE_FILE_RE = /\.(jpe?g|png|webp|gif)$/i;
const EXTRACT_DOC_RE = /\.(pdf|docx?|xlsx?)$/i;
const LEGACY_DOC_RE = /\.(doc|xls)$/i;
const ALLOWED_EXT_RE = /\.(jpe?g|png|webp|gif|txt|csv|tsv|md|json|xml|html?|log|pdf|docx?|xlsx?)$/i;
const SESSION_ID_RE = /^[a-f0-9]{48}$/;
const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const SESSION_MAX = 2000;

function detectImageMime(buf) {
  if (!buf || buf.length < 12) return "";
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return "image/gif";
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return "image/webp";
  }
  return "";
}

function decodeMarkup(buf) {
  return String(buf.toString("utf8") || "")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 30000);
}

function validateChatFiles(files = []) {
  for (const file of files) {
    const name = String(file.originalname || "");
    const ext = path.extname(name).toLowerCase();
    const buf = file.buffer || Buffer.alloc(0);
    if (!ALLOWED_EXT_RE.test(ext)) {
      return "Этот тип файла не поддерживается";
    }
    if (IMAGE_FILE_RE.test(ext) && !detectImageMime(buf)) {
      return "Файл изображения повреждён или тип не совпадает с расширением";
    }
    if ((EXTRACT_DOC_RE.test(ext) || LEGACY_DOC_RE.test(ext)) && !detectDocKind(buf, ext)) {
      return "Файл документа повреждён или тип не совпадает с расширением";
    }
  }
  return "";
}

function buildChatAttachments(files = []) {
  return files.map((file) => {
    const name = String(file.originalname || "file").slice(0, 180);
    const ext = path.extname(name).toLowerCase();
    const buf = file.buffer || Buffer.alloc(0);

    if (IMAGE_FILE_RE.test(ext)) {
      const mime = detectImageMime(buf) || "image/jpeg";
      return {
        kind: "image",
        name,
        mime,
        dataUrl: `data:${mime};base64,${buf.toString("base64")}`,
      };
    }

    if (TEXT_FILE_RE.test(ext)) {
      return {
        kind: "text",
        name,
        text: buf.toString("utf8").slice(0, 30000),
      };
    }

    if (MARKUP_FILE_RE.test(ext)) {
      return {
        kind: "text",
        name,
        text: decodeMarkup(buf),
      };
    }

    if (EXTRACT_DOC_RE.test(ext)) {
      const text = extractDocumentText(buf, ext);
      if (text) {
        return { kind: "text", name, text };
      }
      return {
        kind: "binary",
        name,
        note: "Текст из файла извлечь не удалось. Пришлите скрин страницы или экспорт в TXT/CSV.",
      };
    }

    return {
      kind: "binary",
      name,
      note: LEGACY_DOC_RE.test(ext)
        ? "Текст из старого DOC/XLS извлечь не удалось. Сохраните файл как DOCX/XLSX или пришлите скрин страницы."
        : "Содержимое не удалось прочитать как текст.",
    };
  });
}

function historyNote(text, attachments) {
  const parts = [String(text || "").trim() || (attachments.length ? "Разбери вложение." : "")];
  for (const file of attachments) {
    if (file.kind === "text" && file.text) {
      parts.push(`[Файл ${file.name}]: ${String(file.text).slice(0, 800)}`);
    } else if (file.kind === "image") {
      parts.push(`[Изображение ${file.name}]`);
    } else {
      parts.push(`[Вложение ${file.name}]`);
    }
  }
  return parts.filter(Boolean).join("\n").slice(0, 1500);
}

function clientIp(req) {
  return String(req.ip || req.socket.remoteAddress || "unknown").replace(/^::ffff:/, "");
}

function createMemoryChatStore() {
  const sessions = new Map();
  const rates = new Map();
  return {
    getSession(id) {
      return sessions.get(id) || null;
    },
    saveSession(session) {
      sessions.set(session.id, session);
    },
    deleteSession(id) {
      sessions.delete(id);
    },
    pruneSessions(ttlMs, maxCount) {
      const now = Date.now();
      for (const [key, session] of sessions.entries()) {
        if (!session || now - session.updatedAt > ttlMs) sessions.delete(key);
      }
      if (sessions.size <= maxCount) return;
      const overflow = sessions.size - Math.floor(maxCount / 2);
      let removed = 0;
      for (const key of sessions.keys()) {
        sessions.delete(key);
        removed += 1;
        if (removed >= overflow) break;
      }
    },
    getRate(key) {
      return rates.get(key) || null;
    },
    saveRate(key, bucket) {
      rates.set(key, bucket);
    },
    pruneRates(now) {
      for (const [key, bucket] of rates.entries()) {
        if (!bucket || now > bucket.reset + 60_000) rates.delete(key);
      }
    },
  };
}

/**
 * Express router for POST / (mounted at /api/chat).
 * @param {ReturnType<import("./index").createAiCore>} core
 * @param {object} [options]
 */
function createChatRouter(core, options = {}) {
  const router = express.Router();
  const store = options.store || createMemoryChatStore();
  let chatInFlight = 0;

  const CHAT_PER_MINUTE = options.perMinute || Number(process.env.CHAT_PER_MINUTE) || 12;
  const CHAT_PER_HOUR = options.perHour || Number(process.env.CHAT_PER_HOUR) || 60;
  const CHAT_MAX_IN_FLIGHT = options.maxInFlight || Number(process.env.CHAT_MAX_IN_FLIGHT) || 4;
  const CHAT_GLOBAL_PER_MINUTE =
    options.globalPerMinute || Number(process.env.CHAT_GLOBAL_PER_MINUTE) || 40;
  const CHAT_GLOBAL_PER_HOUR = options.globalPerHour || Number(process.env.CHAT_GLOBAL_PER_HOUR) || 400;
  const whatsappUrl = options.whatsappUrl || core.config.whatsappUrl || "https://wa.me/77777700915";

  const chatUpload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: 5 * 1024 * 1024,
      files: 4,
      fields: 6,
      fieldSize: 8 * 1024,
      parts: 12,
    },
    fileFilter: (_req, file, cb) => {
      const ext = path.extname(file.originalname || "").toLowerCase();
      const ok = ALLOWED_EXT_RE.test(ext);
      cb(ok ? null : new Error("Этот тип файла не поддерживается"), ok);
    },
  });

  function touchRate(key, windowMs, now) {
    let bucket = store.getRate(key);
    if (!bucket || now > bucket.reset) {
      bucket = { count: 0, reset: now + windowMs };
    }
    bucket.count += 1;
    store.saveRate(key, bucket);
    return bucket;
  }

  function allowChat(ip, weight = 1) {
    const now = Date.now();
    store.pruneRates(now);

    const minute = touchRate(`m:${ip}`, 60_000, now);
    const hour = touchRate(`h:${ip}`, 60 * 60_000, now);
    if (weight > 1) {
      minute.count += weight - 1;
      hour.count += weight - 1;
      store.saveRate(`m:${ip}`, minute);
      store.saveRate(`h:${ip}`, hour);
    }
    const globalMinute = touchRate("gm", 60_000, now);
    const globalHour = touchRate("gh", 60 * 60_000, now);

    if (minute.count > CHAT_PER_MINUTE) {
      return { ok: false, retryAfter: Math.max(1, Math.ceil((minute.reset - now) / 1000)) };
    }
    if (hour.count > CHAT_PER_HOUR) {
      return { ok: false, retryAfter: Math.max(1, Math.ceil((hour.reset - now) / 1000)) };
    }
    if (globalMinute.count > CHAT_GLOBAL_PER_MINUTE || globalHour.count > CHAT_GLOBAL_PER_HOUR) {
      const reset = globalMinute.count > CHAT_GLOBAL_PER_MINUTE ? globalMinute.reset : globalHour.reset;
      return { ok: false, retryAfter: Math.max(1, Math.ceil((reset - now) / 1000)), global: true };
    }
    return { ok: true, retryAfter: 0 };
  }

  function guardChat(req, res, next) {
    const rate = allowChat(clientIp(req));
    if (!rate.ok) {
      res.set("Retry-After", String(rate.retryAfter || 60));
      return res.status(429).json({
        error: rate.global
          ? "Консультант сейчас перегружен. Подождите немного и попробуйте снова."
          : "Слишком много сообщений. Подождите немного и попробуйте снова.",
      });
    }

    if (chatInFlight >= CHAT_MAX_IN_FLIGHT) {
      res.set("Retry-After", "5");
      return res.status(503).json({
        error: "Консультант сейчас перегружен. Подождите несколько секунд.",
      });
    }

    chatInFlight += 1;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      chatInFlight = Math.max(0, chatInFlight - 1);
    };
    res.on("finish", release);
    res.on("close", release);
    return next();
  }

  function handleChatUpload(req, res, next) {
    chatUpload.array("files", 4)(req, res, (error) => {
      if (!error) return next();
      if (error instanceof multer.MulterError) {
        if (error.code === "LIMIT_FILE_SIZE") {
          return res.status(400).json({ error: "Файл слишком большой. Максимум 5 МБ." });
        }
        if (error.code === "LIMIT_FILE_COUNT") {
          return res.status(400).json({ error: "Можно прикрепить не больше 4 файлов." });
        }
        return res.status(400).json({ error: "Ошибка загрузки файла" });
      }
      return res.status(400).json({
        error: error.message || "Этот тип файла не поддерживается",
      });
    });
  }

  function resolveSession(rawId, ip) {
    const now = Date.now();
    store.pruneSessions(SESSION_TTL_MS, SESSION_MAX);
    const requested = String(rawId || "").trim();
    if (SESSION_ID_RE.test(requested)) {
      const existing = store.getSession(requested);
      if (existing && now - existing.updatedAt <= SESSION_TTL_MS && existing.ip === ip) {
        existing.updatedAt = now;
        store.saveSession(existing);
        return existing;
      }
    }
    const session = {
      id: crypto.randomBytes(24).toString("hex"),
      ip,
      history: [],
      messages: [],
      updatedAt: now,
    };
    store.saveSession(session);
    return session;
  }

  router.get("/session", (req, res) => {
    const ip = clientIp(req);
    const requested = String((req.query && req.query.sessionId) || "").trim();
    if (!SESSION_ID_RE.test(requested)) {
      return res.status(400).json({ error: "Сессия не найдена" });
    }
    const session = store.getSession(requested);
    if (!session || Date.now() - session.updatedAt > SESSION_TTL_MS || session.ip !== ip) {
      return res.status(404).json({ error: "Сессия не найдена" });
    }
    return res.json({
      sessionId: session.id,
      messages: Array.isArray(session.messages) ? session.messages.slice(-24) : [],
    });
  });

  router.post("/", guardChat, handleChatUpload, async (req, res) => {
    const text = String((req.body && req.body.message) || "").trim();
    const files = req.files || [];
    const fileError = validateChatFiles(files);
    if (fileError) {
      return res.status(400).json({ error: fileError });
    }

    const attachments = buildChatAttachments(files);
    if (!text && !attachments.length) {
      return res.status(400).json({ error: "Введите сообщение или прикрепите файл" });
    }
    if (text.length > 2000) {
      return res.status(400).json({ error: "Сообщение слишком длинное" });
    }

    const ip = clientIp(req);
    const session = resolveSession(req.body && req.body.sessionId, ip);
    const history = Array.isArray(session.history) ? session.history : [];

    try {
      const result = await core.getReply(text, history, attachments, { request: req });
      const reply = String(result.reply || "").slice(0, 4000);
      const userText = text || (attachments.length ? "Вложение" : "");
      session.history = [
        ...history,
        { role: "user", content: historyNote(text, attachments) },
        { role: "assistant", content: reply },
      ].slice(-12);
      session.messages = [
        ...(Array.isArray(session.messages) ? session.messages : []),
        {
          role: "user",
          text: userText,
          files: attachments.map((file) => file.name),
        },
        { role: "bot", text: reply, mode: result.mode === "ai" ? "ai" : "local" },
      ].slice(-24);
      session.updatedAt = Date.now();
      session.ip = ip;
      store.saveSession(session);

      return res.json({
        reply,
        mode: result.mode,
        whatsapp: whatsappUrl,
        sessionId: session.id,
      });
    } catch (error) {
      console.error("Chat endpoint error:", error);
      return res.status(500).json({ error: "Не удалось получить ответ. Попробуйте позже." });
    }
  });

  return router;
}

module.exports = {
  createChatRouter,
  buildChatAttachments,
  validateChatFiles,
  detectImageMime,
};
