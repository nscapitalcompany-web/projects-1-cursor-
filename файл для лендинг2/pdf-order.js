const {
  PAGE_MARGIN,
  collectPdf,
  contentBottom,
  createPdfDocument,
  drawFooters,
  loadLogo,
  prepareRaster,
} = require("./pdf-core");
const {
  dash,
  formatDate,
  formatDateLong,
  formatDateOnly,
  formatPhone,
  formatPrice,
  lineSumOf,
  invoiceNumberLabel,
  shortOrderId,
  totalsFromOrder,
} = require("./format-utils");
const { sellerInvoiceReady, sellerInvoiceBlockReason } = require("./company-config");

const INVOICE_DISCLAIMER =
  "ИИК, БИК и банк продавца не указаны. Внесите их во вкладке «Реквизиты» в админке.";
const TABLE_HEADER_H = 22;
const TAX_HEADER_H = 32;
const ROW_PAD_Y = 5;

function contentWidth(doc) {
  return doc.page.width - PAGE_MARGIN * 2;
}

function statusLabel(order) {
  if (order?.deletedAt) return "УДАЛЁН";
  if (order?.status === "done") return "Обработан";
  return "Новый";
}

function sourceLabel(order) {
  return order?.source === "product" ? "Быстрый заказ" : "Корзина";
}

function sellerDisplayName(company) {
  return String(company?.legalNameFull || company?.legalName || company?.name || "").trim() || "—";
}

function vatMeta(company) {
  if (!company?.vatPayer) {
    return { rateLabel: "Без НДС", rate: 0 };
  }
  const numeric = Number(String(company.vatRate || "").replace(",", ".").replace(/[^\d.]/g, ""));
  return {
    rateLabel: String(company.vatRate || "").trim() || "НДС",
    rate: Number.isFinite(numeric) ? numeric : 0,
  };
}

function splitVat(sum, vat) {
  const total = Number(sum) || 0;
  if (!vat.rate) return { without: total, vat: 0, total };
  const without = total / (1 + vat.rate / 100);
  return { without, vat: total - without, total };
}

function moneyPlain(value) {
  return new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value) || 0);
}

function drawLogoAndSeller(doc, company, logoBuffer, invoiceMode) {
  const left = PAGE_MARGIN;
  const top = 34;
  const logoSize = 44;
  let textX = left;

  if (logoBuffer) {
    try {
      doc.image(logoBuffer, left, top, { fit: [logoSize, logoSize] });
      textX = left + logoSize + 12;
    } catch {
      textX = left;
    }
  }

  const sellerName = invoiceMode ? company.legalName || company.name : company.name;
  doc.fillColor("#06101c").font("Catalog-Bold").fontSize(invoiceMode ? 12 : 15);
  doc.text(sellerName || company.name, textX, top + 1, { width: 360 });
  doc.fillColor("#6e7c8c").font("Catalog").fontSize(8.5);
  if (invoiceMode) {
    doc.text(`БИН ${dash(company.bin)}  ·  ${dash(company.address)}`, textX, top + 20, { width: 420 });
    doc.text(`${company.phone}  ·  ${company.email}`, textX, top + 34, { width: 420 });
    return top + 54;
  }
  doc.text(company.region, textX, top + 22, { width: 280 });
  return top + 46;
}

function drawOrderHeader(doc, company, logoBuffer, order, invoiceMode, compact) {
  if (compact) {
    const y = 32;
    doc.fillColor("#06101c").font("Catalog-Bold").fontSize(10);
    doc.text(
      `${invoiceMode ? "Счёт-фактура" : "Заказ / спецификация"}  ·  № ${shortOrderId(order.id)}`,
      PAGE_MARGIN,
      y,
      { width: contentWidth(doc) }
    );
    doc
      .moveTo(PAGE_MARGIN, y + 16)
      .lineTo(doc.page.width - PAGE_MARGIN, y + 16)
      .strokeColor("#c4b48a")
      .lineWidth(1)
      .stroke();
    return y + 24;
  }

  const lineY = drawLogoAndSeller(doc, company, logoBuffer, invoiceMode);
  const docTitle = invoiceMode ? "Счёт-фактура" : "Заказ / спецификация";
  doc.fillColor("#06101c").font("Catalog-Bold").fontSize(13);
  doc.text(docTitle, PAGE_MARGIN, lineY + 4, { width: contentWidth(doc) });

  const alias = `№ ${shortOrderId(order.id)}  ·  ${formatDate(order.createdAt)}`;
  doc.fillColor("#3d4b5a").font("Catalog").fontSize(9);
  doc.text(alias, PAGE_MARGIN, lineY + 24, { width: contentWidth(doc) * 0.62 });
  doc.text(`Статус: ${statusLabel(order)}`, PAGE_MARGIN, lineY + 24, {
    width: contentWidth(doc),
    align: "right",
  });
  doc.text(`Источник: ${sourceLabel(order)}`, PAGE_MARGIN, lineY + 38, { width: contentWidth(doc) * 0.62 });
  if (order.deletedAt) {
    doc.fillColor("#8a3a3a").font("Catalog-Bold").fontSize(9);
    doc.text("УДАЛЁН", PAGE_MARGIN, lineY + 38, { width: contentWidth(doc), align: "right" });
  }

  doc
    .moveTo(PAGE_MARGIN, lineY + 54)
    .lineTo(doc.page.width - PAGE_MARGIN, lineY + 54)
    .strokeColor("#c4b48a")
    .lineWidth(1)
    .stroke();
  return lineY + 64;
}

function drawPartyBlocks(doc, company, order, invoiceMode, y) {
  const width = contentWidth(doc);
  const colW = (width - 12) / 2;
  const leftX = PAGE_MARGIN;
  const rightX = PAGE_MARGIN + colW + 12;

  doc.fillColor("#06101c").font("Catalog-Bold").fontSize(9);
  doc.text("Продавец", leftX, y);
  doc.text("Покупатель", rightX, y);

  const sellerLines = invoiceMode
    ? sellerRequisiteLines(company)
    : [company.name, company.phone, company.email, company.region];

  const buyerLines = [
    dash(order.customerName),
    formatPhone(order.customerPhone) || dash(order.customerPhone),
  ];
  if (invoiceMode) {
    buyerLines.push(`Email: ${dash(order.customerEmail)}`);
    buyerLines.push(`Адрес: ${dash(order.customerAddress)}`);
    buyerLines.push(`БИН/ИИН: ${dash(order.customerBin || order.customerIin)}`);
  }

  doc.font("Catalog").fontSize(8.5).fillColor("#3d4b5a");
  let leftY = y + 14;
  sellerLines.forEach((line) => {
    const h = doc.heightOfString(String(line || "—"), { width: colW });
    doc.text(String(line || "—"), leftX, leftY, { width: colW });
    leftY += Math.max(12, h + 2);
  });
  let rightY = y + 14;
  buyerLines.forEach((line) => {
    const h = doc.heightOfString(String(line || "—"), { width: colW });
    doc.text(String(line || "—"), rightX, rightY, { width: colW });
    rightY += Math.max(12, h + 2);
  });

  return Math.max(leftY, rightY) + 10;
}

function sellerRequisiteLines(company) {
  const vatLabel = company.vatPayer
    ? `Плательщик НДС: да${company.vatCertificate ? `, ${company.vatCertificate}` : ""}${
        company.vatRate ? `, ставка ${company.vatRate}` : ""
      }`
    : "Плательщик НДС: нет";
  return [
    sellerDisplayName(company),
    `БИН: ${dash(company.bin)}`,
    `Адрес: ${dash(company.address)}`,
    `КАТО: ${dash(company.kato)}`,
    `ОКЭД: ${dash(company.oked)}`,
    `ИИК (IBAN): ${dash(company.iban)}`,
    `БИК: ${dash(company.bik)}`,
    `Банк: ${dash(company.bankName)}`,
    `КБе: ${dash(company.kbe)}`,
    vatLabel,
    `Тел.: ${dash(company.phone)}`,
    `Email: ${dash(company.email)}`,
    `${dash(company.signerTitle)}: ${dash(company.signer)}`,
  ];
}

function tableColumns(doc) {
  const width = contentWidth(doc);
  return [
    { key: "n", title: "№", width: 28, align: "center" },
    { key: "name", title: "Наименование", width: width - 28 - 46 - 78 - 52 - 82, align: "left" },
    { key: "qty", title: "Кол-во", width: 46, align: "right" },
    { key: "price", title: "Цена", width: 78, align: "right" },
    { key: "currency", title: "Валюта", width: 52, align: "center" },
    { key: "sum", title: "Сумма", width: 82, align: "right" },
  ];
}

const INV_MARGIN = 24;
const INV_HEADER_H = 58;

function invWidth(doc) {
  return doc.page.width - INV_MARGIN * 2;
}

function invBottom(doc) {
  return doc.page.height - 26;
}

function blank(value) {
  return String(value ?? "").trim();
}

function officialColumns(doc) {
  const width = invWidth(doc);
  const n = 24;
  const unit = 30;
  const tnved = 44;
  const qty = 38;
  const price = 46;
  const without = 54;
  const vatRate = 36;
  const vatSum = 40;
  const total = 54;
  const excRate = 30;
  const excSum = 32;
  return [
    { key: "n", width: n, align: "center" },
    { key: "name", width: width - n - unit - tnved - qty - price - without - vatRate - vatSum - total - excRate - excSum, align: "left" },
    { key: "unit", width: unit, align: "center" },
    { key: "tnved", width: tnved, align: "center" },
    { key: "qty", width: qty, align: "center" },
    { key: "price", width: price, align: "right" },
    { key: "without", width: without, align: "right" },
    { key: "vatRate", width: vatRate, align: "center" },
    { key: "vatSum", width: vatSum, align: "right" },
    { key: "total", width: total, align: "right" },
    { key: "excRate", width: excRate, align: "center" },
    { key: "excSum", width: excSum, align: "right" },
  ];
}

function strokeCell(doc, x, y, w, h, fill) {
  if (fill) {
    doc.save();
    doc.rect(x, y, w, h).fill(fill);
    doc.restore();
  }
  doc.rect(x, y, w, h).strokeColor("#000000").lineWidth(0.6).stroke();
}

function drawOfficialTableHeader(doc, y) {
  const cols = officialColumns(doc);
  const x0 = INV_MARGIN;
  const topH = 38;
  const subH = 20;
  const titles = [
    "№\nп/п",
    "Наименование\nтоваров (работ, услуг)",
    "Ед.\nизм.",
    "Код ТНВЭД",
    "Кол-во\n(объем)",
    "Цена (тенге)",
    "Стоимость\nтоваров\n(работ, услуг)\nбез НДС",
  ];
  let x = x0;
  for (let i = 0; i < 7; i += 1) {
    strokeCell(doc, x, y, cols[i].width, INV_HEADER_H);
    doc.fillColor("#000000").font("Catalog").fontSize(5.4);
    doc.text(titles[i], x + 1, y + 4, { width: cols[i].width - 2, align: "center" });
    x += cols[i].width;
  }
  const vatW = cols[7].width + cols[8].width;
  strokeCell(doc, x, y, vatW, topH);
  doc.fillColor("#000000").font("Catalog").fontSize(6.5);
  doc.text("НДС", x + 1, y + 12, { width: vatW - 2, align: "center" });
  strokeCell(doc, x, y + topH, cols[7].width, subH);
  strokeCell(doc, x + cols[7].width, y + topH, cols[8].width, subH);
  doc.font("Catalog").fontSize(6);
  doc.text("Ставка", x + 1, y + topH + 5, { width: cols[7].width - 2, align: "center" });
  doc.text("Сумма", x + cols[7].width + 1, y + topH + 5, { width: cols[8].width - 2, align: "center" });
  x += vatW;
  strokeCell(doc, x, y, cols[9].width, INV_HEADER_H);
  doc.font("Catalog").fontSize(6);
  doc.text("Всего стоимость\nреализации", x + 1, y + 14, { width: cols[9].width - 2, align: "center" });
  x += cols[9].width;
  const excW = cols[10].width + cols[11].width;
  strokeCell(doc, x, y, excW, topH);
  doc.font("Catalog").fontSize(6.5);
  doc.text("Акциз", x + 1, y + 12, { width: excW - 2, align: "center" });
  strokeCell(doc, x, y + topH, cols[10].width, subH);
  strokeCell(doc, x + cols[10].width, y + topH, cols[11].width, subH);
  doc.font("Catalog").fontSize(6);
  doc.text("Ставка", x + 1, y + topH + 5, { width: cols[10].width - 2, align: "center" });
  doc.text("Сумма", x + cols[10].width + 1, y + topH + 5, { width: cols[11].width - 2, align: "center" });

  y += INV_HEADER_H;
  x = x0;
  cols.forEach((col, index) => {
    strokeCell(doc, x, y, col.width, 12);
    doc.fillColor("#000000").font("Catalog").fontSize(6.5);
    doc.text(String(index + 1), x + 1, y + 2, { width: col.width - 2, align: "center" });
    x += col.width;
  });
  return y + 12;
}

function drawTableHeader(doc, y) {
  const cols = tableColumns(doc);
  const width = contentWidth(doc);
  doc.save();
  doc.rect(PAGE_MARGIN, y, width, TABLE_HEADER_H).fill("#06101c");
  doc.restore();
  doc.fillColor("#ffffff").font("Catalog-Bold").fontSize(8);
  let x = PAGE_MARGIN;
  cols.forEach((col) => {
    doc.text(col.title, x + 4, y + 6, { width: col.width - 8, align: col.align, lineBreak: false });
    x += col.width;
  });
  return y + TABLE_HEADER_H;
}

function measureRowHeight(doc, item) {
  const cols = tableColumns(doc);
  const nameCol = cols[1];
  doc.font("Catalog").fontSize(8.5);
  const nameH = doc.heightOfString(String(item.name || "Товар"), { width: nameCol.width - 8 });
  return Math.max(20, nameH + ROW_PAD_Y * 2);
}

function measureTaxRowHeight(doc, item) {
  const cols = officialColumns(doc);
  const nameCol = cols[1];
  doc.font("Catalog").fontSize(7);
  const nameH = doc.heightOfString(String(item.name || "Товар"), { width: nameCol.width - 4 });
  return Math.max(16, nameH + 6);
}

function drawItemRow(doc, item, index, y, height) {
  const cols = tableColumns(doc);
  const width = contentWidth(doc);
  if (index % 2 === 0) {
    doc.save();
    doc.rect(PAGE_MARGIN, y, width, height).fill("#f7f7f7");
    doc.restore();
  }
  const currency = item.currency || "KZT";
  const values = {
    n: String(index + 1),
    name: String(item.name || "Товар"),
    qty: String(Number(item.qty) || 0),
    price: new Intl.NumberFormat("ru-RU").format(Number(item.price) || 0),
    currency,
    sum: formatPrice(lineSumOf(item), currency),
  };
  let x = PAGE_MARGIN;
  cols.forEach((col) => {
    doc.fillColor("#06101c").font("Catalog").fontSize(8.5);
    doc.text(values[col.key], x + 4, y + ROW_PAD_Y, {
      width: col.width - 8,
      align: col.align,
    });
    x += col.width;
  });
  return y + height;
}

function drawTaxItemRow(doc, item, index, y, height, vat) {
  const cols = officialColumns(doc);
  const currency = item.currency || "KZT";
  const split = splitVat(lineSumOf(item), vat);
  const values = {
    n: String(index + 1),
    name: currency === "KZT" ? String(item.name || "Товар") : `${String(item.name || "Товар")} (${currency})`,
    unit: "усл.",
    tnved: "",
    qty: String(Number(item.qty) || 0),
    price: moneyPlain(item.price),
    without: moneyPlain(split.without),
    vatRate: vat.rate ? String(vat.rate) : "Без НДС",
    vatSum: moneyPlain(split.vat),
    total: moneyPlain(split.total),
    excRate: "",
    excSum: "",
  };
  let x = INV_MARGIN;
  cols.forEach((col) => {
    strokeCell(doc, x, y, col.width, height);
    doc.fillColor("#000000").font("Catalog").fontSize(7);
    doc.text(values[col.key], x + 2, y + 3, {
      width: col.width - 4,
      align: col.align,
    });
    x += col.width;
  });
  return y + height;
}

function drawTotals(doc, order, y) {
  const totals = totalsFromOrder(order);
  const entries = Object.entries(totals);
  doc.fillColor("#06101c").font("Catalog-Bold").fontSize(10);
  doc.text("Итого", PAGE_MARGIN, y);
  y += 16;
  doc.font("Catalog").fontSize(10);
  if (!entries.length) {
    doc.fillColor("#3d4b5a").text("—", PAGE_MARGIN, y);
    return y + 16;
  }
  entries.forEach(([currency, sum]) => {
    doc.fillColor("#06101c").text(`${currency}: ${formatPrice(sum, currency)}`, PAGE_MARGIN, y);
    y += 14;
  });
  return y + 6;
}

function drawOfficialTotalRow(doc, order, company, y) {
  const cols = officialColumns(doc);
  const vat = vatMeta(company);
  const totals = totalsFromOrder(order);
  const entries = Object.entries(totals);
  const height = 18;
  let without = 0;
  let vatSum = 0;
  let total = 0;
  entries.forEach(([, sum]) => {
    const split = splitVat(sum, vat);
    without += split.without;
    vatSum += split.vat;
    total += split.total;
  });
  const values = {
    n: "",
    name: "Всего по счету:",
    unit: "",
    tnved: "",
    qty: "",
    price: "",
    without: entries.length === 1 ? moneyPlain(without) : "",
    vatRate: "",
    vatSum: entries.length === 1 ? moneyPlain(vatSum) : "",
    total: entries.length === 1 ? moneyPlain(total) : "",
    excRate: "",
    excSum: "",
  };
  let x = INV_MARGIN;
  cols.forEach((col) => {
    const fill = col.key === "vatSum" || col.key === "excSum" ? "#d0d0d0" : null;
    strokeCell(doc, x, y, col.width, height, fill);
    doc.fillColor("#000000").font(col.key === "name" ? "Catalog-Bold" : "Catalog").fontSize(7);
    doc.text(values[col.key], x + 2, y + 4, { width: col.width - 4, align: col.key === "name" ? "left" : col.align });
    x += col.width;
  });
  y += height;
  if (entries.length > 1) {
    entries.forEach(([currency, sum]) => {
      const split = splitVat(sum, vat);
      doc.fillColor("#000000").font("Catalog").fontSize(7.5);
      doc.text(
        `${currency}: без НДС ${moneyPlain(split.without)}; НДС ${moneyPlain(split.vat)}; всего ${moneyPlain(split.total)}`,
        INV_MARGIN,
        y + 3,
        { width: invWidth(doc) }
      );
      y += 12;
    });
  }
  return y;
}

function drawFormLine(doc, text, y, options = {}) {
  const x = INV_MARGIN;
  const w = invWidth(doc);
  const size = options.size || 8;
  doc.font(options.bold ? "Catalog-Bold" : "Catalog").fontSize(size).fillColor("#000000");
  const textH = doc.heightOfString(String(text || " "), { width: w - 8 });
  const hintH = options.hint ? 10 : 0;
  const h = Math.max(options.minH || 15, textH + 6 + hintH);
  strokeCell(doc, x, y, w, h);
  doc.text(String(text || ""), x + 4, y + 3, { width: w - 8 });
  if (options.hint) {
    doc.font("Catalog").fontSize(6).fillColor("#444444");
    doc.text(options.hint, x + 4, y + h - 9, { width: w - 8, align: "center" });
  }
  return y + h;
}

function drawTurnoverRow(doc, order, y) {
  const x = INV_MARGIN;
  const w = invWidth(doc);
  const leftW = Math.round(w * 0.72);
  const rightW = w - leftW;
  const h = 16;
  strokeCell(doc, x, y, leftW, h);
  strokeCell(doc, x + leftW, y, rightW, h);
  doc.fillColor("#000000").font("Catalog").fontSize(8);
  doc.text("Дата совершения оборота", x + 4, y + 3, { width: leftW - 8 });
  doc.text(formatDateOnly(order.createdAt), x + leftW + 4, y + 3, { width: rightW - 8, align: "center" });
  return y + h;
}

function sellerBankLine(company) {
  const parts = [];
  if (blank(company.iban)) parts.push(blank(company.iban));
  if (blank(company.bankName)) parts.push(`в банке ${blank(company.bankName)}`);
  parts.push(`БИК ${blank(company.bik)}`);
  return `ИИК поставщика: ${parts.join(", ")}`;
}

function drawTaxInvoiceParties(doc, company, order, y) {
  const sellerBin = blank(company.bin);
  const sellerName = sellerDisplayName(company);
  const sellerAddress = blank(company.address);
  const buyerBin = blank(order.customerBin || order.customerIin);
  const buyerName = blank(order.customerName);
  const buyerAddress = blank(order.customerAddress);

  y = drawFormLine(doc, `Поставщик: ${sellerName}`, y, { bold: true });
  y = drawFormLine(
    doc,
    `БИН и адрес места нахождения поставщика: ${[sellerBin, sellerAddress].filter(Boolean).join(", ")}`,
    y
  );
  y = drawFormLine(doc, sellerBankLine(company), y);
  y = drawFormLine(doc, "Договор (контракт) на поставку товаров (работ, услуг):", y);
  y = drawFormLine(doc, "Условия оплаты по договору (контракту):", y);
  y = drawFormLine(doc, "Пункт назначения поставляемых товаров (работ, услуг):", y, {
    hint: "государство, регион, область, город, район",
    minH: 24,
  });
  y = drawFormLine(doc, "Поставка товаров (работ, услуг) осуществлена по доверенности: Без доверенности", y);
  y = drawFormLine(doc, "Способ отправления: самовывоз", y);
  y = drawFormLine(doc, "Товарно-транспортная накладная:", y);
  y = drawFormLine(doc, `Грузоотправитель: БИН ${sellerBin}${sellerName ? `, ${sellerName}` : ""}${sellerAddress ? `, ${sellerAddress}` : ""}`, y, {
    hint: "(БИН, наименование и адрес)",
    minH: 24,
  });
  y = drawFormLine(
    doc,
    `Грузополучатель: БИН ${buyerBin}${buyerName ? `, ${buyerName}` : ""}${buyerAddress ? `, ${buyerAddress}` : ""}`,
    y,
    { hint: "(БИН, наименование и адрес)", minH: 24 }
  );
  y = drawFormLine(doc, `Получатель: ${buyerName}`, y, { bold: true });
  y = drawFormLine(
    doc,
    `БИН и адрес места нахождения получателя: БИН: ${buyerBin}${buyerAddress ? `, ${buyerAddress}` : ""}`,
    y
  );
  y = drawFormLine(doc, "ИИК получателя:", y);
  return y;
}

async function drawInvoiceExtras(doc, company, y) {
  const width = invWidth(doc);
  const leftW = Math.round(width * 0.58);
  doc.fillColor("#000000").font("Catalog").fontSize(8);
  doc.text("Руководитель:", INV_MARGIN, y);
  doc.text(blank(company.signer), INV_MARGIN + 78, y, { width: leftW - 90 });
  doc
    .moveTo(INV_MARGIN + 78, y + 12)
    .lineTo(INV_MARGIN + leftW - 8, y + 12)
    .strokeColor("#000000")
    .lineWidth(0.6)
    .stroke();
  doc.font("Catalog").fontSize(6.5).text("(Ф.И.О., подпись)", INV_MARGIN + 78, y + 14, { width: leftW - 90, align: "center" });

  doc.font("Catalog-Bold").fontSize(8);
  doc.text("ВЫДАЛ (ответственное лицо поставщика)", INV_MARGIN + leftW, y, { width: width - leftW });
  doc
    .moveTo(INV_MARGIN + leftW, y + 28)
    .lineTo(INV_MARGIN + width, y + 28)
    .strokeColor("#000000")
    .lineWidth(0.6)
    .stroke();
  doc.font("Catalog").fontSize(6.5);
  doc.text(blank(company.signerTitle) || "(должность)", INV_MARGIN + leftW, y + 30, {
    width: width - leftW,
    align: "center",
  });

  y += 46;
  doc.font("Catalog").fontSize(8).fillColor("#000000");
  doc.text("Главный бухгалтер: Не предусмотрен", INV_MARGIN, y);
  doc.rect(INV_MARGIN + leftW - 36, y - 4, 28, 22).strokeColor("#000000").lineWidth(0.7).stroke();
  doc.font("Catalog").fontSize(8).text("МП", INV_MARGIN + leftW - 36, y + 2, { width: 28, align: "center" });

  if (company.stampPath) {
    const stamp = await prepareRaster(company.stampPath, { maxWidth: 140, png: true });
    if (stamp) {
      try {
        doc.image(stamp, INV_MARGIN + leftW - 40, y - 10, { fit: [56, 56] });
      } catch {
        /* stamp is optional */
      }
    }
  }
  return y + 28;
}

function ensureSpace(doc, y, needed, redraw) {
  if (y + needed <= contentBottom(doc)) return y;
  doc.addPage();
  return redraw();
}

function drawInvoicePageNumbers(doc) {
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i += 1) {
    doc.switchToPage(range.start + i);
    const savedBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.fillColor("#444444").font("Catalog").fontSize(7);
    doc.text(`Стр. ${i + 1} из ${range.count}`, INV_MARGIN, doc.page.height - 18, {
      width: invWidth(doc),
      align: "right",
      lineBreak: false,
    });
    doc.page.margins.bottom = savedBottom;
  }
}

async function renderTaxInvoicePdf({ order, company }) {
  if (!sellerInvoiceReady(company)) {
    const error = new Error(
      sellerInvoiceBlockReason(company) ||
        "Заполните реквизиты продавца перед формированием счёта-фактуры"
    );
    error.status = 409;
    throw error;
  }
  const vat = vatMeta(company);
  const invoiceNo = invoiceNumberLabel(order);
  const doc = createPdfDocument({
    title: `${company.legalName || company.name} — счет-фактура ${invoiceNo}`,
    author: company.legalName || company.name,
  });
  doc.page.margins.top = 16;
  doc.page.margins.bottom = 16;
  doc.page.margins.left = INV_MARGIN;
  doc.page.margins.right = INV_MARGIN;
  const pending = collectPdf(doc);

  const startPage = (compact) => {
    if (compact) {
      doc.fillColor("#000000").font("Catalog-Bold").fontSize(9);
      doc.text(`Счет-фактура № ${invoiceNo}`, INV_MARGIN, 18, { width: invWidth(doc) });
      return 34;
    }
    return 20;
  };

  const ensureInvoiceSpace = (y, needed, redraw) => {
    if (y + needed <= invBottom(doc)) return y;
    doc.addPage();
    doc.page.margins.top = 16;
    doc.page.margins.bottom = 16;
    doc.page.margins.left = INV_MARGIN;
    doc.page.margins.right = INV_MARGIN;
    return redraw();
  };

  let y = startPage(false);
  doc.fillColor("#000000").font("Catalog-Bold").fontSize(12);
  doc.text(`Счет-фактура № ${invoiceNo} от ${formatDateLong(order.createdAt)}`, INV_MARGIN, y, {
    width: invWidth(doc),
    align: "center",
  });
  y += 18;
  if (order.deletedAt) {
    doc.fillColor("#8a3a3a").font("Catalog-Bold").fontSize(8);
    doc.text("УДАЛЁН", INV_MARGIN, y, { width: invWidth(doc), align: "center" });
    y += 12;
  }
  y = drawTurnoverRow(doc, order, y);
  y = drawTaxInvoiceParties(doc, company, order, y);
  y = ensureInvoiceSpace(y, INV_HEADER_H + 28, () => startPage(true));
  y = drawOfficialTableHeader(doc, y);

  const items = Array.isArray(order.items) ? order.items : [];
  if (!items.length) {
    const emptyH = 18;
    strokeCell(doc, INV_MARGIN, y, invWidth(doc), emptyH);
    y += emptyH;
  } else {
    items.forEach((item, index) => {
      const rowH = measureTaxRowHeight(doc, item);
      y = ensureInvoiceSpace(y, rowH, () => {
        const nextY = startPage(true);
        return drawOfficialTableHeader(doc, nextY);
      });
      y = drawTaxItemRow(doc, item, index, y, rowH, vat);
    });
  }

  y = ensureInvoiceSpace(y, 18, () => startPage(true));
  y = drawOfficialTotalRow(doc, order, company, y);
  y = ensureInvoiceSpace(y + 10, 86, () => startPage(true));
  await drawInvoiceExtras(doc, company, y + 12);

  drawInvoicePageNumbers(doc);
  doc.end();
  return pending;
}

async function renderOrderPdf({ order, company, docType = "order" }) {
  if (docType === "invoice") {
    return renderTaxInvoicePdf({ order, company });
  }

  const logoBuffer = await loadLogo(company);
  const doc = createPdfDocument({
    title: `${company.name} — заказ ${shortOrderId(order.id)}`,
    author: company.name,
  });
  const pending = collectPdf(doc);

  const startPage = () => drawOrderHeader(doc, company, logoBuffer, order, false, doc.bufferedPageRange().count > 1);

  let y = drawOrderHeader(doc, company, logoBuffer, order, false, false);
  y = drawPartyBlocks(doc, company, order, false, y);
  y = drawTableHeader(doc, y);

  const items = Array.isArray(order.items) ? order.items : [];
  if (!items.length) {
    doc.fillColor("#6e7c8c").font("Catalog").fontSize(9);
    doc.text("В заказе нет позиций.", PAGE_MARGIN, y + 8);
    y += 28;
  } else {
    items.forEach((item, index) => {
      const rowH = measureRowHeight(doc, item);
      y = ensureSpace(doc, y, rowH, () => {
        const nextY = startPage();
        return drawTableHeader(doc, nextY);
      });
      y = drawItemRow(doc, item, index, y, rowH);
    });
  }

  y = ensureSpace(doc, y + 12, 70, () => startPage());
  y = drawTotals(doc, order, y);

  doc.fillColor("#6e7c8c").font("Catalog").fontSize(8);
  doc.text(
    "Документ сформирован по снимку заказа. Цены и наименования зафиксированы на момент оформления.",
    PAGE_MARGIN,
    y,
    { width: contentWidth(doc) }
  );

  drawFooters(doc, company);
  doc.end();
  return pending;
}

function registryColumns(doc) {
  const width = contentWidth(doc);
  return [
    { key: "date", title: "Дата", width: 88, align: "left" },
    { key: "id", title: "№", width: 58, align: "left" },
    { key: "name", title: "Покупатель", width: 110, align: "left" },
    { key: "phone", title: "Телефон", width: 100, align: "left" },
    { key: "status", title: "Статус", width: 62, align: "left" },
    { key: "totals", title: "Итого", width: width - 88 - 58 - 110 - 100 - 62, align: "right" },
  ];
}

function drawRegistryHeader(doc, y) {
  const cols = registryColumns(doc);
  const width = contentWidth(doc);
  doc.save();
  doc.rect(PAGE_MARGIN, y, width, TABLE_HEADER_H).fill("#06101c");
  doc.restore();
  doc.fillColor("#ffffff").font("Catalog-Bold").fontSize(8);
  let x = PAGE_MARGIN;
  cols.forEach((col) => {
    doc.text(col.title, x + 4, y + 6, { width: col.width - 8, align: col.align, lineBreak: false });
    x += col.width;
  });
  return y + TABLE_HEADER_H;
}

async function renderOrdersRegistryPdf({ orders, company, includeDeleted }) {
  const logoBuffer = await loadLogo(company);
  const doc = createPdfDocument({
    title: `${company.name} — реестр заказов`,
    author: company.name,
  });
  const pending = collectPdf(doc);

  const drawHead = (compact) => {
    if (compact) {
      doc.fillColor("#06101c").font("Catalog-Bold").fontSize(11);
      doc.text("Реестр заказов", PAGE_MARGIN, 32);
      return 52;
    }
    const lineY = drawLogoAndSeller(doc, company, logoBuffer, false);
    doc.fillColor("#06101c").font("Catalog-Bold").fontSize(13);
    doc.text("Реестр заказов", PAGE_MARGIN, lineY + 4);
    doc.fillColor("#6e7c8c").font("Catalog").fontSize(9);
    doc.text(
      `${includeDeleted ? "Все заказы, включая удалённые" : "Только активные заказы"}  ·  ${orders.length} шт.`,
      PAGE_MARGIN,
      lineY + 24
    );
    return lineY + 44;
  };

  let y = drawHead(false);
  y = drawRegistryHeader(doc, y);
  const cols = registryColumns(doc);

  if (!orders.length) {
    doc.fillColor("#6e7c8c").font("Catalog").fontSize(9);
    doc.text("Заказов нет.", PAGE_MARGIN, y + 10);
  } else {
    orders.forEach((order, index) => {
      const totals = Object.entries(totalsFromOrder(order))
        .map(([currency, sum]) => formatPrice(sum, currency))
        .join(" · ") || "—";
      doc.font("Catalog").fontSize(8);
      const totalsH = doc.heightOfString(totals, { width: cols[5].width - 8 });
      const rowH = Math.max(20, totalsH + 10);
      if (y + rowH > contentBottom(doc)) {
        doc.addPage();
        y = drawHead(true);
        y = drawRegistryHeader(doc, y);
      }
      if (index % 2 === 0) {
        doc.save();
        doc.rect(PAGE_MARGIN, y, contentWidth(doc), rowH).fill("#f7f7f7");
        doc.restore();
      }
      const values = {
        date: formatDate(order.createdAt),
        id: shortOrderId(order.id),
        name: dash(order.customerName),
        phone: formatPhone(order.customerPhone) || dash(order.customerPhone),
        status: statusLabel(order),
        totals,
      };
      let x = PAGE_MARGIN;
      cols.forEach((col) => {
        doc.fillColor(order.deletedAt ? "#8a3a3a" : "#06101c").font("Catalog").fontSize(8);
        doc.text(values[col.key], x + 4, y + 5, { width: col.width - 8, align: col.align });
        x += col.width;
      });
      y += rowH;
    });
  }

  drawFooters(doc, company);
  doc.end();
  return pending;
}

module.exports = {
  renderOrderPdf,
  renderOrdersRegistryPdf,
  INVOICE_DISCLAIMER,
};
