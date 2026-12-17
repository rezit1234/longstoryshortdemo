alter table public.sold_vouchers
  add column if not exists invoice_number text,
  add column if not exists invoice_pdf_url text;

comment on column public.sold_vouchers.invoice_number is
  'Číslo daňového dokladu (ruční vystavení nebo zpětné vystavení bez objednávky).';
comment on column public.sold_vouchers.invoice_pdf_url is
  'URL PDF daňového dokladu u poukazu bez vazby na voucher_orders.';
