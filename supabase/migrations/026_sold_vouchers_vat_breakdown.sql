-- Snapshot rozpadu DPH při vydání poukazu (single i combined sazby).
-- Umožní reportovat základ/DPH po sazbách i u multislužbových voucherů.

alter table public.sold_vouchers
  add column if not exists vat_breakdown jsonb;

comment on column public.sold_vouchers.vat_breakdown is
  'Snapshot DPH při vydání: [{ rate, amountWithVatCzk, amountExVatCzk, vatAmountCzk }, ...].';

-- Best-effort backfill: ceniny a jednosazbové labely (bez settings).
-- Kombinované "12 % + 21 %" bez částek necháme null — doplní se při novém vydání
-- nebo skriptem dle aktuálních settings.

update public.sold_vouchers
set vat_breakdown = jsonb_build_array(
  jsonb_build_object(
    'rate', 0,
    'amountWithVatCzk', unit_price_czk,
    'amountExVatCzk', unit_price_czk,
    'vatAmountCzk', 0
  )
)
where vat_breakdown is null
  and (
    vat_label is null
    or vat_label = ''
    or vat_label ilike '%bez%DPH%'
    or vat_label = 'Cenina bez DPH'
  )
  and item_kind = 'amount'
  and unit_price_czk is not null
  and unit_price_czk >= 0;

update public.sold_vouchers sv
set vat_breakdown = jsonb_build_array(
  jsonb_build_object(
    'rate', rate_value,
    'amountWithVatCzk', sv.unit_price_czk,
    'amountExVatCzk',
      case
        when rate_value = 0 then sv.unit_price_czk
        else round(sv.unit_price_czk / (1 + rate_value / 100.0))
      end,
    'vatAmountCzk',
      case
        when rate_value = 0 then 0
        else sv.unit_price_czk
          - round(sv.unit_price_czk / (1 + rate_value / 100.0))
      end
  )
)
from (
  select
    id,
    replace(replace(trim(vat_label), ' %', ''), ',', '.')::numeric as rate_value
  from public.sold_vouchers
  where vat_breakdown is null
    and vat_label ~ '^[0-9]+([.,][0-9]+)?\s*%$'
    and unit_price_czk is not null
    and unit_price_czk >= 0
) parsed
where sv.id = parsed.id;
