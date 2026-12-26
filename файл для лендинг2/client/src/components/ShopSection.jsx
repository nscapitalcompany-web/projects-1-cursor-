import { useShop } from "../context/ShopContext.jsx";
import { formatPrice, isBundleProduct, safeImageSrc, stockOf } from "../lib/format.js";
import { CartIcon } from "./CartIcon.jsx";

export function ShopSection() {
  const shop = useShop();
  const singles = shop.catalogProducts;
  const visible = shop.showAll ? singles : singles.slice(0, 4);
  const empty = !singles.length && !shop.bundleProduct;

  return (
    <section className="section shop" id="shop">
      <div className="section-inner">
        <p className="eyebrow">Магазин шаблонов</p>
        <h2>Готовые таблицы управленческого учёта</h2>
        <p className="section-lede">
          Excel-шаблоны NS Capital: прибыль, деньги, баланс и контроль дебиторки — чтобы собственник видел реальную
          картину без хаоса в файлах.
        </p>
        <ul className="shop-benefits" aria-label="Преимущества шаблонов">
          <li>Формат Excel</li>
          <li>Готовая структура отчётов</li>
          <li>Можно внедрить сразу</li>
        </ul>

        {shop.bundleProduct ? <BundleCard /> : <div id="shopBundle" className="shop-bundle" hidden />}

        <div className="shop-catalog-head">
          <div>
            <h3 className="shop-catalog-title">Отдельные шаблоны</h3>
            <p className="shop-catalog-note">Откройте карточку, чтобы посмотреть, что внутри.</p>
          </div>
          <button
            id="cartToggle"
            className={`cart-btn ${shop.cartOpen || shop.cartQty > 0 ? "is-ordered" : ""}`}
            type="button"
            aria-label="Корзина"
            title="Корзина"
            onClick={() => shop.setCartOpen((open) => !open)}
          >
            <CartIcon />
            <span className={`cart-count ${shop.cartQty > 0 ? "" : "hidden"}`} id="cartCountBadge">
              {shop.cartQty}
            </span>
          </button>
        </div>

        <div id="shopProducts" className="shop-grid">
          {visible.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
        <p id="shopEmpty" className="shop-empty" hidden={!shop.shopError && !empty}>
          {shop.shopError || (empty ? "Пока нет шаблонов." : "")}
        </p>
        <div className="shop-cta">
          <button
            id="showAllProducts"
            className={`btn btn-beige ${singles.length > 4 ? "" : "hidden"}`}
            type="button"
            onClick={() => {
              shop.setShowAll((value) => {
                const next = !value;
                if (next) {
                  document.getElementById("shop")?.scrollIntoView({ behavior: "smooth", block: "start" });
                }
                return next;
              });
            }}
          >
            {shop.showAll ? "Свернуть" : "Все шаблоны"}
          </button>
          <a className="btn btn-ghost-dark shop-pdf-link" href="/api/products/pdf">
            PDF каталога
          </a>
        </div>

        <CartPanel />
      </div>
    </section>
  );
}

function BundleCard() {
  const shop = useShop();
  const bundle = shop.bundleProduct;
  const meta = shop.getProductMeta(bundle);
  const currency = bundle.currency || "KZT";
  const stock = stockOf(bundle);
  const outOfStock = stock <= 0;
  const orderedQty = shop.cart.find((item) => item.id === bundle.id)?.qty || 0;
  const atMax = orderedQty >= stock;
  const fullSum = shop.catalogSum(currency);
  const saveAmount = Math.max(0, fullSum - (Number(bundle.price) || 0));
  const imageSrc = safeImageSrc(bundle.image);
  const names = shop.catalogProducts.map((item) => item.name).filter(Boolean);
  const includes = meta.includes?.length ? meta.includes : names;

  return (
    <div id="shopBundle" className="shop-bundle">
      <article className={`shop-bundle-card ${outOfStock ? "is-out-of-stock" : ""}`}>
        <div className="shop-bundle-media">
          {imageSrc ? <img src={imageSrc} alt={bundle.name} /> : <div className="product-thumb">Комплект</div>}
          <span className="shop-bundle-badge">Выгоднее, чем по отдельности</span>
        </div>
        <div className="shop-bundle-body">
          <p className="shop-bundle-eyebrow">Комплект</p>
          <h3>{bundle.name}</h3>
          <p>{bundle.description || meta.audience || ""}</p>
          <ul className="shop-bundle-list">
            {includes.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          <div className="shop-bundle-pricing">
            <div className="product-price">{formatPrice(bundle.price, currency)}</div>
            {fullSum > Number(bundle.price || 0) ? (
              <div className="shop-bundle-save">
                <span className="shop-bundle-old">{formatPrice(fullSum, currency)}</span>
                <span>Экономия {formatPrice(saveAmount, currency)}</span>
              </div>
            ) : null}
          </div>
          <div className={`product-stock ${outOfStock ? "is-empty" : ""}`}>
            {outOfStock ? "Нет в наличии" : `В наличии: ${stock}`}
          </div>
          <div className="shop-bundle-actions">
            <button type="button" className="btn-buy" onClick={() => shop.openPreview(bundle.id)}>
              Состав комплекта
            </button>
            <button
              type="button"
              className="btn btn-beige"
              disabled={outOfStock || atMax}
              onClick={() => shop.addToCart(bundle)}
            >
              {orderedQty ? "В корзине" : "Взять комплект"}
            </button>
          </div>
        </div>
      </article>
    </div>
  );
}

function ProductCard({ product }) {
  const shop = useShop();
  const imageSrc = safeImageSrc(product.image);
  const currency = product.currency || "KZT";
  const stock = stockOf(product);
  const orderedQty = shop.cart.find((item) => item.id === product.id)?.qty || 0;
  const atMax = orderedQty >= stock;
  const outOfStock = stock <= 0;
  const meta = shop.getProductMeta(product);

  return (
    <article
      className={`product-card reveal is-visible ${outOfStock ? "is-out-of-stock" : ""}`}
      data-id={product.id}
    >
      <button
        type="button"
        className="product-media"
        aria-label={`Открыть превью: ${product.name}`}
        onClick={() => shop.openPreview(product.id)}
      >
        {imageSrc ? <img src={imageSrc} alt={product.name} /> : <div className="product-thumb">Нет фото</div>}
        <span className="product-format">{meta.format || "Excel"}</span>
      </button>
      <div className="product-body">
        <h3>{product.name}</h3>
        <p>{product.description || meta.audience || ""}</p>
        <div className="product-price">{formatPrice(product.price, currency)}</div>
        <div className={`product-stock ${outOfStock ? "is-empty" : ""}`}>
          {outOfStock ? "Нет в наличии" : `В наличии: ${stock}`}
        </div>
        <div className="product-footer">
          <button type="button" className="btn-buy" onClick={() => shop.openPreview(product.id)}>
            Подробнее
          </button>
          <div className="product-actions">
            <div className="product-qty">
              <button
                type="button"
                className="cart-qty-btn"
                aria-label="Уменьшить"
                disabled={!orderedQty}
                onClick={() => shop.changeProductQty(product.id, -1)}
              >
                −
              </button>
              <span className="cart-qty-value">{orderedQty}</span>
              <button
                type="button"
                className="cart-qty-btn"
                aria-label="Увеличить"
                disabled={outOfStock || atMax}
                onClick={() => shop.changeProductQty(product.id, 1)}
              >
                +
              </button>
            </div>
            <button
              className={`cart-btn btn-add-cart ${orderedQty ? "is-ordered" : ""}`}
              type="button"
              aria-label="В корзину"
              title={outOfStock ? "Нет в наличии" : atMax ? "Достигнут остаток" : "В корзину"}
              disabled={outOfStock || atMax}
              onClick={() => shop.addToCart(product)}
            >
              <CartIcon />
              {orderedQty ? <span className="cart-count">{orderedQty}</span> : null}
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

function CartPanel() {
  const shop = useShop();
  const totalsByCurrency = {};
  shop.cart.forEach((item) => {
    const currency = item.currency || "KZT";
    totalsByCurrency[currency] =
      (totalsByCurrency[currency] || 0) + (Number(item.price) || 0) * (Number(item.qty) || 0);
  });

  return (
    <div className={`cart-panel ${shop.cartOpen ? "" : "hidden"}`} id="cartPanel" hidden={!shop.cartOpen}>
      <div className="cart-panel-head">
        <strong>Корзина</strong>
        <button type="button" className="cart-close" id="cartClose" aria-label="Закрыть" onClick={() => shop.setCartOpen(false)}>
          ×
        </button>
      </div>
      <div className="cart-panel-list" id="cartList">
        {shop.cart.map((item, index) => {
          const currency = item.currency || "KZT";
          const lineSum = (Number(item.price) || 0) * (Number(item.qty) || 0);
          const stock = stockOf(shop.findProduct(item.id));
          const atMax = Number(item.qty) >= stock;
          return (
            <div className="cart-item" key={item.id}>
              <div>
                <strong>{item.name}</strong>
                <span className="cart-status">В корзине</span>
                <span>
                  {formatPrice(item.price, currency)} × {item.qty}
                </span>
                <span className="cart-item-sum">Итого по товару: {formatPrice(lineSum, currency)}</span>
              </div>
              <div className="cart-qty">
                <button
                  type="button"
                  className="cart-qty-btn"
                  aria-label="Уменьшить"
                  onClick={() => shop.changeCartIndexQty(index, -1)}
                >
                  −
                </button>
                <span className="cart-qty-value">{item.qty}</span>
                <button
                  type="button"
                  className="cart-qty-btn"
                  aria-label="Увеличить"
                  disabled={atMax}
                  onClick={() => shop.changeCartIndexQty(index, 1)}
                >
                  +
                </button>
              </div>
            </div>
          );
        })}
        {shop.cart.length ? (
          <div className="cart-total">
            <strong>Сумма всего</strong>
            {Object.entries(totalsByCurrency).map(([currency, sum]) => (
              <span key={currency}>{formatPrice(sum, currency)}</span>
            ))}
          </div>
        ) : null}
      </div>
      <p className={`cart-empty ${shop.cart.length ? "hidden" : ""}`} id="cartEmpty">
        Корзина пуста
      </p>
      <button
        type="button"
        className={`btn btn-beige cart-checkout ${shop.cart.length ? "" : "hidden"}`}
        id="cartCheckout"
        onClick={shop.checkoutCart}
      >
        Оформить в WhatsApp
      </button>
    </div>
  );
}

export { isBundleProduct };
