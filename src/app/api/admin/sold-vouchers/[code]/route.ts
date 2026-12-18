import {
  ADMIN_VOUCHER_STATUS_LABELS,
  type AdminVoucherStatus,
} from "@/data/admin-vouchers";
import { normalizeVoucherCode } from "@/data/admin-voucher-settings";
import { getSessionProfile } from "@/lib/admin-session";
import {
  canCancelVoucher,
  canEditVoucherContact,
  canEditVoucherNote,
  canEditVoucherValidity,
  canEditVoucherValue,
} from "@/lib/auth";
import { isValidEmail } from "@/lib/checkout";
import { regenerateSoldVoucherPdfIfSupported } from "@/lib/regenerate-sold-voucher-pdf";
import {
  mapSoldVoucherRow,
  toValidUntilIso,
  type SoldVoucherRow,
} from "@/lib/sold-vouchers";
import { createAdminClient } from "@/lib/supabase/admin";
import { normalizeVoucherSettings } from "@/lib/voucher-settings";
import {
  experienceSupportsSeatQuantity,
  formatNightsCs,
  redeemablePartsForExperienceId,
  SEAT_QUANTITY_MIN,
} from "@/lib/voucher-redemption";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

const ALLOWED: AdminVoucherStatus[] = [
  "active",
  "awaiting_shipment",
  "awaiting_pickup",
  "redeemed",
  "expired",
  "cancelled",
];

const CANCELABLE_STATUSES = new Set<AdminVoucherStatus>([
  "active",
  "awaiting_shipment",
  "awaiting_pickup",
  "expired",
]);

const VALUE_EDITABLE_STATUSES = new Set<AdminVoucherStatus>([
  "active",
  "awaiting_shipment",
  "awaiting_pickup",
  "expired",
]);

const SELECT_FIELDS =
  "code, shop_id, product_name, item_kind, design, unit_price_czk, shipping_fee_share_czk, status, purchased_at, valid_until, buyer_name, buyer_email, buyer_phone, delivery_method, delivery_email, recipient_name, shipping_address, pdf_url, remaining_czk, redeemable_parts, is_gift, payment_method, payment_method_note, redeemed_note, redeemed_at, note, tracking_number, seats, remaining_seats, message, pdf_terms, invoice_number, invoice_pdf_url";

function todayDateOnly() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isValidUntilInput(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value.trim());
}

function isFullyUnused(row: {
  status: string;
  item_kind: string | null;
  unit_price_czk: number | null;
  remaining_czk: number | null;
  seats: number | null;
  remaining_seats: number | null;
  redeemable_parts: unknown;
}): boolean {
  const status = String(row.status) as AdminVoucherStatus;
  if (!VALUE_EDITABLE_STATUSES.has(status)) return false;

  const parts = Array.isArray(row.redeemable_parts)
    ? (row.redeemable_parts as Array<{ redeemed?: boolean }>)
    : [];
  if (parts.some((part) => Boolean(part.redeemed))) return false;

  if (row.item_kind === "experience") {
    const seats = row.seats;
    const remaining = row.remaining_seats;
    if (seats != null && remaining != null && remaining < seats) return false;
    return true;
  }

  const unit = Number(row.unit_price_czk);
  const remaining = row.remaining_czk;
  if (!Number.isFinite(unit)) return false;
  if (remaining == null) return true;
  return Number(remaining) === unit;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ code: string }> },
) {
  const session = await getSessionProfile();
  if (!session) {
    return NextResponse.json({ error: "Nejste přihlášeni." }, { status: 401 });
  }

  const { code: rawCode } = await context.params;
  const code = normalizeVoucherCode(decodeURIComponent(rawCode));
  if (!code) {
    return NextResponse.json({ error: "Neplatný kód." }, { status: 400 });
  }

  let body: {
    status?: string;
    validUntil?: string;
    note?: string | null;
    trackingNumber?: string | null;
    customer?: string;
    email?: string;
    phone?: string | null;
    recipientName?: string | null;
    deliveryEmail?: string | null;
    unitPriceCzk?: number;
    productName?: string;
    itemKind?: "amount" | "experience";
    experienceId?: string;
  };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Neplatný JSON." }, { status: 400 });
  }

  const status = body.status as AdminVoucherStatus | undefined;
  const hasStatus = Boolean(status);
  const hasValidUntil = body.validUntil !== undefined;
  const hasNote = body.note !== undefined;
  const hasTracking = body.trackingNumber !== undefined;
  const hasCustomer = body.customer !== undefined;
  const hasEmail = body.email !== undefined;
  const hasPhone = body.phone !== undefined;
  const hasRecipientName = body.recipientName !== undefined;
  const hasDeliveryEmail = body.deliveryEmail !== undefined;
  const hasUnitPrice = body.unitPriceCzk !== undefined;
  const hasProductName = body.productName !== undefined;
  const hasItemKind =
    body.itemKind === "amount" || body.itemKind === "experience";
  const hasContact =
    hasCustomer ||
    hasEmail ||
    hasPhone ||
    hasRecipientName ||
    hasDeliveryEmail;
  const hasValue = hasUnitPrice || hasProductName || hasItemKind;

  if (
    !hasStatus &&
    !hasValidUntil &&
    !hasNote &&
    !hasTracking &&
    !hasContact &&
    !hasValue
  ) {
    return NextResponse.json(
      { error: "Chybí údaje k uložení." },
      { status: 400 },
    );
  }

  let noteValue: string | null = null;
  if (hasNote) {
    if (!canEditVoucherNote(session.profile.role)) {
      return NextResponse.json(
        { error: "Poznámku může upravit jen recepce nebo vlastník." },
        { status: 403 },
      );
    }
    const trimmed = typeof body.note === "string" ? body.note.trim() : "";
    if (trimmed.length > 500) {
      return NextResponse.json(
        { error: "Poznámka může mít nejvýše 500 znaků." },
        { status: 400 },
      );
    }
    noteValue = trimmed || null;
  }

  let trackingValue: string | null = null;
  if (hasTracking) {
    if (!canEditVoucherNote(session.profile.role)) {
      return NextResponse.json(
        { error: "Podací číslo může upravit jen recepce nebo vlastník." },
        { status: 403 },
      );
    }
    const trimmed =
      typeof body.trackingNumber === "string" ? body.trackingNumber.trim() : "";
    if (trimmed.length > 60) {
      return NextResponse.json(
        { error: "Podací číslo může mít nejvýše 60 znaků." },
        { status: 400 },
      );
    }
    trackingValue = trimmed || null;
  }

  if (hasContact && !canEditVoucherContact(session.profile.role)) {
    return NextResponse.json(
      { error: "Kontakty může upravit jen recepce nebo vlastník." },
      { status: 403 },
    );
  }

  if (hasValue && !canEditVoucherValue(session.profile.role)) {
    return NextResponse.json(
      { error: "Hodnotu poukazu může upravit jen vlastník." },
      { status: 403 },
    );
  }

  let customerValue: string | undefined;
  if (hasCustomer) {
    const trimmed =
      typeof body.customer === "string" ? body.customer.trim() : "";
    if (!trimmed) {
      return NextResponse.json(
        { error: "Jméno zákazníka nesmí být prázdné." },
        { status: 400 },
      );
    }
    if (trimmed.length > 120) {
      return NextResponse.json(
        { error: "Jméno zákazníka může mít nejvýše 120 znaků." },
        { status: 400 },
      );
    }
    customerValue = trimmed;
  }

  let emailValue: string | undefined;
  if (hasEmail) {
    const trimmed = typeof body.email === "string" ? body.email.trim() : "";
    if (!trimmed || !isValidEmail(trimmed)) {
      return NextResponse.json({ error: "Neplatný e-mail." }, { status: 400 });
    }
    if (trimmed.length > 200) {
      return NextResponse.json(
        { error: "E-mail může mít nejvýše 200 znaků." },
        { status: 400 },
      );
    }
    emailValue = trimmed;
  }

  let phoneValue: string | null | undefined;
  if (hasPhone) {
    const trimmed =
      typeof body.phone === "string" ? body.phone.trim() : "";
    if (trimmed.length > 40) {
      return NextResponse.json(
        { error: "Telefon může mít nejvýše 40 znaků." },
        { status: 400 },
      );
    }
    phoneValue = trimmed || null;
  }

  let recipientValue: string | null | undefined;
  if (hasRecipientName) {
    const trimmed =
      typeof body.recipientName === "string" ? body.recipientName.trim() : "";
    if (trimmed.length > 120) {
      return NextResponse.json(
        { error: "Jméno příjemce může mít nejvýše 120 znaků." },
        { status: 400 },
      );
    }
    recipientValue = trimmed || null;
  }

  let deliveryEmailValue: string | null | undefined;
  if (hasDeliveryEmail) {
    const trimmed =
      typeof body.deliveryEmail === "string" ? body.deliveryEmail.trim() : "";
    if (trimmed && !isValidEmail(trimmed)) {
      return NextResponse.json(
        { error: "Neplatný e-mail příjemce." },
        { status: 400 },
      );
    }
    if (trimmed.length > 200) {
      return NextResponse.json(
        { error: "E-mail příjemce může mít nejvýše 200 znaků." },
        { status: 400 },
      );
    }
    deliveryEmailValue = trimmed || null;
  }

  let unitPriceValue: number | undefined;
  if (hasUnitPrice) {
    const raw = Number(body.unitPriceCzk);
    if (!Number.isFinite(raw) || raw <= 0 || raw > 1_000_000) {
      return NextResponse.json(
        { error: "Neplatná hodnota poukazu." },
        { status: 400 },
      );
    }
    unitPriceValue = Math.round(raw);
  }

  let productNameValue: string | undefined;
  if (hasProductName) {
    const trimmed =
      typeof body.productName === "string" ? body.productName.trim() : "";
    if (!trimmed) {
      return NextResponse.json(
        { error: "Název produktu nesmí být prázdný." },
        { status: 400 },
      );
    }
    if (trimmed.length > 200) {
      return NextResponse.json(
        { error: "Název produktu může mít nejvýše 200 znaků." },
        { status: 400 },
      );
    }
    productNameValue = trimmed;
  }

  if (hasStatus && (!status || !ALLOWED.includes(status))) {
    return NextResponse.json({ error: "Neplatný stav." }, { status: 400 });
  }

  if (hasValidUntil && !canEditVoucherValidity(session.profile.role)) {
    return NextResponse.json(
      { error: "Platnost poukazu může upravit jen recepce nebo vlastník." },
      { status: 403 },
    );
  }

  if (hasValidUntil && !isValidUntilInput(body.validUntil)) {
    return NextResponse.json(
      { error: "Neplatné datum platnosti." },
      { status: 400 },
    );
  }

  try {
    const admin = createAdminClient();
    const { data: current, error: currentError } = await admin
      .from("sold_vouchers")
      .select(
        "shop_id, status, valid_until, item_kind, unit_price_czk, remaining_czk, seats, remaining_seats, redeemable_parts, delivery_method, delivery_email, buyer_email, is_gift",
      )
      .eq("code_normalized", code)
      .maybeSingle();

    if (currentError) {
      console.error("sold-vouchers patch read", currentError);
      return NextResponse.json(
        { error: currentError.message },
        { status: 500 },
      );
    }
    if (!current) {
      return NextResponse.json({ error: "Poukaz nenalezen." }, { status: 404 });
    }

    const currentStatus = String(current.status) as AdminVoucherStatus;
    const today = todayDateOnly();

    if (hasValue && !isFullyUnused(current)) {
      return NextResponse.json(
        {
          error:
            "Hodnotu nebo zážitek lze změnit jen u neuplatněného poukazu bez částečného čerpání.",
        },
        { status: 400 },
      );
    }

    if (hasStatus && status) {
      const cancelling = status === "cancelled" && currentStatus !== "cancelled";
      const restoring = currentStatus === "cancelled" && status !== "cancelled";
      if ((cancelling || restoring) && !canCancelVoucher(session.profile.role)) {
        return NextResponse.json(
          { error: "Storno poukazu může jen vlastník." },
          { status: 403 },
        );
      }

      if (cancelling && !CANCELABLE_STATUSES.has(currentStatus)) {
        return NextResponse.json(
          { error: "Tento poukaz nelze stornovat." },
          { status: 400 },
        );
      }

      if (restoring) {
        if (status !== "active" && status !== "expired") {
          return NextResponse.json(
            { error: "Obnovit lze jen na aktivní nebo expirovaný stav." },
            { status: 400 },
          );
        }
      }
    }

    const patch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };

    if (hasNote) {
      patch.note = noteValue;
    }
    if (hasTracking) {
      patch.tracking_number = trackingValue;
    }
    if (hasCustomer && customerValue) {
      patch.buyer_name = customerValue;
    }
    if (hasEmail && emailValue) {
      patch.buyer_email = emailValue;
      // U dárku je delivery_email e-mail obdarovaného — nesmí se přepsat e-mailem kupujícího.
      const isGift = Boolean(current.is_gift);
      if (!isGift) {
        const deliveryMethod = String(current.delivery_method || "");
        const deliveryEmail = String(current.delivery_email || "").trim();
        if (deliveryMethod === "email" || deliveryEmail) {
          patch.delivery_email = emailValue;
        }
      }
    }
    if (hasDeliveryEmail) {
      patch.delivery_email = deliveryEmailValue;
    }
    if (hasPhone) {
      patch.buyer_phone = phoneValue;
    }
    if (hasRecipientName) {
      patch.recipient_name = recipientValue ?? "";
    }
    if (hasUnitPrice && unitPriceValue != null) {
      patch.unit_price_czk = unitPriceValue;
    }
    if (hasProductName && productNameValue) {
      patch.product_name = productNameValue;
    }

    const nextKind = hasItemKind
      ? body.itemKind
      : current.item_kind === "experience"
        ? "experience"
        : "amount";

    if (hasValue) {
      patch.item_kind = nextKind;
      if (nextKind === "amount") {
        const amount =
          unitPriceValue ??
          (Number.isFinite(Number(current.unit_price_czk))
            ? Math.round(Number(current.unit_price_czk))
            : null);
        if (amount == null || amount <= 0) {
          return NextResponse.json(
            { error: "Neplatná hodnota poukazu." },
            { status: 400 },
          );
        }
        patch.unit_price_czk = amount;
        patch.remaining_czk = amount;
        patch.product_name =
          productNameValue ??
          `Poukaz ${amount.toLocaleString("cs-CZ")} Kč`;
        patch.seats = null;
        patch.remaining_seats = null;
        patch.redeemable_parts = null;
      } else {
        const experienceId =
          typeof body.experienceId === "string"
            ? body.experienceId.trim()
            : "";
        if (!productNameValue) {
          return NextResponse.json(
            { error: "Vyberte zážitek." },
            { status: 400 },
          );
        }
        patch.product_name = productNameValue;
        if (unitPriceValue != null) {
          patch.unit_price_czk = unitPriceValue;
        }
        patch.remaining_czk = null;
        if (experienceId && experienceSupportsSeatQuantity(experienceId)) {
          patch.seats = SEAT_QUANTITY_MIN;
          patch.remaining_seats = SEAT_QUANTITY_MIN;
          patch.redeemable_parts = null;
        } else {
          let redeemablePieces: number | null = null;
          let nightsPerCode: number | null = null;
          if (experienceId) {
            const { data: settingsRow } = await admin
              .from("voucher_settings")
              .select("experiences")
              .eq("shop_id", current.shop_id)
              .maybeSingle();
            const settings = normalizeVoucherSettings(
              {
                experiences: Array.isArray(settingsRow?.experiences)
                  ? settingsRow.experiences
                  : undefined,
              },
              String(current.shop_id),
            );
            const matched = settings.experiences.find(
              (item) => item.id === experienceId,
            );
            redeemablePieces = matched?.redeemablePieces ?? null;
            nightsPerCode =
              matched?.nightsPerCode && matched.nightsPerCode >= 2
                ? matched.nightsPerCode
                : null;
          }
          if (nightsPerCode) {
            patch.seats = nightsPerCode;
            patch.remaining_seats = nightsPerCode;
            patch.redeemable_parts = null;
            if (productNameValue) {
              patch.product_name = `${productNameValue} · ${formatNightsCs(nightsPerCode)}`;
            }
          } else if (redeemablePieces) {
            patch.seats = redeemablePieces;
            patch.remaining_seats = redeemablePieces;
            patch.redeemable_parts = null;
          } else {
            patch.seats = null;
            patch.remaining_seats = null;
            patch.redeemable_parts = experienceId
              ? redeemablePartsForExperienceId(experienceId)
              : null;
          }
        }
      }
    }

    if (hasStatus && status) {
      let nextStatus = status;
      if (currentStatus === "cancelled" && status === "active") {
        const validUntilIso =
          typeof current.valid_until === "string"
            ? current.valid_until.slice(0, 10)
            : "";
        nextStatus =
          validUntilIso && validUntilIso < today ? "expired" : "active";
      }
      patch.status = nextStatus;
      patch.redeemed_at =
        nextStatus === "redeemed" ? new Date().toISOString() : null;
    }

    if (hasValidUntil && body.validUntil) {
      const validUntil = toValidUntilIso(body.validUntil);
      patch.valid_until = validUntil;

      // Keep active/expired in sync when only the date changes.
      if (!hasStatus) {
        if (currentStatus === "expired" && validUntil >= today) {
          patch.status = "active";
          patch.redeemed_at = null;
        } else if (currentStatus === "active" && validUntil < today) {
          patch.status = "expired";
        }
      }
    }

    const { data, error } = await admin
      .from("sold_vouchers")
      .update(patch)
      .eq("code_normalized", code)
      .select(SELECT_FIELDS)
      .maybeSingle();

    if (error) {
      console.error("sold-vouchers patch", error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    if (!data) {
      return NextResponse.json({ error: "Poukaz nenalezen." }, { status: 404 });
    }

    let pdfRegenerated = false;
    if (hasContact || hasValue || hasValidUntil) {
      try {
        const row = data as SoldVoucherRow & { message?: string | null };
        const regenerated = await regenerateSoldVoucherPdfIfSupported({
          code: row.code,
          shop_id: row.shop_id,
          product_name: row.product_name,
          item_kind: row.item_kind ?? null,
          design: (row as { design?: string | null }).design ?? null,
          unit_price_czk: row.unit_price_czk,
          buyer_name: row.buyer_name,
          recipient_name: row.recipient_name ?? null,
          message: row.message ?? null,
          purchased_at: row.purchased_at,
          valid_until: row.valid_until,
          is_gift: row.is_gift ?? null,
          pdf_terms: (row as { pdf_terms?: unknown }).pdf_terms,
        });
        if (regenerated) {
          pdfRegenerated = true;
          row.pdf_url = regenerated.url;
        }
      } catch (regenError) {
        console.error("sold-vouchers patch pdf regen", regenError);
      }
    }

    const voucher = mapSoldVoucherRow(data as SoldVoucherRow);
    voucher.statusLabel = ADMIN_VOUCHER_STATUS_LABELS[voucher.status];
    return NextResponse.json({ voucher, pdfRegenerated });
  } catch (error) {
    console.error("sold-vouchers patch fatal", error);
    return NextResponse.json(
      { error: "Nepodařilo se aktualizovat poukaz." },
      { status: 500 },
    );
  }
}

/** Definitivní smazání — jen stornované poukazy, jen owner/developer. */
export async function DELETE(
  _request: Request,
  context: { params: Promise<{ code: string }> },
) {
  const session = await getSessionProfile();
  if (!session) {
    return NextResponse.json({ error: "Nejste přihlášeni." }, { status: 401 });
  }
  if (!canCancelVoucher(session.profile.role)) {
    return NextResponse.json(
      { error: "Smazat poukaz může jen vlastník." },
      { status: 403 },
    );
  }

  const { code: rawCode } = await context.params;
  const code = normalizeVoucherCode(decodeURIComponent(rawCode));
  if (!code) {
    return NextResponse.json({ error: "Neplatný kód." }, { status: 400 });
  }

  try {
    const admin = createAdminClient();
    const { data: current, error: currentError } = await admin
      .from("sold_vouchers")
      .select("status")
      .eq("code_normalized", code)
      .maybeSingle();

    if (currentError) {
      console.error("sold-vouchers delete read", currentError);
      return NextResponse.json(
        { error: currentError.message },
        { status: 500 },
      );
    }
    if (!current) {
      return NextResponse.json({ error: "Poukaz nenalezen." }, { status: 404 });
    }
    if (String(current.status) !== "cancelled") {
      return NextResponse.json(
        { error: "Smazat lze jen stornovaný poukaz." },
        { status: 400 },
      );
    }

    const { error } = await admin
      .from("sold_vouchers")
      .delete()
      .eq("code_normalized", code);

    if (error) {
      console.error("sold-vouchers delete", error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ ok: true, code });
  } catch (error) {
    console.error("sold-vouchers delete fatal", error);
    return NextResponse.json(
      { error: "Nepodařilo se smazat poukaz." },
      { status: 500 },
    );
  }
}
