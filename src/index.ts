import { Store } from "./store";
import { ShopService } from "./service";
import { createShopServer } from "./server";

export { Store } from "./store";
export { ShopService, ORDER_TRANSITIONS } from "./service";
export { createShopServer } from "./server";
export { formatCents, dollarsToCents, computeTotals, TAX_RATE, SHIPPING_FLAT_CENTS, FREE_SHIPPING_THRESHOLD_CENTS } from "./money";
export { ApiError } from "./errors";
export * from "./types";

function main(): void {
  const port = Number(process.env["PORT"] ?? 3000);
  const dbPath = process.env["STORE_DB"] ?? "store.db";
  const store = new Store(dbPath);
  const service = new ShopService(store);
  const server = createShopServer(service);
  server.listen(port, () => {
    console.log(`E-Commerce Store listening on http://localhost:${port}`);
    console.log(`Database: ${dbPath} (demo seed data is loaded on first run)`);
    if (!process.env["ADMIN_TOKEN"]) {
      console.log("Admin token: demo-admin (set ADMIN_TOKEN in the environment for anything real)");
    }
  });
}

if (require.main === module) main();
