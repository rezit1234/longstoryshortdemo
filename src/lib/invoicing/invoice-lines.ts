import {
  buildAmountVatBreakdown,
  parseVatBreakdown,
  type VatBreakdownPart,
} from "@/lib/voucher-vat";

/** Sazba DPH pro dopravu / dárkové balení (potvrdit s klientem). */
export const SHIPPING_VAT_RATE = 21;

export type InvoiceLineItem = {
  title: string;
  /** Cena za 1 ks vč. DPH. */
  unitPriceWithVatCzk: number;
  quantity: number;
  rate: number;
  amountExVatCzk: number;
  vatAmountCzk: number;
  amountWithVatCzk: number;
};

export type InvoiceVatRecapRow = {
  rate: number;
  label: string;
  amountExVatCzk: number;
  vatAmountCzk: number;
  amountWithVatCzk: number;
};

export type InvoiceLinesResult = {
  lines: InvoiceLineItem[];
  recap: InvoiceVatRecapRow[];
  totalExVatCzk: number;
  totalVatCzk: number;
  totalWithVatCzk: number;
};

function roundCzk(value: number) {
  return Math.max(0, Math.round(Number(value) || 0));
}

function scalePart(part: VatBreakdownPart, quantity: number): VatBreakdownPart {
  const qty = Math.max(1, Math.round(quantity) || 1);
  if (qty === 1) return part;
  return {
    rate: part.rate,
    amountWithVatCzk: roundCzk(part.amountWithVatCzk * qty),
    amountExVatCzk: roundCzk(part.amountExVatCzk * qty),
    vatAmountCzk: roundCzk(part.vatAmountCzk * qty),
  };
}

function splitGrossByRate(gross: number, rate: number): VatBreakdownPart {
  const amountWithVatCzk = roundCzk(gross);
  if (rate <= 0) {
    return {
      rate: 0,
      amountWithVatCzk,
      amountExVatCzk: amountWithVatCzk,
      vatAmountCzk: 0,
    };
  }
  const amountExVatCzk = roundCzk(amountWithVatCzk / (1 + rate / 100));
  return {
    rate,
    amountWithVatCzk,
    amountExVatCzk,
    vatAmountCzk: amountWithVatCzk - amountExVatCzk,
  };
}

export function shippingFeeLabel(deliveryMethod?: string | null) {
  const method = String(deliveryMethod || "").trim().toLowerCase();
  if (method === "post") return "Doprava / dárkové balení";
  if (method === "pickup") return "Dárkové balení (vyzvednutí)";
  return "Doprava / balení";
}

function rateLabel(rate: number) {
  if (rate <= 0) return "Zboží a služby 0 %";
  const text = Number.isInteger(rate)
    ? String(rate)
    : String(Math.round(rate * 100) / 100);
  return `Zboží a služby ${text} %`;
}

function lineTitle(productName: string, part: VatBreakdownPart, partsCount: number) {
  if (partsCount <= 1) return productName;
  if (part.rate <= 0) return `${productName} (bez DPH)`;
  return `${productName} (${part.rate} %)`;
}

/**
 * Sestaví řádky daňového dokladu z snapshotu DPH poukazu + dopravy/balení.
 * Ceny na vstupu jsou brutto (vč. DPH).
 */
export function buildInvoiceLines(params: {
  productName: string;
  quantity?: number;
  unitPriceCzk: number;
  vatParts?: VatBreakdownPart[] | null;
  vatBreakdownRaw?: unknown;
  itemKind?: "amount" | "experience" | string | null;
  shippingFeeCzk?: number;
  deliveryMethod?: string | null;
}): InvoiceLinesResult {
  const quantity = Math.max(1, Math.round(Number(params.quantity) || 1));
  const unitPrice = roundCzk(params.unitPriceCzk);
  const productName =
    String(params.productName || "").trim() || "Dárkový poukaz";

  let unitParts =
    params.vatParts ??
    parseVatBreakdown(params.vatBreakdownRaw) ??
    null;

  if (!unitParts || unitParts.length === 0) {
    if (params.itemKind === "experience") {
      // Fallback bez snapshotu: jedna sazba 12 % (ubytování/jídlo default).
      unitParts = [splitGrossByRate(unitPrice, 12)];
    } else {
      unitParts = buildAmountVatBreakdown(unitPrice);
    }
  }

  const lines: InvoiceLineItem[] = unitParts.map((part) => {
    const scaled = scalePart(part, quantity);
    return {
      title: lineTitle(productName, part, unitParts!.length),
      unitPriceWithVatCzk: roundCzk(part.amountWithVatCzk),
      quantity,
      rate: part.rate,
      amountExVatCzk: scaled.amountExVatCzk,
      vatAmountCzk: scaled.vatAmountCzk,
      amountWithVatCzk: scaled.amountWithVatCzk,
    };
  });

  const shippingFeeCzk = roundCzk(params.shippingFeeCzk ?? 0);
  if (shippingFeeCzk > 0) {
    const ship = splitGrossByRate(shippingFeeCzk, SHIPPING_VAT_RATE);
    lines.push({
      title: shippingFeeLabel(params.deliveryMethod),
      unitPriceWithVatCzk: ship.amountWithVatCzk,
      quantity: 1,
      rate: ship.rate,
      amountExVatCzk: ship.amountExVatCzk,
      vatAmountCzk: ship.vatAmountCzk,
      amountWithVatCzk: ship.amountWithVatCzk,
    });
  }

  const recapMap = new Map<number, InvoiceVatRecapRow>();
  for (const line of lines) {
    const key = line.rate;
    const existing = recapMap.get(key);
    if (existing) {
      existing.amountExVatCzk += line.amountExVatCzk;
      existing.vatAmountCzk += line.vatAmountCzk;
      existing.amountWithVatCzk += line.amountWithVatCzk;
    } else {
      recapMap.set(key, {
        rate: line.rate,
        label: rateLabel(line.rate),
        amountExVatCzk: line.amountExVatCzk,
        vatAmountCzk: line.vatAmountCzk,
        amountWithVatCzk: line.amountWithVatCzk,
      });
    }
  }

  const recap = [...recapMap.values()].sort((a, b) => a.rate - b.rate);
  let totalExVatCzk = 0;
  let totalVatCzk = 0;
  let totalWithVatCzk = 0;
  for (const row of recap) {
    totalExVatCzk += row.amountExVatCzk;
    totalVatCzk += row.vatAmountCzk;
    totalWithVatCzk += row.amountWithVatCzk;
  }

  return {
    lines,
    recap,
    totalExVatCzk,
    totalVatCzk,
    totalWithVatCzk,
  };
}
