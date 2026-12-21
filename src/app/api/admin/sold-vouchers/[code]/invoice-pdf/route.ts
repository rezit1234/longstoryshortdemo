import { normalizeVoucherCode } from "@/data/admin-voucher-settings";
import { getSessionProfile } from "@/lib/admin-session";
import { canCreateVoucher } from "@/lib/auth";
import { regenerateInvoicePdfForSoldVoucher } from "@/lib/invoicing/regenerate-invoice-for-voucher";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

/**
 * Admin náhled/stažení daňového dokladu.
 * Vždy přegeneruje aktuální PDF s rozpisem DPH (stejné číslo dokladu).
 * Neodesílá e-mail.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ code: string }> },
) {
  const session = await getSessionProfile();
  if (!session) {
    return NextResponse.json({ error: "Nejste přihlášeni." }, { status: 401 });
  }
  if (!canCreateVoucher(session.profile.role)) {
    return NextResponse.json(
      { error: "Daňový doklad může zobrazit recepce nebo vlastník." },
      { status: 403 },
    );
  }

  const { code: rawCode } = await context.params;
  const code = normalizeVoucherCode(decodeURIComponent(rawCode));
  if (!code) {
    return NextResponse.json({ error: "Neplatný kód." }, { status: 400 });
  }

  try {
    const regenerated = await regenerateInvoicePdfForSoldVoucher({ code });
    return new NextResponse(new Uint8Array(regenerated.pdfBytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="faktura-${regenerated.invoiceNumber}.pdf"`,
        "Cache-Control": "private, no-store",
        "X-Invoice-Number": regenerated.invoiceNumber,
        "X-Invoice-Pdf-Url": regenerated.pdfUrl,
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("invoice-pdf", code, message);
    const status = /nenalezen|nebyl vystaven|Neplatný/i.test(message)
      ? 404
      : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
