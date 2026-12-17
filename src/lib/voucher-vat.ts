import type { ExperienceVatSettings } from "@/data/admin-voucher-settings";

/** Jedna sazba v snapshotu DPH uloženém při vydání poukazu. */
export type VatBreakdownPart = {
  rate: number;
  amountWithVatCzk: number;
  amountExVatCzk: number;
  vatAmountCzk: number;
};

export type VatMoneyBreakdown = {
  amountWithVatCzk: number;
  amountExVatCzk: number | null;
  vatAmountCzk: number | null;
  parts: VatBreakdownPart[];
};

function roundCzk(value: number) {
  return Math.max(0, Math.round(Number(value) || 0));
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

/**
 * Spočítá snapshot DPH z nastavení zážitku a prodejní ceny (brutto).
 * U seats / jiné ceny než katalog: amountA se škáluje podle catalogPrice.
 */
export function buildVatBreakdownFromSettings(
  vat: ExperienceVatSettings,
  priceWithVatCzk: number,
  options?: { catalogPrice?: number },
): VatBreakdownPart[] {
  const gross = roundCzk(priceWithVatCzk);
  if (gross <= 0) return [];

  if (vat.mode !== "combined") {
    return [splitGrossByRate(gross, vat.singleRate)];
  }

  const catalogPrice = roundCzk(options?.catalogPrice ?? gross);
  const scale = catalogPrice > 0 ? gross / catalogPrice : 1;
  const amountA = roundCzk(
    Math.max(0, Math.min(catalogPrice, vat.amountA)) * scale,
  );
  const amountB = Math.max(0, gross - amountA);

  const parts: VatBreakdownPart[] = [];
  if (amountA > 0) parts.push(splitGrossByRate(amountA, vat.rateA));
  if (amountB > 0) parts.push(splitGrossByRate(amountB, vat.rateB));
  if (parts.length === 0) {
    return [splitGrossByRate(gross, vat.rateB)];
  }
  return parts;
}

/** Cenina / amount poukaz — bez DPH. */
export function buildAmountVatBreakdown(
  priceWithVatCzk: number,
): VatBreakdownPart[] {
  return [splitGrossByRate(priceWithVatCzk, 0)];
}

export function parseVatBreakdown(value: unknown): VatBreakdownPart[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const parts: VatBreakdownPart[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const row = item as Record<string, unknown>;
    const rate = Number(row.rate);
    const amountWithVatCzk = Number(row.amountWithVatCzk);
    const amountExVatCzk = Number(row.amountExVatCzk);
    const vatAmountCzk = Number(row.vatAmountCzk);
    if (
      !Number.isFinite(rate) ||
      !Number.isFinite(amountWithVatCzk) ||
      !Number.isFinite(amountExVatCzk) ||
      !Number.isFinite(vatAmountCzk)
    ) {
      return null;
    }
    parts.push({
      rate,
      amountWithVatCzk: roundCzk(amountWithVatCzk),
      amountExVatCzk: roundCzk(amountExVatCzk),
      vatAmountCzk: roundCzk(vatAmountCzk),
    });
  }
  return parts.length > 0 ? parts : null;
}

export function sumVatBreakdownParts(
  parts: VatBreakdownPart[],
): VatMoneyBreakdown {
  let amountWithVatCzk = 0;
  let amountExVatCzk = 0;
  let vatAmountCzk = 0;
  for (const part of parts) {
    amountWithVatCzk += part.amountWithVatCzk;
    amountExVatCzk += part.amountExVatCzk;
    vatAmountCzk += part.vatAmountCzk;
  }
  return {
    amountWithVatCzk,
    amountExVatCzk,
    vatAmountCzk,
    parts,
  };
}

/** Label sazby pro agregaci (jedna sazba). */
export function formatVatRateMetric(rate: number, fallbackLabel?: string) {
  if (rate <= 0) {
    if (fallbackLabel && /bez\s*DPH/i.test(fallbackLabel)) {
      return fallbackLabel.trim();
    }
    return "Cenina bez DPH";
  }
  const text = Number.isInteger(rate)
    ? String(rate)
    : String(Math.round(rate * 100) / 100);
  return `${text} %`;
}

/** Lidský rozpad DPH po sazbách (Excel / CSV / náhled). */
export function formatVatBreakdownDetail(
  parts: VatBreakdownPart[] | null | undefined,
  options?: { separator?: string },
): string {
  if (!Array.isArray(parts) || parts.length === 0) return "";
  const separator = options?.separator ?? "; ";
  if (parts.length === 1) {
    const part = parts[0]!;
    if (part.rate <= 0) return "bez DPH";
    return `${formatVatRateMetric(part.rate)} → DPH ${part.vatAmountCzk} Kč`;
  }
  return parts
    .map(
      (part) =>
        `${formatVatRateMetric(part.rate)} → DPH ${part.vatAmountCzk} Kč (základ ${part.amountExVatCzk} Kč)`,
    )
    .join(separator);
}
