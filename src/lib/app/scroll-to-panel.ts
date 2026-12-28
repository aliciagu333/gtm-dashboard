/** Scrolls to one Settings panel as it arrives (D269). Returns how to stop; the founder's own scroll stops it too. */
export function scrollToPanel(id: string): () => void {
  let tries = 0;
  let settled = 0;
  const timer = setInterval(() => {
    const el = document.getElementById(id);
    // Panels above can still be arriving and pushing it down, so it is brought back for a moment.
    if (el) {
      el.scrollIntoView({ block: "start" });
      settled += 1;
    }
    if (settled >= 8 || (tries += 1) >= 100) clearInterval(timer);
  }, 100);
  const stop = () => {
    clearInterval(timer);
    window.removeEventListener("wheel", stop);
    window.removeEventListener("touchstart", stop);
  };
  window.addEventListener("wheel", stop, { once: true });
  window.addEventListener("touchstart", stop, { once: true });
  return stop;
}
