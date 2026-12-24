# GitHub and Vercel setup for Margdarshak

## Course traffic and release checks

Run `node scripts/check-course-capacity.js` for a loopback exercise with 1,000 synthetic enrollments and one full completion per course. Run `node scripts/check-course-capacity.js --full` for 1,000 full completions distributed across the catalog. Both modes use in-memory SQLite, simulated time and test identities. The exhaustive mode dispatches directly through the course router. Neither uses production, fetches videos, tests payment providers or measures simultaneous production capacity.

New players update their local resume position approximately every five seconds and synchronize active playback at the interval returned by the server (currently 240 seconds). Pauses, seeks, hiding the tab, leaving a lesson and reaching its end also trigger a save. A sudden device shutdown can leave unsynced time. Local positions are scoped to one learner and lesson, expire after one day and cannot grant access, XP, a score or a certificate. Keep the original response format available to tabs opened before the release.

The database retains enrollment, progress, order, receipt and certificate records. The server renders receipt files on demand. Never cache account, payment or certificate responses at a shared edge. Keep database backups outside the repository and verify the restored copy in isolation before any recovery.

The deployment uses the repository root. Vercel runs the Express server in `server.js`. Express handles the homepage and all direct React paths, including `/admin`, `/courses/:course` and `/verify/:id`. The build also copies static assets to `public/`. Keep the React source entrypoint `app/public/index.html` in the build. The static website alone cannot provide accounts, Gemini, checkout, or certificate verification.

## Configure before publishing

1. Connect [Turso Cloud](https://vercel.com/marketplace/tursocloud/database) through Vercel Marketplace or create a [Turso database](https://docs.turso.tech/sdk/ts/quickstart) and a read/write database token. The function region is Mumbai (`bom1`). Choose a nearby database region. The native integration sets both Turso variables automatically. Use separate databases and tokens for Preview and Production. A new database starts empty. Local accounts and certificates stay local unless you explicitly migrate them. Back up any existing live records before changing databases.
2. In Vercel, import the GitHub repository or open its existing project. Use the repository root, Node.js 22.x, the Express framework and the build command in `vercel.json`. Clear any previous React-only project root or output overrides. The build runs `npm run vercel-build`. Do not add a custom output directory.
3. Add the following values in [Settings → Environment Variables](https://vercel.com/docs/environment-variables/managing-environment-variables). Use sensitive server settings for credentials. Never prefix these names with `REACT_APP_` or commit an `.env` file.

| Variable | Production value |
| --- | --- |
| `TURSO_DATABASE_URL` | Your libsql:// database URL |
| `TURSO_AUTH_TOKEN` | Token for that database |
| `GEMINI_API_KEY` or `GOOGLE_API_KEY` | Server-only key from AI Studio. The first usable value wins, skipping blanks and example values. Keep the live key scoped to Production. |
| `ADMIN_ACCOUNTS_JSON` | Private JSON mapping lowercase admin IDs to salted password hashes for /admin |
| `PUBLIC_BASE_URL` | Public HTTPS origin for the website, without the webhook path |
| `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET` | Matching live key pair once approved |
| `RAZORPAY_WEBHOOK_SECRET` | Signing secret for the corresponding webhook |

Leave `PORT`, `HOST` and `DB_PATH` unset on Vercel. Use only test keys with the Preview database. Set a stable preview origin if testing printable QR codes. Keep the production verification URL public and stable across deployments. A QR points to the domain in use when the certificate is printed.

4. Enable QR Codes in the merchant account or set `RAZORPAY_QR_ENABLED=false` to hide that option. Turn on automatic capture in Razorpay and register `https://YOUR-DOMAIN/api/payments/webhook` for `qr_code.credited`, `payment.captured`, `order.paid` and `refund.processed`. Use the same webhook secret here and on the server. An order alone never grants access. A single-course refund removes access to that course unless a pass or pre-existing enrollment covers it.
5. Deploy a preview using the [Vercel GitHub integration](https://vercel.com/docs/git/vercel-for-github). After configuration changes, redeploy. Check `/api/status` for `ok: true`, `db: "libsql"` and `aiMode: "gemini-configured"`. This checks database initialization and key presence. Verify actual generation with a fictional profile, a scan, a roadmap, and “Explain recursion” in chat.
6. Check the coordinator queue with a second admin session. Test approval, rejection, private 100% codes configured through `COURSE_COUPONS_JSON`, and single-use QR capture in test mode. Test the ₹99 course and the ₹599 pass, with and without `AGNIBYTES30`. Test rejection of an unpaid enrollment, a captured payment and a full refund. Verify one QR in a signed-out session. Check enrollment and assistant limits after a redeploy, then promote the tested commit to the configured production branch.

## Before inviting learners

- [Google’s Gemini terms](https://ai.google.dev/gemini-api/terms) restrict services directed to, or likely to be accessed by, under-18s. Review age eligibility and data processing before enabling Gemini. Keep the key unset where the terms do not allow it. Syllabus matching and account help remain available without Gemini. The unpaid service is unsuitable for personal learner details.
- Confirm rights for the institution marks alongside recording permissions. The certificate identifies the institution as the lecture source and Margdarshak as issuer. Do not present it as an institutional award.
- Keep database files, local uploads and secrets outside source control. Review the repository history for legacy files before publishing. Rotate any exposed secrets and invalidate any exposed sessions.
- Run `npm test` and build in a clean checkout. Production smoke tests should use dedicated test identities. Never use real student profiles to test the AI provider.
