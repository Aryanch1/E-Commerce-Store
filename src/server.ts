import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { ShopService } from "./service";
import { ApiError, badRequest, notFound, unauthorized } from "./errors";
import type { OrderStatus, ProductSort } from "./types";

export interface ServerOptions {
  adminToken?: string;
  clientHtml?: string;
}

const MAX_BODY_BYTES = 256 * 1024;

function loadClientHtml(): string {
  const candidates = [
    join(__dirname, "..", "..", "public", "index.html"),
    join(process.cwd(), "public", "index.html"),
  ];
  for (const path of candidates) {
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  return "<!doctype html><title>E-Commerce Store</title><p>Web client file public/index.html not found. The JSON API is available under /api.</p>";
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(text) });
  res.end(text);
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    size += buf.length;
    if (size > MAX_BODY_BYTES) throw badRequest("Request body too large", "body_too_large");
    chunks.push(buf);
  }
  if (chunks.length === 0) return {};
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw badRequest("JSON body must be an object");
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw badRequest("Request body is not valid JSON", "invalid_json");
  }
}

export function createShopServer(service: ShopService, options: ServerOptions = {}): Server {
  const adminToken = options.adminToken ?? process.env["ADMIN_TOKEN"] ?? "demo-admin";
  const usingDemoToken = !options.adminToken && !process.env["ADMIN_TOKEN"];
  const clientHtml = options.clientHtml ?? loadClientHtml();

  function requireAdmin(req: IncomingMessage): void {
    const token = req.headers["x-admin-token"];
    if (typeof token !== "string" || token !== adminToken) throw unauthorized();
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const url = new URL(req.url ?? "/", "http://localhost");
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const method = req.method ?? "GET";
    const seg = path.split("/").filter(Boolean).map(decodeURIComponent);

    if (method === "GET" && (path === "/" || path === "/index.html")) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      res.end(clientHtml);
      return;
    }

    if (seg[0] !== "api") throw notFound(`Route ${method} ${path}`);
    const rest = seg.slice(1);

    // ------------------------------------------------------------ public
    if (method === "GET" && rest.join("/") === "health") {
      sendJson(res, 200, { ok: true, service: "e-commerce-store", demoSeedData: true, demoAdminToken: usingDemoToken });
      return;
    }
    if (method === "GET" && rest.join("/") === "categories") {
      sendJson(res, 200, { categories: service.listCategories() });
      return;
    }
    if (method === "GET" && rest.join("/") === "discount-codes") {
      sendJson(res, 200, { discountCodes: service.listDiscountCodes().filter((c) => c.active) });
      return;
    }
    if (method === "GET" && rest[0] === "products" && rest.length === 1) {
      const sort = url.searchParams.get("sort") as ProductSort | null;
      sendJson(res, 200, service.listProducts({
        ...(url.searchParams.get("q") ? { q: url.searchParams.get("q") as string } : {}),
        ...(url.searchParams.get("category") ? { category: url.searchParams.get("category") as string } : {}),
        ...(sort ? { sort } : {}),
        inStockOnly: url.searchParams.get("inStock") === "true",
        ...(url.searchParams.get("limit") ? { limit: Number(url.searchParams.get("limit")) } : {}),
        ...(url.searchParams.get("offset") ? { offset: Number(url.searchParams.get("offset")) } : {}),
      }));
      return;
    }
    if (method === "GET" && rest[0] === "products" && rest.length === 2) {
      sendJson(res, 200, service.getProduct(rest[1] as string));
      return;
    }

    // ------------------------------------------------------------- carts
    if (method === "POST" && rest.join("/") === "carts") {
      await readJson(req); // validate the body even though creating a cart needs no fields
      sendJson(res, 201, service.createCart());
      return;
    }
    if (rest[0] === "carts" && rest.length >= 2) {
      const cartId = rest[1] as string;
      if (method === "GET" && rest.length === 2) { sendJson(res, 200, service.getCart(cartId)); return; }
      if (method === "POST" && rest[2] === "items" && rest.length === 3) {
        const body = await readJson(req);
        sendJson(res, 200, service.addToCart(cartId, String(body["productId"] ?? ""), Number(body["quantity"] ?? 1)));
        return;
      }
      if (rest[2] === "items" && rest.length === 4 && method === "PATCH") {
        const body = await readJson(req);
        sendJson(res, 200, service.setCartItemQuantity(cartId, rest[3] as string, Number(body["quantity"])));
        return;
      }
      if (rest[2] === "items" && rest.length === 4 && method === "DELETE") {
        sendJson(res, 200, service.removeFromCart(cartId, rest[3] as string));
        return;
      }
      if (method === "POST" && rest[2] === "discount") {
        const body = await readJson(req);
        sendJson(res, 200, service.applyDiscount(cartId, String(body["code"] ?? "")));
        return;
      }
      if (method === "DELETE" && rest[2] === "discount") { sendJson(res, 200, service.removeDiscount(cartId)); return; }
      if (method === "POST" && rest[2] === "clear") { sendJson(res, 200, service.clearCart(cartId)); return; }
      if (method === "POST" && rest[2] === "checkout") {
        const body = await readJson(req);
        const order = service.checkout(cartId, body as never);
        sendJson(res, 201, order);
        return;
      }
    }

    // ------------------------------------------------------------ orders
    if (method === "GET" && rest.join("/") === "orders") {
      const email = url.searchParams.get("email");
      if (!email) throw badRequest("email query parameter is required to list your orders");
      sendJson(res, 200, { orders: service.listOrdersByEmail(email) });
      return;
    }
    if (method === "GET" && rest[0] === "orders" && rest.length === 2) {
      const email = url.searchParams.get("email");
      if (!email) throw badRequest("email query parameter is required for order tracking");
      sendJson(res, 200, service.trackOrder(rest[1] as string, email));
      return;
    }
    if (method === "POST" && rest[0] === "orders" && rest[2] === "cancel") {
      const body = await readJson(req);
      const order = service.trackOrder(rest[1] as string, String(body["email"] ?? ""));
      sendJson(res, 200, service.cancelOrder(order.id));
      return;
    }

    // ------------------------------------------------------------- admin
    if (rest[0] === "admin") {
      requireAdmin(req);
      if (method === "GET" && rest[1] === "summary") { sendJson(res, 200, service.salesSummary()); return; }
      if (method === "GET" && rest[1] === "products") {
        sendJson(res, 200, service.listProducts({ includeInactive: true, limit: 100 }));
        return;
      }
      if (method === "POST" && rest[1] === "products" && rest.length === 2) {
        const body = await readJson(req);
        sendJson(res, 201, service.createProduct(body as never));
        return;
      }
      if (method === "PATCH" && rest[1] === "products" && rest.length === 3) {
        const body = await readJson(req);
        sendJson(res, 200, service.updateProduct(rest[2] as string, body as never));
        return;
      }
      if (method === "POST" && rest[1] === "products" && rest[3] === "stock") {
        const body = await readJson(req);
        sendJson(res, 200, service.adjustStock(rest[2] as string, Number(body["delta"]), String(body["reason"] ?? "admin adjustment")));
        return;
      }
      if (method === "GET" && rest[1] === "orders") {
        const status = url.searchParams.get("status") as OrderStatus | null;
        sendJson(res, 200, { orders: service.listOrders(status ?? undefined) });
        return;
      }
      if (method === "PATCH" && rest[1] === "orders" && rest[3] === "status") {
        const body = await readJson(req);
        sendJson(res, 200, service.transitionOrder(rest[2] as string, String(body["status"]) as OrderStatus, String(body["note"] ?? "")));
        return;
      }
      if (method === "GET" && rest[1] === "stock-movements") {
        sendJson(res, 200, { movements: service.listStockMovements(url.searchParams.get("productId") ?? undefined) });
        return;
      }
    }

    throw notFound(`Route ${method} ${path}`);
  }

  return createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      if (err instanceof ApiError) {
        sendJson(res, err.status, { error: { code: err.code, message: err.message } });
      } else {
        console.error("Unhandled error:", err);
        sendJson(res, 500, { error: { code: "internal_error", message: "Something went wrong on the server" } });
      }
    });
  });
}
