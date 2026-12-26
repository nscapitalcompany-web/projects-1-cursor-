import { isBundleProduct } from "./format.js";

export const PRODUCT_META = {
  "bundle-full-finance-kit": {
    format: "Excel · комплект",
    audience: "Для собственника, который хочет сразу собрать финансовую систему",
    includes: [
      "P&L — прибыль и убытки",
      "Cash Flow — движение денег",
      "Платёжный календарь",
      "Управленческий баланс",
      "Контроль дебиторки",
    ],
  },
  "007880a8-0e97-4929-8e53-e9f5ed87ab6d": {
    format: "Excel",
    audience: "Чтобы видеть, сколько бизнес реально зарабатывает",
    includes: ["Выручка и себестоимость", "Операционные расходы", "Маржа и чистая прибыль", "План-факт по периодам"],
  },
  "20e3279d-5bf3-41d0-8399-3f0a20b1457a": {
    format: "Excel",
    audience: "Чтобы понимать, где деньги, а не только прибыль на бумаге",
    includes: ["Поступления и платежи", "Остатки на счетах", "Операционный cash flow", "Контроль кассовых разрывов"],
  },
  "9711d3a4-55fa-4ad7-8947-3fca84dc3c5e": {
    format: "Excel",
    audience: "Для планирования платежей на ближайшие недели",
    includes: ["График поступлений", "График платежей", "Приоритеты оплат", "Прогноз остатка"],
  },
  "c0e847bb-6773-4598-96ba-86b8527e2fe4": {
    format: "Excel",
    audience: "Чтобы видеть активы, долги и капитал бизнеса целиком",
    includes: ["Активы", "Обязательства", "Капитал", "Структура для собственника"],
  },
  "f7a6edc6-9228-4bd0-9b61-4768f0d54319": {
    format: "Excel",
    audience: "Чтобы контролировать, кто сколько должен и когда платит",
    includes: ["Список дебиторов", "Сроки и просрочки", "Суммы к взысканию", "Приоритеты работы с долгами"],
  },
};

export function getProductMeta(product) {
  if (!product) {
    return { format: "Excel", audience: "", includes: [] };
  }
  if (PRODUCT_META[product.id]) return PRODUCT_META[product.id];

  const name = String(product.name || "").toLowerCase();
  if (isBundleProduct(product) || name.includes("комплект")) {
    return PRODUCT_META["bundle-full-finance-kit"];
  }
  if (name.includes("p&l") || name.includes("прибыл")) {
    return PRODUCT_META["007880a8-0e97-4929-8e53-e9f5ed87ab6d"];
  }
  if (name.includes("cash") || name.includes("движен")) {
    return PRODUCT_META["20e3279d-5bf3-41d0-8399-3f0a20b1457a"];
  }
  if (name.includes("календар") || name.includes("платеж")) {
    return PRODUCT_META["9711d3a4-55fa-4ad7-8947-3fca84dc3c5e"];
  }
  if (name.includes("баланс")) {
    return PRODUCT_META["c0e847bb-6773-4598-96ba-86b8527e2fe4"];
  }
  if (name.includes("дебитор")) {
    return PRODUCT_META["f7a6edc6-9228-4bd0-9b61-4768f0d54319"];
  }
  return {
    format: "Excel",
    audience: "Шаблон управленческого учёта NS Capital",
    includes: product.description ? [product.description] : ["Готовая структура отчёта", "Формат Excel"],
  };
}
