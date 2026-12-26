const WA = "+7 777 770 09 15";
const WA_LINK = "https://wa.me/77777700915";

function normalize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}\s+%₽₸$.,-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function hasAny(text, words) {
  return words.some((w) => text.includes(w));
}

function hasWord(text, words) {
  return words.some((word) => {
    const escaped = String(word).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`, "u").test(text);
  });
}

function detectSignals(text) {
  return {
    greeting:
      hasAny(text, ["привет", "здравств", "добрый день", "добрый вечер", "доброе утро"]) ||
      hasWord(text, ["hello", "hi"]),
    price: hasAny(text, [
      "цена",
      "цены",
      "цену",
      "цене",
      "ценам",
      "ценой",
      "ценник",
      "стоим",
      "стоит",
      "стоил",
      "сколк",
      "прайс",
      "тариф",
      "оплат",
      "бюджет",
      "дорого",
      "дешев",
    ]),
    diagnostics: hasAny(text, ["диагност", "проверить бизнес", "разобрать финанс", "аудит финанс"]),
    accounting: hasAny(text, ["управленческ", "учёт", "учет", "p&l", "pnl", "cash flow", "кэш", "план-факт", "план факт", "отчётн", "отчетн"]),
    automation: hasAny(text, ["автоматиз", "1с", "1c", "excel", "программа", "софт"]),
    model: hasAny(text, ["модел", "инвест", "расширен", "открыть точк", "новый проект", "прогноз", "сценари"]),
    cfo: hasAny(text, ["cfo", "финдир", "финансовый директор", "аутсорс", "аутсорс"]),
    cases: hasAny(text, ["кейс", "пример работ", "ваш опыт", "результаты клиент"]),
    contacts: hasAny(text, ["контакт", "телефон", "whatsapp", "ватсап", "вацап", "почт", "email", "mail", "связаться", "написать вам"]),
    services: hasAny(text, ["услуг", "что делаете", "чем помога", "консалт", "какие направ"]),
    process: hasAny(text, ["как работ", "этап", "процесс", "с чего начать", "как начать"]),
    audience: hasAny(text, ["для кого", "подойдет", "подойдёт", "кому нуж"]),
    catalog: hasAny(text, ["товар", "магазин", "каталог", "купить", "шаблон", "таблиц", "комплект", "excel", "продукт"]),
    profitDrop: hasAny(text, [
      "прибыл нет",
      "нет прибыл",
      "прибыли нет",
      "прибыль пада",
      "снижени прибыл",
      "выручка раст",
      "выручка растет",
      "выручка растёт",
      "денег не хвата",
      "денег нет",
      "кассов",
      "разрыв",
      "убыт",
      "не понимаю куда",
      "куда уходят",
      "расход раст",
      "много расход",
    ]),
    growth: hasAny(text, ["растем", "растём", "масштабир", "открываем", "филиал", "новую точку"]),
    noCfoNeed: hasAny(text, ["нет финансово", "без финансово", "нет финдир", "сам веду", "ведёт бухгалтер", "только бухгалтер"]),
    industryProd: hasAny(text, ["производ", "завод", "цех"]),
    industryFood: hasAny(text, ["общепит", "ресторан", "кафе", "кухн", "food"]),
    industryTrade: hasAny(text, ["торговл", "магазин", "ритейл", "опт"]),
    numbers: hasAny(text, ["млн", "оборот", "выручк", "маржа", "рентабельн"]),
  };
}

function recommendFormat(signals) {
  if (signals.model || signals.growth) {
    return {
      name: "Финансовая модель / расчёт проекта",
      why: "Сначала нужно понять экономику до вложений, а не после кассовых разрывов.",
      price: "стоимость рассчитывается индивидуально",
    };
  }
  if (signals.cfo || signals.noCfoNeed) {
    return {
      name: "CFO на аутсорсинге или сопровождение",
      why: "Нужна регулярная финансовая функция, а не разовая таблица.",
      price: "сопровождение от 100 000 ₸/мес, CFO — индивидуально",
    };
  }
  if (signals.accounting || signals.automation) {
    return {
      name: "Внедрение управленческого учёта",
      why: "Без понятной системы P&L / Cash Flow решения остаются на ощущениях.",
      price: "от 300 000 ₸",
    };
  }
  return {
    name: "Финансовая диагностика",
    why: "Это самый быстрый способ увидеть, где теряется прибыль и с чего начать систему.",
    price: "от 50 000 ₸",
  };
}

function situationReply(text, signals) {
  const format = recommendFormat(signals);
  const lines = [];

  lines.push("Понял ситуацию. Такое часто бывает у растущего бизнеса: продажи есть, а управляемости деньгами нет.");

  if (signals.profitDrop) {
    lines.push(
      "Если выручка растёт, а прибыли/денег не хватает, обычно смотрим:\n" +
        "1) реальную маржу по направлениям;\n" +
        "2) постоянные и переменные расходы;\n" +
        "3) кассовые разрывы и обязательства;\n" +
        "4) где прибыль «съедается» без контроля."
    );
  }

  if (signals.industryProd) {
    lines.push(
      "Для производства особенно важно разделить рентабельность продуктов/направлений и убрать убыточные позиции — у нас был кейс: +20% операционной прибыли."
    );
  } else if (signals.industryFood) {
    lines.push(
      "В общепите часто помогают Food Cost, контроль списаний и прибыльность меню — в кейсе: −30% затрат и +6 000 000 ₸ прибыли."
    );
  } else if (signals.industryTrade) {
    lines.push(
      "В торговле обычно сначала считаем валовую маржу по категориям, запасы и оборачиваемость — иначе рост оборота легко «съедает» деньги."
    );
  }

  lines.push(`Практичный следующий шаг для вас: ${format.name}. ${format.why}\nОриентир: ${format.price}.`);
  lines.push(
    `Могу подсказать, какие цифры подготовить к разбору, или сразу соединить с командой в WhatsApp: ${WA}`
  );

  return lines.join("\n\n");
}

function pricingReply(signals) {
  if (signals.diagnostics) {
    return `Диагностика — от 50 000 ₸. Это разовый разбор: где зарабатываете, куда уходят деньги и что делать дальше.\n\nЕсли нужно, помогу понять, хватит ли диагностики или сразу смотреть внедрение учёта.`;
  }
  if (signals.accounting || signals.automation) {
    return `Внедрение управленческого учёта — от 300 000 ₸. Внутри: P&L, Cash Flow, аналитика по направлениям, план-факт.\n\nДальше часто берут сопровождение от 100 000 ₸/мес.`;
  }
  if (signals.cfo) {
    return `CFO на аутсорсинге считается индивидуально: зависит от оборота, количества юрлиц/направлений и глубины вовлечения.\n\nНапишите в WhatsApp ${WA} — рассчитаем под ваш контур.`;
  }
  if (signals.model) {
    return `Финансовая модель считается индивидуально под проект (точка, расширение, инвестиции).\n\nОпишите задачу в двух фразах — подскажу объём. Или сразу: ${WA_LINK}`;
  }

  return (
    "Ориентиры по форматам NS Capital:\n" +
    "• Диагностика — от 50 000 ₸\n" +
    "• Внедрение системы учёта — от 300 000 ₸\n" +
    "• Сопровождение — от 100 000 ₸ / месяц\n" +
    "• CFO на аутсорсинге — индивидуально\n\n" +
    "Точная цена зависит от масштаба и задачи. Напишите, что сейчас больнее: прибыль, касса или отсутствие системы — подберу формат."
  );
}

function buildLocalToolArgs(name, userMessage, text) {
  const args = {};
  if (name === "search_catalog" || name === "catalog") {
    const productHints = [
      "p&l",
      "p l",
      "pnl",
      "cash",
      "кэш",
      "баланс",
      "дебитор",
      "календар",
      "комплект",
    ];
    const hint = productHints.find((h) => text.includes(h));
    const browse = hasAny(text, ["каталог", "товар", "какие", "покажи", "список", "магазин", "шаблон"]);
    if (hint === "p&l" || hint === "p l" || hint === "pnl") {
      args.query = "pnl";
    } else if (hint) {
      args.query = hint;
    } else {
      args.query = browse ? "" : userMessage;
    }
  } else if (name === "get_pricing" || name === "pricing") {
    args.topic = text;
  } else if (name === "create_lead" || name === "lead") {
    args.interest = userMessage;
  }
  return args;
}

function formatToolResult(result) {
  if (result == null) return "";
  if (typeof result === "string") return result;
  if (result.error) return `Ошибка: ${result.error}`;
  if (result.summary) return String(result.summary);
  if (result.message) return String(result.message);
  if (Array.isArray(result.items)) {
    return result.items
      .map((item) => {
        if (typeof item === "string") return `• ${item}`;
        const price =
          item.price != null
            ? ` — ${Number(item.price).toLocaleString("ru-RU")} ${item.currency || "₸"}`
            : "";
        return `• ${item.name || item.title || "—"}${price}${item.description ? `: ${item.description}` : ""}`;
      })
      .join("\n");
  }
  try {
    return JSON.stringify(result, null, 2);
  } catch {
    return String(result);
  }
}

/**
 * Local fallback: try registry functions by keywords, then rule-based consultant.
 */
async function localReply({ userMessage, history = [], attachments = [], registry, ctx }) {
  if (attachments.length) {
    const names = attachments.map((f) => f.name).join(", ");
    const textFiles = attachments.filter((f) => f.kind === "text");
    const images = attachments.filter((f) => f.kind === "image");

    let preview = "";
    if (textFiles[0]?.text) {
      preview =
        "\n\nФрагмент из файла «" +
        textFiles[0].name +
        "»:\n" +
        String(textFiles[0].text).slice(0, 500).trim() +
        (textFiles[0].text.length > 500 ? "…" : "");
    }

    return (
      `Получил вложение: ${names}.` +
      (images.length ? " Изображение принято — для полного разбора картинки нужен подключённый ИИ-ключ." : "") +
      preview +
      "\n\nМогу подсказать по услугам NS Capital или разобрать ситуацию, если опишете цифры/вопрос текстом.\n" +
      `Для детального разбора документов также можно написать в WhatsApp: ${WA}`
    );
  }

  const text = normalize(userMessage);
  if (!text) {
    return "Напишите вопрос — например, про услуги, цены или вашу ситуацию в бизнесе.";
  }

  const signals = detectSignals(text);

  // Prefer registered functions when keywords match — but not over clear business situations
  const preferConsulting =
    signals.profitDrop || signals.growth || signals.noCfoNeed || signals.numbers;
  if (registry && !preferConsulting) {
    const catalogFn = registry.get("search_catalog");
    const catalogHit =
      catalogFn &&
      ((catalogFn.local && catalogFn.local.keywords) || []).some((keyword) =>
        text.includes(String(keyword).toLowerCase())
      );
    const matched = catalogHit ? catalogFn : registry.matchLocal(text);
    if (matched) {
      const args = buildLocalToolArgs(matched.name, userMessage, text);
      const result = await registry.run(matched.name, args, {
        ...ctx,
        userMessage,
        history,
      });
      const formatted = formatToolResult(result);
      if (formatted) return formatted;
    }
  }
  const prevUser = [...history]
    .reverse()
    .find((m) => m.role === "user" && m.content);
  const prevSignals = prevUser ? detectSignals(normalize(prevUser.content)) : null;

  if (signals.greeting && text.split(" ").length < 5) {
    return (
      "Здравствуйте! Я ИИ-консультант NS Capital.\n\n" +
      "Могу помочь с услугами, ценами, каталогом таблиц и разобрать вашу ситуацию: куда уходят деньги, почему мало прибыли, с чего начать учёт или CFO.\n\n" +
      "Опишите бизнес в 1–2 предложениях — подскажу конкретный следующий шаг."
    );
  }

  if (signals.contacts) {
    return (
      `Контакты NS Capital:\n` +
      `• Телефон / WhatsApp: ${WA}\n` +
      `• Ссылка: ${WA_LINK}\n` +
      `• Email: nstcompany@mail.ru\n` +
      `• Астана · Алматы · весь Казахстан`
    );
  }

  if (signals.services && !signals.profitDrop && !signals.price) {
    return (
      "NS Capital помогает выстроить финансовую систему бизнеса:\n" +
      "1) диагностика\n" +
      "2) управленческий учёт\n" +
      "3) автоматизация учёта\n" +
      "4) финансовые модели\n" +
      "5) CFO на аутсорсинге\n\n" +
      "Коротко: показываем, сколько зарабатываете, куда уходят деньги, где теряется прибыль и что делать дальше.\n" +
      "Какая задача сейчас главная?"
    );
  }

  if (signals.process) {
    return (
      "Обычно работаем так:\n" +
      "1. Диагностика — фиксируем текущую картину\n" +
      "2. Анализ — находим причины проблем\n" +
      "3. Настройка учёта — отчёты и инструменты\n" +
      "4. Контроль — регулярная система для собственника\n\n" +
      "Чаще всего лучший старт — диагностика от 50 000 ₸. Хотите, помогу сформулировать запрос?"
    );
  }

  if (signals.audience) {
    return (
      "Обычно к нам приходят собственники и растущие компании, когда:\n" +
      "• цифр не хватает для решений;\n" +
      "• есть кассовые разрывы;\n" +
      "• оборот уже около 100+ млн ₸;\n" +
      "• нужен CFO, но штатный пока рано;\n" +
      "• планируется расширение.\n\n" +
      "Расскажите про ваш бизнес — скажу, какой формат логичнее."
    );
  }

  if (signals.cases && !signals.profitDrop) {
    return (
      "Примеры результатов:\n" +
      "• Производство: +20% операционной прибыли после диагностики и план-факта.\n" +
      "• Общепит: −30% затрат и +6 000 000 ₸ прибыли.\n\n" +
      "Результат зависит от исходной точки, но подход один — управляемость через цифры.\n" +
      "В какой отрасли ваш бизнес?"
    );
  }

  if (signals.price) {
    return pricingReply(signals);
  }

  if (signals.diagnostics && !signals.profitDrop) {
    return (
      "Финансовая диагностика — стартовая точка.\n" +
      "Разбираем: сколько бизнес реально зарабатывает, куда уходят деньги и где теряется прибыль.\n\n" +
      "Результат для собственника: ясная картина и конкретные шаги.\n" +
      `Ориентир: от 50 000 ₸.\n\nНаписать команде: ${WA}`
    );
  }

  if (signals.accounting && !signals.profitDrop) {
    return (
      "Внедряем управленческий учёт: P&L, Cash Flow, управленческий баланс, аналитика по направлениям и план-факт.\n\n" +
      "Цель — видеть реальную экономику, а не только бухгалтерские цифры.\n" +
      "Формат «Внедрение» — от 300 000 ₸, далее можно перейти на ежемесячное сопровождение."
    );
  }

  if (signals.automation && !signals.profitDrop && !signals.catalog) {
    return (
      "Помогаем с автоматизацией учёта: выбираем подход, ставим задачу команде/подрядчикам, проверяем логику отчётов и доводим до рабочего результата.\n\n" +
      "Важно: автоматизация без понятной логики учёта часто закрепляет хаос. Обычно сначала модель управления, потом софт."
    );
  }

  if (signals.model && !signals.profitDrop) {
    return (
      "Строим финансовые модели для новых проектов, расширения и инвестиций: выручка, затраты, денежный поток, безубыточность и сценарии.\n\n" +
      `Это помогает принять решение до запуска. Для расчёта стоимости: ${WA}`
    );
  }

  if (signals.cfo && !signals.profitDrop) {
    return (
      "CFO на аутсорсинге — функция финансового директора без полноценного департамента в штате.\n\n" +
      "Берём контроль цифр, отчётность собственнику и регулярные управленческие решения. Стоимость индивидуальная."
    );
  }

  if (signals.profitDrop || signals.growth || signals.noCfoNeed || signals.numbers) {
    return situationReply(text, signals);
  }

  if (prevSignals && (prevSignals.profitDrop || prevSignals.growth || prevSignals.noCfoNeed)) {
    if (hasAny(text, ["да", "давай", "хочу", "нужна", "нужен", "интерес", "подскажи", "какие цифры", "что подгот"])) {
      return (
        "К первому разбору обычно достаточно:\n" +
        "• выручка и расходы за 3–6 месяцев;\n" +
        "• остатки денег и долги;\n" +
        "• список направлений/точек;\n" +
        "• что сейчас больше всего беспокоит собственника.\n\n" +
        `Даже неполный набор уже позволяет начать диагностику. Можем продолжить здесь или в WhatsApp: ${WA}`
      );
    }
  }

  const format = recommendFormat(signals);
  return (
    "Могу разобрать это как финансовый консультант NS Capital.\n\n" +
    "Если коротко про ваш запрос: чаще всего здесь помогает «" +
    format.name +
    "». " +
    format.why +
    `\nОриентир: ${format.price}.\n\n` +
    "Напишите чуть конкретнее: отрасль, примерный оборот и что болит сильнее — прибыль, касса или отсутствие отчётов. Тогда дам точный план первых шагов.\n\n" +
    `Или сразу команде в WhatsApp: ${WA}`
  );
}

module.exports = {
  localReply,
  detectSignals,
  normalize,
  pricingReply,
  WA,
  WA_LINK,
};
