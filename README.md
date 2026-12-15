# SetsBuddy

A workout and habit tracker that installs on your iPhone like an app.

- **Routines**: pre-made workouts with target sets, reps, rest times and notes
- **Weekly plan**: a routine for each day, a daily pick, and streaks
- **Live logging**: previous numbers on every set, a rest timer, automatic PR detection
- **Progress**: estimated 1-rep max charts per exercise, and a 12-week training calendar
- **Trackers**: log anything daily (body weight, water, sleep…) with charts
- Works offline. All data stays on your device, with JSON backup and restore.

## Install on iPhone

1. Open the site in **Safari**.
2. Tap **Share**, then **Add to Home Screen**.

## Run locally

No build step is needed. Serve the folder with any static server, for example:

```bash
python -m http.server 8765
```

Then open http://localhost:8765.

## Cloud sync (optional)

Without setup, each device keeps its own data. To sync your phone and computer:

1. Create a free project at [supabase.com](https://supabase.com).
2. In the project, open **SQL Editor → New query**, paste the contents of `supabase.sql`, and click **Run**.
3. Copy the **Project URL** and the **anon / publishable key** (Project Settings → API) into `config.js`.
4. In the app, open **Track → Account & sync**, create an account, and sign in with it on every device.

The anon key is meant to be public. Row-level security in `supabase.sql` keeps every account's data private.
Merge rules are documented at the top of `sync.js`. Test them with `node tests/merge-test.js app/sync.js`.

## Accounts

The app opens on a welcome screen: sign in, create an account (name, email, password) or continue without one.
The round button in the top-right corner opens **Account**, where you can change your display name or password,
sync, sign out or delete the account. "Forgot password?" emails a reset link that opens the app on a
"Choose a new password" screen.

Deleting an account needs the `delete_my_account` function at the bottom of `supabase.sql`; run that part once in the Supabase SQL editor.

## Hosting on Vercel

The site is static, so there is no build step. In Vercel, choose **Add New → Project**, import the `SetsBuddy` GitHub repo,
set Framework Preset to **Other**, leave the build command empty, and deploy. Every push to `main` redeploys.
`vercel.json` makes sure updates to the offline cache (`sw.js`) reach phones quickly.

After the first deploy, open Supabase → **Authentication → URL Configuration**:
set **Site URL** to the Vercel address and add `https://<your-app>.vercel.app/**` under **Redirect URLs**,
so confirmation and password-reset emails link back to the right site.

Data saved on the phone is tied to the web address. Before switching, open the old site, sign in and let it sync.
Then sign in on the new address and everything comes down.

## Layout

- `/` is the website (`index.html`, `site/`): features, screenshots and the install guide.
  Opening it from the Home Screen skips straight to the app.
- `/app/` is the app itself. `app/?demo` shows it filled with sample data (never saved); add
  `&tab=history`, `&tab=progress`, `&tab=trackers` or `&live` to pick a screen. The screenshots in `site/img` come from it.
