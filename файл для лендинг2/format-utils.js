const CURRENCY = {
  KZT: "₸",
  RUB: "₽",
  USD: "$",
};

function currencySymbol(code) {
  return CURRENCY[code] || "₸";
}

function formatPrice(value, currency = "KZT") {
  return `${new Intl.NumberFormat("ru-RU").format(Number(value) || 0)} ${currencySymbol(currency)}`;
}

function formatPhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (!/^7\d{10}$/.test(digits)) return String(value || "");
  return `+${digits[0]} ${digits.slice(1, 4)} ${digits.slice(4, 7)} ${digits.slice(7, 9)} ${digits.slice(9, 11)}`;
}

function formatTotals(totals = {}) {
  return Object.entries(totals)
    .map(([currency, sum]) => formatPrice(sum, currency))
    .join(" · ");
}

function formatDate(ts) {
  if (!ts) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(ts));
}

function formatDateOnly(ts) {
  if (!ts) return "—";
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(new Date(ts));
}

function formatDateLong(ts) {
  if (!ts) return "";
  const formatted = new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(ts));
  return /г\.?$/.test(formatted) ? formatted : `${formatted} г.`;
}

function formatCatalogDate(date = new Date()) {
  return new Intl.DateTimeFormat("ru-RU", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

function catalogFilename(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `ns-capital-catalog-${year}-${month}-${day}.pdf`;
}

function isProductVisible(product) {
  return !(product && (product.visible === false || product.visible === 0));
}

function isBundleProduct(product) {
  return Boolean(product?.isBundle) || String(product?.id || "").startsWith("bundle-");
}

function dash(value) {
  const text = String(value ?? "").trim();
  return text || "—";
}

function shortOrderId(id) {
  const compact = String(id || "").replace(/-/g, "");
  return compact.slice(0, 8) || "order";
}

function invoiceNumberLabel(order) {
  const number = Number(order && order.invoiceNumber);
  if (Number.isInteger(number) && number > 0) return String(number);
  return shortOrderId(order && order.id);
}

function localDateStamp(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function orderPdfFilename(order, docType = "order", date = new Date()) {
  const prefix = docType === "invoice" ? "schet-faktura" : "order";
  const idPart = docType === "invoice" ? invoiceNumberLabel(order) : shortOrderId(order && order.id);
  return `${prefix}-${idPart}-${localDateStamp(date)}.pdf`;
}

const ONES = ["", "один", "два", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
const ONES_F = ["", "одна", "две", "три", "четыре", "пять", "шесть", "семь", "восемь", "девять"];
const TEENS = [
  "десять",
  "одиннадцать",
  "двенадцать",
  "тринадцать",
  "четырнадцать",
  "пятнадцать",
  "шестнадцать",
  "семнадцать",
  "восемнадцать",
  "девятнадцать",
];
const TENS = ["", "", "двадцать", "тридцать", "сорок", "пятьдесят", "шестьдесят", "семьдесят", "восемьдесят", "девяносто"];
const HUNDREDS = ["", "сто", "двести", "триста", "четыреста", "пятьсот", "шестьсот", "семьсот", "восемьсот", "девятьсот"];

function pluralForm(n, one, few, many) {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return many;
  if (last === 1) return one;
  if (last >= 2 && last <= 4) return few;
  return many;
}

function triadToWords(n, feminine) {
  const hundred = Math.floor(n / 100);
  const rest = n % 100;
  const ten = Math.floor(rest / 10);
  const one = rest % 10;
  const parts = [];
  if (hundred) parts.push(HUNDREDS[hundred]);
  if (ten === 1) {
    parts.push(TEENS[one]);
  } else {
    if (ten) parts.push(TENS[ten]);
    if (one) parts.push((feminine ? ONES_F : ONES)[one]);
  }
  return parts.join(" ");
}

function integerToWords(value) {
  const n = Math.floor(Math.abs(Number(value) || 0));
  if (!n) return "ноль";
  const billions = Math.floor(n / 1e9);
  const millions = Math.floor((n % 1e9) / 1e6);
  const thousands = Math.floor((n % 1e6) / 1e3);
  const rest = n % 1e3;
  const parts = [];
  if (billions) {
    parts.push(triadToWords(billions, false), pluralForm(billions, "миллиард", "миллиарда", "миллиардов"));
  }
  if (millions) {
    parts.push(triadToWords(millions, false), pluralForm(millions, "миллион", "миллиона", "миллионов"));
  }
  if (thousands) {
    parts.push(triadToWords(thousands, true), pluralForm(thousands, "тысяча", "тысячи", "тысяч"));
  }
  if (rest) parts.push(triadToWords(rest, false));
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

function amountInWords(amount, currency = "KZT") {
  const value = Math.abs(Number(amount) || 0);
  const whole = Math.floor(value);
  const fraction = Math.round((value - whole) * 100);
  const words = integerToWords(whole);
  const titled = words.charAt(0).toUpperCase() + words.slice(1);
  if (currency === "KZT") {
    return `${titled} тенге ${String(fraction).padStart(2, "0")} тиын`;
  }
  if (currency === "RUB") {
    return `${titled} ${pluralForm(whole, "рубль", "рубля", "рублей")} ${String(fraction).padStart(2, "0")} коп.`;
  }
  if (currency === "USD") {
    return `${titled} ${pluralForm(whole, "доллар", "доллара", "долларов")} ${String(fraction).padStart(2, "0")} цент.`;
  }
  return `${titled} ${currency}`;
}

function ordersRegistryFilename(date = new Date()) {
  return `ns-capital-orders-${localDateStamp(date)}.pdf`;
}

function lineSumOf(item) {
  if (item && item.lineSum != null && item.lineSum !== "") return Number(item.lineSum) || 0;
  return (Number(item?.price) || 0) * (Number(item?.qty) || 0);
}

function totalsFromOrder(order) {
  const totals = {};
  const source = order && order.totals && typeof order.totals === "object" ? order.totals : null;
  if (source && Object.keys(source).length) {
    Object.entries(source).forEach(([currency, sum]) => {
      totals[currency || "KZT"] = Number(sum) || 0;
    });
    return totals;
  }
  (order?.items || []).forEach((item) => {
    const currency = item.currency || "KZT";
    totals[currency] = (totals[currency] || 0) + lineSumOf(item);
  });
  return totals;
}

module.exports = {
  CURRENCY,
  currencySymbol,
  formatPrice,
  formatPhone,
  formatTotals,
  formatDate,
  formatDateOnly,
  formatDateLong,
  formatCatalogDate,
  catalogFilename,
  isProductVisible,
  isBundleProduct,
  dash,
  shortOrderId,
  invoiceNumberLabel,
  localDateStamp,
  orderPdfFilename,
  ordersRegistryFilename,
  lineSumOf,
  totalsFromOrder,
  amountInWords,
};
