const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

function loadSqlite() {
  return require("node:sqlite");
}

function createChatStore(rootDir) {
  const { DatabaseSync } = loadSqlite();
  const dataDir = path.join(rootDir, "data");
  const dbFile = path.join(dataDir, "chat.sqlite");
  const leadsJsonl = path.join(dataDir, "chat-leads.jsonl");
  fs.mkdirSync(dataDir, { recursive: true });

  const db = new DatabaseSync(dbFile);
  const requestedJournal = String(process.env.SQLITE_JOURNAL_MODE || "WAL").trim().toUpperCase();
  const journalMode = requestedJournal === "DELETE" || requestedJournal === "TRUNCATE" ? requestedJournal : "WAL";
  if (journalMode !== "WAL") db.exec("PRAGMA mmap_size = 0");
  db.exec(`PRAGMA journal_mode = ${journalMode}`);
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec("PRAGMA synchronous = FULL");
  db.exec(`
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      ip TEXT NOT NULL,
      history TEXT NOT NULL,
      messages TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS rates (
      key TEXT PRIMARY KEY,
      count INTEGER NOT NULL,
      reset_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS leads (
      id TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL,
      interest TEXT NOT NULL,
      name TEXT,
      phone TEXT,
      user_message TEXT,
      status TEXT NOT NULL
    );
  `);

  function parseJson(value, fallback) {
    try {
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  }

  function importLegacyLeads() {
    const count = db.prepare("SELECT COUNT(*) AS n FROM leads").get();
    if (Number(count && count.n) > 0) return;
    if (!fs.existsSync(leadsJsonl)) return;
    const lines = fs.readFileSync(leadsJsonl, "utf8").split(/\n+/).filter(Boolean);
    const insert = db.prepare(
      "INSERT OR IGNORE INTO leads (id, created_at, interest, name, phone, user_message, status) VALUES (?, ?, ?, ?, ?, ?, ?)"
    );
    for (const line of lines) {
      try {
        const row = JSON.parse(line);
        insert.run(
          crypto.randomBytes(12).toString("hex"),
          Number(row.createdAt) || Date.now(),
          String(row.interest || "консультация").slice(0, 300),
          row.name ? String(row.name).slice(0, 80) : null,
          row.phone ? String(row.phone).slice(0, 32) : null,
          String(row.userMessage || "").slice(0, 500),
          "new"
        );
      } catch {
        /* skip broken line */
      }
    }
  }

  importLegacyLeads();

  return {
    dbFile,

    getSession(id) {
      const row = db.prepare("SELECT id, ip, history, messages, updated_at FROM sessions WHERE id = ?").get(String(id));
      if (!row) return null;
      return {
        id: row.id,
        ip: row.ip,
        history: parseJson(row.history, []),
        messages: parseJson(row.messages, []),
        updatedAt: Number(row.updated_at) || 0,
      };
    },

    saveSession(session) {
      db.prepare(
        `INSERT INTO sessions (id, ip, history, messages, updated_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           ip = excluded.ip,
           history = excluded.history,
           messages = excluded.messages,
           updated_at = excluded.updated_at`
      ).run(
        session.id,
        session.ip,
        JSON.stringify(session.history || []),
        JSON.stringify(session.messages || []),
        Number(session.updatedAt) || Date.now()
      );
    },

    deleteSession(id) {
      db.prepare("DELETE FROM sessions WHERE id = ?").run(String(id));
    },

    pruneSessions(ttlMs, maxCount) {
      const cutoff = Date.now() - ttlMs;
      db.prepare("DELETE FROM sessions WHERE updated_at < ?").run(cutoff);
      const count = Number(db.prepare("SELECT COUNT(*) AS n FROM sessions").get().n) || 0;
      if (count <= maxCount) return;
      const overflow = count - Math.floor(maxCount / 2);
      db.prepare(
        `DELETE FROM sessions WHERE id IN (
           SELECT id FROM sessions ORDER BY updated_at ASC LIMIT ?
         )`
      ).run(overflow);
    },

    getRate(key) {
      const row = db.prepare("SELECT count, reset_at FROM rates WHERE key = ?").get(String(key));
      if (!row) return null;
      return { count: Number(row.count) || 0, reset: Number(row.reset_at) || 0 };
    },

    saveRate(key, bucket) {
      db.prepare(
        `INSERT INTO rates (key, count, reset_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET count = excluded.count, reset_at = excluded.reset_at`
      ).run(String(key), Number(bucket.count) || 0, Number(bucket.reset) || 0);
    },

    pruneRates(now) {
      db.prepare("DELETE FROM rates WHERE reset_at < ?").run(now - 60_000);
    },

    insertLead(lead) {
      const payload = {
        id: crypto.randomBytes(12).toString("hex"),
        createdAt: Date.now(),
        interest: String((lead && lead.interest) || "консультация").slice(0, 300),
        name: lead && lead.name ? String(lead.name).slice(0, 80) : null,
        phone: lead && lead.phone ? String(lead.phone).slice(0, 32) : null,
        userMessage: String((lead && lead.userMessage) || "").slice(0, 500),
        status: "new",
      };
      db.prepare(
        "INSERT INTO leads (id, created_at, interest, name, phone, user_message, status) VALUES (?, ?, ?, ?, ?, ?, ?)"
      ).run(
        payload.id,
        payload.createdAt,
        payload.interest,
        payload.name,
        payload.phone,
        payload.userMessage,
        payload.status
      );
      fs.appendFileSync(leadsJsonl, `${JSON.stringify(payload)}\n`, "utf8");
      return payload;
    },

    listLeads() {
      return db
        .prepare(
          "SELECT id, created_at, interest, name, phone, user_message, status FROM leads ORDER BY created_at DESC"
        )
        .all()
        .map((row) => ({
          id: row.id,
          createdAt: Number(row.created_at) || 0,
          interest: row.interest,
          name: row.name,
          phone: row.phone,
          userMessage: row.user_message,
          status: row.status || "new",
        }));
    },

    updateLeadStatus(id, status) {
      const next = status === "done" ? "done" : "new";
      const result = db.prepare("UPDATE leads SET status = ? WHERE id = ?").run(next, String(id));
      return result.changes > 0;
    },
  };
}

module.exports = { createChatStore };
