import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, downloadAdminPdf } from "../lib/api.js";
import {
  currencySymbol,
  formatDate,
  formatNumberInput,
  formatPhone,
  formatPhoneDisplay,
  formatPrice,
  formatTotals,
  matchesQuery,
  parseNumber,
  productSum,
  safeImageSrc,
} from "../lib/format.js";
import { clearToken, getToken, setToken } from "../lib/storage.js";

const ADMIN_TITLE = "Админка — NS Capital";
const ORDERS_POLL_MS = 12000;

function isAuthError(error) {
  return error?.status === 401 || error?.status === 403 || String(error?.message || "").includes("Нет доступа");
}

function samePhone(left, right) {
  return String(left || "").replace(/\D/g, "") === String(right || "").replace(/\D/g, "");
}

const emptyForm = {
  id: "",
  name: "",
  price: "",
  currency: "KZT",
  quantity: "",
  description: "",
  visible: true,
  updatedAt: 0,
};

const emptyCompanyForm = {
  name: "",
  phone: "",
  email: "",
  region: "",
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
  taxComplete: false,
  bankComplete: false,
  invoiceReady: false,
};

function invoiceRequisitesHint(company) {
  if (company?.invoiceReady) return "";
  const missing = [];
  if (!String(company?.legalName || "").trim()) missing.push("юридическое наименование");
  if (!String(company?.bin || "").trim()) missing.push("БИН");
  if (!String(company?.address || "").trim()) missing.push("адрес");
  if (!String(company?.vatRate || "").trim()) missing.push("ставка НДС");
  if (!String(company?.signer || "").trim()) missing.push("подписант");
  if (!String(company?.iban || "").trim()) missing.push("ИИК");
  if (!String(company?.bik || "").trim()) missing.push("БИК");
  if (!String(company?.bankName || "").trim()) missing.push("банк");
  if (company?.vatPayer) {
    const numeric = Number(String(company.vatRate || "").replace(",", ".").replace(/[^\d.]/g, ""));
    if (!Number.isFinite(numeric) || numeric <= 0) missing.push("числовая ставка НДС");
  }
  if (!company?.taxComplete && !missing.length) missing.push("налоговые реквизиты");
  if (!company?.bankComplete && !missing.length) missing.push("банковские реквизиты");
  return missing.length
    ? `Счёт-фактура недоступна, пока не заполнены: ${missing.join(", ")}.`
    : "Заполните реквизиты продавца перед формированием счёта-фактуры.";
}

function playNotifyBeep() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = 880;
    gain.gain.value = 0.0001;
    osc.connect(gain);
    gain.connect(ctx.destination);
    const now = ctx.currentTime;
    gain.gain.exponentialRampToValueAtTime(0.05, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
    osc.start(now);
    osc.stop(now + 0.4);
    osc.onended = () => ctx.close().catch(() => {});
  } catch {
    /* ignore */
  }
}

export function AdminPage() {
  const [loggedIn, setLoggedIn] = useState(false);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loginMsg, setLoginMsg] = useState({ text: "", kind: "" });
  const [tab, setTab] = useState("products");
  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [chatLeads, setChatLeads] = useState([]);
  const [clients, setClients] = useState([]);
  const [activeOrdersCount, setActiveOrdersCount] = useState(0);
  const [newChatLeadsCount, setNewChatLeadsCount] = useState(0);
  const [showDeletedOrders, setShowDeletedOrders] = useState(false);
  const [ordersQuery, setOrdersQuery] = useState("");
  const [clientsQuery, setClientsQuery] = useState("");
  const [selectedClientPhone, setSelectedClientPhone] = useState("");
  const [clientDetail, setClientDetail] = useState(null);
  const [clientDetailError, setClientDetailError] = useState("");
  const [clientEditPhone, setClientEditPhone] = useState("");
  const [clientEditForm, setClientEditForm] = useState({ name: "", phone: "", bin: "", address: "" });
  const [clientEditMsg, setClientEditMsg] = useState("");
  const [clientSaving, setClientSaving] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [formMsg, setFormMsg] = useState({ text: "", kind: "" });
  const [companyForm, setCompanyForm] = useState(emptyCompanyForm);
  const [companyMsg, setCompanyMsg] = useState({ text: "", kind: "" });
  const [companySaving, setCompanySaving] = useState(false);
  const [logoutMsg, setLogoutMsg] = useState("");
  const [imageFile, setImageFile] = useState(null);
  const [notifyStatus, setNotifyStatus] = useState({ text: "Проверка каналов уведомлений…", warn: false });
  const [browserNotifyLabel, setBrowserNotifyLabel] = useState("Уведомления браузера");
  const [toast, setToast] = useState(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [orderPdfBusy, setOrderPdfBusy] = useState("");
  const [ordersPdfLoading, setOrdersPdfLoading] = useState(false);
  const fileInputRef = useRef(null);
  const authEpoch = useRef(0);
  const knownOrderIds = useRef(new Set());
  const orderWatchReady = useRef(false);
  const titleBlinkTimer = useRef(null);
  const toastTimer = useRef(null);
  const pendingClientReveal = useRef(false);

  const productTotals = useMemo(() => {
    const totals = {};
    products.forEach((product) => {
      const currency = product.currency || "KZT";
      totals[currency] = (totals[currency] || 0) + productSum(product);
    });
    return totals;
  }, [products]);

  const filteredOrders = useMemo(() => {
    const query = ordersQuery.trim().toLowerCase();
    return orders.filter((order) => {
      if (!query) return true;
      const itemNames = (order.items || []).map((item) => item.name).join(" ");
      return (
        matchesQuery(order.customerName, query) ||
        matchesQuery(order.customerPhone, query) ||
        matchesQuery(formatPhone(order.customerPhone), query) ||
        matchesQuery(itemNames, query)
      );
    });
  }, [orders, ordersQuery]);

  const filteredClients = useMemo(() => {
    const query = clientsQuery.trim().toLowerCase();
    return clients.filter(
      (client) =>
        matchesQuery(client.name, query) ||
        matchesQuery(client.phone, query) ||
        matchesQuery(formatPhone(client.phone), query)
    );
  }, [clients, clientsQuery]);

  const hideToast = useCallback(() => {
    setToast(null);
    if (toastTimer.current) {
      clearTimeout(toastTimer.current);
      toastTimer.current = null;
    }
  }, []);

  const expireSession = useCallback(() => {
    authEpoch.current += 1;
    clearToken();
    setLoggedIn(false);
    setPassword("");
    setLoginMsg({ text: "Сессия истекла. Войдите снова.", kind: "error" });
  }, []);

  const reportAdminError = useCallback(
    (error) => {
      if (isAuthError(error)) {
        expireSession();
        return;
      }
      alert(error.message);
    },
    [expireSession]
  );

  const blinkDocumentTitle = useCallback((count) => {
    if (titleBlinkTimer.current) clearInterval(titleBlinkTimer.current);
    if (!count) {
      document.title = ADMIN_TITLE;
      return;
    }
    let on = true;
    document.title = `(${count}) Новый заказ — NS Capital`;
    titleBlinkTimer.current = setInterval(() => {
      document.title = on ? ADMIN_TITLE : `(${count}) Новый заказ — NS Capital`;
      on = !on;
    }, 1400);
  }, []);

  const notifyAboutNewOrders = useCallback(
    (fresh) => {
      if (!fresh?.length) return;
      playNotifyBeep();
      const first = fresh[0];
      const more = fresh.length > 1 ? ` и ещё ${fresh.length - 1}` : "";
      setToast({
        name: first.customerName || "Клиент",
        phone: formatPhone(first.customerPhone),
        more,
      });
      if (toastTimer.current) clearTimeout(toastTimer.current);
      toastTimer.current = setTimeout(() => hideToast(), 12000);
      blinkDocumentTitle(fresh.length);
      if ("Notification" in window && Notification.permission === "granted") {
        try {
          const note = new Notification(fresh.length > 1 ? `Новые заказы: ${fresh.length}` : "Новый заказ NS Capital", {
            body: `${first.customerName || "Клиент"} · ${formatPhone(first.customerPhone)}`,
            tag: "ns-capital-order",
          });
          note.onclick = () => {
            window.focus();
            setTab("orders");
            blinkDocumentTitle(0);
            note.close();
          };
        } catch {
          /* ignore */
        }
      }
    },
    [blinkDocumentTitle, hideToast]
  );

  const loadAdminProducts = useCallback(async () => {
    setProducts(await api("/api/admin/products"));
  }, []);

  const loadAdminOrders = useCallback(
    async (options = {}) => {
      let activeOrders = [];
      let nextOrders = [];
      if (showDeletedOrders) {
        const all = await api("/api/admin/orders?includeDeleted=1");
        nextOrders = all.filter((order) => order.deletedAt);
        activeOrders = await api("/api/admin/orders");
      } else {
        nextOrders = await api("/api/admin/orders");
        activeOrders = nextOrders;
      }
      setOrders(nextOrders);
      setActiveOrdersCount(activeOrders.length);

      const fresh = activeOrders.filter(
        (order) => order && order.id && !order.deletedAt && !knownOrderIds.current.has(order.id)
      );
      if (orderWatchReady.current && fresh.length && !options.silent) {
        notifyAboutNewOrders(fresh.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));
      }
      activeOrders.forEach((order) => {
        if (order?.id) knownOrderIds.current.add(order.id);
      });
      orderWatchReady.current = true;
    },
    [notifyAboutNewOrders, showDeletedOrders]
  );

  const loadAdminChatLeads = useCallback(async () => {
    const data = await api("/api/admin/chat-leads");
    setChatLeads(Array.isArray(data) ? data : []);
    setNewChatLeadsCount((Array.isArray(data) ? data : []).filter((lead) => lead.status !== "done").length);
  }, []);

  const loadAdminClients = useCallback(async () => {
    const data = await api("/api/admin/clients");
    setClients(data);
    setSelectedClientPhone((phone) =>
      phone && data.some((client) => samePhone(client.phone, phone)) ? phone : ""
    );
    setClientEditPhone((phone) =>
      phone && data.some((client) => samePhone(client.phone, phone)) ? phone : ""
    );
  }, []);

  const loadAdminCompany = useCallback(async () => {
    const data = await api("/api/admin/company");
    setCompanyForm({
      ...emptyCompanyForm,
      ...data,
      vatPayer: Boolean(data.vatPayer),
      taxComplete: Boolean(data.taxComplete),
      bankComplete: Boolean(data.bankComplete),
      invoiceReady: Boolean(data.invoiceReady),
    });
  }, []);

  const refreshCrmViews = useCallback(async () => {
    await Promise.all([loadAdminOrders(), loadAdminClients(), loadAdminProducts()]);
  }, [loadAdminClients, loadAdminOrders, loadAdminProducts]);

  useEffect(() => {
    document.title = ADMIN_TITLE;
    document.body.classList.add("admin-body");
    return () => {
      document.body.classList.remove("admin-body");
      if (titleBlinkTimer.current) clearInterval(titleBlinkTimer.current);
      if (toastTimer.current) clearTimeout(toastTimer.current);
      document.title = "NS Capital — финансовый консалтинг для бизнеса";
    };
  }, []);

  useEffect(() => {
    if (tab === "orders") blinkDocumentTitle(0);
  }, [blinkDocumentTitle, tab]);

  useEffect(() => {
    if (!selectedClientPhone) {
      setClientDetail(null);
      setClientDetailError("");
      return undefined;
    }
    let cancelled = false;
    api(`/api/admin/clients/${encodeURIComponent(selectedClientPhone)}`)
      .then((detail) => {
        if (!cancelled) {
          setClientDetail(detail);
          setClientDetailError("");
        }
      })
      .catch((error) => {
        if (cancelled) return;
        if (isAuthError(error)) {
          expireSession();
          return;
        }
        setClientDetail(null);
        setClientDetailError(error.message);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedClientPhone, clients, expireSession]);

  useEffect(() => {
    if (!pendingClientReveal.current || tab !== "clients" || !selectedClientPhone) return undefined;
    const frame = requestAnimationFrame(() => {
      const card = document.querySelector(".admin-client.is-open");
      if (!card) return;
      pendingClientReveal.current = false;
      card.scrollIntoView({ block: "start", behavior: "smooth" });
    });
    return () => cancelAnimationFrame(frame);
  }, [tab, selectedClientPhone, clients, clientsQuery, clientEditPhone]);

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      const existingToken = getToken();
      if (!existingToken) {
        setLoggedIn(false);
        return;
      }
      const initEpoch = authEpoch.current;
      try {
        await Promise.all([
          loadAdminProducts(),
          loadAdminOrders({ silent: true }),
          loadAdminChatLeads(),
          loadAdminClients(),
          loadAdminCompany(),
        ]);
        if (cancelled || initEpoch !== authEpoch.current) return;
        setLoggedIn(true);
        setTab("products");
      } catch {
        if (cancelled || initEpoch !== authEpoch.current) return;
        clearToken();
        setLoggedIn(false);
      }
    };
    init();
    return () => {
      cancelled = true;
    };
    // initial session restore only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!loggedIn) return undefined;
    loadAdminOrders().catch((error) => {
      if (isAuthError(error)) expireSession();
    });
    return undefined;
  }, [loggedIn, loadAdminOrders, showDeletedOrders, expireSession]);

  useEffect(() => {
    if (!loggedIn) return undefined;
    api("/api/admin/notify-status")
      .then((data) => {
        if (data.enabled && data.channels?.length) {
          const external = data.channels.filter((channel) => channel !== "локальный журнал");
          setNotifyStatus({
            text: external.length
              ? `Уведомления: ${data.channels.join(", ")}. Плюс автообновление админки каждые ${ORDERS_POLL_MS / 1000} с.`
              : `Новые заказы пишутся в файл data/НОВЫЕ-ЗАКАЗЫ.txt и обновляются в админке каждые ${ORDERS_POLL_MS / 1000} с. Telegram или email можно добавить в .env.`,
            warn: !external.length,
          });
        } else {
          setNotifyStatus({
            text: "Каналы уведомлений не ответили. Проверьте, что сайт запущен, и смотрите заказы в этой вкладке.",
            warn: true,
          });
        }
      })
      .catch((error) => {
        if (isAuthError(error)) {
          expireSession();
          return;
        }
        setNotifyStatus({ text: "Не удалось проверить каналы уведомлений.", warn: true });
      });

    const timer = setInterval(async () => {
      if (!getToken()) {
        expireSession();
        return;
      }
      try {
        await Promise.all([loadAdminOrders({ fromPoll: true }), loadAdminChatLeads(), loadAdminProducts()]);
      } catch (error) {
        if (isAuthError(error) || !getToken()) expireSession();
      }
    }, ORDERS_POLL_MS);
    return () => {
      clearInterval(timer);
      orderWatchReady.current = false;
      knownOrderIds.current = new Set();
      blinkDocumentTitle(0);
      hideToast();
    };
  }, [blinkDocumentTitle, expireSession, hideToast, loadAdminChatLeads, loadAdminOrders, loadAdminProducts, loggedIn]);

  const resetForm = () => {
    setForm(emptyForm);
    setImageFile(null);
    setFormMsg({ text: "", kind: "" });
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleLogin = async (event) => {
    event.preventDefault();
    setLoginMsg({ text: "", kind: "" });
    clearToken();
    authEpoch.current += 1;
    const loginEpoch = authEpoch.current;
    try {
      const data = await api("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
        skipAuth: true,
      });
      if (loginEpoch !== authEpoch.current) return;
      setToken(data.token);
      setLoggedIn(true);
      setTab("products");
      orderWatchReady.current = false;
      knownOrderIds.current = new Set();
      await Promise.all([
        loadAdminProducts(),
        loadAdminOrders({ silent: true }),
        loadAdminChatLeads(),
        loadAdminClients(),
        loadAdminCompany(),
      ]);
    } catch (error) {
      if (loginEpoch !== authEpoch.current) return;
      clearToken();
      setLoggedIn(false);
      const isFile = location.protocol === "file:";
      setLoginMsg({
        text: isFile
          ? "Откройте админку через http://localhost:3000/admin (сначала «Запустить сайт.bat»)"
          : error.message === "Failed to fetch"
            ? "Сервер не отвечает. Запустите файл «Запустить сайт.bat» и откройте http://localhost:3000/admin"
            : error.message,
        kind: "error",
      });
    }
  };

  const handleLogout = async () => {
    const token = getToken();
    setLogoutMsg("");
    if (token) {
      try {
        const res = await fetch("/api/admin/logout", {
          method: "POST",
          headers: { "x-admin-token": token },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setLogoutMsg(data.error || "Сессия не отозвана на сервере. Повторите выход.");
          return;
        }
      } catch {
        setLogoutMsg("Сессия не отозвана на сервере. Повторите выход.");
        return;
      }
    }
    authEpoch.current += 1;
    clearToken();
    resetForm();
    setTab("products");
    setLoggedIn(false);
    setPassword("");
  };

  const handleProductSubmit = async (event) => {
    event.preventDefault();
    setFormMsg({ text: "", kind: "" });
    const formData = new FormData();
    formData.append("name", form.name);
    formData.append("price", String(parseNumber(form.price)));
    formData.append("currency", form.currency);
    formData.append("quantity", String(parseNumber(form.quantity)));
    formData.append("description", form.description);
    if (form.id) {
      formData.append("visible", form.visible ? "true" : "false");
      formData.append("expectedUpdatedAt", String(form.updatedAt || 0));
    }
    if (imageFile) formData.append("image", imageFile);
    try {
      const successText = form.id ? "Товар обновлён" : "Товар добавлен";
      if (form.id) {
        await api(`/api/admin/products/${form.id}`, { method: "PUT", body: formData });
      } else {
        await api("/api/admin/products", { method: "POST", body: formData });
      }
      resetForm();
      setFormMsg({ text: successText, kind: "ok" });
      await loadAdminProducts();
    } catch (error) {
      if (isAuthError(error)) {
        expireSession();
        return;
      }
      setFormMsg({ text: error.message, kind: "error" });
      if (String(error.message || "").includes("уже изменился")) {
        await loadAdminProducts().catch(() => {});
      }
    }
  };

  const downloadOrderPdf = async (order, docType) => {
    const busyKey = `${order.id}:${docType}`;
    if (orderPdfBusy) return;
    if (docType === "invoice" && !companyForm.invoiceReady) {
      reportAdminError(new Error(invoiceRequisitesHint(companyForm)));
      return;
    }
    setOrderPdfBusy(busyKey);
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      const shortId = String(order.id || "").replace(/-/g, "").slice(0, 8) || "order";
      const invoiceNo = Number(order.invoiceNumber);
      const idPart =
        docType === "invoice" && Number.isInteger(invoiceNo) && invoiceNo > 0 ? String(invoiceNo) : shortId;
      const prefix = docType === "invoice" ? "schet-faktura" : "order";
      const deletedFlag = order.deletedAt ? "&includeDeleted=1" : "";
      await downloadAdminPdf(
        `/api/admin/orders/${order.id}/pdf?doc=${docType}${deletedFlag}`,
        `${prefix}-${idPart}-${stamp}.pdf`
      );
    } catch (error) {
      if (isAuthError(error)) {
        expireSession();
        return;
      }
      reportAdminError(error);
    } finally {
      setOrderPdfBusy("");
    }
  };

  const downloadOrdersRegistryPdf = async () => {
    if (ordersPdfLoading) return;
    setOrdersPdfLoading(true);
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      const deletedFlag = showDeletedOrders ? "?includeDeleted=1" : "";
      await downloadAdminPdf(`/api/admin/orders/pdf${deletedFlag}`, `ns-capital-orders-${stamp}.pdf`);
    } catch (error) {
      if (isAuthError(error)) {
        expireSession();
        return;
      }
      reportAdminError(error);
    } finally {
      setOrdersPdfLoading(false);
    }
  };

  const downloadCatalogPdf = async () => {
    if (pdfLoading) return;
    setPdfLoading(true);
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      await downloadAdminPdf("/api/admin/products/pdf?includeHidden=1", `ns-capital-catalog-${stamp}.pdf`);
    } catch (error) {
      if (isAuthError(error)) {
        expireSession();
        return;
      }
      reportAdminError(error);
    } finally {
      setPdfLoading(false);
    }
  };

  const exportCrm = async () => {
    try {
      const token = getToken();
      const res = await fetch("/api/admin/export", {
        headers: token ? { "x-admin-token": token } : {},
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Не удалось экспортировать");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ns-capital-crm-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      reportAdminError(error);
    }
  };

  const adminTitle =
    tab === "orders"
      ? "Учёт заказов"
      : tab === "leads"
        ? "Заявки из чата"
        : tab === "clients"
          ? "Клиенты"
          : tab === "requisites"
            ? "Реквизиты продавца"
            : "Товары на лендинге";
  const adminLede =
    tab === "orders"
      ? "Имя, телефон и состав заказа сохраняются при переходе клиента в WhatsApp."
      : tab === "leads"
        ? "Заявки, которые ИИ-консультант сохранил из диалога. Это ещё не заказ из магазина."
        : tab === "clients"
          ? "История покупок по номеру телефона."
          : tab === "requisites"
            ? "Эти данные печатаются в налоговой счёт-фактуре. Банковские реквизиты нужны для оплаты."
            : "Добавляйте, редактируйте и удаляйте товары.";

  const openClientCard = (phoneDigits) => {
    setClientsQuery("");
    setSelectedClientPhone(phoneDigits);
    setClientEditPhone("");
    setClientEditMsg("");
    pendingClientReveal.current = true;
  };

  const startClientEdit = (client) => {
    const phoneDigits = String(client.phone || "").replace(/\D/g, "");
    setSelectedClientPhone(phoneDigits);
    setClientEditPhone(phoneDigits);
    setClientEditMsg("");
    pendingClientReveal.current = true;
    setClientEditForm({
      name: client.name || "",
      phone: formatPhoneDisplay(client.phone),
      bin: client.bin || "",
      address: client.address || "",
    });
  };

  const saveClientEdit = async (event) => {
    event.preventDefault();
    if (!clientEditPhone || clientSaving) return;
    setClientSaving(true);
    setClientEditMsg("");
    try {
      const saved = await api(`/api/admin/clients/${encodeURIComponent(clientEditPhone)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: clientEditForm.name,
          phone: clientEditForm.phone,
          bin: clientEditForm.bin,
          address: clientEditForm.address,
        }),
      });
      const nextPhone = String(saved.phone || "").replace(/\D/g, "");
      setClientEditPhone("");
      setSelectedClientPhone(nextPhone);
      setClientDetail(saved);
      await refreshCrmViews();
    } catch (error) {
      if (isAuthError(error)) {
        expireSession();
        return;
      }
      setClientEditMsg(error.message);
    } finally {
      setClientSaving(false);
    }
  };

  const setCompanyField = (key, value) => {
    setCompanyForm((current) => ({ ...current, [key]: value }));
  };

  const handleCompanySubmit = async (event) => {
    event.preventDefault();
    if (companySaving) return;
    setCompanySaving(true);
    setCompanyMsg({ text: "", kind: "" });
    try {
      const saved = await api("/api/admin/company", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(companyForm),
      });
      setCompanyForm({
        ...emptyCompanyForm,
        ...saved,
        vatPayer: Boolean(saved.vatPayer),
        taxComplete: Boolean(saved.taxComplete),
        bankComplete: Boolean(saved.bankComplete),
        invoiceReady: Boolean(saved.invoiceReady),
      });
      setCompanyMsg({ text: "Реквизиты сохранены и будут печататься в счёт-фактуре.", kind: "ok" });
    } catch (error) {
      if (isAuthError(error)) {
        expireSession();
        return;
      }
      setCompanyMsg({ text: error.message, kind: "error" });
    } finally {
      setCompanySaving(false);
    }
  };

  const sumDisplay = formatPrice(parseNumber(form.price) * parseNumber(form.quantity), form.currency);

  return (
    <>
      <header className="site-header is-scrolled">
        <Link className="logo" to="/">
          NS Capital
        </Link>
        <nav className="nav" aria-label="Навигация админки">
          <Link to="/#shop">К магазину</Link>
          <Link to="/" className="nav-cta">
            На лендинг
          </Link>
          <button className={`btn btn-beige ${loggedIn ? "" : "hidden"}`} type="button" onClick={handleLogout}>
            Выйти
          </button>
        </nav>
        {logoutMsg ? <p className="admin-msg error">{logoutMsg}</p> : null}
      </header>

      <main className="admin-page">
        <section className={`admin-login ${loggedIn ? "hidden" : ""}`}>
          <p className="eyebrow">Админка</p>
          <h1>Управление товарами</h1>
          <p className="section-lede">Добавленные товары появятся в блоке «Магазин» на лендинге.</p>
          <form className="admin-form" onSubmit={handleLogin}>
            <label>
              <span>Пароль</span>
              <div className="password-field">
                <input
                  type={showPassword ? "text" : "password"}
                  id="password"
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <button
                  type="button"
                  className="password-toggle"
                  aria-label={showPassword ? "Скрыть пароль" : "Показать пароль"}
                  title={showPassword ? "Скрыть пароль" : "Показать пароль"}
                  onClick={() => setShowPassword((value) => !value)}
                >
                  <svg className={`eye-open ${showPassword ? "hidden" : ""}`} viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      d="M12 5c-5 0-9.3 3.1-11 7 1.7 3.9 6 7 11 7s9.3-3.1 11-7c-1.7-3.9-6-7-11-7zm0 11a4 4 0 1 1 0-8 4 4 0 0 1 0 8z"
                      fill="currentColor"
                    />
                  </svg>
                  <svg className={`eye-closed ${showPassword ? "" : "hidden"}`} viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      d="M2 4.3 3.3 3l18 18-1.3 1.3-3.3-3.3A12.5 12.5 0 0 1 12 19c-5 0-9.3-3.1-11-7a13.7 13.7 0 0 1 4.7-5.4L2 4.3zm8.1 8.1a2 2 0 0 0 2.5 2.5l-2.5-2.5zM12 7c5 0 9.3 3.1 11 7a13.5 13.5 0 0 1-3.7 4.5l-2.1-2.1A4 4 0 0 0 10.6 9.8L8.4 7.6C9.5 7.2 10.7 7 12 7z"
                      fill="currentColor"
                    />
                  </svg>
                </button>
              </div>
            </label>
            <button className="btn btn-beige" type="submit">
              Войти
            </button>
            <p className={`admin-msg ${loginMsg.kind}`}>{loginMsg.text}</p>
            <p className="admin-hint">Пароль задаётся в файле .env через ADMIN_PASSWORD. После 8 неверных попыток вход временно блокируется.</p>
          </form>
        </section>

        <section className={`admin-panel ${loggedIn ? "" : "hidden"}`}>
          <p className="eyebrow">Админка</p>
          <h1 id="adminTitle">{adminTitle}</h1>
          <p className="section-lede" id="adminLede">
            {adminLede}
          </p>

          <div className="admin-tabs" role="tablist" aria-label="Разделы админки">
            {[
              ["products", "Товары", products.length],
              ["orders", "Заказы", activeOrdersCount],
              ["leads", "Заявки из чата", newChatLeadsCount],
              ["clients", "Клиенты", clients.length],
              ["requisites", "Реквизиты", null],
            ].map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                className={`admin-tab ${tab === id ? "is-active" : ""}`}
                role="tab"
                aria-selected={tab === id}
                onClick={async () => {
                  setTab(id);
                  try {
                    if (id === "orders") {
                      await Promise.all([loadAdminOrders(), loadAdminCompany()]);
                    }
                    if (id === "leads") await loadAdminChatLeads();
                    if (id === "clients") await loadAdminClients();
                    if (id === "requisites") await loadAdminCompany();
                  } catch (error) {
                    if (isAuthError(error)) {
                      expireSession();
                      return;
                    }
                    reportAdminError(error);
                  }
                }}
              >
                {label}
                {count != null ? <span className="admin-tab-count">{count}</span> : null}
              </button>
            ))}
          </div>

          <div className={`admin-tab-panel ${tab === "products" ? "" : "hidden"}`}>
            <form className="admin-form admin-form-grid" onSubmit={handleProductSubmit}>
              <input type="hidden" value={form.id} readOnly />
              <h2 className="full">{form.id ? "Редактирование товара" : "Новый товар"}</h2>
              <label className="full">
                <span>Название</span>
                <input
                  type="text"
                  required
                  value={form.name}
                  onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                />
              </label>
              <label>
                <span>Цена</span>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9\s]+"
                  placeholder="например: 50 000"
                  required
                  value={form.price}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, price: formatNumberInput(event.target.value) }))
                  }
                />
              </label>
              <label>
                <span>Валюта</span>
                <select
                  required
                  value={form.currency}
                  onChange={(event) => setForm((current) => ({ ...current, currency: event.target.value }))}
                >
                  <option value="KZT">Тенге (₸)</option>
                  <option value="RUB">Рубль (₽)</option>
                  <option value="USD">Доллар ($)</option>
                </select>
              </label>
              <label>
                <span>Остаток (шт.)</span>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9\s]+"
                  placeholder="например: 10"
                  required
                  value={form.quantity}
                  onChange={(event) =>
                    setForm((current) => ({ ...current, quantity: formatNumberInput(event.target.value) }))
                  }
                />
              </label>
              <label>
                <span>Сумма</span>
                <input type="text" id="sumDisplay" value={sumDisplay} readOnly tabIndex={-1} />
              </label>
              <label className="full">
                <span>Описание</span>
                <textarea
                  rows={4}
                  value={form.description}
                  onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                />
              </label>
              <label className={`full admin-visible-toggle ${form.id ? "" : "hidden"}`}>
                <span>Показывать на сайте</span>
                <input
                  type="checkbox"
                  checked={form.visible !== false}
                  onChange={(event) => setForm((current) => ({ ...current, visible: event.target.checked }))}
                />
              </label>
              <label className="full">
                <span>Фото (JPG, PNG, WEBP, GIF)</span>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif"
                  onChange={(event) => setImageFile(event.target.files?.[0] || null)}
                />
              </label>
              <div className="full admin-actions">
                <button className="btn btn-beige" type="submit">
                  Сохранить
                </button>
                <button
                  className={`btn btn-ghost-dark ${form.id ? "" : "hidden"}`}
                  type="button"
                  onClick={resetForm}
                >
                  Отмена
                </button>
              </div>
              <p className={`admin-msg full ${formMsg.kind}`}>{formMsg.text}</p>
            </form>

            <div className="admin-list-wrap">
              <div className="admin-list-head">
                <h2>Список товаров</h2>
                <button
                  type="button"
                  className="btn btn-ghost-dark"
                  onClick={downloadCatalogPdf}
                  disabled={pdfLoading}
                >
                  {pdfLoading ? "Готовим PDF…" : "PDF каталога"}
                </button>
              </div>
              <div className="admin-list">
                {products.map((product) => {
                  const imageSrc = safeImageSrc(product.image);
                  const sum = productSum(product);
                  return (
                    <article className="admin-item" key={product.id}>
                      {imageSrc ? <img src={imageSrc} alt="" /> : <div className="product-thumb">Нет фото</div>}
                      <div>
                        <h3>
                          {product.name}
                          {product.isBundle ? " · комплект" : ""}
                          {product.visible === false ? " · скрыт" : ""}
                        </h3>
                        <p>
                          {formatPrice(product.price, product.currency)} · Остаток: {product.quantity ?? 0}
                        </p>
                        <p className="admin-item-sum">Сумма: {formatPrice(sum, product.currency)}</p>
                        <p>{product.description || ""}</p>
                      </div>
                      <div className="admin-actions">
                        <button
                          className="btn btn-ghost-dark"
                          type="button"
                          onClick={() => {
                            setForm({
                              id: product.id,
                              name: product.name,
                              price: formatNumberInput(product.price),
                              currency: product.currency || "KZT",
                              quantity: formatNumberInput(product.quantity ?? 0),
                              description: product.description || "",
                              visible: product.visible !== false,
                              updatedAt: product.updatedAt || product.createdAt || 0,
                            });
                            setImageFile(null);
                            window.scrollTo({ top: 0, behavior: "smooth" });
                          }}
                        >
                          Изменить
                        </button>
                        <button
                          className="btn btn-danger"
                          type="button"
                          onClick={async () => {
                            if (!confirm("Удалить этот товар?")) return;
                            try {
                              await api(`/api/admin/products/${product.id}`, { method: "DELETE" });
                              await loadAdminProducts();
                            } catch (error) {
                              reportAdminError(error);
                            }
                          }}
                        >
                          Удалить
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
              <p className={`admin-empty ${products.length ? "hidden" : ""}`}>Товаров пока нет. Добавьте первый.</p>
              <div className={`admin-sum ${products.length ? "" : "hidden"}`}>
                {products.length ? (
                  <>
                    <div className="admin-sum-label">Итого</div>
                    {Object.entries(productTotals).map(([currency, sum]) => (
                      <div key={currency}>
                        Сумма ({currencySymbol(currency)}): <strong>{formatPrice(sum, currency)}</strong>
                      </div>
                    ))}
                  </>
                ) : null}
              </div>
            </div>
          </div>

          <div className={`admin-tab-panel ${tab === "orders" ? "" : "hidden"}`}>
            <div className="admin-orders-head">
              <h2>Входящие заказы</h2>
              <div className="admin-toolbar">
                <button
                  type="button"
                  className="btn btn-ghost-dark"
                  onClick={async () => {
                    try {
                      await loadAdminOrders();
                    } catch (error) {
                      reportAdminError(error);
                    }
                  }}
                >
                  Обновить
                </button>
                <button
                  type="button"
                  className="btn btn-ghost-dark"
                  onClick={async () => {
                    if (!("Notification" in window)) {
                      alert("Этот браузер не поддерживает уведомления.");
                      return;
                    }
                    try {
                      const permission = await Notification.requestPermission();
                      if (permission === "granted") {
                        setBrowserNotifyLabel("Уведомления включены");
                        new Notification("NS Capital", { body: "Уведомления о заказах включены" });
                      } else {
                        alert("Разрешите уведомления в настройках браузера.");
                      }
                    } catch (error) {
                      alert(error.message || "Не удалось включить уведомления");
                    }
                  }}
                >
                  {browserNotifyLabel}
                </button>
                <button type="button" className="btn btn-ghost-dark" onClick={exportCrm}>
                  Экспорт CRM
                </button>
                <button
                  type="button"
                  className="btn btn-ghost-dark"
                  onClick={downloadOrdersRegistryPdf}
                  disabled={ordersPdfLoading}
                >
                  {ordersPdfLoading ? "Готовим PDF…" : "PDF реестра"}
                </button>
                <button
                  type="button"
                  className={`btn btn-ghost-dark ${showDeletedOrders ? "is-active-tool" : ""}`}
                  onClick={() => setShowDeletedOrders((value) => !value)}
                >
                  {showDeletedOrders ? "К активным" : "Корзина"}
                </button>
              </div>
            </div>
            <p className="section-lede">Заказы сохраняются автоматически. Удаление сначала в корзину и возвращает остатки.</p>
            <p className={`admin-notify-status ${notifyStatus.warn ? "is-warn" : ""}`}>{notifyStatus.text}</p>
            {!companyForm.invoiceReady ? (
              <p className="admin-requisites-note is-warn">{invoiceRequisitesHint(companyForm)}</p>
            ) : null}
            <label className="admin-search">
              <span className="visually-hidden">Поиск заказов</span>
              <input
                type="search"
                placeholder="Поиск по имени, телефону или товару"
                value={ordersQuery}
                onChange={(event) => setOrdersQuery(event.target.value)}
              />
            </label>
            <div className="admin-orders-grid">
              {filteredOrders.map((order) => {
                const isDone = order.status === "done";
                const isDeleted = Boolean(order.deletedAt);
                const phoneDigits = String(order.customerPhone || "").replace(/\D/g, "");
                return (
                  <article className={`admin-order ${isDeleted ? "is-deleted" : ""}`} key={order.id}>
                    <div className="admin-order-top">
                      <div className="admin-order-meta">
                        <h3>{order.customerName || "Без имени"}</h3>
                        <p className="admin-order-phone">{formatPhone(order.customerPhone)}</p>
                        <p>
                          {formatDate(order.createdAt)} · {order.source === "product" ? "Быстрый заказ" : "Корзина"}
                        </p>
                      </div>
                      <span className={`admin-order-status ${isDeleted ? "is-deleted" : isDone ? "is-done" : ""}`}>
                        {isDeleted ? "В корзине" : isDone ? "Обработан" : "Новый"}
                      </span>
                    </div>
                    <ul className="admin-order-items">
                      {(order.items || []).map((item, index) => {
                        const currency = item.currency || "KZT";
                        const lineSum =
                          item.lineSum != null
                            ? item.lineSum
                            : (Number(item.price) || 0) * (Number(item.qty) || 0);
                        return (
                          <li key={`${order.id}-${item.id}-${index}`}>
                            {item.name} × {item.qty} — {formatPrice(lineSum, currency)}
                          </li>
                        );
                      })}
                    </ul>
                    <div className="admin-order-totals">{formatTotals(order.totals)}</div>
                    <div className="admin-actions">
                      <button
                        className="btn btn-ghost-dark"
                        type="button"
                        disabled={Boolean(orderPdfBusy)}
                        onClick={() => downloadOrderPdf(order, "order")}
                      >
                        {orderPdfBusy === `${order.id}:order` ? "Готовим PDF…" : "PDF заказа"}
                      </button>
                      <button
                        className="btn btn-ghost-dark"
                        type="button"
                        disabled={Boolean(orderPdfBusy) || !companyForm.invoiceReady}
                        title={companyForm.invoiceReady ? "Скачать счёт-фактуру" : invoiceRequisitesHint(companyForm)}
                        onClick={() => downloadOrderPdf(order, "invoice")}
                      >
                        {orderPdfBusy === `${order.id}:invoice` ? "Готовим PDF…" : "Счёт-фактура PDF"}
                      </button>
                      {isDeleted ? (
                        <>
                          <button
                            className="btn btn-ghost-dark"
                            type="button"
                            onClick={async () => {
                              try {
                                await api(`/api/admin/orders/${order.id}`, {
                                  method: "PATCH",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ restore: true }),
                                });
                                await refreshCrmViews();
                              } catch (error) {
                                reportAdminError(error);
                              }
                            }}
                          >
                            Восстановить
                          </button>
                          <button
                            className="btn btn-danger"
                            type="button"
                            onClick={async () => {
                              if (!confirm("Удалить заказ навсегда? Это нельзя отменить.")) return;
                              try {
                                await api(`/api/admin/orders/${order.id}?hard=1`, { method: "DELETE" });
                                await refreshCrmViews();
                              } catch (error) {
                                reportAdminError(error);
                              }
                            }}
                          >
                            Удалить навсегда
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            className="btn btn-ghost-dark"
                            type="button"
                            onClick={async () => {
                              try {
                                await api(`/api/admin/orders/${order.id}`, {
                                  method: "PATCH",
                                  headers: { "Content-Type": "application/json" },
                                  body: JSON.stringify({ status: isDone ? "new" : "done" }),
                                });
                                await refreshCrmViews();
                              } catch (error) {
                                reportAdminError(error);
                              }
                            }}
                          >
                            {isDone ? "Вернуть в новые" : "Отметить обработанным"}
                          </button>
                          <a
                            className="btn btn-ghost-dark"
                            href={`https://wa.me/${phoneDigits}`}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            WhatsApp
                          </a>
                          <button
                            className="btn btn-ghost-dark"
                            type="button"
                            onClick={async () => {
                              openClientCard(phoneDigits);
                              setTab("clients");
                              try {
                                await loadAdminClients();
                              } catch (error) {
                                reportAdminError(error);
                              }
                            }}
                          >
                            Карточка клиента
                          </button>
                          <button
                            className="btn btn-danger"
                            type="button"
                            onClick={async () => {
                              if (!confirm("Переместить заказ в корзину? Остатки товаров вернутся.")) return;
                              try {
                                await api(`/api/admin/orders/${order.id}`, { method: "DELETE" });
                                await refreshCrmViews();
                              } catch (error) {
                                reportAdminError(error);
                              }
                            }}
                          >
                            В корзину
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
            <p className={`admin-empty ${filteredOrders.length ? "hidden" : ""}`}>
              {showDeletedOrders
                ? ordersQuery.trim()
                  ? "В корзине ничего не найдено."
                  : "Корзина пуста."
                : ordersQuery.trim()
                  ? "По запросу заказов нет."
                  : "Заказов пока нет."}
            </p>
          </div>

          <div className={`admin-tab-panel ${tab === "leads" ? "" : "hidden"}`}>
            <div className="admin-orders-head">
              <h2>Заявки из ИИ-чата</h2>
              <div className="admin-toolbar">
                <button
                  type="button"
                  className="btn btn-ghost-dark"
                  onClick={async () => {
                    try {
                      await loadAdminChatLeads();
                    } catch (error) {
                      reportAdminError(error);
                    }
                  }}
                >
                  Обновить
                </button>
              </div>
            </div>
            <p className="section-lede">
              Заявки сохраняются автоматически и уходят в те же каналы уведомлений, что и заказы.
            </p>
            <div className="admin-orders-grid">
              {chatLeads.map((lead) => {
                const isDone = lead.status === "done";
                return (
                  <article className="admin-order" key={lead.id}>
                    <div className="admin-order-top">
                      <div className="admin-order-meta">
                        <h3>{lead.name || "Без имени"}</h3>
                        <p className="admin-order-phone">{lead.phone ? formatPhone(lead.phone) : "Телефон не указан"}</p>
                        <p>{formatDate(lead.createdAt)}</p>
                      </div>
                      <span className={`admin-order-status ${isDone ? "is-done" : ""}`}>
                        {isDone ? "Обработана" : "Новая"}
                      </span>
                    </div>
                    <p>{lead.interest}</p>
                    {lead.userMessage ? <p className="section-lede">{lead.userMessage}</p> : null}
                    <div className="admin-actions">
                      <button
                        className="btn btn-ghost-dark"
                        type="button"
                        onClick={async () => {
                          try {
                            await api(`/api/admin/chat-leads/${lead.id}`, {
                              method: "PATCH",
                              headers: { "Content-Type": "application/json" },
                              body: JSON.stringify({ status: isDone ? "new" : "done" }),
                            });
                            await loadAdminChatLeads();
                          } catch (error) {
                            reportAdminError(error);
                          }
                        }}
                      >
                        {isDone ? "Вернуть в новые" : "Отметить обработанной"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
            <p className={`admin-empty ${chatLeads.length ? "hidden" : ""}`}>Заявок из чата пока нет.</p>
          </div>

          <div className={`admin-tab-panel ${tab === "clients" ? "" : "hidden"}`}>
            <div className="admin-orders-head">
              <h2>Клиенты</h2>
              <div className="admin-toolbar">
                <button
                  type="button"
                  className="btn btn-ghost-dark"
                  onClick={async () => {
                    try {
                      await loadAdminClients();
                    } catch (error) {
                      reportAdminError(error);
                    }
                  }}
                >
                  Обновить
                </button>
              </div>
            </div>
            <p className="section-lede">Карточки клиентов хранятся в базе и связаны с заказами по телефону.</p>
            <label className="admin-search">
              <span className="visually-hidden">Поиск клиентов</span>
              <input
                type="search"
                placeholder="Поиск по имени или телефону"
                value={clientsQuery}
                onChange={(event) => setClientsQuery(event.target.value)}
              />
            </label>
            <div className="admin-clients-grid">
              {filteredClients.map((client) => {
                const phoneDigits = String(client.phone || "").replace(/\D/g, "");
                const isOpen = samePhone(selectedClientPhone, phoneDigits);
                const isEditing = samePhone(clientEditPhone, phoneDigits);
                return (
                  <article
                    className={`admin-client ${isOpen ? "is-selected" : ""} ${isOpen || isEditing ? "is-open" : ""}`}
                    key={client.phone}
                  >
                    <div className="admin-order-top">
                      <div className="admin-order-meta">
                        <h3>{client.name || "Без имени"}</h3>
                        <p className="admin-order-phone">{formatPhone(client.phone)}</p>
                        <p>
                          Заказов: {client.ordersCount} · Последний: {formatDate(client.lastOrderAt)}
                        </p>
                      </div>
                      <span className="admin-order-status">{client.activeCount} новых</span>
                    </div>
                    <div className="admin-order-totals">{formatTotals(client.totals)}</div>
                    {isEditing ? (
                      <form className="admin-form admin-client-edit" onSubmit={saveClientEdit}>
                        <label>
                          <span>Имя</span>
                          <input
                            type="text"
                            value={clientEditForm.name}
                            onChange={(event) =>
                              setClientEditForm((current) => ({ ...current, name: event.target.value }))
                            }
                          />
                        </label>
                        <label>
                          <span>Телефон</span>
                          <input
                            type="tel"
                            value={clientEditForm.phone}
                            onChange={(event) =>
                              setClientEditForm((current) => ({
                                ...current,
                                phone: formatPhoneDisplay(event.target.value),
                              }))
                            }
                          />
                        </label>
                        <label>
                          <span>БИН / ИИН</span>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={clientEditForm.bin}
                            onChange={(event) =>
                              setClientEditForm((current) => ({ ...current, bin: event.target.value }))
                            }
                          />
                        </label>
                        <label>
                          <span>Адрес</span>
                          <input
                            type="text"
                            value={clientEditForm.address}
                            onChange={(event) =>
                              setClientEditForm((current) => ({ ...current, address: event.target.value }))
                            }
                          />
                        </label>
                        <div className="admin-actions">
                          <button className="btn btn-beige" type="submit" disabled={clientSaving}>
                            {clientSaving ? "Сохраняем…" : "Сохранить"}
                          </button>
                          <button
                            className="btn btn-ghost-dark"
                            type="button"
                            onClick={() => {
                              setClientEditPhone("");
                              setClientEditMsg("");
                            }}
                          >
                            Отмена
                          </button>
                        </div>
                        {clientEditMsg ? <p className="admin-msg error">{clientEditMsg}</p> : null}
                      </form>
                    ) : null}
                    {isOpen && !isEditing ? (
                      <div className="admin-client-detail">
                        {clientDetailError ? <p className="admin-msg error">{clientDetailError}</p> : null}
                        {clientDetail && samePhone(clientDetail.phone, phoneDigits) ? (
                          <>
                            <p>
                              Всего заказов: {clientDetail.ordersCount} · Сумма: {formatTotals(clientDetail.totals)}
                            </p>
                            {clientDetail.bin ? <p>БИН / ИИН: {clientDetail.bin}</p> : null}
                            {clientDetail.address ? <p>Адрес: {clientDetail.address}</p> : null}
                            <ul className="admin-client-orders">
                              {(clientDetail.orders || []).length ? (
                                clientDetail.orders.map((order) => (
                                  <li key={order.id}>
                                    <strong>{formatDate(order.createdAt)}</strong>
                                    {" · "}
                                    {order.status === "done" ? "обработан" : "новый"}
                                    {" · "}
                                    {formatTotals(order.totals)}
                                    <div>
                                      {(order.items || []).map((item) => `${item.name} × ${item.qty}`).join(", ")}
                                    </div>
                                  </li>
                                ))
                              ) : (
                                <li>Заказов нет</li>
                              )}
                            </ul>
                          </>
                        ) : !clientDetailError ? (
                          <p>Загрузка карточки…</p>
                        ) : null}
                      </div>
                    ) : null}
                    <div className="admin-actions">
                      <button
                        className="btn btn-beige"
                        type="button"
                        onClick={() => {
                          if (isOpen && !isEditing) {
                            setSelectedClientPhone("");
                            pendingClientReveal.current = false;
                            return;
                          }
                          openClientCard(phoneDigits);
                        }}
                      >
                        {isOpen && !isEditing ? "Скрыть" : "Открыть"}
                      </button>
                      <button
                        className="btn btn-ghost-dark"
                        type="button"
                        onClick={() => startClientEdit(client)}
                      >
                        Внести изменения
                      </button>
                      <a
                        className="btn btn-ghost-dark"
                        href={`https://wa.me/${phoneDigits}`}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        WhatsApp
                      </a>
                    </div>
                  </article>
                );
              })}
            </div>
            <p className={`admin-empty ${filteredClients.length ? "hidden" : ""}`}>
              {clientsQuery.trim() ? "По запросу клиентов нет." : "Клиентов пока нет."}
            </p>
          </div>

          <div className={`admin-tab-panel ${tab === "requisites" ? "" : "hidden"}`}>
            <form className="admin-form admin-form-grid" onSubmit={handleCompanySubmit}>
              <h2 className="full">Банк для оплаты</h2>
              <p className={`admin-requisites-note full ${companyForm.invoiceReady ? "" : "is-warn"}`}>
                {companyForm.invoiceReady
                  ? "Реквизиты заполнены: налоговые и банковские данные попадут в счёт-фактуру."
                  : invoiceRequisitesHint(companyForm)}
              </p>
              <p className={`admin-requisites-note full ${companyForm.taxComplete ? "" : "is-warn"}`}>
                {companyForm.taxComplete
                  ? "Налоговые реквизиты заполнены."
                  : "Заполните юридическое наименование, БИН, адрес, ставку НДС и подписанта."}
              </p>
              <p className={`admin-requisites-note full ${companyForm.bankComplete ? "" : "is-warn"}`}>
                {companyForm.bankComplete
                  ? "Банковские реквизиты заполнены и попадут в счёт-фактуру."
                  : "Вбейте ИИК, БИК и банк — без них счёт-фактура неполная для оплаты."}
              </p>
              <label>
                <span>ИИК (IBAN)</span>
                <input
                  type="text"
                  inputMode="text"
                  autoComplete="off"
                  placeholder="KZ00 0000 0000 0000 0000"
                  value={companyForm.iban}
                  onChange={(event) => setCompanyField("iban", event.target.value)}
                />
              </label>
              <label>
                <span>БИК</span>
                <input
                  type="text"
                  autoComplete="off"
                  placeholder="CASPKZKA"
                  value={companyForm.bik}
                  onChange={(event) => setCompanyField("bik", event.target.value)}
                />
              </label>
              <label className="full">
                <span>Банк</span>
                <input
                  type="text"
                  value={companyForm.bankName}
                  onChange={(event) => setCompanyField("bankName", event.target.value)}
                />
              </label>
              <label>
                <span>КБе</span>
                <input
                  type="text"
                  value={companyForm.kbe}
                  onChange={(event) => setCompanyField("kbe", event.target.value)}
                />
              </label>

              <h2 className="full">Юридические реквизиты</h2>
              <label className="full">
                <span>Краткое наименование</span>
                <input
                  type="text"
                  value={companyForm.legalName}
                  onChange={(event) => setCompanyField("legalName", event.target.value)}
                />
              </label>
              <label className="full">
                <span>Полное наименование</span>
                <input
                  type="text"
                  value={companyForm.legalNameFull}
                  onChange={(event) => setCompanyField("legalNameFull", event.target.value)}
                />
              </label>
              <label>
                <span>БИН</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={companyForm.bin}
                  onChange={(event) => setCompanyField("bin", event.target.value)}
                />
              </label>
              <label>
                <span>Дата регистрации</span>
                <input
                  type="text"
                  placeholder="дд.мм.гггг"
                  value={companyForm.registeredAt}
                  onChange={(event) => setCompanyField("registeredAt", event.target.value)}
                />
              </label>
              <label className="full">
                <span>Юридический адрес</span>
                <input
                  type="text"
                  value={companyForm.address}
                  onChange={(event) => setCompanyField("address", event.target.value)}
                />
              </label>
              <label>
                <span>КАТО</span>
                <input
                  type="text"
                  value={companyForm.kato}
                  onChange={(event) => setCompanyField("kato", event.target.value)}
                />
              </label>
              <label>
                <span>ОКЭД</span>
                <input
                  type="text"
                  value={companyForm.oked}
                  onChange={(event) => setCompanyField("oked", event.target.value)}
                />
              </label>
              <label className="admin-form-check">
                <input
                  type="checkbox"
                  checked={Boolean(companyForm.vatPayer)}
                  onChange={(event) => setCompanyField("vatPayer", event.target.checked)}
                />
                <span>Плательщик НДС</span>
              </label>
              <label>
                <span>Ставка НДС</span>
                <input
                  type="text"
                  placeholder="без НДС"
                  value={companyForm.vatRate}
                  onChange={(event) => setCompanyField("vatRate", event.target.value)}
                />
              </label>
              <label className="full">
                <span>Свидетельство НДС</span>
                <input
                  type="text"
                  value={companyForm.vatCertificate}
                  onChange={(event) => setCompanyField("vatCertificate", event.target.value)}
                />
              </label>
              <label>
                <span>Должность подписанта</span>
                <input
                  type="text"
                  value={companyForm.signerTitle}
                  onChange={(event) => setCompanyField("signerTitle", event.target.value)}
                />
              </label>
              <label>
                <span>ФИО подписанта</span>
                <input
                  type="text"
                  value={companyForm.signer}
                  onChange={(event) => setCompanyField("signer", event.target.value)}
                />
              </label>

              <h2 className="full">Контакты в документах</h2>
              <label>
                <span>Название магазина</span>
                <input
                  type="text"
                  value={companyForm.name}
                  onChange={(event) => setCompanyField("name", event.target.value)}
                />
              </label>
              <label>
                <span>Телефон</span>
                <input
                  type="text"
                  value={companyForm.phone}
                  onChange={(event) => setCompanyField("phone", event.target.value)}
                />
              </label>
              <label>
                <span>Email</span>
                <input
                  type="email"
                  value={companyForm.email}
                  onChange={(event) => setCompanyField("email", event.target.value)}
                />
              </label>
              <label>
                <span>Регион</span>
                <input
                  type="text"
                  value={companyForm.region}
                  onChange={(event) => setCompanyField("region", event.target.value)}
                />
              </label>

              <div className="admin-actions full">
                <button className="btn btn-beige" type="submit" disabled={companySaving}>
                  {companySaving ? "Сохраняем…" : "Сохранить реквизиты"}
                </button>
              </div>
              <p className={`admin-msg full ${companyMsg.kind}`}>{companyMsg.text}</p>
            </form>
          </div>
        </section>
      </main>

      <div className={`admin-toast ${toast ? "" : "hidden"}`} role="status" aria-live="polite" hidden={!toast}>
        {toast ? (
          <>
            <strong>Новый заказ</strong>
            <span>
              {toast.name} · {toast.phone}
              {toast.more}
            </span>
            <button
              type="button"
              className="btn btn-beige"
              onClick={async () => {
                hideToast();
                blinkDocumentTitle(0);
                setTab("orders");
                try {
                  await loadAdminOrders();
                } catch (error) {
                  reportAdminError(error);
                }
              }}
            >
              Открыть заказы
            </button>
          </>
        ) : null}
      </div>
    </>
  );
}
