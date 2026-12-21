import type { ShopId } from "@/data/admin-voucher-settings";
import { fetchAresCompanyByIco } from "@/lib/ares";
import { createAdminClient } from "@/lib/supabase/admin";
import type { VatBreakdownPart } from "@/lib/voucher-vat";
import { generateInvoicePdfBuffer } from "./generate-invoice-pdf";
import { buildInvoiceLines } from "./invoice-lines";
import { getNextInvoiceNumber } from "./invoice-number";

export type OrderInvoicePayload = {
  recipientType?: "company" | "person" | null;
  companyId?: string;
  /** Obchodní jméno z ARES / ručně. */
  companyName?: string;
  vatId?: string;
  email?: string;
  firstName?: string;
  lastName?: string;
  addressLine1?: string;
  city?: string;
  postalCode?: string;
  note?: string;
};

type IssueInvoiceInput = {
  orderId: string;
  orderNumber: string;
  shopId: ShopId;
  totalCzk: number;
  shippingFeeCzk: number;
  quantity: number;
  productName: string;
  buyerName: string;
  invoice: OrderInvoicePayload;
  paidAt?: string | null;
  unitPriceCzk?: number;
  itemKind?: "amount" | "experience" | string | null;
  vatParts?: VatBreakdownPart[] | null;
  deliveryMethod?: string | null;
};

export type IssueInvoicePdfInput = {
  shopId: ShopId;
  totalCzk: number;
  shippingFeeCzk?: number;
  quantity?: number;
  productName: string;
  buyerName: string;
  invoice: OrderInvoicePayload;
  paymentMethodLabel: string;
  footerNote: string;
  issuedAt?: Date;
  existingInvoiceNumber?: string | null;
  unitPriceCzk?: number;
  itemKind?: "amount" | "experience" | string | null;
  vatParts?: VatBreakdownPart[] | null;
  vatBreakdownRaw?: unknown;
  deliveryMethod?: string | null;
};

function asTrimmed(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function toDateOnly(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function customerFromInvoice(
  invoice: OrderInvoicePayload,
  buyerName: string,
): { name: string; ico: string; dic: string; address: string } {
  if (invoice.recipientType === "person") {
    const name =
      [asTrimmed(invoice.firstName), asTrimmed(invoice.lastName)]
        .filter(Boolean)
        .join(" ") || buyerName;
    const parts = [
      asTrimmed(invoice.addressLine1),
      [asTrimmed(invoice.postalCode), asTrimmed(invoice.city)]
        .filter(Boolean)
        .join(" "),
    ].filter(Boolean);
    return { name, ico: "", dic: "", address: parts.join(", ") };
  }

  const ico = asTrimmed(invoice.companyId);
  const dic = asTrimmed(invoice.vatId).toUpperCase();
  const name =
    asTrimmed(invoice.companyName) ||
    (ico ? `Odběratel IČO ${ico}` : buyerName || "Odběratel");
  const parts = [
    asTrimmed(invoice.addressLine1),
    [asTrimmed(invoice.postalCode), asTrimmed(invoice.city)]
      .filter(Boolean)
      .join(" "),
  ].filter(Boolean);
  return { name, ico, dic, address: parts.join(", ") };
}

/** Doplní chybějící firemní údaje z ARES podle IČO (serverový fallback). */
async function enrichCompanyInvoiceFromAres(
  invoice: OrderInvoicePayload,
): Promise<OrderInvoicePayload> {
  if (invoice.recipientType !== "company") return invoice;
  const ico = asTrimmed(invoice.companyId);
  if (!ico) return invoice;
  if (
    asTrimmed(invoice.companyName) &&
    asTrimmed(invoice.addressLine1) &&
    asTrimmed(invoice.vatId)
  ) {
    return invoice;
  }

  try {
    const company = await fetchAresCompanyByIco(ico);
    if (!company) return invoice;
    return {
      ...invoice,
      companyId: company.ico,
      companyName: asTrimmed(invoice.companyName) || company.name,
      vatId: asTrimmed(invoice.vatId) || company.dic,
      addressLine1: asTrimmed(invoice.addressLine1) || company.addressLine1,
      city: asTrimmed(invoice.city) || company.city,
      postalCode: asTrimmed(invoice.postalCode) || company.postalCode,
    };
  } catch (error) {
    console.error("enrichCompanyInvoiceFromAres", error);
    return invoice;
  }
}

function createInvoicePdfPath(shopId: ShopId, invoiceNumber: string) {
  const safe = invoiceNumber.replace(/[^\w.-]+/g, "_");
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}`;
  return `invoices/${shopId}/${safe}-${id}.pdf`;
}

/** Vygeneruje a uloží PDF faktury (bez vazby na voucher_orders). */
export async function issueInvoicePdf(input: IssueInvoicePdfInput) {
  const admin = createAdminClient();
  const issuedAt = input.issuedAt ?? new Date();
  const issueDate = toDateOnly(issuedAt);
  const quantity = input.quantity ?? 1;
  const shippingFeeCzk = input.shippingFeeCzk ?? 0;
  const unitPriceCzk =
    input.unitPriceCzk != null
      ? Number(input.unitPriceCzk)
      : Math.max(
          0,
          Math.round(
            (Number(input.totalCzk) || 0) - (Number(shippingFeeCzk) || 0),
          ) / Math.max(1, quantity),
        );

  const invoiceNumber =
    input.existingInvoiceNumber && String(input.existingInvoiceNumber).trim()
      ? String(input.existingInvoiceNumber).trim()
      : await getNextInvoiceNumber(input.shopId);

  const invoice = await enrichCompanyInvoiceFromAres(input.invoice);
  const customer = customerFromInvoice(invoice, input.buyerName);
  const built = buildInvoiceLines({
    productName: input.productName,
    quantity,
    unitPriceCzk,
    vatParts: input.vatParts,
    vatBreakdownRaw: input.vatBreakdownRaw,
    itemKind: input.itemKind,
    shippingFeeCzk,
    deliveryMethod: input.deliveryMethod,
  });

  const pdfBytes = await generateInvoicePdfBuffer({
    shopId: input.shopId,
    invoiceNumber,
    issueDate,
    dueDate: issueDate,
    dueDateLabel: "Datum úhrady",
    description: input.productName,
    amount: built.totalWithVatCzk,
    lines: built.lines,
    recap: built.recap,
    totalExVatCzk: built.totalExVatCzk,
    totalVatCzk: built.totalVatCzk,
    totalWithVatCzk: built.totalWithVatCzk,
    paidCzk: built.totalWithVatCzk,
    customerName: customer.name,
    customerIco: customer.ico,
    customerDic: customer.dic,
    customerAddress: customer.address,
    paymentMethod: input.paymentMethodLabel,
    footerNote: input.footerNote,
  });

  const path = createInvoicePdfPath(input.shopId, invoiceNumber);
  const { error: uploadError } = await admin.storage
    .from("voucher-pdfs")
    .upload(path, pdfBytes, {
      contentType: "application/pdf",
      upsert: false,
      cacheControl: "3600",
    });

  if (uploadError) {
    throw new Error(uploadError.message);
  }

  const {
    data: { publicUrl },
  } = admin.storage.from("voucher-pdfs").getPublicUrl(path);

  return {
    invoiceNumber,
    pdfUrl: publicUrl,
    pdfBytes,
  };
}

/**
 * Vystaví PDF fakturu pro zaplacenou objednávku, uloží do storage
 * a zapíše číslo + URL na voucher_orders.
 * Idempotentní - pokud už invoice_number existuje, nic negeneruje.
 */
export async function issueInvoiceForPaidOrder(input: IssueInvoiceInput) {
  const admin = createAdminClient();

  const { data: existing, error: existingError } = await admin
    .from("voucher_orders")
    .select("invoice_number, invoice_pdf_url")
    .eq("id", input.orderId)
    .maybeSingle();

  if (existingError) {
    throw new Error(existingError.message);
  }

  if (existing?.invoice_number && existing?.invoice_pdf_url) {
    return {
      skipped: true as const,
      invoiceNumber: String(existing.invoice_number),
      pdfUrl: String(existing.invoice_pdf_url),
      pdfBytes: null as Buffer | null,
    };
  }

  const issued = await issueInvoicePdf({
    shopId: input.shopId,
    totalCzk: input.totalCzk,
    shippingFeeCzk: input.shippingFeeCzk,
    quantity: input.quantity,
    productName: input.productName,
    buyerName: input.buyerName,
    invoice: input.invoice,
    paymentMethodLabel: "Online platba (Comgate)",
    footerNote:
      "Tato faktura byla uhrazena online přes platební bránu Comgate.",
    issuedAt: input.paidAt ? new Date(input.paidAt) : new Date(),
    existingInvoiceNumber: existing?.invoice_number
      ? String(existing.invoice_number)
      : null,
    unitPriceCzk: input.unitPriceCzk,
    itemKind: input.itemKind,
    vatParts: input.vatParts,
    deliveryMethod: input.deliveryMethod,
  });

  const { error: updateError } = await admin
    .from("voucher_orders")
    .update({
      invoice_number: issued.invoiceNumber,
      invoice_pdf_url: issued.pdfUrl,
      updated_at: new Date().toISOString(),
    })
    .eq("id", input.orderId);

  if (updateError) {
    throw new Error(updateError.message);
  }

  return {
    skipped: false as const,
    invoiceNumber: issued.invoiceNumber,
    pdfUrl: issued.pdfUrl,
    pdfBytes: issued.pdfBytes,
  };
}
