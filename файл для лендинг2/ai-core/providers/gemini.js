const { fetchWithTimeout } = require("../fetch");
const { toGeminiParts } = require("../attachments");

function historyToGemini(history) {
  return history.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: typeof m.content === "string" ? m.content : String(m.content) }],
  }));
}

function resolveGeminiModel() {
  const model = String(process.env.GEMINI_MODEL || "gemini-2.0-flash").trim();
  return /^[a-zA-Z0-9._-]+$/.test(model) ? model : "gemini-2.0-flash";
}

/**
 * Gemini generateContent with optional function calling.
 * @returns {Promise<{ content: string|null, toolCalls: Array<{id:string,name:string,arguments:object}>|null }|null>}
 */
async function geminiChat({
  systemPrompt,
  history,
  userMessage,
  attachments,
  emptyHint,
  tools,
  functionResponseTurns,
  signal,
}) {
  const apiKey = String(process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return null;

  const model = resolveGeminiModel();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  const contents = [...historyToGemini(history)];

  if (functionResponseTurns && functionResponseTurns.length) {
    contents.push(...functionResponseTurns);
  } else {
    contents.push({
      role: "user",
      parts: toGeminiParts(userMessage, attachments, emptyHint),
    });
  }

  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    generationConfig: { temperature: 0.5, maxOutputTokens: 900 },
  };

  if (tools && tools.length) {
    body.tools = [{ functionDeclarations: tools }];
  }

  const response = await fetchWithTimeout(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey,
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Gemini error ${response.status}: ${errText.slice(0, 200)}`);
  }

  const data = await response.json();
  const parts = data?.candidates?.[0]?.content?.parts || [];
  const textParts = parts.filter((p) => p.text).map((p) => p.text);
  const fnCalls = parts.filter((p) => p.functionCall);

  const toolCalls = fnCalls.length
    ? fnCalls.map((p, i) => ({
        id: `gemini-${i}-${p.functionCall.name}`,
        name: p.functionCall.name,
        arguments: p.functionCall.args && typeof p.functionCall.args === "object" ? p.functionCall.args : {},
      }))
    : null;

  return {
    content: textParts.join("").trim() || null,
    toolCalls,
    modelContent: data?.candidates?.[0]?.content || null,
  };
}

module.exports = { geminiChat, historyToGemini };
