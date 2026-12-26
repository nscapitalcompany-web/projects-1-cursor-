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

const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;
const FATSECT = 0xfffffffd;
const DIFSECT = 0xfffffffc;

function isCfb(buf) {
  return Boolean(
    buf &&
      buf.length >= 512 &&
      buf[0] === 0xd0 &&
      buf[1] === 0xcf &&
      buf[2] === 0x11 &&
      buf[3] === 0xe0 &&
      buf[4] === 0xa1 &&
      buf[5] === 0xb1 &&
      buf[6] === 0x1a &&
      buf[7] === 0xe1
  );
}

function readSector(buf, sectorSize, headerSize, index) {
  const start = headerSize + index * sectorSize;
  if (index < 0 || start + sectorSize > buf.length) return null;
  return buf.slice(start, start + sectorSize);
}

function followChain(fat, start) {
  const chain = [];
  const seen = new Set();
  let current = start >>> 0;
  while (current < 0xfffffffa) {
    if (seen.has(current) || current >= fat.length) break;
    seen.add(current);
    chain.push(current);
    current = fat[current] >>> 0;
    if (chain.length > fat.length + 2) break;
  }
  return chain;
}

function readCfbStreams(buf) {
  const streams = new Map();
  if (!isCfb(buf)) return streams;

  const major = buf.readUInt16LE(0x1a);
  const sectorShift = buf.readUInt16LE(0x1e);
  const miniShift = buf.readUInt16LE(0x20);
  const sectorSize = 1 << sectorShift;
  const miniSize = 1 << miniShift;
  if ((sectorSize !== 512 && sectorSize !== 4096) || miniSize !== 64) return streams;
  const headerSize = sectorSize === 4096 ? 4096 : 512;
  if (buf.length < headerSize) return streams;

  const fatCount = buf.readUInt32LE(0x2c);
  const dirStart = buf.readUInt32LE(0x30);
  const miniCutoff = buf.readUInt32LE(0x38) || 4096;
  const miniFatStart = buf.readUInt32LE(0x3c);
  const miniFatCount = buf.readUInt32LE(0x40);
  const difatStart = buf.readUInt32LE(0x44);
  const difatCount = buf.readUInt32LE(0x48);

  const fatSectors = [];
  for (let i = 0; i < 109; i += 1) {
    const idx = buf.readUInt32LE(0x4c + i * 4);
    if (idx !== FREESECT) fatSectors.push(idx);
  }

  let difat = difatStart;
  for (let n = 0; n < difatCount && difat < 0xfffffffa; n += 1) {
    const sector = readSector(buf, sectorSize, headerSize, difat);
    if (!sector) break;
    const entries = Math.floor(sectorSize / 4) - 1;
    for (let i = 0; i < entries; i += 1) {
      const idx = sector.readUInt32LE(i * 4);
      if (idx !== FREESECT) fatSectors.push(idx);
    }
    difat = sector.readUInt32LE(sectorSize - 4);
  }

  if (fatSectors.length < fatCount && fatCount > 0) {
    /* keep collected FAT sectors */
  }

  const fat = [];
  for (const fatIndex of fatSectors) {
    const sector = readSector(buf, sectorSize, headerSize, fatIndex);
    if (!sector) continue;
    for (let i = 0; i < sectorSize; i += 4) fat.push(sector.readUInt32LE(i));
  }
  if (!fat.length) return streams;

  function readChain(start, sizeLimit) {
    const parts = [];
    let total = 0;
    for (const index of followChain(fat, start)) {
      const sector = readSector(buf, sectorSize, headerSize, index);
      if (!sector) break;
      parts.push(sector);
      total += sector.length;
      if (sizeLimit && total >= sizeLimit) break;
    }
    const joined = Buffer.concat(parts);
    return sizeLimit ? joined.slice(0, sizeLimit) : joined;
  }

  const dirBuf = readChain(dirStart);
  const entries = [];
  for (let offset = 0; offset + 128 <= dirBuf.length; offset += 128) {
    const nameLen = dirBuf.readUInt16LE(offset + 0x40);
    const nameBytes = Math.max(0, Math.min(64, nameLen) - (nameLen >= 2 ? 2 : 0));
    const name = dirBuf.slice(offset, offset + nameBytes).toString("utf16le");
    entries.push({
      name,
      type: dirBuf[offset + 0x42],
      start: dirBuf.readUInt32LE(offset + 0x74),
      size: Number(dirBuf.readBigUInt64LE(offset + 0x78) & 0xffffffffn),
    });
  }

  const root = entries.find((entry) => entry.type === 5);
  const miniStream = root ? readChain(root.start, root.size) : Buffer.alloc(0);
  const miniFat = [];
  if (miniFatCount && miniFatStart < 0xfffffffa) {
    const miniFatBuf = readChain(miniFatStart, miniFatCount * sectorSize);
    for (let i = 0; i + 4 <= miniFatBuf.length; i += 4) miniFat.push(miniFatBuf.readUInt32LE(i));
  }

  function readMiniChain(start, size) {
    const parts = [];
    const seen = new Set();
    let current = start >>> 0;
    while (current < 0xfffffffa && parts.length * miniSize < size + miniSize) {
      if (seen.has(current)) break;
      seen.add(current);
      const from = current * miniSize;
      if (from + miniSize > miniStream.length) break;
      parts.push(miniStream.slice(from, from + miniSize));
      current = miniFat[current] >>> 0;
    }
    return Buffer.concat(parts).slice(0, size);
  }

  for (const entry of entries) {
    if (entry.type !== 2 || !entry.name) continue;
    const data =
      entry.size < miniCutoff ? readMiniChain(entry.start, entry.size) : readChain(entry.start, entry.size);
    streams.set(entry.name, data);
    streams.set(entry.name.toLowerCase(), data);
  }
  return streams;
}

function streamByName(streams, names) {
  for (const name of names) {
    if (streams.has(name)) return streams.get(name);
    const lower = String(name).toLowerCase();
    if (streams.has(lower)) return streams.get(lower);
  }
  return null;
}

function decodeRk(rk) {
  const divided = rk & 1;
  let value;
  if (rk & 2) {
    value = rk >> 2;
  } else {
    const tmp = Buffer.alloc(8);
    tmp.writeUInt32LE(rk & 0xfffffffc, 4);
    value = tmp.readDoubleLE(0);
  }
  return divided ? value / 100 : value;
}

function parseBiffString(data, offset, unicodeHint) {
  if (offset + 3 > data.length) return { text: "", next: data.length };
  const cch = data.readUInt16LE(offset);
  const flags = data[offset + 2];
  const unicode = unicodeHint == null ? Boolean(flags & 1) : unicodeHint;
  const rich = Boolean(flags & 8);
  const phonetic = Boolean(flags & 4);
  let cursor = offset + 3;
  let extraRuns = 0;
  let extraPhonetic = 0;
  if (rich) {
    if (cursor + 2 > data.length) return { text: "", next: data.length };
    extraRuns = data.readUInt16LE(cursor);
    cursor += 2;
  }
  if (phonetic) {
    if (cursor + 4 > data.length) return { text: "", next: data.length };
    extraPhonetic = data.readUInt32LE(cursor);
    cursor += 4;
  }
  const byteLen = unicode ? cch * 2 : cch;
  if (cursor + byteLen > data.length) return { text: "", next: data.length };
  const text = unicode
    ? data.slice(cursor, cursor + byteLen).toString("utf16le")
    : data.slice(cursor, cursor + byteLen).toString("latin1");
  cursor += byteLen + extraRuns * 4 + extraPhonetic;
  return { text, next: cursor };
}

function collectSst(records) {
  const strings = [];
  for (let i = 0; i < records.length; i += 1) {
    if (records[i].type !== 0x00fc) continue;
    const chunks = [records[i].data];
    let j = i + 1;
    while (j < records.length && records[j].type === 0x003c) {
      chunks.push(records[j].data);
      j += 1;
    }
    const data = Buffer.concat(chunks);
    if (data.length < 8) break;
    const unique = data.readUInt32LE(4);
    let offset = 8;
    for (let n = 0; n < unique && offset < data.length; n += 1) {
      const parsed = parseBiffString(data, offset);
      strings.push(parsed.text);
      offset = parsed.next;
    }
    break;
  }
  return strings;
}

function readBiffRecords(buf) {
  const records = [];
  let offset = 0;
  while (offset + 4 <= buf.length) {
    const type = buf.readUInt16LE(offset);
    const len = buf.readUInt16LE(offset + 2);
    if (offset + 4 + len > buf.length) break;
    records.push({ type, data: buf.slice(offset + 4, offset + 4 + len) });
    offset += 4 + len;
    if (records.length > 20000) break;
  }
  return records;
}

function extractXlsText(buf) {
  const streams = readCfbStreams(buf);
  const workbook = streamByName(streams, ["Workbook", "Book"]);
  if (!workbook) return "";
  const records = readBiffRecords(workbook);
  const sst = collectSst(records);
  const sheets = [];
  let current = null;
  let sheetIndex = 0;

  for (const record of records) {
    if (record.type === 0x0085 && record.data.length >= 8) {
      const cch = record.data[6];
      const flags = record.data[7] || 0;
      const unicode = Boolean(flags & 1);
      const start = 8;
      const byteLen = unicode ? cch * 2 : cch;
      const name =
        start + byteLen <= record.data.length
          ? unicode
            ? record.data.slice(start, start + byteLen).toString("utf16le")
            : record.data.slice(start, start + byteLen).toString("latin1")
          : "";
      sheets.push({ name: name || `Лист ${sheets.length + 1}`, cells: new Map() });
    }
    if (record.type === 0x0809 && record.data.length >= 4) {
      const dt = record.data.readUInt16LE(2);
      if (dt === 0x0010) {
        current = sheets[sheetIndex] || { name: `Лист ${sheetIndex + 1}`, cells: new Map() };
        if (!sheets[sheetIndex]) sheets.push(current);
        sheetIndex += 1;
      } else {
        current = null;
      }
    }
    if (!current) continue;
    if (record.type === 0x000a) {
      current = null;
      continue;
    }

    let row;
    let col;
    let value = "";
    if ((record.type === 0x00fd || record.type === 0x0203 || record.type === 0x027e || record.type === 0x0204) && record.data.length >= 6) {
      row = record.data.readUInt16LE(0);
      col = record.data.readUInt16LE(2);
    } else {
      continue;
    }

    if (record.type === 0x00fd && record.data.length >= 10) {
      value = sst[record.data.readUInt32LE(6)] || "";
    } else if (record.type === 0x0203 && record.data.length >= 14) {
      value = String(record.data.readDoubleLE(6));
    } else if (record.type === 0x027e && record.data.length >= 10) {
      value = String(decodeRk(record.data.readUInt32LE(6)));
    } else if (record.type === 0x0204) {
      value = parseBiffString(record.data, 6).text;
    }

    if (row > 400) continue;
    if (!current.cells.has(row)) current.cells.set(row, new Map());
    current.cells.get(row).set(col, value);
  }

  const lines = [];
  for (const sheet of sheets.slice(0, 6)) {
    const rows = [...sheet.cells.keys()].sort((a, b) => a - b).slice(0, 200);
    if (!rows.length) continue;
    lines.push(`# ${sheet.name}`);
    for (const row of rows) {
      const cols = sheet.cells.get(row);
      const maxCol = Math.max(...cols.keys());
      const values = [];
      for (let col = 0; col <= maxCol && col < 30; col += 1) values.push(cols.get(col) || "");
      if (values.some(Boolean)) lines.push(values.join("\t"));
    }
  }

  if (!lines.length && sst.length) {
    return clipText(sst.filter(Boolean).join("\n"));
  }
  return clipText(lines.join("\n"));
}

function scanReadableText(buf) {
  const parts = [];
  let utf16 = "";
  for (let i = 0; i + 1 < buf.length; i += 2) {
    const code = buf.readUInt16LE(i);
    if (code === 0x000d || code === 0x000a) {
      utf16 += "\n";
    } else if (code === 0x0009 || (code >= 32 && code < 0xd800) || (code >= 0xe000 && code < 0xfffe)) {
      utf16 += String.fromCharCode(code);
    } else if (utf16.trim().length >= 8) {
      parts.push(utf16.trim());
      utf16 = "";
    } else {
      utf16 = "";
    }
  }
  if (utf16.trim().length >= 8) parts.push(utf16.trim());

  const latin = buf.toString("latin1");
  const runs = latin.match(/[\x20-\x7E\xA0-\xFF]{8,}/g) || [];
  for (const run of runs) {
    if (/[A-Za-zА-Яа-яЁё0-9]{4,}/.test(run)) parts.push(run);
  }
  return clipText([...new Set(parts)].join("\n"));
}

function extractDocPieces(word, table) {
  if (!word || word.length < 154 || word.readUInt16LE(0) !== 0xa5ec) return "";
  const flags = word.readUInt16LE(0x0a);
  const tableStream = table || null;
  if (!tableStream) return "";

  let cursor = 32;
  const csw = word.readUInt16LE(cursor);
  cursor += 2 + csw * 2;
  if (cursor + 2 > word.length) return "";
  const cslw = word.readUInt16LE(cursor);
  cursor += 2 + cslw * 4;
  if (cursor + 2 > word.length) return "";
  const cbRgFcLcb = word.readUInt16LE(cursor);
  cursor += 2;
  const clxIndex = 33;
  if (cbRgFcLcb <= clxIndex) return "";
  const pairAt = cursor + clxIndex * 8;
  if (pairAt + 8 > word.length) return "";
  const fcClx = word.readUInt32LE(pairAt);
  const lcbClx = word.readUInt32LE(pairAt + 4);
  if (!lcbClx || fcClx + lcbClx > tableStream.length) return "";

  const clx = tableStream.slice(fcClx, fcClx + lcbClx);
  let offset = 0;
  while (offset < clx.length && clx[offset] === 0x01) {
    if (offset + 3 > clx.length) return "";
    const cb = clx.readUInt16LE(offset + 1);
    offset += 3 + cb;
  }
  if (offset + 5 > clx.length || clx[offset] !== 0x02) return "";
  const lcb = clx.readUInt32LE(offset + 1);
  const plc = clx.slice(offset + 5, offset + 5 + lcb);
  if (plc.length < 16) return "";
  const pieceCount = Math.floor((plc.length - 4) / 12);
  if (pieceCount <= 0) return "";
  const texts = [];
  for (let i = 0; i < pieceCount; i += 1) {
    const cpStart = plc.readUInt32LE(i * 4);
    const cpEnd = plc.readUInt32LE((i + 1) * 4);
    const chars = Math.max(0, cpEnd - cpStart);
    if (!chars) continue;
    const pcdAt = (pieceCount + 1) * 4 + i * 8;
    if (pcdAt + 8 > plc.length) break;
    let fc = plc.readUInt32LE(pcdAt + 2);
    const compressed = Boolean(fc & 0x40000000);
    fc &= 0x3fffffff;
    if (compressed) {
      const start = Math.floor(fc / 2);
      texts.push(word.slice(start, start + chars).toString("latin1"));
    } else {
      texts.push(word.slice(fc, fc + chars * 2).toString("utf16le"));
    }
  }
  return clipText(texts.join("").replace(/\r/g, "\n"));
}

function extractDocText(buf) {
  const streams = readCfbStreams(buf);
  const word = streamByName(streams, ["WordDocument"]);
  if (!word) return "";
  const flags = word.length >= 12 ? word.readUInt16LE(0x0a) : 0;
  const table = streamByName(streams, flags & 0x0200 ? ["1Table"] : ["0Table", "1Table"]);
  const structured = extractDocPieces(word, table);
  if (structured) return structured;
  return scanReadableText(word);
}

module.exports = {
  isCfb,
  readCfbStreams,
  extractXlsText,
  extractDocText,
};
