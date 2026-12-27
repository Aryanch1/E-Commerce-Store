# E-Commerce Store

A complete e-commerce store in strict TypeScript with **zero runtime
dependencies**: product catalog with categories and search, a cart with
quantities and discount codes, transactional checkout that can never oversell,
order tracking with a status timeline, and an admin API with a sales summary.
It runs on Node's built-in HTTP server and the built-in `node:sqlite`
database, and ships with a small static web client for catalog, cart,
checkout, order tracking and admin.

All seed data is demo data: every product name starts with "Demo", the
discount codes are labelled demo codes, and no real payment is ever taken
(checkout accepts only a card's last 4 digits and rejects full card numbers).

## Features

- **Catalog** — 12 seeded demo products across Audio, Books, Fitness, Home,
  Kitchen and Tech; full-text style search over name, description, SKU and
  category; category filter; sorting (price, name, newest, stock); in-stock
  filter; pagination with totals and per-category counts.
- **Cart** — create a cart, add/merge items, set quantities (zero removes the
  line), remove, clear. Totals are computed in integer cents: subtotal,
  discount, 8% tax on the discounted subtotal, flat $6.99 shipping that
  becomes free at $75 after discount, plus an "amount to free shipping" hint.
- **Discount codes** — percent (`WELCOME10`, `SAVE20` with a $100 minimum),
  fixed amount (`FLAT15` with a $60 minimum) and free shipping (`FREESHIP`),
  each validated against the cart subtotal with a clear error when unmet.
- **Checkout** — validates customer details, then runs in **one SQLite
  transaction**: conditional stock decrement (`UPDATE ... WHERE stock >= ?`)
  for every line, order + line snapshots + timeline event inserted, cart
  marked converted. If any line is short, everything rolls back — no partial
  orders, no negative stock, no overselling when two carts race for the last
  units. Supports idempotency keys, so a retried checkout returns the same
  order instead of charging stock twice.
- **Order tracking** — customers track with order id + checkout email and see
  the placed → paid → shipped → delivered timeline with timestamps; they can
  also list all their orders and cancel a placed/paid order (cancelling
  restocks every item).
- **Admin API** — token protected (`x-admin-token` header): create/update/
  deactivate products, adjust stock with an audit trail of stock movements,
  list orders by status, advance order status, and a sales summary (revenue,
  average order, units sold, revenue by category, top products, low stock).
  Cancelled orders are excluded from revenue.
- **Web client** — one static page, no build step, no external assets:
  catalog with search/filter/sort, cart with quantity steppers and discount
  codes, checkout form, order tracking with a progress timeline, and an admin
  view for the summary, order advancing, restocking and product creation.

## Architecture

```
public/index.html   static web client (catalog / cart / checkout / orders / admin)
src/types.ts        domain types (Product, Cart, Order, totals, summary)
src/money.ts        integer-cent money math: tax, shipping, discounts, formatting
src/seed.ts         clearly labelled demo products and discount codes
src/store.ts        node:sqlite wrapper, schema, IMMEDIATE transaction helper
src/service.ts      all business logic (catalog, cart, checkout, orders, admin)
src/server.ts       node:http REST JSON API + static client, admin token guard
src/index.ts        entry point and library exports
src/demo.ts         scripted end to end demo against an in-memory database
tests/              node:test suites (money, catalog, cart, checkout, orders/admin, HTTP)
```

Money is integer cents everywhere; floats never touch a total. Order lines
snapshot name, SKU, category and unit price at checkout, so later price
changes never rewrite history. The service layer is transport-agnostic: the
HTTP server is a thin adapter, and the same `ShopService` can be embedded as a
library.

## How to run

Requires Node.js 22.5 or newer (for the built-in `node:sqlite` module).

```bash
npm install     # dev dependencies only: typescript + @types/node
npm start       # builds, then serves http://localhost:3000
```

Open http://localhost:3000 for the web client. The demo catalog is seeded on
first run into `store.db` (override with `STORE_DB`, port with `PORT`).

Admin endpoints need the `x-admin-token` header. The default demo token is
`demo-admin`; set a real one before exposing the API anywhere:

```bash
ADMIN_TOKEN=change-me npm start
```

Other commands:

```bash
npm test        # build + run the full test suite
npm run demo    # scripted catalog -> cart -> checkout -> tracking -> summary demo
npm run typecheck
```

## API overview

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Service status |
| GET | `/api/products?q=&category=&sort=&inStock=true&limit=&offset=` | Catalog search/filter/sort/page |
| GET | `/api/products/:idOrSku` | One product |
| GET | `/api/categories` | Categories with counts |
| GET | `/api/discount-codes` | Active discount codes |
| POST | `/api/carts` | Create a cart |
| GET | `/api/carts/:id` | Cart with items and totals |
| POST | `/api/carts/:id/items` | Add item `{productId, quantity}` |
| PATCH | `/api/carts/:id/items/:productId` | Set quantity (0 removes) |
| DELETE | `/api/carts/:id/items/:productId` | Remove item |
| POST / DELETE | `/api/carts/:id/discount` | Apply / remove a discount code |
| POST | `/api/carts/:id/clear` | Empty the cart |
| POST | `/api/carts/:id/checkout` | Place the order (transactional) |
| GET | `/api/orders/:id?email=` | Track one order |
| GET | `/api/orders?email=` | List a customer's orders |
| POST | `/api/orders/:id/cancel` | Cancel + restock `{email}` |
| POST | `/api/admin/products` | Create product (admin) |
| PATCH | `/api/admin/products/:id` | Update product (admin) |
| POST | `/api/admin/products/:id/stock` | Adjust stock `{delta, reason}` (admin) |
| GET | `/api/admin/orders?status=` | List orders (admin) |
| PATCH | `/api/admin/orders/:id/status` | Advance order status (admin) |
| GET | `/api/admin/summary` | Sales summary (admin) |
| GET | `/api/admin/stock-movements` | Stock audit trail (admin) |

Errors are structured JSON with a stable code, for example
`{"error":{"code":"insufficient_stock","message":"Only 3 of Demo Insulated Steel Bottle 1L in stock"}}`
with HTTP 409.

## Demo output

Real output of `npm run demo` (in-memory database, demo seed data):

```
Search "headphones": 1 result(s)
  DEMO-AUD-001  Demo Wireless Headphones  $129.99  stock 24

Cart with WELCOME10:
  Demo Sketchbook A5 Dotted x2  $29.98
  Demo Wireless Headphones x1  $129.99
  Subtotal $159.97  Discount -$16.00  Tax $11.52  Shipping $0.00  Total $155.49

Order ord_2751393df976442faa35 placed, total $155.49, status placed
Headphones stock after checkout: 23 (was 24)
Tracking timeline: placed -> paid -> shipped -> delivered

Admin summary: 1 order(s), revenue $155.49, 3 unit(s) sold, 1 low stock product(s)
Top product: Demo Sketchbook A5 Dotted (2 units)
```

## Tests

63 tests, all passing, covering money math, catalog search/sort/pagination,
cart merging and discount rules, checkout stock decrement, the no-oversell
race between two carts, rollback of a failed multi-line checkout, idempotent
checkout retries, status transition rules, cancel-restock, sales summary
aggregation, and a full HTTP flow against a real listening server.

```
$ npm test
ℹ tests 63
ℹ pass 63
ℹ fail 0
```

Strict TypeScript (`strict`, `noUncheckedIndexedAccess`,
`exactOptionalPropertyTypes`) typechecks clean with `npm run typecheck`, and
the package has zero runtime dependencies (`npm ls --omit=dev` is empty).

## License

MIT License. Copyright (c) 2026 Aryanmouli Cherupalli. See [LICENSE](LICENSE).
