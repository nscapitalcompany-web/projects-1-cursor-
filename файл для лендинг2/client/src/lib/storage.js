export const TOKEN_KEY = "ns_landing_admin_token";
export const CART_KEY = "ns_landing_cart";
export const AI_SIZE_KEY = "ns_ai_chat_size";

let memoryToken = "";

export function storageGet(key) {
  try {
    return window.localStorage.getItem(key) || "";
  } catch {
    try {
      return window.sessionStorage.getItem(key) || memoryToken || "";
    } catch {
      return memoryToken || "";
    }
  }
}

export function storageSet(key, value) {
  memoryToken = value;
  try {
    window.localStorage.setItem(key, value);
    return;
  } catch {
    try {
      window.sessionStorage.setItem(key, value);
    } catch {
      /* keep memoryToken only */
    }
  }
}

export function storageRemove(key) {
  memoryToken = "";
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    /* ignore */
  }
}

export function getToken() {
  return storageGet(TOKEN_KEY);
}

export function setToken(token) {
  storageSet(TOKEN_KEY, token);
}

export function clearToken() {
  storageRemove(TOKEN_KEY);
}

function normalizeCartItem(item) {
  if (!item || typeof item !== "object") return null;
  const id = String(item.id || "").trim();
  if (!id) return null;
  return {
    id,
    name: String(item.name || "Товар"),
    price: Number(item.price) || 0,
    currency: item.currency || "KZT",
    qty: Math.max(1, Math.floor(Number(item.qty) || 1)),
  };
}

export function readCart() {
  try {
    const parsed = JSON.parse(localStorage.getItem(CART_KEY) || "[]");
    if (!Array.isArray(parsed)) {
      writeCart([]);
      return [];
    }
    const cart = parsed.map(normalizeCartItem).filter(Boolean);
    if (cart.length !== parsed.length) writeCart(cart);
    return cart;
  } catch {
    writeCart([]);
    return [];
  }
}

export function writeCart(cart) {
  try {
    const safeCart = Array.isArray(cart) ? cart.map(normalizeCartItem).filter(Boolean) : [];
    localStorage.setItem(CART_KEY, JSON.stringify(safeCart));
  } catch {
    /* ignore */
  }
}
