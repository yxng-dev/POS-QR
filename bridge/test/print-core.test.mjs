import test from "node:test";
import assert from "node:assert/strict";
import { contentHeightMicrons, localizedItemName, mergeInvoiceItemTranslations, staleBeforeIso, wrapPrintHtml } from "../lib/print-core.mjs";
import { receiptCss, renderJobHtml } from "../lib/receipt-renderer.mjs";

test("uses the localized German item name with a Vietnamese fallback", () => {
  assert.equal(localizedItemName({ name: "Trà bạc hà", name_de: "Minztee" }, "de"), "Minztee");
  assert.equal(localizedItemName({ name: "Trà bạc hà" }, "de"), "Trà bạc hà");
});

test("merges legacy invoice payloads with stored German snapshots", () => {
  const result = mergeInvoiceItemTranslations(
    [{ name: "Trà bạc hà", quantity: 1 }, { name: "Mochi", name_de: "Existing" }],
    [{ item_name: "Trà bạc hà", item_name_de: "Minztee" }, { item_name: "Mochi", item_name_de: "Mochi Mix" }],
  );
  assert.equal(result[0].name_de, "Minztee");
  assert.equal(result[1].name_de, "Existing");
});

test("calculates a bounded dynamic thermal page height", () => {
  assert.equal(contentHeightMicrons(96), 50800);
  assert.equal(contentHeightMicrons(9600), 2000000);
});

test("computes a deterministic stale processing cutoff", () => {
  assert.equal(staleBeforeIso(300000, Date.parse("2026-08-07T10:00:00.000Z")), "2026-08-07T09:55:00.000Z");
});

test("renders localized items with stable flex classes", () => {
  const result = renderJobHtml({
    job_type: "receipt",
    payload: { locale: "de", items: [{ name: "Trà bạc hà", name_de: "Minztee", quantity: 1, line_total: 450 }] },
  }, [{ key: "receipt", value: { default_language: "de", report_blocks: [{ id: "items", type: "items", visible: true }] } }]);
  assert.match(result.html, /Minztee/);
  assert.doesNotMatch(result.html, /Trà bạc hà/);
  assert.match(result.html, /class="item-name"/);
  assert.match(result.html, /class="item-price"/);
});

test("gives every print job a clear localized document title", () => {
  const settings = [{ key: "receipt", value: { default_language: "vi" } }];
  const samples = [
    ["kitchen", "PHIẾU BẾP / BAR"],
    ["provisional", "PHIẾU TẠM TÍNH"],
    ["receipt", "HÓA ĐƠN THANH TOÁN"],
    ["reprint", "BẢN SAO HÓA ĐƠN"],
  ];
  for (const [jobType, title] of samples) {
    const result = renderJobHtml({ job_type: jobType, payload: { order_number: "42", table: "01" } }, settings);
    assert.match(result.html, new RegExp(title));
    assert.match(result.html, new RegExp(`receipt-${jobType}`));
  }
});

test("receipt timestamps default to German local time", () => {
  const result = renderJobHtml({
    job_type: "receipt",
    payload: { paid_at: "2026-09-25T22:30:00.000Z" },
  }, [{ key: "receipt", value: { default_language: "de" } }]);
  assert.match(result.html, /26\.09\.2026.*00:30/);
});

test("renders payment details below the receipt total", () => {
  const result = renderJobHtml({
    job_type: "receipt",
    payload: { payment_method: "cash", cash_given: 2000, change_due: 350, total: 1650 },
  }, [{ key: "receipt", value: { default_language: "vi", report_blocks: [{ id: "total", visible: true }] } }]);
  assert.match(result.html, /Thanh toán/);
  assert.match(result.html, /Tiền khách đưa/);
  assert.match(result.html, /3,50\s*€/);
});

test("omits a zero-value discount row", () => {
  const result = renderJobHtml({
    job_type: "provisional",
    payload: { subtotal: 1650, discount_amount: 0, total: 1650 },
  }, [{ key: "print_template_provisional", value: { report_blocks: [{ id: "discount", label_vi: "Giảm giá", visible: true }] } }]);
  assert.doesNotMatch(result.html, /Giảm giá/);
  assert.doesNotMatch(result.html, /0,00/);
});

test("uses one readable thermal style system across receipt widths", () => {
  const css = receiptCss({ font_size: 99, density: "comfortable" }, "receipt");
  assert.match(css, /font-size:16px/);
  assert.match(css, /font-variant-numeric:tabular-nums/);
  assert.match(css, /\.grand-total/);
  const document = wrapPrintHtml("<article>Bill</article>", 58, css);
  assert.match(document, /width:58mm/);
  assert.match(document, /padding:3\.5mm 3mm/);
});

test("keeps kitchen quantities and notes visually prominent", () => {
  const result = renderJobHtml({
    job_type: "kitchen",
    payload: { locale: "de", quantity: 3, item_name_de: "Lachs Nigiri", note: "Ohne Sesam" },
  }, [{ key: "print_template_kitchen", value: { report_blocks: [{ id: "items", visible: true }] } }]);
  assert.match(result.html, /class="kitchen-quantity">3×/);
  assert.match(result.html, /Ohne Sesam/);
  assert.match(result.css, /font-size:2\.5em/);
});

test("renders a grouped kitchen payload as one ticket with every item", () => {
  const result = renderJobHtml({
    job_type: "kitchen",
    payload: {
      locale: "vi", order_number: "84", table: "01", station: "KITCHEN",
      items: [
        { name: "100. Crispy Tofu Nigiri", name_de: "100. Crispy Tofu Nigiri", quantity: 1 },
        { name: "104. Sake Nigiri", name_de: "104. Sake Nigiri", quantity: 2, note: "Ít wasabi" },
        { name: "107. Ebi Nigiri", name_de: "107. Ebi Nigiri", quantity: 1 },
      ],
    },
  }, [{ key: "print_template_kitchen", value: { report_blocks: [{ id: "items", visible: true }] } }]);
  assert.equal((result.html.match(/class="kitchen-line"/g) || []).length, 3);
  assert.match(result.html, /Crispy Tofu Nigiri/);
  assert.match(result.html, /class="kitchen-quantity">2×/);
  assert.match(result.html, /Ít wasabi/);
  assert.match(result.html, /Ebi Nigiri/);
  assert.equal((result.html.match(/<article/g) || []).length, 1);
});

test("renders grouped kitchen items with German names when locale is de", () => {
  const result = renderJobHtml({
    job_type: "kitchen",
    payload: {
      locale: "de", order_number: "85", table: "02", station: "BAR",
      items: [
        { name: "Trà bạc hà", name_de: "Minztee", quantity: 1 },
        { name: "Cà phê", name_de: "Kaffee", quantity: 3 },
      ],
    },
  }, [{ key: "print_template_kitchen", value: { default_language: "de", report_blocks: [{ id: "items", visible: true }] } }]);
  assert.equal((result.html.match(/class="kitchen-line"/g) || []).length, 2);
  assert.match(result.html, /Minztee/);
  assert.doesNotMatch(result.html, /Trà bạc hà/);
  assert.match(result.html, /class="kitchen-quantity">3×/);
});

test("keeps long restaurant names on one balanced line", () => {
  const result = renderJobHtml({ job_type: "receipt", payload: {} }, [
    { key: "store_profile", value: { name: "humamirestaurant" } },
    { key: "receipt", value: { report_blocks: [{ id: "brand", visible: true }] } },
  ]);
  assert.match(result.html, /class="brand brand-long">humamirestaurant/);
  assert.match(result.css, /\.brand-long\{[^}]*white-space:nowrap/);
  assert.doesNotMatch(result.css, /word-break:break-word/);
});
