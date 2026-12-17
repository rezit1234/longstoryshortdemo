import ExcelJS from "exceljs";
import { REPORT_PAYMENT_FILTER_LABELS } from "@/lib/voucher-payment-method";
import {
  computeVatBreakdownForVoucher,
  formatVatBreakdownDetail,
  reportShopLabel,
  shopLineLabel,
  type VoucherReport,
} from "@/lib/voucher-reports";

const HEADER_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF0A0A0A" },
};

const HEADER_FONT: Partial<ExcelJS.Font> = {
  bold: true,
  color: { argb: "FFFFFFFF" },
  name: "Calibri",
  size: 11,
};

const TOTAL_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFF3F3F3" },
};

function styleHeaderRow(row: ExcelJS.Row) {
  row.height = 22;
  row.eachCell((cell) => {
    cell.fill = HEADER_FILL;
    cell.font = HEADER_FONT;
    cell.alignment = { vertical: "middle", horizontal: "left" };
  });
}

function styleTotalRow(row: ExcelJS.Row) {
  row.height = 22;
  row.eachCell((cell) => {
    cell.fill = TOTAL_FILL;
    cell.font = { bold: true, name: "Calibri", size: 11 };
    cell.alignment = { vertical: "middle" };
  });
}

function activityLabel(activity: VoucherReport["activity"]) {
  if (activity === "issued") return "Jen vystavení";
  if (activity === "redeemed") return "Jen uplatnění";
  return "Vystavení i uplatnění";
}

function paymentFilterLabel(payment: VoucherReport["payment"]) {
  return REPORT_PAYMENT_FILTER_LABELS[payment] ?? payment;
}

type ReportMoneyTotals = {
  count: number;
  active: number;
  redeemed: number;
  expired: number;
  amountExVatCzk: number;
  vatAmountCzk: number;
  amountWithVatCzk: number;
  incompleteVatCount: number;
};

function computeReportMoneyTotals(report: VoucherReport): ReportMoneyTotals {
  let amountExVatCzk = 0;
  let vatAmountCzk = 0;
  let amountWithVatCzk = 0;
  let incompleteVatCount = 0;
  let active = 0;
  let redeemed = 0;
  let expired = 0;

  for (const row of report.vouchers) {
    if (row.status === "Aktivní") active += 1;
    else if (row.status === "Uplatněný") redeemed += 1;
    else if (row.status === "Expirovaný") expired += 1;

    const vat = computeVatBreakdownForVoucher(
      row.amountCzk,
      row.vatLabel,
      row.vatBreakdown,
    );
    amountWithVatCzk += vat.amountWithVatCzk;
    if (vat.amountExVatCzk == null || vat.vatAmountCzk == null) {
      incompleteVatCount += 1;
    } else {
      amountExVatCzk += vat.amountExVatCzk;
      vatAmountCzk += vat.vatAmountCzk;
    }
  }

  return {
    count: report.vouchers.length,
    active,
    redeemed,
    expired,
    amountExVatCzk,
    vatAmountCzk,
    amountWithVatCzk,
    incompleteVatCount,
  };
}

function cellDisplayLength(value: ExcelJS.CellValue | undefined): number {
  if (value == null || value === "") return 0;
  if (typeof value === "number") {
    return Math.max(String(Math.round(value)).length + 2, 4);
  }
  if (typeof value === "boolean") return value ? 4 : 5;
  if (typeof value === "string") return value.length;
  if (value instanceof Date) return 10;
  if (
    typeof value === "object" &&
    "text" in value &&
    typeof value.text === "string"
  ) {
    return value.text.length;
  }
  if (
    typeof value === "object" &&
    "richText" in value &&
    Array.isArray(value.richText)
  ) {
    return value.richText.reduce(
      (sum, part) =>
        sum + (typeof part.text === "string" ? part.text.length : 0),
      0,
    );
  }
  return String(value).length;
}

function autofitColumns(
  sheet: ExcelJS.Worksheet,
  options?: { minWidth?: number; maxWidth?: number; lastRow?: number },
) {
  const minWidth = options?.minWidth ?? 10;
  const maxWidth = options?.maxWidth ?? 28;
  const lastRow = options?.lastRow ?? sheet.rowCount;
  sheet.columns.forEach((column, index) => {
    let maxLen = 0;
    const colNumber = index + 1;
    sheet.eachRow({ includeEmpty: false }, (row) => {
      if (row.number > lastRow) return;
      const cell = row.getCell(colNumber);
      maxLen = Math.max(maxLen, cellDisplayLength(cell.value));
    });
    column.width = Math.min(maxWidth, Math.max(minWidth, maxLen + 2));
  });
}

function parseSoldAtDate(value: string): Date | string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return value;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  // Poledne UTC, ať Excel/timezone neposune den.
  return new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
}

function enableAutoFilter(
  sheet: ExcelJS.Worksheet,
  options?: { lastDataRow?: number },
) {
  if (sheet.columnCount < 1) return;
  const lastDataRow = options?.lastDataRow ?? sheet.rowCount;
  if (lastDataRow < 1) return;
  sheet.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: lastDataRow, column: sheet.columnCount },
  };
}

function addSummaryKv(
  sheet: ExcelJS.Worksheet,
  label: string,
  value: ExcelJS.CellValue,
  opts?: { money?: boolean; bold?: boolean },
) {
  const row = sheet.addRow([label, value]);
  row.getCell(1).font = {
    bold: Boolean(opts?.bold),
    name: "Calibri",
    size: 11,
  };
  row.getCell(2).font = {
    bold: Boolean(opts?.bold),
    name: "Calibri",
    size: 11,
  };
  if (opts?.money && typeof value === "number") {
    row.getCell(2).numFmt = '#,##0 "Kč"';
  }
  row.getCell(2).alignment = {
    horizontal: typeof value === "number" ? "right" : "left",
  };
  return row;
}

function setMoneyCell(cell: ExcelJS.Cell, value: number | null) {
  if (value == null) {
    cell.value = "";
    return;
  }
  cell.value = value;
  cell.numFmt = "#,##0";
  cell.alignment = { horizontal: "right" };
}

export async function buildVoucherReportWorkbook(
  report: VoucherReport,
  options?: { demoNote?: string },
) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Long Story Short";
  workbook.created = new Date();

  if (options?.demoNote) {
    const noteSheet = workbook.addWorksheet("Poznámka");
    noteSheet.getColumn(1).width = 92;
    noteSheet.getCell("A1").value = "UKÁZKOVÝ REPORT";
    noteSheet.getCell("A1").font = { bold: true, size: 16 };
    noteSheet.getCell("A3").value = options.demoNote;
    noteSheet.getCell("A3").alignment = { wrapText: true, vertical: "top" };
    noteSheet.getRow(3).height = 90;
  }

  const vouchersSheet = workbook.addWorksheet("Poukazy", {
    views: [{ state: "frozen", ySplit: 1, activeCell: "A2" }],
  });
  vouchersSheet.columns = [
    { header: "Kód", key: "code" },
    { header: "Varianta", key: "variant" },
    { header: "Obchod", key: "shop" },
    { header: "Prodej", key: "soldAt" },
    { header: "Stav", key: "status" },
    { header: "Platba", key: "payment" },
    { header: "Bez DPH (Kč)", key: "amountExVat" },
    { header: "DPH (Kč)", key: "vatAmount" },
    { header: "S DPH (Kč)", key: "amountWithVat" },
    { header: "Sazba DPH", key: "vat" },
    { header: "Rozpad DPH", key: "vatDetail" },
    { header: "Režim", key: "regime" },
    { header: "Vystavil", key: "issuedBy" },
    { header: "Uplatnil", key: "redeemedBy" },
  ];
  styleHeaderRow(vouchersSheet.getRow(1));

  const moneyTotals = computeReportMoneyTotals(report);

  for (const row of report.vouchers) {
    const vat = computeVatBreakdownForVoucher(
      row.amountCzk,
      row.vatLabel,
      row.vatBreakdown,
    );
    const vatDetail = formatVatBreakdownDetail(vat.parts, {
      separator: "\n",
    });
    const excelRow = vouchersSheet.addRow({
      code: row.code,
      variant: row.variantName,
      shop: shopLineLabel(row.shopId),
      soldAt: parseSoldAtDate(row.soldAt),
      status: row.status,
      payment: row.paymentLabel ?? "Platební brána",
      amountExVat: vat.amountExVatCzk,
      vatAmount: vat.vatAmountCzk,
      amountWithVat: vat.amountWithVatCzk,
      vat: row.vatLabel,
      vatDetail,
      regime: row.taxRegime === "legacy" ? "Legacy" : "VOUCHY",
      issuedBy: row.issuedByName ?? "",
      redeemedBy: row.redeemedByName ?? "",
    });
    excelRow.getCell("soldAt").numFmt = "yyyy-mm-dd";
    setMoneyCell(excelRow.getCell("amountExVat"), vat.amountExVatCzk);
    setMoneyCell(excelRow.getCell("vatAmount"), vat.vatAmountCzk);
    setMoneyCell(excelRow.getCell("amountWithVat"), vat.amountWithVatCzk);
    const detailCell = excelRow.getCell("vatDetail");
    detailCell.alignment = { wrapText: true, vertical: "top", horizontal: "left" };
    if (vat.parts.length > 1) {
      excelRow.height = Math.max(excelRow.height ?? 15, 15 * vat.parts.length + 6);
    }
  }

  const vouchersLastDataRow = Math.max(1, vouchersSheet.rowCount);
  enableAutoFilter(vouchersSheet, { lastDataRow: vouchersLastDataRow });
  // Šířky jen podle dat — součet / poznámky nesmí roztáhnout sloupce.
  autofitColumns(vouchersSheet, { lastRow: vouchersLastDataRow, maxWidth: 24 });
  vouchersSheet.getColumn(1).width = Math.min(vouchersSheet.getColumn(1).width ?? 14, 16);
  vouchersSheet.getColumn(6).width = 14;
  vouchersSheet.getColumn(7).width = 14;
  vouchersSheet.getColumn(8).width = 12;
  vouchersSheet.getColumn(9).width = 14;
  // Rozpad DPH: šířka podle nejdelšího řádku rozpadu (min. 42, max. 72).
  let vatDetailWidth = 42;
  vouchersSheet.eachRow({ includeEmpty: false }, (row) => {
    if (row.number === 1 || row.number > vouchersLastDataRow) return;
    const value = row.getCell("vatDetail").value;
    const text = typeof value === "string" ? value : "";
    for (const line of text.split("\n")) {
      vatDetailWidth = Math.max(vatDetailWidth, Math.min(72, line.length + 2));
    }
  });
  vouchersSheet.getColumn("vatDetail").width = vatDetailWidth;
  vouchersSheet.getRow(1).getCell("vatDetail").alignment = {
    wrapText: true,
    vertical: "middle",
    horizontal: "left",
  };

  // Součet pod filtrem, ať zůstane vidět i po filtrování řádků.
  vouchersSheet.addRow([]);
  const vouchersTotalRow = vouchersSheet.addRow([
    "Součet",
    `${moneyTotals.count} ks`,
    "",
    "",
    "",
    "",
    moneyTotals.amountExVatCzk,
    moneyTotals.vatAmountCzk,
    moneyTotals.amountWithVatCzk,
  ]);
  styleTotalRow(vouchersTotalRow);
  for (const col of [1, 2, 7, 8, 9] as const) {
    const cell = vouchersTotalRow.getCell(col);
    cell.fill = TOTAL_FILL;
    cell.font = { bold: true, name: "Calibri", size: 11 };
    cell.alignment = {
      vertical: "middle",
      horizontal: col >= 7 ? "right" : "left",
    };
  }
  setMoneyCell(vouchersTotalRow.getCell(7), moneyTotals.amountExVatCzk);
  setMoneyCell(vouchersTotalRow.getCell(8), moneyTotals.vatAmountCzk);
  setMoneyCell(vouchersTotalRow.getCell(9), moneyTotals.amountWithVatCzk);

  const summarySheet = workbook.addWorksheet("Souhrn DPH", {
    views: [{ state: "frozen", ySplit: 1, activeCell: "A2" }],
  });
  summarySheet.columns = [
    { header: "Sekce", key: "section" },
    { header: "Položka", key: "metric" },
    { header: "Počet", key: "count" },
    { header: "Bez DPH (Kč)", key: "amountExVat" },
    { header: "DPH (Kč)", key: "vatAmount" },
    { header: "S DPH (Kč)", key: "amount" },
  ];
  styleHeaderRow(summarySheet.getRow(1));

  for (const row of report.aggregateRows) {
    const isVatSection = row.section.startsWith("DPH");
    const excelRow = summarySheet.addRow({
      section: row.section,
      metric: row.metric,
      count: row.count,
      amountExVat: isVatSection ? (row.amountExVatCzk ?? null) : null,
      vatAmount: isVatSection ? (row.vatAmountCzk ?? null) : null,
      amount: row.amountCzk,
    });
    excelRow.getCell("count").numFmt = "#,##0";
    excelRow.getCell("count").alignment = { horizontal: "right" };
    setMoneyCell(
      excelRow.getCell("amountExVat"),
      isVatSection ? (row.amountExVatCzk ?? null) : null,
    );
    setMoneyCell(
      excelRow.getCell("vatAmount"),
      isVatSection ? (row.vatAmountCzk ?? null) : null,
    );
    setMoneyCell(excelRow.getCell("amount"), row.amountCzk);
  }

  const summaryLastDataRow = Math.max(1, summarySheet.rowCount);
  enableAutoFilter(summarySheet, { lastDataRow: summaryLastDataRow });
  autofitColumns(summarySheet, { lastRow: summaryLastDataRow });

  // Součet pod filtrem — celkový součet reportu.
  summarySheet.addRow([]);
  const summaryTotalRow = summarySheet.addRow([
    "Součet",
    "Celkem",
    moneyTotals.count,
    moneyTotals.amountExVatCzk,
    moneyTotals.vatAmountCzk,
    moneyTotals.amountWithVatCzk,
  ]);
  styleTotalRow(summaryTotalRow);
  for (const col of [1, 2, 3, 4, 5, 6] as const) {
    const cell = summaryTotalRow.getCell(col);
    cell.fill = TOTAL_FILL;
    cell.font = { bold: true, name: "Calibri", size: 11 };
    cell.alignment = {
      vertical: "middle",
      horizontal: col >= 3 ? "right" : "left",
    };
  }
  summaryTotalRow.getCell(3).numFmt = "#,##0";
  setMoneyCell(summaryTotalRow.getCell(4), moneyTotals.amountExVatCzk);
  setMoneyCell(summaryTotalRow.getCell(5), moneyTotals.vatAmountCzk);
  setMoneyCell(summaryTotalRow.getCell(6), moneyTotals.amountWithVatCzk);

  if (Array.isArray(report.staffRows) && report.staffRows.length > 0) {
    const staffSheet = workbook.addWorksheet("Podle uživatele", {
      views: [{ state: "frozen", ySplit: 1, activeCell: "A2" }],
    });
    staffSheet.columns = [
      { header: "Uživatel", key: "name" },
      { header: "Role", key: "role" },
      { header: "Vystaveno", key: "issued" },
      { header: "Uplatněno", key: "redeemed" },
    ];
    styleHeaderRow(staffSheet.getRow(1));
    let issuedTotal = 0;
    let redeemedTotal = 0;
    for (const row of report.staffRows) {
      issuedTotal += row.issued;
      redeemedTotal += row.redeemed;
      const excelRow = staffSheet.addRow({
        name: row.name,
        role: row.roleLabel,
        issued: row.issued,
        redeemed: row.redeemed,
      });
      excelRow.getCell("issued").numFmt = "#,##0";
      excelRow.getCell("redeemed").numFmt = "#,##0";
      excelRow.getCell("issued").alignment = { horizontal: "right" };
      excelRow.getCell("redeemed").alignment = { horizontal: "right" };
    }
    const staffLastDataRow = Math.max(1, staffSheet.rowCount);
    enableAutoFilter(staffSheet, { lastDataRow: staffLastDataRow });
    autofitColumns(staffSheet, { lastRow: staffLastDataRow });
    staffSheet.addRow([]);
    const staffTotalRow = staffSheet.addRow([
      "Součet",
      "",
      issuedTotal,
      redeemedTotal,
    ]);
    styleTotalRow(staffTotalRow);
    for (const col of [1, 3, 4] as const) {
      const cell = staffTotalRow.getCell(col);
      cell.fill = TOTAL_FILL;
      cell.font = { bold: true, name: "Calibri", size: 11 };
      cell.alignment = {
        vertical: "middle",
        horizontal: col >= 3 ? "right" : "left",
      };
    }
    staffTotalRow.getCell(3).numFmt = "#,##0";
    staffTotalRow.getCell(4).numFmt = "#,##0";
  }

  const totalsSheet = workbook.addWorksheet("Součet");
  totalsSheet.getColumn(1).width = 36;
  totalsSheet.getColumn(2).width = 28;

  const titleRow = totalsSheet.addRow(["Součet"]);
  titleRow.getCell(1).font = { bold: true, name: "Calibri", size: 16 };
  totalsSheet.addRow([]);

  addSummaryKv(totalsSheet, "Období od", report.from);
  addSummaryKv(totalsSheet, "Období do", report.to);
  addSummaryKv(totalsSheet, "Obchod", reportShopLabel(report.shop));
  addSummaryKv(totalsSheet, "Aktivita", activityLabel(report.activity));
  addSummaryKv(
    totalsSheet,
    "Platba",
    paymentFilterLabel(report.payment ?? "sold"),
  );
  if (report.userLabel) {
    addSummaryKv(totalsSheet, "Uživatel", report.userLabel);
  }
  totalsSheet.addRow([]);

  addSummaryKv(totalsSheet, "Celkem poukazů", moneyTotals.count, { bold: true });
  addSummaryKv(totalsSheet, "Aktivní", moneyTotals.active);
  addSummaryKv(totalsSheet, "Uplatněné", moneyTotals.redeemed);
  addSummaryKv(totalsSheet, "Expirované", moneyTotals.expired);
  totalsSheet.addRow([]);

  addSummaryKv(totalsSheet, "Celkem bez DPH", moneyTotals.amountExVatCzk, {
    money: true,
    bold: true,
  });
  addSummaryKv(totalsSheet, "Celkem DPH", moneyTotals.vatAmountCzk, {
    money: true,
    bold: true,
  });
  addSummaryKv(totalsSheet, "Celkem s DPH", moneyTotals.amountWithVatCzk, {
    money: true,
    bold: true,
  });

  const vatRateRows = report.aggregateRows.filter(
    (row) =>
      row.section.startsWith("DPH") &&
      row.vatAmountCzk != null &&
      Number.isFinite(row.vatAmountCzk),
  );
  if (vatRateRows.length > 0) {
    totalsSheet.addRow([]);
    addSummaryKv(totalsSheet, "Rozpad DPH dle sazby", "", { bold: true });
    let rateVatTotal = 0;
    let rateExVatTotal = 0;
    for (const row of vatRateRows) {
      rateVatTotal += row.vatAmountCzk ?? 0;
      rateExVatTotal += row.amountExVatCzk ?? 0;
      addSummaryKv(
        totalsSheet,
        `DPH ${row.metric}`,
        row.vatAmountCzk ?? 0,
        { money: true },
      );
      addSummaryKv(
        totalsSheet,
        `  základ ${row.metric}`,
        row.amountExVatCzk ?? 0,
        { money: true },
      );
    }
    totalsSheet.addRow([]);
    addSummaryKv(totalsSheet, "Součet DPH (rozpad)", rateVatTotal, {
      money: true,
      bold: true,
    });
    addSummaryKv(totalsSheet, "Součet základ (rozpad)", rateExVatTotal, {
      money: true,
      bold: true,
    });
    addSummaryKv(
      totalsSheet,
      "Součet s DPH (rozpad)",
      rateExVatTotal + rateVatTotal,
      { money: true, bold: true },
    );
  }

  if (moneyTotals.incompleteVatCount > 0) {
    totalsSheet.addRow([]);
    addSummaryKv(
      totalsSheet,
      "Poznámka",
      `U ${moneyTotals.incompleteVatCount} poukazů nelze spočítat DPH (chybí snapshot / legacy) — v součtech bez DPH a DPH chybí.`,
    );
    totalsSheet.getRow(totalsSheet.rowCount).getCell(2).alignment = {
      wrapText: true,
      vertical: "top",
    };
    totalsSheet.getRow(totalsSheet.rowCount).height = 42;
  }

  if (Array.isArray(report.staffRows) && report.staffRows.length > 0) {
    const issuedTotal = report.staffRows.reduce(
      (sum, row) => sum + row.issued,
      0,
    );
    const redeemedTotal = report.staffRows.reduce(
      (sum, row) => sum + row.redeemed,
      0,
    );
    totalsSheet.addRow([]);
    addSummaryKv(totalsSheet, "Ruční vystavení (staff)", issuedTotal);
    addSummaryKv(totalsSheet, "Ruční uplatnění (staff)", redeemedTotal);
  }

  return workbook.xlsx.writeBuffer();
}
