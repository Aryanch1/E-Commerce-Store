import { Store, newId, nowIso } from "./store";
import { computeTotals } from "./money";
import { badRequest, conflict, notFound } from "./errors";
import { DEMO_DISCOUNT_CODES, DEMO_PRODUCTS } from "./seed";
import type {
  Cart, CartItem, CatalogPage, CatalogQuery, CategoryCount, CheckoutInput,
  DiscountCode, Order, OrderEvent, OrderItem, OrderStatus, Product,
  ProductInput, ProductPatch, SalesSummary, StockMovement,
} from "./types";

type Row = Record<string, unknown>;

const str = (row: Row, key: string): string => String(row[key] ?? "");
const num = (row: Row, key: string): number => Number(row[key] ?? 0);
const nullableStr = (row: Row, key: string): string | null =>
  row[key] === null || row[key] === undefined ? null : String(row[key]);
const nullableNum = (row: Row, key: string): number | null =>
  row[key] === null || row[key] === undefined ? null : Number(row[key]);

function toProduct(row: Row): Product {
  return {
    id: str(row, "id"), sku: str(row, "sku"), name: str(row, "name"),
    description: str(row, "description"), category: str(row, "category"),
    priceCents: num(row, "price_cents"), compareAtCents: nullableNum(row, "compare_at_cents"),
    stock: num(row, "stock"), active: num(row, "active") === 1,
    rating: num(row, "rating"), accent: str(row, "accent"),
    createdAt: str(row, "created_at"), updatedAt: str(row, "updated_at"),
  };
}

function toDiscount(row: Row): DiscountCode {
  return {
    code: str(row, "code"), kind: str(row, "kind") as DiscountCode["kind"],
    value: num(row, "value"), minSubtotalCents: num(row, "min_subtotal_cents"),
    active: num(row, "active") === 1, description: str(row, "description"),
  };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SKU_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{1,63}$/;

function requireText(value: unknown, field: string, max = 200): string {
  if (typeof value !== "string" || value.trim() === "") throw badRequest(`${field} is required`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw badRequest(`${field} must be at most ${max} characters`);
  return trimmed;
}

function requireInt(value: unknown, field: string, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < min || value > max) {
    throw badRequest(`${field} must be an integer between ${min} and ${max}`);
  }
  return value;
}

export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  placed: ["paid", "cancelled"],
  paid: ["shipped", "cancelled"],
  shipped: ["delivered"],
  delivered: [],
  cancelled: [],
};

const SORT_SQL: Record<string, string> = {
  newest: "created_at DESC, name ASC",
  price_asc: "price_cents ASC, name ASC",
  price_desc: "price_cents DESC, name ASC",
  name_asc: "name ASC",
  name_desc: "name DESC",
  stock_desc: "stock DESC, name ASC",
};

export class ShopService {
  constructor(private readonly store: Store, opts: { seed?: boolean } = {}) {
    if (opts.seed !== false) this.seedIfEmpty();
  }

  private get db() {
    return this.store.db;
  }

  seedIfEmpty(): boolean {
    const row = this.db.prepare("SELECT COUNT(*) AS c FROM products").get() as Row;
    if (num(row, "c") > 0) return false;
    this.store.transaction(() => {
      for (const product of DEMO_PRODUCTS) this.insertProduct(product);
      const insert = this.db.prepare(
        "INSERT OR IGNORE INTO discount_codes (code, kind, value, min_subtotal_cents, active, description) VALUES (?, ?, ?, ?, ?, ?)",
      );
      for (const code of DEMO_DISCOUNT_CODES) {
        insert.run(code.code, code.kind, code.value, code.minSubtotalCents, code.active ? 1 : 0, code.description);
      }
    });
    return true;
  }

  // ---------------------------------------------------------------- catalog

  listProducts(query: CatalogQuery = {}): CatalogPage {
    const limit = Math.min(100, Math.max(1, Math.floor(query.limit ?? 50)));
    const offset = Math.max(0, Math.floor(query.offset ?? 0));
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (!query.includeInactive) where.push("active = 1");
    if (query.inStockOnly) where.push("stock > 0");
    if (query.category) { where.push("LOWER(category) = LOWER(?)"); params.push(query.category); }
    if (query.q) {
      where.push("(LOWER(name) LIKE LOWER(?) OR LOWER(description) LIKE LOWER(?) OR LOWER(sku) LIKE LOWER(?) OR LOWER(category) LIKE LOWER(?))");
      const like = `%${query.q.replace(/[%_]/g, "")}%`;
      params.push(like, like, like, like);
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const sortSql = SORT_SQL[query.sort ?? "newest"] ?? SORT_SQL["newest"];
    const totalRow = this.db.prepare(`SELECT COUNT(*) AS c FROM products ${whereSql}`).get(...params) as Row;
    const rows = this.db
      .prepare(`SELECT * FROM products ${whereSql} ORDER BY ${sortSql} LIMIT ? OFFSET ?`)
      .all(...params, limit, offset) as Row[];
    return { items: rows.map(toProduct), total: num(totalRow, "c"), limit, offset, categories: this.listCategories() };
  }

  listCategories(): CategoryCount[] {
    const rows = this.db
      .prepare("SELECT category, COUNT(*) AS c FROM products WHERE active = 1 GROUP BY category ORDER BY category ASC")
      .all() as Row[];
    return rows.map((r) => ({ category: str(r, "category"), count: num(r, "c") }));
  }

  getProduct(idOrSku: string): Product {
    const row = this.db.prepare("SELECT * FROM products WHERE id = ? OR sku = ?").get(idOrSku, idOrSku) as Row | undefined;
    if (!row) throw notFound(`Product ${idOrSku}`);
    return toProduct(row);
  }

  private insertProduct(input: ProductInput): Product {
    const now = nowIso();
    const id = newId("prod");
    this.db.prepare(
      `INSERT INTO products (id, sku, name, description, category, price_cents, compare_at_cents, stock, active, rating, accent, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id, input.sku, input.name, input.description ?? "", input.category, input.priceCents,
      input.compareAtCents ?? null, input.stock ?? 0, input.active === false ? 0 : 1,
      input.rating ?? 0, input.accent ?? "#2563eb", now, now,
    );
    return this.getProduct(id);
  }

  createProduct(input: ProductInput): Product {
    const sku = requireText(input.sku, "sku", 64);
    if (!SKU_RE.test(sku)) throw badRequest("sku may contain letters, numbers, dashes and underscores");
    const clean: ProductInput = {
      sku,
      name: requireText(input.name, "name"),
      description: typeof input.description === "string" ? input.description.trim().slice(0, 2000) : "",
      category: requireText(input.category, "category", 80),
      priceCents: requireInt(input.priceCents, "priceCents", 0, 100_000_000),
      compareAtCents: input.compareAtCents === undefined || input.compareAtCents === null
        ? null : requireInt(input.compareAtCents, "compareAtCents", 0, 100_000_000),
      stock: input.stock === undefined ? 0 : requireInt(input.stock, "stock", 0, 1_000_000),
      active: input.active !== false,
      rating: typeof input.rating === "number" ? Math.min(5, Math.max(0, input.rating)) : 0,
      accent: typeof input.accent === "string" && /^#[0-9a-fA-F]{6}$/.test(input.accent) ? input.accent : "#2563eb",
    };
    const existing = this.db.prepare("SELECT id FROM products WHERE sku = ?").get(sku) as Row | undefined;
    if (existing) throw conflict(`A product with sku ${sku} already exists`, "duplicate_sku");
    return this.insertProduct(clean);
  }

  updateProduct(idOrSku: string, patch: ProductPatch): Product {
    const product = this.getProduct(idOrSku);
    const next: Product = { ...product };
    if (patch.name !== undefined) next.name = requireText(patch.name, "name");
    if (patch.description !== undefined) next.description = String(patch.description).slice(0, 2000);
    if (patch.category !== undefined) next.category = requireText(patch.category, "category", 80);
    if (patch.priceCents !== undefined) next.priceCents = requireInt(patch.priceCents, "priceCents", 0, 100_000_000);
    if (patch.compareAtCents !== undefined) {
      next.compareAtCents = patch.compareAtCents === null ? null : requireInt(patch.compareAtCents, "compareAtCents", 0, 100_000_000);
    }
    if (patch.active !== undefined) next.active = patch.active === true;
    if (patch.rating !== undefined) next.rating = Math.min(5, Math.max(0, Number(patch.rating) || 0));
    if (patch.accent !== undefined && /^#[0-9a-fA-F]{6}$/.test(patch.accent)) next.accent = patch.accent;
    this.db.prepare(
      `UPDATE products SET name = ?, description = ?, category = ?, price_cents = ?, compare_at_cents = ?,
       active = ?, rating = ?, accent = ?, updated_at = ? WHERE id = ?`,
    ).run(next.name, next.description, next.category, next.priceCents, next.compareAtCents,
      next.active ? 1 : 0, next.rating, next.accent, nowIso(), product.id);
    return this.getProduct(product.id);
  }

  adjustStock(idOrSku: string, delta: number, reason = "admin adjustment"): Product {
    if (!Number.isInteger(delta) || delta === 0) throw badRequest("delta must be a non-zero integer");
    return this.store.transaction(() => {
      const product = this.getProduct(idOrSku);
      const result = this.db.prepare("UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ? AND stock + ? >= 0")
        .run(delta, nowIso(), product.id, delta);
      if (Number(result.changes) === 0) throw conflict(`Stock for ${product.name} cannot go below zero`, "insufficient_stock");
      const updated = this.getProduct(product.id);
      this.recordMovement(product.id, delta, updated.stock, reason);
      return updated;
    });
  }

  private recordMovement(productId: string, delta: number, resultingStock: number, reason: string): void {
    this.db.prepare("INSERT INTO stock_movements (product_id, delta, resulting_stock, reason, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(productId, delta, resultingStock, reason, nowIso());
  }

  listStockMovements(productId?: string, limit = 50): StockMovement[] {
    const rows = (productId
      ? this.db.prepare("SELECT * FROM stock_movements WHERE product_id = ? ORDER BY id DESC LIMIT ?").all(productId, limit)
      : this.db.prepare("SELECT * FROM stock_movements ORDER BY id DESC LIMIT ?").all(limit)) as Row[];
    return rows.map((r) => ({
      id: num(r, "id"), productId: str(r, "product_id"), delta: num(r, "delta"),
      resultingStock: num(r, "resulting_stock"), reason: str(r, "reason"), createdAt: str(r, "created_at"),
    }));
  }

  // ------------------------------------------------------------------ carts

  createCart(): Cart {
    const id = newId("cart");
    const now = nowIso();
    this.db.prepare("INSERT INTO carts (id, status, discount_code, created_at, updated_at) VALUES (?, 'open', NULL, ?, ?)").run(id, now, now);
    return this.getCart(id);
  }

  getDiscountCode(code: string): DiscountCode | null {
    const row = this.db.prepare("SELECT * FROM discount_codes WHERE code = ?").get(code.trim().toUpperCase()) as Row | undefined;
    return row ? toDiscount(row) : null;
  }

  listDiscountCodes(): DiscountCode[] {
    return (this.db.prepare("SELECT * FROM discount_codes ORDER BY code ASC").all() as Row[]).map(toDiscount);
  }

  getCart(cartId: string): Cart {
    const row = this.db.prepare("SELECT * FROM carts WHERE id = ?").get(cartId) as Row | undefined;
    if (!row) throw notFound(`Cart ${cartId}`);
    const itemRows = this.db.prepare(
      `SELECT ci.quantity, p.* FROM cart_items ci JOIN products p ON p.id = ci.product_id
       WHERE ci.cart_id = ? ORDER BY p.name ASC`,
    ).all(cartId) as Row[];
    const items: CartItem[] = itemRows.map((r) => {
      const product = toProduct(r);
      const quantity = num(r, "quantity");
      return {
        productId: product.id, sku: product.sku, name: product.name, category: product.category,
        unitPriceCents: product.priceCents, quantity,
        lineTotalCents: product.priceCents * quantity,
        stock: product.stock, available: product.active && product.stock >= quantity,
      };
    });
    const discountCode = nullableStr(row, "discount_code");
    const code = discountCode ? this.getDiscountCode(discountCode) : null;
    return {
      id: str(row, "id"), status: str(row, "status") as Cart["status"], discountCode, items,
      totals: computeTotals(items, code),
      createdAt: str(row, "created_at"), updatedAt: str(row, "updated_at"),
    };
  }

  private requireOpenCart(cartId: string): Cart {
    const cart = this.getCart(cartId);
    if (cart.status !== "open") throw conflict(`Cart is ${cart.status} and can no longer be changed`, "cart_closed");
    return cart;
  }

  private touchCart(cartId: string): void {
    this.db.prepare("UPDATE carts SET updated_at = ? WHERE id = ?").run(nowIso(), cartId);
  }

  addToCart(cartId: string, productIdOrSku: string, quantity = 1): Cart {
    this.requireOpenCart(cartId);
    const product = this.getProduct(productIdOrSku);
    if (!product.active) throw conflict(`${product.name} is not available for purchase`, "product_inactive");
    requireInt(quantity, "quantity", 1, 999);
    const existing = this.db.prepare("SELECT quantity FROM cart_items WHERE cart_id = ? AND product_id = ?")
      .get(cartId, product.id) as Row | undefined;
    const nextQty = (existing ? num(existing, "quantity") : 0) + quantity;
    if (nextQty > product.stock) {
      throw conflict(`Only ${product.stock} of ${product.name} in stock`, "insufficient_stock");
    }
    this.db.prepare(
      `INSERT INTO cart_items (cart_id, product_id, quantity) VALUES (?, ?, ?)
       ON CONFLICT(cart_id, product_id) DO UPDATE SET quantity = excluded.quantity`,
    ).run(cartId, product.id, nextQty);
    this.touchCart(cartId);
    return this.getCart(cartId);
  }

  setCartItemQuantity(cartId: string, productIdOrSku: string, quantity: number): Cart {
    this.requireOpenCart(cartId);
    const product = this.getProduct(productIdOrSku);
    requireInt(quantity, "quantity", 0, 999);
    if (quantity === 0) {
      this.db.prepare("DELETE FROM cart_items WHERE cart_id = ? AND product_id = ?").run(cartId, product.id);
    } else {
      if (quantity > product.stock) throw conflict(`Only ${product.stock} of ${product.name} in stock`, "insufficient_stock");
      this.db.prepare(
        `INSERT INTO cart_items (cart_id, product_id, quantity) VALUES (?, ?, ?)
         ON CONFLICT(cart_id, product_id) DO UPDATE SET quantity = excluded.quantity`,
      ).run(cartId, product.id, quantity);
    }
    this.touchCart(cartId);
    return this.getCart(cartId);
  }

  removeFromCart(cartId: string, productIdOrSku: string): Cart {
    return this.setCartItemQuantity(cartId, productIdOrSku, 0);
  }

  clearCart(cartId: string): Cart {
    this.requireOpenCart(cartId);
    this.db.prepare("DELETE FROM cart_items WHERE cart_id = ?").run(cartId);
    this.db.prepare("UPDATE carts SET discount_code = NULL, updated_at = ? WHERE id = ?").run(nowIso(), cartId);
    return this.getCart(cartId);
  }

  applyDiscount(cartId: string, rawCode: string): Cart {
    const cart = this.requireOpenCart(cartId);
    const codeText = requireText(rawCode, "code", 40).toUpperCase();
    const code = this.getDiscountCode(codeText);
    if (!code || !code.active) throw badRequest(`Discount code ${codeText} is not valid`, "invalid_discount");
    if (cart.totals.subtotalCents < code.minSubtotalCents) {
      throw badRequest(
        `Discount code ${codeText} needs a subtotal of at least ${(code.minSubtotalCents / 100).toFixed(2)} dollars`,
        "discount_minimum",
      );
    }
    this.db.prepare("UPDATE carts SET discount_code = ?, updated_at = ? WHERE id = ?").run(code.code, nowIso(), cartId);
    return this.getCart(cartId);
  }

  removeDiscount(cartId: string): Cart {
    this.requireOpenCart(cartId);
    this.db.prepare("UPDATE carts SET discount_code = NULL, updated_at = ? WHERE id = ?").run(nowIso(), cartId);
    return this.getCart(cartId);
  }

  // --------------------------------------------------------------- checkout

  checkout(cartId: string, input: CheckoutInput): Order {
    if (input.idempotencyKey) {
      const existing = this.db.prepare("SELECT id FROM orders WHERE idempotency_key = ?").get(input.idempotencyKey) as Row | undefined;
      if (existing) return this.getOrder(str(existing, "id"));
    }
    const customer = input.customer ?? ({} as CheckoutInput["customer"]);
    const name = requireText(customer.name, "customer.name");
    const email = requireText(customer.email, "customer.email").toLowerCase();
    if (!EMAIL_RE.test(email)) throw badRequest("customer.email must be a valid email address");
    const addressLine = requireText(customer.addressLine, "customer.addressLine");
    const city = requireText(customer.city, "customer.city", 100);
    const postalCode = requireText(customer.postalCode, "customer.postalCode", 20);
    const country = typeof customer.country === "string" && customer.country.trim() ? customer.country.trim().slice(0, 60) : "US";
    const paymentMethod = input.paymentMethod ?? "demo";
    if (!["card", "cash_on_delivery", "demo"].includes(paymentMethod)) throw badRequest("paymentMethod is not supported");
    let cardLast4: string | null = null;
    if (input.cardLast4 !== undefined) {
      if (!/^\d{4}$/.test(input.cardLast4)) throw badRequest("cardLast4 must be exactly 4 digits; never send a full card number");
      cardLast4 = input.cardLast4;
    }

    return this.store.transaction(() => {
      const cart = this.requireOpenCart(cartId);
      if (cart.items.length === 0) throw badRequest("Cannot check out an empty cart", "empty_cart");
      for (const item of cart.items) {
        if (!item.available) throw conflict(`${item.name} is no longer available in the requested quantity`, "insufficient_stock");
      }
      // Conditional decrement: the WHERE clause is the oversell guard. If two
      // checkouts race for the last unit, exactly one UPDATE changes a row.
      for (const item of cart.items) {
        const result = this.db.prepare(
          "UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ? AND active = 1 AND stock >= ?",
        ).run(item.quantity, nowIso(), item.productId, item.quantity);
        if (Number(result.changes) === 0) {
          throw conflict(`Only ${item.stock} of ${item.name} left in stock`, "insufficient_stock");
        }
      }
      const orderId = newId("ord");
      const now = nowIso();
      const t = cart.totals;
      this.db.prepare(
        `INSERT INTO orders (id, cart_id, idempotency_key, customer_name, customer_email, address_line, city,
         postal_code, country, status, payment_method, card_last4, discount_code, item_count, subtotal_cents,
         discount_cents, tax_cents, shipping_cents, total_cents, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'placed', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(orderId, cartId, input.idempotencyKey ?? null, name, email, addressLine, city, postalCode, country,
        paymentMethod, cardLast4, cart.discountCode, t.itemCount, t.subtotalCents, t.discountCents,
        t.taxCents, t.shippingCents, t.totalCents, now, now);
      const insertItem = this.db.prepare(
        "INSERT INTO order_items (order_id, product_id, sku, name, category, unit_price_cents, quantity) VALUES (?, ?, ?, ?, ?, ?, ?)",
      );
      for (const item of cart.items) {
        insertItem.run(orderId, item.productId, item.sku, item.name, item.category, item.unitPriceCents, item.quantity);
        const product = this.getProduct(item.productId);
        this.recordMovement(item.productId, -item.quantity, product.stock, `order ${orderId}`);
      }
      this.addOrderEvent(orderId, "placed", "Order placed");
      this.db.prepare("UPDATE carts SET status = 'converted', updated_at = ? WHERE id = ?").run(now, cartId);
      return this.getOrder(orderId);
    });
  }

  // ----------------------------------------------------------------- orders

  private addOrderEvent(orderId: string, status: OrderStatus, note: string): void {
    this.db.prepare("INSERT INTO order_events (order_id, status, note, created_at) VALUES (?, ?, ?, ?)")
      .run(orderId, status, note, nowIso());
  }

  getOrder(orderId: string): Order {
    const row = this.db.prepare("SELECT * FROM orders WHERE id = ?").get(orderId) as Row | undefined;
    if (!row) throw notFound(`Order ${orderId}`);
    const items = (this.db.prepare("SELECT * FROM order_items WHERE order_id = ? ORDER BY name ASC").all(orderId) as Row[])
      .map((r): OrderItem => ({
        productId: str(r, "product_id"), sku: str(r, "sku"), name: str(r, "name"),
        category: str(r, "category"), unitPriceCents: num(r, "unit_price_cents"),
        quantity: num(r, "quantity"), lineTotalCents: num(r, "unit_price_cents") * num(r, "quantity"),
      }));
    const events = (this.db.prepare("SELECT * FROM order_events WHERE order_id = ? ORDER BY id ASC").all(orderId) as Row[])
      .map((r): OrderEvent => ({ status: str(r, "status") as OrderStatus, note: str(r, "note"), createdAt: str(r, "created_at") }));
    const code = nullableStr(row, "discount_code");
    const totals = computeTotals(items, code ? this.getDiscountCode(code) : null);
    // Totals are frozen at checkout; recomputing only fills the shipping hint fields.
    totals.itemCount = num(row, "item_count");
    totals.subtotalCents = num(row, "subtotal_cents");
    totals.discountCents = num(row, "discount_cents");
    totals.taxCents = num(row, "tax_cents");
    totals.shippingCents = num(row, "shipping_cents");
    totals.totalCents = num(row, "total_cents");
    return {
      id: str(row, "id"), cartId: nullableStr(row, "cart_id"),
      customer: {
        name: str(row, "customer_name"), email: str(row, "customer_email"),
        addressLine: str(row, "address_line"), city: str(row, "city"),
        postalCode: str(row, "postal_code"), country: str(row, "country"),
      },
      status: str(row, "status") as OrderStatus,
      paymentMethod: str(row, "payment_method"), cardLast4: nullableStr(row, "card_last4"),
      discountCode: code, items, totals, events,
      createdAt: str(row, "created_at"), updatedAt: str(row, "updated_at"),
    };
  }

  /** Order tracking for a customer: order id plus the email used at checkout. */
  trackOrder(orderId: string, email: string): Order {
    const order = this.getOrder(orderId);
    if (order.customer.email !== email.trim().toLowerCase()) throw notFound(`Order ${orderId}`);
    return order;
  }

  listOrdersByEmail(email: string): Order[] {
    const rows = this.db.prepare("SELECT id FROM orders WHERE customer_email = ? ORDER BY created_at DESC")
      .all(email.trim().toLowerCase()) as Row[];
    return rows.map((r) => this.getOrder(str(r, "id")));
  }

  listOrders(status?: OrderStatus, limit = 100): Order[] {
    const rows = (status
      ? this.db.prepare("SELECT id FROM orders WHERE status = ? ORDER BY created_at DESC LIMIT ?").all(status, limit)
      : this.db.prepare("SELECT id FROM orders ORDER BY created_at DESC LIMIT ?").all(limit)) as Row[];
    return rows.map((r) => this.getOrder(str(r, "id")));
  }

  transitionOrder(orderId: string, next: OrderStatus, note = ""): Order {
    return this.store.transaction(() => {
      const order = this.getOrder(orderId);
      const allowed = ORDER_TRANSITIONS[order.status];
      if (!allowed.includes(next)) {
        throw conflict(`Order cannot move from ${order.status} to ${next}`, "invalid_transition");
      }
      if (next === "cancelled") {
        for (const item of order.items) {
          this.db.prepare("UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?")
            .run(item.quantity, nowIso(), item.productId);
          const product = this.getProduct(item.productId);
          this.recordMovement(item.productId, item.quantity, product.stock, `cancelled order ${orderId} restock`);
        }
      }
      this.db.prepare("UPDATE orders SET status = ?, updated_at = ? WHERE id = ?").run(next, nowIso(), orderId);
      this.addOrderEvent(orderId, next, note || `Order ${next}`);
      return this.getOrder(orderId);
    });
  }

  cancelOrder(orderId: string, note = "Cancelled by customer"): Order {
    return this.transitionOrder(orderId, "cancelled", note);
  }

  // ------------------------------------------------------------------ admin

  salesSummary(lowStockThreshold = 5): SalesSummary {
    const totals = this.db.prepare(
      `SELECT COUNT(*) AS orders,
              COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total_cents ELSE 0 END), 0) AS revenue,
              COALESCE(SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END), 0) AS cancelled,
              COALESCE(SUM(CASE WHEN status != 'cancelled' THEN item_count ELSE 0 END), 0) AS units
       FROM orders`,
    ).get() as Row;
    const orderCount = num(totals, "orders");
    const cancelledCount = num(totals, "cancelled");
    const revenueCents = num(totals, "revenue");
    const paidOrders = orderCount - cancelledCount;

    const byStatus: Record<OrderStatus, number> = { placed: 0, paid: 0, shipped: 0, delivered: 0, cancelled: 0 };
    for (const r of this.db.prepare("SELECT status, COUNT(*) AS c FROM orders GROUP BY status").all() as Row[]) {
      byStatus[str(r, "status") as OrderStatus] = num(r, "c");
    }
    const revenueByCategory = (this.db.prepare(
      `SELECT oi.category AS category, SUM(oi.unit_price_cents * oi.quantity) AS revenue, SUM(oi.quantity) AS units
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.status != 'cancelled' GROUP BY oi.category ORDER BY revenue DESC`,
    ).all() as Row[]).map((r) => ({ category: str(r, "category"), revenueCents: num(r, "revenue"), units: num(r, "units") }));

    const topProducts = (this.db.prepare(
      `SELECT oi.product_id AS pid, oi.name AS name, oi.sku AS sku, SUM(oi.quantity) AS units,
              SUM(oi.unit_price_cents * oi.quantity) AS revenue
       FROM order_items oi JOIN orders o ON o.id = oi.order_id
       WHERE o.status != 'cancelled' GROUP BY oi.product_id, oi.name, oi.sku ORDER BY units DESC, revenue DESC LIMIT 5`,
    ).all() as Row[]).map((r) => ({
      productId: str(r, "pid"), name: str(r, "name"), sku: str(r, "sku"),
      units: num(r, "units"), revenueCents: num(r, "revenue"),
    }));

    const lowStock = (this.db.prepare(
      "SELECT * FROM products WHERE active = 1 AND stock <= ? ORDER BY stock ASC, name ASC",
    ).all(lowStockThreshold) as Row[]).map(toProduct);
    const productCount = num(this.db.prepare("SELECT COUNT(*) AS c FROM products WHERE active = 1").get() as Row, "c");

    return {
      orderCount, cancelledCount, revenueCents,
      averageOrderCents: paidOrders > 0 ? Math.round(revenueCents / paidOrders) : 0,
      unitsSold: num(totals, "units"), productCount, lowStock, byStatus, revenueByCategory, topProducts,
    };
  }
}
