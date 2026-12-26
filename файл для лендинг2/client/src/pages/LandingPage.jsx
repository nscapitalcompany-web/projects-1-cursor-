import { useEffect } from "react";
import { Header } from "../components/Header.jsx";
import { Footer } from "../components/Footer.jsx";
import { ShopSection } from "../components/ShopSection.jsx";
import { Modals } from "../components/Modals.jsx";
import { AiChat } from "../components/AiChat.jsx";
import { ContactSection, LandingContent } from "./LandingContent.jsx";
import { useReveal } from "../hooks/useReveal.js";
import { useShop } from "../context/ShopContext.jsx";

export function LandingPage() {
  const shop = useShop();
  useReveal([shop.products, shop.showAll]);

  useEffect(() => {
    document.title = "NS Capital — финансовый консалтинг для бизнеса";
    document.body.classList.remove("admin-body");
    const hash = window.location.hash;
    if (hash && hash.length > 1) {
      try {
        const target = document.querySelector(hash);
        if (target) {
          requestAnimationFrame(() => target.scrollIntoView());
        }
      } catch {
        /* ignore invalid hash selectors */
      }
    }
  }, []);

  return (
    <>
      <Header />
      <main id="top">
        <LandingContent />
        <ShopSection />
        <ContactSection />
      </main>
      <Footer />
      <AiChat />
      <Modals />
    </>
  );
}
