const BANDS = [
  {
    id: "diagnostics",
    name: "Финансовая диагностика",
    price: "от 50 000 ₸",
    note: "Разовый разбор: где зарабатываете, куда уходят деньги, что делать дальше.",
    keywords: ["диагност", "аудит"],
  },
  {
    id: "implementation",
    name: "Внедрение управленческого учёта",
    price: "от 300 000 ₸",
    note: "P&L, Cash Flow, аналитика по направлениям, план-факт.",
    keywords: ["внедрен", "учёт", "учет", "p&l", "cash"],
  },
  {
    id: "support",
    name: "Сопровождение",
    price: "от 100 000 ₸ / месяц",
    note: "Регулярный контроль цифр после внедрения системы.",
    keywords: ["сопровожд", "ежемесяч"],
  },
  {
    id: "cfo",
    name: "CFO на аутсорсинге",
    price: "индивидуально",
    note: "Зависит от оборота, юрлиц/направлений и глубины вовлечения.",
    keywords: ["cfo", "финдир", "директор"],
  },
  {
    id: "model",
    name: "Финансовая модель",
    price: "индивидуально",
    note: "Под проект: точка, расширение, инвестиции.",
    keywords: ["модел", "инвест", "прогноз"],
  },
];

/**
 * Service pricing bands for NS Capital consulting.
 * @type {import("../ai-core/types").FunctionDefinition}
 */
module.exports = {
  name: "get_pricing",
  description:
    "Ориентиры по ценам услуг NS Capital (диагностика, внедрение, сопровождение, CFO, модели). Не выдумывай точные индивидуальные цены — давай вилки и предлагай связаться для расчёта.",
  parameters: {
    type: "object",
    properties: {
      topic: {
        type: "string",
        description: "Тема или услуга (диагностика, учёт, CFO, модель). Пусто — все ориентиры.",
      },
    },
  },
  local: {
    // Avoid bare "цен" — it false-matches "процент", "оценка", etc.
    keywords: [
      "цена",
      "цены",
      "цену",
      "цене",
      "стоим",
      "стоит",
      "прайс",
      "тариф",
      "бюджет",
      "сколько стоит",
      "оплат",
      "дорого",
      "дешев",
    ],
    priority: 8,
  },
  handler(args) {
    const topic = String(args.topic || "")
      .toLowerCase()
      .replace(/ё/g, "е");

    let matched = BANDS;
    if (topic) {
      const filtered = BANDS.filter((b) =>
        b.keywords.some((k) => topic.includes(k) || b.name.toLowerCase().includes(topic))
      );
      if (filtered.length) matched = filtered;
    }

    const lines = matched.map((b) => `• ${b.name} — ${b.price}\n  ${b.note}`);
    const summary =
      matched.length === BANDS.length
        ? "Ориентиры по форматам NS Capital:\n\n" +
          lines.join("\n\n") +
          "\n\nТочная цена зависит от масштаба и задачи. Напишите, что сейчас больнее: прибыль, касса или отсутствие системы — подберу формат."
        : lines.join("\n\n") +
          "\n\nМогу уточнить формат под ваш оборот и отрасль или соединить с командой в WhatsApp.";

    return {
      summary,
      items: matched.map((b) => ({
        id: b.id,
        name: b.name,
        price: b.price,
        description: b.note,
      })),
    };
  },
};
