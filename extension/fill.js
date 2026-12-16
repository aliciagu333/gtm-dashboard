// BP-14 assisted paste (D490): runs in the LinkedIn tab only when the founder presses the toolbar
// icon or the shortcut (chrome.scripting.executeScript under activeTab). It writes the approved
// text into the box the founder focused and nothing else: no reads of the page, no clicks, no key
// events, no HTML (SEC-39, SEC-40, GC-H1). Self-contained so it can be injected as a function.
export function fillFocused(text) {
  if (location.protocol !== "https:" || location.hostname !== "www.linkedin.com") return { inserted: false, reason: "wrong_host" };
  if (typeof text !== "string" || text.length === 0) return { inserted: false, reason: "empty" };
  const el = document.activeElement;
  const isField = !!el && el.tagName === "TEXTAREA" && !el.disabled && !el.readOnly;
  const isEditable = !!el && el.isContentEditable === true;
  if (!isField && !isEditable) return { inserted: false, reason: "not_focused" };
  const clean = text.replace(/[\r\n]+$/, "");
  // insertText inserts literal text (never parsed as HTML) at the cursor.
  const ok = document.execCommand("insertText", false, clean);
  if (!ok && isField) el.setRangeText(clean, el.selectionStart, el.selectionEnd, "end");
  else if (!ok) return { inserted: false, reason: "not_focused" };
  return { inserted: true };
}
