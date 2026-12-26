const fs = require("fs");
const path = require("path");
const { formatPrice, formatPhone, formatTotals } = require("./format-utils");

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data");
const INBOX_JSONL = path.join(DATA_DIR, "order-inbox.jsonl");
const INBOX_TEXT = path.join(DATA_DIR, "НОВЫЕ-ЗАКАЗЫ.txt");

function buildOrderText(order) {
  const items = (order.items || [])
    .map((item) => {
      const currency = item.currency || "KZT";
      const lineSum =
        item.lineSum != null
          ? Number(item.lineSum)
          : (Number(item.price) || 0) * (Number(item.qty) || 0);
      return `• ${item.name} × ${item.qty} — ${formatPrice(lineSum, currency)}`;
    })
    .join("\n");

  const source = order.source === "product" ? "Быстрый заказ" : "Корзина";
  const when = order.createdAt
    ? new Date(order.createdAt).toLocaleString("ru-RU", { hour12: false })
    : "";

  return [
    "🛒 Новый заказ NS Capital",
    when ? `Время: ${when}` : "",
    `Клиент: ${order.customerName || "—"}`,
    `Телефон: ${formatPhone(order.customerPhone)}`,
    `Источник: ${source}`,
    "",
    "Состав:",
    items || "—",
    "",
    `Итого: ${formatTotals(order.totals) || "—"}`,
    order.id ? `ID: ${order.id}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function notifyConfig() {
  const telegramToken = String(process.env.TELEGRAM_BOT_TOKEN || "").trim();
  const telegramChatId = String(process.env.TELEGRAM_CHAT_ID || "").trim();
  const webhookUrl = String(process.env.ORDER_NOTIFY_WEBHOOK_URL || "").trim();
  const emailTo = String(process.env.ORDER_NOTIFY_EMAIL || "").trim();
  const resendKey = String(process.env.RESEND_API_KEY || "").trim();
  const emailFrom = String(process.env.ORDER_NOTIFY_FROM || "NS Capital <onboarding@resend.dev>").trim();

  return {
    telegram: Boolean(telegramToken && telegramChatId),
    webhook: Boolean(webhookUrl),
    email: Boolean(emailTo && resendKey),
    telegramToken,
    telegramChatId,
    webhookUrl,
    emailTo,
    resendKey,
    emailFrom,
  };
}

function writeLocalInbox(order, text) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const payload = {
    savedAt: Date.now(),
    id: order.id || "",
    customerName: order.customerName || "",
    customerPhone: order.customerPhone || "",
    totals: order.totals || {},
    items: order.items || [],
    text,
  };
  fs.appendFileSync(INBOX_JSONL, `${JSON.stringify(payload)}\n`, "utf8");
  fs.appendFileSync(INBOX_TEXT, `${text}\n\n----\n\n`, "utf8");
}

async function sendTelegram(text, config) {
  const url = `https://api.telegram.org/bot${config.telegramToken}/sendMessage`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      chat_id: config.telegramChatId,
      text,
      disable_web_page_preview: true,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(data.description || `Telegram HTTP ${res.status}`);
  }
}

async function sendWebhook(order, text, config) {
  const res = await fetch(config.webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      event: "order.created",
      text,
      order,
      sentAt: Date.now(),
    }),
  });
  if (!res.ok) {
    throw new Error(`Webhook HTTP ${res.status}`);
  }
}

async function sendEmail(order, text, config) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.resendKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: config.emailFrom,
      to: [config.emailTo],
      subject: `Новый заказ — ${order.customerName || "NS Capital"}`,
      text,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || `Email HTTP ${res.status}`);
  }
}

function buildChatLeadText(lead) {
  const when = lead && lead.createdAt
    ? new Date(lead.createdAt).toLocaleString("ru-RU", { hour12: false })
    : "";
  return [
    "💬 Новая заявка из ИИ-чата NS Capital",
    when ? `Время: ${when}` : "",
    `Интерес: ${(lead && lead.interest) || "консультация"}`,
    `Имя: ${(lead && lead.name) || "—"}`,
    `Телефон: ${(lead && lead.phone) || "—"}`,
    lead && lead.userMessage ? `Сообщение: ${lead.userMessage}` : "",
    lead && lead.id ? `ID: ${lead.id}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

async function notifyChatLead(lead) {
  const config = notifyConfig();
  const text = buildChatLeadText(lead);
  const results = {};

  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.appendFileSync(path.join(DATA_DIR, "chat-leads-inbox.txt"), `${text}\n\n----\n\n`, "utf8");
    results.local = "ok";
  } catch (error) {
    results.local = error.message || "error";
    console.error("Chat lead local inbox:", error.message || error);
  }

  if (config.telegram) {
    try {
      await sendTelegram(text, config);
      results.telegram = "ok";
    } catch (error) {
      results.telegram = error.message || "error";
      console.error("Chat lead Telegram:", error.message || error);
    }
  }

  if (config.webhook) {
    try {
      const res = await fetch(config.webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event: "chat.lead",
          text,
          lead,
          sentAt: Date.now(),
        }),
      });
      if (!res.ok) throw new Error(`Webhook HTTP ${res.status}`);
      results.webhook = "ok";
    } catch (error) {
      results.webhook = error.message || "error";
      console.error("Chat lead webhook:", error.message || error);
    }
  }

  if (config.email) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${config.resendKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: config.emailFrom,
          to: [config.emailTo],
          subject: `Заявка из чата — ${(lead && lead.name) || "NS Capital"}`,
          text,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.message || `Email HTTP ${res.status}`);
      results.email = "ok";
    } catch (error) {
      results.email = error.message || "error";
      console.error("Chat lead email:", error.message || error);
    }
  }

  return { ok: Object.values(results).some((value) => value === "ok"), results };
}

async function notifyNewOrder(order) {
  const config = notifyConfig();
  const channels = ["local"];
  if (config.telegram) channels.push("telegram");
  if (config.webhook) channels.push("webhook");
  if (config.email) channels.push("email");

  const text = buildOrderText(order);
  const results = {};

  try {
    writeLocalInbox(order, text);
    results.local = "ok";
  } catch (error) {
    results.local = error.message || "error";
    console.error("Order notify local inbox:", error.message || error);
  }

  if (config.telegram) {
    try {
      await sendTelegram(text, config);
      results.telegram = "ok";
    } catch (error) {
      results.telegram = error.message || "error";
      console.error("Order notify Telegram:", error.message || error);
    }
  }

  if (config.webhook) {
    try {
      await sendWebhook(order, text, config);
      results.webhook = "ok";
    } catch (error) {
      results.webhook = error.message || "error";
      console.error("Order notify webhook:", error.message || error);
    }
  }

  if (config.email) {
    try {
      await sendEmail(order, text, config);
      results.email = "ok";
    } catch (error) {
      results.email = error.message || "error";
      console.error("Order notify email:", error.message || error);
    }
  }

  const ok = Object.values(results).some((value) => value === "ok");
  return { ok, skipped: false, channels, results };
}

function describeNotifyChannels() {
  const config = notifyConfig();
  const enabled = ["локальный журнал"];
  if (config.telegram) enabled.push("Telegram");
  if (config.webhook) enabled.push("webhook");
  if (config.email) enabled.push("email");
  return enabled;
}

module.exports = {
  notifyNewOrder,
  notifyChatLead,
  notifyConfig,
  describeNotifyChannels,
  buildOrderText,
  buildChatLeadText,
};
