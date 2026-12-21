import type { ShopId } from "@/data/admin-voucher-settings";
import { normalizeVoucherCode } from "@/data/admin-voucher-settings";
import { isValidEmail } from "@/lib/checkout";
import { sendVoucherEmail } from "@/lib/email/send-voucher-email";
import {
  issueInvoiceForPaidOrder,
  issueInvoicePdf,
  type OrderInvoicePayload,
} from "@/lib/invoicing/issue-invoice-for-order";
import { regenerateInvoicePdfForSoldVoucher } from "@/lib/invoicing/regenerate-invoice-for-voucher";
import {
  formatPaymentMethodLabel,
  isManualPaymentMethod,
} from "@/lib/voucher-payment-method";
import { parseVatBreakdown } from "@/lib/voucher-vat";
import { createAdminClient } from "@/lib/supabase/admin";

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

function formatValidUntil(value: string) {
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return value;
  return `${d}. ${m}. ${y}`;
}

export function validateInvoicePayload(
  invoice: OrderInvoicePayload | null | undefined,
): OrderInvoicePayload {
  if (
    invoice?.recipientType !== "person" &&
    invoice?.recipientType !== "company"
  ) {
    throw new Error("Zvolte typ daňového dokladu.");
  }
  if (!isValidEmail(asTrimmed(invoice.email))) {
    throw new Error("Zadejte platný e-mail pro daňový doklad.");
  }
  if (invoice.recipientType === "company") {
    const ico = asTrimmed(invoice.companyId).replace(/\D/g, "");
    if (ico.length < 7) {
      throw new Error("Zadejte platné IČO.");
    }
  }
  if (invoice.recipientType === "person") {
    if (
      !asTrimmed(invoice.firstName) ||
      !asTrimmed(invoice.lastName) ||
      !asTrimmed(invoice.addressLine1) ||
      !asTrimmed(invoice.city) ||
      !asTrimmed(invoice.postalCode)
    ) {
      throw new Error("Vyplňte údaje daňového dokladu na jméno.");
    }
  }
  return {
    recipientType: invoice.recipientType,
    companyId: asTrimmed(invoice.companyId) || undefined,
    companyName: asTrimmed(invoice.companyName) || undefined,
    vatId: asTrimmed(invoice.vatId) || undefined,
    email: asTrimmed(invoice.email),
    firstName: asTrimmed(invoice.firstName) || undefined,
    lastName: asTrimmed(invoice.lastName) || undefined,
    addressLine1: asTrimmed(invoice.addressLine1) || undefined,
    city: asTrimmed(invoice.city) || undefined,
    postalCode: asTrimmed(invoice.postalCode) || undefined,
    note: asTrimmed(invoice.note) || undefined,
  };
}

async function downloadPdfBytes(
  admin: ReturnType<typeof createAdminClient>,
  pdfUrl: string,
) {
  const marker = "/voucher-pdfs/";
  const markerIndex = pdfUrl.indexOf(marker);
  if (markerIndex >= 0) {
    const path = decodeURIComponent(
      pdfUrl.slice(markerIndex + marker.length).split("?")[0] ?? "",
    );
    if (path) {
      const { data, error } = await admin.storage
        .from("voucher-pdfs")
        .download(path);
      if (!error && data) {
        return Buffer.from(await data.arrayBuffer());
      }
    }
  }
  const response = await fetch(pdfUrl);
  if (!response.ok) return null;
  return Buffer.from(await response.arrayBuffer());
}

export type RetrospectiveInvoiceResult = {
  invoiceNumber: string;
  pdfUrl: string;
  emailTo: string;
  created: boolean;
};

/**
 * Vystaví (nebo znovu odešle) daňový doklad k existujícímu poukazu.
 * Při znovuodeslání vždy přegeneruje PDF s aktuálním rozpisem DPH.
 */
export async function issueRetrospectiveInvoiceForSoldVoucher(params: {
  code: string;
  invoice: OrderInvoicePayload;
}): Promise<RetrospectiveInvoiceResult> {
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
  const validUntil = formatValidUntil(String(voucher.valid_until || ""));
  const deliveryMethod = String(voucher.delivery_method || "email");
  const vatParts = parseVatBreakdown(voucher.vat_breakdown);

  const orderId =
    typeof voucher.order_id === "string" && voucher.order_id.trim()
      ? voucher.order_id.trim()
      : null;

  type OrderRow = {
    id: string;
    order_number: string | null;
    total_czk: number | null;
    shipping_fee_czk: number | null;
    quantity: number | null;
    unit_price_czk: number | null;
    invoice_number: string | null;
    invoice_pdf_url: string | null;
    paid_at: string | null;
    buyer: { name?: string } | null;
  };

  let order: OrderRow | null = null;
  let orderNumber: string | undefined;
  let quantity = 1;
  let hasExistingInvoice = Boolean(
    asTrimmed(voucher.invoice_number) && asTrimmed(voucher.invoice_pdf_url),
  );

  if (orderId) {
    const { data, error: orderError } = await admin
      .from("voucher_orders")
      .select(
        "id, order_number, total_czk, shipping_fee_czk, quantity, unit_price_czk, invoice_number, invoice_pdf_url, paid_at, buyer",
      )
      .eq("id", orderId)
      .maybeSingle();
    if (orderError) throw new Error(orderError.message);
    if (!data) throw new Error("Objednávka k poukazu nenalezena.");
    order = data as OrderRow;
    orderNumber = String(order.order_number || "");
    quantity = Math.max(1, Number(order.quantity) || 1);
    if (order.invoice_number && order.invoice_pdf_url) {
      hasExistingInvoice = true;
    }
  }

  let invoiceNumber = "";
  let pdfUrl = "";
  let pdfBytes: Buffer | null = null;
  let created = false;

  if (hasExistingInvoice) {
    // Znovuodeslání: vždy nový PDF se stejným číslem.
    const emailOnly = {
      ...params.invoice,
      email:
        asTrimmed(params.invoice.email) ||
        asTrimmed(voucher.buyer_email) ||
        "",
    };
    if (!isValidEmail(asTrimmed(emailOnly.email))) {
      throw new Error("Zadejte platný e-mail pro daňový doklad.");
    }
    const regenerated = await regenerateInvoicePdfForSoldVoucher({
      code,
      invoice: emailOnly,
    });
    invoiceNumber = regenerated.invoiceNumber;
    pdfUrl = regenerated.pdfUrl;
    pdfBytes = regenerated.pdfBytes;
    orderNumber = regenerated.orderNumber || orderNumber;
    created = false;

    await sendVoucherEmail({
      shopId: regenerated.shopId,
      to: asTrimmed(emailOnly.email),
      buyerName: regenerated.buyerName,
      productName: regenerated.productName,
      code: regenerated.code,
      validUntil: formatValidUntil(regenerated.validUntilRaw),
      orderNumber,
      deliveryMethod: regenerated.deliveryMethod,
      purpose: "invoice_only",
      attachments: [
        {
          filename: `faktura-${invoiceNumber}.pdf`,
          content: pdfBytes,
        },
      ],
    });

    return {
      invoiceNumber,
      pdfUrl,
      emailTo: asTrimmed(emailOnly.email),
      created: false,
    };
  }

  const invoice = validateInvoicePayload(params.invoice);
  const emailTo = asTrimmed(invoice.email);

  if (orderId && order) {
    const totalCzk =
      Number(order.total_czk) || Number(voucher.unit_price_czk) || 0;
    const shippingFeeCzk = Number(order.shipping_fee_czk) || 0;
    const unitPriceCzk =
      Number(order.unit_price_czk) || Number(voucher.unit_price_czk) || 0;
    const issued = await issueInvoiceForPaidOrder({
      orderId,
      orderNumber: orderNumber || code,
      shopId,
      totalCzk,
      shippingFeeCzk,
      quantity,
      productName,
      buyerName: asTrimmed(order.buyer?.name) || buyerName,
      invoice,
      paidAt: order.paid_at ? String(order.paid_at) : null,
      unitPriceCzk,
      itemKind: voucher.item_kind,
      vatParts,
      deliveryMethod,
    });
    invoiceNumber = issued.invoiceNumber;
    pdfUrl = issued.pdfUrl;
    pdfBytes = issued.pdfBytes;
    created = !issued.skipped;

    if (!pdfBytes && pdfUrl) {
      pdfBytes = await downloadPdfBytes(admin, pdfUrl);
    }

    // Pokud už doklad existoval na orderu (race), přegeneruj nový vzor.
    if (issued.skipped && asTrimmed(order.invoice_number)) {
      const regenerated = await regenerateInvoicePdfForSoldVoucher({
        code,
        invoice,
      });
      invoiceNumber = regenerated.invoiceNumber;
      pdfUrl = regenerated.pdfUrl;
      pdfBytes = regenerated.pdfBytes;
      created = false;
    }

    await admin
      .from("voucher_orders")
      .update({
        invoice,
        updated_at: new Date().toISOString(),
      })
      .eq("id", orderId);

    await admin
      .from("sold_vouchers")
      .update({
        invoice_number: invoiceNumber,
        invoice_pdf_url: pdfUrl,
        updated_at: new Date().toISOString(),
      })
      .eq("order_id", orderId);
  } else {
    const unit = Number(voucher.unit_price_czk) || 0;
    const shipping = Number(voucher.shipping_fee_share_czk) || 0;
    const paymentLabel =
      formatPaymentMethodLabel(
        isManualPaymentMethod(voucher.payment_method)
          ? voucher.payment_method
          : null,
        voucher.payment_method_note,
      ) || "Ruční platba";
    const issued = await issueInvoicePdf({
      shopId,
      totalCzk: unit + shipping,
      shippingFeeCzk: shipping,
      quantity: 1,
      productName,
      buyerName,
      invoice,
      paymentMethodLabel: paymentLabel,
      footerNote: `Tato faktura byla vystavena dodatečně k poukazu ${code}. Platba: ${paymentLabel}.`,
      issuedAt: new Date(),
      unitPriceCzk: unit,
      itemKind: voucher.item_kind,
      vatParts,
      vatBreakdownRaw: voucher.vat_breakdown,
      deliveryMethod,
    });
    invoiceNumber = issued.invoiceNumber;
    pdfUrl = issued.pdfUrl;
    pdfBytes = issued.pdfBytes;
    created = true;

    const { error: patchError } = await admin
      .from("sold_vouchers")
      .update({
        invoice_number: invoiceNumber,
        invoice_pdf_url: pdfUrl,
        updated_at: new Date().toISOString(),
      })
      .eq("id", voucher.id);
    if (patchError) throw new Error(patchError.message);
  }

  if (!pdfBytes) {
    throw new Error("PDF daňového dokladu není k dispozici.");
  }

  if (
    invoiceNumber &&
    pdfUrl &&
    (asTrimmed(voucher.invoice_number) !== invoiceNumber ||
      asTrimmed(voucher.invoice_pdf_url) !== pdfUrl)
  ) {
    await admin
      .from("sold_vouchers")
      .update({
        invoice_number: invoiceNumber,
        invoice_pdf_url: pdfUrl,
        updated_at: new Date().toISOString(),
      })
      .eq("id", voucher.id);
  }

  await sendVoucherEmail({
    shopId,
    to: emailTo,
    buyerName,
    productName,
    code: String(voucher.code),
    validUntil,
    orderNumber,
    deliveryMethod,
    purpose: "invoice_only",
    attachments: [
      {
        filename: `faktura-${invoiceNumber}.pdf`,
        content: pdfBytes,
      },
    ],
  });

  return { invoiceNumber, pdfUrl, emailTo, created };
}
