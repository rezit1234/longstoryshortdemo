/**
 * Platnost poukazu: N měsíců od nákupu, vždy k poslednímu dni daného měsíce.
 * Příklad: nákup 5. 12. + 12 měsíců → 31. 12. následujícího roku.
 *
 * Počítá se přes rok/měsíc (ne přes setMonth s původním dnem), aby 29. 2.
 * nepřetekl do března.
 */
export function computeVoucherValidUntilIso(
  purchasedAt: Date,
  validityMonths: number,
): string {
  const months = Math.max(1, Math.round(Number(validityMonths) || 12));
  const totalMonths = purchasedAt.getMonth() + months;
  const year = purchasedAt.getFullYear() + Math.floor(totalMonths / 12);
  const monthIndex = ((totalMonths % 12) + 12) % 12;
  const end = new Date(year, monthIndex + 1, 0);
  return toDateOnly(end);
}

export function toDateOnly(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
