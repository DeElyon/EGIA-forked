// Keep the original /wallet/fund route for existing clients while exposing
// the deposit-specific endpoint used by the v1 Paystack contract.
export { POST } from '../../fund/route'
