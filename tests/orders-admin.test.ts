import { test } from "node:test";
import assert from "node:assert/strict";
import { checkoutWith, freshService } from "./helpers";
import { ApiError } from "../src/errors";

test("order tracking requires the checkout email", () => {
  const service = freshService();
  const order = checkoutWith(service, "DEMO-BOO-001");
  assert.equal(service.trackOrder(order.id, "DEMO@example.com").id, order.id);
  assert.throws(() => service.trackOrder(order.id, "someone-else@example.com"),
    (e: unknown) => e instanceof ApiError && e.status === 404);
});

test("customers can list their orders by email", () => {
  const service = freshService();
  checkoutWith(service, "DEMO-BOO-001");
  checkoutWith(service, "DEMO-BOO-002");
  assert.equal(service.listOrdersByEmail("demo@example.com").length, 2);
  assert.equal(service.listOrdersByEmail("nobody@example.com").length, 0);
});

test("status flow placed to paid to shipped to delivered records every event", () => {
  const service = freshService();
  const order = checkoutWith(service, "DEMO-BOO-001");
  service.transitionOrder(order.id, "paid");
  service.transitionOrder(order.id, "shipped");
  const delivered = service.transitionOrder(order.id, "delivered");
  assert.equal(delivered.status, "delivered");
  assert.deepEqual(delivered.events.map((e) => e.status), ["placed", "paid", "shipped", "delivered"]);
});

test("skipping or reversing status steps is rejected", () => {
  const service = freshService();
  const order = checkoutWith(service, "DEMO-BOO-001");
  assert.throws(() => service.transitionOrder(order.id, "shipped"), /cannot move from placed to shipped/);
  assert.throws(() => service.transitionOrder(order.id, "delivered"), ApiError);
  service.transitionOrder(order.id, "paid");
  assert.throws(() => service.transitionOrder(order.id, "placed"), ApiError);
});

test("cancelling an order restocks every item", () => {
  const service = freshService();
  const order = checkoutWith(service, "DEMO-KIT-002", 2); // stock 3 -> 1
  assert.equal(service.getProduct("DEMO-KIT-002").stock, 1);
  const cancelled = service.cancelOrder(order.id);
  assert.equal(cancelled.status, "cancelled");
  assert.equal(service.getProduct("DEMO-KIT-002").stock, 3);
});

test("a shipped order cannot be cancelled", () => {
  const service = freshService();
  const order = checkoutWith(service, "DEMO-BOO-001");
  service.transitionOrder(order.id, "paid");
  service.transitionOrder(order.id, "shipped");
  assert.throws(() => service.cancelOrder(order.id), ApiError);
});

test("admin order list filters by status", () => {
  const service = freshService();
  const a = checkoutWith(service, "DEMO-BOO-001");
  checkoutWith(service, "DEMO-BOO-002");
  service.transitionOrder(a.id, "paid");
  assert.equal(service.listOrders("paid").length, 1);
  assert.equal(service.listOrders("placed").length, 1);
  assert.equal(service.listOrders().length, 2);
});

test("sales summary aggregates revenue, units, categories and top products", () => {
  const service = freshService();
  checkoutWith(service, "DEMO-AUD-001", 1); // 12999 + tax, free shipping
  checkoutWith(service, "DEMO-BOO-002", 2); // 2998 + tax + shipping
  const summary = service.salesSummary();
  assert.equal(summary.orderCount, 2);
  assert.equal(summary.cancelledCount, 0);
  assert.equal(summary.unitsSold, 3);
  assert.ok(summary.revenueCents > 12999 + 2998);
  assert.equal(summary.averageOrderCents, Math.round(summary.revenueCents / 2));
  assert.equal(summary.byStatus.placed, 2);
  assert.equal(summary.topProducts[0]?.sku, "DEMO-BOO-002");
  assert.ok(summary.revenueByCategory.some((c) => c.category === "Audio"));
});

test("cancelled orders are excluded from revenue and units", () => {
  const service = freshService();
  const kept = checkoutWith(service, "DEMO-BOO-001", 1);
  const dropped = checkoutWith(service, "DEMO-AUD-001", 1);
  service.cancelOrder(dropped.id);
  const summary = service.salesSummary();
  assert.equal(summary.orderCount, 2);
  assert.equal(summary.cancelledCount, 1);
  assert.equal(summary.revenueCents, kept.totals.totalCents);
  assert.equal(summary.unitsSold, 1);
});

test("sales summary flags low stock products", () => {
  const service = freshService();
  const summary = service.salesSummary(5);
  assert.ok(summary.lowStock.some((p) => p.sku === "DEMO-KIT-002")); // stock 3
  assert.ok(!summary.lowStock.some((p) => p.sku === "DEMO-BOO-002")); // stock 90
  assert.equal(summary.productCount, 12);
});

test("empty store summary is all zeros, not an error", () => {
  const service = freshService();
  const summary = service.salesSummary();
  assert.equal(summary.orderCount, 0);
  assert.equal(summary.revenueCents, 0);
  assert.equal(summary.averageOrderCents, 0);
  assert.deepEqual(summary.topProducts, []);
});
