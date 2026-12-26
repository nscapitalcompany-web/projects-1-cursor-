const {
  PAGE_MARGIN,
  collectPdf,
  contentBottom,
  createPdfDocument,
  createRenderSemaphore,
  drawFooters,
  loadLogo,
  prepareRaster,
} = require("./pdf-core");
const {
  formatPrice,
  formatCatalogDate,
  isBundleProduct,
  isProductVisible,
} = require("./format-utils");

const CARD_GAP = 10;

function drawPlaceholder(doc, x, y, size) {
  doc.save();
  doc.roundedRect(x, y, size, size, 4).fill("#eef1f4");
  doc.fillColor("#8a96a3").font("Catalog").fontSize(8);
  doc.text("Нет фото", x, y + size / 2 - 5, { width: size, align: "center" });
  doc.restore();
}

function drawHeader(doc, company, logoBuffer, meta) {
  const left = PAGE_MARGIN;
  const top = 36;
  const logoSize = 46;
  let textX = left;

  if (logoBuffer) {
    try {
      doc.image(logoBuffer, left, top, { fit: [logoSize, logoSize] });
      textX = left + logoSize + 12;
    } catch {
      textX = left;
    }
  }

  doc.fillColor("#06101c").font("Catalog-Bold").fontSize(16);
  doc.text(company.name, textX, top + 2, { width: 320 });
  doc.fillColor("#6e7c8c").font("Catalog").fontSize(9);
  doc.text(company.region, textX, top + 24, { width: 320 });

  const rightWidth = 200;
  const rightX = doc.page.width - PAGE_MARGIN - rightWidth;
  doc.fillColor("#06101c").font("Catalog").fontSize(9);
  doc.text(meta.modeLabel, rightX, top + 2, { width: rightWidth, align: "right" });
  doc.fillColor("#6e7c8c").text(`Дата: ${meta.generatedAt}`, rightX, top + 16, {
    width: rightWidth,
    align: "right",
  });
  doc.text(`Позиций: ${meta.count}`, rightX, top + 30, { width: rightWidth, align: "right" });

  const lineY = top + logoSize + 12;
  doc
    .moveTo(left, lineY)
    .lineTo(doc.page.width - PAGE_MARGIN, lineY)
    .strokeColor("#c4b48a")
    .lineWidth(1)
    .stroke();

  return lineY + 14;
}

function cardHeight(adminMode) {
  return adminMode ? 132 : 118;
}

function drawCard(doc, product, imageBuffer, x, y, width, height, adminMode) {
  doc.save();
  doc.roundedRect(x, y, width, height, 6).fillAndStroke("#f7f7f7", "#e4e4e4");
  doc.restore();

  const pad = 8;
  const imageSize = 62;
  const imageX = x + pad;
  const imageY = y + pad;

  if (imageBuffer) {
    try {
      doc.image(imageBuffer, imageX, imageY, { fit: [imageSize, imageSize], align: "center", valign: "center" });
    } catch {
      drawPlaceholder(doc, imageX, imageY, imageSize);
    }
  } else {
    drawPlaceholder(doc, imageX, imageY, imageSize);
  }

  const textX = imageX + imageSize + 8;
  const textW = width - (textX - x) - pad;
  let textY = y + pad;
  const name = String(product.name || "Товар");
  const bundle = isBundleProduct(product);
  const nameHeight = 34;

  doc.fillColor("#06101c").font("Catalog-Bold").fontSize(9.5);
  doc.text(name, textX, textY, { width: textW, height: nameHeight, ellipsis: true });
  textY += nameHeight;

  if (bundle) {
    doc.fillColor("#a89266").font("Catalog-Bold").fontSize(8);
    doc.text("Комплект", textX, textY, { width: textW, lineBreak: false });
    textY += 11;
  }

  doc.fillColor("#06101c").font("Catalog-Bold").fontSize(11);
  doc.text(formatPrice(product.price, product.currency || "KZT"), textX, textY, {
    width: textW,
    lineBreak: false,
  });
  textY += 15;

  if (adminMode) {
    const stock = Math.max(0, Number(product.quantity) || 0);
    const status = isProductVisible(product) ? "видим" : "скрыт";
    doc.fillColor("#6e7c8c").font("Catalog").fontSize(8);
    doc.text(`Остаток: ${stock}  ·  ${status}`, textX, textY, { width: textW, lineBreak: false });
    textY += 12;
  }

  const description = String(product.description || "").trim();
  if (description) {
    const descY = Math.max(imageY + imageSize, textY) + 6;
    const descHeight = Math.max(20, y + height - pad - descY);
    doc.fillColor("#3d4b5a").font("Catalog").fontSize(8);
    doc.text(description, x + pad, descY, {
      width: width - pad * 2,
      height: descHeight,
      ellipsis: true,
    });
  }
}

async function renderCatalogPdf({ products, company, resolveUploadPath, adminMode, includeHidden }) {
  const generatedAt = new Date();
  const logoBuffer = await loadLogo(company);

  const prepared = [];
  for (const product of products) {
    const filePath = typeof resolveUploadPath === "function" ? resolveUploadPath(product.image) : null;
    prepared.push({
      product,
      image: await prepareRaster(filePath),
    });
  }

  const doc = createPdfDocument({
    title: `${company.name} — каталог товаров`,
    author: company.name,
  });
  const pending = collectPdf(doc);

  const modeLabel = adminMode ? (includeHidden ? "Полный каталог" : "Только видимые") : "Каталог товаров";
  let y = drawHeader(doc, company, logoBuffer, {
    modeLabel,
    generatedAt: formatCatalogDate(generatedAt),
    count: products.length,
  });

  if (!products.length) {
    doc.fillColor("#6e7c8c").font("Catalog").fontSize(11);
    doc.text("В каталоге пока нет товаров.", PAGE_MARGIN, y);
  } else {
    const colWidth = (doc.page.width - PAGE_MARGIN * 2 - CARD_GAP) / 2;
    const height = cardHeight(adminMode);
    for (let i = 0; i < prepared.length; i += 2) {
      if (y + height > contentBottom(doc)) {
        doc.addPage();
        y = drawHeader(doc, company, logoBuffer, {
          modeLabel,
          generatedAt: formatCatalogDate(generatedAt),
          count: products.length,
        });
      }
      const left = prepared[i];
      drawCard(doc, left.product, left.image, PAGE_MARGIN, y, colWidth, height, adminMode);
      const right = prepared[i + 1];
      if (right) {
        drawCard(
          doc,
          right.product,
          right.image,
          PAGE_MARGIN + colWidth + CARD_GAP,
          y,
          colWidth,
          height,
          adminMode
        );
      }
      y += height + CARD_GAP;
    }
  }

  drawFooters(doc, company);
  doc.end();
  return pending;
}

module.exports = {
  renderCatalogPdf,
  createRenderSemaphore,
  prepareRaster,
};
