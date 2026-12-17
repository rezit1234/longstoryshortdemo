export const AMOUNT_DESIGNS = ["classic", "golden"] as const;

export type AmountVoucherDesign = (typeof AMOUNT_DESIGNS)[number];

export function normalizeAmountDesign(value: unknown): AmountVoucherDesign {
  return value === "golden" ? "golden" : "classic";
}

export function isAmountDesign(value: unknown): value is AmountVoucherDesign {
  return value === "classic" || value === "golden";
}

/** Obchody, kde nabízíme výběr Klasický / Zlatý u částkových poukazů. */
export function shopSupportsGoldenAmount(shopId: string) {
  return shopId === "lss" || shopId === "bistrocentral";
}

export function amountProductName(
  amountCzk: number,
  design: AmountVoucherDesign = "classic",
) {
  const formatted = Math.round(amountCzk).toLocaleString("cs-CZ");
  if (design === "golden") {
    return `Zlatý univerzál ${formatted} Kč`;
  }
  return `Poukaz ${formatted} Kč`;
}

export function amountServiceTitle(
  amountCzk: number,
  design: AmountVoucherDesign = "classic",
) {
  const formatted = Math.round(amountCzk).toLocaleString("cs-CZ");
  if (design === "golden") {
    return `Zlatý univerzál · ${formatted} Kč`;
  }
  return `${formatted} Kč`;
}

export function amountDesignLabel(design: AmountVoucherDesign) {
  return design === "golden" ? "Zlatý" : "Klasický";
}
