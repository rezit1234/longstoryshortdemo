export const AMOUNT_DESIGNS = ["classic", "golden"] as const;

export type AmountVoucherDesign = (typeof AMOUNT_DESIGNS)[number];

export function normalizeAmountDesign(value: unknown): AmountVoucherDesign {
  return value === "golden" ? "golden" : "classic";
}

export function isAmountDesign(value: unknown): value is AmountVoucherDesign {
  return value === "classic" || value === "golden";
}

/** Obchody, kde nabízíme výběr Klasický / Zlatý u částkových poukazů (shop). */
export function shopSupportsGoldenAmount(shopId: string) {
  return shopId === "lss" || shopId === "bistrocentral";
}

/** Shop umí zlatý a edice není vypnutá v nastavení. */
export function shopOffersGoldenAmount(
  shopId: string,
  goldenEnabled: boolean | null | undefined,
) {
  return shopSupportsGoldenAmount(shopId) && goldenEnabled !== false;
}

/**
 * Obchody, kde smí recepce vystavit Zlatý univerzál ručně v adminu.
 * Bistro Central: jen webový nákup, ne ruční vystavení.
 */
export function adminSupportsGoldenAmount(shopId: string) {
  return shopId === "lss";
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

/**
 * Krátký shop text „kde platí“ — pořadí míst podle obchodu (vlastní web první).
 */
export function amountValidityBlurb(
  shopId: string,
  design: AmountVoucherDesign = "classic",
) {
  if (design === "golden") {
    if (shopId === "bistrocentral") {
      return "Limitovaná edice. Poukaz lze uplatnit v Bistro Central, v Culinary Academy a v Long Story Short (Hostel, Café, Eatery & Bakery).";
    }
    return "Limitovaná edice. Poukaz lze uplatnit v Culinary Academy, v Long Story Short (Hostel, Café, Eatery & Bakery) a v Bistro Central.";
  }
  if (shopId === "bistrocentral") {
    return "Poukaz lze uplatnit v Bistro Central a v Long Story Short (Hostel, Café, Eatery & Bakery).";
  }
  return "Poukaz lze uplatnit v Long Story Short (Hostel, Café, Eatery & Bakery) a v Bistro Central.";
}
