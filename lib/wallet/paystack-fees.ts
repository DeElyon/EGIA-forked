/** Current published local NGN pricing estimate. Paystack's verified fee is authoritative. */
export function estimatePaystackFeeNaira(amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0) return 0
  const flatFee = amount < 2500 ? 0 : 100
  const fee = Math.min(2000, Math.ceil((amount * 0.015 + flatFee) * 100) / 100)
  return Math.round(fee * 100) / 100
}

export function matchesPaystackWalletFunding(
  chargedKobo: unknown,
  feeKobo: unknown,
  requestedAmountNaira: number,
  requestedAmountKobo?: unknown,
): { matches: boolean; feesNaira: number; amountChargedNaira: number } {
  const parseKobo = (value: unknown): number | null => {
    if (typeof value === 'number' && Number.isSafeInteger(value)) return value
    if (typeof value === 'string' && /^\d+$/.test(value)) {
      const parsed = Number(value)
      return Number.isSafeInteger(parsed) ? parsed : null
    }
    return null
  }
  const charged = parseKobo(chargedKobo)
  const requestedKobo = Math.round(requestedAmountNaira * 100)
  const explicitRequested = requestedAmountKobo == null ? null : parseKobo(requestedAmountKobo)
  const fees = feeKobo == null
    ? (explicitRequested === requestedKobo && charged !== null ? charged - requestedKobo : null)
    : parseKobo(feeKobo)
  const amountChargedNaira = charged !== null ? charged / 100 : 0
  const feesNaira = fees !== null ? fees / 100 : 0
  const validRequested = explicitRequested === null || explicitRequested === requestedKobo
  const validRequestedField = requestedAmountKobo == null || explicitRequested === requestedKobo
  const validFees = fees !== null && fees >= 0
  const chargedMatches = validFees && charged === requestedKobo + fees
  return {
    matches: charged !== null && charged >= requestedKobo && validRequested && validRequestedField && validFees && chargedMatches,
    feesNaira,
    amountChargedNaira,
  }
}
