"use client";

/**
 * "On this page": a short list of links to the page's sections (D246). Long pages such as
 * Settings load their sections one by one, so the list follows the page's h2 headings as they
 * appear. Links only; it changes nothing.
 */
import { useEffect, useRef, useState } from "react";

export function SectionIndex({ label = "On this page" }: { label?: string }) {
  const ref = useRef<HTMLElement>(null);
  const [items, setItems] = useState<Array<{ id: string; text: string }>>([]);
  useEffect(() => {
    const main = ref.current?.closest("main");
    if (!main) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const read = () => {
      const next = Array.from(main.querySelectorAll<HTMLHeadingElement>("h2[id]"))
        .filter((h) => !h.closest(".section-index") && !h.classList.contains("sr-only"))
        .map((h) => ({ id: h.id, text: (h.textContent ?? "").trim() }))
        .filter((x) => x.text);
      setItems((prev) => (prev.length === next.length && prev.every((p, i) => p.id === next[i].id && p.text === next[i].text) ? prev : next));
    };
    read();
    const obs = new MutationObserver(() => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(read, 150);
    });
    obs.observe(main, { childList: true, subtree: true });
    return () => {
      obs.disconnect();
      if (timer) clearTimeout(timer);
    };
  }, []);
  return (
    <nav ref={ref} className="section-index" aria-label={label}>
      {items.length ? (
        <ul>
          {items.map((it) => (
            <li key={it.id}>
              <a href={anchorFor(it.id)}>{it.text}</a>
            </li>
          ))}
        </ul>
      ) : null}
    </nav>
  );
}

/** An in-page link to a section heading that exists on the page (a real target, not a placeholder: UI-38). */
function anchorFor(id: string): string {
  return "#".concat(encodeURIComponent(id));
}
