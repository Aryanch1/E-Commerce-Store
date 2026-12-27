import type { CartTotals, DiscountCode } from "./types";

/** All money in this project is integer cents. No floats ever touch a total. */

export const TAX_RATE = 0.08; // 8% sales tax on the discounted subtotal
export const SHIPPING_FLAT_CENTS = 699; // $6.99
export const FREE_SHIPPING_THRESHOLD_CENTS = 7500; // free at $75.00 after discount

export function formatCents(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  const dollars = Math.floor(abs / 100);
  const rest = String(abs % 100).padStart(2, "0");
  return `${sign}$${dollars.toLocaleString("en-US")}.${rest}`;
}

/** Parse a dollar amount given as number or string ("19.99") into exact cents. */
export function dollarsToCents(value: number | string): number {
  const text = typeof value === "number" ? value.toFixed(2) : value.trim().replace(/^\$/, "");
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) throw new Error(`Invalid money amount: ${String(value)}`);
  const cents = Number(match[2]) * 100 + Number((match[3] ?? "0").padEnd(2, "0"));
  return match[1] === "-" ? -cents : cents;
}

export interface PricedLine {
  unitPriceCents: number;
  quantity: number;
}

export function discountFor(subtotalCents: number, code: DiscountCode | null): number {
  if (!code || !code.active) return 0;
  if (subtotalCents < code.minSubtotalCents) return 0;
  if (code.kind === "percent") return Math.round((subtotalCents * code.value) / 100);
  if (code.kind === "fixed") return Math.min(code.value, subtotalCents);
  return 0; // free_shipping discounts shipping, not the subtotal
}

export function computeTotals(lines: PricedLine[], code: DiscountCode | null): CartTotals {
  const itemCount = lines.reduce((sum, l) => sum + l.quantity, 0);
  const subtotalCents = lines.reduce((sum, l) => sum + l.unitPriceCents * l.quantity, 0);
  const discountCents = discountFor(subtotalCents, code);
  const taxableCents = Math.max(0, subtotalCents - discountCents);
  const taxCents = Math.round(taxableCents * TAX_RATE);

  let shippingCents = 0;
  if (itemCount > 0) {
    const freeByThreshold = taxableCents >= FREE_SHIPPING_THRESHOLD_CENTS;
    const freeByCode =
      code !== null && code.active && code.kind === "free_shipping" && subtotalCents >= code.minSubtotalCents;
    shippingCents = freeByThreshold || freeByCode ? 0 : SHIPPING_FLAT_CENTS;
  }

  return {
    itemCount,
    subtotalCents,
    discountCents,
    taxCents,
    shippingCents,
    totalCents: taxableCents + taxCents + shippingCents,
    freeShippingThresholdCents: FREE_SHIPPING_THRESHOLD_CENTS,
    amountToFreeShippingCents: Math.max(0, FREE_SHIPPING_THRESHOLD_CENTS - taxableCents),
  };
}
