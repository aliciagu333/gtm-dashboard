import { expect, test } from "@playwright/test";
import { waitForStorage } from "../_support";
import { GoogleCloud } from "./_google";

// D279 (Alicia, live: "signing into gmail didn't work"): on the site as a founder gets it, each way
// Google can fail says what happened on screen.
test("a failed Google sign-in or Connect Gmail says why", async ({ context }) => {
  test.setTimeout(150_000);
  const google = new GoogleCloud();
  await google.install(context);
  const page = await context.newPage();
  await page.goto("/");
  await waitForStorage(page);
  const signIn = page.getByRole("button", { name: /continue with google/i });

  await page.evaluate(() => localStorage.setItem("fake.gisError", "popup_closed"));
  await signIn.click();
  await expect(page.getByText("The Google window closed before you finished.")).toBeVisible();
  await page.evaluate(() => localStorage.removeItem("fake.gisError"));

  google.userinfoDown = true;
  await signIn.click();
  await expect(page.getByText("Google didn't share your email address.")).toBeVisible();
  google.userinfoDown = false;
  await signIn.click();
  await expect(signIn).toHaveCount(0);

  await page.waitForURL(/\/setup/);
  await page.goto("/settings");
  await waitForStorage(page);
  google.gmailApiOff = true;
  await page.locator("[data-contract='GMAIL.connect']").first().click();
  await expect(page.getByText("Gmail is switched off in this app's Google project.").first()).toBeVisible({ timeout: 30_000 });
});
