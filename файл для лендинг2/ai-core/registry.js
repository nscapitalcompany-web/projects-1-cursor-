const GEMINI_TYPE_MAP = {
  object: "OBJECT",
  string: "STRING",
  number: "NUMBER",
  integer: "INTEGER",
  boolean: "BOOLEAN",
  array: "ARRAY",
};

function toGeminiSchema(schema) {
  if (!schema || typeof schema !== "object") return { type: "OBJECT", properties: {} };
  const out = { ...schema };
  if (typeof out.type === "string") {
    out.type = GEMINI_TYPE_MAP[out.type.toLowerCase()] || out.type.toUpperCase();
  }
  if (out.properties && typeof out.properties === "object") {
    out.properties = Object.fromEntries(
      Object.entries(out.properties).map(([key, value]) => [key, toGeminiSchema(value)])
    );
  }
  if (out.items) out.items = toGeminiSchema(out.items);
  return out;
}

/**
 * Registry of AI callable functions (tools/plugins).
 */
class FunctionRegistry {
  constructor() {
    /** @type {Map<string, import("./types").FunctionDefinition>} */
    this._fns = new Map();
  }

  /**
   * @param {import("./types").FunctionDefinition} def
   */
  register(def) {
    if (!def || !def.name || typeof def.handler !== "function") {
      throw new Error("FunctionDefinition requires name and handler");
    }
    if (this._fns.has(def.name)) {
      throw new Error(`Function already registered: ${def.name}`);
    }
    this._fns.set(def.name, {
      parameters: { type: "object", properties: {} },
      ...def,
    });
    return this;
  }

  list() {
    return [...this._fns.values()];
  }

  get(name) {
    return this._fns.get(name) || null;
  }

  /**
   * OpenAI-compatible tools array.
   */
  toOpenAITools() {
    return this.list().map((fn) => ({
      type: "function",
      function: {
        name: fn.name,
        description: fn.description,
        parameters: fn.parameters || { type: "object", properties: {} },
      },
    }));
  }

  /**
   * Gemini functionDeclarations (uppercase JSON-schema types).
   */
  toGeminiDeclarations() {
    return this.list().map((fn) => ({
      name: fn.name,
      description: fn.description,
      parameters: toGeminiSchema(fn.parameters || { type: "object", properties: {} }),
    }));
  }

  /**
   * @param {string} name
   * @param {Record<string, *>} args
   * @param {import("./types").FunctionContext} ctx
   */
  async run(name, args, ctx) {
    const fn = this._fns.get(name);
    if (!fn) {
      return { error: `Unknown function: ${name}` };
    }
    try {
      const result = await fn.handler(args || {}, ctx);
      return result;
    } catch (error) {
      return { error: error.message || String(error) };
    }
  }

  /**
   * Pick a local-mode function by keyword hints in the user message.
   * @param {string} message
   */
  matchLocal(message) {
    const text = String(message || "").toLowerCase();
    const scored = this.list()
      .map((fn) => {
        const keywords = (fn.local && fn.local.keywords) || [];
        const hits = keywords.filter((k) => text.includes(String(k).toLowerCase())).length;
        if (!hits) return { fn, score: 0 };
        const priority = (fn.local && fn.local.priority) || 0;
        return { fn, score: hits * 10 + priority };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);

    return scored[0] ? scored[0].fn : null;
  }
}

module.exports = { FunctionRegistry };
