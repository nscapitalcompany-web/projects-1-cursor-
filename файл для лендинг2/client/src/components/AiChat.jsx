import { useEffect, useRef, useState } from "react";
import { AI_SIZE_KEY } from "../lib/storage.js";
import { WHATSAPP_URL } from "../lib/format.js";

const CHAT_SESSION_KEY = "ns_ai_chat_session";

function readChatSession() {
  try {
    return sessionStorage.getItem(CHAT_SESSION_KEY) || "";
  } catch {
    return "";
  }
}

function saveChatSession(id) {
  try {
    if (id) sessionStorage.setItem(CHAT_SESSION_KEY, id);
    else sessionStorage.removeItem(CHAT_SESSION_KEY);
  } catch {
    /* ignore */
  }
}

const AI_WELCOME =
  "Здравствуйте! Я ИИ-консультант NS Capital.\nМогу рассказать про услуги, форматы и помочь понять, с чего начать финансовую систему бизнеса.\n\nСпросите, например: «Что входит в диагностику?» или «Сколько стоит внедрение?»";

function clampAiSize(width, height) {
  const maxW = Math.max(288, window.innerWidth - 24);
  const maxH = Math.max(320, window.innerHeight - 96);
  return {
    width: Math.min(Math.max(width, 288), maxW),
    height: Math.min(Math.max(height, 352), maxH),
  };
}

function readAiSize() {
  try {
    const raw = JSON.parse(localStorage.getItem(AI_SIZE_KEY) || "null");
    if (!raw || !raw.width || !raw.height) return null;
    return clampAiSize(Number(raw.width), Number(raw.height));
  } catch {
    return null;
  }
}

function saveAiSize(width, height) {
  try {
    localStorage.setItem(AI_SIZE_KEY, JSON.stringify({ width, height }));
  } catch {
    /* ignore */
  }
}

function normalizeAiLinkHref(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  if (/^mailto:/i.test(value) || /^tel:/i.test(value)) return value;
  if (/^https?:\/\//i.test(value)) return value;
  if (/^www\./i.test(value)) return `https://${value}`;
  if (/^(?:wa\.me|api\.whatsapp\.com)\//i.test(value)) return `https://${value}`;
  if (/^[+\d][\d\s()-]{8,}$/.test(value)) {
    return `tel:${value.replace(/[^\d+]/g, "")}`;
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `mailto:${value}`;
  return "";
}

function isWhatsAppHref(href) {
  return /(?:wa\.me|api\.whatsapp\.com|whatsapp\.com)\//i.test(String(href || ""));
}

function visibleLinkLabel(href, fallback) {
  if (isWhatsAppHref(href)) return "Написать в WhatsApp";
  return fallback;
}

function repairBrokenUrls(text) {
  return String(text || "").replace(
    /(https?:\/\/[^\s<]*?[?&])\s+([^\s<]+)/gi,
    "$1$2"
  );
}

function splitTrailingPunctuation(token) {
  let value = String(token || "");
  let trailing = "";
  while (/[.,:;!?)]$/.test(value)) {
    // Keep ? and & inside a URL query; strip them only when they close the sentence.
    if ((value.endsWith("?") || value.endsWith("&")) && /[?&][^=\s]+=/.test(value)) break;
    trailing = value.slice(-1) + trailing;
    value = value.slice(0, -1);
  }
  return { token: value, trailing };
}

function linkify(text) {
  const source = String(text || "");
  const pattern =
    /(https?:\/\/[^\s<]+|www\.[^\s<]+|(?:wa\.me|api\.whatsapp\.com)\/[^\s<]+|[^\s@]+@[^\s@]+\.[^\s@]+|\+?\d[\d\s()-]{8,}\d)/gi;
  const parts = [];
  let lastIndex = 0;
  let match;
  let key = 0;

  while ((match = pattern.exec(source)) !== null) {
    if (match.index > lastIndex) {
      parts.push(source.slice(lastIndex, match.index));
    }
    const split = splitTrailingPunctuation(match[0]);
    const href = normalizeAiLinkHref(split.token);
    if (href) {
      parts.push(
        <a key={`l-${key}`} href={href} target="_blank" rel="noopener noreferrer">
          {visibleLinkLabel(href, split.token)}
        </a>
      );
      key += 1;
    } else {
      parts.push(split.token);
    }
    if (split.trailing) parts.push(split.trailing);
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < source.length) parts.push(source.slice(lastIndex));
  return parts;
}

function renderAiText(text) {
  const source = repairBrokenUrls(text);
  const nodes = [];
  const pattern = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|\*\*([^*]+)\*\*/g;
  let lastIndex = 0;
  let match;
  let key = 0;

  while ((match = pattern.exec(source)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(...linkify(source.slice(lastIndex, match.index)));
    }
    if (match[2]) {
      const href = normalizeAiLinkHref(match[2]);
      if (href) {
        nodes.push(
          <a key={`m-${key}`} href={href} target="_blank" rel="noopener noreferrer">
            {visibleLinkLabel(href, match[1])}
          </a>
        );
      } else {
        nodes.push(match[0]);
      }
    } else {
      nodes.push(<strong key={`b-${key}`}>{linkify(match[3])}</strong>);
    }
    key += 1;
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < source.length) nodes.push(...linkify(source.slice(lastIndex)));
  return nodes.length ? nodes : linkify(source);
}

export function AiChat() {
  const panelRef = useRef(null);
  const messagesRef = useRef(null);
  const inputRef = useRef(null);
  const fileRef = useRef(null);
  const resizeRef = useRef(null);
  const objectUrlsRef = useRef(new Set());

  const rememberUrl = (url) => {
    if (url) objectUrlsRef.current.add(url);
    return url;
  };

  const forgetUrl = (url) => {
    if (!url || !objectUrlsRef.current.has(url)) return;
    URL.revokeObjectURL(url);
    objectUrlsRef.current.delete(url);
  };
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState(null);
  const [resizing, setResizing] = useState(false);
  const [statusMode, setStatusMode] = useState("");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState(false);
  const [pendingFiles, setPendingFiles] = useState([]);
  const [messages, setMessages] = useState([
    { id: "welcome", role: "bot", text: AI_WELCOME, files: [], mode: "" },
  ]);

  useEffect(() => {
    const sessionId = readChatSession();
    if (!sessionId) return undefined;
    let cancelled = false;
    fetch(`/api/chat/session?sessionId=${encodeURIComponent(sessionId)}`)
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (cancelled) return;
        if (!response.ok) {
          if (response.status === 404) saveChatSession("");
          return;
        }
        const restored = Array.isArray(data.messages) ? data.messages : [];
        if (!restored.length) return;
        setMessages([
          { id: "welcome", role: "bot", text: AI_WELCOME, files: [], mode: "" },
          ...restored.map((item, index) => ({
            id: `restored-${index}`,
            role: item.role === "user" ? "user" : "bot",
            text: item.text || "",
            files: Array.isArray(item.files) ? item.files.map((name) => ({ name })) : [],
            mode: item.mode || "",
          })),
        ]);
        const lastBot = [...restored].reverse().find((item) => item.role === "bot" && item.mode);
        if (lastBot) setStatusMode(lastBot.mode === "ai" ? "ai" : "local");
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    const saved = readAiSize();
    if (saved) setSize(saved);
    const timer = setTimeout(() => inputRef.current?.focus(), 180);
    return () => clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    return () => {
      objectUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      objectUrlsRef.current.clear();
    };
  }, []);

  useEffect(() => {
    const el = messagesRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, typing]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== "Escape" || !open) return;
      if (document.body.classList.contains("order-modal-open")) return;
      setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  useEffect(() => {
    const onResize = () => {
      if (!open || !panelRef.current) return;
      const rect = panelRef.current.getBoundingClientRect();
      if (rect.width && rect.height) setSize(clampAiSize(rect.width, rect.height));
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [open]);

  useEffect(() => {
    const onMove = (event) => {
      const current = resizeRef.current;
      if (!current) return;
      const dx = event.clientX - current.startX;
      const dy = event.clientY - current.startY;
      let nextW = current.startW;
      let nextH = current.startH;
      if (current.dir.includes("w")) nextW = current.startW - dx;
      if (current.dir.includes("n")) nextH = current.startH - dy;
      setSize(clampAiSize(nextW, nextH));
    };
    const onEnd = (event) => {
      const current = resizeRef.current;
      if (!current) return;
      if (event.pointerId !== undefined && event.pointerId !== current.pointerId) return;
      const rect = panelRef.current?.getBoundingClientRect();
      if (rect) {
        const next = clampAiSize(rect.width, rect.height);
        setSize(next);
        saveAiSize(next.width, next.height);
      }
      setResizing(false);
      resizeRef.current = null;
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
    };
  }, []);

  useEffect(() => {
    const messagesEl = messagesRef.current;
    const panelEl = panelRef.current;
    if (!messagesEl || !panelEl) return undefined;

    const onWheelMessages = (event) => {
      const atTop = messagesEl.scrollTop <= 0;
      const atBottom = messagesEl.scrollTop + messagesEl.clientHeight >= messagesEl.scrollHeight - 1;
      if ((event.deltaY < 0 && atTop) || (event.deltaY > 0 && atBottom)) {
        event.preventDefault();
      }
      event.stopPropagation();
    };
    const stopPageScroll = (event) => event.stopPropagation();
    const onWheelPanel = (event) => {
      if (!event.target.closest(".ai-chat-messages")) {
        event.preventDefault();
      }
      event.stopPropagation();
    };

    messagesEl.addEventListener("wheel", onWheelMessages, { passive: false });
    messagesEl.addEventListener("touchstart", stopPageScroll, { passive: true });
    messagesEl.addEventListener("touchmove", stopPageScroll, { passive: true });
    panelEl.addEventListener("wheel", onWheelPanel, { passive: false });

    return () => {
      messagesEl.removeEventListener("wheel", onWheelMessages);
      messagesEl.removeEventListener("touchstart", stopPageScroll);
      messagesEl.removeEventListener("touchmove", stopPageScroll);
      panelEl.removeEventListener("wheel", onWheelPanel);
    };
  }, [open]);

  const autoGrow = () => {
    const inputEl = inputRef.current;
    if (!inputEl) return;
    inputEl.style.height = "auto";
    inputEl.style.height = `${Math.min(inputEl.scrollHeight, 112)}px`;
  };

  const addFiles = (fileList) => {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;
    const next = [...pendingFiles];
    const notices = [];
    for (const file of incoming) {
      if (next.length >= 4) {
        notices.push("Можно прикрепить максимум 4 файла за одно сообщение.");
        break;
      }
      if (file.size > 5 * 1024 * 1024) {
        notices.push(`Файл «${file.name}» слишком большой. Максимум 5 МБ.`);
        continue;
      }
      const previewUrl = /^image\//.test(file.type) ? rememberUrl(URL.createObjectURL(file)) : "";
      next.push({ file, previewUrl });
    }
    setPendingFiles(next);
    if (notices.length) {
      setMessages((msgs) => [
        ...msgs,
        ...notices.map((text, index) => ({
          id: `sys-${Date.now()}-${index}`,
          role: "bot",
          text,
          files: [],
        })),
      ]);
    }
    if (fileRef.current) fileRef.current.value = "";
  };

  const removeFile = (index) => {
    setPendingFiles((current) => {
      const next = [...current];
      const [removed] = next.splice(index, 1);
      if (removed?.previewUrl) forgetUrl(removed.previewUrl);
      return next;
    });
  };

  const sendMessage = async (raw) => {
    const text = String(raw || "").trim();
    const filesSnapshot = pendingFiles.slice();
    if ((!text && !filesSnapshot.length) || busy) return;

    setBusy(true);
    const fileMeta = filesSnapshot.map((item) => ({
      name: item.file.name,
      previewUrl: item.previewUrl,
    }));
    const userMessageId = `user-${Date.now()}`;

    setMessages((msgs) => [
      ...msgs,
      { id: userMessageId, role: "user", text: text || "Вложение", files: fileMeta },
    ]);
    setInput("");
    setPendingFiles([]);
    setTyping(true);
    requestAnimationFrame(autoGrow);

    const restoreDraft = (errorText) => {
      setInput(text);
      setPendingFiles(filesSnapshot);
      setMessages((msgs) => [
        ...msgs.filter((message) => message.id !== userMessageId),
        { id: `bot-${Date.now()}`, role: "bot", text: errorText, files: [] },
      ]);
      requestAnimationFrame(autoGrow);
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 35_000);

    try {
      const formData = new FormData();
      formData.append("message", text);
      const sessionId = readChatSession();
      if (sessionId) formData.append("sessionId", sessionId);
      filesSnapshot.forEach((item) => formData.append("files", item.file, item.file.name));

      const response = await fetch("/api/chat", {
        method: "POST",
        body: formData,
        signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      setTyping(false);

      if (!response.ok) {
        restoreDraft(data.error || "Не удалось получить ответ. Попробуйте ещё раз.");
      } else {
        const reply = data.reply || "Готов помочь по услугам NS Capital.";
        const mode = data.mode === "ai" ? "ai" : "local";
        setMessages((msgs) => [
          ...msgs,
          { id: `bot-${Date.now()}`, role: "bot", text: reply, files: [], mode },
        ]);
        setStatusMode(mode);
        if (data.sessionId) saveChatSession(data.sessionId);
      }
    } catch (error) {
      setTyping(false);
      const timedOut = error && error.name === "AbortError";
      restoreDraft(
        timedOut
          ? "Ответ занял слишком много времени. Попробуйте короче сформулировать вопрос или напишите в WhatsApp: +7 777 770 09 15"
          : "Сейчас не удаётся связаться с консультантом. Напишите в WhatsApp: +7 777 770 09 15"
      );
    } finally {
      clearTimeout(timeoutId);
      setBusy(false);
      inputRef.current?.focus();
    }
  };

  const panelStyle = size
    ? { "--ai-chat-w": `${size.width}px`, "--ai-chat-h": `${size.height}px` }
    : undefined;

  return (
    <div className={`ai-chat ${open ? "is-open" : ""}`} id="aiChat">
      <button
        type="button"
        className="ai-chat-toggle"
        id="aiChatToggle"
        aria-expanded={open}
        aria-controls="aiChatPanel"
        aria-label="Открыть ИИ-консультанта"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="ai-chat-toggle-icon" aria-hidden="true">
          <svg className="ai-icon-chat" viewBox="0 0 24 24" fill="none">
            <path
              d="M5 6.8A2.8 2.8 0 0 1 7.8 4h8.4A2.8 2.8 0 0 1 19 6.8v5.4a2.8 2.8 0 0 1-2.8 2.8H11l-3.6 3.2V15H7.8A2.8 2.8 0 0 1 5 12.2V6.8Z"
              stroke="currentColor"
              strokeWidth="1.6"
            />
            <path d="M8.2 8.4h7.6M8.2 11.2h4.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <svg className="ai-icon-close" viewBox="0 0 24 24" fill="none">
            <path d="M7 7l10 10M17 7 7 17" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
          </svg>
        </span>
        <span className="ai-chat-toggle-label">ИИ-консультант</span>
      </button>

      <section
        ref={panelRef}
        className={`ai-chat-panel ${resizing ? "is-resizing" : ""}`}
        id="aiChatPanel"
        role="dialog"
        aria-modal="false"
        aria-labelledby="aiChatTitle"
        hidden={!open}
        style={panelStyle}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          if (event.dataTransfer?.files?.length) addFiles(event.dataTransfer.files);
        }}
      >
        {["n", "w", "nw"].map((dir) => (
          <button
            key={dir}
            type="button"
            className={`ai-chat-resize ai-chat-resize-${dir}`}
            data-resize={dir}
            aria-label={dir === "n" ? "Тянуть вверх или вниз" : dir === "w" ? "Тянуть влево или вправо" : "Тянуть за угол"}
            title={dir === "n" ? "Высота" : dir === "w" ? "Ширина" : "Размер"}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              event.stopPropagation();
              const rect = panelRef.current.getBoundingClientRect();
              resizeRef.current = {
                dir,
                startX: event.clientX,
                startY: event.clientY,
                startW: rect.width,
                startH: rect.height,
                pointerId: event.pointerId,
              };
              event.currentTarget.setPointerCapture(event.pointerId);
              setResizing(true);
            }}
          >
            <span
              className={`ai-chat-grip ${dir === "n" ? "ai-chat-grip-h" : dir === "w" ? "ai-chat-grip-v" : "ai-chat-grip-corner"}`}
              aria-hidden="true"
            />
          </button>
        ))}

        <header className="ai-chat-head">
          <div>
            <p className="ai-chat-eyebrow">NS Capital</p>
            <h2 id="aiChatTitle">ИИ-консультант</h2>
            <p
              className={`ai-chat-status ${statusMode === "ai" ? "is-ai" : statusMode === "local" ? "is-local" : ""}`}
              id="aiChatStatus"
              hidden={!statusMode}
            >
              {statusMode === "ai" ? "Режим: ИИ" : statusMode === "local" ? "Режим: локальный ответ" : ""}
            </p>
          </div>
          <button type="button" className="ai-chat-close" id="aiChatClose" aria-label="Закрыть чат" onClick={() => setOpen(false)}>
            ×
          </button>
        </header>

        <div className="ai-chat-messages" id="aiChatMessages" aria-live="polite" ref={messagesRef}>
          {messages.map((message) => (
            <div key={message.id} className={`ai-msg ${message.role === "user" ? "ai-msg-user" : "ai-msg-bot"}`}>
              {message.role !== "user" && (message.mode === "ai" || message.mode === "local") ? (
                <span className={`ai-msg-mode ${message.mode === "ai" ? "is-ai" : "is-local"}`}>
                  {message.mode === "ai" ? "ИИ" : "Локальный ответ"}
                </span>
              ) : null}
              {message.files?.length ? (
                <div className="ai-msg-files">
                  {message.files.map((file) => (
                    <div className="ai-msg-file" key={`${message.id}-${file.name}`}>
                      {file.previewUrl ? <img src={file.previewUrl} alt={file.name || "image"} /> : null}
                      <span>{file.name || "файл"}</span>
                    </div>
                  ))}
                </div>
              ) : null}
              {message.text ? <div>{renderAiText(message.text)}</div> : null}
            </div>
          ))}
          {typing ? (
            <div className="ai-msg-typing" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>
          ) : null}
        </div>

        <form
          className="ai-chat-form"
          id="aiChatForm"
          onSubmit={(event) => {
            event.preventDefault();
            sendMessage(input);
          }}
        >
          <div className="ai-chat-form-row">
            <input
              ref={fileRef}
              type="file"
              id="aiChatFile"
              className="visually-hidden"
              accept=".jpg,.jpeg,.png,.webp,.gif,.txt,.csv,.tsv,.md,.json,.xml,.html,.htm,.log,.pdf,.doc,.docx,.xls,.xlsx"
              multiple
              onChange={(event) => addFiles(event.target.files)}
            />
            <div className="ai-chat-field">
              <div className="ai-chat-attach-list" id="aiChatAttachList" hidden={!pendingFiles.length}>
                {pendingFiles.map((item, index) => (
                  <div className="ai-chat-attach-chip" key={`${item.file.name}-${index}`}>
                    {item.previewUrl ? <img src={item.previewUrl} alt="" /> : null}
                    <span>{item.file.name}</span>
                    <button type="button" aria-label="Убрать файл" onClick={() => removeFile(index)}>
                      ×
                    </button>
                  </div>
                ))}
              </div>
              <div className="ai-chat-field-input">
                <button
                  type="button"
                  className="ai-chat-attach"
                  id="aiChatAttachBtn"
                  aria-label="Прикрепить файл или изображение"
                  title="Файл или изображение"
                  disabled={busy}
                  onClick={() => fileRef.current?.click()}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true" fill="none">
                    <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                  </svg>
                </button>
                <label className="visually-hidden" htmlFor="aiChatInput">
                  Ваш вопрос
                </label>
                <textarea
                  ref={inputRef}
                  id="aiChatInput"
                  name="message"
                  rows={1}
                  maxLength={2000}
                  placeholder="Спросите или прикрепите файл…"
                  value={input}
                  onChange={(event) => {
                    setInput(event.target.value);
                    requestAnimationFrame(autoGrow);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      sendMessage(input);
                    }
                  }}
                />
              </div>
            </div>
            <button type="submit" className="ai-chat-send" id="aiChatSend" aria-label="Отправить" disabled={busy}>
              <svg viewBox="0 0 24 24" aria-hidden="true" fill="none">
                <path
                  d="M5 12h12M13 6l6 6-6 6"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>
        </form>
        <p className="ai-chat-hint">
          Для личного разбора —{" "}
          <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
            WhatsApp
          </a>
        </p>
      </section>
    </div>
  );
}
