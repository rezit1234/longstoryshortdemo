import {
  createInitialVoucherSettings,
  defaultCheckoutPreviewForExperienceId,
  DEFAULT_DELIVERY_METHODS,
  DEFAULT_EXPERIENCE_VAT,
  MAX_AMOUNT_SLOTS,
  MAX_CHECKOUT_PREVIEW_IMAGES,
  MAX_GALLERY_IMAGES,
  normalizeDeliveryMethods,
  normalizePositionPage,
  type AdminExperienceForm,
  type AdminVoucherSettings,
  type ExperienceVatSettings,
  type VoucherCodePosition,
} from "@/data/admin-voucher-settings";
import {
  createDefaultAmountPreviews,
  type AmountPreviewSettings,
  type AmountVoucher,
  type ExperienceGalleryImage,
  type ExperienceVoucher,
  type VoucherPdfPlacement,
} from "@/data/vouchers";
import {
  experienceSupportsNightsPerCode,
  experienceSupportsSeatQuantity,
  normalizeNightsPerCode,
  normalizeRedeemablePieces,
} from "@/lib/voucher-redemption";
import { normalizeCustomTermsText } from "@/lib/voucher-terms";
import type { AmountVoucherDesign } from "@/lib/voucher-design";

export type VoucherSettingsPayload = AdminVoucherSettings;

function normalizeAmountSlotRow(
  slots: unknown,
  length = MAX_AMOUNT_SLOTS,
): (number | null)[] {
  const source = Array.isArray(slots) ? slots : [];
  return Array.from({ length }, (_, index) => {
    const value = source[index] as unknown;
    if (value === null || value === undefined || value === "") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? Math.max(0, parsed) : null;
  });
}

export function normalizeVoucherSettings(
  input: Partial<AdminVoucherSettings> | null | undefined,
  shopId: string = "lss",
): AdminVoucherSettings {
  const fallback = createInitialVoucherSettings(shopId);
  const amountSlots = normalizeAmountSlotRow(input?.amountSlots);
  const previewRecord =
    input?.amountPreviews && typeof input.amountPreviews === "object"
      ? (input.amountPreviews as Partial<AmountPreviewSettings> &
          Record<string, unknown>)
      : null;
  // Chybějící golden sloty = kopie klasiky (zpětná kompatibilita).
  const goldenFromTop = Array.isArray(input?.goldenAmountSlots)
    ? input.goldenAmountSlots
    : null;
  const goldenFromPreviews = Array.isArray(previewRecord?.goldenAmountSlots)
    ? previewRecord.goldenAmountSlots
    : null;
  const goldenAmountSlots = goldenFromTop
    ? normalizeAmountSlotRow(goldenFromTop)
    : goldenFromPreviews
      ? normalizeAmountSlotRow(goldenFromPreviews)
      : [...amountSlots];

  const experiences = Array.isArray(input?.experiences)
    ? input.experiences.map(normalizeExperience)
    : fallback.experiences;

  const validityMonths = Number(input?.validityMonths);
  const amountPreviews = normalizeAmountPreviews(
    input?.amountPreviews,
    amountSlots,
    goldenAmountSlots,
  );
  return {
    validityMonths: [6, 12, 24].includes(validityMonths)
      ? validityMonths
      : fallback.validityMonths,
    amountSlots,
    goldenAmountSlots,
    amountPreviews,
    experiences,
    pickupFee: normalizeFee(input?.pickupFee, fallback.pickupFee),
    postShippingFee: normalizeFee(
      input?.postShippingFee,
      fallback.postShippingFee,
    ),
    postShippingFeeSk: normalizeFee(
      input?.postShippingFeeSk,
      fallback.postShippingFeeSk,
    ),
    deliveryMethods: normalizeDeliveryMethods(
      input?.deliveryMethods,
      fallback.deliveryMethods,
    ),
    heroImage:
      input && Object.prototype.hasOwnProperty.call(input, "heroImage")
        ? normalizeAmountPreviewImage(input.heroImage)
        : fallback.heroImage,
  };
}

function normalizeFee(value: unknown, fallback: number) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.round(parsed));
}

function normalizeAmountPreviewImage(
  value: unknown,
): ExperienceGalleryImage | null {
  if (!value || typeof value !== "object") return null;
  const image = value as Partial<ExperienceGalleryImage>;
  if (typeof image.src !== "string" || !image.src.trim()) return null;
  return {
    src: image.src.trim(),
    alt: String(image.alt ?? ""),
  };
}

function normalizePdfPlacement(value: unknown): VoucherPdfPlacement | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Partial<VoucherPdfPlacement>;
  const template = record.pdfTemplate;
  const pdfTemplate =
    template &&
    typeof template === "object" &&
    typeof template.url === "string" &&
    template.url.trim()
      ? {
          url: template.url.trim(),
          fileName: String(template.fileName || "poukaz.pdf"),
        }
      : null;

  if (!pdfTemplate && !record.codePosition && !record.qrPosition) {
    return null;
  }

  return {
    pdfTemplate,
    codePosition: normalizeCodePosition(record.codePosition),
    qrPosition: normalizeCodePosition(record.qrPosition),
  };
}

function normalizeAmountPreviews(
  input: Partial<AmountPreviewSettings> | null | undefined,
  amountSlots: (number | null)[],
  goldenAmountSlots: (number | null)[],
): AmountPreviewSettings {
  if (!input || typeof input !== "object") {
    const defaults = createDefaultAmountPreviews(amountSlots);
    return {
      ...defaults,
      goldenAmountSlots: [...goldenAmountSlots],
    };
  }

  const slotPreviews = Array.from({ length: MAX_AMOUNT_SLOTS }, (_, index) => {
    const value = input.slotPreviews?.[index];
    return normalizeAmountPreviewImage(value);
  });

  const slotPdfs = Array.from({ length: MAX_AMOUNT_SLOTS }, (_, index) => {
    return normalizePdfPlacement(input.slotPdfs?.[index] ?? null);
  });

  // Varianty na částku jsou vždy aktivní — přepínač dává smysl jen u zážitků.
  const slotActive = Array.from({ length: MAX_AMOUNT_SLOTS }, () => true);

  return {
    slotPreviews,
    customPreview: normalizeAmountPreviewImage(input.customPreview),
    goldenPreview: normalizeAmountPreviewImage(input.goldenPreview),
    classicCustomTerms: normalizeCustomTermsText(input.classicCustomTerms),
    goldenCustomTerms: normalizeCustomTermsText(input.goldenCustomTerms),
    slotPdfs,
    customPdf: normalizePdfPlacement(input.customPdf ?? null),
    slotActive,
    customActive: true,
    goldenCustomActive: input.goldenCustomActive !== false,
    goldenEnabled: input.goldenEnabled !== false,
    goldenAmountSlots: [...goldenAmountSlots],
  };
}

function normalizeGalleryImages(
  images: unknown,
  max: number,
): ExperienceGalleryImage[] {
  if (!Array.isArray(images)) return [];
  return images
    .filter((image) => image && typeof image === "object")
    .map((image) => image as Partial<ExperienceGalleryImage>)
    .filter((image) => typeof image.src === "string" && image.src)
    .map((image) => ({
      src: String(image.src),
      alt: String(image.alt ?? ""),
    }))
    .slice(0, max);
}

function normalizeVatRate(value: unknown, fallback: number): number {
  const rate = Number(value);
  if (!Number.isFinite(rate)) return fallback;
  return Math.max(0, Math.min(100, rate));
}

function normalizeExperienceVat(
  value: Partial<ExperienceVatSettings> | null | undefined,
  price: number,
): ExperienceVatSettings {
  const mode = value?.mode === "combined" ? "combined" : "single";
  const amountARaw = Number(value?.amountA);
  const amountA = Number.isFinite(amountARaw)
    ? Math.max(0, Math.min(price, amountARaw))
    : 0;

  return {
    mode,
    singleRate: normalizeVatRate(
      value?.singleRate,
      DEFAULT_EXPERIENCE_VAT.singleRate,
    ),
    rateA: normalizeVatRate(value?.rateA, DEFAULT_EXPERIENCE_VAT.rateA),
    amountA,
    rateB: normalizeVatRate(value?.rateB, DEFAULT_EXPERIENCE_VAT.rateB),
  };
}

function normalizeExperience(
  experience: Partial<AdminExperienceForm>,
): AdminExperienceForm {
  const id = String(experience.id || `experience-${Date.now()}`);
  const hasCheckoutPreviewKey = Object.prototype.hasOwnProperty.call(
    experience,
    "checkoutPreview",
  );
  const price = Number.isFinite(Number(experience.price))
    ? Math.max(0, Number(experience.price))
    : 0;

  const supportsNights = experienceSupportsNightsPerCode(id);
  const redeemablePieces =
    experienceSupportsSeatQuantity(id) || supportsNights
      ? null
      : normalizeRedeemablePieces(experience.redeemablePieces);
  const nightsPerCode = supportsNights
    ? normalizeNightsPerCode(experience.nightsPerCode)
    : null;

  return {
    id,
    title: String(experience.title ?? ""),
    subtitle: String(experience.subtitle ?? ""),
    suitableFor: String(experience.suitableFor ?? ""),
    price,
    vat: normalizeExperienceVat(experience.vat, price),
    description: String(experience.description ?? ""),
    active: experience.active !== false,
    redeemablePieces,
    nightsPerCode,
    customTerms: normalizeCustomTermsText(experience.customTerms),
    deliveryMethods: normalizeDeliveryMethods(
      experience.deliveryMethods,
      DEFAULT_DELIVERY_METHODS,
    ),
    checkoutPreview: hasCheckoutPreviewKey
      ? normalizeGalleryImages(
          experience.checkoutPreview,
          MAX_CHECKOUT_PREVIEW_IMAGES,
        )
      : defaultCheckoutPreviewForExperienceId(id),
    gallery: normalizeGalleryImages(experience.gallery, MAX_GALLERY_IMAGES),
    infoLinks: Array.isArray(experience.infoLinks)
      ? experience.infoLinks.map((link) => ({
          label: String(link?.label ?? ""),
          href: String(link?.href ?? ""),
        }))
      : [{ label: "", href: "" }],
    pdfTemplate:
      experience.pdfTemplate &&
      typeof experience.pdfTemplate.url === "string" &&
      experience.pdfTemplate.url
        ? {
            url: String(experience.pdfTemplate.url),
            fileName: String(
              experience.pdfTemplate.fileName || "poukaz.pdf",
            ),
          }
        : null,
    codePosition: normalizeCodePosition(experience.codePosition),
    qrPosition: normalizeCodePosition(experience.qrPosition),
  };
}

function normalizeCodePosition(
  value: Partial<VoucherCodePosition> | null | undefined,
): VoucherCodePosition | null {
  if (!value || typeof value !== "object") return null;

  const x = Number(value.x);
  const y = Number(value.y);
  const width = Number(value.width);
  const height = Number(value.height);

  if (![x, y, width, height].every(Number.isFinite)) return null;

  return {
    x: Math.max(0, Math.min(100, x)),
    y: Math.max(0, Math.min(100, y)),
    width: Math.max(1, Math.min(100, width)),
    height: Math.max(1, Math.min(100, height)),
    page: normalizePositionPage(
      (value as { page?: unknown }).page,
    ),
  };
}

export function settingsToAmountVouchers(
  settings: AdminVoucherSettings,
  options?: { includeInactive?: boolean; design?: AmountVoucherDesign },
): AmountVoucher[] {
  const includeInactive = options?.includeInactive === true;
  const design = options?.design === "golden" ? "golden" : "classic";
  const slots =
    design === "golden" ? settings.goldenAmountSlots : settings.amountSlots;
  const prefix = design === "golden" ? "golden" : "amount";
  return slots
    .map((amount, index) => {
      if (amount === null || amount === undefined) return null;
      if (
        design === "classic" &&
        !includeInactive &&
        settings.amountPreviews.slotActive[index] === false
      ) {
        return null;
      }
      return {
        id: `${prefix}-${amount}-${index}`,
        amount,
      };
    })
    .filter((item): item is AmountVoucher => item !== null);
}

export function isAmountCustomActive(
  settings: AdminVoucherSettings,
  design: AmountVoucherDesign = "classic",
) {
  if (design === "golden") {
    return settings.amountPreviews.goldenCustomActive !== false;
  }
  return settings.amountPreviews.customActive !== false;
}

export function isGoldenAmountEnabled(settings: AdminVoucherSettings) {
  return settings.amountPreviews.goldenEnabled !== false;
}

export function settingsToExperienceVouchers(
  settings: AdminVoucherSettings,
  options?: { includeInactive?: boolean },
): ExperienceVoucher[] {
  const includeInactive = options?.includeInactive === true;
  return settings.experiences
    .filter((experience) => includeInactive || experience.active !== false)
    .map((experience) => ({
      id: experience.id,
      title: experience.title,
      subtitle: experience.subtitle || undefined,
      price: experience.price,
      description: experience.description,
      suitableFor: experience.suitableFor,
      deliveryMethods: experience.deliveryMethods,
      infoLinks: experience.infoLinks.filter(
        (link) => link.label.trim() || link.href.trim(),
      ),
      gallery: experience.gallery,
      checkoutPreview: experience.checkoutPreview,
    }));
}

/** Ověří, že částka jde koupit ve veřejném shopu (aktivní slot nebo vlastní). */
export function isPurchasableAmount(
  settings: AdminVoucherSettings,
  amount: number,
  design: AmountVoucherDesign = "classic",
): boolean {
  if (design === "golden" && !isGoldenAmountEnabled(settings)) {
    return false;
  }
  const slots =
    design === "golden" ? settings.goldenAmountSlots : settings.amountSlots;
  const slotIndex = slots.findIndex(
    (slot) => slot !== null && slot === amount,
  );
  if (slotIndex >= 0) {
    if (design === "golden") return true;
    if (settings.amountPreviews.slotActive[slotIndex] !== false) return true;
  }
  // Vlastní částka může zahrnout i hodnoty vypnutých slotů.
  return isAmountCustomActive(settings, design);
}

/** Ověří, že zážitková varianta je aktivní ve veřejném shopu. */
export function isPurchasableExperience(
  settings: AdminVoucherSettings,
  experienceId: string,
): boolean {
  const experience = settings.experiences.find(
    (item) => item.id === experienceId,
  );
  return Boolean(experience && experience.active !== false);
}
