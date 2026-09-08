import { test, expect, type Page } from "@playwright/test";

const tableToken = "10000000-0000-4000-8000-000000000001";
const sessionId = "20000000-0000-4000-8000-000000000001";
const nonce = "30000000-0000-4000-8000-000000000001";
const menu = {
  id: "40000000-0000-4000-8000-000000000001", category_id: "sushi", name: "Test sushi", name_de: "Test Sushi",
  price: 1250, is_available: true, item_type: "FOOD", included_in_buffet: true, extra_price: 0,
};
const catalog = { categories: [{ id: "sushi", name: "Sushi", sort_order: 0 }], menu: [menu] };

async function isolateNetwork(page: Page) {
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin === "http://127.0.0.1:3217") {
      if (url.pathname === "/api/menu") return route.fulfill({ json: catalog });
      return route.continue();
    }
    // Only explicit test mocks registered below may handle remote requests.
    return route.abort();
  });
  await page.routeWebSocket(/127\.0\.0\.1:3218/, socket => socket.close());
}

async function mockStaffSession(page: Page) {
  const user = { id: "50000000-0000-4000-8000-000000000001", email: "test@staff.invalid", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} };
  await page.addInitScript(user => {
    localStorage.setItem("sb-127-auth-token", JSON.stringify({ access_token: "test-access-token", refresh_token: "test-refresh-token", expires_at: Math.floor(Date.now() / 1000) + 3600, token_type: "bearer", user }));
  }, user);
  await page.route("http://127.0.0.1:3218/auth/v1/user", route => route.fulfill({ json: user }));
  return { ...user, name: "Test admin", username: "admin", is_active: true, role: "admin" };
}

for (const failingResource of ["orders", "restaurant_tables"] as const) {
  test(`floor map recovers from ${failingResource} load failures without reporting empty data`, async ({ page }) => {
    await isolateNetwork(page);
    const staff = await mockStaffSession(page);
    let failing = true;
    const table = { id: tableToken, number: "01", capacity: 4, status: "occupied", sort_order: 0 };
    await page.route("http://127.0.0.1:3218/rest/v1/**", async route => {
      const resource = new URL(route.request().url()).pathname.split("/").pop();
      if (resource === "staff") return route.fulfill({ json: staff });
      if (resource === "app_settings") return route.fulfill({ json: { value: {} } });
      if (resource === failingResource && failing) return route.fulfill({ status: 400, json: { code: "42703", message: "column dining_sessions.guest_access_code does not exist" } });
      if (resource === "restaurant_tables") return route.fulfill({ json: [table] });
      if (resource === "orders") return route.fulfill({ json: [{ id: "order-1", table_id: tableToken, order_items: [{ id: "item-1", quantity: 2, unit_price: 1250, status: "pending" }] }] });
      return route.fulfill({ json: [] });
    });
    await page.goto("/tables");
    const alert = page.locator(".pos-load-error");
    await expect(alert).toBeVisible();
    if (failingResource === "orders") {
      await expect(page.locator(".pos-table-tile")).toHaveCount(1);
      await expect(page.locator(".pos-table-tile")).toBeDisabled();
      await expect(page.locator(".pos-table-tile")).toContainText("Dữ liệu món chưa sẵn sàng");
      await expect(page.locator(".pos-table-stats b").first()).toHaveText("1");
    } else {
      await expect(page.locator(".pos-table-stats b").first()).toHaveText("—");
    }
    failing = false;
    await alert.getByRole("button", { name: "Thử lại", exact: true }).click();
    await expect(alert).toBeHidden();
    await expect(page.locator(".pos-table-tile")).toBeEnabled();
    await expect(page.locator(".pos-table-tile")).toContainText("25,00");
    await expect(page.locator(".pos-table-stats b").first()).toHaveText("1");
  });
}

test("mobile QR requires a visit code, reports errors, then stores a verified binding", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await isolateNetwork(page);
  const openState = { state: "open", table_number: "01", table_status: "occupied", session_id: sessionId, session_nonce: nonce,
    guest_count: 2, round_item_limit: 10, expires_at: new Date(Date.now() + 3600_000).toISOString(), server_time: new Date().toISOString() };
  const orderCalls: unknown[] = [];
  await page.route("http://127.0.0.1:3218/rest/v1/rpc/*", async route => {
    const body = route.request().postDataJSON();
    const rpc = new URL(route.request().url()).pathname.split("/").pop();
    if (rpc === "get_guest_qr_state") return route.fulfill({ json: body.p_expected_session_nonce === nonce ? openState : { state: "code_required", table_number: "01", table_status: "occupied" } });
    if (rpc === "bind_guest_qr_session") return route.fulfill({ json: body.p_access_code === "123456" ? openState : { state: "code_required", error: "INVALID_ACCESS_CODE" } });
    if (rpc === "get_guest_order_status") return route.fulfill({ json: { items: [] } });
    if (rpc === "place_guest_qr_order") { orderCalls.push(body); return route.fulfill({ json: {} }); }
    return route.abort();
  });
  await page.goto(`/order/${tableToken}`);
  await expect(page.getByLabel("Mã lượt khách", { exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("guest-access-mobile.png"), fullPage: true });
  await expect(page.getByRole("button", { name: "Vào thực đơn" })).toBeDisabled();
  await page.getByLabel("Mã lượt khách", { exact: true }).fill("000000");
  await page.getByRole("button", { name: "Vào thực đơn" }).click();
  await expect(page.locator("#visit-code-error")).toContainText("Mã không đúng");
  await page.getByLabel("Mã lượt khách", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "Vào thực đơn" }).click();
  await expect(page.getByRole("heading", { name: "Test sushi" })).toBeVisible();
  await expect(page.getByLabel("Thêm Test sushi", { exact: true })).toBeEnabled();
  const binding = await page.evaluate(token => sessionStorage.getItem(`humami-bound-session:${token}`), tableToken);
  expect(JSON.parse(binding!)).toEqual({ id: sessionId, nonce });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByLabel("Thêm Test sushi", { exact: true }).click();
  await page.getByRole("button", { name: /Xem giỏ/ }).click();
  await page.getByRole("button", { name: "Gửi đơn", exact: true }).click();
  await expect.poll(() => orderCalls.length).toBe(1);
  expect(orderCalls[0]).toMatchObject({ p_expected_session_id: sessionId, p_expected_session_nonce: nonce });
});

test("stale QR links require a new code and recover after a network error", async ({ page }) => {
  await isolateNetwork(page);
  await page.addInitScript(token => {
    sessionStorage.setItem(`humami-bound-session:${token}`, JSON.stringify({ id: "old-session", nonce: "old-nonce" }));
  }, tableToken);
  await page.route("http://127.0.0.1:3218/rest/v1/rpc/*", async route => {
    if (route.request().url().endsWith("get_guest_qr_state")) return route.fulfill({ json: { state: "stale_session", table_number: "01", table_status: "occupied" } });
    return route.abort();
  });
  await page.goto(`/order/${tableToken}`);
  await expect(page.getByLabel("Mã lượt khách", { exact: true })).toBeVisible();
  await page.getByLabel("Mã lượt khách", { exact: true }).fill("123456");
  await page.getByRole("button", { name: "Vào thực đơn" }).click();
  await expect(page.locator("#visit-code-error")).toContainText("Không thể xác nhận mã");
  await expect(page.getByRole("button", { name: "Vào thực đơn" })).toBeEnabled();
});

test("POS starts with no saved table and edits only the selected draft row", async ({ page }) => {
  await isolateNetwork(page);
  const staff = await mockStaffSession(page);
  const table = { id: tableToken, number: "01", label: "", capacity: 4, status: "occupied", sort_order: 0 };
  const line = { menu_item_id: menu.id, menu_item: menu, custom_name: null, custom_name_de: null, custom_item_type: null, custom_kitchen_category: null, unit_price: 1250, note: null };
  const order = { id: "order-1", table_id: tableToken, session_id: sessionId, order_number: 1, status: "pending", created_at: new Date().toISOString(),
    session: { id: sessionId, guest_access_code: "123456", guest_count: 2, is_buffet: false },
    order_items: [
      { ...line, id: "draft", quantity: 1, status: "confirmed" },
      { ...line, id: "noted", quantity: 3, status: "confirmed", note: "No wasabi" },
      { ...line, id: "submitted", quantity: 2, status: "pending", note: "Already sent" },
      { ...line, id: "cancelled", quantity: 4, status: "cancelled" },
    ],
  };
  const edits: Record<string, unknown>[] = [];
  let rejectEdit = false;
  await page.route("http://127.0.0.1:3218/rest/v1/**", async route => {
    const pathname = new URL(route.request().url()).pathname;
    if (pathname.endsWith("/staff")) return route.fulfill({ json: staff });
    if (pathname.endsWith("/app_settings")) return route.fulfill({ json: { value: {} } });
    if (pathname.endsWith("/restaurant_tables")) return route.fulfill({ json: [table] });
    if (pathname.endsWith("/orders")) return route.fulfill({ json: [order] });
    if (pathname.endsWith("/categories")) return route.fulfill({ json: catalog.categories });
    if (pathname.endsWith("/menu_items")) return route.fulfill({ json: catalog.menu });
    if (pathname.endsWith("/edit_pos_draft_item")) {
      const body = route.request().postDataJSON();
      edits.push(body);
      if (rejectEdit) return route.fulfill({ status: 400, json: { code: "P0001", message: "Test save failed" } });
      const item = order.order_items.find(item => item.id === body.p_order_item_id)!;
      item.quantity = body.p_quantity;
      item.note = body.p_note;
      return route.fulfill({ json: item });
    }
    return route.fulfill({ json: [] });
  });
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/pos");
  await expect(page.locator(".pos-cart-head")).toContainText("123456");
  await expect(page.locator(".pos-cart-line")).toHaveCount(3);
  await expect(page.locator(".pos-cart-billing")).toContainText("75,00");
  await expect(page.locator(".pos-line-note[readonly]")).toHaveValue("Already sent");
  await page.locator(".pos-cart-line").nth(1).hover();
  await page.locator(".pos-line-note").nth(1).fill("Less rice");
  await page.getByRole("heading", { name: "Bàn 01", exact: true }).click();
  await expect.poll(() => edits.length).toBe(1);
  expect(edits[0]).toMatchObject({ p_order_item_id: "noted", p_quantity: 3, p_note: "Less rice" });
  await expect(page.locator(".pos-food-photo")).toBeEnabled();
  await page.locator(".pos-food-photo").click();
  await expect.poll(() => edits.length).toBe(2);
  expect(edits[1]).toMatchObject({ p_order_item_id: "draft", p_quantity: 2, p_note: null });
  await expect(page.locator(".pos-cart-billing")).toContainText("87,50");
  rejectEdit = true;
  await page.locator(".pos-cart-line").nth(1).hover();
  await page.locator(".pos-line-note").nth(1).fill("Unsaved note");
  await page.getByRole("heading", { name: "Bàn 01", exact: true }).click();
  await expect(page.locator(".pos-error")).toContainText("Test save failed");
  await expect(page.locator(".pos-line-note").nth(1)).toHaveValue("Less rice");
  expect(errors).toEqual([]);
});
