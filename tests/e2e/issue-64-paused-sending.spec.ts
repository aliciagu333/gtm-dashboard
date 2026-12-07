import { test, expect } from "@playwright/test";
import { gotoApp, waitForStorage } from "./_support";

// Issue #64: while Gmail is paused, Reconnect is the only primary action and Start sending is
// disabled with a reason; after reconnecting it is the primary action again.
test("paused Gmail: one primary button, Start sending disabled with a reason", async ({ page }) => {
  const clean = await gotoApp(page, "/settings", { autoSignedIn: true, gmailConnected: true, gmailPaused: "needs_sign_in" });
  await waitForStorage(page); // D166/D358: Settings is storage-backed
  const sending = page.getByRole("region", { name: /^sending$/i });
  await expect(sending.getByText(/google access ended/i)).toBeVisible({ timeout: 15000 });
  const start = sending.getByRole("button", { name: /start sending/i });
  await expect(start).toBeDisabled();
  await expect(sending.getByText(/reconnect gmail first/i)).toBeVisible();
  await expect(start).not.toHaveClass(/btn-primary/);
  await expect(sending.getByRole("button", { name: /reconnect gmail/i })).toHaveClass(/btn-primary/);
  await sending.getByRole("button", { name: /reconnect gmail/i }).click();
  await expect(sending.getByText(/^replies: healthy/i)).toBeVisible({ timeout: 15000 });
  await expect(sending.getByRole("button", { name: /start sending/i })).toBeEnabled();
  await expect(sending.getByRole("button", { name: /start sending/i })).toHaveClass(/btn-primary/);
  expect(clean.errors, clean.errors.join("\n")).toEqual([]);
});
