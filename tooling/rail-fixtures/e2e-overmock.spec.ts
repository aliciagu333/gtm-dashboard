// VIOLATION (CC-06): an e2e test that mocks the first-party module under test and
// stubs our own same-origin API, so the real integration never runs.
import { test } from "@playwright/test";
import { vi } from "vitest";

vi.mock("@/lib/send/outbox", () => ({ enqueueSend: () => "fake" }));

test("approve sends", async ({ page }) => {
  await page.route("**/api/approve", (route) => route.fulfill({ status: 200 }));
  await page.goto("/queue");
});
