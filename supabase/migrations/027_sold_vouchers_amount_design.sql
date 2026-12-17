-- Design varianty částkového poukazu: classic | golden
alter table public.sold_vouchers
  add column if not exists design text not null default 'classic';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'sold_vouchers_design_check'
  ) then
    alter table public.sold_vouchers
      add constraint sold_vouchers_design_check
      check (design in ('classic', 'golden'));
  end if;
end $$;

comment on column public.sold_vouchers.design is
  'Vzhled částkového poukazu: classic (bílý) nebo golden (Zlatý univerzál).';

-- Převedení stávajících „Zlatý Univerzál“ zážitků na částkové se zůstatkem
update public.sold_vouchers
set
  item_kind = 'amount',
  design = 'golden',
  remaining_czk = coalesce(remaining_czk, unit_price_czk),
  product_name = 'Zlatý univerzál ' || trim(to_char(unit_price_czk, 'FM999999999')) || ' Kč',
  vat_label = coalesce(nullif(vat_label, ''), 'Cenina bez DPH'),
  vat_breakdown = coalesce(
    vat_breakdown,
    jsonb_build_array(
      jsonb_build_object(
        'rate', 0,
        'amountWithVatCzk', unit_price_czk,
        'amountExVatCzk', unit_price_czk,
        'vatAmountCzk', 0
      )
    )
  ),
  redeemable_parts = null,
  updated_at = now()
where item_kind = 'experience'
  and product_name ilike '%zlat%univerz%';
