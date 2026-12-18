import {
  ADMIN_VOUCHER_STATUS_LABELS,
  type AdminRedeemablePart,
  type AdminSoldVoucher,
  type AdminVoucherItemKind,
  type AdminVoucherShippingAddress,
  type AdminVoucherStatus,
} from "@/data/admin-vouchers";
import type { createAdminClient } from "@/lib/supabase/admin";
import type { ShopId } from "@/data/admin-voucher-settings";
import { formatCzk } from "@/data/vouchers";
import {
  formatPaymentMethodLabel,
  isManualPaymentMethod,
  type ManualPaymentMethod,
} from "@/lib/voucher-payment-method";
import { normalizeAmountDesign } from "@/lib/voucher-design";
import {
  formatNightsCs,
  formatPiecesCs,
  parseRedeemableParts,
  quantityUnitFromSoldProduct,
} from "@/lib/voucher-redemption";

export type SoldVoucherRow = {
  code: string;
  shop_id: string;
  product_name: string;
  unit_price_czk: number;
  shipping_fee_share_czk: number;
  status: string;
  purchased_at: string;
  valid_until: string;
  buyer_name: string;
  buyer_email: string;
  buyer_phone: string;
  delivery_method: string;
  shipping_address: AdminVoucherShippingAddress | null;
  pdf_url?: string | null;
  item_kind?: string | null;
  design?: string | null;
  remaining_czk?: number | null;
  redeemable_parts?: unknown;
  is_gift?: boolean | null;
  delivery_email?: string | null;
  recipient_name?: string | null;
  payment_method?: string | null;
  payment_method_note?: string | null;
  redeemed_note?: string | null;
  redeemed_at?: string | null;
  note?: string | null;
  tracking_number?: string | null;
  seats?: number | null;
  remaining_seats?: number | null;
  invoice_number?: string | null;
  invoice_pdf_url?: string | null;
  order_id?: string | null;
};

function formatDateCs(isoOrDate: string) {
  const date = new Date(isoOrDate);
  if (Number.isNaN(date.getTime())) {
    // date-only YYYY-MM-DD
    const [y, m, d] = isoOrDate.split("-").map(Number);
    if (y && m && d) return `${d}. ${m}. ${y}`;
    return isoOrDate;
  }
  return `${date.getDate()}. ${date.getMonth() + 1}. ${date.getFullYear()}`;
}

/** Normalize DB date / timestamp to `YYYY-MM-DD`. */
export function toValidUntilIso(isoOrDate: string) {
  const trimmed = isoOrDate.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) return trimmed.slice(0, 10);
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return "";
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function deliveryLabel(method: string) {
  if (method === "post") return "Pošta - dárkové balení";
  if (method === "pickup") return "Vyzvednutí";
  return "E-mail";
}

function asStatus(value: string): AdminVoucherStatus {
  if (
    value === "active" ||
    value === "awaiting_shipment" ||
    value === "awaiting_pickup" ||
    value === "redeemed" ||
    value === "expired" ||
    value === "cancelled"
  ) {
    return value;
  }
  return "active";
}

function asShopId(value: string): ShopId {
  if (
    value === "lss" ||
    value === "bistrocentral" ||
    value === "culinaryacademy"
  ) {
    return value;
  }
  return "lss";
}

function asItemKind(value: unknown): AdminVoucherItemKind | undefined {
  if (value === "amount" || value === "experience") return value;
  return undefined;
}

function formatValueLabel(row: SoldVoucherRow) {
  const unit = Number(row.unit_price_czk) || 0;
  const itemKind = asItemKind(row.item_kind);
  if (itemKind === "amount" && row.remaining_czk != null) {
    const remaining = Number(row.remaining_czk);
    if (Number.isFinite(remaining) && remaining !== unit) {
      return `${formatCzk(remaining)} / ${formatCzk(unit)}`;
    }
  }
  const seats = asPositiveInt(row.seats);
  const remainingSeats =
    seats == null ? null : (asNonNegInt(row.remaining_seats) ?? seats);
  const quantityUnit = quantityUnitFromSoldProduct(row.product_name, seats);
  if (
    (quantityUnit === "piece" || quantityUnit === "night") &&
    seats != null &&
    remainingSeats != null
  ) {
    if (quantityUnit === "night") {
      if (remainingSeats !== seats) {
        return `${remainingSeats} / ${seats} nocí · ${formatCzk(unit)}`;
      }
      return `${formatNightsCs(seats)} · ${formatCzk(unit)}`;
    }
    if (remainingSeats !== seats) {
      return `${remainingSeats} / ${seats} ks · ${formatCzk(unit)}`;
    }
    return `${formatPiecesCs(seats)} · ${formatCzk(unit)}`;
  }
  return formatCzk(unit);
}

function asPositiveInt(value: unknown): number | null {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) return null;
  return n;
}

function asNonNegInt(value: unknown): number | null {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) return null;
  return n;
}

export function mapSoldVoucherRow(row: SoldVoucherRow): AdminSoldVoucher {
  const status = asStatus(row.status);
  const packaging =
    row.shipping_fee_share_czk > 0 ? formatCzk(row.shipping_fee_share_czk) : null;
  const total = row.unit_price_czk + (row.shipping_fee_share_czk || 0);
  const parts = parseRedeemableParts(row.redeemable_parts) as
    | AdminRedeemablePart[]
    | null;
  const itemKind = asItemKind(row.item_kind);

  return {
    code: row.code,
    shopId: asShopId(row.shop_id),
    customer: row.buyer_name,
    email: row.buyer_email,
    phone: row.buyer_phone,
    product: row.product_name,
    value: formatValueLabel(row),
    packagingFee: packaging,
    totalPaid: formatCzk(total),
    purchasedAt: formatDateCs(row.purchased_at),
    validUntil: formatDateCs(row.valid_until),
    validUntilIso: toValidUntilIso(row.valid_until),
    deliveryMethod: deliveryLabel(row.delivery_method),
    status,
    statusLabel: ADMIN_VOUCHER_STATUS_LABELS[status],
    shippingAddress: row.shipping_address ?? undefined,
    pdfUrl:
      typeof row.pdf_url === "string" && row.pdf_url.trim()
        ? row.pdf_url.trim()
        : null,
    itemKind,
    design:
      itemKind === "amount" ? normalizeAmountDesign(row.design) : null,
    unitPriceCzk: Number(row.unit_price_czk) || 0,
    remainingCzk:
      itemKind === "amount"
        ? row.remaining_czk == null
          ? Number(row.unit_price_czk) || 0
          : Number(row.remaining_czk)
        : null,
    seats: asPositiveInt(row.seats),
    remainingSeats: (() => {
      const seats = asPositiveInt(row.seats);
      if (seats == null) return null;
      return asNonNegInt(row.remaining_seats) ?? seats;
    })(),
    quantityUnit: quantityUnitFromSoldProduct(
      row.product_name,
      asPositiveInt(row.seats),
    ),
    redeemableParts: parts,
    isGift: Boolean(row.is_gift),
    deliveryEmail:
      typeof row.delivery_email === "string" && row.delivery_email.trim()
        ? row.delivery_email.trim()
        : null,
    recipientName:
      typeof row.recipient_name === "string" ? row.recipient_name : "",
    canUndo: false,
    paymentMethod: isManualPaymentMethod(row.payment_method)
      ? (row.payment_method as ManualPaymentMethod)
      : null,
    paymentMethodNote:
      typeof row.payment_method_note === "string" &&
      row.payment_method_note.trim()
        ? row.payment_method_note.trim()
        : null,
    paymentMethodLabel: formatPaymentMethodLabel(
      isManualPaymentMethod(row.payment_method) ? row.payment_method : null,
      row.payment_method_note,
    ),
    note:
      typeof row.note === "string" && row.note.trim() ? row.note.trim() : null,
    trackingNumber:
      typeof row.tracking_number === "string" && row.tracking_number.trim()
        ? row.tracking_number.trim()
        : null,
    redeemedNote:
      typeof row.redeemed_note === "string" && row.redeemed_note.trim()
        ? row.redeemed_note.trim()
        : null,
    redeemedLabel:
      typeof row.redeemed_note === "string" && row.redeemed_note.trim()
        ? row.redeemed_note.trim()
        : status === "redeemed"
          ? "Uplatněno"
          : null,
    invoiceNumber:
      typeof row.invoice_number === "string" && row.invoice_number.trim()
        ? row.invoice_number.trim()
        : null,
    invoicePdfUrl:
      typeof row.invoice_pdf_url === "string" && row.invoice_pdf_url.trim()
        ? row.invoice_pdf_url.trim()
        : null,
  };
}

/**
 * Doplní číslo/URL daňového dokladu z voucher_orders, pokud na poukazu chybí.
 */
export async function enrichVouchersInvoiceFromOrders(
  admin: ReturnType<typeof createAdminClient>,
  vouchers: AdminSoldVoucher[],
  orderIdByCode: Map<string, string | null | undefined>,
): Promise<AdminSoldVoucher[]> {
  const missing = vouchers.filter(
    (voucher) =>
      !voucher.invoiceNumber &&
      Boolean(orderIdByCode.get(voucher.code)?.trim()),
  );
  if (missing.length === 0) return vouchers;

  const orderIds = [
    ...new Set(
      missing
        .map((voucher) => orderIdByCode.get(voucher.code)?.trim() || "")
        .filter(Boolean),
    ),
  ];
  if (orderIds.length === 0) return vouchers;

  const { data, error } = await admin
    .from("voucher_orders")
    .select("id, invoice_number, invoice_pdf_url")
    .in("id", orderIds);

  if (error || !data?.length) return vouchers;

  const byOrderId = new Map(
    data.map((row) => [
      String(row.id),
      {
        invoiceNumber:
          typeof row.invoice_number === "string" && row.invoice_number.trim()
            ? row.invoice_number.trim()
            : null,
        invoicePdfUrl:
          typeof row.invoice_pdf_url === "string" && row.invoice_pdf_url.trim()
            ? row.invoice_pdf_url.trim()
            : null,
      },
    ]),
  );

  return vouchers.map((voucher) => {
    if (voucher.invoiceNumber) return voucher;
    const orderId = orderIdByCode.get(voucher.code)?.trim();
    if (!orderId) return voucher;
    const fromOrder = byOrderId.get(orderId);
    if (!fromOrder?.invoiceNumber || !fromOrder.invoicePdfUrl) return voucher;
    return {
      ...voucher,
      invoiceNumber: fromOrder.invoiceNumber,
      invoicePdfUrl: fromOrder.invoicePdfUrl,
    };
  });
}
