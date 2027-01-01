# Fynmate | Milestone 3, Mac development and QA handoff

26 December 2026 · Google-only cloud app plus separate offline test fixture. Not published. Use fictional entries until live access policies, recovery and real-device offline behavior are verified.

## Start here: no database changes

Unzip into a separate folder. On a Mac with Node 24.12 or newer, open Terminal, type `cd ` including the space, drag **fynmate-m3** into the window and press Return. Run `npm run demo` and open http://127.0.0.1:4174. No npm install, login or database needed for the demo. Use fictional records only. To stop, press Control+C. The separate HTML preview uses the same UI. Some browsers restrict file storage, so use the demo command for reliable refresh testing.

## Upgrade on Mac from Milestone 1 or 2

1. In the old app wait for **Tersinkron** on every device. Record the opening balance, total and latest transaction for comparison. If changes are pending, stop here and reconnect. Close all Fynmate windows and installed app tabs. In the old Terminal press Control+C. Keep the old folder and do not clear browser data.
2. Extract the new archive into its own folder. It includes the same public `.env.local` settings and a separate local demo. No Google client secret or administrator key belongs here. Use only fictional data for first checks.
3. Build and test **before changing the database**. From the extracted `fynmate-m3` folder in Terminal run each command below. If one fails, stop before continuing.

Requires Node.js 24.12 or newer, as in Milestone 1.

```sh
npm run check:cloud
npm install
npm test
npm run build
```

4. Test with a disposable project or test account before real use. Check Supabase Table Editor. If only `wallets` and `transactions` exist for Fynmate, run the entire `supabase/002_fynmate.sql` from this package in SQL Editor > New query. Expect **Fynmate 2 installed**. If the five `fyn_` tables including `fyn_entries` are already installed, skip 002. Then run `supabase/003_fynmate.sql` in a new query once. Expect **Fynmate 3 installed**. Do not rerun 001 or installed scripts. If tables are partial, an error occurs or different versions were used concurrently, stop and check before proceeding. No SQL has been applied for you.
5. Run `npm start` and visit http://localhost:4173/ using the same Google account. A repeat icon should appear next to Settings. If not, close all localhost:4173 windows and reopen to activate the updated cache. Keep Terminal open. Control+C stops the local server.
6. Wait for **Tersinkron**, then compare your old total and history. If an existing user is unexpectedly asked to create their first wallet, stop, check the account and project, and do not enter a duplicate balance. After verification, use only the new app on all devices.

`check:cloud` checks only public Auth settings. It does not verify sign-in, database access or sync. First v3 sync reads v2, which seeds itself from v1 only if not initialized. V3 uses its own tables and IndexedDB key. Older versions do not mirror later edits. Do not switch back or manually combine versions after cutover. Preserve the old folders and tables. Sync is not a historical backup.

## Milestone 3 checks for Sentinel

1. Create a fictional wallet with Rp1.000.000. Open **Riwayat > Impor / ekspor > Impor CSV**. Use `tests/statement.csv`, comma, YYYY-MM-DD, 25000, and positive = income. Accept the first two rows only, select Salary and Food & Drinks. Expect 2 imported, 2 skipped and 1 invalid. No file is uploaded. Only selected transactions sync to the Google account. Repeat the preview to verify duplicate flags, then cancel.
2. Select February 2025. Expect total Rp1.350.000, income Rp500.000, expense Rp150.000, net Rp350.000. The first weekly group shows both flows, and the category breakdown shows food only. Set a monthly food budget of Rp250.000 and verify 60%. Test CSV export of all and filtered records. It is a report, **not** a restorable backup.
3. Use the repeat icon. Create a weekly expense starting today. Nothing posts until confirmation. Confirm once, reload, then undo. The date remains resolved. Test Skip, pause, reactivate and archive. Monthly schedules retain the original day after a short month. Review is oldest-first, 50 at a time. No background jobs. Pause hides due dates; they can reappear on reactivation. Clear overdue dates before editing a schedule.
4. In Settings test English, Bahasa Indonesia, dark and light on phone and desktop. Check 320px width, keyboard, labels, reduced motion, long names and negative balances. Appearance is saved per browser. Currency remains IDR and account data is unchanged.
5. In the disposable demo only, download JSON under **Impor / ekspor**, make a change, inspect restore counts, cancel and verify no changes. Repeat, check the explicit replacement box and restore. Confirm prior results and resolved dates. Try malformed JSON. In a separate test project repeat online and verify identical records in another profile. Cloud restore replaces the entire account across devices, not just this tab. First sync every device and close other tabs. Download the current backup first. If another device replaced the account while offline edits exist, the app blocks stale writes. Export local records and stop for manual reconciliation; do not clear data.

**Limits.** UTF-8 CSV with header, comma or semicolon, 1 MiB / 500 transactions / 64 columns. Signed amounts or debit/credit; zero fractions only. Duplicate checks use wallet, date, direction, nominal and normalized note. Keyword-based transfer detection is advisory: exclude both internal legs and add one transfer manually. Export protects formula-like cells. JSON backups contain all ledger rows including voids, skipped dates, import IDs and schedules, not sessions, outbox, preferences or Undo. They are unencrypted. Restore accepts this app's version 3 only, up to 15 MiB; cloud request limits may be lower. Use small test books. A failed network response may follow a successful server commit: resync and check the account before retrying a restore.

## Try the new features

- **Dompet**: add a cash, bank or e-wallet. Tap a wallet to edit or archive. Opening funds and later corrections are not income. Archived balances remain included. Keep at least one wallet active.
- **+**: record income (Uang masuk), expense (Uang keluar) or Transfer. Review the affected balances, then save. Transfers are one transaction, never income or spending. Negative balances show a warning. Batalkan reverses the latest new transaction until dismissed, edited or superseded.
- **Catat dengan AI**: enter a phrase such as `kopi 25000 via BCA tgl 30 dec`. The signed-in app sends the phrase and active wallet/category names to a Supabase Edge Function, which asks Gemini 3.5 Flash-Lite for a draft. Edit the fields, review balances, then save through the normal ledger validation. The local demo uses its built-in parser instead of an AI service.
- **Riwayat**: filter by wallet, dates, category, type or note. Tap a transaction to edit or confirm deletion. The transfer appears once under either wallet filter.
- **Settings gear > Kategori**: add a category with a name, type, icon and color; tap existing categories to rename, archive or reactivate. Archiving keeps previous activity and budgets intact. Custom names are preserved when changing language.
- **Anggaran**: choose the month and set an expense-category limit. Ubah batas edits or removes it. Spending includes all wallets for that month. Indicators distinguish below 80%, 80% to under 100%, exactly 100%, and overspending. Ringkasan shows up to three budgets and links to Laporan.

### Sentinel acceptance example (fictional test account or local demo)

Create A with Rp1.000.000 and B with Rp0. Add Rp500.000 income to A. Set a Rp250.000 food limit, spend Rp150.000 in A and transfer Rp300.000 from A to B in the same month. Expect A Rp1.050.000, B Rp300.000, total Rp1.350.000 and cash flow Rp350.000. Food should be 60% used with Rp100.000 left. Undo the transfer: A Rp1.350.000, B Rp0, food unchanged. Verify after reload. Repeat offline and reconnect, then verify in a second browser.

### Verify cloud recovery without erasing browser data

1. With a new test account, set **Saldo awal** to `100.000`, then choose **Buat dompet**. Use fictional data only.
2. Select **+ > Uang keluar**, enter `25.000`, add the note `Kopi susu`, then **Periksa kembali > Simpan transaksi**. Check that Rp75.000 and the new activity appear. Wait for **Tersinkron**. Refresh the original tab.
3. Open the same address in a different browser profile on this computer and sign in with the same Google account. You should see Rp75.000 and the expense without recreating the wallet. This tests retrieval independently of the first profile's storage.
4. Return to the original tab, press **Batalkan**, wait for **Tersinkron**, then refresh the second profile. Both balances should read Rp100.000, and the expense should be gone. If you see a pending or error message, keep the original browser data and retry using **Pengaturan > Sinkronkan sekarang**.

## Optional local-only demo

Run `npm run demo` from the same folder. Visit http://127.0.0.1:4174 in a regular browser window. No package installation or account required for this fixture. Keep the same address and browser when refreshing. Stop with Ctrl+C.

1. Set the opening balance to 4.611.000 and select **Buat dompet**.
2. Select **+**, then **Uang keluar**. Enter **25.000** and the note **Kopi susu**.
3. Select **Periksa kembali**, then **Simpan transaksi**. Expect Rp4.586.000 and the new entry first.
4. Reload the same page. Select **Batalkan** on the confirmation. Expect Rp4.611.000 and no Kopi susu. Reload again. The last save is undoable until dismissed, undone or superseded locally.

The demo never signs in or imports anything into a real account. It has no recovery after site data is cleared. Do not deploy the demo.

## Reference only: connecting a different, empty project

Use a new, empty Supabase test project on the free plan. Stop if asked to pay or add a billing method. Use your own browser for dashboard sign-in. Never send anyone a database password, Google client secret, service role key or Supabase secret key.

1. Only for a different, empty test project: run `supabase/001_fynmate.sql`, `supabase/002_fynmate.sql` and `supabase/003_fynmate.sql` in order. Do not run 001 on the existing project.
2. In Supabase Authentication, set Site URL and add the exact allowed redirect URL `http://localhost:4173/`. Disable email, phone, anonymous and other sign-in methods. Enable Google and note the provider callback URL displayed by Supabase.
3. In Google Cloud, configure Google Auth Platform branding and audience for testing, add your test Google account, and create a **Web application** OAuth client. Add `http://localhost:4173` as an authorized JavaScript origin. The authorized redirect URI is Supabase's exact callback URL (normally `https://YOUR-PROJECT.supabase.co/auth/v1/callback`), not localhost. Put the Google client ID and client secret only in the Supabase Google provider settings. Follow https://supabase.com/docs/guides/auth/social-login/auth-google for provider setup.
4. In the project folder, create `.env.local` following `.env.example`. Enter only your Supabase Project URL (no trailing slash) and **publishable** key beginning `sb_publishable_`. These two values are public browser configuration. Do not use any secret key here.
5. In the project folder with Node.js 24.12+ and npm, run these commands in order:

```sh
npm install
npm test
npm start
```

Open http://localhost:4173/ and sign in with Google. The compiled app has no guest access. `npm start` builds, prepares an offline cache and serves only on localhost. Stop with Ctrl+C. After configuration changes, restart, close the old app tabs and reopen. Keep the generated dependency lockfile after a successful installation and review updates before release.

### Optional Gemini AI quick entry

The browser never receives the Gemini API key. Create a key in Google AI Studio, then add it as `GEMINI_API_KEY` in Supabase Dashboard > Edge Functions > Secrets. From the project folder, link the Supabase project if needed with `supabase link --project-ref YOUR_PROJECT_REF`, then deploy with `supabase functions deploy parse-transaction`. The function defaults to `gemini-3.5-flash-lite`; optionally set `GEMINI_MODEL` as another Edge Function secret to select a different supported model. The Gemini free tier has rate and usage limits that can change. Google states that free-tier prompts may be used to improve its products, so transaction text and wallet/category names are sent to Google; don't include credentials or sensitive details in the phrase. AI only creates an editable draft and never writes to the ledger by itself.

For a phone install, a separately approved HTTPS deployment or trusted local HTTPS setup is needed. This package does not deploy anything. The service worker caches only static files, not Google callbacks or financial responses. First login and wallet setup require a connection. Offline use needs a previously loaded app, retained session and cached wallet. The app must be open to sync. **Belum tersinkron** means changes are still on this device: do not clear browser data. Sign back in with the same account to retrieve synced entries. Sync is not a historical backup.

## Engineering and Sentinel checks

- `src/main.tsx`: React account shell and Supabase client. `src/workspace.ts`: shared dashboard, entry and review dialogs, history, spending report and wallet. Muse's original local fonts, icon subset, receipt and brand are bundled with attribution in `public/licenses.txt`.
- `src/ledger.ts`: positive whole-IDR entries, local calendar dates, opening funds excluded from monthly income. Last created first, independent of the report month. `src/store.ts`: one IndexedDB transaction per account update, including Undo pointer and pending records. No separate mutable balance.
- `fyn_sync_v3` applies a batch under the same per-user lock as v2 and reuses `fyn_receipts` for retries. `fyn_books_v3` stores the active generation and revision. `fyn_rows_v3` stores typed JSON records with owner access policies. The client validates relationships on read; v3 has fewer database-level relationship constraints than v2. Review this tradeoff before deployment. Replacement checks the revision and writes a new generation, leaving old data in storage. No automatic pruning or account deletion. Ordinary edits are last accepted write; the first occurrence decision wins. Local transactions atomically update ledger and pending changes. Avoid simultaneous offline changes to the same records.
- Local checks: Node tests cover arithmetic, transfers, budgets, migration, delayed and incomplete sync responses, category language and simulated UI storage. SQL checks in Node are static only. Downloads of build dependencies and Chromium were blocked in the authoring environment. Verify the full build, mobile layout, offline installation, real Google sign-in, database migration, row isolation and cross-device recovery before relying on this release.
- QA before real use: repeat the steps above with two independent test accounts in separate profiles. Verify each sees only its own data. Confirm synced records reappear after clearing **only a disposable test profile's** Fynmate data and signing back in. Try an offline save, reload, reconnect and Undo during upload. Verify on a second device that retries do not duplicate or resurrect entries. Check small screen, keyboard, error recovery and storage failure. Never test with real banking data.
