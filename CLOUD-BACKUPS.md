# Margdarshak database recovery

The production Vercel project schedules a private database backup during 21:00–21:59 UTC each day (02:30–03:29 India time the next morning). Look under **Vercel → Storage → margdarshak-backups → margdarshak/turso/v1** for the latest UTC date. No computer needs to stay on. The separate Windows backup remains useful.

## Monitor

- Check that the latest file is less than 26 hours old. Check **Project → Cron Jobs** and the function logs for `Cloud backup verified`. A failed execution tries once more inside the same invocation. If it still fails, check the job logs and storage usage, then run the job in Vercel. A repeat on the same UTC date rechecks the existing backup.
- Keep the private store connected to production. Preserve the production Secrets `MG_BACKUP_KEY_V1` and `CRON_SECRET`. **Deleting or overwriting the first key can permanently prevent recovery of existing cloud backups.** Retain access to the Vercel account and keep its two-factor recovery codes in a secure place off your laptop. Revoke lost-device sessions.
- The snapshot covers the Turso tables, including accounts, course progress, payments, receipt records, certificates, activity and avatars. Device-only unsynced changes, mailboxes, DNS settings, deployment secrets, external media and files outside the database are outside its scope. The source code is in GitHub.
- A snapshot is a point-in-time copy. If you need newer data, check Turso's available point-in-time recovery immediately. Keep both the current database and the backup untouched during investigation.
- Successful jobs retain up to 30 daily snapshots with a 550 MB retention target. The job stops if a new compressed snapshot would exceed 150 MB or take the snapshot folder above 750 MB before cleanup. Check usage as the database grows. Vercel availability, plan limits, database read limits or a paused project can interrupt backups.

## Verify from a replacement computer

1. Sign in to the authorized GitHub and Vercel accounts on a trusted machine. Use a fresh, reviewed checkout of the production code, Node 22, npm and Vercel CLI. In the project root run `npm ci`, `vercel login` and `vercel link`. Choose the existing **margdarshak-updated** project in its existing team.
2. Pick a UTC date from the private store. Replace YYYY-MM-DD in the next command. A recovery check uses one staged Vercel production build with `--skip-domain`. Never promote this recovery build.

```sh
vercel env run -e production -- node scripts/recover-cloud.js YYYY-MM-DD
```

3. Look for a verified date and table count. No file is written by this check. The build validates the backup in memory and sends one encrypted copy to the recovery process via private storage. Only the temporary recipient key on that machine can open the transfer. The process deletes the transfer after validation. If interrupted, inspect the separate `margdarshak/recovery/v1` prefix for leftover encrypted transfers. Never delete the daily archives during cleanup.
4. To export a verified SQLite database, repeat the command with a new absolute filename ending in `.sqlite` on an encrypted, access-controlled drive outside the checkout. The output contains sensitive personal data and active session records. Keep it out of Git, shared folders and chat.

```sh
vercel env run -e production -- node scripts/recover-cloud.js YYYY-MM-DD "D:\Private\recovered.sqlite"
```

5. Restore to an isolated database first. Compare the latest enrollments, payments and receipts against independent records, reconcile newer changes, and invalidate stale sessions and reset tokens in that copy. Get authorization before changing production. No recovery command here writes to the live database.

[Scheduler limits](https://vercel.com/docs/cron-jobs/usage-and-pricing) · [Blob allowance](https://vercel.com/docs/vercel-blob/usage-and-pricing) · [Staged deployments](https://vercel.com/docs/cli/deploy#skip-domain) · [Turso plans](https://turso.tech/pricing)
