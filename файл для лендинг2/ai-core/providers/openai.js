const { fetchWithTimeout } = require("../fetch");

function resolveOpenAiBaseUrl() {
  const raw = String(process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").trim();
  try {
    const url = new URL(raw);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (url.protocol === "https:" || (url.protocol === "http:" && local)) {
      return raw.replace(/\/$/, "");
    }
  } catch {
    /* fall through to default */
  }
  return "https://api.openai.com/v1";
}

/**
 * One OpenAI chat completion turn. Supports tools / tool_calls.
 * @returns {Promise<{ content: string|null, toolCalls: Array<{id:string,name:string,arguments:object}>|null }|null>}
 */
async function openAIChat({ systemPrompt, messages, tools, signal }) {
  const apiKey = String(process.env.OPENAI_API_KEY || "").trim();
  if (!apiKey) return null;

  const baseUrl = resolveOpenAiBaseUrl();
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";

  const body = {
    model,
    temperature: 0.5,
    max_tokens: 900,
    messages: [{ role: "system", content: systemPrompt }, ...messages],
  };

  if (tools && tools.length) {
    body.tools = tools;
    body.tool_choice = "auto";
  }

  const response = await fetchWithTimeout(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`OpenAI error ${response.status}: ${errText.slice(0, 200)}`);
  }

  const data = await response.json();
  const message = data?.choices?.[0]?.message;
  if (!message) return { content: null, toolCalls: null, rawMessage: null };

  const toolCalls = Array.isArray(message.tool_calls)
    ? message.tool_calls.map((tc) => {
        let args = {};
        try {
          args = JSON.parse(tc.function?.arguments || "{}");
        } catch {
          args = {};
        }
        return {
          id: tc.id,
          name: tc.function?.name,
          arguments: args && typeof args === "object" && !Array.isArray(args) ? args : {},
        };
      })
    : null;

  return {
    content: message.content ? String(message.content).trim() : null,
    toolCalls: toolCalls && toolCalls.length ? toolCalls : null,
    rawMessage: message,
  };
}

module.exports = { openAIChat };
