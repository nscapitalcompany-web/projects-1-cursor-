const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const multer = require("multer");
const sharp = require("sharp");
const { v4: uuidv4 } = require("uuid");
const { createAiCore, loadEnvFile, createChatRouter } = require("./ai-core");
const { SYSTEM_PROMPT } = require("./ai-prompt");
const { catalog, pricing, lead } = require("./ai-functions");
const { notifyNewOrder, notifyChatLead, describeNotifyChannels } = require("./order-notify");
const { createDataStore } = require("./data-store");
const { createChatStore } = require("./ai-core/chat-store");
const {
  loadCompanyConfig,
  readCompanyEditorState,
  saveCompanyConfig,
  sellerInvoiceReady,
  sellerInvoiceBlockReason,
} = require("./company-config");
const { catalogFilename, isProductVisible, orderPdfFilename, ordersRegistryFilename } = require("./format-utils");
const { renderCatalogPdf } = require("./pdf-catalog");
const { createRenderSemaphore } = require("./pdf-core");
const { renderOrderPdf, renderOrdersRegistryPdf } = require("./pdf-order");

const app = express();
const ROOT = __dirname;
loadEnvFile(ROOT);
const PORT = process.env.PORT || 3000;
const HOST = String(process.env.HOST || "127.0.0.1").trim() || "127.0.0.1";
const CLIENT_DIST = path.join(ROOT, "dist");
const UPLOADS_DIR = path.join(ROOT, "uploads");
const UPLOADS_ROOT = path.resolve(UPLOADS_DIR);
const ADMIN_PASSWORD = String(process.env.ADMIN_PASSWORD || "").trim();
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_SECRET = crypto
  .createHash("sha256")
  .update(`ns-capital-admin:${ADMIN_PASSWORD}`)
  .digest();
const orderRate = new Map();
const loginRate = new Map();
const revokedAdminTokens = new Map();
const REVOKED_TOKENS_FILE = path.join(ROOT, "data", "revoked-admin-tokens.json");
const REVOKED_TOKENS_GUARD_FILE = path.join(ROOT, "data", "revoked-admin-tokens.guard.json");
let revokedTokensUntrusted = false;
let revokedTokensUntrustedSince = 0;
let dataLock = Promise.resolve();
const store = createDataStore(ROOT);
const chatStore = createChatStore(ROOT);
const withPdfSlot = createRenderSemaphore(2);

fs.mkdirSync(UPLOADS_DIR, { recursive: true });

if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 10 || ADMIN_PASSWORD === "nscapital2026") {
  console.error("Задайте уникальный ADMIN_PASSWORD в .env длиной не меньше 10 символов.");
  process.exit(1);
}

try {
  store.acquireProcessLock(PORT);
  store.ensureStoreFiles();
  loadRevokedTokens();
} catch (error) {
  console.error(error.message || error);
  process.exit(1);
}

function releaseStoreLock() {
  store.closeStore();
  store.releaseProcessLock();
}

process.on("exit", releaseStoreLock);
process.on("SIGINT", () => {
  releaseStoreLock();
  process.exit(0);
});
process.on("SIGTERM", () => {
  releaseStoreLock();
  process.exit(0);
});

function withDataLock(fn) {
  const run = dataLock.then(() => fn());
  dataLock = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || ".jpg";
    cb(null, `${Date.now()}-${uuidv4().slice(0, 8)}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = /\.(jpe?g|png|webp|gif)$/i.test(path.extname(file.originalname));
    cb(ok ? null : new Error("Можно загружать только изображения"), ok);
  },
});

function configureTrustProxy() {
  const raw = String(process.env.TRUST_PROXY || "").trim().toLowerCase();
  if (raw === "1" || raw === "true" || raw === "yes") {
    app.set("trust proxy", 1);
    return;
  }
  if (HOST === "127.0.0.1" || HOST === "localhost") {
    app.set("trust proxy", "loopback");
  }
}

configureTrustProxy();
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-DNS-Prefetch-Control", "off");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  );
  next();
});
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));
app.use("/uploads", express.static(UPLOADS_DIR));

function readProducts() {
  return store.readProducts();
}

function persistChatLead(lead) {
  const payload = chatStore.insertLead(lead);
  notifyChatLead(payload).catch((error) => {
    console.error("Chat lead notify error:", error.message || error);
  });
  return payload;
}

function readOrders() {
  return store.readOrders();
}

function changedProducts(products, items) {
  const ids = new Set((items || []).map((item) => String(item.id)));
  return products.filter((product) => ids.has(String(product.id)));
}

function productRevision(product) {
  return Number(product?.updatedAt || product?.createdAt || 0);
}

function sendCaughtError(res, error, fallback) {
  if (error && error.status) {
    return res.status(error.status).json({ error: error.message });
  }
  if (error && error.code === "DATA_CORRUPT") {
    return res.status(503).json({
      error: "Данные магазина временно недоступны. Перезапустите сайт.",
    });
  }
  console.error(fallback, error);
  return res.status(500).json({ error: fallback });
}

const aiCore = createAiCore({
  systemPrompt: SYSTEM_PROMPT,
  attachmentEmptyHint:
    "Пользователь прикрепил файл(ы). Разбери содержимое и дай консультацию как финансовый консультант NS Capital.",
  getProducts: () => store.readVisibleProducts(),
  whatsappUrl: "https://wa.me/77777700915",
  persistLead: persistChatLead,
});
aiCore.register(catalog);
aiCore.register(pricing);
aiCore.register(lead);

function normalizePhone(value) {
  let digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("8") && digits.length === 11) {
    digits = `7${digits.slice(1)}`;
  }
  if (!digits.startsWith("7") && digits.length === 10) {
    digits = `7${digits}`;
  }
  return digits;
}

function isValidKzPhone(digits) {
  return /^7\d{10}$/.test(String(digits || ""));
}

function isActiveOrder(order) {
  return Boolean(order) && !order.deletedAt;
}

function adjustStock(products, items, direction) {
  const byId = new Map(products.map((product) => [String(product.id), product]));
  for (const item of items || []) {
    const product = byId.get(String(item.id));
    if (!product) continue;
    const qty = Math.max(0, Number(item.qty) || 0);
    const current = Math.max(0, Number(product.quantity) || 0);
    product.quantity = Math.max(0, current + direction * qty);
    product.updatedAt = Date.now();
  }
  return products;
}

function buildClients(orders) {
  const map = new Map();
  for (const order of orders.filter(isActiveOrder)) {
    const phone = String(order.customerPhone || "");
    if (!phone) continue;
    const existing = map.get(phone) || {
      phone,
      name: order.customerName || "Без имени",
      bin: "",
      address: "",
      ordersCount: 0,
      activeCount: 0,
      doneCount: 0,
      lastOrderAt: 0,
      totals: {},
      orderIds: [],
    };
    if ((order.createdAt || 0) >= existing.lastOrderAt) {
      existing.lastOrderAt = order.createdAt || 0;
      existing.name = order.customerName || existing.name;
      existing.bin = String(order.customerBin || order.customerIin || "").trim();
      existing.address = String(order.customerAddress || "").trim();
    }
    existing.ordersCount += 1;
    if (order.status === "done") existing.doneCount += 1;
    else existing.activeCount += 1;
    existing.orderIds.push(order.id);
    const totals = order.totals || {};
    Object.entries(totals).forEach(([currency, sum]) => {
      existing.totals[currency] = (existing.totals[currency] || 0) + (Number(sum) || 0);
    });
    map.set(phone, existing);
  }
  return [...map.values()]
    .map((client) => {
      const stored = store.getClientByPhone(client.phone);
      if (!stored) return client;
      return {
        ...client,
        name: stored.name || client.name,
        bin: stored.bin || client.bin,
        address: stored.address || client.address,
      };
    })
    .sort((a, b) => (b.lastOrderAt || 0) - (a.lastOrderAt || 0));
}

function resolveUploadPath(imageUrl) {
  const rel = String(imageUrl || "").replace(/^\//, "").replace(/\\/g, "/");
  if (!rel.startsWith("uploads/") || rel.includes("..")) return null;
  const resolved = path.resolve(ROOT, rel);
  if (resolved !== UPLOADS_ROOT && !resolved.startsWith(UPLOADS_ROOT + path.sep)) {
    return null;
  }
  return resolved;
}

function safeEqualHex(a, b) {
  const left = Buffer.from(String(a || ""), "utf8");
  const right = Buffer.from(String(b || ""), "utf8");
  if (left.length !== right.length || left.length === 0) return false;
  return crypto.timingSafeEqual(left, right);
}

function persistRevokedTokens() {
  fs.mkdirSync(path.dirname(REVOKED_TOKENS_FILE), { recursive: true });
  fs.writeFileSync(
    REVOKED_TOKENS_FILE,
    JSON.stringify(Object.fromEntries(revokedAdminTokens.entries())),
    "utf8"
  );
}

function persistRevokedTokensGuard(since) {
  fs.mkdirSync(path.dirname(REVOKED_TOKENS_GUARD_FILE), { recursive: true });
  fs.writeFileSync(
    REVOKED_TOKENS_GUARD_FILE,
    JSON.stringify({ untrustedSince: since }),
    "utf8"
  );
}

function clearRevokedTokensGuard() {
  try {
    if (fs.existsSync(REVOKED_TOKENS_GUARD_FILE)) fs.unlinkSync(REVOKED_TOKENS_GUARD_FILE);
  } catch (error) {
    console.error(
      `Не удалось снять fail-closed режим отозванных сессий (${REVOKED_TOKENS_GUARD_FILE}):`,
      error.message || error
    );
  }
}

function hasRevokedTokensQuarantine() {
  try {
    return fs
      .readdirSync(path.dirname(REVOKED_TOKENS_FILE))
      .some((name) => name.startsWith("revoked-admin-tokens.json.corrupt."));
  } catch {
    return false;
  }
}

function activateRevokedTokensGuard(since) {
  revokedTokensUntrusted = true;
  revokedTokensUntrustedSince = since;
}

function restoreRevokedTokensGuard() {
  if (!fs.existsSync(REVOKED_TOKENS_GUARD_FILE)) return;
  let since = 0;
  try {
    const parsed = JSON.parse(fs.readFileSync(REVOKED_TOKENS_GUARD_FILE, "utf8"));
    since = Number(parsed && parsed.untrustedSince);
  } catch (error) {
    console.error(
      `Файл fail-closed режима отозванных сессий повреждён (${REVOKED_TOKENS_GUARD_FILE}):`,
      error.message || error
    );
  }
  if (!Number.isFinite(since) || since <= 0) {
    since = Date.now();
    try {
      persistRevokedTokensGuard(since);
    } catch (error) {
      console.error(
        `Не удалось перезаписать fail-closed режим отозванных сессий (${REVOKED_TOKENS_GUARD_FILE}):`,
        error.message || error
      );
    }
  }
  if (since + SESSION_TTL_MS <= Date.now()) {
    clearRevokedTokensGuard();
    return;
  }
  activateRevokedTokensGuard(since);
  console.error(
    `Fail-closed режим отозванных сессий активен с ${new Date(since).toISOString()}. Токены, выданные раньше, отклоняются.`
  );
}

function quarantineRevokedTokensFile() {
  const quarantinePath = `${REVOKED_TOKENS_FILE}.corrupt.${Date.now()}`;
  try {
    if (fs.existsSync(REVOKED_TOKENS_FILE)) {
      fs.renameSync(REVOKED_TOKENS_FILE, quarantinePath);
      console.error(`Повреждённый файл отозванных сессий перемещён в карантин: ${quarantinePath}`);
    }
  } catch (error) {
    console.error(
      `Не удалось переместить повреждённый файл отозванных сессий ${REVOKED_TOKENS_FILE}:`,
      error.message || error
    );
  }
}

function markRevokedTokensUntrusted(reason, error) {
  const since =
    revokedTokensUntrusted && revokedTokensUntrustedSince > 0
      ? revokedTokensUntrustedSince
      : Date.now();
  activateRevokedTokensGuard(since);
  revokedAdminTokens.clear();
  console.error(
    `Файл отозванных сессий недоступен (${REVOKED_TOKENS_FILE}): ${reason}. Старые админ-токены отклоняются до повторного входа.`,
    error ? error.message || error : ""
  );
  try {
    persistRevokedTokensGuard(since);
  } catch (persistError) {
    console.error(
      `Не удалось сохранить fail-closed режим отозванных сессий (${REVOKED_TOKENS_GUARD_FILE}):`,
      persistError.message || persistError
    );
  }
  quarantineRevokedTokensFile();
}

function loadRevokedTokens() {
  restoreRevokedTokensGuard();
  if (!fs.existsSync(REVOKED_TOKENS_FILE)) {
    if (!revokedTokensUntrusted && hasRevokedTokensQuarantine()) {
      markRevokedTokensUntrusted("файл отсутствует после карантина");
    }
    return;
  }
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(REVOKED_TOKENS_FILE, "utf8"));
  } catch (error) {
    markRevokedTokensUntrusted("ошибка чтения или JSON.parse", error);
    return;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    markRevokedTokensUntrusted("неверный формат файла");
    return;
  }
  const now = Date.now();
  Object.entries(parsed).forEach(([token, expiresAt]) => {
    if (typeof token === "string" && Number(expiresAt) > now) {
      revokedAdminTokens.set(token, Number(expiresAt));
    }
  });
}

function pruneRevokedTokens(now = Date.now()) {
  let changed = false;
  for (const [token, expiresAt] of revokedAdminTokens.entries()) {
    if (expiresAt <= now) {
      revokedAdminTokens.delete(token);
      changed = true;
    }
  }
  if (!changed) return;
  try {
    persistRevokedTokens();
  } catch (error) {
    console.error("Не удалось сохранить отозванные сессии админки при очистке:", error.message || error);
  }
}

function publicOrderView(order) {
  return {
    id: order.id,
    items: Array.isArray(order.items) ? order.items : [],
    totals: order.totals || {},
    status: order.status || "new",
    source: order.source || "cart",
    createdAt: order.createdAt || 0,
  };
}

function parseOrderQty(value) {
  if (value == null || value === "") return 1;
  const qty = Number(value);
  if (!Number.isInteger(qty) || qty < 1 || qty > 999) {
    const err = new Error("Количество должно быть целым числом от 1 до 999");
    err.status = 400;
    throw err;
  }
  return qty;
}

function parseProductName(value) {
  const name = String(value || "").trim();
  if (name.length < 2) {
    const err = new Error("Укажите название товара");
    err.status = 400;
    throw err;
  }
  if (name.length > 160) {
    const err = new Error("Название товара слишком длинное");
    err.status = 400;
    throw err;
  }
  return name;
}

function parseProductPrice(value) {
  const price = Number(value);
  if (!Number.isFinite(price) || price < 0 || price > 1_000_000_000) {
    const err = new Error("Укажите корректную цену");
    err.status = 400;
    throw err;
  }
  return Math.round(price);
}

function parseProductQuantity(value) {
  const quantity = Number(value);
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 1_000_000) {
    const err = new Error("Укажите корректный остаток");
    err.status = 400;
    throw err;
  }
  return quantity;
}

function parseProductDescription(value) {
  const description = String(value || "").trim();
  if (description.length > 4000) {
    const err = new Error("Описание слишком длинное");
    err.status = 400;
    throw err;
  }
  return description;
}

function removeUploadedFile(file) {
  if (!file?.path) return;
  try {
    if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
  } catch {
    /* ignore */
  }
}

async function verifyUploadedImage(file) {
  if (!file) return;
  try {
    const meta = await sharp(file.path, { failOn: "error" }).metadata();
    if (!["jpeg", "png", "webp", "gif"].includes(meta.format)) {
      throw new Error("unsupported");
    }
  } catch {
    removeUploadedFile(file);
    const err = new Error("Можно загружать только изображения: JPG, PNG, WEBP, GIF");
    err.status = 400;
    throw err;
  }
}

function imageUsedByOtherProduct(imageUrl, exceptId) {
  const image = String(imageUrl || "");
  if (!image) return false;
  return readProducts().some(
    (product) => String(product.id) !== String(exceptId || "") && String(product.image || "") === image
  );
}

function unlinkUploadIfUnused(imageUrl, exceptId) {
  if (!imageUrl || imageUsedByOtherProduct(imageUrl, exceptId)) return;
  const imgPath = resolveUploadPath(imageUrl);
  if (imgPath && fs.existsSync(imgPath)) fs.unlinkSync(imgPath);
}

function createAdminSession() {
  const exp = Date.now() + SESSION_TTL_MS;
  const nonce = crypto.randomBytes(16).toString("hex");
  const payload = `admin:${exp}:${nonce}`;
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("hex");
  return Buffer.from(JSON.stringify({ exp, nonce, sig }), "utf8").toString("base64url");
}

function isAdminToken(token) {
  if (!token || typeof token !== "string") return false;
  pruneRevokedTokens();
  if (revokedAdminTokens.has(token)) return false;
  try {
    const raw = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
    if (!raw || typeof raw.exp !== "number" || typeof raw.nonce !== "string" || typeof raw.sig !== "string") {
      return false;
    }
    if (Date.now() > raw.exp) return false;
    if (revokedTokensUntrusted) {
      const issuedAt = raw.exp - SESSION_TTL_MS;
      if (!(issuedAt >= revokedTokensUntrustedSince)) return false;
    }
    const payload = `admin:${raw.exp}:${raw.nonce}`;
    const expected = crypto.createHmac("sha256", SESSION_SECRET).update(payload).digest("hex");
    return safeEqualHex(raw.sig, expected);
  } catch {
    return false;
  }
}

function allowOrder(ip) {
  const now = Date.now();
  const bucket = orderRate.get(ip) || { count: 0, reset: now + 60_000 };
  if (now > bucket.reset) {
    bucket.count = 0;
    bucket.reset = now + 60_000;
  }
  bucket.count += 1;
  orderRate.set(ip, bucket);
  return bucket.count <= 12;
}

function allowLogin(ip) {
  const now = Date.now();
  const bucket = loginRate.get(ip) || { count: 0, reset: now + 15 * 60_000 };
  if (now > bucket.reset) {
    bucket.count = 0;
    bucket.reset = now + 15 * 60_000;
  }
  bucket.count += 1;
  loginRate.set(ip, bucket);
  return {
    ok: bucket.count <= 8,
    retryAfter: Math.max(1, Math.ceil((bucket.reset - now) / 1000)),
  };
}

function passwordsMatch(input, expected) {
  const left = crypto.createHash("sha256").update(String(input || ""), "utf8").digest();
  const right = crypto.createHash("sha256").update(String(expected || ""), "utf8").digest();
  return crypto.timingSafeEqual(left, right);
}

function requireAdmin(req, res, next) {
  const token = req.headers["x-admin-token"];
  if (!isAdminToken(token)) {
    return res.status(401).json({ error: "Нет доступа. Войдите в админку." });
  }
  return next();
}

function parseIncludeHidden(value, defaultValue) {
  if (value == null || value === "") return defaultValue;
  const normalized = String(value).trim().toLowerCase();
  if (normalized === "0" || normalized === "false" || normalized === "no") return false;
  return true;
}

function sendCatalogPdf(res, buffer, filename) {
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
  res.setHeader("Cache-Control", "no-store");
  return res.send(buffer);
}

function parseDocType(value) {
  return String(value || "").trim().toLowerCase() === "invoice" ? "invoice" : "order";
}

function parseFlag(value) {
  return String(value || "").trim() === "1";
}

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

async function buildCatalogPdf({ adminMode, includeHidden }) {
  const company = loadCompanyConfig(ROOT);
  const source = adminMode ? readProducts() : store.readVisibleProducts();
  const products = (adminMode && !includeHidden ? source.filter(isProductVisible) : source).slice().sort((a, b) => {
    return (b.createdAt || 0) - (a.createdAt || 0);
  });
  return renderCatalogPdf({
    products,
    company,
    resolveUploadPath,
    adminMode,
    includeHidden: adminMode ? includeHidden : false,
  });
}

app.get("/api/products", (_req, res) => {
  try {
    res.json(store.readVisibleProducts());
  } catch (error) {
    sendCaughtError(res, error, "Не удалось загрузить каталог");
  }
});

app.get("/api/products/pdf", async (_req, res) => {
  try {
    const buffer = await withPdfSlot(() => buildCatalogPdf({ adminMode: false, includeHidden: false }));
    return sendCatalogPdf(res, buffer, catalogFilename());
  } catch (error) {
    return sendCaughtError(res, error, "Не удалось сформировать каталог PDF");
  }
});

app.use(
  "/api/chat",
  createChatRouter(aiCore, { whatsappUrl: "https://wa.me/77777700915", store: chatStore })
);

app.get("/api/admin/chat-leads", requireAdmin, (_req, res) => {
  try {
    res.json(chatStore.listLeads());
  } catch (error) {
    sendCaughtError(res, error, "Не удалось загрузить заявки из чата");
  }
});

app.patch("/api/admin/chat-leads/:id", requireAdmin, (req, res) => {
  try {
    const ok = chatStore.updateLeadStatus(req.params.id, req.body && req.body.status);
    if (!ok) return res.status(404).json({ error: "Заявка не найдена" });
    return res.json({ ok: true });
  } catch (error) {
    return sendCaughtError(res, error, "Не удалось обновить заявку");
  }
});

app.get("/api/admin/company", requireAdmin, (_req, res) => {
  try {
    res.json(readCompanyEditorState(ROOT));
  } catch (error) {
    sendCaughtError(res, error, "Не удалось загрузить реквизиты продавца");
  }
});

app.put("/api/admin/company", requireAdmin, (req, res) => {
  try {
    res.json(saveCompanyConfig(ROOT, req.body || {}));
  } catch (error) {
    sendCaughtError(res, error, "Не удалось сохранить реквизиты продавца");
  }
});

app.get("/api/admin/products", requireAdmin, (_req, res) => {
  try {
    const products = readProducts().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    res.json(products);
  } catch (error) {
    sendCaughtError(res, error, "Не удалось загрузить товары");
  }
});

app.get("/api/admin/products/pdf", requireAdmin, async (req, res) => {
  try {
    const includeHidden = parseIncludeHidden(req.query.includeHidden, true);
    const buffer = await withPdfSlot(() => buildCatalogPdf({ adminMode: true, includeHidden }));
    return sendCatalogPdf(res, buffer, catalogFilename());
  } catch (error) {
    return sendCaughtError(res, error, "Не удалось сформировать каталог PDF");
  }
});

app.post("/api/orders", async (req, res) => {
  try {
    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const body = req.body || {};
    const customerName = String(body.customerName || "").trim();
    const customerPhone = normalizePhone(body.customerPhone);
    const source = body.source === "product" ? "product" : "cart";
    const rawItems = Array.isArray(body.items) ? body.items : [];
    const requestId = String(body.requestId || "").trim().slice(0, 80);

    if (!customerName || customerName.length < 2) {
      return res.status(400).json({ error: "Укажите имя" });
    }
    if (customerName.length > 80) {
      return res.status(400).json({ error: "Имя слишком длинное" });
    }
    if (!isValidKzPhone(customerPhone)) {
      return res.status(400).json({ error: "Укажите номер в формате +7 XXX XXX XX XX" });
    }
    if (!rawItems.length) {
      return res.status(400).json({ error: "Корзина пуста" });
    }
    if (rawItems.length > 40) {
      return res.status(400).json({ error: "Слишком много позиций в заказе" });
    }
    if (!requestId || requestId.length < 8) {
      return res.status(400).json({ error: "Обновите страницу и оформите заказ снова" });
    }

    const result = await withDataLock(() => store.runInTransaction(() => {
      const allowedCurrency = ["KZT", "RUB", "USD"];
      const products = readProducts();
      const existing = store.findOrderByRequestId(requestId);
      if (existing) {
        if (existing.deletedAt) {
          const err = new Error("Этот заказ уже был оформлен и затем отменён. Обновите страницу.");
          err.status = 409;
          throw err;
        }
        if (normalizePhone(existing.customerPhone) !== customerPhone) {
          const err = new Error("Этот заказ уже был оформлен. Обновите страницу.");
          err.status = 409;
          throw err;
        }
        return { order: existing, replayed: true };
      }
      if (!allowOrder(ip)) {
        const err = new Error("Слишком много заказов. Подождите минуту.");
        err.status = 429;
        throw err;
      }
      const openOrders = store
        .readActiveOrdersByPhone(customerPhone)
        .filter((order) => order && order.status !== "done");
      if (openOrders.length >= 5) {
        const err = new Error("С этого номера уже есть несколько необработанных заказов. Дождитесь ответа менеджера.");
        err.status = 429;
        throw err;
      }
      const catalogById = new Map(
        products
          .filter((product) => product && product.id && product.visible !== false)
          .map((product) => [String(product.id), product])
      );

      // Склеиваем одинаковые id, чтобы остаток считался по сумме позиций
      const qtyById = new Map();
      for (const raw of rawItems.slice(0, 40)) {
        const id = String(raw?.id || "").slice(0, 80);
        if (!id) continue;
        const qty = parseOrderQty(raw?.qty);
        qtyById.set(id, qtyById.get(id) || 0);
        const nextQty = qtyById.get(id) + qty;
        if (nextQty > 999) {
          const err = new Error("Количество должно быть целым числом от 1 до 999");
          err.status = 400;
          throw err;
        }
        qtyById.set(id, nextQty);
      }

      const items = [];
      for (const [id, qty] of qtyById.entries()) {
        const product = catalogById.get(id);
        if (!product) {
          const err = new Error(
            "Один из товаров больше недоступен. Обновите страницу и попробуйте снова."
          );
          err.status = 400;
          throw err;
        }
        const available = Math.max(0, Number(product.quantity) || 0);
        if (qty > available) {
          const err = new Error(
            available <= 0
              ? `«${product.name || "Товар"}» закончился`
              : `Недостаточно «${product.name || "Товар"}»: доступно ${available}`
          );
          err.status = 400;
          throw err;
        }
        const price = Math.max(0, Number(product.price) || 0);
        const currency = allowedCurrency.includes(product.currency) ? product.currency : "KZT";
        items.push({
          id,
          name: String(product.name || "Товар").trim().slice(0, 160) || "Товар",
          price,
          currency,
          qty,
          lineSum: price * qty,
        });
      }
      if (!items.length) {
        const err = new Error("Корзина пуста");
        err.status = 400;
        throw err;
      }

      const totals = {};
      items.forEach((item) => {
        totals[item.currency] = (totals[item.currency] || 0) + item.lineSum;
      });

      const order = {
        id: uuidv4(),
        customerName: customerName.slice(0, 80),
        customerPhone,
        items,
        totals,
        status: "new",
        source,
        createdAt: Date.now(),
      };
      if (requestId) order.requestId = requestId;

      adjustStock(products, items, -1);
      store.saveProducts(changedProducts(products, items));
      store.insertOrder(order);
      return { order, replayed: false };
    }));

    if (!result.replayed) {
      notifyNewOrder(result.order).catch((error) => {
        console.error("Order notify error:", error.message || error);
      });
    }

    return res.status(result.replayed ? 200 : 201).json({
      ok: true,
      id: result.order.id,
      items: publicOrderView(result.order).items,
      totals: publicOrderView(result.order).totals,
      replayed: Boolean(result.replayed),
    });
  } catch (error) {
    if (error && (error.status === 400 || error.status === 409 || error.status === 429)) {
      return res.status(error.status).json({ error: error.message });
    }
    return sendCaughtError(res, error, "Не удалось сохранить заказ");
  }
});

app.get("/api/admin/notify-status", requireAdmin, (_req, res) => {
  const channels = describeNotifyChannels();
  res.json({
    enabled: channels.length > 0,
    channels,
  });
});

app.get("/api/admin/orders", requireAdmin, (req, res) => {
  try {
    const includeDeleted = String(req.query.includeDeleted || "") === "1";
    res.json(store.readAdminOrders(includeDeleted));
  } catch (error) {
    sendCaughtError(res, error, "Не удалось загрузить заказы");
  }
});

app.get("/api/admin/orders/pdf", requireAdmin, async (req, res) => {
  try {
    const includeDeleted = parseFlag(req.query.includeDeleted);
    const orders = store.readAdminOrders(includeDeleted);
    const company = loadCompanyConfig(ROOT);
    const buffer = await withPdfSlot(() =>
      renderOrdersRegistryPdf({ orders, company, includeDeleted })
    );
    return sendCatalogPdf(res, buffer, ordersRegistryFilename());
  } catch (error) {
    return sendCaughtError(res, error, "Не удалось сформировать реестр заказов PDF");
  }
});

app.get("/api/admin/orders/:id/pdf", requireAdmin, async (req, res) => {
  try {
    const order = store.getOrderById(req.params.id);
    if (!order) throw httpError(404, "Заказ не найден");
    const includeDeleted = parseFlag(req.query.includeDeleted);
    if (order.deletedAt && !includeDeleted) throw httpError(404, "Заказ не найден");
    const docType = parseDocType(req.query.doc);
    const company = loadCompanyConfig(ROOT);
    if (docType === "invoice" && !sellerInvoiceReady(company)) {
      throw httpError(409, sellerInvoiceBlockReason(company));
    }
    const numberedOrder =
      docType === "invoice"
        ? await withDataLock(() => store.ensureOrderInvoiceNumber(order.id))
        : order;
    let buffer;
    try {
      buffer = await withPdfSlot(() => renderOrderPdf({ order: numberedOrder, company, docType }));
    } catch (error) {
      if (docType === "invoice") {
        console.error("Не удалось сформировать счёт-фактуру после выдачи номера:", {
          orderId: numberedOrder.id,
          invoiceNumber: numberedOrder.invoiceNumber,
          error: error && (error.message || error),
        });
      }
      throw error;
    }
    return sendCatalogPdf(res, buffer, orderPdfFilename(numberedOrder, docType));
  } catch (error) {
    return sendCaughtError(res, error, "Не удалось сформировать PDF заказа");
  }
});

app.get("/api/admin/clients", requireAdmin, (_req, res) => {
  try {
    res.json(buildClients(readOrders()));
  } catch (error) {
    sendCaughtError(res, error, "Не удалось загрузить клиентов");
  }
});

app.get("/api/admin/clients/:phone", requireAdmin, (req, res) => {
  try {
    const phone = normalizePhone(req.params.phone);
    if (!isValidKzPhone(phone)) {
      return res.status(400).json({ error: "Некорректный телефон" });
    }
    const orders = store.readActiveOrdersByPhone(phone);
    if (!orders.length) {
      return res.status(404).json({ error: "Клиент не найден" });
    }
    const [client] = buildClients(orders);
    return res.json({ ...client, orders });
  } catch (error) {
    return sendCaughtError(res, error, "Не удалось загрузить клиента");
  }
});

app.patch("/api/admin/clients/:phone", requireAdmin, async (req, res) => {
  try {
    const currentPhone = normalizePhone(req.params.phone);
    if (!isValidKzPhone(currentPhone)) {
      return res.status(400).json({ error: "Некорректный телефон" });
    }
    const body = req.body || {};
    const name = String(body.name || "").trim();
    const nextPhone = normalizePhone(body.phone);
    const bin = String(body.bin || "").replace(/\D/g, "");
    const address = String(body.address || "").trim();

    if (!name || name.length < 2) {
      return res.status(400).json({ error: "Укажите имя" });
    }
    if (name.length > 80) {
      return res.status(400).json({ error: "Имя слишком длинное" });
    }
    if (!isValidKzPhone(nextPhone)) {
      return res.status(400).json({ error: "Укажите номер в формате +7 XXX XXX XX XX" });
    }
    if (bin && !/^\d{12}$/.test(bin)) {
      return res.status(400).json({ error: "БИН или ИИН должен содержать 12 цифр" });
    }
    if (address.length > 240) {
      return res.status(400).json({ error: "Адрес слишком длинный" });
    }

    const client = await withDataLock(() =>
      store.runInTransaction(() => {
        const orders = store.readOrders();
        const owned = orders.filter((order) => normalizePhone(order.customerPhone) === currentPhone);
        if (!owned.length) {
          const err = new Error("Клиент не найден");
          err.status = 404;
          throw err;
        }
        if (nextPhone !== currentPhone) {
          const taken = orders.some((order) => normalizePhone(order.customerPhone) === nextPhone);
          if (taken) {
            const err = new Error("Этот телефон уже есть у другого клиента");
            err.status = 409;
            throw err;
          }
        }
        const updatedAt = Date.now();
        owned.forEach((order) => {
          store.saveOrder({
            ...order,
            customerName: name.slice(0, 80),
            customerPhone: nextPhone,
            customerBin: bin,
            customerAddress: address,
            updatedAt,
          });
        });
        store.saveClient({
          phone: nextPhone,
          name: name.slice(0, 80),
          bin,
          address,
          updatedAt,
        });
        if (nextPhone !== currentPhone) store.deleteClient(currentPhone);
        const active = store.readActiveOrdersByPhone(nextPhone);
        const source = active.length ? active : store.readOrders().filter((order) => normalizePhone(order.customerPhone) === nextPhone);
        const [nextClient] = buildClients(source);
        return { ...nextClient, orders: active.length ? active : source };
      })
    );
    return res.json(client);
  } catch (error) {
    return sendCaughtError(res, error, "Не удалось сохранить карточку клиента");
  }
});

app.get("/api/admin/export", requireAdmin, (_req, res) => {
  try {
    const products = readProducts();
    const orders = readOrders();
    const payload = {
      exportedAt: Date.now(),
      products,
      orders,
      clients: buildClients(orders),
    };
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="ns-capital-crm-${new Date().toISOString().slice(0, 10)}.json"`
    );
    return res.send(JSON.stringify(payload, null, 2));
  } catch (error) {
    return sendCaughtError(res, error, "Не удалось экспортировать данные");
  }
});

app.patch("/api/admin/orders/:id", requireAdmin, async (req, res) => {
  try {
    const body = req.body || {};
    const updated = await withDataLock(() =>
      store.runInTransaction(() => {
        const current = store.getOrderById(req.params.id);
        if (!current) {
          const err = new Error("Заказ не найден");
          err.status = 404;
          throw err;
        }

        const next = { ...current, updatedAt: Date.now() };

        if (body.restore === true || body.restore === "true") {
          if (!current.deletedAt) {
            const err = new Error("Заказ не в корзине");
            err.status = 400;
            throw err;
          }
          const products = readProducts();
          const byId = new Map(products.map((product) => [String(product.id), product]));
          for (const item of current.items || []) {
            const product = byId.get(String(item.id));
            const need = Math.max(0, Number(item.qty) || 0);
            const available = product ? Math.max(0, Number(product.quantity) || 0) : 0;
            if (!product || need > available) {
              const err = new Error(
                `Нельзя восстановить: не хватает «${item.name || "товара"}» на складе`
              );
              err.status = 400;
              throw err;
            }
          }
          adjustStock(products, current.items, -1);
          store.saveProducts(changedProducts(products, current.items));
          delete next.deletedAt;
        } else if (body.status !== undefined) {
          const nextStatus = String(body.status || "").trim();
          if (!["new", "done"].includes(nextStatus)) {
            const err = new Error("Некорректный статус");
            err.status = 400;
            throw err;
          }
          if (current.deletedAt) {
            const err = new Error("Сначала восстановите заказ из корзины");
            err.status = 400;
            throw err;
          }
          next.status = nextStatus;
        } else {
          const err = new Error("Нечего обновлять");
          err.status = 400;
          throw err;
        }

        store.saveOrder(next);
        return next;
      })
    );
    return res.json(updated);
  } catch (error) {
    return sendCaughtError(res, error, "Не удалось обновить заказ");
  }
});

app.delete("/api/admin/orders/:id", requireAdmin, async (req, res) => {
  try {
    const hard = String(req.query.hard || "") === "1";
    await withDataLock(() =>
      store.runInTransaction(() => {
        const current = store.getOrderById(req.params.id);
        if (!current) {
          const err = new Error("Заказ не найден");
          err.status = 404;
          throw err;
        }

        if (hard) {
          if (!current.deletedAt) {
            const products = readProducts();
            adjustStock(products, current.items, 1);
            store.saveProducts(changedProducts(products, current.items));
          }
          store.deleteOrderHard(current.id);
          return;
        }

        if (current.deletedAt) {
          return;
        }

        const products = readProducts();
        adjustStock(products, current.items, 1);
        store.saveProducts(changedProducts(products, current.items));
        store.saveOrder({
          ...current,
          deletedAt: Date.now(),
          updatedAt: Date.now(),
        });
      })
    );
    return res.json({ ok: true });
  } catch (error) {
    return sendCaughtError(res, error, "Не удалось удалить заказ");
  }
});

app.post("/api/admin/login", (req, res) => {
  const ip = req.ip || req.socket.remoteAddress || "unknown";
  const rate = allowLogin(ip);
  if (!rate.ok) {
    res.set("Retry-After", String(rate.retryAfter));
    return res.status(429).json({ error: "Слишком много попыток входа. Подождите и попробуйте снова." });
  }
  const password = String((req.body && req.body.password) || "");
  if (!password || !passwordsMatch(password, ADMIN_PASSWORD)) {
    return res.status(401).json({ error: "Неверный пароль" });
  }
  return res.json({ ok: true, token: createAdminSession() });
});

app.post("/api/admin/logout", (req, res) => {
  const token = req.headers["x-admin-token"];
  if (token && typeof token === "string") {
    try {
      const raw = JSON.parse(Buffer.from(token, "base64url").toString("utf8"));
      const exp = typeof raw?.exp === "number" ? raw.exp : Date.now() + 60_000;
      revokedAdminTokens.set(token, exp);
    } catch {
      revokedAdminTokens.set(token, Date.now() + 60_000);
    }
    try {
      persistRevokedTokens();
    } catch (error) {
      console.error("Не удалось сохранить отозванные сессии админки при выходе:", error.message || error);
      return res.status(500).json({
        error: "Сессия не отозвана на сервере. Повторите выход.",
      });
    }
  }
  return res.json({ ok: true });
});

function handleUpload(req, res, next) {
  upload.single("image")(req, res, (error) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      if (error.code === "LIMIT_FILE_SIZE") {
        return res.status(400).json({ error: "Файл слишком большой. Максимум 5 МБ." });
      }
      return res.status(400).json({ error: "Ошибка загрузки файла" });
    }
    return res.status(400).json({
      error: error.message || "Можно загружать только изображения: JPG, PNG, WEBP, GIF",
    });
  });
}

app.post("/api/admin/products", requireAdmin, handleUpload, async (req, res) => {
  try {
    await verifyUploadedImage(req.file);
    const { name, price, description, currency, quantity } = req.body;
    const product = await withDataLock(() => {
      const allowedCurrency = ["KZT", "RUB", "USD"];
      const now = Date.now();
      const created = {
        id: uuidv4(),
        name: parseProductName(name),
        price: parseProductPrice(price),
        currency: allowedCurrency.includes(currency) ? currency : "KZT",
        quantity: parseProductQuantity(quantity),
        description: parseProductDescription(description),
        image: req.file ? `/uploads/${req.file.filename}` : "",
        visible: true,
        createdAt: now,
        updatedAt: now,
      };
      return store.saveProduct(created);
    });
    return res.status(201).json(product);
  } catch (error) {
    if (req.file) removeUploadedFile(req.file);
    return sendCaughtError(res, error, error.message || "Ошибка сохранения");
  }
});

app.put("/api/admin/products/:id", requireAdmin, handleUpload, async (req, res) => {
  try {
    await verifyUploadedImage(req.file);
    const updated = await withDataLock(() => {
      const current = store.getProductById(req.params.id);
      if (!current) {
        const err = new Error("Товар не найден");
        err.status = 404;
        throw err;
      }

      const expectedUpdatedAt = Number(req.body.expectedUpdatedAt);
      if (!expectedUpdatedAt) {
        const err = new Error("Обновите страницу админки и сохраните товар снова");
        err.status = 409;
        throw err;
      }
      if (productRevision(current) !== expectedUpdatedAt) {
        const err = new Error(
          "Товар уже изменился, пока форма была открыта. Обновите список и проверьте остаток."
        );
        err.status = 409;
        throw err;
      }

      const { name, price, description, visible, currency, quantity } = req.body;
      const allowedCurrency = ["KZT", "RUB", "USD"];
      const product = {
        ...current,
        name: name !== undefined ? parseProductName(name) : current.name,
        price: price !== undefined ? parseProductPrice(price) : current.price,
        currency:
          currency !== undefined && allowedCurrency.includes(currency)
            ? currency
            : current.currency || "KZT",
        quantity:
          quantity !== undefined ? parseProductQuantity(quantity) : current.quantity ?? 0,
        description: description !== undefined ? parseProductDescription(description) : current.description,
        visible: visible !== undefined ? String(visible) !== "false" : current.visible,
        image: req.file ? `/uploads/${req.file.filename}` : current.image,
        updatedAt: Date.now(),
      };
      store.saveProduct(product);
      return { product, previousImage: current.image };
    });
    if (req.file && updated.previousImage && updated.previousImage !== updated.product.image) {
      try {
        unlinkUploadIfUnused(updated.previousImage, updated.product.id);
      } catch {
        /* keep saved product even if old image cannot be removed */
      }
    }
    return res.json(updated.product);
  } catch (error) {
    if (req.file) removeUploadedFile(req.file);
    return sendCaughtError(res, error, error.message || "Ошибка обновления");
  }
});

app.delete("/api/admin/products/:id", requireAdmin, async (req, res) => {
  try {
    const removed = await withDataLock(() => {
      const current = store.deleteProduct(req.params.id);
      if (!current) {
        const err = new Error("Товар не найден");
        err.status = 404;
        throw err;
      }
      return current;
    });
    if (removed?.image) {
      try {
        unlinkUploadIfUnused(removed.image, removed.id);
      } catch {
        /* product is already deleted */
      }
    }
    return res.json({ ok: true });
  } catch (error) {
    return sendCaughtError(res, error, "Не удалось удалить товар");
  }
});

app.all("/api/*", (_req, res) => {
  res.status(404).json({ error: "Не найдено" });
});

if (fs.existsSync(CLIENT_DIST)) {
  app.use(express.static(CLIENT_DIST));
}

app.get(["/admin.html", "/admin"], (_req, res) => {
  const index = path.join(CLIENT_DIST, "index.html");
  if (fs.existsSync(index)) return res.sendFile(index);
  return res.status(503).send("Соберите фронтенд: npm run build");
});

app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api/") || req.path.startsWith("/uploads/")) return next();
  const parts = String(req.path || "").split("/").filter(Boolean);
  if (parts.some((part) => part.startsWith("."))) return res.status(404).end();
  if (path.extname(req.path)) return res.status(404).end();
  const index = path.join(CLIENT_DIST, "index.html");
  if (fs.existsSync(index)) return res.sendFile(index);
  return res.status(503).send("Соберите фронтенд: npm run build");
});

const server = app.listen(PORT, HOST, () => {
  const aiReady = Boolean(process.env.OPENAI_API_KEY || process.env.GEMINI_API_KEY);
  const notifyChannels = describeNotifyChannels();
  console.log(`Сайт запущен:   http://localhost:${PORT}`);
  console.log(`Слушает:         ${HOST}:${PORT}`);
  console.log(`База данных:    SQLite ${store.dbFile}`);
  console.log(`Админка:        http://localhost:${PORT}/admin`);
  console.log("Пароль админки: значение ADMIN_PASSWORD из .env");
  console.log(
    aiReady
      ? "ИИ-чат:          подключён (OpenAI/Gemini)"
      : "ИИ-чат:          локальный консультант (добавьте OPENAI_API_KEY или GEMINI_API_KEY в .env)"
  );
  console.log(`Уведомления:     ${notifyChannels.join(", ")}`);
  if (HOST !== "127.0.0.1" && HOST !== "localhost") {
    console.log("Внимание: сайт открыт не только для localhost. Для внешней сети нужен HTTPS и reverse proxy.");
  }
});

server.on("error", (error) => {
  if (error && error.code === "EADDRINUSE") {
    console.error(`Порт ${PORT} уже занят. Закройте другой запуск сайта и попробуйте снова.`);
  } else {
    console.error("Ошибка запуска сервера:", error.message || error);
  }
  process.exit(1);
});


