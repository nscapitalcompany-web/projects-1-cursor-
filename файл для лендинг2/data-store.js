const fs = require("fs");
const path = require("path");

function loadSqlite() {
  try {
    return require("node:sqlite");
  } catch (error) {
    const sqliteError = new Error(
      "Для базы SQLite нужен Node.js 22 или новее. Установите актуальный Node.js и запустите сайт снова."
    );
    sqliteError.code = "SQLITE_UNAVAILABLE";
    sqliteError.cause = error;
    throw sqliteError;
  }
}

function createDataStore(rootDir) {
  const { DatabaseSync } = loadSqlite();
  const dataDir = path.join(rootDir, "data");
  const dbFile = path.join(dataDir, "shop.sqlite");
  const productsFile = path.join(dataDir, "products.json");
  const ordersFile = path.join(dataDir, "orders.json");
  const journalFile = path.join(dataDir, "store-journal.json");
  const backupDir = path.join(dataDir, "json-backup-before-sqlite");
  const markerFile = path.join(dataDir, "sqlite-migrated.json");
  const dbBackupFile = `${dbFile}.bak`;
  const lockFile = path.join(dataDir, "server.lock");

  fs.mkdirSync(dataDir, { recursive: true });

  let db = null;
  let txDepth = 0;
  let backupTimer = null;
  let writesSinceBackup = 0;
  const BACKUP_DELAY_MS = 2000;
  const BACKUP_EVERY_WRITES = 25;

  function isPidAlive(pid) {
    const value = Number(pid);
    if (!Number.isInteger(value) || value <= 0) return false;
    try {
      process.kill(value, 0);
      return true;
    } catch (error) {
      return Boolean(error && error.code === "EPERM");
    }
  }

  function readLock() {
    try {
      return JSON.parse(fs.readFileSync(lockFile, "utf8"));
    } catch {
      return null;
    }
  }

  function acquireProcessLock(port) {
    const payload = JSON.stringify(
      { pid: process.pid, port: Number(port) || 0, startedAt: Date.now() },
      null,
      2
    );

    for (let attempt = 0; attempt < 8; attempt += 1) {
      try {
        const fd = fs.openSync(lockFile, "wx");
        try {
          fs.writeFileSync(fd, payload, "utf8");
        } finally {
          fs.closeSync(fd);
        }
        return;
      } catch (error) {
        if (!error || error.code !== "EEXIST") throw error;
        const existing = readLock();
        if (existing && isPidAlive(existing.pid) && Number(existing.pid) !== process.pid) {
          const lockedPort = existing.port ? ` на порту ${existing.port}` : "";
          const lockError = new Error(
            `Сайт уже запущен${lockedPort}. Закройте предыдущее окно и попробуйте снова.`
          );
          lockError.code = "STORE_LOCKED";
          throw lockError;
        }
        if (!existing) {
          try {
            const ageMs = Date.now() - fs.statSync(lockFile).mtimeMs;
            if (ageMs < 5000) continue;
          } catch {
            continue;
          }
        }
        try {
          fs.unlinkSync(lockFile);
        } catch {
          /* retry create */
        }
      }
    }

    const lockError = new Error("Не удалось получить доступ к данным сайта. Попробуйте снова.");
    lockError.code = "STORE_LOCKED";
    throw lockError;
  }

  function releaseProcessLock() {
    try {
      const existing = readLock();
      if (!existing || Number(existing.pid) === process.pid) {
        fs.unlinkSync(lockFile);
      }
    } catch {
      /* ignore */
    }
  }

  function dataError(message, cause) {
    const error = new Error(message);
    error.code = "DATA_CORRUPT";
    error.status = 503;
    if (cause) error.cause = cause;
    return error;
  }

  function sqliteJournalMode() {
    const requested = String(process.env.SQLITE_JOURNAL_MODE || "WAL").trim().toUpperCase();
    return requested === "DELETE" || requested === "TRUNCATE" ? requested : "WAL";
  }

  function configureSqlite(database) {
    const journalMode = sqliteJournalMode();
    if (journalMode !== "WAL") database.exec("PRAGMA mmap_size = 0");
    database.exec(`PRAGMA journal_mode = ${journalMode}`);
  }

  function checkpointIfWal(database) {
    const row = database.prepare("PRAGMA journal_mode").get();
    const mode = String((row && (row.journal_mode || Object.values(row)[0])) || "").toLowerCase();
    if (mode === "wal") database.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  }

  function openDb() {
    if (db) return db;
    db = new DatabaseSync(dbFile);
    configureSqlite(db);
    db.exec("PRAGMA foreign_keys = ON");
    db.exec("PRAGMA busy_timeout = 5000");
    db.exec("PRAGMA synchronous = FULL");
    return db;
  }

  function closeStore() {
    flushBackup();
    if (!db) return;
    try {
      checkpointIfWal(db);
    } catch {
      /* ignore */
    }
    try {
      db.close();
    } catch {
      /* ignore */
    }
    db = null;
  }

  const SCHEMA_VERSION = "2";

  function productsTableSql(tableName) {
    return `
      CREATE TABLE IF NOT EXISTS ${tableName} (
        id TEXT PRIMARY KEY NOT NULL,
        name TEXT NOT NULL CHECK (length(trim(name)) >= 1),
        price INTEGER NOT NULL DEFAULT 0 CHECK (price >= 0),
        currency TEXT NOT NULL DEFAULT 'KZT' CHECK (currency IN ('KZT', 'RUB', 'USD')),
        quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
        description TEXT NOT NULL DEFAULT '',
        image TEXT NOT NULL DEFAULT '',
        visible INTEGER NOT NULL DEFAULT 1 CHECK (visible IN (0, 1)),
        is_bundle INTEGER NOT NULL DEFAULT 0 CHECK (is_bundle IN (0, 1)),
        created_at INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL DEFAULT 0,
        sort_index INTEGER NOT NULL DEFAULT 0,
        payload TEXT NOT NULL CHECK (json_valid(payload))
      )
    `;
  }

  function ordersTableSql(tableName) {
    return `
      CREATE TABLE IF NOT EXISTS ${tableName} (
        id TEXT PRIMARY KEY NOT NULL,
        customer_name TEXT NOT NULL CHECK (length(trim(customer_name)) >= 1),
        customer_phone TEXT NOT NULL CHECK (customer_phone GLOB '7[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'),
        status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'done')),
        source TEXT NOT NULL DEFAULT 'cart' CHECK (source IN ('cart', 'product')),
        request_id TEXT,
        invoice_number INTEGER NOT NULL CHECK (invoice_number > 0),
        created_at INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL DEFAULT 0,
        deleted_at INTEGER,
        sort_index INTEGER NOT NULL DEFAULT 0,
        payload TEXT NOT NULL CHECK (json_valid(payload))
      )
    `;
  }

  function orderItemsTableSql(tableName) {
    return `
      CREATE TABLE IF NOT EXISTS ${tableName} (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id TEXT NOT NULL,
        product_id TEXT NOT NULL CHECK (length(trim(product_id)) >= 1),
        name TEXT NOT NULL CHECK (length(trim(name)) >= 1),
        price INTEGER NOT NULL DEFAULT 0 CHECK (price >= 0),
        currency TEXT NOT NULL DEFAULT 'KZT' CHECK (currency IN ('KZT', 'RUB', 'USD')),
        qty INTEGER NOT NULL DEFAULT 1 CHECK (qty >= 1),
        line_sum INTEGER NOT NULL DEFAULT 0 CHECK (line_sum >= 0),
        position INTEGER NOT NULL DEFAULT 0 CHECK (position >= 0),
        FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
      )
    `;
  }

  function clientsTableSql() {
    return `
      CREATE TABLE IF NOT EXISTS clients (
        phone TEXT PRIMARY KEY NOT NULL CHECK (phone GLOB '7[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]'),
        name TEXT NOT NULL CHECK (length(trim(name)) >= 1),
        bin TEXT NOT NULL DEFAULT '',
        address TEXT NOT NULL DEFAULT '',
        updated_at INTEGER NOT NULL DEFAULT 0
      )
    `;
  }

  function createShopIndexes() {
    openDb().exec(`
      CREATE INDEX IF NOT EXISTS idx_orders_phone ON orders(customer_phone);
      CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at);
      CREATE INDEX IF NOT EXISTS idx_orders_deleted_at ON orders(deleted_at);
      CREATE INDEX IF NOT EXISTS idx_products_visible ON products(visible);
      CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);
    `);
    if (columnExists("orders", "invoice_number")) {
      openDb().exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_invoice_number ON orders(invoice_number);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_request_id_unique
          ON orders(request_id) WHERE request_id IS NOT NULL AND request_id != '';
      `);
    }
  }

  function initSchema() {
    openDb().exec(`
      CREATE TABLE IF NOT EXISTS meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      ${productsTableSql("products")};
      ${ordersTableSql("orders")};
      ${orderItemsTableSql("order_items")};
      ${clientsTableSql()};
    `);
    createShopIndexes();
  }

  function tableExists(name) {
    const row = openDb()
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(name);
    return Boolean(row);
  }

  function columnExists(table, column) {
    if (!tableExists(table)) return false;
    return openDb()
      .prepare(`PRAGMA table_info(${table})`)
      .all()
      .some((col) => col.name === column);
  }

  function schemaNeedsUpgrade() {
    if (!tableExists("products") || !tableExists("orders") || !tableExists("order_items")) {
      return false;
    }
    return !columnExists("orders", "invoice_number") || !tableExists("clients");
  }

  function migrateSchemaIfNeeded() {
    if (!schemaNeedsUpgrade()) {
      if (getMeta("schema_version") !== SCHEMA_VERSION) setMeta("schema_version", SCHEMA_VERSION);
      openDb().exec(clientsTableSql());
      createShopIndexes();
      return;
    }

    const database = openDb();
    database.exec("PRAGMA foreign_keys = OFF");
    database.exec("BEGIN IMMEDIATE");
    try {
      database.exec("DROP TABLE IF EXISTS order_items_v2");
      database.exec("DROP TABLE IF EXISTS orders_v2");
      database.exec("DROP TABLE IF EXISTS products_v2");
      database.exec(productsTableSql("products_v2"));
      database.exec(ordersTableSql("orders_v2"));
      database.exec(`
        CREATE TABLE IF NOT EXISTS order_items_v2 (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          order_id TEXT NOT NULL,
          product_id TEXT NOT NULL CHECK (length(trim(product_id)) >= 1),
          name TEXT NOT NULL CHECK (length(trim(name)) >= 1),
          price INTEGER NOT NULL DEFAULT 0 CHECK (price >= 0),
          currency TEXT NOT NULL DEFAULT 'KZT' CHECK (currency IN ('KZT', 'RUB', 'USD')),
          qty INTEGER NOT NULL DEFAULT 1 CHECK (qty >= 1),
          line_sum INTEGER NOT NULL DEFAULT 0 CHECK (line_sum >= 0),
          position INTEGER NOT NULL DEFAULT 0 CHECK (position >= 0),
          FOREIGN KEY (order_id) REFERENCES orders_v2(id) ON DELETE CASCADE
        )
      `);
      database.exec(clientsTableSql());

      const products = database.prepare("SELECT * FROM products").all();
      const insertProduct = database.prepare(`
        INSERT INTO products_v2 (
          id, name, price, currency, quantity, description, image, visible, is_bundle,
          created_at, updated_at, sort_index, payload
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of products) {
        const payload = parsePayload(row, "каталог товаров");
        insertProduct.run(
          String(row.id),
          String(row.name || payload.name || "Товар"),
          Math.max(0, Math.round(Number(row.price) || 0)),
          ["KZT", "RUB", "USD"].includes(row.currency) ? row.currency : "KZT",
          Math.max(0, Math.round(Number(row.quantity) || 0)),
          String(row.description || ""),
          String(row.image || ""),
          Number(row.visible) === 0 ? 0 : 1,
          Number(row.is_bundle) === 1 ? 1 : 0,
          Number(row.created_at) || 0,
          Number(row.updated_at) || 0,
          Number(row.sort_index) || 0,
          JSON.stringify(payload)
        );
      }

      const orders = database.prepare("SELECT * FROM orders").all();
      const insertOrder = database.prepare(`
        INSERT INTO orders_v2 (
          id, customer_name, customer_phone, status, source, request_id, invoice_number,
          created_at, updated_at, deleted_at, sort_index, payload
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      let maxInvoice = 0;
      const preparedOrders = orders.map((row) => {
        const payload = parsePayload(row, "заказы");
        const invoice = Number(payload.invoiceNumber);
        const invoiceNumber = Number.isInteger(invoice) && invoice > 0 ? invoice : 0;
        if (invoiceNumber > maxInvoice) maxInvoice = invoiceNumber;
        return { row, payload, invoiceNumber };
      });
      for (const item of preparedOrders) {
        if (item.invoiceNumber) continue;
        maxInvoice += 1;
        item.invoiceNumber = maxInvoice;
        item.payload.invoiceNumber = maxInvoice;
      }
      for (const item of preparedOrders) {
        const row = item.row;
        const payload = item.payload;
        const invoiceNumber = item.invoiceNumber;
        insertOrder.run(
          String(row.id),
          String(row.customer_name || payload.customerName || "Клиент"),
          String(row.customer_phone || payload.customerPhone || ""),
          ["new", "done"].includes(row.status) ? row.status : "new",
          ["cart", "product"].includes(row.source) ? row.source : "cart",
          row.request_id ? String(row.request_id) : null,
          invoiceNumber,
          Number(row.created_at) || 0,
          Number(row.updated_at) || 0,
          row.deleted_at == null ? null : Number(row.deleted_at),
          Number(row.sort_index) || 0,
          JSON.stringify(payload)
        );
      }

      if (tableExists("order_items")) {
        const items = database.prepare("SELECT * FROM order_items").all();
        const insertItem = database.prepare(`
          INSERT INTO order_items_v2 (
            order_id, product_id, name, price, currency, qty, line_sum, position
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `);
        for (const item of items) {
          insertItem.run(
            String(item.order_id),
            String(item.product_id || "unknown"),
            String(item.name || "Товар"),
            Math.max(0, Math.round(Number(item.price) || 0)),
            ["KZT", "RUB", "USD"].includes(item.currency) ? item.currency : "KZT",
            Math.max(1, Math.round(Number(item.qty) || 1)),
            Math.max(0, Math.round(Number(item.line_sum) || 0)),
            Math.max(0, Number(item.position) || 0)
          );
        }
      }

      database.exec("DROP TABLE IF EXISTS order_items");
      database.exec("DROP TABLE IF EXISTS orders");
      database.exec("DROP TABLE IF EXISTS products");
      database.exec("ALTER TABLE products_v2 RENAME TO products");
      database.exec("ALTER TABLE orders_v2 RENAME TO orders");
      database.exec("ALTER TABLE order_items_v2 RENAME TO order_items");
      database.exec("COMMIT");
    } catch (error) {
      try {
        database.exec("ROLLBACK");
      } catch {
        /* keep original migrate error */
      }
      database.exec("PRAGMA foreign_keys = ON");
      throw dataError("Не удалось обновить схему SQLite магазина.", error);
    }

    database.exec("PRAGMA foreign_keys = ON");
    const fkProblems = database.prepare("PRAGMA foreign_key_check").all();
    if (fkProblems.length) {
      throw dataError("После обновления схемы SQLite найдены нарушенные связи.");
    }
    createShopIndexes();
    setMeta("schema_version", SCHEMA_VERSION);
  }

  function getMeta(key) {
    const row = openDb().prepare("SELECT value FROM meta WHERE key = ?").get(key);
    return row ? String(row.value) : "";
  }

  function setMeta(key, value) {
    openDb()
      .prepare(
        "INSERT INTO meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
      )
      .run(key, String(value));
  }

  function parseArrayFile(filePath, label) {
    if (!fs.existsSync(filePath)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
      if (!Array.isArray(parsed)) throw new Error("not-array");
      return parsed;
    } catch (error) {
      throw dataError(
        `Не удалось прочитать ${label}. Данные не изменены, чтобы ничего не потерять.`,
        error
      );
    }
  }

  function readLegacySnapshot() {
    let products = parseArrayFile(productsFile, "каталога товаров");
    let orders = parseArrayFile(ordersFile, "заказов");

    if (fs.existsSync(journalFile)) {
      try {
        const journal = JSON.parse(fs.readFileSync(journalFile, "utf8"));
        if (journal && Array.isArray(journal.products) && Array.isArray(journal.orders)) {
          products = journal.products;
          orders = journal.orders;
        }
      } catch {
        if (!products || !orders) {
          throw dataError(
            "Не удалось восстановить данные магазина. Файлы не перезаписаны пустым списком."
          );
        }
      }
    }

    return {
      products: products || [],
      orders: orders || [],
      hadProductsFile: products !== null,
      hadOrdersFile: orders !== null,
    };
  }

  function backupLegacyJson() {
    fs.mkdirSync(backupDir, { recursive: true });
    for (const filePath of [productsFile, ordersFile, journalFile]) {
      if (!fs.existsSync(filePath)) continue;
      fs.copyFileSync(filePath, path.join(backupDir, path.basename(filePath)));
    }
  }

  function parsePayload(row, label) {
    try {
      const parsed = JSON.parse(row.payload);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("bad-payload");
      }
      return parsed;
    } catch (error) {
      throw dataError(`Не удалось прочитать ${label} из SQLite.`, error);
    }
  }

  function readPayloads(sql, params, label) {
    try {
      return openDb()
        .prepare(sql)
        .all(...params)
        .map((row) => parsePayload(row, label));
    } catch (error) {
      if (error && error.code === "DATA_CORRUPT") throw error;
      throw dataError(`Не удалось прочитать ${label} из SQLite.`, error);
    }
  }

  function readProducts() {
    return readPayloads(
      "SELECT payload FROM products ORDER BY sort_index ASC, created_at ASC",
      [],
      "каталог товаров"
    );
  }

  function readVisibleProducts() {
    return readPayloads(
      "SELECT payload FROM products WHERE visible = 1 ORDER BY created_at DESC",
      [],
      "каталог товаров"
    );
  }

  function getProductById(id) {
    try {
      const row = openDb().prepare("SELECT payload FROM products WHERE id = ?").get(String(id));
      return row ? parsePayload(row, "каталог товаров") : null;
    } catch (error) {
      if (error && error.code === "DATA_CORRUPT") throw error;
      throw dataError("Не удалось прочитать каталог товаров из SQLite.", error);
    }
  }

  function readOrders() {
    return readPayloads(
      "SELECT payload FROM orders ORDER BY sort_index ASC, created_at ASC",
      [],
      "заказы"
    );
  }

  function readAdminOrders(includeDeleted) {
    if (includeDeleted) {
      return readPayloads(
        "SELECT payload FROM orders ORDER BY created_at DESC",
        [],
        "заказы"
      );
    }
    return readPayloads(
      "SELECT payload FROM orders WHERE deleted_at IS NULL ORDER BY created_at DESC",
      [],
      "заказы"
    );
  }

  function readActiveOrdersByPhone(phone) {
    return readPayloads(
      "SELECT payload FROM orders WHERE customer_phone = ? AND deleted_at IS NULL ORDER BY created_at DESC",
      [String(phone)],
      "заказы"
    );
  }

  function getOrderById(id) {
    try {
      const row = openDb().prepare("SELECT payload FROM orders WHERE id = ?").get(String(id));
      return row ? parsePayload(row, "заказы") : null;
    } catch (error) {
      if (error && error.code === "DATA_CORRUPT") throw error;
      throw dataError("Не удалось прочитать заказы из SQLite.", error);
    }
  }

  function findActiveOrderByRequestId(requestId) {
    return findOrderByRequestId(requestId, true);
  }

  function findOrderByRequestId(requestId, activeOnly = false) {
    const value = String(requestId || "").trim();
    if (!value) return null;
    try {
      const row = openDb()
        .prepare(
          activeOnly
            ? "SELECT payload FROM orders WHERE request_id = ? AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 1"
            : "SELECT payload FROM orders WHERE request_id = ? ORDER BY created_at DESC LIMIT 1"
        )
        .get(value);
      return row ? parsePayload(row, "заказы") : null;
    } catch (error) {
      if (error && error.code === "DATA_CORRUPT") throw error;
      throw dataError("Не удалось прочитать заказы из SQLite.", error);
    }
  }

  function productValues(product, sortIndex) {
    if (!product || !product.id) {
      throw new Error("У товара нет идентификатора");
    }
    return [
      String(product.id),
      String(product.name || "Товар"),
      Math.max(0, Math.round(Number(product.price) || 0)),
      ["KZT", "RUB", "USD"].includes(product.currency) ? product.currency : "KZT",
      Math.max(0, Math.round(Number(product.quantity) || 0)),
      String(product.description || ""),
      String(product.image || ""),
      product.visible === false ? 0 : 1,
      product.isBundle ? 1 : 0,
      Number(product.createdAt) || 0,
      Number(product.updatedAt || product.createdAt) || 0,
      sortIndex,
      JSON.stringify(product),
    ];
  }

  function orderValues(order, sortIndex) {
    if (!order || !order.id) {
      throw new Error("У заказа нет идентификатора");
    }
    const invoiceNumber = Number(order.invoiceNumber);
    if (!Number.isInteger(invoiceNumber) || invoiceNumber <= 0) {
      throw new Error("У заказа нет номера счёта");
    }
    return [
      String(order.id),
      String(order.customerName || "").trim() || "Клиент",
      String(order.customerPhone || ""),
      ["new", "done"].includes(order.status) ? order.status : "new",
      order.source === "product" ? "product" : "cart",
      order.requestId ? String(order.requestId) : null,
      invoiceNumber,
      Number(order.createdAt) || 0,
      Number(order.updatedAt || order.createdAt) || 0,
      order.deletedAt ? Number(order.deletedAt) : null,
      sortIndex,
      JSON.stringify(order),
    ];
  }

  function nextSortIndex(table) {
    const row = openDb().prepare(`SELECT COALESCE(MAX(sort_index), -1) AS max_index FROM ${table}`).get();
    return Number(row.max_index) + 1;
  }

  function upsertProductRow(product, sortIndex) {
    openDb()
      .prepare(
        `INSERT INTO products (
          id, name, price, currency, quantity, description, image, visible, is_bundle,
          created_at, updated_at, sort_index, payload
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          price = excluded.price,
          currency = excluded.currency,
          quantity = excluded.quantity,
          description = excluded.description,
          image = excluded.image,
          visible = excluded.visible,
          is_bundle = excluded.is_bundle,
          created_at = excluded.created_at,
          updated_at = excluded.updated_at,
          payload = excluded.payload`
      )
      .run(...productValues(product, sortIndex));
  }

  function replaceOrderItems(order) {
    const database = openDb();
    database.prepare("DELETE FROM order_items WHERE order_id = ?").run(String(order.id));
    const insertItem = database.prepare(`
      INSERT INTO order_items (
        order_id, product_id, name, price, currency, qty, line_sum, position
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    (order.items || []).forEach((item, itemIndex) => {
      insertItem.run(
        String(order.id),
        String(item.id || ""),
        String(item.name || "Товар"),
        Math.max(0, Math.round(Number(item.price) || 0)),
        ["KZT", "RUB", "USD"].includes(item.currency) ? item.currency : "KZT",
        Math.max(1, Math.round(Number(item.qty) || 1)),
        Math.max(0, Math.round(Number(item.lineSum) || 0)),
        itemIndex
      );
    });
  }

  function upsertOrderRow(order, sortIndex) {
    openDb()
      .prepare(
        `INSERT INTO orders (
          id, customer_name, customer_phone, status, source, request_id, invoice_number,
          created_at, updated_at, deleted_at, sort_index, payload
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          customer_name = excluded.customer_name,
          customer_phone = excluded.customer_phone,
          status = excluded.status,
          source = excluded.source,
          request_id = excluded.request_id,
          invoice_number = excluded.invoice_number,
          created_at = excluded.created_at,
          updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at,
          payload = excluded.payload`
      )
      .run(...orderValues(order, sortIndex));
    replaceOrderItems(order);
    syncClientFromOrder(order);
  }

  function withTransaction(fn) {
    const database = openDb();
    const nested = txDepth > 0;
    if (!nested) database.exec("BEGIN IMMEDIATE");
    txDepth += 1;
    try {
      const result = fn();
      txDepth -= 1;
      if (!nested) {
        database.exec("COMMIT");
        scheduleBackup();
      }
      return result;
    } catch (error) {
      txDepth -= 1;
      if (!nested) {
        try {
          database.exec("ROLLBACK");
        } catch {
          /* keep original write error */
        }
      }
      if (error && (error.status || error.code === "DATA_CORRUPT")) throw error;
      throw dataError("Не удалось сохранить данные магазина в SQLite.", error);
    }
  }

  function runInTransaction(fn) {
    return withTransaction(fn);
  }

  function saveProduct(product) {
    return withTransaction(() => {
      const existing = openDb().prepare("SELECT sort_index FROM products WHERE id = ?").get(String(product.id));
      const sortIndex = existing ? Number(existing.sort_index) : nextSortIndex("products");
      upsertProductRow(product, sortIndex);
      return product;
    });
  }

  function saveProducts(products) {
    return withTransaction(() => {
      for (const product of products || []) {
        const existing = openDb().prepare("SELECT sort_index FROM products WHERE id = ?").get(String(product.id));
        if (!existing) {
          const err = new Error("Товар не найден");
          err.status = 404;
          throw err;
        }
        upsertProductRow(product, Number(existing.sort_index));
      }
      return products;
    });
  }

  function deleteProduct(id) {
    return withTransaction(() => {
      const current = getProductById(id);
      if (!current) return null;
      openDb().prepare("DELETE FROM products WHERE id = ?").run(String(id));
      return current;
    });
  }

  function positiveInvoiceNumber(value) {
    const number = Number(value);
    return Number.isInteger(number) && number > 0 ? number : 0;
  }

  function nextInvoiceNumber() {
    const next = positiveInvoiceNumber(getMeta("invoice_seq")) + 1;
    setMeta("invoice_seq", String(next));
    return next;
  }

  function assignInvoiceNumber(order) {
    if (positiveInvoiceNumber(order.invoiceNumber)) {
      const current = positiveInvoiceNumber(getMeta("invoice_seq"));
      if (order.invoiceNumber > current) setMeta("invoice_seq", String(order.invoiceNumber));
      return order;
    }
    order.invoiceNumber = nextInvoiceNumber();
    return order;
  }

  function ensureInvoiceNumbers() {
    return withTransaction(() => {
      const orders = readOrders()
        .slice()
        .sort((a, b) => {
          const byDate = (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
          if (byDate) return byDate;
          return String(a.id).localeCompare(String(b.id));
        });
      let max = positiveInvoiceNumber(getMeta("invoice_seq"));
      for (const order of orders) {
        max = Math.max(max, positiveInvoiceNumber(order.invoiceNumber));
      }
      for (const order of orders) {
        if (positiveInvoiceNumber(order.invoiceNumber)) continue;
        max += 1;
        order.invoiceNumber = max;
        const existing = openDb().prepare("SELECT sort_index FROM orders WHERE id = ?").get(String(order.id));
        if (!existing) continue;
        upsertOrderRow(order, Number(existing.sort_index));
      }
      if (max > 0) setMeta("invoice_seq", String(max));
      return max;
    });
  }

  function ensureOrderInvoiceNumber(id) {
    return withTransaction(() => {
      const order = getOrderById(id);
      if (!order) {
        const err = new Error("Заказ не найден");
        err.status = 404;
        throw err;
      }
      if (positiveInvoiceNumber(order.invoiceNumber)) return order;
      assignInvoiceNumber(order);
      const existing = openDb().prepare("SELECT sort_index FROM orders WHERE id = ?").get(String(order.id));
      upsertOrderRow(order, Number(existing.sort_index));
      return order;
    });
  }

  function insertOrder(order) {
    return withTransaction(() => {
      assignInvoiceNumber(order);
      upsertOrderRow(order, nextSortIndex("orders"));
      return order;
    });
  }

  function saveOrder(order) {
    return withTransaction(() => {
      const existing = openDb().prepare("SELECT sort_index FROM orders WHERE id = ?").get(String(order.id));
      if (!existing) {
        const err = new Error("Заказ не найден");
        err.status = 404;
        throw err;
      }
      upsertOrderRow(order, Number(existing.sort_index));
      return order;
    });
  }

  function deleteOrderHard(id) {
    return withTransaction(() => {
      const current = getOrderById(id);
      if (!current) return null;
      openDb().prepare("DELETE FROM orders WHERE id = ?").run(String(id));
      pruneClientIfOrphan(current.customerPhone);
      return current;
    });
  }

  function clientFromRow(row) {
    if (!row) return null;
    return {
      phone: String(row.phone || ""),
      name: String(row.name || ""),
      bin: String(row.bin || ""),
      address: String(row.address || ""),
      updatedAt: Number(row.updated_at) || 0,
    };
  }

  function getClientByPhone(phone) {
    const value = String(phone || "").trim();
    if (!value) return null;
    const row = openDb()
      .prepare("SELECT phone, name, bin, address, updated_at FROM clients WHERE phone = ?")
      .get(value);
    return clientFromRow(row);
  }

  function readClients() {
    return openDb()
      .prepare("SELECT phone, name, bin, address, updated_at FROM clients ORDER BY updated_at DESC")
      .all()
      .map(clientFromRow);
  }

  function upsertClientRow(client) {
    const phone = String((client && client.phone) || "").trim();
    const name = String((client && client.name) || "").trim() || "Клиент";
    if (!phone) return null;
    openDb()
      .prepare(
        `INSERT INTO clients (phone, name, bin, address, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(phone) DO UPDATE SET
           name = excluded.name,
           bin = excluded.bin,
           address = excluded.address,
           updated_at = excluded.updated_at`
      )
      .run(
        phone,
        name.slice(0, 80),
        String((client && client.bin) || "").replace(/\D/g, "").slice(0, 12),
        String((client && client.address) || "").trim().slice(0, 240),
        Number((client && client.updatedAt) || Date.now())
      );
    return getClientByPhone(phone);
  }

  function saveClient(client) {
    return withTransaction(() => upsertClientRow(client));
  }

  function syncClientFromOrder(order) {
    if (!order) return;
    const phone = String(order.customerPhone || "").trim();
    if (!phone) return;
    const current = getClientByPhone(phone);
    const incomingUpdated = Number(order.updatedAt || order.createdAt) || Date.now();
    if (current && current.updatedAt > incomingUpdated) return;
    upsertClientRow({
      phone,
      name: order.customerName || (current && current.name) || "Клиент",
      bin: order.customerBin || order.customerIin || (current && current.bin) || "",
      address: order.customerAddress || (current && current.address) || "",
      updatedAt: incomingUpdated,
    });
  }

  function pruneClientIfOrphan(phone) {
    const value = String(phone || "").trim();
    if (!value) return;
    const row = openDb().prepare("SELECT COUNT(*) AS n FROM orders WHERE customer_phone = ?").get(value);
    if (Number(row && row.n) > 0) return;
    openDb().prepare("DELETE FROM clients WHERE phone = ?").run(value);
  }

  function deleteClient(phone) {
    return withTransaction(() => {
      pruneClientIfOrphan(phone);
      return true;
    });
  }

  function rebuildClientsFromOrders() {
    return withTransaction(() => {
      const orders = readOrders()
        .slice()
        .sort(
          (a, b) =>
            (Number(a.updatedAt || a.createdAt) || 0) - (Number(b.updatedAt || b.createdAt) || 0)
        );
      openDb().exec("DELETE FROM clients");
      for (const order of orders) {
        syncClientFromOrder(order);
      }
      return readClients();
    });
  }

  function reconcileLegacyOpenOrderStock() {
    if (getMeta("stock_reconciled_legacy_orders") === "1") return [];
    return withTransaction(() => {
      const reserved = new Map();
      for (const order of readOrders()) {
        if (!order || order.deletedAt || order.requestId) continue;
        for (const item of order.items || []) {
          const id = String(item.id || "");
          if (!id) continue;
          reserved.set(id, (reserved.get(id) || 0) + Math.max(0, Number(item.qty) || 0));
        }
      }
      const changed = [];
      for (const product of readProducts()) {
        const need = reserved.get(String(product.id)) || 0;
        if (!need) continue;
        const current = Math.max(0, Number(product.quantity) || 0);
        const next = Math.max(0, current - need);
        if (next === current) continue;
        product.quantity = next;
        product.updatedAt = Date.now();
        const existing = openDb().prepare("SELECT sort_index FROM products WHERE id = ?").get(String(product.id));
        if (!existing) continue;
        upsertProductRow(product, Number(existing.sort_index));
        changed.push({ id: product.id, from: current, to: next });
      }
      setMeta("stock_reconciled_legacy_orders", "1");
      if (changed.length) {
        console.log(
          `Остатки сверены со старыми заказами: ${changed
            .map((item) => `${item.id} ${item.from} → ${item.to}`)
            .join(", ")}.`
        );
      }
      return changed;
    });
  }

  function writeSnapshot(products, orders) {
    if (!Array.isArray(products) || !Array.isArray(orders)) {
      const error = new Error("Некорректные данные для сохранения");
      error.status = 500;
      throw error;
    }

    withTransaction(() => {
      const database = openDb();
      database.exec("DELETE FROM order_items");
      database.exec("DELETE FROM orders");
      database.exec("DELETE FROM products");
      database.exec("DELETE FROM clients");
      products.forEach((product, index) => upsertProductRow(product, index));
      orders.forEach((order, index) => {
        assignInvoiceNumber(order);
        upsertOrderRow(order, index);
      });
    });
  }

  function commitStore(products, orders) {
    writeSnapshot(products, orders);
    flushBackup();
  }

  function scheduleBackup() {
    writesSinceBackup += 1;
    if (writesSinceBackup >= BACKUP_EVERY_WRITES) {
      flushBackup();
      return;
    }
    if (backupTimer) return;
    backupTimer = setTimeout(() => {
      backupTimer = null;
      backupSqliteFile();
      writesSinceBackup = 0;
    }, BACKUP_DELAY_MS);
    if (typeof backupTimer.unref === "function") backupTimer.unref();
  }

  function flushBackup() {
    if (backupTimer) {
      clearTimeout(backupTimer);
      backupTimer = null;
    }
    if (writesSinceBackup > 0 || !fs.existsSync(dbBackupFile)) {
      backupSqliteFile();
    }
    writesSinceBackup = 0;
  }

  function readMarker() {
    if (!fs.existsSync(markerFile)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(markerFile, "utf8"));
      return parsed && typeof parsed === "object" ? parsed : null;
    } catch (error) {
      throw dataError("Не удалось прочитать отметку миграции SQLite.", error);
    }
  }

  function writeMarker(productsCount, ordersCount) {
    const payload = {
      migratedAt: Date.now(),
      products: Number(productsCount) || 0,
      orders: Number(ordersCount) || 0,
      dbFile: "shop.sqlite",
    };
    fs.writeFileSync(markerFile, JSON.stringify(payload, null, 2), "utf8");
  }

  function sqliteLooksReadable(filePath) {
    if (!fs.existsSync(filePath)) return false;
    let probe = null;
    try {
      probe = new DatabaseSync(filePath, { readOnly: true });
      if (sqliteJournalMode() !== "WAL") probe.exec("PRAGMA mmap_size = 0");
      const integrity = probe.prepare("PRAGMA integrity_check").get();
      const value = integrity && (integrity.integrity_check || Object.values(integrity)[0]);
      if (String(value) !== "ok") return false;
      probe.prepare("SELECT COUNT(*) AS count FROM products").get();
      probe.prepare("SELECT COUNT(*) AS count FROM orders").get();
      return true;
    } catch {
      return false;
    } finally {
      try {
        if (probe) probe.close();
      } catch {
        /* ignore */
      }
    }
  }

  function restoreSqliteBackup() {
    if (!sqliteLooksReadable(dbBackupFile)) return false;
    closeStore();
    for (const extra of [`${dbFile}-wal`, `${dbFile}-shm`, dbFile]) {
      if (fs.existsSync(extra)) fs.unlinkSync(extra);
    }
    fs.copyFileSync(dbBackupFile, dbFile);
    console.error("База SQLite восстановлена из резервной копии shop.sqlite.bak.");
    return true;
  }

  function backupSqliteFile() {
    try {
      checkpointIfWal(openDb());
      fs.copyFileSync(dbFile, dbBackupFile);
    } catch (error) {
      console.error("Не удалось обновить резервную копию SQLite:", error.message || error);
    }
  }

  function migrateFromJsonIfNeeded() {
    const marker = readMarker();
    const existingProducts = openDb().prepare("SELECT COUNT(*) AS count FROM products").get();
    const existingOrders = openDb().prepare("SELECT COUNT(*) AS count FROM orders").get();
    const hasRows = Number(existingProducts.count) > 0 || Number(existingOrders.count) > 0;

    if (marker) {
      if (getMeta("json_migrated") !== "1") setMeta("json_migrated", "1");
      writeMarker(existingProducts.count, existingOrders.count);
      return;
    }

    if (getMeta("json_migrated") === "1" || hasRows) {
      setMeta("json_migrated", "1");
      writeMarker(existingProducts.count, existingOrders.count);
      return;
    }

    if (fs.existsSync(backupDir) || sqliteLooksReadable(dbBackupFile)) {
      throw dataError(
        "Рабочая база SQLite недоступна. Старые JSON больше не используются для восстановления. Верните data/shop.sqlite или data/shop.sqlite.bak."
      );
    }

    const snapshot = readLegacySnapshot();
    if (snapshot.hadProductsFile || snapshot.hadOrdersFile || fs.existsSync(journalFile)) {
      backupLegacyJson();
    }
    writeSnapshot(snapshot.products, snapshot.orders);
    flushBackup();
    setMeta("json_migrated", "1");
    setMeta("migrated_at", String(Date.now()));
    setMeta("migrated_products", String(snapshot.products.length));
    setMeta("migrated_orders", String(snapshot.orders.length));
    writeMarker(snapshot.products.length, snapshot.orders.length);
    backupSqliteFile();
    console.log(
      `Данные перенесены в SQLite: товаров ${snapshot.products.length}, заказов ${snapshot.orders.length}.`
    );
  }

  function ensureStoreFiles() {
    try {
      const marker = readMarker();
      const retiredJson = Boolean(marker) || fs.existsSync(backupDir);
      if ((retiredJson || fs.existsSync(dbFile) || fs.existsSync(dbBackupFile)) && !sqliteLooksReadable(dbFile)) {
        if (!restoreSqliteBackup()) {
          throw dataError(
            "База SQLite недоступна. Восстановите файл data/shop.sqlite или data/shop.sqlite.bak."
          );
        }
      }
      initSchema();
      migrateSchemaIfNeeded();
      migrateFromJsonIfNeeded();
      readProducts();
      readOrders();
      ensureInvoiceNumbers();
      rebuildClientsFromOrders();
      reconcileLegacyOpenOrderStock();
      if (getMeta("schema_version") !== SCHEMA_VERSION) setMeta("schema_version", SCHEMA_VERSION);
      writeMarker(readProducts().length, readOrders().length);
      backupSqliteFile();
    } catch (error) {
      if (error && (error.code === "DATA_CORRUPT" || error.code === "SQLITE_UNAVAILABLE")) {
        throw error;
      }
      throw dataError("Не удалось открыть базу SQLite магазина.", error);
    }
  }

  return {
    dbFile,
    productsFile,
    ordersFile,
    acquireProcessLock,
    releaseProcessLock,
    ensureStoreFiles,
    readProducts,
    readVisibleProducts,
    getProductById,
    readOrders,
    readAdminOrders,
    readActiveOrdersByPhone,
    getOrderById,
    findActiveOrderByRequestId,
    findOrderByRequestId,
    runInTransaction,
    saveProduct,
    saveProducts,
    deleteProduct,
    insertOrder,
    ensureOrderInvoiceNumber,
    saveOrder,
    deleteOrderHard,
    getClientByPhone,
    readClients,
    saveClient,
    deleteClient,
    rebuildClientsFromOrders,
    commitStore,
    closeStore,
  };
}

module.exports = {
  createDataStore,
};
