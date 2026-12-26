const fs = require("fs");
const path = require("path");

const DEFAULTS = {
  name: "NS Capital",
  phone: "+7 777 770 09 15",
  email: "nstcompany@mail.ru",
  region: "Алматы · Астана · Казахстан",
  logo: "client/public/favicon/logo.png",
  legalName: "",
  legalNameFull: "",
  bin: "",
  iban: "",
  bik: "",
  bankName: "",
  kbe: "",
  address: "",
  kato: "",
  oked: "",
  vatPayer: false,
  vatRate: "",
  vatCertificate: "",
  signer: "",
  signerTitle: "",
  registeredAt: "",
  stampImage: "",
};

function companyConfigError(message, code, cause) {
  const error = new Error(message);
  error.status = 503;
  error.code = code;
  if (cause) error.cause = cause;
  return error;
}

function readCompanyFile(root, options = {}) {
  const file = path.join(root, "config", "company.json");
  if (!fs.existsSync(file)) {
    if (options.allowMissing) return null;
    throw companyConfigError(
      "Файл реквизитов config/company.json не найден.",
      "COMPANY_CONFIG_MISSING"
    );
  }

  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (cause) {
    throw companyConfigError(
      "Не удалось прочитать config/company.json. Реквизиты недоступны.",
      "COMPANY_CONFIG_CORRUPT",
      cause
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (cause) {
    throw companyConfigError(
      "Файл config/company.json повреждён и не может быть разобран.",
      "COMPANY_CONFIG_CORRUPT",
      cause
    );
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw companyConfigError(
      "Файл config/company.json имеет неверный формат.",
      "COMPANY_CONFIG_CORRUPT"
    );
  }
  return parsed;
}

function firstExisting(root, relativePaths) {
  for (const rel of relativePaths) {
    if (!rel) continue;
    const resolved = path.resolve(root, rel);
    if (fs.existsSync(resolved)) return resolved;
  }
  return null;
}

function pick(envValue, fileValue, fallback = "") {
  const fromEnv = envValue == null ? "" : String(envValue).trim();
  if (fromEnv) return fromEnv;
  const fromFile = fileValue == null ? "" : String(fileValue).trim();
  if (fromFile) return fromFile;
  return fallback;
}

function pickBool(envValue, fileValue, fallback = false) {
  if (envValue != null && String(envValue).trim() !== "") {
    return /^(1|true|yes|да)$/i.test(String(envValue).trim());
  }
  if (typeof fileValue === "boolean") return fileValue;
  if (fileValue != null && String(fileValue).trim() !== "") {
    return /^(1|true|yes|да)$/i.test(String(fileValue).trim());
  }
  return Boolean(fallback);
}

function loadCompanyConfig(root) {
  const parsed = readCompanyFile(root, { allowMissing: true });
  const file = parsed || {};
  const name = pick(process.env.COMPANY_NAME, file.name, DEFAULTS.name) || DEFAULTS.name;
  const phone = pick(process.env.COMPANY_PHONE, file.phone, DEFAULTS.phone) || DEFAULTS.phone;
  const email = pick(process.env.COMPANY_EMAIL, file.email, DEFAULTS.email) || DEFAULTS.email;
  const region = pick(process.env.COMPANY_REGION, file.region, DEFAULTS.region) || DEFAULTS.region;
  const logoRel = pick(process.env.COMPANY_LOGO, file.logo, DEFAULTS.logo) || DEFAULTS.logo;
  const logoPath = firstExisting(root, [
    logoRel,
    DEFAULTS.logo,
    "dist/favicon/logo.png",
    "client/public/favicon/logo.png",
  ]);
  const stampRel = pick(process.env.COMPANY_STAMP_IMAGE, file.stampImage, "");
  const stampPath = stampRel ? firstExisting(root, [stampRel]) : null;
  const legalName = pick(process.env.COMPANY_LEGAL_NAME, file.legalName, "");
  const legalNameFull = pick(process.env.COMPANY_LEGAL_NAME_FULL, file.legalNameFull, legalName);

  return {
    name,
    phone,
    email,
    region,
    logoPath,
    legalName,
    legalNameFull: legalNameFull || legalName,
    bin: pick(process.env.COMPANY_BIN, file.bin, ""),
    iban: pick(process.env.COMPANY_IBAN, file.iban, ""),
    bik: pick(process.env.COMPANY_BIK, file.bik, ""),
    bankName: pick(process.env.COMPANY_BANK_NAME, file.bankName, ""),
    kbe: pick(process.env.COMPANY_KBE, file.kbe, ""),
    address: pick(process.env.COMPANY_ADDRESS, file.address, ""),
    kato: pick(process.env.COMPANY_KATO, file.kato, ""),
    oked: pick(process.env.COMPANY_OKED, file.oked, ""),
    vatPayer: pickBool(process.env.COMPANY_VAT_PAYER, file.vatPayer, DEFAULTS.vatPayer),
    vatRate: pick(process.env.COMPANY_VAT_RATE, file.vatRate, ""),
    vatCertificate: pick(process.env.COMPANY_VAT_CERTIFICATE, file.vatCertificate, ""),
    signer: pick(process.env.COMPANY_SIGNER, file.signer, ""),
    signerTitle: pick(process.env.COMPANY_SIGNER_TITLE, file.signerTitle, ""),
    registeredAt: pick(process.env.COMPANY_REGISTERED_AT, file.registeredAt, ""),
    stampPath,
  };
}

function companyFilePath(root) {
  return path.join(root, "config", "company.json");
}

function cleanText(value, max = 300) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

function editorStateFromFile(file) {
  const legalName = cleanText(file.legalName, 200);
  return {
    name: cleanText(file.name, 120) || DEFAULTS.name,
    phone: cleanText(file.phone, 40) || DEFAULTS.phone,
    email: cleanText(file.email, 120) || DEFAULTS.email,
    region: cleanText(file.region, 160) || DEFAULTS.region,
    legalName,
    legalNameFull: cleanText(file.legalNameFull, 240) || legalName,
    bin: cleanText(file.bin, 12).replace(/\D/g, ""),
    iban: cleanText(file.iban, 34).replace(/\s+/g, "").toUpperCase(),
    bik: cleanText(file.bik, 11).replace(/\s+/g, "").toUpperCase(),
    bankName: cleanText(file.bankName, 200),
    kbe: cleanText(file.kbe, 4).replace(/\D/g, ""),
    address: cleanText(file.address, 400),
    kato: cleanText(file.kato, 20).replace(/\D/g, ""),
    oked: cleanText(file.oked, 10).replace(/\D/g, ""),
    vatPayer: pickBool("", file.vatPayer, DEFAULTS.vatPayer),
    vatRate: cleanText(file.vatRate, 40),
    vatCertificate: cleanText(file.vatCertificate, 80),
    signer: cleanText(file.signer, 160),
    signerTitle: cleanText(file.signerTitle, 80),
    registeredAt: cleanText(file.registeredAt, 20),
  };
}

function readCompanyEditorState(root) {
  const parsed = readCompanyFile(root, { allowMissing: true });
  const state = editorStateFromFile(parsed || {});
  return {
    ...state,
    taxComplete: sellerTaxRequisitesComplete(state),
    bankComplete: sellerBankRequisitesComplete(state),
    invoiceReady: sellerInvoiceReady(state),
  };
}

function saveCompanyConfig(root, input = {}) {
  const current = readCompanyFile(root, { allowMissing: true }) || {};
  const next = {
    ...current,
    ...editorStateFromFile({ ...current, ...input, vatPayer: input.vatPayer }),
    logo: cleanText(current.logo, 240) || DEFAULTS.logo,
    stampImage: cleanText(current.stampImage, 240),
  };
  if (next.bin && !/^\d{12}$/.test(next.bin)) {
    const error = new Error("БИН должен содержать 12 цифр");
    error.status = 400;
    throw error;
  }
  if (next.iban && !/^KZ[0-9A-Z]{18}$/.test(next.iban)) {
    const error = new Error("ИИК должен быть в формате KZ и содержать 20 символов");
    error.status = 400;
    throw error;
  }
  const file = companyFilePath(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`, "utf8");
  return readCompanyEditorState(root);
}

function sellerTaxRequisitesComplete(company) {
  return Boolean(
    company &&
      String(company.legalName || "").trim() &&
      String(company.bin || "").trim() &&
      String(company.address || "").trim() &&
      String(company.vatRate || "").trim() &&
      String(company.signer || "").trim()
  );
}

function sellerBankRequisitesComplete(company) {
  return Boolean(
    company &&
      String(company.iban || "").trim() &&
      String(company.bik || "").trim() &&
      String(company.bankName || "").trim()
  );
}

function sellerRequisitesComplete(company) {
  return sellerTaxRequisitesComplete(company) && sellerBankRequisitesComplete(company);
}

function sellerVatConsistent(company) {
  if (!company) return false;
  const vatRate = String(company.vatRate || "").trim();
  if (!vatRate) return false;
  if (!company.vatPayer) return true;
  const numeric = Number(vatRate.replace(",", ".").replace(/[^\d.]/g, ""));
  return Number.isFinite(numeric) && numeric > 0;
}

function sellerInvoiceReady(company) {
  return sellerRequisitesComplete(company) && sellerVatConsistent(company);
}

function sellerInvoiceBlockReason(company) {
  if (sellerInvoiceReady(company)) return "";
  const missing = [];
  if (!company || !String(company.legalName || "").trim()) missing.push("юридическое наименование");
  if (!company || !String(company.bin || "").trim()) missing.push("БИН");
  if (!company || !String(company.address || "").trim()) missing.push("адрес");
  if (!company || !String(company.vatRate || "").trim()) missing.push("ставка НДС");
  if (!company || !String(company.signer || "").trim()) missing.push("подписант");
  if (!company || !String(company.iban || "").trim()) missing.push("ИИК");
  if (!company || !String(company.bik || "").trim()) missing.push("БИК");
  if (!company || !String(company.bankName || "").trim()) missing.push("банк");
  if (company && company.vatPayer && !sellerVatConsistent(company)) {
    missing.push("числовая ставка НДС");
  }
  if (!missing.length) {
    return "Заполните реквизиты продавца перед формированием счёта-фактуры";
  }
  return `Заполните реквизиты продавца перед формированием счёта-фактуры: ${missing.join(", ")}.`;
}

module.exports = {
  DEFAULTS,
  loadCompanyConfig,
  readCompanyEditorState,
  saveCompanyConfig,
  sellerRequisitesComplete,
  sellerTaxRequisitesComplete,
  sellerBankRequisitesComplete,
  sellerVatConsistent,
  sellerInvoiceReady,
  sellerInvoiceBlockReason,
};
