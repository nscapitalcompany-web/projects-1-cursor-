import { useEffect, useRef, useState } from "react";
import { useShop } from "../context/ShopContext.jsx";
import {
  formatPhoneDisplay,
  formatPrice,
  isBundleProduct,
  safeImageSrc,
  stockOf,
  WHATSAPP_URL,
} from "../lib/format.js";

export function Modals() {
  return (
    <>
      <ContactsModal />
      <ProductPreviewModal />
      <OrderModal />
    </>
  );
}

function ContactsModal() {
  const { contactsOpen, setContactsOpen, pendingOrder, previewProduct } = useShop();

  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      if (pendingOrder || previewProduct) return;
      if (contactsOpen) setContactsOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [contactsOpen, pendingOrder, previewProduct, setContactsOpen]);

  if (!contactsOpen) return null;

  return (
    <div className="order-modal contact-modal" id="contactsModal">
      <div className="order-modal-backdrop" data-contacts-close onClick={() => setContactsOpen(false)} />
      <div className="order-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="contactsModalTitle">
        <button type="button" className="order-modal-close" aria-label="Закрыть" onClick={() => setContactsOpen(false)}>
          ×
        </button>
        <p className="eyebrow">NS Capital</p>
        <h2 id="contactsModalTitle">Контакты</h2>
        <p className="order-modal-lede">Алматы · Астана · Казахстан</p>
        <ul className="contact-modal-list">
          <li>
            <span>Телефон</span>
            <a href="tel:+77777700915">+7 777 770 09 15</a>
          </li>
          <li>
            <span>WhatsApp</span>
            <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
              +7 777 770 09 15
            </a>
          </li>
          <li>
            <span>E-mail</span>
            <a href="mailto:nstcompany@mail.ru">nstcompany@mail.ru</a>
          </li>
        </ul>
        <div className="order-form-actions">
          <a className="btn btn-beige" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
            Написать в WhatsApp
          </a>
          <button type="button" className="btn btn-ghost-dark" onClick={() => setContactsOpen(false)}>
            Закрыть
          </button>
        </div>
      </div>
    </div>
  );
}

function ProductPreviewModal() {
  const shop = useShop();
  const product = shop.previewProduct;
  const pendingOrder = shop.pendingOrder;

  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      if (pendingOrder) return;
      if (product) shop.closePreview();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [pendingOrder, product, shop]);

  if (!product) return null;

  const meta = shop.previewMeta || shop.getProductMeta(product);
  const currency = product.currency || "KZT";
  const stock = stockOf(product);
  const outOfStock = stock <= 0;
  const orderedQty = shop.cart.find((item) => item.id === product.id)?.qty || 0;
  const atMax = orderedQty >= stock;
  const imageSrc = safeImageSrc(product.image);
  const includes = meta.includes?.length
    ? meta.includes
    : ["Готовая структура отчёта", "Формат Excel", "Можно внедрить сразу"];

  return (
    <div className="order-modal product-preview-modal" id="productPreviewModal">
      <div className="order-modal-backdrop" onClick={shop.closePreview} />
      <div
        className="order-modal-dialog product-preview-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="previewTitle"
      >
        <button type="button" className="order-modal-close" aria-label="Закрыть" onClick={shop.closePreview}>
          ×
        </button>
        <div className="product-preview-layout">
          <div className="product-preview-media" id="previewMedia">
            {imageSrc ? <img src={imageSrc} alt={product.name} /> : <div className="product-thumb">Нет фото</div>}
          </div>
          <div className="product-preview-info">
            <p className="product-preview-meta" id="previewMeta">
              {`${meta.format || "Excel"} · ${isBundleProduct(product) ? "Комплект" : "Шаблон"}`}
            </p>
            <h2 id="previewTitle">{product.name || "Шаблон"}</h2>
            <p className="order-modal-lede" id="previewLede">
              {product.description || meta.audience || "Готовый шаблон управленческого учёта NS Capital."}
            </p>
            <ul className="product-preview-includes" id="previewIncludes">
              {includes.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <div className="product-preview-price" id="previewPrice">
              {formatPrice(product.price, currency)}
            </div>
            <p className={`product-preview-stock ${outOfStock ? "is-empty" : ""}`} id="previewStock">
              {outOfStock ? "Нет в наличии" : `В наличии: ${stock}`}
            </p>
            <div className="order-form-actions product-preview-actions">
              <button
                type="button"
                className="btn btn-beige"
                id="previewAddCart"
                disabled={outOfStock || atMax}
                onClick={() => {
                  if (shop.addToCart(product)) shop.closePreview();
                }}
              >
                {atMax && !outOfStock ? "В корзине" : "В корзину"}
              </button>
              <button
                type="button"
                className="btn btn-ghost-dark"
                id="previewOrder"
                disabled={outOfStock}
                onClick={() => shop.startProductOrder(product)}
              >
                Заказать
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function OrderModal() {
  const shop = useShop();
  const nameRef = useRef(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");

  useEffect(() => {
    if (!shop.pendingOrder) {
      setName("");
      setPhone("");
      return;
    }
    const timer = setTimeout(() => nameRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, [shop.pendingOrder]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape" && shop.pendingOrder && !shop.orderSubmitting) shop.closeOrderModal();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [shop]);

  if (!shop.pendingOrder) return null;

  return (
    <div className="order-modal" id="orderModal">
      <div
        className="order-modal-backdrop"
        onClick={() => {
          if (!shop.orderSubmitting) shop.closeOrderModal();
        }}
      />
      <div className="order-modal-dialog" role="dialog" aria-modal="true" aria-labelledby="orderModalTitle">
        <button
          type="button"
          className="order-modal-close"
          aria-label="Закрыть"
          disabled={shop.orderSubmitting}
          onClick={shop.closeOrderModal}
        >
          ×
        </button>
        <p className="eyebrow">Оформление заказа</p>
        <h2 id="orderModalTitle">Контактные данные</h2>
        <p className="order-modal-lede">Укажите имя и телефон — мы сохраним заказ и откроем WhatsApp.</p>
        <form
          id="orderForm"
          className="order-form"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            shop.submitOrder(name, phone);
          }}
        >
          <label>
            <span>Имя</span>
            <input
              ref={nameRef}
              type="text"
              id="orderName"
              name="name"
              autoComplete="name"
              required
              maxLength={80}
              placeholder="Как к вам обращаться"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <label>
            <span>Номер телефона</span>
            <input
              type="tel"
              id="orderPhone"
              name="phone"
              autoComplete="tel"
              required
              inputMode="tel"
              placeholder="+7 700 000 00 00"
              value={phone}
              onChange={(event) => setPhone(formatPhoneDisplay(event.target.value))}
            />
          </label>
          <p id="orderFormMsg" className="order-form-msg" aria-live="polite">
            {shop.orderMessage}
          </p>
          <div className="order-form-actions">
            <button type="submit" className="btn btn-beige" id="orderSubmit" disabled={shop.orderSubmitting}>
              {shop.orderSubmitting ? "Сохраняем…" : "Перейти в WhatsApp"}
            </button>
            <button
              type="button"
              className="btn btn-ghost-dark"
              disabled={shop.orderSubmitting}
              onClick={shop.closeOrderModal}
            >
              Отмена
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
