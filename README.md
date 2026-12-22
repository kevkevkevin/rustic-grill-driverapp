# Rustic Dispatch

A responsive delivery workspace for Rustic Grill, built with Next.js, TypeScript, Tailwind CSS, and Supabase. The attached logo is preserved in `public/logo.png`. Brand colors: Rustic red `#a31c20`, charcoal, warm white, and herb green.

Testing app: https://rustic-grill-driverapp.vercel.app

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

After accepting a delivery, the driver taps **Share live location** and grants the browser location permission. The blue marker appears on the driver's map and on the admin/assigned branch manager's order-detail map. **Show driver** centers the map. Staff refresh the protected location endpoint every five seconds while the delivery map is visible. The map shows the last GPS update and accuracy, labels signals older than 30 seconds as stale, and hides expired signals after five minutes. GPS updates do not recalculate the pickup-to-customer route or claim a traffic-aware ETA.

Sharing is optional and applies only to the current active delivery. **Stop sharing location** clears the point; the database also removes it when the job closes, is released/reassigned, or the driver is suspended/disabled. Each start creates a new session generation, so late callbacks from a stopped or replaced session cannot recreate or overwrite its location. Only the latest point is stored; there is no GPS journey history. Exact GPS and session IDs never enter the public offer payload or Realtime publication. Row-level security limits reads to the assigned approved driver, admins, and the manager of the order's branch. Clients cannot write location rows directly; validated RPCs enforce ownership, active-job status, coordinate/time bounds, and a five-second write interval.

The driver must keep the web app open, with device location services enabled. Reloading requires tapping Share again. HTTPS is required on phones; localhost works for local development. Browser/OS background suspension, denied permission, loss of connectivity, and poor GPS accuracy affect tracking. Fresh stationary fixes are requested every 15 seconds rather than repeatedly presenting an old fix as live. Background tracking with the screen locked needs a separate native mobile implementation.

The `20261220121246_driver_live_location.sql` migration is applied to the connected Rustic sample project. SQL/RLS, RPC ownership, stop/restart races, permission-denial behavior, expiration, and lifecycle cleanup are covered by automated tests. Browser checks used an isolated in-memory demo with an explicitly labelled simulated GPS source to verify uploads, manager polling, marker movement, stale state, and Stop. These checks did not access a real device location or create connected delivery orders. Physical GPS behavior still needs testing on the actual driver phones over HTTPS.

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
