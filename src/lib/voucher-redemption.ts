export type RedeemablePart = {
  id: string;
  label: string;
  redeemed: boolean;
};

export type VoucherRedemptionKind = "full" | "amount" | "part" | "seats";

/** Jednotka u seats/remaining_seats: osoby / kusy / noci (pokoje). */
export type QuantityUnit = "person" | "piece" | "night";

export type VoucherRedemptionStateBefore = {
  status: string;
  remaining_czk: number | null;
  redeemable_parts: RedeemablePart[] | null;
  redeemed_at: string | null;
  seats?: number | null;
  remaining_seats?: number | null;
};

/** Čistý Chef's Table (bez pokoje) — počet osob na jednom poukazu. */
export function experienceSupportsSeatQuantity(experienceId: string) {
  const id = experienceId.trim().toLowerCase();
  return id === "chefs-table" || id === "chefs-table-wine";
}

export const SEAT_QUANTITY_MIN = 1;
export const SEAT_QUANTITY_MAX = 8;

/** Kusové uplatnění u zážitku (např. poukaz na 10 chlebů). */
export const REDEEMABLE_PIECES_MIN = 2;
export const REDEEMABLE_PIECES_MAX = 50;

/** Počet nocí na jeden kód u čistého pokoje (bez Chef's Table). */
export const NIGHTS_PER_CODE_MIN = 1;
export const NIGHTS_PER_CODE_MAX = 14;

/** Počet kusů jednoho částkového poukazu při ručním vystavení (každý kus = vlastní kód). */
export const MANUAL_VOUCHER_QUANTITY_MIN = 1;
export const MANUAL_VOUCHER_QUANTITY_MAX = 20;

export function normalizeRedeemablePieces(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Math.round(Number(value));
  if (
    !Number.isInteger(n) ||
    n < REDEEMABLE_PIECES_MIN ||
    n > REDEEMABLE_PIECES_MAX
  ) {
    return null;
  }
  return n;
}

export function formatPersonsCs(count: number, accusative = false) {
  const n = Math.max(0, Math.round(count));
  if (n === 1) return accusative ? "1 osobu" : "1 osoba";
  if (n >= 2 && n <= 4) return `${n} osoby`;
  return `${n} osob`;
}

export function formatPiecesCs(count: number) {
  const n = Math.max(0, Math.round(count));
  if (n === 1) return "1 kus";
  if (n >= 2 && n <= 4) return `${n} kusy`;
  return `${n} kusů`;
}

export function formatNightsCs(count: number) {
  const n = Math.max(0, Math.round(count));
  if (n === 1) return "1 noc";
  if (n >= 2 && n <= 4) return `${n} noci`;
  return `${n} nocí`;
}

export function normalizeNightsPerCode(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Math.round(Number(value));
  if (
    !Number.isInteger(n) ||
    n < NIGHTS_PER_CODE_MIN ||
    n > NIGHTS_PER_CODE_MAX
  ) {
    return null;
  }
  // 1 noc = výchozí chování (bez seats) — ukládáme null.
  if (n <= 1) return null;
  return n;
}

/** Čistý pokoj (bez Chef's Table) — smí mít počet nocí na kód. */
export function experienceSupportsNightsPerCode(experienceId: string) {
  return (
    experienceIdHasRoom(experienceId) && !experienceIdHasChefsTable(experienceId)
  );
}

/**
 * U prodaného poukazu: seats = osoby / kusy / noci.
 * Chef's Table a „pro N osob“ = osoby; „N nocí“ v názvu = noci; jinak kusy.
 */
export function quantityUnitFromSoldProduct(
  productName: string,
  seats: number | null | undefined,
): QuantityUnit | null {
  if (seats == null || !Number.isInteger(seats) || seats < 1) return null;
  const name = productName.trim().toLowerCase();
  if (name.includes("chef") || /pro\s+\d+\s+osob/.test(name)) {
    return "person";
  }
  if (/\d+\s*noc/.test(name) || name.includes(" noc")) {
    return "night";
  }
  return "piece";
}

export function quantityUnitLabel(
  unit: QuantityUnit,
  options?: { plural?: boolean },
) {
  if (unit === "person") {
    return options?.plural ? "osoby" : "osob";
  }
  if (unit === "night") {
    return options?.plural ? "noci" : "nocí";
  }
  return options?.plural ? "kusy" : "kusů";
}

const ROOM_MARKERS = ["the-arc", "the-nook", "the-big-one", "the-flat"] as const;

export function experienceIdHasRoom(experienceId: string) {
  const id = experienceId.trim().toLowerCase();
  return ROOM_MARKERS.some((marker) => id.includes(marker));
}

export function experienceIdHasChefsTable(experienceId: string) {
  const id = experienceId.trim().toLowerCase();
  return id.includes("chefs-table");
}

/** Kombinace pokoj + Chef's Table → dvě uplatnitelné části. */
export function isCombinedExperienceId(experienceId: string) {
  return (
    experienceIdHasRoom(experienceId) && experienceIdHasChefsTable(experienceId)
  );
}

export function buildCombinedRedeemableParts(
  allRedeemed = false,
): RedeemablePart[] {
  return [
    { id: "room", label: "Ubytování", redeemed: allRedeemed },
    { id: "chefs-table", label: "Chef's Table", redeemed: allRedeemed },
  ];
}

export function redeemablePartsForExperienceId(
  experienceId: string | null | undefined,
  allRedeemed = false,
): RedeemablePart[] | null {
  if (!experienceId || !isCombinedExperienceId(experienceId)) return null;
  return buildCombinedRedeemableParts(allRedeemed);
}

export function parseRedeemableParts(value: unknown): RedeemablePart[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const parts: RedeemablePart[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const id = typeof row.id === "string" ? row.id.trim() : "";
    const label = typeof row.label === "string" ? row.label.trim() : "";
    if (!id || !label) continue;
    parts.push({ id, label, redeemed: Boolean(row.redeemed) });
  }
  return parts.length > 0 ? parts : null;
}

export function allPartsRedeemed(parts: RedeemablePart[] | null | undefined) {
  if (!parts || parts.length === 0) return false;
  return parts.every((part) => part.redeemed);
}

export function openParts(parts: RedeemablePart[] | null | undefined) {
  return (parts ?? []).filter((part) => !part.redeemed);
}

export function markPartRedeemed(
  parts: RedeemablePart[],
  partId: string,
): RedeemablePart[] | null {
  const index = parts.findIndex((part) => part.id === partId);
  if (index < 0) return null;
  if (parts[index].redeemed) return null;
  return parts.map((part, i) =>
    i === index ? { ...part, redeemed: true } : part,
  );
}

export function canEmailRedemptionStatus(params: {
  isGift: boolean;
  deliveryEmail?: string | null;
}) {
  return Boolean(params.isGift && params.deliveryEmail?.trim());
}

export function formatValidUntilLabel(isoOrDate: string) {
  const date = new Date(isoOrDate);
  if (!Number.isNaN(date.getTime())) {
    return `${date.getDate()}. ${date.getMonth() + 1}. ${date.getFullYear()}`;
  }
  const [y, m, d] = isoOrDate.split("-").map(Number);
  if (y && m && d) return `${d}. ${m}. ${y}`;
  return isoOrDate;
}
