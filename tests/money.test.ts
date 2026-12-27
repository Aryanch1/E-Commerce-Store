import { test } from "node:test";
import assert from "node:assert/strict";
import { computeTotals, dollarsToCents, formatCents } from "../src/money";
import type { DiscountCode } from "../src/types";

const code = (partial: Partial<DiscountCode>): DiscountCode => ({
  code: "TEST", kind: "percent", value: 10, minSubtotalCents: 0, active: true, description: "", ...partial,
});

test("formatCents renders dollars and cents", () => {
  assert.equal(formatCents(0), "$0.00");
  assert.equal(formatCents(12999), "$129.99");
  assert.equal(formatCents(100000), "$1,000.00");
  assert.equal(formatCents(-500), "-$5.00");
});

test("dollarsToCents parses exact amounts without float drift", () => {
  assert.equal(dollarsToCents("19.99"), 1999);
  assert.equal(dollarsToCents(0.1 + 0.2), 30);
  assert.equal(dollarsToCents("$7"), 700);
  assert.equal(dollarsToCents("7.5"), 750);
  assert.throws(() => dollarsToCents("abc"));
});

test("empty cart totals are all zero with no shipping", () => {
  const t = computeTotals([], null);
  assert.equal(t.totalCents, 0);
  assert.equal(t.shippingCents, 0);
  assert.equal(t.itemCount, 0);
});

test("tax is 8 percent of the subtotal and shipping is flat under the threshold", () => {
  const t = computeTotals([{ unitPriceCents: 1000, quantity: 2 }], null);
  assert.equal(t.subtotalCents, 2000);
  assert.equal(t.taxCents, 160);
  assert.equal(t.shippingCents, 699);
  assert.equal(t.totalCents, 2859);
  assert.equal(t.amountToFreeShippingCents, 5500);
});

test("shipping is free at exactly the 75 dollar threshold", () => {
  const t = computeTotals([{ unitPriceCents: 7500, quantity: 1 }], null);
  assert.equal(t.shippingCents, 0);
  assert.equal(t.amountToFreeShippingCents, 0);
});

test("percent discount reduces the taxable amount", () => {
  const t = computeTotals([{ unitPriceCents: 10000, quantity: 1 }], code({ value: 10 }));
  assert.equal(t.discountCents, 1000);
  assert.equal(t.taxCents, 720);
  assert.equal(t.shippingCents, 0); // 9000 after discount still clears the threshold
  assert.equal(t.totalCents, 9720);
});

test("fixed discount never exceeds the subtotal", () => {
  const t = computeTotals([{ unitPriceCents: 500, quantity: 1 }], code({ kind: "fixed", value: 1500 }));
  assert.equal(t.discountCents, 500);
  assert.equal(t.taxCents, 0);
  assert.equal(t.totalCents, 699); // shipping only
});

test("discount below its minimum subtotal gives nothing", () => {
  const t = computeTotals([{ unitPriceCents: 5000, quantity: 1 }], code({ value: 20, minSubtotalCents: 10000 }));
  assert.equal(t.discountCents, 0);
});

test("free shipping code zeroes shipping without touching the subtotal", () => {
  const t = computeTotals([{ unitPriceCents: 1000, quantity: 1 }], code({ kind: "free_shipping", value: 0 }));
  assert.equal(t.discountCents, 0);
  assert.equal(t.shippingCents, 0);
  assert.equal(t.totalCents, 1080);
});

test("inactive discount code gives nothing", () => {
  const t = computeTotals([{ unitPriceCents: 10000, quantity: 1 }], code({ active: false }));
  assert.equal(t.discountCents, 0);
});
