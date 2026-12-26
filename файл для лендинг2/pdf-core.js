const fs = require("fs");
const path = require("path");
const PDFDocument = require("pdfkit");
const sharp = require("sharp");

const FONT_REGULAR = path.join(__dirname, "server", "fonts", "NotoSans-Regular.ttf");
const FONT_BOLD = path.join(__dirname, "server", "fonts", "NotoSans-Bold.ttf");
const PAGE_MARGIN = 51;
const FOOTER_SPACE = 42;
const IMAGE_MAX_WIDTH = 720;

function assertFonts() {
  if (!fs.existsSync(FONT_REGULAR) || !fs.existsSync(FONT_BOLD)) {
    const error = new Error("Не найдены шрифты PDF в server/fonts");
    error.status = 500;
    throw error;
  }
}

async function prepareRaster(filePath, options = {}) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  try {
    let pipeline = sharp(filePath, { failOn: "none", animated: false }).rotate();
    if (options.knockoutBlack) {
      const { data, info } = await pipeline.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] < 18 && data[i + 1] < 18 && data[i + 2] < 18) data[i + 3] = 0;
      }
      pipeline = sharp(data, {
        raw: { width: info.width, height: info.height, channels: info.channels },
      });
    }
    const maxWidth = options.maxWidth || IMAGE_MAX_WIDTH;
    pipeline = pipeline.resize({
      width: maxWidth,
      height: maxWidth,
      fit: "inside",
      withoutEnlargement: true,
    });
    if (options.png) {
      return await pipeline.png({ compressionLevel: 8 }).toBuffer();
    }
    return await pipeline.jpeg({ quality: 78, mozjpeg: true }).toBuffer();
  } catch {
    return null;
  }
}

function collectPdf(doc) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    doc.on("data", (chunk) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
}

function contentBottom(doc) {
  return doc.page.height - PAGE_MARGIN - FOOTER_SPACE;
}

function createPdfDocument({ title, author }) {
  assertFonts();
  const doc = new PDFDocument({
    size: "A4",
    margin: PAGE_MARGIN,
    bufferPages: true,
    info: {
      Title: title,
      Author: author,
    },
  });
  doc.registerFont("Catalog", FONT_REGULAR);
  doc.registerFont("Catalog-Bold", FONT_BOLD);
  return doc;
}

async function loadLogo(company) {
  return prepareRaster(company.logoPath, {
    maxWidth: 180,
    png: true,
    knockoutBlack: true,
  });
}

function drawFooters(doc, company) {
  const range = doc.bufferedPageRange();
  const contacts = [company.phone, company.email, company.region].filter(Boolean).join("  ·  ");
  for (let i = 0; i < range.count; i += 1) {
    doc.switchToPage(range.start + i);
    const savedBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const y = doc.page.height - 32;
    doc
      .moveTo(PAGE_MARGIN, y - 10)
      .lineTo(doc.page.width - PAGE_MARGIN, y - 10)
      .strokeColor("#d6d6d6")
      .lineWidth(0.6)
      .stroke();
    doc.fillColor("#6e7c8c").font("Catalog").fontSize(8);
    doc.text(`Стр. ${i + 1} из ${range.count}`, PAGE_MARGIN, y, {
      width: 120,
      align: "left",
      lineBreak: false,
    });
    doc.text(contacts, PAGE_MARGIN + 120, y, {
      width: doc.page.width - PAGE_MARGIN * 2 - 120,
      align: "right",
      lineBreak: false,
    });
    doc.page.margins.bottom = savedBottom;
  }
}

function createRenderSemaphore(limit = 2) {
  let active = 0;
  const waiting = [];

  return async function withSlot(task) {
    if (active >= limit) {
      await new Promise((resolve) => waiting.push(resolve));
    }
    active += 1;
    try {
      return await task();
    } finally {
      active -= 1;
      const next = waiting.shift();
      if (next) next();
    }
  };
}

module.exports = {
  FONT_REGULAR,
  FONT_BOLD,
  PAGE_MARGIN,
  FOOTER_SPACE,
  IMAGE_MAX_WIDTH,
  assertFonts,
  prepareRaster,
  collectPdf,
  contentBottom,
  createPdfDocument,
  loadLogo,
  drawFooters,
  createRenderSemaphore,
};
