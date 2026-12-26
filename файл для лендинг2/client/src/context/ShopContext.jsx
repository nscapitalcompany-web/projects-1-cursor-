import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  buildWhatsAppOrderMessage,
  buildWhatsAppUrl,
  isBundleProduct,
  isValidKzPhone,
  normalizePhoneInput,
  stockOf,
} from "../lib/format.js";
import { getProductMeta } from "../lib/productMeta.js";
import { readCart, writeCart as persistCart } from "../lib/storage.js";

const ShopContext = createContext(null);

function syncCartWithCatalog(cart, products) {
  const source = Array.isArray(cart) ? cart : [];
  if (!products.length) return { cart: source, changed: source !== cart };
  const byId = new Map(products.map((product) => [product.id, product]));
  let changed = source !== cart;
  const next = [];

  for (const item of source) {
    const product = byId.get(item.id);
    if (!product) {
      changed = true;
      continue;
    }
    const stock = stockOf(product);
    if (stock <= 0) {
      changed = true;
      continue;
    }
    const qty = Math.min(Math.max(1, Number(item.qty) || 1), stock);
    const currency = product.currency || "KZT";
    if (
      item.name !== product.name ||
      Number(item.price) !== Number(product.price) ||
      item.currency !== currency ||
      Number(item.qty) !== qty
    ) {
      changed = true;
    }
    next.push({
      id: product.id,
      name: product.name,
      price: product.price,
      currency,
      qty,
    });
  }

  if (changed || next.length !== source.length) {
    return { cart: next, changed: true };
  }
  return { cart: source, changed: false };
}

export function ShopProvider({ children }) {
  const [products, setProducts] = useState([]);
  const [shopError, setShopError] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [cart, setCart] = useState(() => readCart());
  const [cartOpen, setCartOpen] = useState(false);
  const [previewProductId, setPreviewProductId] = useState(null);
  const [pendingOrder, setPendingOrder] = useState(null);
  const [contactsOpen, setContactsOpen] = useState(false);
  const [orderMessage, setOrderMessage] = useState("");
  const [orderSubmitting, setOrderSubmitting] = useState(false);
  const cartRef = useRef(cart);
  const productsRef = useRef(products);
  const orderSubmittingRef = useRef(false);

  cartRef.current = cart;
  productsRef.current = products;

  const persist = useCallback((next) => {
    const safe = Array.isArray(next) ? next : [];
    cartRef.current = safe;
    setCart(safe);
    persistCart(safe);
  }, []);

  const loadProducts = useCallback(async () => {
    try {
      const res = await fetch("/api/products");
      if (!res.ok) throw new Error("fail");
      const data = await res.json();
      if (!Array.isArray(data)) throw new Error("fail");
      setProducts(data);
      setShopError("");
      setCart((current) => {
        const synced = syncCartWithCatalog(current, data);
        if (synced.changed) persistCart(synced.cart);
        cartRef.current = synced.cart;
        return synced.cart;
      });
    } catch {
      if (productsRef.current.length) return;
      setProducts([]);
      setShopError("Чтобы магазин работал, запустите сайт через «Запустить сайт.bat».");
    }
  }, []);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  useEffect(() => {
    const refreshStock = () => {
      if (document.visibilityState === "visible") loadProducts();
    };
    window.addEventListener("focus", refreshStock);
    document.addEventListener("visibilitychange", refreshStock);
    const timer = setInterval(refreshStock, 10000);
    return () => {
      window.removeEventListener("focus", refreshStock);
      document.removeEventListener("visibilitychange", refreshStock);
      clearInterval(timer);
    };
  }, [loadProducts]);

  const findProduct = useCallback(
    (productId) => products.find((item) => item.id === productId),
    [products]
  );

  const catalogProducts = useMemo(
    () => products.filter((product) => !isBundleProduct(product)),
    [products]
  );

  const bundleProduct = useMemo(
    () => products.find((product) => isBundleProduct(product)) || null,
    [products]
  );

  const previewProduct = previewProductId ? findProduct(previewProductId) : null;

  const modalOpen = Boolean(pendingOrder || previewProduct || contactsOpen);

  useEffect(() => {
    document.body.classList.toggle("order-modal-open", modalOpen);
    return () => document.body.classList.remove("order-modal-open");
  }, [modalOpen]);

  const addToCart = useCallback(
    (product) => {
      if (!product) return false;
      const stock = stockOf(product);
      if (stock <= 0) return false;
      const currency = product.currency || "KZT";
      const currentCart = Array.isArray(cartRef.current) ? cartRef.current : [];
      const next = currentCart.map((item) => ({ ...item }));
      const existing = next.find((item) => item.id === product.id);
      if (existing) {
        if (existing.qty >= stock) return false;
        existing.qty += 1;
        existing.name = product.name;
        existing.price = product.price;
        existing.currency = currency;
      } else {
        next.push({
          id: product.id,
          name: product.name,
          price: product.price,
          currency,
          qty: 1,
        });
      }
      persist(next);
      setCartOpen(true);
      return true;
    },
    [persist]
  );

  const changeProductQty = useCallback(
    (productId, delta) => {
      const product = productsRef.current.find((item) => item.id === productId);
      if (!product) return;
      const currentCart = cartRef.current;
      const existing = currentCart.find((item) => item.id === productId);
      if (!existing) {
        if (delta <= 0) return;
        addToCart(product);
        return;
      }
      const stock = stockOf(product);
      if (delta > 0 && existing.qty >= stock) return;
      let next = currentCart.map((item) => ({ ...item }));
      const current = next.find((item) => item.id === productId);
      current.qty += delta;
      if (current.qty <= 0 || stock <= 0) {
        next = next.filter((item) => item.id !== productId);
      } else if (current.qty > stock) {
        current.qty = stock;
      }
      persist(next);
    },
    [addToCart, persist]
  );

  const changeCartIndexQty = useCallback(
    (index, delta) => {
      const next = cartRef.current.map((item) => ({ ...item }));
      if (!next[index]) return;
      if (delta < 0) {
        next[index].qty -= 1;
        const filtered = next[index].qty <= 0 ? next.filter((_, i) => i !== index) : next;
        persist(filtered);
        return;
      }
      const product = productsRef.current.find((item) => item.id === next[index].id);
      const stock = stockOf(product);
      if (!product || next[index].qty >= stock) return;
      next[index].qty += 1;
      persist(next);
    },
    [persist]
  );

  const openPreview = useCallback((productId) => {
    setPreviewProductId(productId);
  }, []);

  const closePreview = useCallback(() => {
    setPreviewProductId(null);
  }, []);

  const openOrderModal = useCallback((payload) => {
    if (orderSubmittingRef.current) return;
    setPendingOrder({
      ...payload,
      requestId:
        payload.requestId ||
        (typeof crypto !== "undefined" && crypto.randomUUID
          ? crypto.randomUUID()
          : `req-${Date.now()}-${Math.random().toString(16).slice(2)}`),
    });
    setOrderMessage("");
    setOrderSubmitting(false);
  }, []);

  const closeOrderModal = useCallback(() => {
    if (orderSubmittingRef.current) return;
    setPendingOrder(null);
    setOrderMessage("");
    setOrderSubmitting(false);
  }, []);

  const startProductOrder = useCallback(
    (product) => {
      if (!product) return;
      const stock = stockOf(product);
      if (stock <= 0) return;
      const qty = 1;
      setPreviewProductId(null);
      openOrderModal({
        source: "product",
        items: [
          {
            id: product.id,
            name: product.name,
            price: product.price,
            currency: product.currency || "KZT",
            qty,
          },
        ],
      });
    },
    [openOrderModal]
  );

  const checkoutCart = useCallback(() => {
    const current = cartRef.current;
    const synced = syncCartWithCatalog(current, productsRef.current);
    const next = synced.changed ? synced.cart : current;
    if (synced.changed) persist(next);
    if (!next.length) return;
    openOrderModal({
      source: "cart",
      items: next.map((item) => ({
        id: item.id,
        name: item.name,
        price: item.price,
        currency: item.currency || "KZT",
        qty: item.qty,
      })),
    });
  }, [openOrderModal, persist]);

  const submitOrder = useCallback(
    async (customerName, phoneValue) => {
      if (orderSubmittingRef.current) return;
      if (!pendingOrder?.items?.length) {
        setOrderMessage("Нет товаров для заказа");
        return;
      }
      const name = String(customerName || "").trim();
      const customerPhone = normalizePhoneInput(phoneValue);
      setOrderMessage("");
      if (name.length < 2) {
        setOrderMessage("Укажите имя");
        return;
      }
      if (!isValidKzPhone(customerPhone)) {
        setOrderMessage("Укажите номер в формате +7 XXX XXX XX XX");
        return;
      }

      orderSubmittingRef.current = true;
      setOrderSubmitting(true);
      const orderItems = pendingOrder.items;
      const orderSource = pendingOrder.source || "cart";

      try {
        const res = await fetch("/api/orders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            customerName: name,
            customerPhone,
            items: orderItems.map((item) => ({
              id: item.id,
              name: item.name,
              price: item.price,
              currency: item.currency || "KZT",
              qty: item.qty,
            })),
            source: orderSource,
            requestId: pendingOrder.requestId,
          }),
          keepalive: true,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "Не удалось сохранить заказ");

        const confirmedItems =
          Array.isArray(data?.items) && data.items.length
            ? data.items
            : Array.isArray(data?.order?.items) && data.order.items.length
              ? data.order.items
              : orderItems;
        const messageText = buildWhatsAppOrderMessage(name, customerPhone, confirmedItems);

        setProducts((current) =>
          current.map((product) => {
            const item = confirmedItems.find((entry) => entry.id === product.id);
            if (!item) return product;
            return {
              ...product,
              quantity: Math.max(0, stockOf(product) - (Number(item.qty) || 0)),
            };
          })
        );

        if (orderSource === "cart") {
          persist([]);
          setCartOpen(false);
        } else {
          const ids = new Set(confirmedItems.map((item) => item.id));
          persist(cartRef.current.filter((item) => !ids.has(item.id)));
        }

        orderSubmittingRef.current = false;
        closeOrderModal();
        window.location.assign(buildWhatsAppUrl(messageText));
      } catch (error) {
        orderSubmittingRef.current = false;
        setOrderMessage(
          error.message === "Failed to fetch"
            ? "Сервер не отвечает. Запустите сайт через «Запустить сайт.bat»."
            : error.message || "Не удалось оформить заказ"
        );
        setOrderSubmitting(false);
        loadProducts();
      }
    },
    [closeOrderModal, loadProducts, pendingOrder, persist]
  );

  const catalogSum = useCallback(
    (currency = "KZT") =>
      catalogProducts
        .filter((product) => (product.currency || "KZT") === currency)
        .reduce((sum, product) => sum + (Number(product.price) || 0), 0),
    [catalogProducts]
  );

  const cartQty = (Array.isArray(cart) ? cart : []).reduce((sum, item) => sum + (Number(item.qty) || 0), 0);

  const value = {
    products,
    shopError,
    showAll,
    setShowAll,
    cart,
    cartOpen,
    setCartOpen,
    cartQty,
    previewProduct,
    previewMeta: previewProduct ? getProductMeta(previewProduct) : null,
    pendingOrder,
    contactsOpen,
    setContactsOpen,
    orderMessage,
    orderSubmitting,
    catalogProducts,
    bundleProduct,
    findProduct,
    loadProducts,
    addToCart,
    changeProductQty,
    changeCartIndexQty,
    openPreview,
    closePreview,
    startProductOrder,
    checkoutCart,
    closeOrderModal,
    submitOrder,
    catalogSum,
    getProductMeta,
  };

  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>;
}

export function useShop() {
  const ctx = useContext(ShopContext);
  if (!ctx) throw new Error("useShop must be used within ShopProvider");
  return ctx;
}
