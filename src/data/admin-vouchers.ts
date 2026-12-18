import { normalizeVoucherCode, type ShopId } from "@/data/admin-voucher-settings";
import type { ManualPaymentMethod } from "@/lib/voucher-payment-method";

export type AdminVoucherStatus =
  | "active"
  | "awaiting_shipment"
  | "awaiting_pickup"
  | "redeemed"
  | "expired"
  | "cancelled";

export type AdminVoucherShippingAddress = {
  name: string;
  address: string;
  city: string;
  postalCode: string;
  country: string;
};

export type AdminVoucherItemKind = "amount" | "experience";

export type AdminRedeemablePart = {
  id: string;
  label: string;
  redeemed: boolean;
};

export type AdminSoldVoucher = {
  code: string;
  shopId: ShopId;
  customer: string;
  email: string;
  phone: string;
  product: string;
  /** Face value of the voucher (without packaging / shipping fee). */
  value: string;
  /** Packaging / shipping surcharge, if any. */
  packagingFee: string | null;
  /** value + packagingFee */
  totalPaid: string;
  purchasedAt: string;
  validUntil: string;
  /** ISO date `YYYY-MM-DD` for editing validity. */
  validUntilIso?: string;
  deliveryMethod: string;
  status: AdminVoucherStatus;
  statusLabel: string;
  shippingAddress?: AdminVoucherShippingAddress;
  /** Veřejná URL vygenerovaného PDF (kód + QR). */
  pdfUrl?: string | null;
  itemKind?: AdminVoucherItemKind;
  /** Klasický / zlatý — jen u částky. */
  design?: "classic" | "golden" | null;
  unitPriceCzk?: number;
  remainingCzk?: number | null;
  /** Celkový počet jednotek (osoby u Chef's Table / kusy u chlebů). */
  seats?: number | null;
  /** Zbývající počet jednotek k uplatnění. */
  remainingSeats?: number | null;
  /** Jak interpretovat seats: osoby vs. kusy. */
  quantityUnit?: "person" | "piece" | "night" | null;
  redeemableParts?: AdminRedeemablePart[] | null;
  isGift?: boolean;
  deliveryEmail?: string | null;
  recipientName?: string;
  canUndo?: boolean;
  /** Uplatnění je starší než hodina — vrátit ho může jen vlastník. */
  undoLocked?: boolean;
  /** Ruční vystavení: kasa / dar / faktura / jine. */
  paymentMethod?: ManualPaymentMethod | null;
  paymentMethodNote?: string | null;
  /** Hotový label pro UI (včetně „Jiné – …“). */
  paymentMethodLabel?: string | null;
  /** Interní poznámka k poukazu (recepce / vlastník). */
  note?: string | null;
  /** Podací číslo poštovní zásilky. */
  trackingNumber?: string | null;
  /** Legacy Excel: text z „VYUŽITO…“ (kdy/kde). */
  redeemedNote?: string | null;
  /** Zobrazení v tabulce: poznámka z Excelu nebo jméno admina. */
  redeemedLabel?: string | null;
  /** Číslo daňového dokladu, pokud už byl vystaven. */
  invoiceNumber?: string | null;
  /** URL PDF daňového dokladu. */
  invoicePdfUrl?: string | null;
};

export const ADMIN_VOUCHER_STATUS_LABELS: Record<AdminVoucherStatus, string> = {
  active: "Aktivní",
  awaiting_shipment: "Čeká na odeslání",
  awaiting_pickup: "Čeká na vyzvednutí",
  redeemed: "Uplatněný",
  expired: "Expirovaný",
  cancelled: "Stornovaný",
};

export const ADMIN_SOLD_VOUCHERS: AdminSoldVoucher[] = [];

function normalizeSearch(value: string) {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
}

export function searchAdminVouchers(
  query: string,
  vouchers: AdminSoldVoucher[] = [],
) {
  const normalized = normalizeSearch(query);
  if (!normalized) return [];

  return vouchers.filter((voucher) => {
    const haystack = normalizeSearch(
      `${voucher.code} ${voucher.customer} ${voucher.email} ${voucher.product} ${voucher.value} ${voucher.shopId}`,
    );
    return haystack.includes(normalized);
  });
}

export function getAdminVoucherByCode(
  code: string,
  vouchers: AdminSoldVoucher[] = [],
) {
  const normalized = normalizeVoucherCode(code);
  if (!normalized) return undefined;
  return vouchers.find(
    (voucher) => normalizeVoucherCode(voucher.code) === normalized,
  );
}

export function getRecentAdminVouchers(
  limit = 4,
  vouchers: AdminSoldVoucher[] = [],
) {
  return vouchers.slice(0, limit);
}

export function getRecentAdminCustomers(
  limit = 4,
  vouchers: AdminSoldVoucher[] = [],
) {
  const seen = new Set<string>();
  const customers: { customer: string; voucher: AdminSoldVoucher }[] = [];

  for (const voucher of vouchers) {
    if (seen.has(voucher.customer)) continue;
    seen.add(voucher.customer);
    customers.push({ customer: voucher.customer, voucher });
    if (customers.length >= limit) break;
  }

  return customers;
}
