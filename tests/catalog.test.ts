import { test } from "node:test";
import assert from "node:assert/strict";
import { freshService } from "./helpers";
import { ApiError } from "../src/errors";

test("seed data loads 12 demo products across categories", () => {
  const service = freshService();
  const page = service.listProducts({ limit: 100 });
  assert.equal(page.total, 12);
  assert.ok(page.items.every((p) => p.name.startsWith("Demo ")));
  assert.ok(page.categories.length >= 5);
});

test("search matches name, description, sku and category", () => {
  const service = freshService();
  assert.equal(service.listProducts({ q: "headphones" }).total, 1);
  assert.equal(service.listProducts({ q: "DEMO-AUD" }).total, 2);
  assert.equal(service.listProducts({ q: "coffee" }).total, 1);
  assert.equal(service.listProducts({ q: "no-such-thing" }).total, 0);
});

test("category filter is case insensitive", () => {
  const service = freshService();
  assert.equal(service.listProducts({ category: "audio" }).total, 2);
  assert.equal(service.listProducts({ category: "AUDIO" }).total, 2);
});

test("sorting by price works both ways", () => {
  const service = freshService();
  const asc = service.listProducts({ sort: "price_asc" }).items;
  const desc = service.listProducts({ sort: "price_desc" }).items;
  assert.ok((asc[0]?.priceCents ?? 0) <= (asc[1]?.priceCents ?? 0));
  assert.equal(asc[0]?.sku, desc[desc.length - 1]?.sku);
});

test("pagination limits and offsets with a stable total", () => {
  const service = freshService();
  const first = service.listProducts({ limit: 5, offset: 0, sort: "name_asc" });
  const second = service.listProducts({ limit: 5, offset: 5, sort: "name_asc" });
  assert.equal(first.items.length, 5);
  assert.equal(second.items.length, 5);
  assert.equal(first.total, 12);
  assert.notEqual(first.items[0]?.id, second.items[0]?.id);
});

test("getProduct resolves by id and by sku, 404s otherwise", () => {
  const service = freshService();
  const bySku = service.getProduct("DEMO-TEC-001");
  assert.equal(service.getProduct(bySku.id).sku, "DEMO-TEC-001");
  assert.throws(() => service.getProduct("missing"), (e: unknown) => e instanceof ApiError && e.status === 404);
});

test("admin can create a product and it appears in the catalog", () => {
  const service = freshService();
  const created = service.createProduct({ sku: "DEMO-NEW-001", name: "Demo Standing Desk", category: "Home", priceCents: 34900, stock: 5 });
  assert.equal(created.stock, 5);
  assert.equal(service.listProducts({ q: "standing desk" }).total, 1);
});

test("duplicate sku is a conflict", () => {
  const service = freshService();
  assert.throws(
    () => service.createProduct({ sku: "DEMO-AUD-001", name: "Copy", category: "Audio", priceCents: 100 }),
    (e: unknown) => e instanceof ApiError && e.status === 409,
  );
});

test("invalid product input is rejected", () => {
  const service = freshService();
  assert.throws(() => service.createProduct({ sku: "bad sku!", name: "X", category: "Tech", priceCents: 100 }), ApiError);
  assert.throws(() => service.createProduct({ sku: "OK-1", name: "X", category: "Tech", priceCents: -5 }), ApiError);
  assert.throws(() => service.createProduct({ sku: "OK-2", name: "", category: "Tech", priceCents: 100 }), ApiError);
});

test("admin can update price and deactivate a product", () => {
  const service = freshService();
  const updated = service.updateProduct("DEMO-BOO-002", { priceCents: 999, active: false });
  assert.equal(updated.priceCents, 999);
  assert.equal(service.listProducts({ q: "sketchbook" }).total, 0);
  assert.equal(service.listProducts({ q: "sketchbook", includeInactive: true }).total, 1);
});

test("adjustStock moves stock and records an audit movement", () => {
  const service = freshService();
  const before = service.getProduct("DEMO-KIT-002").stock;
  const after = service.adjustStock("DEMO-KIT-002", 10, "restock");
  assert.equal(after.stock, before + 10);
  const movements = service.listStockMovements(after.id);
  assert.equal(movements[0]?.delta, 10);
  assert.equal(movements[0]?.reason, "restock");
});

test("adjustStock cannot drive stock below zero", () => {
  const service = freshService();
  assert.throws(() => service.adjustStock("DEMO-KIT-002", -999), ApiError);
  assert.equal(service.getProduct("DEMO-KIT-002").stock, 3);
});

test("in stock filter hides sold out products", () => {
  const service = freshService();
  service.adjustStock("DEMO-KIT-002", -3, "sell out for test");
  assert.equal(service.listProducts({ q: "bottle" }).total, 1);
  assert.equal(service.listProducts({ q: "bottle", inStockOnly: true }).total, 0);
});
