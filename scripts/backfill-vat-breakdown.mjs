/**
 * Best-effort doplnění vat_breakdown u experience poukazů z aktuálních settings.
 * Spuštění: node --env-file=.env.local scripts/backfill-vat-breakdown.mjs
 *
 * Kombinované sazby bez snapshotu se dopočítají podle title + shop.
 * Neshody (přejmenované zážitky, seats v názvu) se přeskočí.
 */
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error("Chybí NEXT_PUBLIC_SUPABASE_URL nebo SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const admin = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function roundCzk(value) {
  return Math.max(0, Math.round(Number(value) || 0));
}

function splitGrossByRate(gross, rate) {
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

function buildBreakdown(vat, price, catalogPrice) {
  const gross = roundCzk(price);
  if (gross <= 0 || !vat) return null;
  if (vat.mode !== "combined") {
    return [splitGrossByRate(gross, Number(vat.singleRate) || 0)];
  }
  const catalog = roundCzk(catalogPrice ?? gross);
  const scale = catalog > 0 ? gross / catalog : 1;
  const amountA = roundCzk(
    Math.max(0, Math.min(catalog, Number(vat.amountA) || 0)) * scale,
  );
  const amountB = Math.max(0, gross - amountA);
  const parts = [];
  if (amountA > 0) parts.push(splitGrossByRate(amountA, Number(vat.rateA) || 0));
  if (amountB > 0) parts.push(splitGrossByRate(amountB, Number(vat.rateB) || 0));
  return parts.length ? parts : [splitGrossByRate(gross, Number(vat.rateB) || 0)];
}

function normalizeTitle(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+pro\s+\d+\s+osob.*/i, "")
    .trim();
}

async function main() {
  const { data: settingsRows, error: settingsError } = await admin
    .from("voucher_settings")
    .select("shop_id, experiences");
  if (settingsError) throw settingsError;

  const byShopTitle = new Map();
  for (const row of settingsRows ?? []) {
    const shopId = row.shop_id;
    const experiences = Array.isArray(row.experiences) ? row.experiences : [];
    for (const experience of experiences) {
      const key = `${shopId}::${normalizeTitle(experience.title)}`;
      byShopTitle.set(key, experience);
    }
  }

  const { data: vouchers, error } = await admin
    .from("sold_vouchers")
    .select("id, shop_id, product_name, unit_price_czk, vat_label, vat_breakdown, item_kind")
    .is("vat_breakdown", null)
    .eq("item_kind", "experience")
    .limit(5000);
  if (error) throw error;

  let updated = 0;
  let skipped = 0;

  for (const row of vouchers ?? []) {
    const key = `${row.shop_id}::${normalizeTitle(row.product_name)}`;
    const experience = byShopTitle.get(key);
    if (!experience?.vat) {
      skipped += 1;
      continue;
    }
    const breakdown = buildBreakdown(
      experience.vat,
      row.unit_price_czk,
      experience.price,
    );
    if (!breakdown) {
      skipped += 1;
      continue;
    }
    const { error: updateError } = await admin
      .from("sold_vouchers")
      .update({ vat_breakdown: breakdown })
      .eq("id", row.id);
    if (updateError) {
      console.error(row.id, updateError.message);
      skipped += 1;
      continue;
    }
    updated += 1;
  }

  console.log(`Hotovo: updated=${updated}, skipped=${skipped}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
