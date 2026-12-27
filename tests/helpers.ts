import { Store } from "../src/store";
import { ShopService } from "../src/service";
import type { CheckoutInput } from "../src/types";

export function freshService(): ShopService {
  return new ShopService(new Store(":memory:"));
}

export const CUSTOMER: CheckoutInput = {
  customer: {
    name: "Demo Customer",
    email: "demo@example.com",
    addressLine: "1 Demo Street",
    city: "Glassboro",
    postalCode: "08028",
  },
  paymentMethod: "card",
  cardLast4: "4242",
};

export function checkoutWith(service: ShopService, sku: string, quantity = 1, extra: Partial<CheckoutInput> = {}) {
  const cart = service.createCart();
  service.addToCart(cart.id, sku, quantity);
  return service.checkout(cart.id, { ...CUSTOMER, ...extra });
}
