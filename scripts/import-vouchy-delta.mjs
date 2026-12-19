/**
 * Inkrementální import nových poukazů z Excelu Vouchy (po značce posledního exportu).
 *
 *   node --env-file=.env.local scripts/import-vouchy-delta.mjs --dry-run
 *   node --env-file=.env.local scripts/import-vouchy-delta.mjs --import
 *
 * Volitelně: --file "C:/path/to/Seznam voucherů.xlsx"
 */
import ExcelJS from "exceljs";
import { createClient } from "@supabase/supabase-js";
import path from "node:path";
import process from "node:process";

const DEFAULT_FILE = "C:/Users/Tomáš/Downloads/Seznam voucherů.xlsx";
const IMPORT_SOURCE = "vouchy_excel";
const VOUCHER_CODE_BODY_LENGTH = 7;
const VOUCHER_CODE_LEGACY_MAX_LENGTH = 32;
const VOUCHER_CODE_PREFIXES = ["LSS", "BC", "CA"];

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const doImport = args.includes("--import");
const fileArgIdx = args.indexOf("--file");
const FILE =
  fileArgIdx >= 0 && args[fileArgIdx + 1]
    ? path.resolve(args[fileArgIdx + 1])
    : DEFAULT_FILE;

if (!dryRun && !doImport) {
  console.error("Zadej --dry-run nebo --import.");
  process.exit(1);
}

function cellText(v) {
  if (v == null || v === "") return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "object") {
    if (v.result !== undefined) return cellText(v.result);
    if (v.richText) return v.richText.map((t) => t.text).join("");
    if (v.text != null) return String(v.text);
  }
  return String(v).trim();
}

function cellNum(v) {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (v && typeof v === "object" && v.result != null) return cellNum(v.result);
  const s = cellText(v)
    .replace(/\s/g, "")
    .replace(/Kč|CZK|,-/gi, "")
    .replace(",", ".");
  if (!s) return null;
  const m = s.match(/-?\d+(?:\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

function parseOrderDate(raw, yearHint) {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return {
      y: raw.getFullYear(),
      m: raw.getMonth() + 1,
      d: raw.getDate(),
      iso: raw.toISOString(),
    };
  }
  const s = cellText(raw);
  if (!s) return null;

  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const y = +iso[1];
    const m = +iso[2];
    const d = +iso[3];
    return { y, m, d, iso: new Date(Date.UTC(y, m - 1, d, 12)).toISOString() };
  }

  const m1 = s.match(/^(\d{1,2})\.(\d{1,2})\.?(\d{2,4})?/);
  if (m1) {
    let y = m1[3] ? Number(m1[3]) : yearHint;
    if (y != null && y < 100) y += y >= 70 ? 1900 : 2000;
    if (y == null) return null;
    const m = +m1[2];
    const d = +m1[1];
    return { y, m, d, iso: new Date(Date.UTC(y, m - 1, d, 12)).toISOString() };
  }

  return null;
}

function looksLikeCode(text) {
  const s = cellText(text);
  if (!s || s.length > 40) return false;
  if (
    /^(KÓD|KOD|JMÉNO|JMENO|ČÁSTKA|CASTKA|TYP|OBJEDNÁNO|PODNIK|VYUŽITO|POZNÁM|VOUCHER|DATUM|UPLATN|PŘEDEŠL|PREDESL|UŽ NEZAPISUJ|UZ NEZAPISUJ|VÝŠE UVEDENÉ|VYSE UVEDENE)/i.test(
      s,
    )
  ) {
    return false;
  }
  if (/EXPORT|NEZAPISUJ|EVIDOVAN|NOVÝ SYSTÉM|NOVY SYSTEM/i.test(s)) return false;
  if (/^\d{3,6}-\d{3,6}$/.test(s)) return false;
  if (/^\d{3,6}$/.test(s)) return true;
  if (/^[A-Z]{1,4}\d{3,8}$/i.test(s)) return true;
  return /^[A-Z0-9][A-Z0-9._-]{2,}$/i.test(s) && !/\s/.test(s);
}

function normalizeVoucherCode(raw) {
  const cleaned = String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
  if (!cleaned) return "";

  let prefix = null;
  for (const p of VOUCHER_CODE_PREFIXES) {
    if (cleaned.startsWith(p)) {
      prefix = p;
      break;
    }
  }

  if (prefix) {
    const rest = cleaned.slice(prefix.length);
    if (rest.length <= VOUCHER_CODE_BODY_LENGTH) {
      return `${prefix}${rest}`;
    }
    return cleaned.slice(0, VOUCHER_CODE_LEGACY_MAX_LENGTH);
  }

  return cleaned.slice(0, VOUCHER_CODE_LEGACY_MAX_LENGTH);
}

function mapShop(raw) {
  const s = cellText(raw).toUpperCase();
  if (!s) return "lss";
  if (/CENTRAL|BISTRO|BC\b/.test(s)) return "bistrocentral";
  if (/CULINARY|ACADEMY|CA\b/.test(s)) return "culinaryacademy";
  return "lss";
}

function detectItemKind(typeRaw, amount) {
  const t = cellText(typeRaw).toLowerCase();
  if (!t || /^voucher$/i.test(t.trim())) return "amount";
  if (
    /chef|arc|nook|koutek|flat|big\s*one|výklenek|vyklenek|ubytov|table|hostel|room|zážit|zazit|noc/.test(
      t,
    )
  ) {
    return "experience";
  }
  if (amount != null && amount % 50 === 0 && amount <= 50000 && !/[a-zá-ž]/i.test(t)) {
    return "amount";
  }
  if (/[a-zá-ž]/i.test(t) && !/voucher|email|mail|pošta|posta/i.test(t)) {
    return "experience";
  }
  return "amount";
}

function productNameFor(itemKind, typeRaw, amount) {
  const t = cellText(typeRaw).trim();
  if (itemKind === "experience" && t && !/^voucher$/i.test(t)) return t.slice(0, 120);
  if (t && !/^voucher$/i.test(t) && !/email|mail/i.test(t)) return t.slice(0, 120);
  return `Dárkový poukaz ${Math.round(amount)} Kč`;
}

function mapDelivery(typeRaw) {
  const t = cellText(typeRaw).toLowerCase();
  if (/pošt|post/.test(t)) return "post";
  if (/recep|vyzved|pickup/.test(t)) return "pickup";
  return "email";
}

function isMarkerRow(texts) {
  const joined = texts.join(" ").toUpperCase();
  return /PŘEDEŠLÉ EXPORTOVÁNY|PREDESLE EXPORTOVANY|EXPORT.*NOVÉHO SYSTÉMU|EXPORT.*NOVEHO SYSTEMU/.test(
    joined,
  );
}

function isStopRow(texts) {
  const joined = texts.join(" ").toUpperCase();
  return /UŽ NEZAPISUJ|UZ NEZAPISUJ|TEPRVE EVIDOVAN|JSOU UŽ EVIDOVAN|JSOU UZ EVIDOVAN/.test(
    joined,
  );
}

/** Platnost: N měsíců od nákupu, vždy k poslednímu dni daného měsíce. */
function endOfMonthAfterMonths(iso, months = 12) {
  const d = new Date(iso);
  const totalMonths = d.getUTCMonth() + months;
  const year = d.getUTCFullYear() + Math.floor(totalMonths / 12);
  const monthIndex = ((totalMonths % 12) + 12) % 12;
  const end = new Date(Date.UTC(year, monthIndex + 1, 0));
  return end.toISOString().slice(0, 10);
}

/** Sheets to scan for delta after last-export marker. */
const DELTA_SHEETS = [
  {
    name: "WEB PLATNOST 27",
    channel: "web",
    validityYear: 2027,
    yearHint: 2026,
    codeCol: 2,
    nameCol: 3,
    amountCol: 4,
    typeCol: 5,
    dateCol: 6,
    shopCol: 7,
    redeemedCol: 8,
    deliveryCol: 9,
    notesCol: 10,
    trackingCol: 11,
  },
  {
    name: "RECEPCE PLATNOST 27",
    channel: "recepce",
    validityYear: 2027,
    yearHint: 2026,
    codeCol: 2,
    amountCol: 3,
    typeCol: 4,
    dateCol: 5,
    shopCol: 6,
    redeemedCol: 7,
    notesCol: 8,
  },
];

function buildRow(cfg, parsed) {
  const {
    code,
    amount,
    date,
    name,
    shopRaw,
    typeRaw,
    redeemedRaw,
    deliveryRaw,
    notes,
    tracking,
  } = parsed;

  const codeNormalized = normalizeVoucherCode(code);
  if (!codeNormalized) return { skip: "empty_code" };

  const amountCzk = Math.round(amount);
  if (!Number.isFinite(amountCzk) || amountCzk < 50) {
    return { skip: "bad_amount" };
  }
  if (!date?.iso) return { skip: "missing_purchase_date" };

  const itemKind = detectItemKind(typeRaw, amountCzk);
  const shopId = mapShop(shopRaw);
  // Stejné pravidlo jako shop/admin: +12 měsíců ke konci měsíce (ne konec kalendářního roku).
  const validUntil = endOfMonthAfterMonths(date.iso, 12);

  const redeemedText = cellText(redeemedRaw).trim();
  const redeemedFilled =
    Boolean(redeemedText) &&
    !/^(false|0|ne|no|-)$/i.test(redeemedText);

  const status = redeemedFilled ? "redeemed" : "active";
  const remainingCzk =
    itemKind === "amount" ? (status === "redeemed" ? 0 : amountCzk) : null;
  const buyerName = cellText(name).slice(0, 200);
  const trackingNumber = cellText(tracking).slice(0, 64) || null;

  return {
    skip: null,
    row: {
      order_id: null,
      shop_id: shopId,
      code: String(code).trim(),
      code_normalized: codeNormalized,
      product_name: productNameFor(itemKind, typeRaw, amountCzk),
      item_kind: itemKind,
      unit_price_czk: amountCzk,
      shipping_fee_share_czk: 0,
      status,
      purchased_at: date.iso,
      valid_until: validUntil,
      redeemed_at: status === "redeemed" ? date.iso : null,
      redeemed_note: redeemedFilled ? redeemedText.slice(0, 200) : null,
      buyer_name: buyerName,
      buyer_email: "",
      buyer_phone: "",
      recipient_name: buyerName,
      delivery_method: mapDelivery(deliveryRaw),
      delivery_email: null,
      shipping_address: null,
      tracking_number: trackingNumber,
      message: cellText(notes).slice(0, 500) || null,
      vat_label: itemKind === "amount" ? "Cenina bez DPH" : null,
      tax_regime: "legacy",
      remaining_czk: remainingCzk,
      redeemable_parts: null,
      is_gift: false,
      import_source: IMPORT_SOURCE,
      _meta: {
        sheet: cfg.name,
        channel: cfg.channel,
        excelRow: parsed.excelRow,
      },
    },
  };
}

async function parseDelta() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(FILE);

  const candidates = [];
  const sheetMeta = [];

  for (const cfg of DELTA_SHEETS) {
    const ws = wb.getWorksheet(cfg.name);
    if (!ws) {
      sheetMeta.push({ sheet: cfg.name, markerRow: null, candidates: 0, note: "missing" });
      continue;
    }

    let markerRow = null;
    let pastMarker = false;
    let accepted = 0;

    for (let r = 1; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const scan = [];
      for (let c = 1; c <= 12; c++) scan.push(cellText(row.getCell(c).value));

      if (isMarkerRow(scan)) {
        markerRow = r;
        pastMarker = true;
        continue;
      }

      if (!pastMarker) continue;
      if (isStopRow(scan)) break;

      const code = cellText(row.getCell(cfg.codeCol).value);
      const amount = cellNum(row.getCell(cfg.amountCol).value);
      if (amount == null || amount < 50 || amount > 250000) continue;
      if (!looksLikeCode(code)) continue;

      const date = parseOrderDate(
        row.getCell(cfg.dateCol).value,
        cfg.yearHint,
      );

      const built = buildRow(cfg, {
        excelRow: r,
        code,
        amount,
        date,
        name: cfg.nameCol ? row.getCell(cfg.nameCol).value : "",
        shopRaw: cfg.shopCol ? row.getCell(cfg.shopCol).value : "",
        typeRaw: cfg.typeCol ? row.getCell(cfg.typeCol).value : "",
        redeemedRaw: cfg.redeemedCol ? row.getCell(cfg.redeemedCol).value : "",
        deliveryRaw: cfg.deliveryCol ? row.getCell(cfg.deliveryCol).value : "",
        notes: cfg.notesCol ? row.getCell(cfg.notesCol).value : "",
        tracking: cfg.trackingCol ? row.getCell(cfg.trackingCol).value : "",
      });

      if (built.skip) {
        console.warn(`  skip ${cfg.name} r${r}: ${built.skip} (${code})`);
        continue;
      }

      candidates.push(built.row);
      accepted += 1;
    }

    sheetMeta.push({
      sheet: cfg.name,
      markerRow,
      candidates: accepted,
      note: markerRow ? "ok" : "no_marker",
    });
  }

  return { candidates, sheetMeta };
}

async function main() {
  console.log("=== Import Vouchy DELTA ===");
  console.log(`Soubor: ${FILE}`);
  console.log(`Režim: ${dryRun ? "dry-run" : ""}${dryRun && doImport ? " + " : ""}${doImport ? "import" : ""}`);
  console.log("");

  const { candidates, sheetMeta } = await parseDelta();
  console.log("Listy:");
  for (const m of sheetMeta) {
    console.log(
      `  ${m.sheet}: marker=${m.markerRow ?? "—"} candidates=${m.candidates} (${m.note})`,
    );
  }
  console.log(`\nKandidáti z Excelu: ${candidates.length}`);

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    console.error("Chybí NEXT_PUBLIC_SUPABASE_URL nebo SUPABASE_SERVICE_ROLE_KEY.");
    process.exit(1);
  }

  const admin = createClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Exact match + BCC{n} (recepce znovu zadaná v novém systému jako BCC4808 apod.).
  // NEporovnávat BC{n}/LSS{n} — legacy 68324 ≠ starší BC68324.
  const norms = [...new Set(candidates.map((r) => r.code_normalized))];
  const lookupNorms = [...new Set(norms.flatMap((n) => [n, `BCC${n}`]))];
  const existingNormalized = new Set();
  const existingAsBcc = new Set();
  for (let i = 0; i < lookupNorms.length; i += 200) {
    const chunk = lookupNorms.slice(i, i + 200);
    const { data, error } = await admin
      .from("sold_vouchers")
      .select("code_normalized")
      .in("code_normalized", chunk);
    if (error) throw error;
    for (const row of data || []) {
      const cn = row.code_normalized;
      existingNormalized.add(cn);
      if (cn.startsWith("BCC")) {
        const bare = cn.slice(3);
        if (norms.includes(bare)) existingAsBcc.add(bare);
      }
    }
  }

  const toInsert = candidates.filter(
    (r) =>
      !existingNormalized.has(r.code_normalized) &&
      !existingAsBcc.has(r.code_normalized),
  );
  const already = candidates.filter(
    (r) =>
      existingNormalized.has(r.code_normalized) ||
      existingAsBcc.has(r.code_normalized),
  );

  console.log(`Už v DB: ${already.length}`);
  console.log(`K importu: ${toInsert.length}`);
  console.log("");

  const byShop = {};
  const byKind = {};
  let sum = 0;
  for (const r of toInsert) {
    byShop[r.shop_id] = (byShop[r.shop_id] || 0) + 1;
    byKind[r.item_kind] = (byKind[r.item_kind] || 0) + 1;
    sum += r.unit_price_czk;
    console.log(
      `  ${r._meta.sheet} r${r._meta.excelRow}: ${r.code} | ${r.shop_id} | ${r.item_kind} | ${r.unit_price_czk} Kč | ${r.buyer_name} | ${r.product_name} | ${r.delivery_method}${r.tracking_number ? ` #${r.tracking_number}` : ""}`,
    );
  }
  console.log("");
  console.log("Shop:", byShop);
  console.log("Kind:", byKind);
  console.log(`Součet: ${sum.toLocaleString("cs-CZ")} Kč`);

  if (!doImport) {
    console.log("\nDry-run hotov. Pro ostrý import: --import");
    return;
  }

  if (toInsert.length === 0) {
    console.log("\nNení co vkládat.");
    return;
  }

  const payload = toInsert.map(({ _meta, ...rest }) => rest);
  const { error } = await admin.from("sold_vouchers").insert(payload);
  if (error) throw new Error(`insert failed: ${error.message}`);

  console.log(`\nHotovo. Vloženo ${payload.length} poukazů (import_source=${IMPORT_SOURCE}).`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
