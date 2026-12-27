import { test } from "node:test";
import assert from "node:assert/strict";
import { freshService } from "./helpers";
import { ApiError } from "../src/errors";

test("new cart is open and empty with zero totals", () => {
  const service = freshService();
  const cart = service.createCart();
  assert.equal(cart.status, "open");
  assert.equal(cart.items.length, 0);
  assert.equal(cart.totals.totalCents, 0);
});

test("adding the same product twice merges quantities", () => {
  const service = freshService();
  const cart = service.createCart();
  service.addToCart(cart.id, "DEMO-BOO-002", 1);
  const updated = service.addToCart(cart.id, "DEMO-BOO-002", 2);
  assert.equal(updated.items.length, 1);
  assert.equal(updated.items[0]?.quantity, 3);
  assert.equal(updated.totals.subtotalCents, 3 * 1499);
});

test("cart totals include tax and shipping", () => {
  const service = freshService();
  const cart = service.createCart();
  const updated = service.addToCart(cart.id, "DEMO-BOO-002", 1); // $14.99
  assert.equal(updated.totals.subtotalCents, 1499);
  assert.equal(updated.totals.taxCents, 120); // round(1499 * 0.08)
  assert.equal(updated.totals.shippingCents, 699);
  assert.equal(updated.totals.totalCents, 1499 + 120 + 699);
});

test("adding more than stock is rejected with the available count", () => {
  const service = freshService();
  const cart = service.createCart();
  assert.throws(
    () => service.addToCart(cart.id, "DEMO-KIT-002", 4), // stock is 3
    (e: unknown) => e instanceof ApiError && e.status === 409 && /Only 3/.test(e.message),
  );
});

test("set quantity to zero removes the line, clear empties the cart", () => {
  const service = freshService();
  const cart = service.createCart();
  service.addToCart(cart.id, "DEMO-BOO-001", 1);
  service.addToCart(cart.id, "DEMO-BOO-002", 1);
  assert.equal(service.setCartItemQuantity(cart.id, "DEMO-BOO-001", 0).items.length, 1);
  const cleared = service.clearCart(cart.id);
  assert.equal(cleared.items.length, 0);
  assert.equal(cleared.discountCode, null);
});

test("percent discount code applies and shows in totals", () => {
  const service = freshService();
  const cart = service.createCart();
  service.addToCart(cart.id, "DEMO-AUD-001", 1); // $129.99
  const updated = service.applyDiscount(cart.id, "welcome10"); // case insensitive
  assert.equal(updated.discountCode, "WELCOME10");
  assert.equal(updated.totals.discountCents, 1300); // round(12999 * 0.10)
  assert.equal(updated.totals.shippingCents, 0);
});

test("discount code with an unmet minimum is rejected with a clear message", () => {
  const service = freshService();
  const cart = service.createCart();
  service.addToCart(cart.id, "DEMO-BOO-002", 1);
  assert.throws(() => service.applyDiscount(cart.id, "SAVE20"), /at least 100\.00/);
});

test("unknown discount code is rejected", () => {
  const service = freshService();
  const cart = service.createCart();
  assert.throws(() => service.applyDiscount(cart.id, "NOPE"), ApiError);
});

test("free shipping code removes the shipping charge", () => {
  const service = freshService();
  const cart = service.createCart();
  service.addToCart(cart.id, "DEMO-BOO-002", 1);
  const updated = service.applyDiscount(cart.id, "FREESHIP");
  assert.equal(updated.totals.shippingCents, 0);
  assert.equal(updated.totals.discountCents, 0);
});

test("removing a discount restores full totals", () => {
  const service = freshService();
  const cart = service.createCart();
  service.addToCart(cart.id, "DEMO-AUD-001", 1);
  service.applyDiscount(cart.id, "WELCOME10");
  const updated = service.removeDiscount(cart.id);
  assert.equal(updated.discountCode, null);
  assert.equal(updated.totals.discountCents, 0);
});

test("inactive products cannot be added to a cart", () => {
  const service = freshService();
  service.updateProduct("DEMO-BOO-001", { active: false });
  const cart = service.createCart();
  assert.throws(() => service.addToCart(cart.id, "DEMO-BOO-001", 1), ApiError);
});

test("unknown cart is a 404", () => {
  const service = freshService();
  assert.throws(() => service.getCart("cart_missing"), (e: unknown) => e instanceof ApiError && e.status === 404);
});
