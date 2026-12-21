import React from "react";
import {
  Document,
  Page,
  Text,
  View,
  StyleSheet,
  Image,
} from "@react-pdf/renderer";
import { PDF_FONT_FAMILY } from "./register-pdf-fonts";
import { invoiceNumberToVariableSymbol } from "./invoice-number";
import type { InvoiceLineItem, InvoiceVatRecapRow } from "./invoice-lines";
import { buildInvoiceLines } from "./invoice-lines";

/**
 * Data pro PDF fakturu.
 * ARES se doplní později; zatím customer* přijdou z objednávky / manuálně.
 */
export type InvoicePdfData = {
  invoiceNumber: string;
  issueDate: string;
  dueDate: string;
  /** @deprecated Použij `lines` — zůstává pro fallback. */
  description?: string;
  /** @deprecated Celková částka — odvozuje se z lines. */
  amount?: number;
  lines?: InvoiceLineItem[];
  recap?: InvoiceVatRecapRow[];
  totalExVatCzk?: number;
  totalVatCzk?: number;
  totalWithVatCzk?: number;
  /** Uhrazeno (typicky = total u online/ruční platby). */
  paidCzk?: number;
  issuerName: string;
  issuerAddress: string;
  issuerIco: string;
  issuerDic: string;
  issuerNote: string;
  issuerBankAccount: string;
  issuerIban: string;
  issuerSwift: string;
  issuerPhone: string;
  issuerEmail: string;
  customerName: string;
  customerIco: string;
  customerDic?: string;
  customerAddress: string;
  qrCodeDataUrl?: string;
  logoDataUrl?: string;
  /** Rozměry loga v PDF — musí držet poměr stran (kruh ≠ 66×48). */
  logoWidth?: number;
  logoHeight?: number;
  paymentMethod?: string;
  footerNote?: string;
  dueDateLabel?: string;
};

const styles = StyleSheet.create({
  page: {
    paddingTop: 48,
    paddingBottom: 48,
    paddingHorizontal: 40,
    fontSize: 9,
    fontFamily: PDF_FONT_FAMILY,
    color: "#222",
    lineHeight: 1.45,
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 36,
  },
  logo: {
    width: 66,
    height: 48,
    objectFit: "contain",
  },
  headerBlock: {
    height: 48,
    justifyContent: "center",
    alignItems: "flex-end",
    position: "relative",
  },
  headerLine: {
    position: "absolute",
    top: 0,
    right: 0,
    width: 72,
    borderBottomWidth: 2,
    borderBottomColor: "#222",
  },
  headerTitle: {
    fontSize: 20,
    textAlign: "right",
    lineHeight: 1,
  },
  headerTitleBold: {
    fontWeight: "bold",
    color: "#222",
  },
  headerTitleNumber: {
    fontWeight: "normal",
    color: "#888",
  },
  columns: {
    flexDirection: "row",
    justifyContent: "space-between",
    gap: 40,
    marginBottom: 28,
  },
  column: {
    width: "46%",
  },
  sectionLine: {
    width: 42,
    borderBottomWidth: 1,
    borderBottomColor: "#222",
    marginBottom: 8,
  },
  sectionLabel: {
    fontSize: 7.5,
    color: "#888",
    letterSpacing: 1,
    marginBottom: 10,
  },
  partyName: {
    fontSize: 11,
    fontWeight: "bold",
    marginBottom: 2,
  },
  addressLine: {
    fontSize: 9,
    marginBottom: 1,
  },
  kvBlock: {
    marginTop: 14,
  },
  kvRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 3,
  },
  kvRowFull: {
    marginBottom: 3,
  },
  kvLabel: {
    fontSize: 9,
    color: "#444",
  },
  kvValue: {
    fontSize: 9,
    textAlign: "right",
  },
  kvValueLeft: {
    fontSize: 9,
    textAlign: "left",
  },
  itemsIntro: {
    fontSize: 9,
    color: "#444",
    marginBottom: 8,
  },
  itemsSection: {
    marginBottom: 16,
  },
  tableHeader: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#222",
    paddingBottom: 4,
    marginBottom: 2,
  },
  tableRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    borderBottomWidth: 1,
    borderBottomColor: "#ddd",
    paddingVertical: 6,
  },
  th: {
    fontSize: 6.5,
    color: "#666",
    letterSpacing: 0.3,
    textTransform: "uppercase",
  },
  td: {
    fontSize: 8,
  },
  colTitle: { width: "28%" },
  colUnit: { width: "14%", textAlign: "right" },
  colQty: { width: "8%", textAlign: "right" },
  colEx: { width: "14%", textAlign: "right" },
  colRate: { width: "8%", textAlign: "right" },
  colVat: { width: "12%", textAlign: "right" },
  colInc: { width: "16%", textAlign: "right" },
  summaryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginTop: 12,
    gap: 16,
  },
  recapBlock: {
    flex: 1,
  },
  recapTitle: {
    fontSize: 7.5,
    color: "#888",
    letterSpacing: 1,
    marginBottom: 6,
  },
  recapHeader: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#222",
    paddingBottom: 3,
    marginBottom: 2,
  },
  recapRow: {
    flexDirection: "row",
    paddingVertical: 3,
    borderBottomWidth: 1,
    borderBottomColor: "#eee",
  },
  recapTotal: {
    flexDirection: "row",
    paddingTop: 4,
    marginTop: 2,
    borderTopWidth: 1,
    borderTopColor: "#222",
  },
  recapLabel: { width: "40%", fontSize: 8 },
  recapNum: { width: "20%", fontSize: 8, textAlign: "right" },
  totalsBlock: {
    width: 180,
    backgroundColor: "#f3f6fa",
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  totalsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  totalsLabel: {
    fontSize: 9,
    color: "#444",
  },
  totalsValue: {
    fontSize: 9,
    textAlign: "right",
  },
  totalsDueRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 4,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: "#c5d0dc",
  },
  totalsDueLabel: {
    fontSize: 10,
    fontWeight: "bold",
  },
  totalsDueValue: {
    fontSize: 11,
    fontWeight: "bold",
    textAlign: "right",
  },
  qrBlock: {
    alignItems: "center",
    width: 110,
    marginTop: 12,
  },
  qrImage: {
    width: 96,
    height: 96,
  },
  qrLabel: {
    fontSize: 9,
    color: "#888",
    marginTop: 6,
    letterSpacing: 0.5,
  },
  footerNote: {
    marginTop: 28,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#ddd",
    fontSize: 9,
    color: "#666",
    textAlign: "center",
  },
  thanks: {
    marginTop: 16,
    fontSize: 9,
    color: "#666",
  },
});

function formatDate(dateStr: string): string {
  const d = new Date(dateStr);
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const year = d.getFullYear();
  return `${day}. ${month}. ${year}`;
}

function formatMoney(amount: number): string {
  const formatted = new Intl.NumberFormat("cs-CZ", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
  return `${formatted} Kč`;
}

function formatMoneyPlain(amount: number): string {
  return new Intl.NumberFormat("cs-CZ", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatRate(rate: number): string {
  if (rate <= 0) return "0";
  return Number.isInteger(rate)
    ? String(rate)
    : String(Math.round(rate * 100) / 100);
}

function splitAddress(address: string): {
  line1: string;
  line2: string;
  line3: string;
} {
  if (!address.trim()) return { line1: "", line2: "", line3: "" };

  const byNewline = address
    .split(/\r?\n/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (byNewline.length >= 2) {
    return {
      line1: byNewline[0] ?? "",
      line2: byNewline[1] ?? "",
      line3: byNewline.slice(2).join(", "),
    };
  }

  const parts = address
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    const line1 = parts[0] ?? "";
    const line2 = (parts[1] ?? "").replace(/^(\d{3})(\d{2})\s*/, "$1 $2 ");
    const line3 = parts.slice(2).join(", ");
    return { line1, line2, line3 };
  }

  return { line1: address, line2: "", line3: "" };
}

function PartyDetails({
  label,
  name,
  address,
  rows,
}: {
  label: string;
  name: string;
  address: string;
  rows: Array<{ label: string; value: string }>;
}) {
  const addressLines = splitAddress(address);
  const visibleRows = rows.filter((row) => row.value.trim());

  return (
    <View style={styles.column}>
      <View style={styles.sectionLine} />
      <Text style={styles.sectionLabel}>{label}</Text>
      <Text style={styles.partyName}>{name}</Text>
      {addressLines.line1 ? (
        <Text style={styles.addressLine}>{addressLines.line1}</Text>
      ) : null}
      {addressLines.line2 ? (
        <Text style={styles.addressLine}>{addressLines.line2}</Text>
      ) : null}
      {addressLines.line3 ? (
        <Text style={styles.addressLine}>{addressLines.line3}</Text>
      ) : null}
      <View style={styles.kvBlock}>
        {visibleRows.map((row) =>
          row.label ? (
            <View key={`${row.label}-${row.value}`} style={styles.kvRow}>
              <Text style={styles.kvLabel}>{row.label}</Text>
              <Text style={styles.kvValue}>{row.value}</Text>
            </View>
          ) : (
            <View key={`full-${row.value}`} style={styles.kvRowFull}>
              <Text style={styles.kvValueLeft}>{row.value}</Text>
            </View>
          ),
        )}
      </View>
    </View>
  );
}

function resolveLines(data: InvoicePdfData) {
  if (data.lines && data.lines.length > 0) {
    return {
      lines: data.lines,
      recap: data.recap ?? [],
      totalExVatCzk: data.totalExVatCzk ?? 0,
      totalVatCzk: data.totalVatCzk ?? 0,
      totalWithVatCzk:
        data.totalWithVatCzk ??
        data.lines.reduce((sum, line) => sum + line.amountWithVatCzk, 0),
    };
  }

  const fallback = buildInvoiceLines({
    productName: data.description || "Dárkový poukaz",
    unitPriceCzk: data.amount ?? 0,
    quantity: 1,
    itemKind: "amount",
  });
  return fallback;
}

export function InvoicePdfDocument({ data }: { data: InvoicePdfData }) {
  const variableSymbol = invoiceNumberToVariableSymbol(data.invoiceNumber);
  const resolved = resolveLines(data);
  const paidCzk =
    data.paidCzk != null ? data.paidCzk : resolved.totalWithVatCzk;
  const dueCzk = Math.max(0, resolved.totalWithVatCzk - paidCzk);

  return (
    <Document>
      <Page size="A4" style={styles.page}>
        <View style={styles.headerRow}>
          {data.logoDataUrl ? (
            <Image
              src={data.logoDataUrl}
              style={[
                styles.logo,
                {
                  width: data.logoWidth ?? 66,
                  height: data.logoHeight ?? 48,
                },
              ]}
            />
          ) : (
            <View />
          )}
          <View style={styles.headerBlock}>
            <View style={styles.headerLine} />
            <Text style={styles.headerTitle}>
              <Text style={styles.headerTitleBold}>Faktura </Text>
              <Text style={styles.headerTitleNumber}>{data.invoiceNumber}</Text>
            </Text>
          </View>
        </View>

        <View style={styles.columns}>
          <PartyDetails
            label="DODAVATEL"
            name={data.issuerName}
            address={data.issuerAddress}
            rows={[
              { label: "IČO", value: data.issuerIco },
              { label: "DIČ", value: data.issuerDic },
              { label: "", value: data.issuerNote },
              { label: "Telefon", value: data.issuerPhone },
              { label: "E-mail", value: data.issuerEmail },
              { label: "Bankovní účet", value: data.issuerBankAccount },
              { label: "IBAN", value: data.issuerIban },
              { label: "SWIFT", value: data.issuerSwift },
              { label: "Variabilní symbol", value: variableSymbol },
              {
                label: "Způsob platby",
                value: data.paymentMethod ?? "Převodem",
              },
            ]}
          />

          <PartyDetails
            label="ODBĚRATEL"
            name={data.customerName}
            address={data.customerAddress}
            rows={[
              { label: "IČO", value: data.customerIco },
              { label: "DIČ", value: data.customerDic || "" },
              { label: "Datum vystavení", value: formatDate(data.issueDate) },
              {
                label: data.dueDateLabel ?? "Datum splatnosti",
                value: formatDate(data.dueDate),
              },
            ]}
          />
        </View>

        <Text style={styles.itemsIntro}>
          Fakturuji Vám za následující položky:
        </Text>

        <View style={styles.itemsSection}>
          <View style={styles.tableHeader}>
            <Text style={[styles.th, styles.colTitle]}>
              Dodané zboží / služby
            </Text>
            <Text style={[styles.th, styles.colUnit]}>Cena ks</Text>
            <Text style={[styles.th, styles.colQty]}>Počet</Text>
            <Text style={[styles.th, styles.colEx]}>Bez DPH</Text>
            <Text style={[styles.th, styles.colRate]}>DPH %</Text>
            <Text style={[styles.th, styles.colVat]}>DPH</Text>
            <Text style={[styles.th, styles.colInc]}>Včetně DPH</Text>
          </View>
          {resolved.lines.map((line, index) => (
            <View
              key={`${line.title}-${line.rate}-${index}`}
              style={styles.tableRow}
            >
              <Text style={[styles.td, styles.colTitle]}>{line.title}</Text>
              <Text style={[styles.td, styles.colUnit]}>
                {formatMoneyPlain(line.unitPriceWithVatCzk)}
              </Text>
              <Text style={[styles.td, styles.colQty]}>{line.quantity}</Text>
              <Text style={[styles.td, styles.colEx]}>
                {formatMoneyPlain(line.amountExVatCzk)}
              </Text>
              <Text style={[styles.td, styles.colRate]}>
                {formatRate(line.rate)}
              </Text>
              <Text style={[styles.td, styles.colVat]}>
                {formatMoneyPlain(line.vatAmountCzk)}
              </Text>
              <Text style={[styles.td, styles.colInc]}>
                {formatMoneyPlain(line.amountWithVatCzk)}
              </Text>
            </View>
          ))}
        </View>

        <View style={styles.summaryRow}>
          <View style={styles.recapBlock}>
            <Text style={styles.recapTitle}>REKAPITULACE DPH</Text>
            <View style={styles.recapHeader}>
              <Text style={[styles.th, styles.recapLabel]} />
              <Text style={[styles.th, styles.recapNum]}>Základ</Text>
              <Text style={[styles.th, styles.recapNum]}>DPH</Text>
              <Text style={[styles.th, styles.recapNum]}>Včetně DPH</Text>
            </View>
            {resolved.recap.map((row) => (
              <View key={`recap-${row.rate}`} style={styles.recapRow}>
                <Text style={styles.recapLabel}>{row.label}</Text>
                <Text style={styles.recapNum}>
                  {formatMoneyPlain(row.amountExVatCzk)}
                </Text>
                <Text style={styles.recapNum}>
                  {formatMoneyPlain(row.vatAmountCzk)}
                </Text>
                <Text style={styles.recapNum}>
                  {formatMoneyPlain(row.amountWithVatCzk)}
                </Text>
              </View>
            ))}
            <View style={styles.recapTotal}>
              <Text style={[styles.recapLabel, { fontWeight: "bold" }]}>
                CELKEM CZK
              </Text>
              <Text style={[styles.recapNum, { fontWeight: "bold" }]}>
                {formatMoneyPlain(resolved.totalExVatCzk)}
              </Text>
              <Text style={[styles.recapNum, { fontWeight: "bold" }]}>
                {formatMoneyPlain(resolved.totalVatCzk)}
              </Text>
              <Text style={[styles.recapNum, { fontWeight: "bold" }]}>
                {formatMoneyPlain(resolved.totalWithVatCzk)}
              </Text>
            </View>
            {data.qrCodeDataUrl ? (
              <View style={styles.qrBlock}>
                <Image src={data.qrCodeDataUrl} style={styles.qrImage} />
                <Text style={styles.qrLabel}>QR Platba</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.totalsBlock}>
            <View style={styles.totalsRow}>
              <Text style={styles.totalsLabel}>CELKEM</Text>
              <Text style={styles.totalsValue}>
                {formatMoneyPlain(resolved.totalWithVatCzk)}
              </Text>
            </View>
            <View style={styles.totalsRow}>
              <Text style={styles.totalsLabel}>− UHRAZENO</Text>
              <Text style={styles.totalsValue}>
                −{formatMoneyPlain(paidCzk)}
              </Text>
            </View>
            <View style={styles.totalsDueRow}>
              <Text style={styles.totalsDueLabel}>= K ÚHRADĚ</Text>
              <Text style={styles.totalsDueValue}>{formatMoney(dueCzk)}</Text>
            </View>
          </View>
        </View>

        <Text style={styles.thanks}>Děkujeme za návštěvu</Text>

        {data.footerNote ? (
          <Text style={styles.footerNote}>{data.footerNote}</Text>
        ) : null}
      </Page>
    </Document>
  );
}
