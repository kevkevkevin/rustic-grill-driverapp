# Published testing app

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

## Phone push configuration remains pending

At publication the authenticated production `/api/push` configuration reports `enabled: false`.

Production has the public Supabase configuration, Geoapify key, and `PUSH_VAPID_SUBJECT` set to the app URL, all stored as private hosting settings. The following existing local values still need to be transferred to hosting secret settings:

- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `PUSH_DISPATCH_TOKEN`

Preserve the existing values from ignored `.env.local`; the dispatch token's verifier is already in Supabase. Do not rotate them or copy private values into source, deployment archives, browser bundles, or logs. These three settings still need to be configured through a secure transfer route before phone push can be tested.

After setting those three values using the native hosting environment tool, redeploy the same saved version to pick up the new environment revision; no application source rebuild is needed for runtime secrets. Verify authenticated `/api/push` returns `enabled: true`. Actual delivery must then be tested by opting in on the user's phone. On iPhone, add the app to the Home Screen and launch it there before enabling notifications in Account. SMS remains unconfigured.
