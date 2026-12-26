import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useShop } from "../context/ShopContext.jsx";

const MOBILE_NAV_MQ = "(max-width: 700px)";

export function Header({ variant = "site" }) {
  const { setContactsOpen } = useShop();
  const [scrolled, setScrolled] = useState(variant === "admin");
  const [navOpen, setNavOpen] = useState(false);

  useEffect(() => {
    if (variant === "admin") {
      setScrolled(true);
      return undefined;
    }
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [variant]);

  useEffect(() => {
    document.body.classList.toggle("nav-open", navOpen);
    return () => document.body.classList.remove("nav-open");
  }, [navOpen]);

  useEffect(() => {
    const media = window.matchMedia(MOBILE_NAV_MQ);
    const onChange = () => {
      if (!media.matches) setNavOpen(false);
    };
    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", onChange);
    } else if (typeof media.addListener === "function") {
      media.addListener(onChange);
    }
    return () => {
      if (typeof media.removeEventListener === "function") {
        media.removeEventListener("change", onChange);
      } else if (typeof media.removeListener === "function") {
        media.removeListener(onChange);
      }
    };
  }, []);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key !== "Escape" || !navOpen) return;
      if (document.body.classList.contains("order-modal-open")) return;
      setNavOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [navOpen]);

  const closeNav = () => setNavOpen(false);

  if (variant === "admin") {
    return (
      <header className="site-header is-scrolled">
        <Link className="logo" to="/">
          NS Capital
        </Link>
        <nav className="nav" aria-label="Навигация админки">
          <Link to="/#shop">К магазину</Link>
          <Link to="/" className="nav-cta">
            На лендинг
          </Link>
        </nav>
      </header>
    );
  }

  return (
    <header className={`site-header ${scrolled ? "is-scrolled" : ""} ${navOpen ? "is-nav-open" : ""}`}>
      <a className="logo" href="#top" onClick={closeNav}>
        NS Capital
      </a>
      <button
        type="button"
        className="nav-toggle"
        aria-expanded={navOpen}
        aria-controls="siteNav"
        aria-label={navOpen ? "Закрыть меню" : "Открыть меню"}
        onClick={() => setNavOpen((open) => !open && window.matchMedia(MOBILE_NAV_MQ).matches)}
      >
        <span className="nav-toggle-bars" aria-hidden="true" />
      </button>
      <nav
        className="nav"
        id="siteNav"
        aria-label="Основная навигация"
        onClick={(event) => {
          const target = event.target;
          if (!(target instanceof Element)) return;
          if (target.closest("a") || target.closest(".nav-cta")) closeNav();
        }}
      >
        <a href="#services">Услуги</a>
        <a href="#cases">Кейсы</a>
        <a href="#shop">Магазин</a>
        <a href="#formats">Форматы</a>
        <button type="button" className="nav-cta" onClick={() => setContactsOpen(true)}>
          Контакты
        </button>
      </nav>
    </header>
  );
}
