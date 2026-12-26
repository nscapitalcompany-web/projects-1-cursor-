import { useEffect } from "react";

export function useReveal(deps = []) {
  useEffect(() => {
    const items = Array.from(document.querySelectorAll(".reveal"));
    if (!items.length) return undefined;

    if (!("IntersectionObserver" in window)) {
      items.forEach((item) => item.classList.add("is-visible"));
      return undefined;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add("is-visible");
          observer.unobserve(entry.target);
        });
      },
      { threshold: 0.16, rootMargin: "0px 0px -6% 0px" }
    );

    items.forEach((item, index) => {
      if (item.classList.contains("is-visible")) return;
      item.style.transitionDelay = `${Math.min(index % 5, 4) * 70}ms`;
      observer.observe(item);
    });

    return () => observer.disconnect();
  }, deps);
}
