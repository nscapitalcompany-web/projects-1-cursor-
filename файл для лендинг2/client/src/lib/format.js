export const CURRENCY = {
  KZT: "₸",
  RUB: "₽",
  USD: "$",
};

export const WHATSAPP_NUMBER = "77777700915";
export const WHATSAPP_URL = `https://wa.me/${WHATSAPP_NUMBER}`;

export function currencySymbol(code) {
  return CURRENCY[code] || "₸";
}

export function formatPrice(value, currency = "KZT") {
  return `${new Intl.NumberFormat("ru-RU").format(Number(value) || 0)} ${currencySymbol(currency)}`;
}

export function safeImageSrc(src) {
  const value = String(src || "");
  return /^\/uploads\/[A-Za-z0-9._-]+$/i.test(value) ? value : "";
}

export function parseNumber(value) {
  const digits = String(value || "").replace(/\D/g, "");
  return digits ? Number(digits) : 0;
}

export function formatNumberInput(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return "";
  return new Intl.NumberFormat("ru-RU").format(Number(digits));
}

export function normalizePhoneInput(value) {
  let digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("8") && digits.length === 11) {
    digits = `7${digits.slice(1)}`;
  }
  if (!digits.startsWith("7") && digits.length === 10) {
    digits = `7${digits}`;
  }
  return digits;
}

export function isValidKzPhone(digits) {
  return /^7\d{10}$/.test(String(digits || ""));
}

export function formatPhoneDisplay(digits) {
  const value = normalizePhoneInput(digits).slice(0, 11);
  if (!value) return "";
  const parts = [];
  if (value.length > 0) parts.push(`+${value.slice(0, 1)}`);
  if (value.length > 1) parts.push(value.slice(1, 4));
  if (value.length > 4) parts.push(value.slice(4, 7));
  if (value.length > 7) parts.push(value.slice(7, 9));
  if (value.length > 9) parts.push(value.slice(9, 11));
  return parts.join(" ").trim();
}

export function formatPhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!digits) return "—";
  if (digits.length === 11 && digits.startsWith("7")) {
    return `+7 ${digits.slice(1, 4)} ${digits.slice(4, 7)} ${digits.slice(7, 9)} ${digits.slice(9, 11)}`;
  }
  return `+${digits}`;
}

export function formatDate(ts) {
  if (!ts) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ts));
}

export function formatTotals(totals) {
  const entries = Object.entries(totals || {});
  if (!entries.length) return "—";
  return entries.map(([currency, sum]) => formatPrice(sum, currency)).join(" · ");
}

export function stockOf(product) {
  return Math.max(0, Number(product?.quantity) || 0);
}

export function isBundleProduct(product) {
  return Boolean(product?.isBundle) || String(product?.id || "").startsWith("bundle-");
}

export function productSum(product) {
  return (Number(product.price) || 0) * (Number(product.quantity) || 0);
}

export function cartTotals(items) {
  const totals = {};
  items.forEach((item) => {
    const currency = item.currency || "KZT";
    const lineSum = (Number(item.price) || 0) * (Number(item.qty) || 0);
    totals[currency] = (totals[currency] || 0) + lineSum;
  });
  return totals;
}

export function buildWhatsAppOrderMessage(customerName, customerPhone, items) {
  const totals = cartTotals(items);
  return [
    "Здравствуйте! Хочу оформить заказ",
    `Имя: ${customerName}`,
    `Телефон: ${formatPhoneDisplay(customerPhone) || customerPhone}`,
    ...items.map((item) => {
      const currency = item.currency || "KZT";
      const lineSum = (Number(item.price) || 0) * (Number(item.qty) || 0);
      return `Товар: ${item.name} | Кол-во: ${item.qty} | Цена: ${formatPrice(item.price, currency)} | Итого: ${formatPrice(lineSum, currency)}`;
    }),
    ...Object.entries(totals).map(([currency, sum]) => `Сумма всего: ${formatPrice(sum, currency)}`),
  ].join("\n");
}

export function buildWhatsAppUrl(messageText) {
  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(messageText)}`;
}

export function matchesQuery(haystack, query) {
  if (!query) return true;
  return String(haystack || "").toLowerCase().includes(query);
}
