import { chromium } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
mkdirSync("docs/screenshots", { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
  headless: true,
  args: ["--no-sandbox"],
});
const page = await browser.newPage({ viewport: { width: 1440, height: 1100 } });
page.setDefaultTimeout(15000);
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
const results = [];
const check = (label) => {
  results.push(`PASS ${label}`);
  console.log(results.at(-1));
};
try {
  await page.clock.install();
  await page.goto("http://127.0.0.1:3000");
  await page.getByRole("button", { name: "Try the demo account →" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Log in", exact: true })
    .click();
  await page.getByRole("heading", { name: "Under the city lights" }).waitFor();
  await page.screenshot({
    path: "docs/screenshots/discover-desktop.png",
    fullPage: true,
  });
  check("Demo login and protected event discovery");
  await page.getByRole("button", { name: "Music", exact: true }).click();
  await page.waitForTimeout(350);
  assert.equal(await page.locator(".event-card").count(), 2);
  await page.getByRole("button", { name: "All events", exact: true }).click();
  await page.getByRole("textbox", { name: "Search events" }).fill("canvas");
  await page.waitForTimeout(400);
  assert.equal(await page.locator(".event-card").count(), 1);
  await page.getByRole("button", { name: "Clear search" }).click();
  await page.waitForTimeout(400);
  check("Category and text filtering");
  await page.getByRole("button", { name: "Get tickets" }).first().click();
  await page.getByRole("spinbutton", { name: "Number of tickets" }).fill("2");
  const bookingKeys = [];
  let dropFirstBookingResponse = true;
  await page.route("**/api/events/*/book", async (route) => {
    bookingKeys.push(route.request().headers()["idempotency-key"]);
    if (dropFirstBookingResponse) {
      dropFirstBookingResponse = false;
      await route.fetch();
      await route.abort();
      return;
    }
    await route.continue();
  });
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await page.getByRole("alert").waitFor();
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await page.getByRole("status").waitFor();
  assert.equal(bookingKeys.length, 2);
  assert.ok(bookingKeys[0]);
  assert.equal(bookingKeys[1], bookingKeys[0]);
  await page.unroute("**/api/events/*/book");
  await page.getByRole("button", { name: "My bookings", exact: true }).click();
  await page
    .getByRole("button", { name: "Cancel booking", exact: true })
    .first()
    .waitFor();
  await page.screenshot({
    path: "docs/screenshots/bookings.png",
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Cancel booking", exact: true })
    .first()
    .click();
  await page.getByRole("button", { name: "Yes, cancel booking" }).click();
  await page.locator(".status.cancelled").first().waitFor();
  check("Lost booking response retries once and cancellation returns seats");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Get started" }).click();
  await page.getByLabel("Your name").fill("Browser Tester");
  await page
    .getByLabel("Email address")
    .fill(`browser-${Date.now()}@test.local`);
  await page.getByLabel("Password", { exact: true }).fill("BrowserTest2026!");
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await page.getByRole("heading", { name: "Under the city lights" }).waitFor();
  check("Registration creates a working authenticated account");
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.getByLabel("Email address").fill("admin@gather.local");
  await page.getByLabel("Password", { exact: true }).fill("GatherDemo2026!");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Log in", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Manage events", exact: true })
    .click();
  await page.getByRole("button", { name: "Create event", exact: true }).click();
  await page
    .getByLabel("Event name", { exact: true })
    .fill("Browser Test Event");
  await page.getByLabel("Unique event code").fill(`BROWSER-${Date.now()}`);
  await page.getByLabel("Venue", { exact: true }).fill("Test Hall");
  await page.getByLabel("Category", { exact: true }).fill("Theatre");
  await page
    .getByLabel("Date and time (your local time)")
    .fill("2099-06-01T19:00");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Create event", exact: true })
    .click();
  const card = page
    .locator(".event-card")
    .filter({ has: page.getByRole("heading", { name: "Browser Test Event" }) });
  assert.equal(await card.locator(".category-badge").textContent(), "Theatre");
  await card.getByRole("button", { name: "Manage" }).click();
  await page.getByLabel("Additional seats").fill("5");
  await page.getByRole("button", { name: "Add seats", exact: true }).click();
  await card.getByRole("button", { name: "Manage" }).click();
  await page
    .getByLabel("Event name", { exact: true })
    .fill("Updated Browser Event");
  await page.getByRole("button", { name: "Save changes" }).click();
  const updated = page.locator(".event-card").filter({
    has: page.getByRole("heading", { name: "Updated Browser Event" }),
  });
  assert.equal(
    await updated.locator(".category-badge").textContent(),
    "Theatre",
  );
  await updated.getByRole("button", { name: "Manage" }).click();
  await page.getByRole("button", { name: "Delete event", exact: true }).click();
  await page
    .getByRole("button", { name: "Confirm permanent deletion" })
    .click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  check("Admin create, add seats, edit and delete");
  await page.screenshot({ path: "docs/screenshots/admin.png", fullPage: true });
  await page
    .getByRole("button", { name: "Discover events", exact: true })
    .click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("heading", { name: "Under the city lights" }).waitFor();
  await page.screenshot({
    path: "docs/screenshots/discover-mobile.png",
    fullPage: true,
  });
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.getByRole("button", { name: "Get tickets" }).first().click();
  assert.ok(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  );
  await page.getByRole("button", { name: "Close dialog" }).click();
  check(
    "Mobile 390px discovery and booking dialog have no horizontal overflow",
  );
  await page.getByRole("button", { name: "Get tickets" }).first().click();
  await page.clock.setSystemTime(new Date("2100-01-01T00:00:00Z"));
  await page.clock.runFor(1100);
  assert.equal(
    await page.getByRole("button", { name: "Confirm booking" }).isDisabled(),
    true,
  );
  await page.getByRole("button", { name: "Close dialog" }).click();
  for (const button of await page
    .getByRole("button", { name: "Get tickets" })
    .all())
    assert.equal(await button.isDisabled(), true);
  check("Booking controls expire while the page stays open");
  assert.deepEqual(errors, []);
  check("No browser runtime errors");
  writeFileSync("docs/browser-report.txt", results.join("\n") + "\n");
} finally {
  await browser.close();
}
