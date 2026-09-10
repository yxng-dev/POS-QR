import { test, expect, type Page } from "@playwright/test";

const tableToken = "10000000-0000-4000-8000-000000000001";
const secondTableToken = "10000000-0000-4000-8000-000000000002";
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
      if (resource === failingResource && failing) return route.fulfill({ status: 400, json: { code: "42703", message: "operational data unavailable" } });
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


const deviceToken = "ab".repeat(32);
const tabletState = () => ({ state: "open", table_number: "01", table_status: "occupied", session_id: sessionId, session_nonce: nonce,
  guest_count: 2, round_item_limit: 10, expires_at: new Date(Date.now() + 3600_000).toISOString(), server_time: new Date().toISOString(), items: [] });
async function seedTablet(page: Page) {
  await page.addInitScript(token => {
    if (!sessionStorage.getItem("humami-tablet-device")) sessionStorage.setItem("humami-tablet-device", token);
  }, deviceToken);
}

for (const size of [{width:390,height:844}, {width:1024,height:768}]) {
  test(`tablet menu and full cart order without QR at ${size.width}px`, async ({page}, testInfo) => {
    await page.setViewportSize(size); await isolateNetwork(page); await seedTablet(page);
    const orderCalls: Record<string,unknown>[] = [];
    await page.route("http://127.0.0.1:3218/rest/v1/rpc/tablet_operation", route => {
      const body=route.request().postDataJSON();
      expect(body.p_device_token).toBe(deviceToken);
      if(body.p_action === "order") { orderCalls.push(body); return route.fulfill({json:{order_id:"order-1"}}); }
      return route.fulfill({json:tabletState()});
    });
    await page.goto("/tablet");
    await expect(page.getByRole("heading",{name:"Test sushi"})).toBeVisible();
    await expect(page.getByLabel("Mã lượt khách")).toHaveCount(0);
    await page.getByRole("button",{name:"Danh mục và ngôn ngữ"}).click();
    await expect(page.locator('a[href="/tablet/setup"]')).toHaveCount(0);
    await page.getByRole("button",{name:"Đóng",exact:true}).click();
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    await page.screenshot({path:testInfo.outputPath("tablet-menu.png"),fullPage:true});
    await page.getByLabel("Thêm Test sushi",{exact:true}).click();
    await page.getByRole("button",{name:/Xem giỏ/}).click();
    const cart=page.getByRole("dialog",{name:"Giỏ hàng",exact:true});
    await expect(cart).toBeVisible();
    await cart.getByLabel("Ghi chú Test sushi").fill("Không wasabi");
    await page.screenshot({path:testInfo.outputPath("tablet-cart.png"),fullPage:true});
    await cart.getByRole("button",{name:"Gọi món",exact:true}).click();
    await expect.poll(()=>orderCalls.length).toBe(1);
    expect(orderCalls[0]).toMatchObject({p_action:"order",p_expected_session_id:sessionId,p_expected_session_nonce:nonce,p_items:[{menu_item_id:menu.id,quantity:1,note:"Không wasabi"}]});
    await expect(page.getByRole("dialog",{name:"Đơn hàng",exact:true})).toBeVisible();
  });
}

test("tablet search, empty history and staff calls use the new guest layout", async ({page},testInfo) => {
  await page.setViewportSize({width:768,height:1024}); await isolateNetwork(page); await seedTablet(page);
  const calls: Record<string,unknown>[]=[]; let fail=true;
  await page.route("http://127.0.0.1:3218/rest/v1/rpc/tablet_operation", route=>{
    const body=route.request().postDataJSON();
    if(body.p_action==="service") { calls.push(body); return route.fulfill(fail ? {status:400,json:{message:"RATE_LIMITED"}} : {json:{request_id:"r1"}}); }
    return route.fulfill({json:tabletState()});
  });
  await page.goto("/tablet");
  await page.getByRole("button",{name:"Đồ uống",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Test sushi"})).toBeHidden();
  await page.getByRole("button",{name:"Tìm kiếm",exact:true}).click();
  const search=page.getByRole("dialog",{name:"Tìm kiếm",exact:true});
  await expect(search.getByText("Vui lòng nhập từ khóa để tìm kiếm")).toBeVisible();
  await page.screenshot({path:testInfo.outputPath("tablet-search-empty.png"),fullPage:true});
  await search.getByLabel("Tìm kiếm sản phẩm").fill("sushi");
  await expect(search.getByRole("heading",{name:"Test sushi"})).toBeVisible();
  await search.getByRole("button",{name:"Đóng",exact:true}).click();
  await page.getByRole("button",{name:"Đơn hàng",exact:true}).click();
  const history=page.getByRole("dialog",{name:"Đơn hàng",exact:true});
  await expect(history.getByText("Bạn chưa gọi món nào!")).toBeVisible();
  await page.screenshot({path:testInfo.outputPath("tablet-history-empty.png"),fullPage:true});
  await history.getByRole("button",{name:"Về thực đơn"}).click();
  await page.getByRole("button",{name:"Gọi nhân viên",exact:true}).click();
  const service=page.getByRole("dialog",{name:"Gọi nhân viên",exact:true});
  await service.getByLabel("Nội dung yêu cầu").fill("Thêm nước");
  const serviceBounds=await service.boundingBox();
  expect(serviceBounds!.height).toBeLessThan(500);
  expect(serviceBounds!.y).toBeGreaterThan(150);
  await page.screenshot({path:testInfo.outputPath("tablet-service.png"),fullPage:true});
  await service.getByRole("button",{name:"Gửi yêu cầu"}).click();
  await expect(service.getByRole("alert")).toContainText("60 giây");
  fail=false;
  await service.getByRole("button",{name:"Gửi yêu cầu"}).click();
  await expect(service).toBeHidden();
  expect(calls.at(-1)).toMatchObject({p_action:"service",p_expected_session_id:sessionId,p_expected_session_nonce:nonce,p_message:"Thêm nước"});
});

test("tablet session turnover and revocation clear the old cart", async ({page}) => {
  await isolateNetwork(page); await seedTablet(page);
  let state=tabletState(); let revoked=false;
  await page.route("http://127.0.0.1:3218/rest/v1/rpc/tablet_operation",route=>route.fulfill(revoked?{status:400,json:{message:"TABLET_NOT_AUTHORIZED"}}:{json:state}));
  await page.goto("/tablet"); await page.getByLabel("Thêm Test sushi",{exact:true}).click();
  state={...tabletState(),session_id:"90000000-0000-4000-8000-000000000001"};
  await expect(page.getByRole("button",{name:/Xem giỏ/})).toBeHidden({timeout:10000});
  await page.getByLabel("Thêm Test sushi",{exact:true}).click();
  revoked=true;
  await expect(page.getByRole("heading",{name:"Tablet chưa được cấp quyền"})).toBeVisible({timeout:10000});
  await expect(page.locator('a[href="/tablet/setup"]')).toHaveCount(0);
  await expect(page.getByRole("button",{name:/Xem giỏ/})).toBeHidden();
});

test("a table that is not open shows only customer guidance", async ({page})=>{
  await isolateNetwork(page); await seedTablet(page);
  await page.route("http://127.0.0.1:3218/rest/v1/rpc/tablet_operation",route=>route.fulfill({json:{...tabletState(),state:"not_open",table_status:"available",session_id:null,session_nonce:null}}));
  await page.goto("/tablet");
  await expect(page.getByRole("heading",{name:"Không thể gọi món lúc này"})).toBeVisible();
  await expect(page.getByText("Bàn 01 chưa được nhân viên mở")).toBeVisible();
  await expect(page.getByText("TABLE_NOT_OPEN")).toHaveCount(0);
  await expect(page.locator('a[href="/tablet/setup"]')).toHaveCount(0);
});

test("unconfigured devices require staff setup and legacy QR routes are removed", async ({page})=>{
  await isolateNetwork(page);
  await page.addInitScript(token=>localStorage.setItem("humami-tablet-device",token),deviceToken);
  await page.goto("/tablet");
  await expect(page.getByRole("heading",{name:"Tablet chưa được thiết lập"})).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>localStorage.getItem("humami-tablet-device"))).toBeNull();
  await page.getByRole("link",{name:"Thiết lập dành cho nhân viên"}).click();
  await expect(page.getByLabel("Mật khẩu",{exact:true})).toBeVisible();
  await expect(page.locator('a[href="/tablet"]')).toHaveCount(0);
  const languageButtons=page.getByRole("group",{name:"Chọn ngôn ngữ"}).getByRole("button");
  await expect(languageButtons).toHaveCount(2);
  await expect(languageButtons.nth(0)).toHaveCSS("background-color","rgb(18, 174, 54)");
  await expect(languageButtons.nth(1)).toHaveCSS("background-color","rgba(0, 0, 0, 0)");
  expect((await languageButtons.nth(0).boundingBox())!.height).toBeLessThan(40);
  expect((await languageButtons.nth(1).boundingBox())!.height).toBeLessThan(40);
  const response=await page.goto(`/order/${tableToken}`);
  expect(response?.status()).toBe(404);
  expect((await page.request.post("/api/guest/payment-request",{data:{}})).status()).toBe(404);
});

test("language selection reloads the page and keeps the complete locale", async ({page})=>{
  await isolateNetwork(page);
  await page.addInitScript(() => {
    const loads=Number(sessionStorage.getItem("language-test-loads") ?? "0");
    sessionStorage.setItem("language-test-loads", String(loads + 1));
  });
  await page.goto("/tablet/setup");
  await expect(page.getByRole("heading",{name:"Thiết lập tablet"})).toBeVisible();
  const reloaded=page.waitForNavigation({waitUntil:"domcontentloaded"});
  await page.getByRole("button",{name:"Chuyển sang tiếng Đức"}).click();
  await expect(page.getByRole("status")).toContainText("Sprache wird auf Deutsch umgestellt");
  await reloaded;
  await expect(page.getByRole("heading",{name:"Tablet einrichten"})).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang","de");
  expect(await page.evaluate(()=>localStorage.getItem("humami-locale"))).toBe("de");
  await expect.poll(()=>page.evaluate(()=>sessionStorage.getItem("language-test-loads"))).toBe("2");
  expect(await page.evaluate(()=>(performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined)?.type)).toBe("reload");
  await page.goto("/tablet");
  await expect(page.getByRole("heading",{name:"Tablet noch nicht eingerichtet"})).toBeVisible();
  await expect(page.getByRole("link",{name:"Einrichtung für Personal"})).toBeVisible();
});

test("tablet menu failures never display demo dishes and can retry an empty catalog", async ({page})=>{
  await isolateNetwork(page); await seedTablet(page);
  let fail=true;
  await page.route("**/api/menu",route=>route.fulfill(fail?{status:502,json:{}}:{json:{categories:[],menu:[],buffetGuestTypes:[]}}));
  await page.route("http://127.0.0.1:3218/rest/v1/rpc/tablet_operation",route=>route.fulfill({json:tabletState()}));
  await page.goto("/tablet");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Chưa tải được thực đơn");
  await expect(page.getByRole("heading",{name:"Humami Omakase 8"})).toHaveCount(0);
  fail=false;
  await page.getByRole("button",{name:"Tải lại thực đơn"}).click();
  await expect(page.getByText("Không có món trong danh mục này.")).toBeVisible();
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
});

test("tablet requests never inherit a staff session and payment clears the cart", async ({page})=>{
  await isolateNetwork(page); await mockStaffSession(page); await seedTablet(page);
  let paid=false;
  await page.route("http://127.0.0.1:3218/rest/v1/rpc/tablet_operation",route=>{
    expect(route.request().headers().authorization).toBe("Bearer e2e-publishable-key");
    return route.fulfill({json:{...tabletState(),state:paid?"payment_pending":"open"}});
  });
  await page.route("**/api/tablet/payment-request",route=>{
    expect(route.request().postDataJSON()).toEqual({deviceToken,expectedSessionId:sessionId,expectedSessionNonce:nonce});
    paid=true;
    return route.fulfill({json:{ok:true}});
  });
  await page.goto("/tablet");
  await page.getByLabel("Thêm Test sushi",{exact:true}).click();
  await page.getByRole("button",{name:"Gọi thanh toán",exact:true}).click();
  await page.getByRole("button",{name:"Xác nhận thanh toán",exact:true}).click();
  await expect(page.getByRole("heading",{name:"Đã gửi yêu cầu thanh toán"})).toBeVisible();
  await expect(page.getByRole("button",{name:/Xem giỏ/})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Gọi thanh toán",exact:true})).toBeDisabled();
});

test("staff provisioning gives separate browser tabs separate table tokens", async ({page})=>{
  await isolateNetwork(page);
  await seedTablet(page);
  await page.addInitScript(({tableId,token}) => localStorage.setItem(`humami-tablet-device:${tableId}`,token), {tableId:tableToken,token:deviceToken});
  const tableOneTab=await page.context().newPage();
  await tableOneTab.goto("/tablet/setup");
  await tableOneTab.evaluate(token=>sessionStorage.setItem("humami-tablet-device",token),deviceToken);
  const user={id:"50000000-0000-4000-8000-000000000001",email:"test@staff.invalid",role:"authenticated",aud:"authenticated",app_metadata:{},user_metadata:{}};
  let configured: Record<string,unknown> | null=null;
  await page.route("http://127.0.0.1:3218/auth/v1/**",route=>route.request().url().includes("token")?route.fulfill({json:{access_token:"test-access",refresh_token:"test-refresh",token_type:"bearer",expires_in:3600,user}}):route.fulfill({json:{}}));
  await page.route("http://127.0.0.1:3218/rest/v1/**",route=>{
    const path=new URL(route.request().url()).pathname;
    if(path.endsWith("/staff"))return route.fulfill({json:{role:"admin",is_active:true}});
    if(path.endsWith("/restaurant_tables"))return route.fulfill({json:[{id:tableToken,number:"01",status:"occupied"},{id:secondTableToken,number:"02",status:"occupied"}]});
    if(path.endsWith("/configure_ordering_tablet")){configured=route.request().postDataJSON();return route.fulfill({json:"device-id"});}
    if(path.endsWith("/tablet_operation"))return route.fulfill({json:tabletState()});
    return route.abort();
  });
  await page.goto(`/tablet/setup?table=${secondTableToken}`);
  await page.getByLabel("Tài khoản nhân viên").fill("admin");
  await page.getByLabel("Mật khẩu",{exact:true}).fill("test-only-password");
  await page.getByRole("button",{name:"Xác thực nhân viên"}).click();
  await expect(page.getByLabel("Bàn sử dụng")).toHaveValue(secondTableToken);
  await expect(page.locator('a[href="/tablet"]')).toHaveCount(0);
  await page.getByLabel("Tên thiết bị").fill("Tablet bàn 02");
  await page.getByRole("button",{name:"Lưu & mở chế độ khách"}).click();
  await expect(page).toHaveURL(/\/tablet$/);
  const configuredRequest = configured as unknown as Record<string,unknown>;
  expect(configuredRequest).toMatchObject({p_name:"Tablet bàn 02",p_table_id:secondTableToken});
  const configuredToken = configuredRequest.p_device_token as string;
  expect(configuredToken).toMatch(/^[0-9a-f]{64}$/);
  expect(configuredToken).not.toBe(deviceToken);
  expect(await page.evaluate(()=>sessionStorage.getItem("humami-tablet-device"))).toBe(configuredToken);
  expect(await page.evaluate(id=>localStorage.getItem(`humami-tablet-device:${id}`),tableToken)).toBe(deviceToken);
  expect(await page.evaluate(id=>localStorage.getItem(`humami-tablet-device:${id}`),secondTableToken)).toBe(configuredToken);
  expect(await page.evaluate(()=>localStorage.getItem("humami-tablet-device"))).toBeNull();
  expect(await tableOneTab.evaluate(()=>sessionStorage.getItem("humami-tablet-device"))).toBe(deviceToken);
  expect(await page.evaluate(()=>Object.keys(localStorage).filter(key=>key.includes("auth-token")||key==="humami-tablet-setup"))).toEqual([]);
  await tableOneTab.close();
});

test("POS starts with no saved table and edits only the selected draft row", async ({ page }) => {
  await isolateNetwork(page);
  const staff = await mockStaffSession(page);
  const table = { id: tableToken, number: "01", label: "", capacity: 4, status: "occupied", sort_order: 0 };
  const line = { menu_item_id: menu.id, menu_item: menu, custom_name: null, custom_name_de: null, custom_item_type: null, custom_kitchen_category: null, unit_price: 1250, note: null };
  const order = { id: "order-1", table_id: tableToken, session_id: sessionId, order_number: 1, status: "pending", created_at: new Date().toISOString(),
    session: { id: sessionId, guest_count: 2, is_buffet: false },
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
  await expect(page.locator(".pos-cart-head")).toContainText("Bàn 01");
  await expect(page.locator(".pos-cart-head")).not.toContainText("Mã QR");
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
