import { Store } from "./store";
import { ShopService } from "./service";
import { formatCents } from "./money";

/** Scripted end to end demo against an in-memory database. Run: npm run demo */
function main(): void {
  const service = new ShopService(new Store(":memory:"));

  const catalog = service.listProducts({ q: "headphones" });
  console.log(`Search "headphones": ${catalog.total} result(s)`);
  for (const p of catalog.items) console.log(`  ${p.sku}  ${p.name}  ${formatCents(p.priceCents)}  stock ${p.stock}`);

  const cart = service.createCart();
  service.addToCart(cart.id, "DEMO-AUD-001", 1);
  service.addToCart(cart.id, "DEMO-BOO-002", 2);
  const withDiscount = service.applyDiscount(cart.id, "WELCOME10");
  console.log("\nCart with WELCOME10:");
  for (const item of withDiscount.items) {
    console.log(`  ${item.name} x${item.quantity}  ${formatCents(item.lineTotalCents)}`);
  }
  const t = withDiscount.totals;
  console.log(`  Subtotal ${formatCents(t.subtotalCents)}  Discount -${formatCents(t.discountCents)}  Tax ${formatCents(t.taxCents)}  Shipping ${formatCents(t.shippingCents)}  Total ${formatCents(t.totalCents)}`);

  const order = service.checkout(cart.id, {
    customer: { name: "Demo Customer", email: "demo@example.com", addressLine: "1 Demo Street", city: "Glassboro", postalCode: "08028" },
    paymentMethod: "card",
    cardLast4: "4242",
    idempotencyKey: "demo-checkout-1",
  });
  console.log(`\nOrder ${order.id} placed, total ${formatCents(order.totals.totalCents)}, status ${order.status}`);
  console.log(`Headphones stock after checkout: ${service.getProduct("DEMO-AUD-001").stock} (was 24)`);

  service.transitionOrder(order.id, "paid", "Demo payment captured");
  service.transitionOrder(order.id, "shipped", "Demo parcel handed to carrier");
  const delivered = service.transitionOrder(order.id, "delivered", "Demo parcel delivered");
  console.log(`Tracking timeline: ${delivered.events.map((e) => e.status).join(" -> ")}`);

  const summary = service.salesSummary();
  console.log(`\nAdmin summary: ${summary.orderCount} order(s), revenue ${formatCents(summary.revenueCents)}, ` +
    `${summary.unitsSold} unit(s) sold, ${summary.lowStock.length} low stock product(s)`);
  console.log(`Top product: ${summary.topProducts[0]?.name ?? "none"} (${summary.topProducts[0]?.units ?? 0} units)`);
}

main();
