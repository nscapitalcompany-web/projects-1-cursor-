const { isProductVisible } = require("../format-utils");

/**
 * Search / list shop products for the AI consultant.
 * @type {import("../ai-core/types").FunctionDefinition}
 */
module.exports = {
  name: "search_catalog",
  description:
    "Поиск и список товаров магазина NS Capital (Excel-шаблоны: P&L, Cash Flow, баланс и др.). Используй, когда пользователь спрашивает про товары, каталог, таблицы, шаблоны или цены продуктов.",
  parameters: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "Поисковый запрос (название или тема). Пусто — вернуть весь видимый каталог.",
      },
      limit: {
        type: "number",
        description: "Максимум позиций в ответе (по умолчанию 10).",
      },
    },
  },
  local: {
    keywords: [
      "товар",
      "каталог",
      "купить таблиц",
      "шаблон",
      "таблиц",
      "комплект",
      "продукт",
      "в магазине",
      "из магазина",
      "p&l",
      "p l",
      "pnl",
      "cash flow",
      "дебитор",
      "платежн",
    ],
    priority: 5,
  },
  handler(args, ctx) {
    const getProducts = ctx.getProducts || (() => []);
    let all = [];
    try {
      all = getProducts().filter((p) => p && isProductVisible(p));
    } catch {
      return {
        summary: "Каталог временно недоступен. Напишите в WhatsApp, и мы подскажем по наличию.",
        items: [],
      };
    }
    const normalizeSearch = (value) =>
      String(value || "")
        .toLowerCase()
        .replace(/ё/g, "е")
        .replace(/p\s*&\s*l/g, "pnl")
        .replace(/\bp\s+l\b/g, "pnl")
        .replace(/&/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    const q = normalizeSearch(args.query);
    const limit = Math.min(Math.max(Number(args.limit) || 10, 1), 20);

    let items = all;
    if (q) {
      const words = q.split(/\s+/).filter((word) => word.length >= 2);
      const needles = words.length ? words : [q];
      items = all.filter((p) => {
        const hay = normalizeSearch(`${p.name || ""} ${p.description || ""}`);
        return needles.some((word) => hay.includes(word));
      });
    }

    items = items.slice(0, limit).map((p) => ({
      id: p.id,
      name: p.name,
      price: p.price,
      currency: p.currency || "KZT",
      description: p.description || "",
      inStock: (p.quantity == null ? true : Number(p.quantity) > 0),
    }));

    if (!items.length) {
      return {
        summary:
          q
            ? `По запросу «${args.query}» в каталоге ничего не найдено. Могу показать весь каталог или подобрать услугу консалтинга.`
            : "Каталог сейчас пуст.",
        items: [],
      };
    }

    const lines = items.map((item) => {
      const price = Number(item.price || 0).toLocaleString("ru-RU");
      const stock = item.inStock ? "" : " (нет в наличии)";
      return `• ${item.name} — ${price} ${item.currency === "KZT" ? "₸" : item.currency}${stock}\n  ${item.description}`;
    });

    return {
      summary: `Нашёл ${items.length} ${items.length === 1 ? "позицию" : items.length < 5 ? "позиции" : "позиций"}:\n\n${lines.join("\n\n")}\n\nМогу подсказать, что лучше взять под вашу задачу, или оформить заказ на сайте.`,
      items,
    };
  },
};
