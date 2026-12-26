const zlib = require("zlib");
const { extractDocText, extractXlsText } = require("./extract-ole");

const MAX_TEXT = 30000;

function clipText(value) {
  return String(value || "")
    .replace(/\u0000/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim()
    .slice(0, MAX_TEXT);
}

function decodeXmlEntities(text) {
  return String(text || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code) || 32))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16) || 32))
    .replace(/&amp;/gi, "&");
}

function xmlToText(xml) {
  return clipText(
    decodeXmlEntities(
      String(xml || "")
        .replace(/<w:tab\b[^/]*\/>/gi, "\t")
        .replace(/<w:br\b[^/]*\/>/gi, "\n")
        .replace(/<\/w:p>/gi, "\n")
        .replace(/<\/a:p>/gi, "\n")
        .replace(/<[^>]+>/g, " ")
    )
  );
}

function findEocd(buf) {
  const min = Math.max(0, buf.length - 22 - 65535);
  for (let i = buf.length - 22; i >= min; i -= 1) {
    if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) {
      return i;
    }
  }
  return -1;
}

function readZipEntries(buf) {
  if (!buf || buf.length < 22) return [];
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) return [];
  const eocd = findEocd(buf);
  if (eocd < 0) return [];
  const count = buf.readUInt16LE(eocd + 10);
  let offset = buf.readUInt32LE(eocd + 16);
  const entries = [];

  for (let i = 0; i < count && offset + 46 <= buf.length; i += 1) {
    if (buf.readUInt32LE(offset) !== 0x02014b50) break;
    const method = buf.readUInt16LE(offset + 10);
    const compressedSize = buf.readUInt32LE(offset + 20);
    const nameLen = buf.readUInt16LE(offset + 28);
    const extraLen = buf.readUInt16LE(offset + 30);
    const commentLen = buf.readUInt16LE(offset + 32);
    const localOffset = buf.readUInt32LE(offset + 42);
    const name = buf.slice(offset + 46, offset + 46 + nameLen).toString("utf8");
    offset += 46 + nameLen + extraLen + commentLen;

    if (localOffset + 30 > buf.length) continue;
    if (buf.readUInt32LE(localOffset) !== 0x04034b50) continue;
    const localNameLen = buf.readUInt16LE(localOffset + 26);
    const localExtraLen = buf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > buf.length) continue;
    const packed = buf.slice(dataStart, dataEnd);
    let data = packed;
    try {
      if (method === 8) data = zlib.inflateRawSync(packed);
      else if (method !== 0) continue;
    } catch {
      continue;
    }
    entries.push({ name: name.replace(/\\/g, "/"), data });
  }
  return entries;
}

function zipFileMap(buf) {
  const map = new Map();
  for (const entry of readZipEntries(buf)) {
    map.set(entry.name, entry.data);
  }
  return map;
}

function extractDocxText(buf) {
  const files = zipFileMap(buf);
  const xml = files.get("word/document.xml");
  if (!xml) return "";
  return xmlToText(xml.toString("utf8"));
}

function extractXlsxText(buf) {
  const files = zipFileMap(buf);
  const shared = [];
  const sharedXml = files.get("xl/sharedStrings.xml");
  if (sharedXml) {
    const raw = sharedXml.toString("utf8");
    const blocks = raw.match(/<si[\s\S]*?<\/si>/gi) || [];
    for (const block of blocks) {
      shared.push(xmlToText(block));
    }
  }

  const sheets = [...files.keys()]
    .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
    .sort();
  const lines = [];
  for (const sheetName of sheets.slice(0, 6)) {
    const xml = files.get(sheetName).toString("utf8");
    const rows = xml.match(/<row[\s\S]*?<\/row>/gi) || [];
    lines.push(`# ${sheetName.split("/").pop()}`);
    for (const row of rows.slice(0, 200)) {
      const cells = [];
      const cellMatches = row.match(/<c[\s\S]*?<\/c>/gi) || [];
      for (const cell of cellMatches) {
        const type = (cell.match(/\bt="([^"]+)"/) || [])[1] || "";
        if (type === "s") {
          const idx = Number((cell.match(/<v>([^<]*)<\/v>/) || [])[1]);
          cells.push(shared[idx] || "");
        } else if (type === "inlineStr") {
          cells.push(xmlToText(cell));
        } else {
          cells.push(((cell.match(/<v>([^<]*)<\/v>/) || [])[1] || "").trim());
        }
      }
      if (cells.some(Boolean)) lines.push(cells.join("\t"));
    }
  }
  return clipText(lines.join("\n"));
}

function decodePdfLiteral(raw) {
  return String(raw || "")
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t")
    .replace(/\\\(/g, "(")
    .replace(/\\\)/g, ")")
    .replace(/\\\\/g, "\\")
    .replace(/\\(\d{1,3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
}

function parseToUnicodeMap(content) {
  const map = new Map();
  const source = String(content || "");
  const charBlock = /beginbfchar([\s\S]*?)endbfchar/g;
  let block;
  while ((block = charBlock.exec(source))) {
    const pairs = block[1].match(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g) || [];
    for (const pair of pairs) {
      const bits = pair.match(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/);
      if (!bits) continue;
      map.set(bits[1].toUpperCase(), hexToUtf(bits[2]));
    }
  }
  const rangeBlock = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((block = rangeBlock.exec(source))) {
    const lines = block[1].split(/\n+/);
    for (const line of lines) {
      const range = line.match(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/);
      if (!range) continue;
      const start = parseInt(range[1], 16);
      const end = parseInt(range[2], 16);
      let dest = parseInt(range[3], 16);
      const width = range[1].length;
      for (let code = start; code <= end && code - start < 512; code += 1) {
        map.set(code.toString(16).toUpperCase().padStart(width, "0"), String.fromCharCode(dest));
        dest += 1;
      }
    }
  }
  return map;
}

function hexToUtf(hex) {
  const clean = String(hex || "").replace(/\s+/g, "");
  if (!clean) return "";
  const buf = Buffer.from(clean.length % 2 ? `0${clean}` : clean, "hex");
  if (buf.length >= 2 && buf.length % 2 === 0) {
    let out = "";
    for (let i = 0; i < buf.length; i += 2) {
      out += String.fromCharCode(buf.readUInt16BE(i));
    }
    return out;
  }
  return buf.toString("latin1");
}

function decodePdfHex(hex, cmap) {
  const clean = String(hex || "").replace(/\s+/g, "").toUpperCase();
  if (!clean) return "";
  if (cmap && cmap.size) {
    const width = [...cmap.keys()][0].length;
    let out = "";
    for (let i = 0; i + width <= clean.length; i += width) {
      const key = clean.slice(i, i + width);
      out += cmap.get(key) || "";
    }
    if (out) return out;
  }
  const bytes = Buffer.from(clean.length % 2 ? `0${clean}` : clean, "hex");
  return bytes.toString("latin1");
}

function extractPdfStrings(content, cmap) {
  const parts = [];
  const source = String(content || "");
  const literal = /\((?:\\.|[^\\)])*\)\s*Tj/g;
  let match;
  while ((match = literal.exec(source))) {
    const inner = match[0].replace(/\s*Tj$/, "").slice(1, -1);
    parts.push(decodePdfLiteral(inner));
  }
  const hexTj = /<([0-9A-Fa-f\s]+)>\s*Tj/g;
  while ((match = hexTj.exec(source))) {
    parts.push(decodePdfHex(match[1], cmap));
  }
  const arrays = /\[(.*?)\]\s*TJ/gs;
  while ((match = arrays.exec(source))) {
    const chunk = match[1];
    const texts = [];
    const literals = chunk.match(/\((?:\\.|[^\\)])*\)/g) || [];
    for (const item of literals) texts.push(decodePdfLiteral(item.slice(1, -1)));
    const hexes = chunk.match(/<([0-9A-Fa-f\s]+)>/g) || [];
    for (const item of hexes) texts.push(decodePdfHex(item.slice(1, -1), cmap));
    if (texts.length) parts.push(texts.join(""));
  }
  return parts.join(" ");
}

function inflatePdfStream(dict, data) {
  const filters = String(dict || "");
  if (/\/Encrypt\b/.test(filters)) return null;
  if (/\/FlateDecode\b/.test(filters)) {
    try {
      return zlib.inflateSync(data);
    } catch {
      try {
        return zlib.inflateRawSync(data);
      } catch {
        return null;
      }
    }
  }
  if (/\/Filter\b/.test(filters)) return null;
  return data;
}

function collectPdfStreams(buf) {
  const streams = [];
  const latin = buf.toString("latin1");
  let from = 0;
  while (from < latin.length) {
    const streamAt = latin.indexOf("stream", from);
    if (streamAt < 0) break;
    const after = latin[streamAt + 6];
    if (after !== "\n" && after !== "\r") {
      from = streamAt + 6;
      continue;
    }
    let dataStart = streamAt + 6;
    if (latin[dataStart] === "\r") dataStart += 1;
    if (latin[dataStart] === "\n") dataStart += 1;
    const endAt = latin.indexOf("endstream", dataStart);
    if (endAt < 0) break;
    const dictStart = latin.lastIndexOf("<<", streamAt);
    const dict = dictStart >= 0 ? latin.slice(dictStart, streamAt) : "";
    let dataEnd = endAt;
    if (latin[dataEnd - 1] === "\n") dataEnd -= 1;
    if (latin[dataEnd - 1] === "\r") dataEnd -= 1;
    streams.push({
      dict,
      data: buf.slice(dataStart, dataEnd),
    });
    from = endAt + 9;
  }
  return streams;
}

function extractPdfText(buf) {
  if (!buf || buf.length < 5 || buf.slice(0, 5).toString("latin1") !== "%PDF-") return "";
  const latin = buf.toString("latin1");
  if (/\/Encrypt\b/.test(latin.slice(0, Math.min(latin.length, 200000)))) {
    return "";
  }

  const inflatedStreams = [];
  const cmap = new Map();
  for (const stream of collectPdfStreams(buf)) {
    const inflated = inflatePdfStream(stream.dict, stream.data);
    if (!inflated) continue;
    const text = inflated.toString("latin1");
    inflatedStreams.push(text);
    if (/beginbfchar|beginbfrange/.test(text)) {
      for (const [key, value] of parseToUnicodeMap(text)) cmap.set(key, value);
    }
  }

  const parts = [];
  for (const text of inflatedStreams) {
    const extracted = extractPdfStrings(text, cmap);
    if (extracted.trim()) parts.push(extracted);
  }
  if (!parts.length) {
    const fallback = extractPdfStrings(latin, cmap);
    if (fallback.trim()) parts.push(fallback);
  }
  return clipText(parts.join("\n"));
}

function detectDocKind(buf, ext) {
  const kind = String(ext || "").toLowerCase();
  if (!buf || !buf.length) return "";
  if (kind === ".pdf") {
    return buf.slice(0, 5).toString("latin1") === "%PDF-" ? "pdf" : "";
  }
  if (kind === ".docx" || kind === ".xlsx") {
    return buf[0] === 0x50 && buf[1] === 0x4b ? kind.slice(1) : "";
  }
  if (kind === ".doc" || kind === ".xls") {
    const ole =
      buf.length >= 8 &&
      buf[0] === 0xd0 &&
      buf[1] === 0xcf &&
      buf[2] === 0x11 &&
      buf[3] === 0xe0;
    return ole ? kind.slice(1) : "";
  }
  return "";
}

function extractDocumentText(buf, ext) {
  const kind = detectDocKind(buf, ext);
  if (kind === "pdf") return extractPdfText(buf);
  if (kind === "docx") return extractDocxText(buf);
  if (kind === "xlsx") return extractXlsxText(buf);
  if (kind === "doc") return extractDocText(buf);
  if (kind === "xls") return extractXlsText(buf);
  return "";
}

module.exports = {
  extractDocumentText,
  detectDocKind,
  extractPdfText,
  extractDocxText,
  extractXlsxText,
};
