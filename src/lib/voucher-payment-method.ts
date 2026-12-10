export const MANUAL_PAYMENT_METHODS = [
  "kasa",
  "dar",
  "faktura",
  "jine",
] as const;

export type ManualPaymentMethod = (typeof MANUAL_PAYMENT_METHODS)[number];

export const MANUAL_PAYMENT_METHOD_LABELS: Record<ManualPaymentMethod, string> =
  {
    kasa: "Kasa",
    dar: "Dar",
    faktura: "Faktura",
    jine: "Jiné",
  };

export function isManualPaymentMethod(
  value: unknown,
): value is ManualPaymentMethod {
  return (
    typeof value === "string" &&
    (MANUAL_PAYMENT_METHODS as readonly string[]).includes(value)
  );
}

export function formatPaymentMethodLabel(
  method: ManualPaymentMethod | null | undefined,
  note?: string | null,
): string | null {
  if (!method) return null;
  if (method === "jine") {
    const trimmed = note?.trim() || "";
    return trimmed
      ? `${MANUAL_PAYMENT_METHOD_LABELS.jine} – ${trimmed}`
      : MANUAL_PAYMENT_METHOD_LABELS.jine;
  }
  return MANUAL_PAYMENT_METHOD_LABELS[method];
}

export function normalizeManualPaymentMethodInput(input: {
  paymentMethod?: unknown;
  paymentMethodNote?: unknown;
}): { paymentMethod: ManualPaymentMethod; paymentMethodNote: string | null } {
  if (!isManualPaymentMethod(input.paymentMethod)) {
    throw new Error("Vyberte způsob platby.");
  }

  if (input.paymentMethod === "jine") {
    const note =
      typeof input.paymentMethodNote === "string"
        ? input.paymentMethodNote.trim()
        : "";
    if (!note) {
      throw new Error("Uveďte způsob platby.");
    }
    return { paymentMethod: "jine", paymentMethodNote: note };
  }

  return { paymentMethod: input.paymentMethod, paymentMethodNote: null };
}

/** Filtr způsobu platby v reportu poukazů. */
export const REPORT_PAYMENT_FILTERS = [
  "sold",
  "all",
  "kasa",
  "dar",
  "faktura",
  "jine",
  "online",
] as const;

export type ReportPaymentFilter = (typeof REPORT_PAYMENT_FILTERS)[number];

export const REPORT_PAYMENT_FILTER_LABELS: Record<ReportPaymentFilter, string> =
  {
    sold: "Prodané (bez Daru)",
    all: "Všechny způsoby",
    kasa: "Jen Kasa",
    dar: "Jen Dar (reprezentace)",
    faktura: "Jen Faktura",
    jine: "Jen Jiné",
    online: "Jen Platební brána",
  };

export function isReportPaymentFilter(
  value: unknown,
): value is ReportPaymentFilter {
  return (
    typeof value === "string" &&
    (REPORT_PAYMENT_FILTERS as readonly string[]).includes(value)
  );
}

export function parseReportPaymentFilter(
  value: string | null | undefined,
): ReportPaymentFilter {
  if (isReportPaymentFilter(value)) return value;
  return "sold";
}

export function matchesReportPaymentFilter(
  paymentMethod: ManualPaymentMethod | null | undefined,
  filter: ReportPaymentFilter,
): boolean {
  if (filter === "all") return true;
  if (filter === "sold") return paymentMethod !== "dar";
  if (filter === "online") return paymentMethod == null;
  return paymentMethod === filter;
}

export function reportPaymentLabel(
  paymentMethod: ManualPaymentMethod | null | undefined,
  note?: string | null,
): string {
  if (paymentMethod == null) return "Platební brána";
  return formatPaymentMethodLabel(paymentMethod, note) ?? "—";
}
