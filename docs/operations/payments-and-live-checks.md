# Payments and live deployment checks

## Required configuration

- `PAYSTACK_SECRET_KEY`: keep server-side only. Use the test key outside production and the live key only in production.
- `PAYSTACK_PUBLIC_KEY`: only expose the public key to the browser if the selected checkout flow requires it; hosted checkout uses the secret key server-side.
- `PAYSTACK_BASE_URL`: optional API origin; default to `https://api.paystack.co`.
- `KORAPAY_SECRET_KEY`: server-only secret key for payout/disbursement requests. Korapay is used only for wallet withdrawals and payouts.
- `KORAPAY_BASE_URL`: optional official Korapay merchant API origin; default to `https://api.korapay.com/merchant`.
- `GMAIL_USER`: Gmail account used by Nodemailer for OTP and account emails.
- `GMAIL_APP_PASSWORD`: Gmail app password for the configured account. Spaces are normalized by the mailer.
- `ENROLLMENT_UNIT_AMOUNT_NGN`: enrollment unit charge, `2161.25` NGN per pupil.
- `BULK_DEFAULT_PASSWORD`: temporary password for bulk-created accounts; default is `default123`, and deploys should set this in the secret store.
- `BCRYPT_ROUNDS`: password hash work factor (spec default `12`) when bcrypt hashing is used by the auth adapter.
- `NEXT_SITE_URL` or `NEXT_PUBLIC_SITE_URL`: set to the canonical HTTPS app origin in production. Paystack callbacks are restricted to this origin.
- `VTU_PAYLOAD_ENCRYPTION_KEY`: server-only 32-byte AES-256 key encoded as 64 hex characters. Generate with `openssl rand -hex 32`; keep it stable and back it up in the deployment secret store because it encrypts provider instructions until a successful Paystack payment is fulfilled.
- `SMEAPI_API_KEY`: server-only SMEAPI token used for VTU, utility, SMS, PIN, special-service, and identity-verification calls.
- `SMEAPI_BASE_URL`: optional official SMEAPI HTTPS origin; default to `https://smeapi.com.ng`.
- `DATA_API` or `DIRECTCOUPON_TOKEN`: legacy fallback for deployments that have not yet added `SMEAPI_API_KEY`.
- Supabase server credentials and database URL: configure through the deployment secret store. Never expose the service role key to browser code.
- Learn AI additionally needs `GROQ_API_KEY` (or the supported `GROQ_AI_API` fallback). AI can be disabled with the `disable_ai` feature flag.

## Paystack dashboard setup

1. Set the Paystack webhook URL to `https://<canonical-app-origin>/api/webhooks/paystack`.
2. Enable the `charge.success` and `charge.failed` events.
3. Confirm the production key belongs to the same Paystack account and currency configuration as the intended settlement account. The current fee flows validate `NGN`.
4. Confirm transaction initialization sends callback URLs on the canonical deployment origin; redirects to a different origin are rejected.
5. Apply `202612070001_platform_bill_purchases.sql`, `202612170005_public_bill_guest_compat.sql`, and `202612170006_repair_public_bill_purchase_schema.sql` before enabling utility purchases. The guest compatibility migration and repair migration make `created_by` nullable and ensure `payer_email` exists, which guest Paystack inserts require. Teacher, school-admin, and parent bill purchases require `VTU_PAYLOAD_ENCRYPTION_KEY` so provider instructions and delivered PINs/codes are encrypted at rest; Paystack checkout also requires the Paystack secret. Wallet purchases use the role's own or school wallet, require its PIN, and keep funds reserved when a provider outcome is uncertain.

## Email and OTP setup

1. Configure `GMAIL_USER` and `GMAIL_APP_PASSWORD` in the deployment secret store.
2. Confirm Gmail is configured for SMTP on port 465 with an app password.
3. General OTP, password-reset OTP, school-registration OTP, and wallet-security OTP use Nodemailer first. Wallet-security OTP falls back to FCM when email delivery fails.
4. OTP records are stored in PostgreSQL and cached locally for fast verification; codes expire after 10 minutes and are one-time use.

## Korapay dashboard setup

1. Set the payout webhook URL to `https://goodnews-app-mu.vercel.app/api/webhooks/korapay`.
2. Configure the payout webhook for `transfer.success` and `transfer.failed`.
3. Use the same `KORAPAY_SECRET_KEY` in the dashboard API configuration and deployment secret store. The webhook verifies `x-korapay-signature` with HMAC SHA256 over the JSON `data` object.
4. Apply `202612170001_korapay_payouts.sql` before enabling Korapay payouts.

## Supabase setup

1. Apply the SQL migrations in `supabase/migrations/`, including `202611080001_learn_ai_tokens.sql`, before enabling Learn AI purchases.
2. Keep Row Level Security enabled on the Learn AI token tables. Their service-role functions must remain unavailable to `anon` and `authenticated` roles.
3. If dashboard live refresh is required, enable Supabase Realtime for the tables consumed by the role-specific subscriptions and retain the polling fallback.
4. Apply `202611120002_secure_payment_receipts.sql` before enabling manual transfer receipts; receipt metadata is server-written and file uploads are scoped to the signed-in parent's linked student.
5. Apply `202611150001_assessment_targets_and_support_contacts.sql`, `202611150002_realtime_support_rls.sql`, `202611150003_atomic_fee_reminder_claims.sql`, `202611150004_parent_term_installments.sql`, and `202611150005_payment_realtime_rls.sql` before deploying the matching application code. Realtime policies grant authenticated SELECT only for the linked learner/parent, the learner's school administrators, or Super Admin.
6. Apply `202611160001_transaction_ledger_realtime.sql` before deploying realtime transaction history. Its SELECT policy scopes ledger events to the owning user/student or authorized school administrators.

## Manual and installment fee payments

- School `ADMIN` and primary school administrators can record in-person cash, bank transfer, POS, cheque, or other receipts. Each save creates a distinct successful payment ledger entry; do not combine or overwrite earlier partial receipts.
- Parent installment plans are scoped to a linked student and assigned term. The remaining active fee balance is split into 18 kobo-accurate installments, due dates are spread across the term, and Paystack's processing fee is added to each checkout.
- In-school receipts and successful full-balance Paystack payments are applied oldest-first to any existing installment plan, including partial installments, to avoid showing already-paid fees as still due.
- Applying migrations `202611150004` and `202611150005` is required before using installment plans or realtime payment refresh. The RLS migration replaces client read policies on `payment`, `payment_installment`, and `notification`; browser writes remain denied.
- Verify that the parent and student Supabase Auth UUIDs match the corresponding `user.id` values, that `student.termId` points at the intended active term, and that every linked student has an active fee structure before enabling the installment portal.
- Successful manual and Paystack payments create in-app notification rows and attempt FCM push to the student and linked parent. Confirm FCM credentials and device tokens in staging; delivery failures are logged separately and do not roll back a confirmed payment.
- Successful student fees, school registration charges, teacher salaries, and airtime/data requests are written to `transaction_ledger`; role dashboards refresh those entries from Supabase Realtime and offer CSV downloads.
- The pending/failed school-admin payment lock initializes Paystack Checkout directly and remains visible until the school payment status is confirmed as paid. The Paystack return modal obtains the school code from the verified school record.
- Wallet payout destinations are resolved with Paystack for account-name verification, while Korapay performs the actual payout. Account numbers are encrypted at rest. Changing an existing destination requires the wallet PIN and an emailed one-time code.
- Wallet transfers remain reserved while Korapay reports a pending/uncertain result. The payout reconciliation job verifies each pending Korapay transaction; failed payouts return the debit to the wallet.
- GitHub Actions invokes `/api/cron/korapay-transfers` every five minutes. Configure `CRON_SECRET` as a repository secret and `VERCEL_URL` as a repository variable; the job verifies provider status before changing a pending payout.
- A paid student-registration batch exposes a one-time credentials CSV to the batch creator's school administrators or a Super Admin. The CSV is generated from the batch's validated account list and `BULK_DEFAULT_PASSWORD`; the password is not written into the batch payload.

## Wallet funding fee reconciliation

- Wallet funding initializes Paystack with the requested wallet credit as the transaction amount. The deposit form shows a fee estimate and estimated total before redirect; Paystack's verified `fees` value is authoritative and may differ from the estimate.
- On verification and `charge.success`, require NGN and reconcile Paystack's charged kobo amount to the original wallet credit plus the returned fee. If `requested_amount` is present, it must also match the original credit.
- Credit only the original requested amount. Persist `paystack_fees`, `amount_charged`, and `amount_requested` on the wallet transaction so the exact charge is auditable.
- The fee shown before checkout is an estimate based on the current published local NGN pricing (1.5% + ₦100, with the ₦100 waived below ₦2,500 and a ₦2,000 cap). Checkout and verification must use Paystack's actual response rather than treating this estimate as a guaranteed fee.

| QA case | Scenario | Expected result |
| --- | --- | --- |
| 1 | Withdrawal below ₦1,000 | API returns 400. |
| 2 | Withdraw ₦1,000 with a ₦1,030 wallet balance | Wallet reaches ₦0; bank payout is ₦1,000 and fee is ₦30. |
| 3 | Duplicate withdrawal idempotency key | Second request returns 409 and only one Korapay payout is created. |
| 4 | Three incorrect PIN attempts | Withdrawal PIN locks for 15 minutes, response is 429, and security email is sent. |
| 5 | Wallet lock via email link | Wallet becomes locked and withdrawals return 403. |
| 6 | Concurrent withdrawals exceed balance | Row locking prevents overspending. |
| 7 | Zero balance withdrawal | UI disables submission and API rejects it. |
| 8 | Parent tries to withdraw | API returns 403, even with a valid PIN. |
| 9 | Cross-school wallet reference | API returns 403. |
| 10 | Invalid bank account resolution | API returns 400 and saves no bank or recipient data. |
| 11 | Withdrawal without verified bank | API returns 400 with a bank verification instruction. |
| 12 | Korapay payout succeeds | Wallet debit and transfer become successful; bank receives requested payout. |
| 13 | Korapay payout fails | Debit is reversed atomically and transfer becomes failed. |
| 14 | Transfer request times out | Transfer remains pending until reconciliation; no automatic refund or duplicate payout. |
| 15 | Tampered deposit callback | Wallet remains uncredited; Paystack verification is authoritative. |
| 16 | ₦5,000 requested, ₦175 fee, ₦5,175 charged | Verification accepts the total only when charged kobo equals requested kobo plus Paystack's fee (and `requested_amount`, when present, equals requested kobo); credit exactly ₦5,000. A mismatch receives no credit. |
| 16b | Deposit fee breakdown | Before checkout, show Wallet Credit, estimated Paystack Fee, and Total to Pay. After success, persist Paystack's verified fee, amount charged, and requested wallet credit; the wallet balance increases by only the requested credit. |
| 17 | Invalid Paystack webhook signature | Returns 403 and makes no state change. |
| 18 | Duplicate Paystack webhook | Event is deduplicated; wallet is credited at most once. |
| 19 | Bulk teacher registration | Accounts are created with `mustChangePassword=true` and welcome emails are sent. |
| 20 | Bulk student payment succeeds | All eligible accounts are created, linked to parents, and welcome messages are sent. |
| 21 | Bulk student payment fails | No accounts are created; batch is failed and admin wallet is untouched. |
| 22 | Duplicate email in bulk batch | Validation blocks payment and identifies the duplicate. |
| 23 | Invalid/unresolvable student parent | Validation blocks payment. |
| 24 | School Admin submits another school ID | API rejects with 403. |
| 25 | Super Admin omits school selection | API rejects with 400. |
| 26 | Enrollment total for five students | Checkout and verification both use ₦10,806.25. |
| 27 | Repeat bulk payment verification | No duplicate accounts are created. |
| 28 | Bulk creation has partial failures | Failed rows are reported and retry does not require another payment. |
| 29 | Temporary password login | `default123` works and login indicates a forced password change. |
| 30 | Authenticated request before forced change | All routes except change-password, logout, and current-user inspection return `PASSWORD_CHANGE_REQUIRED`. |
| 31 | New password policy | Rejects `default123` and passwords missing any required complexity rule. |
| 32 | Password change succeeds | Clears the forced-change flag, rotates the session token, and sends confirmation email. |
| 33 | Carousel advances with invalid fields | Save & Next is blocked and focuses/highlights the first invalid required field. |
| 34 | Reduced-motion preference | Carousel transition becomes a fade. |
| 35 | Deposit role restrictions | Parent, Teacher, and School Admin can initialize wallet funding; Student requests are rejected. Preserve the existing Super Admin personal wallet and its current access. |
| 36 | One-time student credentials CSV | Before payment, the download is unavailable; after verified payment, an authorized school administrator or Super Admin can download credentials once, and a second download is rejected. |

## CBT fee eligibility and reminders

- CBT access is gated at 75% of the active class/department fee schedule. Only payment rows for that student and school in `success`, `approved`, or `cleared` status count toward the threshold.
- Fee clearance is enforced by server actions as well as shown in the student CBT portal; hiding or disabling a client-side button is not the security control.
- Student and linked-parent push/in-app reminders are deduplicated to once per 24 hours when the parent dashboard or student CBT clearance is checked. Ensure FCM credentials and device subscriptions are configured for push delivery.
- Vercel runs `/api/cron/fee-reminders` daily at 08:00 UTC. Set a high-entropy `CRON_SECRET` in the deployment environment; the route rejects requests without its matching Bearer token. Configure the same secret in Vercel and verify the scheduled invocation and response counts after deployment.

## Release checks requiring external credentials

- Verify Paystack test-mode checkout end to end with a disposable test payment: initialization, redirect, callback, webhook, database status, and exactly-once fulfillment. Do not use a real card or create a live charge for routine checks.
- In the Paystack dashboard, confirm webhook delivery and successful signature verification after deployment. A successful bank-list API request only verifies credentials and connectivity; it does not prove settlement or webhook delivery.
- After applying Supabase migrations, check one Learn AI token checkout in test mode and confirm that duplicate callbacks/webhooks do not duplicate token lots.
- Confirm the running deployment has the expected server-only secrets and canonical URL; repository-local environment files are not a substitute for deployment configuration.
