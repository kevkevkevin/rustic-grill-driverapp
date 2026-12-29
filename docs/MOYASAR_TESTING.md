# Moyasar sandbox checkout

This release accepts **test keys only**. Cash on delivery remains available.

Configure these server environment variables in the existing Vercel project:

| Variable | Value |
| --- | --- |
| `MOYASAR_MODE` | `test` |
| `MOYASAR_PUBLISHABLE_KEY` | Rustic's `pk_test_…` key |
| `MOYASAR_SECRET_KEY` | Full test secret, not the secret key ID |
| `MOYASAR_WEBHOOK_SECRET` | A random token of at least 32 characters |
| `SUPABASE_SERVICE_ROLE_KEY` | Existing project's server key; never `NEXT_PUBLIC_` |

Apply the checked-in `moyasar_test_payments` migration before enabling checkout.
The card option stays unavailable until all required variables are configured.
Never commit secret values, put them in customer HTML, or use real cards.

Add a POST webhook in Moyasar for:

`https://rustic-grill-driverapp.vercel.app/api/payments/moyasar/webhook`

Use the same webhook secret and select `payment_paid`, `payment_captured`,
`payment_failed`, and `payment_refunded`. Complete Moyasar's webhook verification.

## What a successful payment does

1. A signed-in customer chooses a saved address and card payment in their cart.
2. The server computes prices from the current catalog and saves an immutable checkout.
3. Moyasar Form collects card information directly. Our endpoints receive only the provider payment ID.
4. The callback or authenticated webhook fetches the payment from Moyasar and verifies `live=false`, SAR currency, exact amount, checkout metadata and timestamps.
5. A service-only database function creates one prepaid `TEST-RG-…` order. Replayed callbacks/webhooks return that same order.
6. The branch reviews and publishes it, and the driver follows the normal pickup and delivery steps.

Test orders show warnings in the receipt, branch views, driver app and push notifications.
They collect no cash, create no driver earnings/wallet credits, and are excluded from
financial totals and financial CSV exports. Staff should not prepare real food.
Declined or unverified payments create no branch order, and the customer's cart remains saved.
An interrupted payment can be resumed from the customer account.

Use the [official Moyasar test cards](https://docs.moyasar.com/guides/card-payments/test-cards)
to check success, decline and 3D Secure. After a successful test, verify the labeled
order reaches the correct branch, appears once after repeated confirmation, and
leaves the driver's real wallet unchanged after completion.

Live card payments are intentionally disabled. A future live rollout needs separate
approval and handling for refunds, reconciliation and production credentials.
