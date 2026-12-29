# Published testing app

URL: https://rustic-grill-driverapp.vercel.app

Published on 21 December 2026 using the existing Vercel account and GitHub repository. The customer storefront and menu are public; customer and staff records require Supabase authentication and database policies.

- Vercel project: `kevins-projects-1524bd04/rustic-grill-driverapp`
- Production branch: `main` in `kevkevkevin/rustic-grill-driverapp`
- Initial successful deployment: `7uNsqeacxF4wRssriRVe9Ax6ysZB`, built from `d573b4712bff281529885a111314417bed77391f`
- Framework: Next.js 16.5.1, default build from the repository root
- Supabase: existing user-approved project `jofsmhgatpllljncnnuq`

## Vercel Production configuration

The existing settings were imported through Vercel's environment-file upload after explicit user approval, without printing private values. All seven entries are restricted to Production:

- Public Config: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. These two values are intentionally available to the browser; database policies enforce access.
- Secret: `GEOAPIFY_API_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `PUSH_DISPATCH_TOKEN`, `PUSH_VAPID_SUBJECT`.

The VAPID subject is the public Vercel app URL. Existing VAPID keys and the dispatcher token were preserved; its verifier is already in Supabase. Sample passwords and the Supabase service-role key were not imported. Never add private values to source, build output, or logs. Production environment changes require a new deployment. Preview and Development do not inherit these Production entries.

Verified on the Vercel URL: Ready production deployment, driver sign-in and connected workspace, anonymous API rejection, manifest and service worker responses, and authenticated `/api/push` returning `enabled: true` with the public push key. The Account screen's Enable phone notifications button is available, and its browser check reported no console errors. The existing 37 tests and TypeScript check passed before publication; Vercel also completed its production build and TypeScript validation.

## Phone testing on Vercel

Open the Vercel URL on the phone and sign in with an existing sample account. On iPhone/iPad, add the site to the Home Screen, launch that icon, and sign in there. Open Account, tap Enable phone notifications, allow the system prompt, and tap Send test. Delivery and sound on a physical phone still need this on-device check. Phone notification, silent, and Focus settings control alert presentation. SMS remains unconfigured.

## Customer storefront update

The customer storefront always uses `/`, even when a staff member is signed in. Staff login uses `/login` and opens `/admin`, `/manager`, or `/driver` according to the authenticated account. `/staff` remains compatible with saved links and staff notification clicks, routing to the account's own dashboard. Signed-out dashboard visits use the shared login page. Home Screen icons using the root manifest open the customer website; staff can use the Staff login link to reach their workspace. The service worker still avoids caching private pages or API responses.

Both customer migrations are installed in the approved Supabase project: `20261228085719_customer_storefront.sql` and `20261229074204_consolidate_menu_read_policies.sql`. Read-only checks confirmed 62 menu items, 11 categories, two closed cities with null delivery fees, all 17 existing orders preserved, RLS on every new table, blocked direct menu writes, private customer/order links, authenticated-only checkout, zero exposed SECURITY DEFINER functions, and the admin photo-upload policy. Advisor Center's three overlapping menu policy warnings were resolved; the existing disabled leaked-password-protection warning and informational notices remain.

Before accepting customer orders, sign in as admin, open Menu, set the delivery fee for each city, and enable checkout for that city. Fees have deliberately not been invented or enabled during deployment. Customer orders are cash on delivery and enter the existing manager confirmation queue, with receipt snapshots and food options available to the kitchen and assigned driver.

Before public customer registration, configure a verification email sender in Supabase Authentication → Email / SMTP. Custom SMTP is currently off; the built-in sender is restricted and is unsuitable for public customer signup. Email confirmation remains enabled. Site URL and the confirmation redirect are configured for `https://rustic-grill-driverapp.vercel.app/`. No new email provider or paid service has been configured. Existing staff sign-ins are unaffected.

Verification includes 45 automated checks, TypeScript and production build, a complete fictional local delivery, customer-only tracking checks, mobile English/Arabic layouts and preservation of the original ZIP's stylesheet and 116 photo files. The isolated PostgreSQL storefront test passed again after policy consolidation. No fictional production orders were created during this update.

## Customer saved places and order alerts

The customer address form includes Home/Work/Hangout/Other presets, custom labels, add/edit controls, optional one-time device location, and reverse lookup from the selected map pin. Automatic lookup preserves typed address changes and never moves the entrance pin; building and floor instructions remain separate. Customer browser notifications use the existing VAPID credentials and dispatcher, with separate customer/staff preferences per browser subscription. Notification clicks open the correct customer order or staff dashboard.

Migration `20261229082158_customer_order_notifications.sql` is installed in the approved project. Read-only checks confirmed all 17 existing orders and three staff notification devices were preserved, RLS and device-key privacy remain enforced, anonymous subscription/test calls and direct device writes are denied, and no public SECURITY DEFINER functions exist. It adds customer-only recipient checks and opt-in flags and retains server-secret authorization for dispatch. It does not disable email confirmation. No SMS, WhatsApp or paid notification provider has been enabled. All 47 tests and the production build passed, and the local phone layout, Home/Work/Hangout saves, address lookup and preservation of typed instructions were verified. Actual notification delivery and sound require a phone check.

## Branch acceptance, rejection and sound alerts

Online checkout creates a branch order automatically and queues a new-order push for that branch's managers and admins. New online orders have separate Accept order and Reject order actions. Acceptance notifies the customer while keeping the order unpublished; Publish to drivers then releases the offer and alerts eligible drivers. Unpublished accepted orders remain in Accepted. Rejection requires a message, preserves it under the existing private-details RLS, and shows it only in the owning customer's receipt and push notification. Rejected receipts make clear that no cash payment is due.

Tap Enable order sound on the branch screen to activate three short electronic beeps that repeat every 15 seconds while an online order awaits review. Test sound and Mute are available. A reopened browser may require Resume order sound. The branch screen must remain open for repeating audio; background phone alerts use the existing push setup and device sound settings.

Migration `20261229090224_branch_order_review.sql` is installed in the approved project. Verification confirmed all 18 existing orders and three notification devices were preserved, anonymous review RPC access and direct message updates are denied, RLS remains enabled, acceptance is required before publication and no public SECURITY DEFINER functions exist. All 48 tests and the production build passed. Local browser checks covered manager acceptance, separate publication, required rejection text, the customer receipt/deep link, phone layout and sound enable/mute controls. No live orders were accepted, rejected or published for testing. Auth email confirmation settings were not changed.

## Driver pickup sequence update

The driver UI now uses compact expandable offers and a six-step delivery journey. Driver arrival requires an explicit branch-manager confirmation; food collection and departure are separate driver actions. The manager has a Confirm arrivals filter and an arrival confirmation card above the order map.

Migration `20261222144421_driver_pickup_sequence.sql` was applied through the signed-in dashboard to the existing Rustic project. Verification confirmed both timestamps, authenticated-only RPC execution, no anonymous execution or direct order updates, no exposed SECURITY DEFINER functions, and preservation of all 17 existing orders. Advisor Center showed the existing disabled leaked-password-protection warning and informational private-table/index findings; no arrival/collection function findings were listed. The 38 automated checks passed, and a fictional local browser delivery was exercised through acceptance, manager confirmation, kitchen readiness, collection, departure, cash confirmation, completion, and one earnings credit. No fictional live orders were created.

## Online driver location update

Drivers now see a location explanation when they tap Go online. A valid GPS fix starts online availability and location sharing together. Admins and assigned branch managers view the latest positions on Drivers → Online driver locations, and the same feed is used for active delivery maps. Offline, suspended and disabled drivers disappear; old session callbacks cannot revive a stopped point or stop a replacement session. Last-seen labels begin after 30 seconds and points expire from reads after five minutes.

Migration `20261223091057_online_driver_location.sql` was applied to the approved Rustic project. Read-only verification confirmed RLS, authenticated-only RPC execution, hidden session IDs, blocked direct writes, no public SECURITY DEFINER functions, zero fabricated live GPS rows, and all 17 existing orders preserved. Advisor Center listed the same existing Auth warning and private-table/index notices, with no online-location findings. All 42 local tests and the production build passed. Local browser checks confirmed the Go online prompt, phone layout, manager map, fictional driver marker and stale label without accessing device GPS or changing live deliveries. Physical phone GPS and background suspension still require device testing.

## Earlier Sites / Cloudflare copy

The configuration below describes the earlier copy. Its push settings remain incomplete; use the Vercel URL above for notification testing. Vercel settings were not copied to this Site.

URL: https://rustic-grill-dispatch.kevnisay.chatgpt.site

Published on 21 December 2026 through Sites / Cloudflare. The login page is public by the user's request. Application records remain protected by Supabase authentication and database policies.

- Site ID: `appgprj_6b28d419ae0081919bf6737e5f66dade`
- Saved version: `appgprj_6b28d419ae0081919bf6737e5f66dade~appgver_cf9da428b2008191a6d0ab36334748d9`
- Successful deployment: `appgdep_6b28d94f27d081919b6a5c61ff772836`
- Source commit: `2209ea7c18c510c69b6b8b4653725850a69774f5`
- Hosting checkout: `.publish/rustic-grill` (separate Git checkout; original Next.js app remains at the repository root)
- GitHub source: `main` contains the Next.js app; `sites-deployment` preserves the published Vinext / Cloudflare configuration and matching application source.
- Supabase: existing user-approved `jofsmhgatpllljncnnuq` project

The hosting checkout adapts the application with Vinext 1.4.9, Vite 8.4.4, and Cloudflare's Vite plugin 1.72.3. Preserve its Sites build integration. Build uses Node 24. Public Supabase build values are in ignored `.env.production.local`; private credentials are absent from its source and browser output. Keep the hosting checkout for future edits; do not recopy its Git metadata or replace the Site ID.

Verified: production build, all 37 existing tests, root TypeScript check, hosting compatibility scan, manager login through the Worker preview, public HTTPS login page and app manifest, service worker, anonymous API rejection, and authenticated production workspace returning live manager data. Dependency installation reported zero known vulnerabilities.

### Phone push configuration on the earlier Site remains pending

At publication the authenticated production `/api/push` configuration reports `enabled: false`.

Production has the public Supabase configuration, Geoapify key, and `PUSH_VAPID_SUBJECT` set to the app URL, all stored as private hosting settings. The following existing local values still need to be transferred to hosting secret settings:

- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `PUSH_DISPATCH_TOKEN`

Preserve the existing values from ignored `.env.local`; the dispatch token's verifier is already in Supabase. Do not rotate them or copy private values into source, deployment archives, browser bundles, or logs. These three settings still need to be configured through a secure transfer route before phone push can be tested.

After setting those three values using the native hosting environment tool, redeploy the same saved version to pick up the new environment revision; no application source rebuild is needed for runtime secrets. Verify authenticated `/api/push` returns `enabled: true`. Actual delivery must then be tested by opting in on the user's phone. On iPhone, add the app to the Home Screen and launch it there before enabling notifications in Account. SMS remains unconfigured.
