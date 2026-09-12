# Performance changes and rollout

## Changes

- Tablet state polls every 10 seconds after the previous response, with one request in flight. Hidden tabs stop polling; focus, visibility and online events refresh immediately. Transport errors back off to 60 seconds. Foreground periodic polling drops from about 20 to 6 calls/minute/tablet (70%); user actions can trigger extra refreshes.
- `tablet_operation(state)` delegates to a private STABLE function that reads one database snapshot without advisory locks, row locks or writes. Expiration is computed on reads. Order, service and payment mutations retain their existing locking, session nonce checks and idempotency rules.
- The state function reads a table/session once and aggregates food history and buffet covers together. Table labels are preserved.
- POS, kitchen and service requests share a refresh controller. Realtime bursts are coalesced, reads are serialized, and changes arriving during a read trigger one follow-up read. Healthy Realtime uses a 60-second recovery poll; disconnected Realtime uses a 10-second poll. Catalog recovery is 5 minutes connected / 1 minute disconnected. Hidden views do not poll.
- POS excludes paid/cancelled nested items at the database and omits repeated menu descriptions. It also listens to session changes. Catalog publications and the kitchen settings filter now match the data being read.
- The kitchen queue has a partial index on `submitted_at` for pending/cooking/ready items. Non-voided invoices have a partial date index.
- Sales reports use database aggregation instead of transferring every invoice and line item. The result contains totals, bounded date/hour buckets and six top items. The period uses the browser timezone as before, with an exclusive upper boundary. Switching periods cancels the previous request.
- The public guest menu uses one cached RPC instead of four REST queries. Its explicit public fields and active buffet assignments are aggregated in SQL, so PostgREST row caps cannot truncate menu assignments.
- The tablet clock updates in its own component. The parent updates at ordering deadlines and state refreshes; menu filtering is memoized.
- Uploads accept JPEG/PNG/WebP/AVIF up to 10 MiB, convert to WebP (PNG fallback) with a maximum 1280px edge and 512 KiB output. Unique filenames use a long cache lifetime. Menu images are lazy-loaded. The Storage migration limits new objects to 1 MiB and supported image types; existing images are untouched.

## Deployment order

1. Apply `supabase/migrations/202609100001_read_performance.sql` to the existing Supabase project before deploying the new web bundle. This adds the report/menu RPCs used by the bundle; deploying the web first would make menu/report requests fail. The existing tablet API signature remains compatible with old web bundles.
2. Deploy the web bundle.
3. Apply `supabase/migrations/202609100002_menu_image_limits.sql`. Older web bundles that upload original images larger than the bucket limit must be refreshed.

If using the Supabase CLI, record these through the normal migration workflow. If applying SQL manually, reconcile the migration history before a subsequent CLI push. No existing business rows are deleted or migrated to a second project.

## Verification

- `npm test`: database migrations run against disposable PGlite/PostgreSQL, including ordering, split checkout, revoked tokens, session turnover, duplicate sends, read-only state polling, and reports/catalogs beyond 1,000 rows.
- `npm run build`: production compilation and TypeScript.
- `npm run lint`: no errors; two pre-existing navigation warnings remain in the invite page and payment listener.
- `$env:PLAYWRIGHT_CHANNEL='msedge'; npm run test:e2e`: isolated local APIs exercise the guest UI, 10-second polling, hidden-tab pause, deadline transitions, image resize/type checks, POS edits, table token isolation and language reload. The installed Edge browser is used because the bundled Playwright Chromium is unavailable on this machine.

## Production rollout — 2026-09-12

- Applied `202609100001_read_performance` through the authenticated Supabase SQL Editor on **QRcode** (`zmmcgyvcyywpwmesjeta`). The transaction used a 5-second lock timeout and a 45-second statement timeout. Recorded the version/name in `supabase_migrations.schema_migrations`, equivalent to a manual migration-history repair (empty statements array; the SQL source remains in this repository).
- Verified both new indexes are valid. Existing business row counts remained unchanged: 62 orders, 37 order items, 47 invoices and 249 menu items.
- The public `get_guest_menu` HTTP endpoint returns 200 with 244 available dishes, 6 categories and 2 active buffet guest types.
- Deployed commit `d4fcad1` to Vercel production, then verified the production `/api/menu` endpoint returned HTTP 200.
- Applied `202609100002_menu_image_limits` after the web deployment and recorded it in migration history. The `menu-images` bucket now accepts JPEG, PNG, WebP and AVIF objects up to 1 MiB. Existing objects were not changed.

No production slow-query timings, lock waits or index scan rates have been measured. After rollout, compare request rates and `pg_stat_statements` during equivalent operating periods. Daily invoice history and the full active POS snapshot may still need pagination or incremental loading if the restaurant's transaction volume grows.
