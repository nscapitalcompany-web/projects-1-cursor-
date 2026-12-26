const { toOpenAIMessages, toGeminiParts } = require("./attachments");
const { openAIChat } = require("./providers/openai");
const { geminiChat } = require("./providers/gemini");
const { localReply } = require("./providers/local");

const MAX_TOOL_ROUNDS = 3;

function cleanHistory(history) {
  return (Array.isArray(history) ? history : [])
    .filter((m) => m && (m.role === "user" || m.role === "assistant") && m.content)
    .slice(-6)
    .map((m) => ({ role: m.role, content: String(m.content).slice(0, 1500) }));
}

function buildCtx(core, extras = {}) {
  return {
    config: core.config,
    getProducts: core.config.getProducts,
    request: extras.request,
    userMessage: extras.userMessage,
    history: extras.history,
  };
}

async function runToolCalls(registry, toolCalls, ctx) {
  const results = [];
  for (const call of toolCalls) {
    if (!call || !call.name) {
      results.push({ call, result: { error: "Invalid tool call" } });
      continue;
    }
    const result = await registry.run(call.name, call.arguments || {}, ctx);
    results.push({ call, result });
  }
  return results;
}

function safeJson(value) {
  try {
    return JSON.stringify(value ?? null);
  } catch {
    return JSON.stringify({ error: "Failed to serialize tool result" });
  }
}

async function replyViaOpenAI(core, { userMessage, history, attachments, ctx, signal }) {
  if (!String(process.env.OPENAI_API_KEY || "").trim()) return null;

  const tools = core.registry.toOpenAITools();
  let messages = toOpenAIMessages(
    history,
    userMessage,
    attachments,
    core.config.attachmentEmptyHint
  );

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    const turn = await openAIChat({
      systemPrompt: core.config.systemPrompt,
      messages,
      tools: tools.length ? tools : undefined,
      signal,
    });
    if (!turn) return null;

    if (turn.toolCalls && turn.toolCalls.length) {
      messages.push(
        turn.rawMessage || {
          role: "assistant",
          content: turn.content || null,
          tool_calls: turn.toolCalls.map((c) => ({
            id: c.id,
            type: "function",
            function: {
              name: c.name,
              arguments: JSON.stringify(c.arguments || {}),
            },
          })),
        }
      );
      const executed = await runToolCalls(core.registry, turn.toolCalls, ctx);
      for (const { call, result } of executed) {
        messages.push({
          role: "tool",
          tool_call_id: call.id || `tool-${call.name}`,
          content: safeJson(result),
        });
      }
      continue;
    }

    if (turn.content) return turn.content;
    return null;
  }

  return null;
}

async function replyViaGemini(core, { userMessage, history, attachments, ctx, signal }) {
  if (!String(process.env.GEMINI_API_KEY || "").trim()) return null;

  const tools = core.registry.toGeminiDeclarations();
  /** @type {object[]|null} */
  let contentsOverride = null;

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    const turn = await geminiChat({
      systemPrompt: core.config.systemPrompt,
      history,
      userMessage,
      attachments,
      emptyHint: core.config.attachmentEmptyHint,
      tools: tools.length ? tools : undefined,
      functionResponseTurns: contentsOverride,
      signal,
    });
    if (!turn) return null;

    if (turn.toolCalls && turn.toolCalls.length) {
      const executed = await runToolCalls(core.registry, turn.toolCalls, ctx);
      const modelContent = turn.modelContent || {
        role: "model",
        parts: turn.toolCalls.map((c) => ({
          functionCall: { name: c.name, args: c.arguments || {} },
        })),
      };
      const responseParts = executed.map(({ call, result }) => ({
        functionResponse: {
          name: call.name,
          response:
            typeof result === "object" && result !== null
              ? result
              : { result: result ?? null },
        },
      }));

      const base =
        contentsOverride ||
        [
          {
            role: "user",
            parts: toGeminiParts(userMessage, attachments, core.config.attachmentEmptyHint),
          },
        ];

      contentsOverride = [...base, modelContent, { role: "user", parts: responseParts }];
      continue;
    }

    if (turn.content) return turn.content;
    return null;
  }

  return null;
}

/**
 * Main reply pipeline: OpenAI (with tools) → Gemini (with tools) → local.
 */
async function withBudget(factory, budgetMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), budgetMs);
  try {
    return await factory(controller.signal);
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`AI budget exceeded after ${budgetMs}ms`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function clipReply(text) {
  return String(text || "").trim().slice(0, 4000);
}

async function getReply(core, userMessage, history = [], attachments = [], extras = {}) {
  const clean = cleanHistory(history);
  const files = Array.isArray(attachments) ? attachments.slice(0, 4) : [];
  const ctx = buildCtx(core, {
    request: extras.request,
    userMessage,
    history: clean,
  });
  const pipelineBudgetMs = 30_000;
  const startedAt = Date.now();
  const remainingMs = () => pipelineBudgetMs - (Date.now() - startedAt);

  try {
    let ai = null;
    try {
      ai = await withBudget(
        (signal) =>
          replyViaOpenAI(core, {
            userMessage,
            history: clean,
            attachments: files,
            ctx,
            signal,
          }),
        Math.max(1_000, remainingMs())
      );
    } catch (error) {
      console.error("OpenAI chat error:", error.message || error);
    }

    if (!ai && remainingMs() > 1_500) {
      try {
        ai = await withBudget(
          (signal) =>
            replyViaGemini(core, {
              userMessage,
              history: clean,
              attachments: files,
              ctx,
              signal,
            }),
          Math.max(1_000, remainingMs())
        );
      } catch (error) {
        console.error("Gemini chat error:", error.message || error);
      }
    }

    if (ai) return { reply: clipReply(ai), mode: "ai" };
  } catch (error) {
    console.error("AI chat error:", error.message || error);
  }

  const local = await localReply({
    userMessage,
    history: clean,
    attachments: files,
    registry: core.registry,
    ctx,
  });

  return { reply: clipReply(local), mode: "local" };
}

module.exports = { getReply, cleanHistory };
