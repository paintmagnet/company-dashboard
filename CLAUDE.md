# Paint Magnet company dashboard

Internal web app for Paint Magnet (painting-contractor marketing agency), one
login: Agency calendar, Clients calendar, Ad accounts, Hiring. The full
build spec lives in `docs/build-prompt.md` if present; ask the owner otherwise.

## Status
- Step 1 (scaffold, auth, roster + Access page, deploy pipeline): live.
- Step 2 (GHL sync, Agency + Clients calendars, Connections page): built.
  Calendars show "Not connected yet" until the owner adds a sub-account and its
  Private Integration token on /connections.
- Step 3 (Meta Ads sync + Ad accounts page, page key `ads`): built. Shows
  "Not connected yet" until the owner pastes a Meta system-user token
  (`ads_read`) on /connections.
- Step 4 (AI call briefs, `convex/briefs.ts` + `convex/briefAction.ts`): built,
  untested on live data. Needs a Claude API key on /connections, and either
  GHL call transcripts or a Deepgram key (on 2026-12-05 GHL returned no
  transcript for any of five recorded setting calls checked, only recordings).
- Step 5 (Hiring page, `convex/hiring.ts` + `convex/hiringSync.ts`): built,
  untested on live data. Needs a Google service-account JSON key on
  /connections and the application sheets shared with that account as Viewer.
- Step 6 (B2B sales, page key `sales`, `convex/b2b.ts` + `convex/b2bSync.ts`):
  built, untested on live data (parsers are unit-checked against real row
  shapes). Reads "Paint Magnet - Leads" (`all leads`) and "Paint Magnet - Sales
  Calls" (`Intro Calls Booked`, `Discovery Calls Booked`) with the same Google
  service account as Hiring; both sheets are already shared with it.
- Step 7 (B2B setting, page key `setters`, `convex/calls.ts`): built, untested
  on live data. Counts calls per person per US Eastern day from GHL's
  `GET /conversations/messages/export?channel=Call` (needs the conversation
  scopes on the agency token) into `callDays`; bookings come from the discovery
  tab. The "B2B Setter Performance Tracker" sheet is empty, so it is not used.
- Step 8 (Overview, page key `overview`, `convex/overview.ts`): built. One
  query summarises ads, the sales sheets, the call log, upcoming agency calls
  and hiring; sections that are not connected say so.
- Step 9 (Client overview, page key `clients`, `convex/clients.ts`): built,
  untested on live data (no client sub-account connected yet). Per client:
  appointments in the period, showed / no-show / not marked, show rate,
  bookings per day and the next appointments, all from `appointments`.
- Not started: whatever else is on the Detail Magnet dashboard (client
  overview, ...): get that list or a link from the owner.

## Stack (moved from Convex to Supabase on 2026-12-14)
- Why: the Convex Free plan disabled the project for Database I/O (Dec 2026) and
  the owner will not pay for Convex Pro. Supabase Free (project ref in the
  `SUPABASE_PROJECT_REF` repo secret, US East).
- The backend code in /convex is unchanged Convex-style code. It runs on
  Supabase through a small runtime in /backend:
  - `backend/main.ts`: one Edge Function `api` (Deno). Routes: `POST /q`
    (batched public queries), `/m` (mutation, one Postgres transaction), `/a`
    (action), `/run` and `/cron/<module.fn>` (internal, header `x-internal-key`),
    `/import` (owner: Convex backup zip), plus the HTTP routes in `convex/http.ts`.
  - `backend/runtime/db.ts`: `ctx.db` over ONE table `docs(id, tbl, ct, doc jsonb)`.
    Index equality is pre-filtered in SQL (`doc @> {...}`); ranges, order and
    `unique()` are applied in memory (data is a few MB). Indexes come from
    `convex/schema.ts`. No validators run: check args in handlers.
  - `ctx.scheduler.runAfter` posts to `/run` after the mutation commits, so each
    job is its own invocation. Crons: `supabase/crons.sql` (pg_cron + pg_net).
  - `backend/build.mjs` bundles everything (esbuild) to
    `supabase/functions/api/index.ts` (generated, gitignored).
- `convex/_generated/*` are committed, hand-written TYPE stubs (real Convex
  generic types). At runtime esbuild / vite swap in `backend/runtime/{server,api}.ts`.
- Frontend: React + Vite + Tailwind v4. `vite.config.ts` aliases `convex/react`
  and `@convex-dev/auth/*` to `src/backend/*` (same hooks: useQuery, useMutation,
  useAction, useConvexAuth). Live updates: a trigger bumps `doc_changes` on every
  write; clients listen through Supabase Realtime and refetch (plus 60 s poll).
- Auth: Supabase Auth email + password, public sign-up disabled. A login is
  matched to the `users` roster by email; `users.authId` holds the Supabase
  user id. Logins are created/reset only by owner mutations via
  `convex/lib/authAdmin.ts` (admin API). First launch (or after an import, when
  the owner row has no `authId`) shows ClaimOwner.
- Data from Convex: backup zip from Convex (Settings > Backup & Restore),
  imported on /connections ("Bring data over"). Logins do not come over:
  the owner claims again, then sets each member's password on /access.

## Deploy
- Push to `main` -> `.github/workflows/deploy.yml`: typecheck, read project keys
  (Management API), apply `supabase/schema.sql`, auth settings, function
  secrets (`DASH_ANON_KEY`, `DASH_SERVICE_KEY`, `INTERNAL_KEY` = sha256 of
  access token + ref), deploy the `api` function (`--no-verify-jwt`), apply
  crons, `/health` check, build the site and force-push `dist/` to `pages`.
- Repo secrets: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_PROJECT_REF`.
- The Claude cloud workspace cannot reach supabase.com. Test locally with
  Postgres 16 + Deno: run the built function with `--node-modules-dir=none`
  and a mock gateway (auth endpoints + proxy), as done on 2026-12-14.
- Public address: `https://app.paintmagnet.xyz` (Cloudflare Pages, `pages`
  branch). Backend: `https://<ref>.supabase.co/functions/v1/api`. Webhooks
  (GHL, Project Blue) and the Gmail OAuth redirect use that base.

## Env vars
- Function secrets are set by the workflow. Optional `OWNER_EMAIL` (set by hand
  in Supabase > Edge Functions > Secrets) overrides `DEFAULT_OWNER_EMAIL`.

## Routes
- HTTP: `/health`, `POST /projectblue/webhook`, `POST /ghl/webhook` (a "poke": it only triggers a sync of
  the sub-account named in the body or `?location=`). `/jotform/webhook` comes
  with Hiring. Exact routes win over the static catch-all in `convex/http.ts`.
- App: `/overview`, `/clients`, `/agency-calendar`, `/calendar`, `/sales`, `/setters`, `/ads`, `/hiring`, and owner-only
  `/connections` and `/access`.

## GHL sync (`convex/ghl.ts`)
- One `connections` row per sub-account, holding that sub-account's Private
  Integration token (agency tokens cannot read sub-account data). Scopes:
  calendars, calendar events, contacts, custom fields, all read-only.
- `syncLocation` pulls calendars, events (45 days back, 90 ahead), contacts and
  custom fields into `appointments`. Runs every 5 minutes (`convex/crons.ts`),
  on a webhook poke, and from the Refresh button. The UI is live through
  Convex queries; sync errors are shown on the page, never hidden.
- Calendar name decides the category (`categoryFor`).
- Calendar look (owner, 2026-12-07): sales calls (Discovery violet, Follow-up
  orange, `sales: true` in `CATS`) are solid chips; every other call is a white
  chip with a coloured dot. Times always show minutes (14:00, not 14).

- Interviews show on the Agency calendar by default. Clicking one opens
  "Interview prep" (`hiring.forInterview`, matched by email, else phone; only
  for users who can see Hiring): intro video (`src/components/IntroVideo.tsx`,
  shared with Hiring), pay, location, start, EST, strong/no-experience tools,
  Claude's score and read, their experience and goal answers, team notes, and
  a Sheet row link.

- B2B setting call counts (2026-12-14): GHL's copy of Project Blue calls has
  no usable duration, so Project Blue rows use the webhook's `calls` table
  (`calls.projectBlueSince`) for connected / 2 min+ / talk time; the dial count
  per day is the larger of GHL's log and the webhook (the webhook can miss
  calls). The last 10 days are recounted on every sync.

## Call briefs
- After each agency sync, upcoming discovery and follow-up calls with no brief
  are queued (`briefs.enqueue`). `briefAction.generate` (Node runtime) finds the
  longest call of 60s+ with that contact up to 30 minutes after the booking,
  gets GHL's transcript (falls back to Deepgram on the recording), and has
  Claude return six sections as JSON. Failures and "no call yet" are retried
  on later syncs (max 6) and shown on the appointment, never hidden.
- Keys live in `integrations` rows `anthropic` and `deepgram`.
- Checked on live data 2026-12-07: for a real discovery booking the matching
  picks the right setting call (16-min GHL dialer call during which the
  discovery call was booked), but GHL has no transcript for it, so briefs need
  BOTH keys. `briefs.readiness` tells the calendar panel which is missing.
- Verified end to end 2026-12-07 (Franklin Landaverde, Deepgram + Sonnet 5.5).
  Claude answers through the `save_brief` tool with `tool_choice: auto`:
  Sonnet 5.5 rejects a forced tool choice, and it thinks first, so
  `max_tokens` is 16000 (1500 cut the answer off).
- Briefs are kept short (owner, 2026-12-11): at most 2 sentences per text
  section, 3 objections and 4 talking points of under 15 words, no "not
  discussed" filler lines. Existing briefs keep their old length until
  "Write again".
- Project Blue (the team's dialer, app.tryprojectblue.com) posts dialer events
  to `POST /projectblue/webhook?key=<secret>` (`convex/projectblue.ts`). Calls
  land in `calls`, keyed by the prospect's last 10 phone digits;
  `call.recording_ready` carries `transcript` and `recording_url`. Briefs try a
  Project Blue call first, then GHL. The secret is the `projectblue_hook` row.

## Hiring
- Source: Google Sheets in the Paint Magnet Drive. A directory sheet links to
  one Jotform-export sheet per role (IDs in `convex/hiring.ts`). `hiringSync.run`
  (Node runtime, every 5 minutes and on Refresh) signs in as the service
  account, reads each role's first non-"Test Task" tab and upserts `applicants`
  by Submission ID.
- The sheets hold no status. Stage and Claude's score live in `applicantReviews`
  and notes in `applicantNotes`, so a sync never overwrites a decision.
- The page follows the owner's Detail Magnet HR dashboard (screenshots sent
  2026-12-06): overview tiles and gradient role cards with stage counts, a
  pipeline per role with stage tabs (`STAGES` in `convex/hiring.ts`), applicant
  cards, and a side panel (test task, intro video, contact, tools, pay, notes).
- Pipeline: each card and the side panel show the next-step buttons for the
  applicant's stage (Qualify / Backup / Reject, then Send interview invite,
  Mark interview booked, Hire). The intro video plays in the card and the panel
  (Loom, YouTube and Google Drive links are embedded; others open in a tab).
  "Qualification screen" shows new applicants one at a time with the role's
  criteria (`CRITERIA` in `convex/hiring.ts`) as a checklist.
- Interview invite: `hiring.sendInvite` -> `gmail.sendInvite` sends a plain
  email from the owner's Gmail (`convex/gmail.ts`, scope `gmail.send` only;
  OAuth client in `integrations` row `gmail_client`, refresh token in `gmail`,
  redirect `<CONVEX_SITE_URL>/google/oauth/callback`). Subject, text and the
  booking link (one default, optional per role) are the `settings` row
  `invite`, edited from "Invite email" on the Hiring page. The dialog shows
  the exact email before sending. On success the applicant moves to
  "Interview sent" and a note is added; failures are shown on the card.
- `hiring.matchInterviews` (cron, 5 min) moves "Interview sent" applicants to
  "Interview booked" when their email shows up on a GHL Interview-calendar
  appointment.
- Each applicant stores its tab (`sheetGid`) and row (`sheetRow`); `list`
  returns `sheetUrl`, and "Sheet row" on the card and panel opens the sheet
  with that row selected. Rows are re-read every sync, so the link follows them.
- "Invite now" is offered from New / Backup too (skips Qualify); the invite
  dialog still shows the email before sending.
- `list` merges repeat applications (same role + email, else last 10 phone
  digits) via `mergeRepeats`: the copy furthest along (`PROGRESS`) is shown,
  notes are combined, `applications` > 1 shows an "Applied 2x" tag. The raw
  rows stay in `applicants`.
- Invite email: subject "I want to hire you: quick interview"; Client Sales
  Rep is called "Client Sales Rep / Appointment Setter" in the email
  (`ROLE_TITLES`, in both convex/hiring.ts and HiringPage.tsx); WhatsApp
  Business +1 (646) 964-3282 replaces "reply to this email".
- Custom emails: the send dialog (`ComposeDialog`) lets the subject and text be
  edited for that one email (template untouched). An "Email" button on cards
  and the panel sends any one-off email (`sendInvite` with kind "message",
  quick starts in `QUICK_MESSAGES`): no video/link checks, stage unchanged,
  result written as a note.
- Not built: "Submitted test task" filter.
- With a Claude key, each new applicant gets a 1-10 fit score from the written
  answers (`claude-haiku-5-5`); the UI says Claude has not watched the video.

## Meta sync (`convex/meta.ts`, `convex/ads.ts`)
- One token (`integrations` row, key `meta`) for all ad accounts. Every 30
  minutes, and on Refresh, it lists the accounts the token sees (`adAccounts`,
  owner toggles `shown`) and replaces the last 62 days of campaign-by-day rows
  (`adDaily`) plus campaign statuses (`adCampaigns`) for each shown account.
- Graph API version is pinned in `convex/meta.ts` (v27.0 as of 2026-12);
  unversioned calls fail with error #2635.
- Leads = Meta's combined `lead` action. Days follow each account's time zone.

## Design (chosen by the owner on 2026-12-06)
- White ground, Outfit (bundled via @fontsource-variable/outfit), cards with a
  gradient outline, floating outlined sidebar. Filter and tab buttons are
  `.pill`: soft grey when off, white + outlined + lifted when picked, count in
  a small badge (taken from the owner's Detail Magnet HR dashboard).
- Calm finish (owner, 2026-12-07: "too shiny, can't see the data"): light-grey
  page, white cards with a thin neutral border, no glows or gradient outlines,
  solid colour fills, darker greys for small text, taller charts. Panels with
  nothing to say ("Needs a look" when empty) are hidden, not shown empty.
- One colour per page, set by `hue` in `src/lib/pages.ts` and applied through
  `data-hue` on the app root (variables and helper classes in `src/index.css`:
  `.card`, `.hue-fill`, `.hue-soft`, `.hue-s1..5`, `.fill-hue-1..3`, `.chip-on`,
  `.accent-bar`). Overview violet, calendars teal, B2B sales blue, B2B setting
  orange, Ad accounts pink, Hiring green, Client overview amber, owner pages
  slate.
- Inside a page everything decorative uses that one colour; text and numbers
  stay neutral. The owner explicitly does not want a different colour per
  element. Exceptions that carry meaning: good/bad (green/red/amber), calendar
  categories, pipeline stage dots, and one colour per role on Hiring.
- Show the owner design options on the canvas before building a new look.

## Periods
- Pages with a period use `PeriodPicker` (`src/components/PeriodPicker.tsx`):
  quick buttons, a "More" menu with the other presets (`PRESETS` in
  `src/lib/period.ts`) and custom from/to dates. `maxDays={62}` on pages whose
  data only goes back 62 days (Ad accounts, B2B setting).
- Period-driven queries use `useStableQuery` (`src/lib/useStableQuery.ts`) so
  the previous numbers stay on screen, slightly dimmed, while the new period
  loads. Plain `useQuery` blanks the page for a moment on every switch.

## Usage limits (2026-12-13 outage)
- On the Convex Free plan the team was disabled for Database I/O (3.38 GB of 1 GB
  in Dec 2026; top: hiring.saveSheet, b2b.replaceLeads/replaceCalls, hiring.unscored,
  hiring.list, ghl.known). Every query then fails with "Server Error".
- This is why the backend moved to Supabase (see Stack).
- Syncs now skip unchanged data: hiring sheets and the B2B sheets store a sha256
  of the parsed rows (`hiringSheets.hash`, `syncStatus.hash`) and only write when
  it changes; `saveSheet` skips rows that are identical; scoring only runs after
  a change. Crons: GHL 10 min, hiring / interviews / B2B 15 min.
- `src/components/ErrorBoundary.tsx` shows a message instead of an endless "Loading…".

## Rules
- Every query/mutation checks identity and page permission
  (`convex/lib/permissions.ts`); hiding nav items is not enough.
- Never show placeholder or stale data as live.
- Secrets only in Convex env vars, GitHub secrets, or the `connections.token`
  column (owner-only writes, never returned by a query). Never in the repo or chat.

## GHL IDs
- Agency sub-account "Paint Magnet": `QYJ6Y0dJhW2PQNfEsB0t`
  (calendars: Discovery Call, Intro Phone Call, Follow-Up Call, Interview,
  Onboarding Call, Call Back).
- Client "Wagner Painting Services": `sHoqKjxwmIltjqTNToRL`
  (WPS - In-Home Painting Estimate; William Wagner's Personal Calendar).
