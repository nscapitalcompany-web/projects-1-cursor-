/**
 * Soft lead / WhatsApp escalation helper.
 * @type {import("../ai-core/types").FunctionDefinition}
 */
module.exports = {
  name: "create_lead",
  description:
    "Сохранить заявку для команды NS Capital и предложить WhatsApp. Используй, когда нужен персональный расчёт, сложный разбор цифр или пользователь хочет поговорить с человеком. Не утверждай, что менеджер уже позвонил.",
  parameters: {
    type: "object",
    properties: {
      interest: {
        type: "string",
        description: "Кратко: чем интересуется клиент.",
      },
      name: {
        type: "string",
        description: "Имя клиента, если известно.",
      },
      phone: {
        type: "string",
        description: "Телефон, если известен.",
      },
    },
    required: ["interest"],
  },
  local: {
    keywords: ["whatsapp", "ватсап", "вацап", "связаться", "написать вам", "оставить заявк", "консультац", "поговорить", "менеджер"],
    priority: 6,
  },
  handler(args, ctx) {
    const wa = (ctx.config && ctx.config.whatsappUrl) || "https://wa.me/77777700915";
    const interest = String(args.interest || "консультация").trim().slice(0, 300);
    const name = String(args.name || "").trim().slice(0, 80);
    const phone = String(args.phone || "").trim().slice(0, 32);
    const userMessage = String((ctx && ctx.userMessage) || "").slice(0, 500);
    const persistLead = ctx && ctx.config && ctx.config.persistLead;
    const failSave = (reason, error) => {
      console.error("Chat lead persist error:", {
        reason,
        interest,
        hasName: Boolean(name),
        hasPhone: Boolean(phone),
        messageLength: userMessage.length,
        error: error ? error.message || String(error) : undefined,
      });
      return {
        ok: false,
        error: "Не удалось сохранить заявку. Попробуйте ещё раз или свяжитесь напрямую.",
        whatsapp: wa,
        interest,
        name: name || null,
        phone: phone || null,
      };
    };

    if (typeof persistLead !== "function") {
      return failSave("persistLead_missing");
    }

    try {
      const saved = persistLead({
        interest,
        name: name || null,
        phone: phone || null,
        userMessage,
      });
      if (!saved || !saved.id) {
        return failSave("persistLead_empty_result");
      }
    } catch (error) {
      return failSave("persistLead_threw", error);
    }

    const preset = [
      name ? `Здравствуйте! Меня зовут ${name}.` : "Здравствуйте!",
      `Интересует: ${interest}.`,
      phone ? `Мой телефон: ${phone}.` : "",
      "Можем обсудить детали?",
    ]
      .filter(Boolean)
      .join(" ");

    const link = `${wa}?text=${encodeURIComponent(preset)}`;

    return {
      ok: true,
      summary:
        `Заявку сохранили для команды NS Capital. Это ещё не подтверждённый звонок менеджера.\n\n` +
        `• WhatsApp: +7 777 770 09 15\n` +
        `• Написать в WhatsApp: ${wa}\n` +
        `• Email: nstcompany@mail.ru\n\n` +
        (name || phone
          ? "Текст обращения уже подготовлен, его можно отправить в WhatsApp, чтобы ускорить ответ."
          : "Чтобы ускорить ответ, напишите в WhatsApp по номеру или откройте чат по ссылке."),
      whatsapp: link,
      interest,
      name: name || null,
      phone: phone || null,
    };
  },
};
