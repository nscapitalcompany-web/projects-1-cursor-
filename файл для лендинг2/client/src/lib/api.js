import { getToken } from "./storage.js";

export async function api(url, options = {}) {
  const headers = Object.assign({}, options.headers || {});
  const skipAuth = Boolean(options.skipAuth);
  const token = getToken();
  if (!skipAuth && token) headers["x-admin-token"] = token;
  const { skipAuth: _skipAuth, ...fetchOptions } = options;
  const res = await fetch(url, { ...fetchOptions, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Ошибка запроса");
  return data;
}

export async function fetchJson(url, options = {}) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Ошибка запроса");
  return data;
}

function filenameFromDisposition(header, fallbackFilename) {
  const value = String(header || "");
  const utfMatch = value.match(/filename\*=UTF-8''([^;]+)/i);
  if (utfMatch) {
    try {
      return decodeURIComponent(utfMatch[1]);
    } catch {
      /* keep fallback */
    }
  }
  const plainMatch = value.match(/filename="?([^"]+)"?/i);
  return (plainMatch && plainMatch[1]) || fallbackFilename;
}

export async function downloadAdminPdf(path, fallbackFilename) {
  const token = getToken();
  const res = await fetch(path, {
    headers: token ? { "x-admin-token": token } : {},
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    const error = new Error(data.error || "Не удалось скачать PDF");
    error.status = res.status;
    throw error;
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filenameFromDisposition(res.headers.get("Content-Disposition"), fallbackFilename);
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
