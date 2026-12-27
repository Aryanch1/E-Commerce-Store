export type OrderStatus = "placed" | "paid" | "shipped" | "delivered" | "cancelled";
export type CartStatus = "open" | "converted" | "abandoned";
export type DiscountKind = "percent" | "fixed" | "free_shipping";
export type ProductSort = "newest" | "price_asc" | "price_desc" | "name_asc" | "name_desc" | "stock_desc";

export interface Product {
  id: string;
  sku: string;
  name: string;
  description: string;
  category: string;
  priceCents: number;
  compareAtCents: number | null;
  stock: number;
  active: boolean;
  rating: number;
  accent: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProductInput {
  sku: string;
  name: string;
  description?: string;
  category: string;
  priceCents: number;
  compareAtCents?: number | null;
  stock?: number;
  active?: boolean;
  rating?: number;
  accent?: string;
}

export interface ProductPatch {
  name?: string;
  description?: string;
  category?: string;
  priceCents?: number;
  compareAtCents?: number | null;
  active?: boolean;
  rating?: number;
  accent?: string;
}

export interface CatalogQuery {
  q?: string;
  category?: string;
  sort?: ProductSort;
  inStockOnly?: boolean;
  includeInactive?: boolean;
  limit?: number;
  offset?: number;
}

export interface CatalogPage {
  items: Product[];
  total: number;
  limit: number;
  offset: number;
  categories: CategoryCount[];
}

export interface CategoryCount {
  category: string;
  count: number;
}

export interface DiscountCode {
  code: string;
  kind: DiscountKind;
  value: number; // percent (10 = 10%) or fixed cents; ignored for free_shipping
  minSubtotalCents: number;
  active: boolean;
  description: string;
}

export interface CartItem {
  productId: string;
  sku: string;
  name: string;
  category: string;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
  stock: number;
  available: boolean;
}

export interface CartTotals {
  itemCount: number;
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  shippingCents: number;
  totalCents: number;
  freeShippingThresholdCents: number;
  amountToFreeShippingCents: number;
}

export interface Cart {
  id: string;
  status: CartStatus;
  discountCode: string | null;
  items: CartItem[];
  totals: CartTotals;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerInput {
  name: string;
  email: string;
  addressLine: string;
  city: string;
  postalCode: string;
  country?: string;
}

export interface CheckoutInput {
  customer: CustomerInput;
  paymentMethod?: "card" | "cash_on_delivery" | "demo";
  cardLast4?: string;
  idempotencyKey?: string;
}

export interface OrderItem {
  productId: string;
  sku: string;
  name: string;
  category: string;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
}

export interface OrderEvent {
  status: OrderStatus;
  note: string;
  createdAt: string;
}

export interface Order {
  id: string;
  cartId: string | null;
  customer: CustomerInput & { country: string };
  status: OrderStatus;
  paymentMethod: string;
  cardLast4: string | null;
  discountCode: string | null;
  items: OrderItem[];
  totals: CartTotals;
  events: OrderEvent[];
  createdAt: string;
  updatedAt: string;
}

export interface SalesSummary {
  orderCount: number;
  cancelledCount: number;
  revenueCents: number;
  averageOrderCents: number;
  unitsSold: number;
  productCount: number;
  lowStock: Product[];
  byStatus: Record<OrderStatus, number>;
  revenueByCategory: { category: string; revenueCents: number; units: number }[];
  topProducts: { productId: string; name: string; sku: string; units: number; revenueCents: number }[];
}

export interface StockMovement {
  id: number;
  productId: string;
  delta: number;
  resultingStock: number;
  reason: string;
  createdAt: string;
}
