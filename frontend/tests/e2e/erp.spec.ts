import { expect, test } from "@playwright/test";

const API_URL = process.env.E2E_API_URL || "http://127.0.0.1:8019/api";
const ADMIN_USER = process.env.E2E_USERNAME || "admin";
const ADMIN_PASS = process.env.E2E_PASSWORD || "Admin123!";

async function loginViaUi(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.getByLabel("Login (Foydalanuvchi nomi)").fill(ADMIN_USER);
  await page.getByLabel("Parol").fill(ADMIN_PASS);
  const loginRes = page.waitForResponse((r) => r.url().includes("/auth/login/") && r.status() === 200);
  await page.getByRole("button", { name: "Tizimga kirish" }).click();
  await loginRes;
  await expect(page.getByRole("heading", { name: "Asosiy Panel" })).toBeVisible();
}

test("desktop: login -> 1C expense submit -> persists in Forma spiska -> cancel cleanup", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await loginViaUi(page);

  await page.getByRole("link", { name: "1C Kirim / Chiqim" }).click();
  await expect(page.getByRole("heading", { name: /Kirim \/ Chiqim/ })).toBeVisible();

  await page.getByRole("tab", { name: "Ish haqi / Xarajat" }).click();
  await page.getByRole("button", { name: /Yangi hujjat \(/ }).click();
  await page.getByRole("radio", { name: "Qo'shimcha xarajat" }).click();

  const title = `Playwright E2E ${Date.now()}`;
  await page.getByLabel("Xarajat nomi (1-qator)").fill(title);
  await page.getByLabel("Summa (1-qator)").fill("12000");

  const saveRes = page.waitForResponse((r) => r.url().includes("/finance/expenses/batch/") && r.status() === 201);
  await page.getByRole("button", { name: /Saqlash \(1 ta qator\)/ }).click();
  await saveRes;

  const row = page.locator("tr", { hasText: title });
  await expect(row).toBeVisible();

  // Cleanup via Cancel modal so repeat runs stay idempotent
  await row.getByRole("button", { name: "Bekor" }).click();
  await page.getByRole("dialog", { name: /bekor qilish/i }).getByLabel(/Bekor qilish sababi/).fill("Playwright cleanup");
  const cancelRes = page.waitForResponse((r) => r.url().includes("/cancel/") && r.status() === 200);
  await page.getByRole("button", { name: "Bekor qilishni tasdiqlash" }).click();
  await cancelRes;
  await expect(row).toHaveCount(0);
});

test("mobile 375px: topbar project filter is not squished and menu drawer opens cleanly", async ({ page, request }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  // Smoke API reachability check alongside UI
  const health = await request.get(`${API_URL}/health/`);
  expect(health.status()).toBe(200);

  await loginViaUi(page);
  const filterBox = await page.locator("#topbar-project-filter").boundingBox();
  expect(filterBox).not.toBeNull();
  expect(filterBox!.width).toBeGreaterThanOrEqual(280);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);

  await page.getByRole("button", { name: "Menyuni ochish" }).click();
  await expect(page.getByRole("link", { name: "1C Kirim / Chiqim" }).first()).toBeVisible();
});
