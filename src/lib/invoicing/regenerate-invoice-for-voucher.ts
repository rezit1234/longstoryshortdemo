import type { ShopId } from "@/data/admin-voucher-settings";
import { normalizeVoucherCode } from "@/data/admin-voucher-settings";
import { createAdminClient } from "@/lib/supabase/admin";
import { parseVatBreakdown } from "@/lib/voucher-vat";
import {
  formatPaymentMethodLabel,
  isManualPaymentMethod,
} from "@/lib/voucher-payment-method";
import {
  issueInvoicePdf,
  type OrderInvoicePayload,
} from "./issue-invoice-for-order";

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

function asTrimmed(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

export type RegeneratedInvoice = {
  invoiceNumber: string;
  pdfUrl: string;
  pdfBytes: Buffer;
  productName: string;
  buyerName: string;
  shopId: ShopId;
  code: string;
  validUntilRaw: string;
  deliveryMethod: string;
  orderNumber?: string;
};

/**
 * Přegeneruje PDF daňového dokladu (nový vzor s DPH) se stejným číslem,
 * uloží novou URL na sold_vouchers / voucher_orders.
 */
export async function regenerateInvoicePdfForSoldVoucher(params: {
  code: string;
  invoice?: OrderInvoicePayload | null;
}): Promise<RegeneratedInvoice> {
  const code = normalizeVoucherCode(params.code);
  if (!code) throw new Error("Neplatný kód poukazu.");
  const admin = createAdminClient();

  const { data: voucher, error: voucherError } = await admin
    .from("sold_vouchers")
    .select(
      "id, code, shop_id, product_name, item_kind, unit_price_czk, shipping_fee_share_czk, buyer_name, buyer_email, valid_until, order_id, payment_method, payment_method_note, invoice_number, invoice_pdf_url, delivery_method, vat_breakdown",
    )
    .eq("code_normalized", code)
    .maybeSingle();

  if (voucherError) throw new Error(voucherError.message);
  if (!voucher) throw new Error("Poukaz nenalezen.");

  const shopId = asShopId(String(voucher.shop_id));
  const productName = String(voucher.product_name || "Dárkový poukaz");
  const buyerName = String(voucher.buyer_name || "Zákazník");
  const deliveryMethod = String(voucher.delivery_method || "email");

  const orderId =
    typeof voucher.order_id === "string" && voucher.order_id.trim()
      ? voucher.order_id.trim()
      : null;

  let quantity = 1;
  let shippingFeeCzk = Number(voucher.shipping_fee_share_czk) || 0;
  let unitPriceCzk = Number(voucher.unit_price_czk) || 0;
  let totalCzk = unitPriceCzk + shippingFeeCzk;
  let orderNumber: string | undefined;
  let paidAt: string | null = null;
  let orderBuyerName = buyerName;
  let orderInvoice: OrderInvoicePayload | null = null;
  let existingNumber = asTrimmed(voucher.invoice_number);

  if (orderId) {
    const { data: order, error: orderError } = await admin
      .from("voucher_orders")
      .select(
        "order_number, total_czk, shipping_fee_czk, quantity, unit_price_czk, paid_at, buyer, invoice, invoice_number",
      )
      .eq("id", orderId)
      .maybeSingle();
    if (orderError) throw new Error(orderError.message);
    if (order) {
      orderNumber = String(order.order_number || "");
      quantity = Math.max(1, Number(order.quantity) || 1);
      shippingFeeCzk = Number(order.shipping_fee_czk) || 0;
      unitPriceCzk =
        Number(order.unit_price_czk) || Number(voucher.unit_price_czk) || 0;
      totalCzk =
        Number(order.total_czk) || unitPriceCzk * quantity + shippingFeeCzk;
      paidAt = order.paid_at ? String(order.paid_at) : null;
      orderBuyerName =
        asTrimmed((order.buyer as { name?: string } | null)?.name) || buyerName;
      if (order.invoice && typeof order.invoice === "object") {
        orderInvoice = order.invoice as OrderInvoicePayload;
      }
      // Číslo dokladu často sedí jen na objednávce (nepropsané na sold_vouchers).
      if (!existingNumber) {
        existingNumber = asTrimmed(order.invoice_number);
      }
    }
  }

  if (!existingNumber) {
    throw new Error("Daňový doklad ještě nebyl vystaven.");
  }

  const invoicePayload: OrderInvoicePayload = {
    ...(orderInvoice ?? {}),
    ...(params.invoice ?? {}),
    email:
      asTrimmed(params.invoice?.email) ||
      asTrimmed(orderInvoice?.email) ||
      asTrimmed(voucher.buyer_email) ||
      undefined,
  };

  const paymentLabel =
    formatPaymentMethodLabel(
      isManualPaymentMethod(voucher.payment_method)
        ? voucher.payment_method
        : null,
      voucher.payment_method_note,
    ) ||
    (orderId ? "Online platba (Comgate)" : "Ruční platba");

  const footerNote = orderId
    ? "Tato faktura byla uhrazena online přes platební bránu Comgate."
    : `Tato faktura byla vystavena k poukazu ${code}. Platba: ${paymentLabel}.`;

  const issued = await issueInvoicePdf({
    shopId,
    totalCzk,
    shippingFeeCzk,
    quantity,
    productName,
    buyerName: orderBuyerName,
    invoice: invoicePayload,
    paymentMethodLabel: paymentLabel,
    footerNote,
    issuedAt: paidAt ? new Date(paidAt) : new Date(),
    existingInvoiceNumber: existingNumber,
    unitPriceCzk,
    itemKind: voucher.item_kind,
    vatParts: parseVatBreakdown(voucher.vat_breakdown),
    vatBreakdownRaw: voucher.vat_breakdown,
    deliveryMethod,
  });

  if (orderId) {
    await admin
      .from("voucher_orders")
      .update({
        invoice_pdf_url: issued.pdfUrl,
        updated_at: new Date().toISOString(),
      })
      .eq("id", orderId);

    await admin
      .from("sold_vouchers")
      .update({
        invoice_number: issued.invoiceNumber,
        invoice_pdf_url: issued.pdfUrl,
        updated_at: new Date().toISOString(),
      })
      .eq("order_id", orderId);
  } else {
    await admin
      .from("sold_vouchers")
      .update({
        invoice_number: issued.invoiceNumber,
        invoice_pdf_url: issued.pdfUrl,
        updated_at: new Date().toISOString(),
      })
      .eq("id", voucher.id);
  }

  return {
    invoiceNumber: issued.invoiceNumber,
    pdfUrl: issued.pdfUrl,
    pdfBytes: issued.pdfBytes,
    productName,
    buyerName: orderBuyerName,
    shopId,
    code: String(voucher.code),
    validUntilRaw: String(voucher.valid_until || ""),
    deliveryMethod,
    orderNumber,
  };
}
