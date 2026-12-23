# New Mahe Cadres

Replaces the cadre Excel: people, logins, and program follow-up. One Cloudflare Worker (`src/`), static screens (`public/`), one D1 database (`migrations/`).

- `npm run seed` turns `../New_Mahe_Area_Members.xlsx` into `data/seed.sql`. It is for the first import into an empty database only.
- `npm run db:local`, then `npx wrangler d1 execute cadres --local --file data/seed.sql`, then `npm run dev` runs it on this computer.
- `npm test` checks the API on a throwaway database and compares every figure with the Excel's Summary sheet. It logs in as the person whose phone number is `TEST_ADMIN_PHONE` in `.dev.vars`.
- `npm run deploy` publishes changes (run `npx wrangler login` once first). Never run the seed against the live database: once it is in use, the app is the master copy.

Follow-up is a log, not a field. Each call attempt or answer is a row in `events`; `entries.status` and `entries.follow_up_at` are worked out from it by `recompute` in `src/worker.js` (the rule is written above that function). To add something that can be recorded, add it to `KIND` in `public/app.js`, to `LOGGABLE` in the worker, and to the `CHECK` on `events.kind` in a new migration.

Two rules worth knowing: `reconfirmed` is a second confirmation and is only accepted for someone whose status is already `coming`; tier `T` (here for now) needs `people.available_until`, and once that date has passed the people list moves the person back to tier `G` when it is next read.

`data/` and `.dev.vars` hold personal data and secrets. Do not commit or share them. `.dev.vars.example` lists what `.dev.vars` needs.
