import { normalizeVoucherCode } from "@/data/admin-voucher-settings";
import { getSessionProfile } from "@/lib/admin-session";
import { canCreateVoucher } from "@/lib/auth";
import { issueRetrospectiveInvoiceForSoldVoucher } from "@/lib/invoicing/issue-retrospective-invoice";
import type { OrderInvoicePayload } from "@/lib/invoicing/issue-invoice-for-order";
import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> },
) {
  const session = await getSessionProfile();
  if (!session) {
    return NextResponse.json({ error: "Nejste přihlášeni." }, { status: 401 });
  }
  if (!canCreateVoucher(session.profile.role)) {
    return NextResponse.json(
      { error: "Daňový doklad může vystavit recepce nebo vlastník." },
      { status: 403 },
    );
  }

  const { code: rawCode } = await context.params;
  const code = normalizeVoucherCode(decodeURIComponent(rawCode));
  if (!code) {
    return NextResponse.json({ error: "Neplatný kód." }, { status: 400 });
  }

  let body: { invoice?: OrderInvoicePayload };
  try {
    body = (await request.json()) as { invoice?: OrderInvoicePayload };
  } catch {
    return NextResponse.json({ error: "Neplatný JSON." }, { status: 400 });
  }

  try {
    const result = await issueRetrospectiveInvoiceForSoldVoucher({
      code,
      invoice: body.invoice ?? {},
    });
    return NextResponse.json({
      ok: true,
      invoiceNumber: result.invoiceNumber,
      pdfUrl: result.pdfUrl,
      emailTo: result.emailTo,
      created: result.created,
      message: result.created
        ? `Daňový doklad ${result.invoiceNumber} byl vystaven a odeslán na ${result.emailTo}.`
        : `Daňový doklad ${result.invoiceNumber} (aktualizovaný rozpis DPH) byl odeslán na ${result.emailTo}.`,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("send-invoice", code, message);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
