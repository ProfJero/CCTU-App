# CCTU SRC App

The Students' Representative Council app for **Cape Coast Technical University**: news, community (social hub, lost & found, marketplace, executives), academic toolkit (timetables, past questions, course materials, GPA calculator, tasks and academic calendar), hostels with booking requests, events with RSVP, clubs, SRC documents, SRC Voice (feedback with anonymous option), campus directory and a digital SRC membership card. It ships with an **Admin panel** and a **Developer dashboard**.

**Live:** https://cctu.pages.dev

## Architecture

| Part | Tech | Where |
|---|---|---|
| Web app (PWA) | React 19, TypeScript, Vite, Tailwind, TanStack Query, React Router 7 | Cloudflare Pages project `cctu` (`src/`) |
| API Worker | Cloudflare Worker `cctu-api` (`worker/`) | linked to Pages through the **service binding `API`**; Pages forwards `/api/*` to it (`pages-worker/_worker.ts`, `public/_routes.json`) |
| Database + auth | Supabase (Postgres 17, RLS on every table) | project `varegjmtcpvmalavmnzm` (`supabase/migrations`) |
| Media | Cloudinary, signed uploads issued by the Worker | images are compressed to WebP in the browser before upload |

The Worker does three things that must not run in the browser: **Student-ID login** (looks up the email for a Student ID with a key only the Worker holds), **Cloudinary upload signatures** (role-checked per folder), and **Cloudinary usage** for the developer dashboard.

### Roles
`student` → `admin` → `super_admin`. Enforced in the database (RLS, column grants, guard triggers, `SECURITY DEFINER` functions that check the caller), not just the UI.

| | Student | Admin | Super admin |
|---|---|---|---|
| Use the app, post, report, book, RSVP | ✓ | ✓ | ✓ |
| Manage news, events, executives, hostels, documents, resources, timetables, clubs, directory | | ✓ | ✓ |
| SRC Voice inbox, hostel requests, moderation, broadcasts, suspend students, audit log | | ✓ | ✓ |
| Change roles, suspend admins, developer dashboard, platform settings (maintenance, banner, features, GPA scale) | | | ✓ |

## First-time setup (do these once)

1. **Make yourself super admin.** Register in the app, then run in the Supabase SQL editor:
   ```sql
   select private.bootstrap_super_admin('your-email@example.com');
   ```
2. **Cloudinary secrets.** Cloudflare dashboard → Workers & Pages → `cctu-api` → Settings → Variables and Secrets → add as **Secret**: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`. Until then uploads show "Media uploads are not configured yet".
3. **Email.** Supabase's built-in email sender only allows a few emails per hour. For sign-up confirmations and password resets at school scale, set up custom SMTP (Supabase → Authentication → Emails → SMTP; e.g. Resend or Brevo free tiers) and set the Site URL to `https://cctu.pages.dev` with redirect URL `https://cctu.pages.dev/**`.
4. **Google sign-in (optional).** Supabase → Authentication → Providers → Google. The buttons are already in the UI.
5. **Leaked-password protection (recommended).** Supabase → Authentication → Policies (where your plan allows).
6. **Review sample data.** Executives, events, hostels, documents, resources and directory numbers were seeded from the old site or as examples. Update them in the Admin panel.

## Free-tier design

- No Supabase Storage (media on Cloudinary), no realtime subscriptions, no per-user notification fan-out (one broadcast row reaches everyone).
- Cached queries (settings 10 min, timetables 1 h, reference tables 15–60 min), cursor pagination, notification count polled every 5 min only while visible.
- Analytics are aggregated counters (`daily_stats`), one increment per metric per browser session.
- Daily `pg_cron` job `cctu-retention` prunes old notifications, error logs, stats and resolved items.
- Rate limits in the database (posts, comments, reports, listings, bookings…) and in the Worker (login 10/min/IP, uploads 30/min/user).
- The Developer dashboard shows database size vs 500 MB, MAU vs 50k and Cloudinary credits.

## Development

```bash
npm install
cp .env.example .env.local   # fill in the publishable key
npm run dev                  # http://localhost:5173 (the /api routes need VITE_API_BASE=https://cctu-api.abeleduah2.workers.dev)
```

| Command | What |
|---|---|
| `npm run lint` / `npm run typecheck` | oxlint and TypeScript |
| `npm test` | unit tests (GPA maths, URL/HTML safety, iCalendar, Worker auth/signing/CORS) |
| `npm run build` | production build into `dist/` incl. the Pages `_worker.js` |
| `npm run e2e` | Playwright tests (mobile + desktop) against the live site, see below |
| `supabase/tests/rls_security_test.sql` | 43 RLS / privilege-escalation checks; paste into the SQL editor, everything rolls back |

### End-to-end tests
The signed-in tests need two confirmed accounts (a student with Student ID `E2E_STUDENT_ID`, and a super admin with email `E2E_SUPER_EMAIL`) sharing `E2E_PASSWORD`. Use throw-away accounts and delete them afterwards.

```bash
E2E_PASSWORD=... E2E_STUDENT_ID=... E2E_SUPER_EMAIL=... npm run e2e
```

## Deploying

Pushing to `main` runs **CI** (lint, types, tests, build, audit). The **Deploy** workflow deploys the Worker and then the site once you add repository secrets `CLOUDFLARE_API_TOKEN` (permissions: *Workers Scripts: Edit*, *Cloudflare Pages: Edit*) and `CLOUDFLARE_ACCOUNT_ID`, and set the repository variable `DEPLOY_ENABLED=true`.

Manual deploy:
```bash
npm run build
npx wrangler deploy --config worker/wrangler.toml
npx wrangler pages deploy dist --project-name cctu --branch main
```

The Worker secret `WORKER_DB_KEY` must match the SHA-256 stored in `private.config` (`worker_key_sha256`). To rotate it: generate a random value, set it with `npx wrangler secret put WORKER_DB_KEY --config worker/wrangler.toml`, then
`update private.config set value = encode(extensions.digest('<value>', 'sha256'), 'hex') where key = 'worker_key_sha256';`
