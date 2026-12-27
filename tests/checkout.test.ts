import { test } from "node:test";
import assert from "node:assert/strict";
import { CUSTOMER, checkoutWith, freshService } from "./helpers";
import { ApiError } from "../src/errors";

test("checkout creates a placed order with frozen totals and a timeline event", () => {
  const service = freshService();
  const order = checkoutWith(service, "DEMO-AUD-001", 1);
  assert.equal(order.status, "placed");
  assert.equal(order.items.length, 1);
  assert.equal(order.totals.subtotalCents, 12999);
  assert.equal(order.totals.totalCents, 12999 + 1040); // 8% tax, free shipping
  assert.deepEqual(order.events.map((e) => e.status), ["placed"]);
  assert.equal(order.customer.email, "demo@example.com");
});

test("checkout decrements stock and records the movement", () => {
  const service = freshService();
  const order = checkoutWith(service, "DEMO-AUD-001", 2);
  assert.equal(service.getProduct("DEMO-AUD-001").stock, 22);
  const movements = service.listStockMovements(service.getProduct("DEMO-AUD-001").id);
  assert.equal(movements[0]?.delta, -2);
  assert.match(movements[0]?.reason ?? "", new RegExp(order.id));
});

test("checkout converts the cart so it cannot be reused", () => {
  const service = freshService();
  const cart = service.createCart();
  service.addToCart(cart.id, "DEMO-BOO-001", 1);
  service.checkout(cart.id, CUSTOMER);
  assert.equal(service.getCart(cart.id).status, "converted");
  assert.throws(() => service.addToCart(cart.id, "DEMO-BOO-001", 1), ApiError);
  assert.throws(() => service.checkout(cart.id, CUSTOMER), ApiError);
});

test("empty cart checkout is rejected", () => {
  const service = freshService();
  const cart = service.createCart();
  assert.throws(() => service.checkout(cart.id, CUSTOMER), /empty cart/);
});

test("checkout validates customer details and card last4", () => {
  const service = freshService();
  const cart = service.createCart();
  service.addToCart(cart.id, "DEMO-BOO-001", 1);
  assert.throws(() => service.checkout(cart.id, { customer: { ...CUSTOMER.customer, email: "not-an-email" } }), ApiError);
  assert.throws(() => service.checkout(cart.id, { ...CUSTOMER, cardLast4: "4242424242424242" }), /never send a full card number/);
  assert.throws(() => service.checkout(cart.id, { customer: { ...CUSTOMER.customer, name: " " } }), ApiError);
});

test("no oversell: the second checkout for the last units fails and stock never goes negative", () => {
  const service = freshService();
  // Bottle stock is 3. Two carts each hold 2; only the first checkout can win.
  const cartA = service.createCart();
  const cartB = service.createCart();
  service.addToCart(cartA.id, "DEMO-KIT-002", 2);
  service.addToCart(cartB.id, "DEMO-KIT-002", 2);
  service.checkout(cartA.id, CUSTOMER);
  assert.equal(service.getProduct("DEMO-KIT-002").stock, 1);
  assert.throws(
    () => service.checkout(cartB.id, CUSTOMER),
    (e: unknown) => e instanceof ApiError && e.status === 409,
  );
  assert.equal(service.getProduct("DEMO-KIT-002").stock, 1); // unchanged after the failed checkout
  assert.equal(service.listOrders().length, 1); // no half created order
});

test("failed checkout rolls back every line, not just the short one", () => {
  const service = freshService();
  const cart = service.createCart();
  service.addToCart(cart.id, "DEMO-AUD-001", 1);
  service.addToCart(cart.id, "DEMO-KIT-002", 3);
  service.adjustStock("DEMO-KIT-002", -2, "someone else bought them"); // stock now 1
  assert.throws(() => service.checkout(cart.id, CUSTOMER), ApiError);
  assert.equal(service.getProduct("DEMO-AUD-001").stock, 24); // untouched
  assert.equal(service.listOrders().length, 0);
});

test("idempotency key returns the same order instead of double charging stock", () => {
  const service = freshService();
  const cart = service.createCart();
  service.addToCart(cart.id, "DEMO-BOO-001", 1);
  const first = service.checkout(cart.id, { ...CUSTOMER, idempotencyKey: "retry-1" });
  const second = service.checkout(cart.id, { ...CUSTOMER, idempotencyKey: "retry-1" });
  assert.equal(first.id, second.id);
  assert.equal(service.getProduct("DEMO-BOO-001").stock, 59);
  assert.equal(service.listOrders().length, 1);
});

test("order line prices are snapshots, immune to later price changes", () => {
  const service = freshService();
  const order = checkoutWith(service, "DEMO-BOO-001", 1);
  service.updateProduct("DEMO-BOO-001", { priceCents: 99999 });
  const reloaded = service.getOrder(order.id);
  assert.equal(reloaded.items[0]?.unitPriceCents, 2899);
  assert.equal(reloaded.totals.subtotalCents, 2899);
});

test("discount applied in the cart carries into the order", () => {
  const service = freshService();
  const cart = service.createCart();
  service.addToCart(cart.id, "DEMO-TEC-002", 1); // $149.99
  service.applyDiscount(cart.id, "FLAT15");
  const order = service.checkout(cart.id, CUSTOMER);
  assert.equal(order.discountCode, "FLAT15");
  assert.equal(order.totals.discountCents, 1500);
});
