import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { Store } from "../src/store";
import { ShopService } from "../src/service";
import { createShopServer } from "../src/server";
import { CUSTOMER } from "./helpers";

let server: Server;
let base: string;

before(async () => {
  server = createShopServer(new ShopService(new Store(":memory:")), { adminToken: "test-admin" });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function call(path: string, init: RequestInit = {}): Promise<{ status: number; body: any }> {
  const res = await fetch(base + path, {
    ...init,
    headers: { "content-type": "application/json", ...(init.headers as Record<string, string> | undefined) },
  });
  const text = await res.text();
  let body: unknown = text;
  try { body = JSON.parse(text); } catch { /* html */ }
  return { status: res.status, body };
}

test("health endpoint and web client are served", async () => {
  const health = await call("/api/health");
  assert.equal(health.status, 200);
  assert.equal(health.body.ok, true);
  const home = await fetch(base + "/");
  assert.equal(home.status, 200);
  assert.match(await home.text(), /E-Commerce Store/);
});

test("catalog API supports search and category filters", async () => {
  const all = await call("/api/products");
  assert.equal(all.body.total, 12);
  const audio = await call("/api/products?category=Audio");
  assert.equal(audio.body.total, 2);
  const search = await call("/api/products?q=keyboard");
  assert.equal(search.body.items[0].sku, "DEMO-TEC-001");
});

test("full HTTP flow: cart, discount, checkout, tracking, admin summary", async () => {
  const cart = (await call("/api/carts", { method: "POST", body: "{}" })).body;
  const added = await call(`/api/carts/${cart.id}/items`, {
    method: "POST", body: JSON.stringify({ productId: "DEMO-AUD-001", quantity: 1 }),
  });
  assert.equal(added.body.totals.subtotalCents, 12999);

  const discounted = await call(`/api/carts/${cart.id}/discount`, {
    method: "POST", body: JSON.stringify({ code: "WELCOME10" }),
  });
  assert.equal(discounted.body.totals.discountCents, 1300);

  const checkout = await call(`/api/carts/${cart.id}/checkout`, {
    method: "POST", body: JSON.stringify(CUSTOMER),
  });
  assert.equal(checkout.status, 201);
  assert.equal(checkout.body.status, "placed");
  const orderId = checkout.body.id as string;

  const tracked = await call(`/api/orders/${orderId}?email=demo@example.com`);
  assert.equal(tracked.body.id, orderId);
  const wrongEmail = await call(`/api/orders/${orderId}?email=nope@example.com`);
  assert.equal(wrongEmail.status, 404);

  const summary = await call("/api/admin/summary", { headers: { "x-admin-token": "test-admin" } });
  assert.equal(summary.body.orderCount, 1);
  assert.ok(summary.body.revenueCents > 0);
});

test("admin endpoints reject missing or wrong tokens", async () => {
  assert.equal((await call("/api/admin/summary")).status, 401);
  assert.equal((await call("/api/admin/summary", { headers: { "x-admin-token": "wrong" } })).status, 401);
  assert.equal((await call("/api/admin/orders", { headers: { "x-admin-token": "test-admin" } })).status, 200);
});

test("admin can create a product and advance an order over HTTP", async () => {
  const created = await call("/api/admin/products", {
    method: "POST", headers: { "x-admin-token": "test-admin" },
    body: JSON.stringify({ sku: "DEMO-HTTP-001", name: "Demo HTTP Product", category: "Tech", priceCents: 5000, stock: 4 }),
  });
  assert.equal(created.status, 201);

  const orders = (await call("/api/admin/orders", { headers: { "x-admin-token": "test-admin" } })).body.orders;
  const advanced = await call(`/api/admin/orders/${orders[0].id}/status`, {
    method: "PATCH", headers: { "x-admin-token": "test-admin" },
    body: JSON.stringify({ status: "paid", note: "paid in test" }),
  });
  assert.equal(advanced.body.status, "paid");
});

test("errors come back as structured JSON with the right status", async () => {
  const missing = await call("/api/products/does-not-exist");
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, "not_found");

  const cart = (await call("/api/carts", { method: "POST", body: "{}" })).body;
  const tooMany = await call(`/api/carts/${cart.id}/items`, {
    method: "POST", body: JSON.stringify({ productId: "DEMO-KIT-002", quantity: 99 }),
  });
  assert.equal(tooMany.status, 409);
  assert.equal(tooMany.body.error.code, "insufficient_stock");

  const badJson = await fetch(base + "/api/carts", { method: "POST", headers: { "content-type": "application/json" }, body: "{nope" });
  assert.equal(badJson.status, 400);
});

test("unknown routes are a JSON 404", async () => {
  const res = await call("/api/whatever");
  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, "not_found");
});
