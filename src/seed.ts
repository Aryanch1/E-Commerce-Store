import type { DiscountCode, ProductInput } from "./types";

/**
 * Demo seed data. Every product name is prefixed "Demo" so a fresh install can
 * never be mistaken for a real shop, and prices/stock are illustrative only.
 */
export const DEMO_PRODUCTS: ProductInput[] = [
  { sku: "DEMO-AUD-001", name: "Demo Wireless Headphones", description: "Demo product. Over-ear headphones with noise cancelling, 40 hour battery and a folding frame.", category: "Audio", priceCents: 12999, compareAtCents: 17999, stock: 24, rating: 4.8, accent: "#2563eb" },
  { sku: "DEMO-AUD-002", name: "Demo Bluetooth Speaker", description: "Demo product. Compact room speaker with deep bass and water resistance for kitchen or desk.", category: "Audio", priceCents: 5999, compareAtCents: 7999, stock: 40, rating: 4.6, accent: "#7c3aed" },
  { sku: "DEMO-HOM-001", name: "Demo Ceramic Pour Over Set", description: "Demo product. Hand glazed ceramic dripper and carafe for slow weekend coffee.", category: "Home", priceCents: 4599, stock: 18, rating: 4.9, accent: "#b45309" },
  { sku: "DEMO-HOM-002", name: "Demo Linen Throw Blanket", description: "Demo product. Breathable stonewashed linen throw, 130 by 180 cm, in a warm sand tone.", category: "Home", priceCents: 6850, compareAtCents: 8500, stock: 12, rating: 4.7, accent: "#0f766e" },
  { sku: "DEMO-FIT-001", name: "Demo Adjustable Dumbbell 24kg", description: "Demo product. One dumbbell, five weights, quick dial adjustment and a steel core.", category: "Fitness", priceCents: 19900, stock: 8, rating: 4.8, accent: "#dc2626" },
  { sku: "DEMO-FIT-002", name: "Demo Yoga Mat Pro", description: "Demo product. 6 mm cushioned mat with alignment lines and a carry strap.", category: "Fitness", priceCents: 3499, compareAtCents: 4999, stock: 55, rating: 4.5, accent: "#059669" },
  { sku: "DEMO-TEC-001", name: "Demo Mechanical Keyboard", description: "Demo product. Hot swappable switches, aluminium frame and tri mode connectivity.", category: "Tech", priceCents: 10900, stock: 30, rating: 4.9, accent: "#111827" },
  { sku: "DEMO-TEC-002", name: "Demo USB C Docking Station", description: "Demo product. Dual 4K displays, gigabit ethernet and 100W charging in one dock.", category: "Tech", priceCents: 14999, compareAtCents: 18999, stock: 15, rating: 4.6, accent: "#334155" },
  { sku: "DEMO-BOO-001", name: "Demo The Pragmatic Shelf (Book)", description: "Demo product. A practical field guide to building software that survives production.", category: "Books", priceCents: 2899, stock: 60, rating: 4.9, accent: "#9333ea" },
  { sku: "DEMO-BOO-002", name: "Demo Sketchbook A5 Dotted", description: "Demo product. 192 pages of 120 gsm dotted paper that takes fountain pen ink cleanly.", category: "Books", priceCents: 1499, stock: 90, rating: 4.7, accent: "#ea580c" },
  { sku: "DEMO-KIT-001", name: "Demo Cast Iron Skillet 26cm", description: "Demo product. Pre seasoned cast iron skillet that goes from stove to oven to table.", category: "Kitchen", priceCents: 3999, compareAtCents: 5499, stock: 22, rating: 4.8, accent: "#374151" },
  { sku: "DEMO-KIT-002", name: "Demo Insulated Steel Bottle 1L", description: "Demo product. Keeps drinks cold for 24 hours or hot for 12, leak proof cap.", category: "Kitchen", priceCents: 2499, stock: 3, rating: 4.4, accent: "#0284c7" },
];

export const DEMO_DISCOUNT_CODES: DiscountCode[] = [
  { code: "WELCOME10", kind: "percent", value: 10, minSubtotalCents: 0, active: true, description: "10% off any order (demo code)" },
  { code: "SAVE20", kind: "percent", value: 20, minSubtotalCents: 10000, active: true, description: "20% off orders of $100 or more (demo code)" },
  { code: "FLAT15", kind: "fixed", value: 1500, minSubtotalCents: 6000, active: true, description: "$15 off orders of $60 or more (demo code)" },
  { code: "FREESHIP", kind: "free_shipping", value: 0, minSubtotalCents: 0, active: true, description: "Free shipping on any order (demo code)" },
];
