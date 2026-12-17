import type { AmountPreviewSettings } from "@/data/vouchers";
import {
  defaultA4Terms,
  type A4VoucherKind,
} from "@/lib/voucher-a4-pdf";
import type { AmountVoucherDesign } from "@/lib/voucher-design";
import type { ShopId } from "@/data/admin-voucher-settings";

const CUSTOM_TERMS_MAX_LENGTH = 4000;

/** Rozdělí textarea na odstavce (prázdný řádek = nový odstavec, jinak po řádcích). */
export function parseCustomTerms(value: unknown): string[] | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  const limited =
    trimmed.length > CUSTOM_TERMS_MAX_LENGTH
      ? trimmed.slice(0, CUSTOM_TERMS_MAX_LENGTH)
      : trimmed;

  const byBlank = limited
    .split(/\n\s*\n/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  if (byBlank.length > 1) return byBlank;

  const byLine = limited
    .split(/\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return byLine.length > 0 ? byLine : null;
}

export function normalizeCustomTermsText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length > CUSTOM_TERMS_MAX_LENGTH
    ? trimmed.slice(0, CUSTOM_TERMS_MAX_LENGTH)
    : trimmed;
}

export function parseStoredPdfTerms(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const parts = value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean);
  return parts.length > 0 ? parts : null;
}

/** Vlastní podmínky částkového poukazu podle vzhledu. */
export function amountCustomTermsText(
  previews: AmountPreviewSettings | null | undefined,
  design: AmountVoucherDesign,
): string | null {
  if (!previews) return null;
  if (design === "golden") {
    return normalizeCustomTermsText(previews.goldenCustomTerms);
  }
  return normalizeCustomTermsText(previews.classicCustomTerms);
}

/** Finální odstavce na PDF: vlastní text, jinak výchozí shop/design. */
export function resolveA4PdfTerms(params: {
  shopId: ShopId;
  kind: A4VoucherKind;
  design?: AmountVoucherDesign;
  customTermsText?: string | null;
  storedTerms?: unknown;
}): string[] {
  const stored = parseStoredPdfTerms(params.storedTerms);
  if (stored) return stored;
  const fromText = parseCustomTerms(params.customTermsText);
  if (fromText) return fromText;
  return defaultA4Terms({
    shopId: params.shopId,
    kind: params.kind,
    design: params.design,
  });
}
