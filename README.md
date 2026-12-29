# Rustic Grill

A customer ordering site and delivery workspace for Rustic Grill, built with Next.js, TypeScript, Tailwind CSS, and Supabase. The attached logo is preserved in `public/logo.png`. Brand colors: Rustic red `#a31c20`, charcoal, warm white, and herb green.

Testing app: https://rustic-grill-driverapp.vercel.app

## Customer ordering and menu management

`/` always opens the public customer storefront, including for signed-in staff. Its Staff login link opens `/login`, the shared sign-in for admins, managers and drivers. The authenticated account determines the dashboard: `/admin`, `/manager`, or `/driver`. Opening a different role's URL routes to the signed-in account's own dashboard; changing the URL never grants a role. `/staff` remains a compatible entry for saved links and phone notifications. Customer accounts without staff access see a clear explanation and a link back to the customer site.

The customer menu preserves the supplied final ZIP's stylesheet, fonts, layout and 116 photos. Its isolated menu frame uses the shared database catalog. First visits choose Madinah or Makkah and a delivery address with a map pin. Customers can create email/password accounts, save profiles and addresses, customize dishes, order with cash on delivery, and view receipts and preparation/delivery progress. After pickup, the customer's own active delivery shows the driver's recent location and the restaurant-to-address road route. Location expires and disappears after completion; the customer cannot access the fleet map.

Saved places have Home, Work, Hangout and Other shortcuts plus an editable label. Customers can add another place or edit an existing one. Use my current location requests a one-time GPS fix after a tap; map selection works without permission. Dropping a pin looks up the street and district after a short delay. Typed address edits are preserved unless the customer chooses Fill address from pin, and late lookup results cannot replace a newer pin or subsequent edits. Building/floor/instructions remain separate and editable. Reverse lookup never moves the chosen entrance pin.

Customers can opt into browser order notifications from Account or My orders after saving a profile. Confirmation, food ready, collection, departure, delivery and cancellation alerts open the customer's own order view. Staff and customer alert preferences are independent on the same browser; signing out revokes both for that device. Notifications request browser permission only after an explicit tap. iPhone/iPad requires a supported Home Screen app. Delivery and sound still depend on the phone and OS settings. The existing free browser-push infrastructure is used; no SMS or WhatsApp service is configured.

Migration `20261229082158_customer_order_notifications.sql` extends the existing queue to customer Auth identities while preserving staff subscriptions. Only the order owner is eligible, private device keys remain unreadable, opt-outs suppress pending delivery, and queue claiming still requires the server dispatcher secret. The migration does not change Auth email confirmation settings.

Admin → Menu controls category and item details, photos, prices, archive/restore, and separate city visibility and availability. Archiving preserves earlier receipts. Admins must set a delivery fee and explicitly open checkout for each city; both cities initially have no fee and checkout closed. Menu prices and delivery fees use integer halalas internally. Checkout recalculates totals in PostgreSQL, rejects changed prices, and uses an idempotency key. Online checkout automatically creates the order in the assigned branch's New online queue with its food options and address. The manager chooses Accept order, then Publish to drivers as a separate action. Accepted orders remain in the Accepted queue until publication. Reject order requires a customer-facing message, which appears on the customer's receipt and in their opted-in push alert. No cash payment is due for a rejected order.

Branch screens include Enable order sound, Test sound and Mute. Tap Enable (or Resume after reopening) to unlock browser audio. Three short electronic beeps repeat every 15 seconds while online orders are awaiting review, and stop when the pending orders have been accepted or rejected. Keep the branch screen open for repeating audio. Existing phone-push subscriptions also receive branch-scoped new-order alerts; phone sound still depends on OS settings. Driver offers and alerts are sent only after publication. Migration `20261229090224_branch_order_review.sql` enforces branch review, required rejection messages and acceptance before publication.

Apply `20261228085719_customer_storefront.sql` and `20261229074204_consolidate_menu_read_policies.sql` when provisioning another database. The connected project has both migrations installed, 62 catalog items and 11 categories, with all 17 existing orders preserved. Menu photos uploaded by admins use the public `menu-images` bucket; uploads require an active admin and a valid JPEG/PNG/WebP file up to 5 MB. Customer account/order links remain in a private table with direct client access denied.

Public customer verification emails need a custom SMTP sender configured in Supabase Authentication. The connected project's email confirmation remains enabled and its custom SMTP is currently off, so public account verification is pending that setup. Its Site URL and allowed confirmation redirect point to the Vercel production URL. No paid email service, SMS, or card payment service has been enabled.

The 48 automated checks and production build passed for this integration. The customer-to-manager-to-driver workflow was exercised with fictional local data, including separate acceptance/publication, rejection messages, cash completion and one earnings credit. No fictional live customer orders were created. Database advisors show no new menu policy warnings after consolidation; the existing Auth warning and informational private-table/unused-index notices remain.

The `main` branch contains the Next.js application deployed on Vercel. Phone push is configured in Vercel Production; enable it per device in Account and use Send test to check delivery. The [`sites-deployment` branch](https://github.com/kevkevkevin/rustic-grill-driverapp/tree/sites-deployment) preserves the earlier Cloudflare / Sites build. See [DEPLOYMENT.md](DEPLOYMENT.md) for deployment details and phone testing steps. Private environment values are excluded from both branches; copy `.env.example` to `.env.local` and supply your own settings to connect a local checkout.

## Branches and role navigation

- Madinah pickup: `24.48851729676658, 39.5838065382131`.
- Makkah pickup: `21.35951433484116, 39.8759662541971`.

The branch-location migration updates the existing branch records and preserves their IDs, account assignments, and delivery history. Branch pins are stored in Supabase and used by pickup directions. Saudi time remains `Asia/Riyadh`, which is also the timezone for Madinah and Makkah.

Admins have Home, Orders, Drivers, Branches, and Reports, with a direct “Needs approval” filter. Managers start in Orders and have three main destinations: Orders, Drivers, and Reports. Account settings and activity are in the profile menu. On phones, staff have a bottom navigation bar.

Drivers have a dedicated interface with Deliveries, Earnings, and Account. Their current job stays visible across midnight and while offline; each delivery stage shows one next action. Pickup directions use the saved branch pin, customer directions appear after acceptance, and cash deliveries require collection confirmation before completion. Driver history shows references and earnings without private customer details.

Available driver offers now start as compact accordion cards; expand an offer to review its map and accept it. The active delivery shows a six-step journey: accepted, restaurant arrival, food preparation, food collected, on the way, and delivered. The driver reports arrival, the branch manager confirms it from Orders → Confirm arrivals, and the driver then confirms food collection once the kitchen is ready. Start delivery is a separate action. Arrival confirmation and collection are enforced by the database, and collected orders cannot be released or cancelled through the pre-pickup controls. Completion shows the recorded delivery earnings.

Apply `20261222144421_driver_pickup_sequence.sql` before deploying this UI to another database. It adds two nullable timestamps and protected RPCs while preserving existing statuses, order history, assignments, and accounting. Orders already out for delivery can still be completed. The migration was applied to the connected Rustic project; its 17 existing orders were preserved. The new flow was tested in the local fictional demo and PostgreSQL tests, without creating test orders in the live database.

## Connected sample workspace

The local `.env.local` is configured for the user-approved `rustic-grill` project (`jofsmhgatpllljncnnuq`). Its main branch is labeled Production by Supabase and is being used as the empty sample workspace approved for this app. The schema and branch seed have been applied. The five sample accounts below are provisioned; the requested shared password is stored only in the ignored local environment file. `driver.03` is deliberately pending approval.

`npm run verify:accounts` checks all five sign-ins and roles. Live integration verification has also passed against this project, including both concurrent claim scenarios and private-customer API access. The fictional integration deliveries remain in the delivery history.

The earlier database advisor review reported no security errors and no performance errors or warnings. The existing Auth warning for disabled leaked-password protection remains; its settings were not changed. Health Advisor was not available for this project. A new dashboard advisor run was not completed for the tracking update; its RLS, column grants, write restrictions and publication exclusion were verified directly with SQL and automated tests. The temporary provisioning credential was removed from `.env.local` after account creation; the running app uses the publishable key and each signed-in user's token.

## Run locally

Use **Node.js 22.12 or newer** (Node 24 recommended).

```powershell
npm ci
npm run dev
```

Open http://127.0.0.1:3000. Without Supabase environment variables, the app starts in a clearly labeled fictional demo. Use the top-right profile menu to explore admin, manager, and two driver accounts. Separate browser tabs can use different demo roles; the shared server state refreshes every seven seconds and on focus/reconnect. The demo resets when the server restarts and is not suitable for real customer records.

## Included

- Dashboard, branch filters, searchable order lists, payment filters, and recent activity.
- Manual order entry, drafts, publication and repeat broadcasts.
- Admin driver approval, rejection and suspension; manager access limited to assigned branches.
- Driver availability, private offers, exclusive acceptance, per-driver declines, release before pickup, arrival, pickup and completion.
- Kitchen preparation independent from delivery status. Pickup requires kitchen readiness.
- Manager status changes require an audit reason. Problems after pickup stay assigned for manager escalation.
- Full cash collection confirmation, frozen delivery earnings, and idempotent completion credits.
- Personal delivery history, completed-order summaries and CSV export; SAR and Asia/Riyadh reporting.
- Supabase Auth sign-in, authenticated API requests, RLS-protected reads, transaction RPCs, Realtime refresh and polling/reconnect fallback.

## Connect Supabase

Use a development project first. No hosted project is created or modified by this repository automatically.

1. Install Docker Desktop for a local Supabase stack. The Supabase CLI is pinned in dev dependencies; `supabase/config.jsonc` was generated by that CLI.
2. Run `npx supabase start`, then `npx supabase db reset` to apply the migration and fictional branch seed. For a hosted development project, apply the migration SQL and then `supabase/seed.sql` using its SQL editor, or follow the installed CLI's `--help` for remote migration commands.
3. Copy `.env.example` to `.env.local`. Set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` from the project. Set `SUPABASE_SERVICE_ROLE_KEY` and `DEMO_USER_PASSWORD` of at least 8 characters for the sample-account seed script. Never put a service-role key in a `NEXT_PUBLIC_` variable.
4. Run `npm run seed:users`. It creates the following fictional Auth accounts, profiles, and branch assignments. It preserves existing passwords and driver status when rerun. To explicitly apply the configured password to existing sample accounts too, use `npm run seed:users -- --reset-passwords`. This provisioning tool is restricted to the listed sample email addresses.

| Email                    | Role                           |
| ------------------------ | ------------------------------ |
| admin@rustic.example     | Admin, all branches            |
| manager@rustic.example   | Manager, Madinah only          |
| driver.01@rustic.example | Approved driver, both branches |
| driver.02@rustic.example | Approved driver, both branches |
| driver.03@rustic.example | Driver awaiting admin approval |

5. Restart the app. The role switcher is removed in live mode. Sign in as manager and each driver using separate browser profiles or isolated browser sessions, since Supabase Auth shares its session across tabs in one browser profile.
6. Have both approved drivers go online. Create and publish an order as manager, accept it as one driver, mark the kitchen ready, confirm pickup, and complete delivery. The other driver must lose the offer and cannot read private customer details through the API.

The demo's role header is ignored when Supabase is configured. Live requests validate the access token with Supabase Auth and use the caller's token for every database operation. The service-role key is used only by the manual seed script.

## Delivery maps

Order entry supports a written full address and a map pin placed by tapping, dragging the marker, or panning with the keyboard and choosing **Place pin at map center**. Publishing a new order through the form requires a pin. Address search returns selectable matches; **Fill address from pin** fills the written address without moving the chosen entrance pin.

Set `GEOAPIFY_API_KEY` in the ignored `.env.local` and restart the server to enable address search, reverse lookup and driving routes. Create the key at [Geoapify Projects](https://myprojects.geoapify.com/). Keep it server-only, with quota limits suitable for your account. The app requests Saudi address results, uses the selected branch as a proximity bias, draws the returned road geometry, and shows estimated distance and driving time. These estimates exclude kitchen preparation and live traffic. The key is configured locally. Live address search, reverse lookup without moving the selected pin, and road geometry have been verified. Driver route previews for Madinah and Makkah and the exact-route unlock after acceptance were checked in an isolated in-memory demo; no connected dispatch orders were created during these map checks.

Drivers see a shaded approximate area before accepting. The `20261220114132_delivery_area_preview.sql` migration derives a fixed 0.02-degree grid cell center from private coordinates and maintains it with a private trigger. It is applied to the connected Rustic sample project. Exact coordinates remain under the existing private-details RLS; only branch staff and the assigned approved driver during an active delivery can read them. The route API resolves destinations through the caller's protected snapshot. An unclaimed offer can request a route only to the area center. After acceptance the map and navigation link use the exact saved pin.

Without a Geoapify key or during an outage, maps and pin selection remain usable; the app reports that the road preview is unavailable and retains Google Maps directions. It never draws a straight line as a substitute for a road route. Legacy orders without saved pins show a clear missing-pin message. The driver can still navigate using the written address.

Tiles use Leaflet and OpenStreetMap with visible attribution and ordinary browser caching. Respect the [OpenStreetMap tile policy](https://operations.osmfoundation.org/policies/tiles/): no offline downloads or prefetching; the public service has no availability guarantee. `NEXT_PUBLIC_MAP_TILE_URL` can select a compatible raster provider; update attribution in `delivery-map.tsx` for any additional provider requirements. For deployment at scale, use a supported tile service and a shared rate limiter. Map API calls require an active account, have a per-process per-user limit of 30/minute, and use a bounded 15-minute server memory cache. Customer names and phone numbers are never sent to Geoapify. Address search sends only the entered address; routing sends only the relevant coordinates.

## Live driver location

Tapping **Go online** opens a location explanation. The driver turns on device location and chooses **Enable location & go online**; a valid GPS fix is required before the database marks them online. Denied permission, unavailable GPS and timeouts leave them offline with instructions to retry. An already-online driver is prompted to resume sharing after reloading.

Admins and branch managers open **Drivers → Online driver locations** to see drivers before and during deliveries. A driver is visible only to their own account, admins and managers of their assigned branches. The same feed appears on active delivery maps, without a second GPS watcher or another opt-in after acceptance. Staff poll every five seconds. Points show GPS age and accuracy, become last-seen markers after 30 seconds, and disappear after five minutes without an update. GPS updates do not recalculate road routes or claim a traffic-aware ETA.

**Go offline** and **Go offline & stop sharing** remove the point while preserving any assigned delivery. Suspension or account disabling also removes it. Session generations prevent late updates or an old tab’s Stop action from affecting a replacement session. Only the latest point is stored; there is no GPS journey history. Session IDs are excluded from reads, and locations never enter public offers or Realtime publications. Clients cannot write rows directly; RPCs validate ownership, approval, coordinate/time bounds and a five-second update interval.

Keep the app open with device location enabled. HTTPS is required on phones; localhost supports development. Fresh stationary fixes are requested every 15 seconds. Browser/OS suspension, denied permission, connectivity and GPS accuracy affect updates; native background tracking with the screen locked is separate work. The `20261223091057_online_driver_location.sql` migration extends the earlier delivery-only tracking. Automated checks cover RLS, anonymous access, fix validation, session races, offline cleanup and delivery-map integration. Browser checks use local fictional coordinates; actual phone GPS still needs device testing.

## Database guarantees

`supabase/migrations/20261214090256_dispatch_foundation.sql` separates offer summaries from customer names, phone numbers, exact destinations, instructions, food totals, cash collected, and external references. Private information is never included in the Realtime publication. RLS removes driver access to private rows once a job closes or their approval is suspended.

`accept_order` takes the authenticated driver identity, locks the driver before the order, validates availability and branch eligibility, freezes the accepted rate, and inserts the assignment and audit event in one transaction. Partial unique indexes prevent multiple active assignments per order or per driver. A repeat request from the winning driver is safe.

Delivery completion ends the active assignment and releases the driver without forcing them online. Earnings are unique per order; wallet credits are unique per earning. Manager corrections are audited. All application tables enable RLS; clients have SELECT access only, with writes through narrowly granted, validated RPCs. Privileged implementations live in the unexposed `private` schema behind invoker wrappers.

The seed uses an **illustrative 80% driver share of the delivery fee**. The rate is quoted when an order is created and copied into the accepted assignment; rate edits apply to newly created offers. Confirm the business commission and cash-remittance policy before production use. Drivers do not automatically deduct earnings from collected cash. Pickup directions open the saved Madinah and Makkah branch pins in Google Maps.

## Phone notifications and cost

**Account → Phone notifications → Enable phone notifications** opts in the current device. Permission is requested only after that tap. **Send test** targets that same device; **Turn off** disables it. Signing out removes the current device's subscription where possible and revokes the browser subscription. Staff use **My account** in the profile menu; drivers use the bottom **Account** tab.

This uses standards-based Web Push through the browser vendor, with the maintained `web-push` library and VAPID keys. No paid messaging account, SMS gateway or SMS sender is configured. There is no per-message notification-provider fee; the existing application hosting, network and Supabase quotas still apply. No plan upgrades or paid notification services were added. SMS is intentionally omitted because production gateways charge per message/segment; see [Saudi SMS pricing](https://www.twilio.com/en-us/sms/pricing/sa).

Phones need the published **HTTPS** app URL and internet access. On iPhone/iPad (16.4+), open the app in Safari, choose **Share → Add to Home Screen**, launch it from that icon, sign in, then enable notifications under Account. On supported Android browsers, enable notifications in the app and allow the browser permission. OS notification settings, Focus modes, battery restrictions, and push-service availability may delay or suppress alerts. Push is not a guaranteed alarm. See [Apple's Web Push requirements](https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers).

Approved, online, available drivers receive eligible new offers for their branches. An assigned driver gets a pickup-ready alert. Admins and managers of the order's branch receive delivery-status updates; driver approval changes can send a generic account update. Recipient eligibility is checked again when queued work is claimed, so taken, declined or expired offers are skipped. GPS updates produce no notifications. Lock-screen messages contain no customer names, phone numbers, addresses, notes, payment amounts or location coordinates. Tapping an alert focuses an existing app window without reloading its active GPS session, or opens the app; details remain protected by sign-in and RLS.

`20261220143816_phone_push_notifications.sql` is applied to the connected Rustic project, with the dispatcher token verifier initialized. Subscription rows have RLS for the current user; their encryption fields cannot be read through client grants. Clients cannot add subscriptions for another account or manually queue arbitrary messages. Queue claims and acknowledgements require an additional server-only dispatcher token. Push requests are limited to known HTTPS browser-vendor endpoints. Expired subscriptions are removed on 404/410; temporary failures retry up to three times with leases that prevent duplicate claims and stale acknowledgements. Offers expire after two minutes and other alerts after five minutes. The service worker handles notifications only; it does not cache customer pages or API responses for offline use.

Order actions enqueue alerts transactionally after dispatch audits. The Next.js server sends them after the API response, independently of whether the receiving phone has the app open. Temporary failures retry within that work, with remaining queued work retried by later authenticated workspace activity at a throttled rate. `after()` is best-effort and bounded by the hosting platform; if the server stops or the platform cancels work, the queue remains until its expiry for a later request. No always-on external worker, cron subscription, or paid delivery guarantee was introduced.

Preserve `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `PUSH_DISPATCH_TOKEN` and `PUSH_VAPID_SUBJECT` from the ignored local environment when deploying. Private values must remain server-only. The public key is returned by the protected push configuration API. Set the VAPID subject to a real public app/contact URL or `mailto:` support address on publication; the current subject uses this workspace's public Supabase backend URL. Rotating VAPID keys requires devices to subscribe again; rotating the dispatcher token requires updating its verifier in `private.push_settings`. No Firebase account is required.

Automated checks cover database ownership, branch and driver eligibility, private subscription fields, dispatch authorization, retry leases, dead endpoints, safe notification content, and service-worker clicks. Connected API checks verified configuration, subscription privacy, and the manifest/worker without registering devices or sending alerts. No real phone delivery is claimed before publication. After deploying to HTTPS, enable notifications on an actual driver phone and use **Send test** while the app is in the background, then check a disposable delivery workflow.

## Verification

```powershell
npm run typecheck
npm test
npm run build
```

The automated suite runs the actual migration in an isolated PGlite PostgreSQL engine with Auth identity/role stubs and exercises RLS, unique indexes, exclusive acceptance, customer amount privacy, branch restrictions, suspended drivers, manager pickup, offline assignment retention, prepaid/cash completion, frozen rates, and duplicate credit prevention. Demo tests exercise concurrent JavaScript claims. PGlite serializes queries, so it does not prove independent PostgreSQL connection lock behavior under a simultaneous race.

For true concurrent HTTP races against your disposable Supabase development project, seed accounts and run:

```powershell
$env:RUSTIC_TEST_PROJECT = 'development'
node --env-file=.env.local node_modules/tsx/dist/cli.mjs scripts/verify-live.ts
```

This opt-in test creates fictional orders, verifies both race scenarios and API privacy, and cancels unfinished pre-pickup test orders. It retains completed test history. Run against a fresh development project with no active deliveries on the seeded drivers. Run Supabase security/performance advisors against that configured project before deployment.

## Next milestones

Cash settlements, payouts and full financial reconciliation; admin account-provisioning UI; driver self-registration/document review; cancellation after pickup; native background GPS and traffic-aware navigation; proof uploads; English/Arabic layouts; richer offline PWA features; and native/device testing are separate follow-up work. Phone push and Home Screen metadata are implemented; real-phone delivery still needs verification after HTTPS publication. No native background GPS is claimed.

WEEVI remains disconnected. The optional external reference is manual text only. There are no import webhooks, external credentials, or automatic order syncing.
