-- Snapshot podmínek uplatnění na PDF v době vystavení
alter table public.sold_vouchers
  add column if not exists pdf_terms jsonb;

comment on column public.sold_vouchers.pdf_terms is
  'Volitelné vlastní podmínky na A4 PDF (pole odstavců). Null = výchozí podle shop/design.';
