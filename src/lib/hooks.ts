import { useEffect, useRef, useState, type RefObject } from "react";
import { asset } from "./assets";

/** Observes a section and adds the revealed class once it enters the viewport. */
export function useReveal<T extends HTMLElement>(): RefObject<T> {
  const ref = useRef<T>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (!("IntersectionObserver" in window)) {
      node.classList.add("is-visible");
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -8% 0px" }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return ref;
}

export function useInterval(callback: () => void, delay: number | null): void {
  const saved = useRef(callback);
  useEffect(() => {
    saved.current = callback;
  }, [callback]);

  useEffect(() => {
    if (delay === null) return;
    const id = window.setInterval(() => saved.current(), delay);
    return () => window.clearInterval(id);
  }, [delay]);
}

/**
 * Static hosting writes a fresh /version.json on every deploy. Open tabs notice
 * it and offer a reload, which is the website's auto-update path.
 */
export function useDeploymentUpdate(): { stale: boolean; dismiss: () => void } {
  const [stale, setStale] = useState(false);

  useEffect(() => {
    let initial: string | null = null;
    let cancelled = false;

    const check = async () => {
      try {
        const response = await fetch(`${asset("version.json")}?t=${Date.now()}`, { cache: "no-store" });
        if (!response.ok) return;
        const data = (await response.json()) as { build?: string };
        if (!data.build || cancelled) return;
        if (initial === null) initial = data.build;
        else if (data.build !== initial) setStale(true);
      } catch {
        // Offline or the file is missing; keep the current tab.
      }
    };

    void check();
    const id = window.setInterval(check, 5 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  return { stale, dismiss: () => setStale(false) };
}
