# Changelog

All notable changes to Deltos are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [2.10.0] - 2027-01-01

### Added

- **Today celebrates when nothing is left**, with a small animated drawing and
  the number of tasks done. It stays still in calm mode (#443).
- **Undo after completing a task**, from any view. It also takes back the points
  and the next occurrence of a recurring task, unless someone has already
  changed it (#446).
- **"Another one" asks what you need**: any other task, a smaller one, or
  splitting this one into steps (#447).

### Changed

- **Recurring tasks show what is due at a glance.** A bar is full right after
  doing a task and runs down until the next one. Those that are due come first,
  then the rest with the emptiest bar first, and paused ones last (#449).

### Fixed

- Turning on "Repeat" fills in an empty due date, so the task shows when it is
  due. Weekdays start on Monday in the languages that expect it (#454).
- Filling in a field from a suggestion no longer shows a red error bar (#453).
- **Open foldables and small tablets:** the task form uses two columns instead of
  three that did not fit, and the repeat options get a full row (#451).
- The header and the bottom bar no longer cover the expense, decision and project
  dialogs (#451).
- The date picker icon and other native controls follow the dark theme (#451).
- The last time a recurring task was done is now the day it was completed, not
  the day it was last edited or archived (#449).
- The password form in Settings asked for 6 characters when the server needs 10
  (#445).

## [2.9.0] - 2027-01-01

### Added

- **Today suggests just one thing.** One task, the reason it was picked, and
  buttons to finish it, start a 15 minute timer, leave it for another day or see
  another one. The rules are fixed and visible in the reason: no AI, no score.
  Tasks can be moved to tomorrow, the weekend or next week in two taps, with
  undo. The view now shows your tasks and unassigned ones, with a switch to see
  everyone's (#411).
- **Calm mode and an easy-to-read font**, both per device in Settings. Calm mode
  hides points and streaks and turns off animations and confetti. The font is
  Atkinson Hyperlegible Next, served by the app itself (#413).
- **Quick capture**: press Q or the lightning button, type, Enter. It goes to the
  inbox and the field is ready for the next one. A line that could not be saved
  stays on screen with a retry (#415).
- **Quiet hours in Settings.** The server already honoured them, but nothing in
  the UI could set them (#416).
- **Task size and low-energy filter.** Small, medium or large, optional. Today
  can show small tasks only (#417).
- **13 more languages**: German, French, Italian, Portuguese, Turkish, Russian,
  Indonesian, Vietnamese, Chinese, Japanese, Korean, Hindi and Bengali, in the
  app and in push notifications. Each one loads on demand. Typing dates in plain
  language still works in Spanish and English only. CI now checks keys,
  variables and plural forms in every language (#418).
- **Paste a list into quick capture** and get one task per line, after a preview.
  Bullets, numbers and checkboxes are left out (#435).
- **"Just one thing" shows the next step** when the task has subtasks, and it can
  be ticked from there (#436). The card can be closed, and opened again from the
  header of Today (#441).
- **Move everything from earlier days at once**, with undo. It does not count as
  postponing, and recurring tasks stay where they are (#437).
- Today is now reachable from the tablet rail and the mobile bar.
- The website is available in the same 15 languages.

### Changed

- **A date in the past is no longer an error.** It shows the date in a neutral
  colour instead of a red "Overdue", and a task that keeps moving offers to split
  it into steps right there instead of counting failures (#412).
- **Streaks forgive one missed day.** Two in a row still end them (#417).
- Bringing a date forward no longer counts as postponing (#412).

### Fixed

- **Confetti, drag and page transitions ignored the Animations switch** and only
  looked at the system setting (#414).
- Six labels showed their internal key instead of a text, among them "Move to"
  in the card menu and "Remove" in the expense detail (#418).
- **Recurring tasks ignored part of their rule.** "Every 2 weeks on Monday" came
  back every week, and a completion just after midnight counted for the day
  before. Dates that do not exist are rejected (#425).
- **Monthly tasks on days 29 to 31 drifted to day 28** after February. They now
  go back to their day, unless the date was moved by hand (#427).
- A recurring task completed from Home Assistant keeps its labels, subtasks and
  size, and a paused one no longer creates the next task (#427).
- **Emptying the trash after 30 days left attachment files on disk** (#429).
- Deleting a solution or a project left the files of its decisions on disk (#434).
- Text limits counted bytes, so a title in Hindi or Japanese was rejected after
  66 characters instead of 200 (#438).
- Creating a project together with its members did not add them (#421).
- The website did not load its scripts, so the language, the theme and the
  screenshots could not be changed (#431).
- Open demo sessions used up the live-sync connections of real users (#424).
- Passwords over 72 bytes get a clear error instead of failing later (#423).

### Security

- **Only the person who created an expense can restore it or delete it from the
  trash**, the same rule as deleting it. Its invite links stop working while it
  is there (#420).
- Push notifications are only sent to public HTTPS addresses (#428).
- Behind a trusted proxy, the client address is the one the proxy adds, and a
  login with an unknown user name takes as long as any other (#423).

## [2.8.12] - 2026-12-26

### Security

- **Clickjacking rested on a header a proxy could rewrite.** The app sent
  `X-Frame-Options: DENY`, and the reverse proxy in front of it replaced that
  with `SAMEORIGIN` on every route. The CSP now states `frame-ancestors 'none'`,
  which proxies pass through untouched, along with `base-uri 'self'`,
  `form-action 'self'` and `object-src 'none'` (#406).
- **`Idempotency-Key` did not protect against concurrent retries.** The key was
  only recorded after the handler had finished, so two simultaneous retries both
  ran it and created the resource twice. The key is now reserved atomically
  before the handler runs: a retry arriving mid-flight gets a 409, a failed
  response frees the key, and a reservation abandoned by a crash is taken over
  after a minute instead of blocking the key for 24h (#397).

### Fixed

- **Writes that never happened were reported as success.** The gamification
  helpers and the expense-split writer discarded the error of every statement,
  and SQLite does not abort a transaction on a failed statement, so the commit
  went through regardless. In the worst case an expense ended up with no
  participants and was marked settled, for money nobody paid. Failures are now
  propagated and turn into a 500 (#395).
- **Duplicate digests when quiet hours ended.** The queue was grouped by
  severity but deleted without it, so a type with two severities produced two
  partial digests, one saying 1 and another saying 2 instead of one saying 3.
  The digest is now consolidated per user and type, keeping the highest severity
  it covers (#396).

## [2.8.11] - 2026-12-26

### Fixed

- **Every static asset and SPA navigation emitted a wide event.** One log line
  per file served, saying nothing beyond that a file was served, which is the
  noise the exclusion list in `docs/logging.md` exists to prevent. The list had
  three entries and 2.8.10 implemented two of them. Successful GET/HEAD
  requests that matched no route are now skipped; a 404, a 5xx or anything
  non-GET reaching the fallback is still logged (#386).

## [2.8.10] - 2026-12-26

### Fixed

- **`request_id` correlated with nothing.** The wide event logged an id that
  never left the process, while chi's `middleware.RequestID` minted a second one
  that nothing read and that was not returned either, so a user reporting an
  error could not be matched to a log line. There is now one id, returned in the
  `X-Request-Id` response header and written to the log, with a test pinning
  that the two agree. An inbound header is ignored rather than echoed (#382).
- **The wide event logged the raw path instead of the route template.** One log
  series per record, carrying ids that were never meant to be kept. It now logs
  `route` as the chi pattern (`/api/attachments/{id}`), read after routing,
  which is the only point where it is known (#382).
- **`user_id_hash` was not hashed.** The one place using the documented field
  name, `internal/push`, passed the raw id, and no hashing helper existed. It is
  now `logger.UserHash`: `u_` plus 12 hex of SHA-256, empty for anonymous
  requests. The wide event uses it too, where it logged a raw `user_id` (#382).
- **A 500 logged at `info`.** The wide event is now `error` level for status
  >= 500, and carries `error_code` from the domain error, so a failed request
  says which error it was and not just that it failed (#382).
- **`SetOutput` and `SetLevel` did not reach child loggers.** Both were copied
  into each `Child`, which made them silently useless on every component logger
  the application actually uses. Root and children now share a sink, which is
  also what made these behaviours testable (#382).

### Added

- **`redact()` in the Go logger.** The PII policy in `docs/logging.md` had no
  implementation after the port: any key passed to a log call went out verbatim.
  No call site was leaking - every key in the module was checked - but the net
  was missing. Redaction is by key (canonical list plus anything containing
  `token`, `secret` or `password`), case-insensitive, inherited by child
  loggers, with a trap-object test and a companion test that legitimate fields
  survive (#382).

### Changed

- **Logs go to stdout**, as `docs/logging.md` states and as the Node server did.
  They were going to stderr (#382).

### Removed

- **The Node backend is gone.** `server/` had not been deployed since the Go
  port landed in 2.8.0: `install.sh` only installs `deltos-go`, the README
  documents `server-go` only, and the last functional commit to `server/src` is
  #327. Everything after it was dependency bumps and CI, including five pull
  requests of type errors in #373-#377 and most of the churn in 2.8.9, all spent
  on code nobody runs. Route parity was verified before removing it:
  `scripts/verify-routes.mjs` reported 117 routes with full parity, and that
  script goes too, since it has nothing left to compare. The `test` CI job and
  the `npm` / `/server` Dependabot ecosystem are removed with it. The code
  remains in the history and in every tag up to v2.8.9 (#379).

### Fixed

- **The nightly backup had not run since the Go swap.** `deploy/deltos-backup.sh`
  executed a Node CLI (`server/dist/backup-cli.js`) that the port removed in
  2.8.0, so `deltos-backup.service` failed with `MODULE_NOT_FOUND` every night
  for two months while the timer reported itself healthy. Backup is now a
  subcommand of the deployed binary, `deltos-go backup <dataDir>`, which cannot
  drift from the script that calls it. There was a `cmd/backup-cli` written
  during the port, but it was never built or shipped, so it is gone: a second
  artefact is a second thing to forget. On-demand backup from Settings was
  unaffected (#380).
- **The updater never refreshed `deploy/` on a flat install.** It replaced the
  binary and `dist/` only, so a fix to the backup script could not reach the
  machine. The capistrano layout already got a fresh `deploy/` with every
  release; the flat one now does too, keeping a timestamped backup (#380).

### Added

- **CI runs the path systemd runs.** The `installer` job builds the binary,
  stages a capistrano layout, executes `deltos-backup.sh` against a real
  database and asserts a copy lands in `backups/`. Four tests cover the
  subcommand itself. The smoke that would have caught #380, `ci-smoke.mjs`,
  drove the Node server, which is exactly the backend that stopped being
  deployed (#380).

## [2.8.9] - 2026-12-26

### Fixed

- **Photo crop saved the wrong framing.** In `PhotoCropDialog`, dragging the
  image to reframe it and then pressing Enter saved the framing from *before*
  the drag. The `keydown` effect closed over a stale `save()` because `offset`
  was missing from its dependencies, while `zoom` being there is what hid it:
  touching the zoom re-registered the listener and picked up the current offset,
  so it only reproduced when panning without zooming. The Save button was never
  affected (#371).
- **Relative timestamps typed against i18next 27.** `relTime` took `t` untyped,
  which broke under the new `TFunction` signature (#357).
- **The release workflow reads `server-go/go.mod`.** It had the Go version
  hardcoded, so a toolchain bump in the module left the release build on the old
  one while CI was already on the new (#355, #360).

### Changed

- **The CI actually checks the frontend and the server types now.** `app/` was
  neither built nor linted on pull requests, and `server/` had a `typecheck`
  script that nothing ever called. Added jobs for both, with
  `eslint --max-warnings=0` and `tsc --noEmit` over `src/` and `tests/`, which
  meant clearing 8 lint errors, 9 lint warnings and 512 type errors first
  (#369, #370, #371, #373, #374, #375, #376, #377).
- **Dependency majors:** `web-push` 4 (namespace import), `cookie` 2 (off the
  removed `serialize`/`parse` aliases), `i18next` 27 with `react-i18next` 18,
  `framer-motion` 15, `vitest` 5 in the server, `hono` 4.13.28, plus the grouped
  minor and patch updates across `app/`, `server/`, `server-go/` and `landing/`
  (#334, #338, #344, #345, #349, #350, #352, #366, #368).
- **Dependabot groups coupled families** so majors stop arriving one at a time
  and breaking each other in sequence, and the workflow actions moved off
  Node 20 (#342, #362).
- **README and landing describe the Go stack**, with a downloads badge and a
  reproducible screenshot pipeline under `scripts/screenshots/` (#331, #332,
  #339).
- Compiled Python bytecode is no longer tracked (#340, #372).

### Security

- `cross-spawn` 7.1.2 (GHSA-ghv9-86vm-4v8m, command injection), `react-router`
  8.5.1 (GHSA-2rq8-3rm6-2w8f, GHSA-qhgm-jj2j-75wj) and `minimatch` 11.0.10
  (GHSA-cf2h-pxjq-68xw) (#335, #336, #337).

## [2.8.8] - 2026-11-10

### Security

- **Dependency updates.** Clears every open Dependabot alert:
  `golang.org/x/crypto` 0.52.0 (15 advisories, 7 critical, in the SSH/FIDO
  code paths), `zod` 4.6.7 in the app, `vite` 8.3.7 and `vitest` 4.1.12, plus a
  `minimatch` override in the app toolchain. `npm audit` is clean in both
  manifests.

## [2.8.6] - 2026-11-09

### Fixed

- **Deployment scripts handle the Go layout.** `install.sh` no longer installs a
  Node runtime and starts `current/deltos-go`. The updater detects the tarball
  format and replaces `dist/` and the binary atomically in both the plain and
  the capistrano layouts, so in-app updates work again since the Go port (#329).

### Changed

- Dependency updates: `golang-jwt/jwt` 5.2.2, `go-chi/chi` 5.4.0 and `zod` 4.6.7.
- `server/package-lock.json` version synced with the package manifest.

## [2.8.4] - 2026-11-09

### Security

- **Expense authorization.** Invite listing, invite creation and revocation,
  moving an expense and deleting its attachments now require the expense creator
  or payer, the same rule already applied by update, archive, unarchive and
  delete. Attachment deletion also accepts the attachment uploader. Reported by
  realtasty via a private security advisory.

## [2.6.52] - 2026-10-19

### Changed

- **Navigation order.** Resumen (what changed) and Hoy (what is due) now come
  before the full task board, and Decisiones sits above Gastos. The new order is
  Resumen, Hoy, Tareas, Periódicas, Decisiones, Gastos, Papelera, applied to the
  expanded sidebar, the collapsed icon rail and the mobile bottom nav. The
  bottom nav has no Hoy entry and keeps Proyectos next to Tareas.

### Internal

- **CI checks the landing build.** A new job installs, typechecks and builds
  `landing/` so the served JavaScript cannot drift from the TypeScript sources.

## [2.6.50] - 2026-10-19

### Changed

- **Server and landing sources are TypeScript.** The backend compiles with
  `tsc` (strict) to `dist/` and the service runs `dist/index.js`; the landing
  scripts compile to the same plain IIFE files, so the HTML does not change.
  Queries are typed at each call site and the Hono context is declared once, so
  routes get `db`, `user` and `demo` typed. No behaviour change: the 291 server
  tests are the same ones, green.
- Deployment follows the compiled entry point: `install.sh`, the Dockerfile, the
  backup timer, the update script and the release workflow.

## [2.6.48] - 2026-10-07

### Changed

- **Scrollable mobile bottom nav (#290).** The mobile bottom nav is now a
  horizontally scrollable row with every section as a direct tab,
  auto-centering the active one. The fixed 6-column grid used to squeeze
  labels and left an empty column when expenses were disabled.

## [2.6.47] - 2026-10-04

### Changed

- **Consistent comment forms everywhere (#286).** The expense detail modal and
  the invite page now use the same stacked comment form already shipped for
  decisions and tasks: the input sits on its own row with the submit button
  below it, so nothing overflows on narrow screens. The expense detail keeps
  the avatar next to the input and right-aligns the submit button; the invite
  page right-aligns its send icon button.

## [2.6.46] - 2026-10-04

### Changed

- **Decision modal readability (#284).** Solution cards now keep the vote and
  the edit button on the title row and let the text use the full width, while
  the choose button (accent color, creator/admin only) floats on the author
  line. Attachments are only visible while editing: the description keeps its
  attachments inside the description editor and each solution keeps its own
  attachments inside its editor, and upload/download/delete controls no longer
  steal the focus from the editing textarea. Propose, close and delete share
  one action row, and both comment forms (decisions and tasks) stack the
  submit button below the input so narrow screens no longer overflow.
- **Closing a decision (#284).** The close action is now a short "Close" label
  with an armed double confirmation, and its confirmation dialog simply states
  the decision will be closed without a chosen solution (the "may not be the
  most voted" note stays only on the choose dialog).
- **Settings on mobile (#285).** The mobile header now links to Settings where
  the theme toggle used to be, and the header theme toggle is removed (theme
  stays in Settings > Appearance). The bottom navigation goes back to six
  items. Desktop is unchanged.

## [2.6.45] - 2026-10-03

### Fixed

- **Upgrade crash on existing databases (#282).** v2.6.44 created the new
  gam_points_ledger index inside the schema template, which runs before the
  migrations; upgrading an existing database failed at startup with
  "no such column: decision_id" and the service crash-looped. The index is
  now created by the migrations (idempotent, covers fresh and existing
  installs), with a regression test so it cannot ship in the schema again.
  Fresh installs were never affected.
- **Project icon fallback (#272).** Projects whose stored icon name is not in
  the catalog (e.g. "folder" from old installs) rendered the raw name as
  overlapping text; unknown names now fall back to a neutral folder icon and
  legacy emoji values keep rendering as before.

## [2.6.44] - 2026-10-03

### Added

- **Decisions section (#270).** Collaborative problem solving: any member raises
  a decision, everyone refines the description and comments, members propose
  solutions, each member casts one advisory vote, and the creator picks the
  winning solution (or closes without one). Live updates over SSE, markdown
  descriptions, comment thread and activity events included.
- **Decision attachments (#279).** Attach images, plain text files and PDFs to
  a decision or to individual solutions. Uploads validate type and size,
  downloads are restricted to project members, and uploader or admin can
  delete.
- **Decision points (#280).** The author of the chosen solution earns +8
  points and casting a vote earns +1 (once per decision, moving the vote does
  not repeat). Reopening or choosing another solution reverts the points.
  Integrated with the existing points ledger, weekly karma, streaks and the
  rewards history.
- **Accent hover on dialog close buttons (#278).** The X that closes any
  dialog now tints with the accent color on hover.

### Changed

- **Single-field solution input (#275).** Proposing a solution is now one
  field: the first line becomes the title (rendered larger and uppercase when
  there is more text) and the rest the description.
- **Edit only your own solutions (#276).** Solution authors get an inline
  editor with the same single-field pattern; clicking outside closes the
  editor, saving when changed.
- **Animated vote reordering (#277).** Moving your vote toggles the thumbs-up
  immediately and animates the affected solution to its new rank, respecting
  reduced-motion preferences.

## [2.6.40] - 2026-09-19

### Fixed

- **Session no longer dies when the browser or WebView updates (#251).** The
  stored User-Agent fingerprint is refreshed instead of destroying the session,
  so PWA users stop being logged out after a browser or Android System WebView
  update.
- **Sliding session expiration (#251).** When less than half of the 30-day TTL
  remains, the session extends and the cookie is re-issued, so active users are
  no longer logged out on a fixed schedule.

## [2.6.41] - 2026-10-03

### Added

- **Today view (#254).** A new Today view groups overdue, due and completed
  tasks so the daily standup with the board starts on one screen.
- **Keyboard shortcuts for the board (#256).** Navigate and act on the board
  from the keyboard, with a help overlay listing every binding.
- **Anti-procrastination flag (#255).** Tasks that keep slipping their due
  date get flagged, so repeatedly postponed work stops hiding in the board.

### Changed

- **Compact task cards (#258).** Task cards are decluttered and the project
  name moved next to the priority; the task modal height now fits its content
  instead of stretching.
- **Dependency refresh (#259).** Routine stack review: React 19.3, Vite 8.3,
  eslint 10, lucide-react 1.x, framer-motion 14, i18next 26.4 and the native
  TypeScript 6 toolchain. No behaviour changes; build, lint, the server suite
  and npm audit all stay green.

## [2.6.42] - 2026-10-03

### Changed

- **Bigger update dialog (#266).** The in-app update dialog now opens
  near-viewport on desktop with the release notes in a scrollable area that
  grows to fill it, markdown section headers rendered bold, and the
  confirmation actions pinned to the bottom. Mobile keeps the compact sheet.

## [2.6.43] - 2026-10-03

### Fixed

- **Update dialog sized to the Pulse reference (#268).** The update dialog no
  longer fills the screen: about 800x600 on desktop with the release notes
  scrolling inside, and the page behind is now clearly blurred instead of
  just dimmed.

## [Unreleased]

## [2.9.0] - 2027-01-01

## [2.6.38] - 2026-09-14

### Added

- **Passive gamification (#246).** Moving a task to Done awards points (5 base +
  priority bonus: high +5, medium +2, low +0). A points badge in the top bar
  opens a panel with weekly karma, streaks, a real-life rewards catalog and a
  recent activity history. Canvas confetti celebrates completions while
  respecting prefers-reduced-motion.
- **Revert on undo.** If a task is moved out of Done, its points are reverted;
  moving it back to Done reactivates the same ledger entry instead of creating
  duplicates. This keeps points aligned with the real completion state.
- **23-hour anti-farming.** The same task cannot create a second point entry
  within 23 hours.

### Changed

- **Task modal hover states.** Close button, tabs and footer buttons (archive,
  delete, cancel, save) now have clearer hover feedback with transitions.

## [2.6.36] - 2026-09-14

### Added

- **Task references (#241).** Typing `[[CASA-1]]` in a task description or
  comment renders a clickable chip that opens that task. Unresolved ids stay as
  plain text. The link works case-insensitively and does not interfere with code
  blocks.

## [2.6.34] - 2026-09-13

### Added

- **Markdown in descriptions and comments (#225).** Task descriptions, task
  comments and expense comments render GitHub-flavored Markdown: emphasis,
  lists, inline code and links. Raw HTML is not interpreted, so a script in the
  text cannot run, and links open in a new tab without a referrer. Existing
  plain-text descriptions keep their line breaks. The description shows the
  rendered preview when the field is not focused, and the raw source while
  editing.

## [2.6.32] - 2026-09-13

### Added

- **Short task ids (#226).** Every task gets a short id, unique per project and
  derived from the project name (`CASA-1`). It shows on the card and in the task
  detail, and copies with one click. Existing tasks are backfilled by project in
  creation order.

### Changed

- **Unified task modal (#219).** Creating and editing a task now offer the same
  fields, including the description when creating. Tasks can live in a "No
  project" inbox. The details tab is reorganised into four rows, "Column" is
  renamed to "Stage" and uses the same selector in both places, the recurrence
  field puts the unit in a dropdown, and the assignee defaults to the current
  user when creating.

## [2.6.30] - 2026-09-13

### Added

- **Global search (#223).** Find a task from anywhere with Cmd/Ctrl+K, or from
  the search button in the sidebar and the mobile header. It matches the title,
  the description, the assignee, the project and the labels of the tasks in the
  projects you belong to, and picking a result opens it.

## [2.6.28] - 2026-09-13

### Added

- **Trash view and undo (#224).** Deleted tasks and expenses can be recovered.
  A Trash view lists them with their deletion date and a restore action, and
  deleting a task or an expense raises a toast with an Undo button. The server
  already kept them for 30 days; now the app can reach them.

## [2.6.26] - 2026-09-13

### Fixed

- **Database backup (#228).** Backups now take a consistent snapshot with the
  SQLite online backup API, so they no longer depend on the `sqlite3` CLI and
  no longer fall back to copying the database file, which could miss commits
  while the database runs in WAL mode. The daily systemd timer used a separate
  script that did a plain file copy; it now runs the same code. Each backup is
  checked with `PRAGMA integrity_check` and against the source row counts
  before it is kept.

## [2.6.24] - 2026-09-02

### Added

- **Task archiving (#200).** Done tasks older than 3 days are archived
  automatically (on boot and hourly, with SSE broadcast). Manual archive from
  the card, the mobile move sheet and the task detail; archived tasks are
  hidden from the board and revealed by a "Show archived" toggle under the
  Done column. Unarchiving grants a fresh 3-day window and moving an archived
  task reactivates it. Project counters ignore archived tasks.
- **Expense archiving (#203).** Same mechanics for paid expenses: 3-day
  auto-archive, manual archive (creator or payer), show-archived toggle under
  the Paid column. Money summaries keep counting archived expenses: archiving
  cleans the board, not the history.

### Changed

- **Wider task modal on large screens (#201).** The detail panel scales up to
  `max-w-4xl` on 2xl viewports (896px at 1920, up from 672px).
- **Scalable filter bar (#202).** The Project and Label filter groups are now
  multi-select dropdowns with a selected-count badge, a search box past 8
  items and per-group clear; the popover is anchored to the viewport so the
  collapse wrapper cannot clip it. Person and Priority remain chips.

### Internal

- New `archived_at`/`done_at` columns on tasks and expenses (auto-migrated;
  `done_at` self-heals from `updated_at` for pre-migration rows). Positions
  are sequenced among active cards only. New endpoints
  `POST /api/{tasks,expenses}/:id/{archive,unarchive}` with 422 codes when
  the item is not done yet. Server suite 202/202, Playwright E2E 36/36.

## [2.6.22] - 2026-08-30

### Security

- **Timing-safe login.** `verifyLogin` now runs bcrypt against a dummy hash
  when the username is not found, preventing timing-based user enumeration.
- **Placeholder detection at startup.** The config validator rejects
  `.env.example` placeholder values (`cambia`, `changeme`, `example`, etc.)
  with a fail-fast error before the server starts listening.
- **Service worker bypass window.** After a new SW activates, all requests
  bypass cache for 30 seconds to ensure fresh assets are served post-deploy.

### Added

- **Shared Skeleton components.** `SkeletonList`, `SkeletonBoard`, and
  `SkeletonCard` with shimmer animation and `aria-hidden="true"`. Respects
  `prefers-reduced-motion`.
- **Shared EmptyState component.** Three variants (`empty`, `no-results`,
  `error`) with enforced icon-title-description-hint-CTA composition order
  and proper ARIA roles (`alert` for errors, `status` for no-results).

### Changed

- BoardPage, ExpenseBoard, and ActivityFeed now use the shared Skeleton and
  EmptyState components instead of ad-hoc `animate-pulse` blocks.

## [2.6.20] - 2026-08-29

### Fixed

- **Add Umami analytics tracker to the landing page (#196).** The landing now
  reports page views to `stat.domatix.com` so visits appear in Umami.

## [2.6.19] - 2026-08-28

### Changed

- **A failed update check is no longer silent (#181).** The server status now
  tells apart "up to date" from "could not check" (the shared GitHub rate
  limit used to degrade quietly into no-news), and the manual check in
  Settings explains the cause and when to retry.

## [2.6.17] - 2026-08-28

### Added

- **Updating now shows what changes and how far along it is (#189).** Clicking
  "Update now" opens a wizard with the current → latest version pair, the
  release notes as a changelog list, named steps (checking, downloading,
  verifying, installing, restarting) with a progress bar, and automatic reload
  once the server comes back. The update script reports its step to the data
  dir at every stage, and a new admin endpoint serves it with a staleness
  window so a dead run is never reported as in-flight. Failures keep the
  guarantees from #180: an expired session is explained instead of silently
  redirecting to login.

### Fixed

- **Another date-dependent recurrence test stopped exploding at midnight.**
  The integration test that moves a recurring task to done anchored on a fixed
  future date; it now computes its dates relative to the clock (same family as
  #182).

## [2.6.15] - 2026-08-27

### Changed

- **The update ribbon now appears on every view (#186).** The "new version
  available" check used to run only from the Settings page, so a published
  release stayed invisible everywhere else. The Layout now runs the check for
  admins on any view against the server endpoint (which compares the deployed
  marker with the latest stable release and caches the answer for five
  minutes), removing the browser-side GitHub call that the shared rate limit
  could silence. The banner is now a prominent solid banner when there is
  something to install, and it remains dismissible per version.

## [2.6.13] - 2026-08-27

### Fixed

- **The update banner no longer fails silently when the apply request errors
  (#180).** If the session cookie has expired, clicking "Update now" used to
  trigger a quiet redirect to the login page with no explanation while the
  update appeared to do nothing; the banner now keeps the error local,
  explains that the session has expired (with a reload button that lands on
  the login screen) and leaves the retry button available for any other
  failure. This was the real cause behind the "in-app update does nothing"
  report: the apply POST never reached the endpoint (401), and the update
  chain itself (flag, systemd path unit, root service) was healthy all along.

## [2.6.11] - 2026-08-23

### Security

- **Expense invite tokens are stored hashed only (#166).** The capability
  token is returned once at creation and only its SHA-256 hash is persisted;
  the plaintext column and the token retrieval endpoint are gone (a migration
  clears previously stored plaintext tokens), and the frontend drops the
  per-invite copy button (copying happens at creation).
- **Login rate limit can no longer be bypassed by spoofed X-Forwarded-For
  (#167).** The client IP for the login lockout now comes from the socket by
  default; the X-Forwarded-For header is only honored when `TRUSTED_PROXY` is
  configured and the direct peer matches it.
- **Session signing secret moves out of the database (#168).** `SESSION_SECRET`
  is now required from the environment in production (config validation); the
  automatic persistence in the database kv store remains as a development
  fallback only.
- **Task attachments respect project membership (#169).** `GET
  /api/attachments/:id` requires the requester to be a member of the task's
  project (404 to avoid revealing existence).
- **Home Assistant API routes respect project membership (#170).** The bearer
  token can only create tasks in projects of the configured user and only
  complete tasks in those projects.
- **HA token hash is compared in constant time (#171).** `crypto.timingSafeEqual`
  replaces the plain string comparison.

### Fixed

- **Profile update with `expenses_enabled` crashed with a SQLite bind error
  (#172).** The boolean is now coerced to 1/0 before binding.

### Changed

- **gitleaks ignore for test fixture credentials.** Add `.gitleaksignore` for
  the plaintext test password in `server/tests/auth.test.js` (not a production
  secret); the repo had no gitleaks ignore or CI scan yet.

## [2.6.9] - 2026-08-22

### Changed

- **Narrower project edit panel on desktop (#163).** The inline edit panel on
  the Projects page now spans about 2/3 of the usable width on large screens
  instead of the full grid.
- **Save button fits its content (#163).** The "Save changes" button in the
  project form no longer stretches across the whole form; it now sizes to its
  content.

## [2.6.7] - 2026-08-22

### Added

- **Natural language task creation (#152).** When creating a task, typing the
  title triggers a debounced parse that detects a due date and/or a recurrence
  from the text (Spanish and English), suggesting to fill the fields: "change
  the water filter every 6 months", "take the trash out every Monday and
  Tuesday", "review the car tomorrow", "pay the bill in 3 days". The temporal
  part is stripped from the title. Deterministic parser, no LLM.
- **Subtasks with automatic reset (#153).** Tasks can have nestable subtasks.
  Subtasks are added, toggled, edited inline and deleted from the task detail.
  When a recurring task is moved to done, its subtasks are copied to the next
  instance with done=0 (automatic reset), preserving nesting.
- **Home Assistant integration (#155).** Exposes tasks to Home Assistant over a
  REST API with a revocable bearer token, consumed natively by HA via a REST
  sensor (pending count) and rest_command (create/complete) - no custom HACS
  integration. Admin panel in Settings to generate/revoke the token and pick
  the user for the list.

### Fixed

- **Home Assistant panel i18n keys (#155).** The panel keys were nested under
  `settings.admin.ha.*` but referenced as `settings.ha.*`, so i18next showed
  the raw key instead of the label.

## [2.6.6] - 2026-08-22

### Added

- **Task recurrence with adaptive scheduling (#154).** Tasks can now repeat
  (daily, weekly or monthly, with optional specific weekdays). A recurrence
  config is set in the create and detail modals: frequency, interval, days of
  the week and how the next date is computed. Two modes are available:
  - **From due date:** constant cadence, the next instance is scheduled from
    the previous due date (e.g. always on a fixed weekday).
  - **Adaptive:** the next instance is scheduled from the real completion date
    using the median of the actual completion intervals of the series, falling
    back to the configured interval when there is no history yet.
  When a recurring task is moved to done, the next instance is created
  automatically in the To-do column with its computed due date, keeping the
  completed instance in history. Recurring tasks show a repeat badge on cards.

## [2.6.5] - 2026-08-15

### Added

- **Mobile slide transition between views (#146).** On phones, switching
  sections through the bottom navigation now slides the content in the
  direction of travel (forward/back based on nav order) while the header and
  bottom nav stay fixed. Built on the View Transitions API with a fallback to
  plain navigation where unsupported; respects `prefers-reduced-motion` and
  the in-app reduce-motion toggle. Re-tapping the active tab keeps the
  scroll-to-top behavior without a transition.
- **Automatic expense stage transitions and invites (#113 #128).** Creating an
  invite moves the expense from "New" to "In progress"; paying the last share
  (or last invite) completes it, and revoking invites reopens it. Invites can
  also be created from the create-expense flow, with a warning when shares
  plus invites exceed the total.

## [2.6.4] - 2026-08-13

### Added

- **Summary screen with reminders (#144).** The "Activity" entry in the main
  navigation is now **Summary**, a screen that surfaces what needs doing and
  what needs paying, ordered by urgency. It has two tabs:
  - **Reminders**: open tasks grouped by urgency (overdue, due today, next 7
    days, then no-date high-priority ones), sorted by due date then priority,
    plus the expenses where you owe unpaid shares and where others owe you
    unpaid shares on expenses you paid, with the pending amount of each.
  - **Activity**: the previous global activity feed, extracted into a reusable
    `ActivityFeed` component and still available at the `/activity` route.

## [2.6.3] - 2026-08-13

### Fixed

- Installed PWA stayed locked in portrait orientation on tablets: the manifest
  forced `portrait`; now `any` so the app rotates with the device. Also bump
  the SW cache version so installed PWAs pick up manifest changes. (#142)

## [2.6.2] - 2026-08-12

### Added

- **Touch drag and swipe on the mobile board (#136, #137).** On the board and
  the expense board you can now hold a card and drag it to another stage, or
  swipe a whole stage to move between columns. Dragging past an edge advances
  to the next stage live, so you can skip several columns without lifting your
  finger. Cards are always mounted on a horizontal track, so nothing
  re-renders mid-drag and the transition animates like switching desktop
  spaces. The release also brings icon-only task tabs on small screens and a
  compact board header on mobile.

### Fixed

- **Stuck floating card on repeated drags.** Grabbing the same card twice in a
  row could leave a phantom clone pinned to the screen. The cleanup now
  re-attaches its listeners and each gesture removes its own clone, with a
  watchdog and a global sweep as safety nets.

### Thanks

- **To whoever tested this on a real phone.** Touch gestures do not behave like
  the synthetic tests: the browser cancels streams, the PWA does not fire what
  Chrome does, and a passing Playwright run means nothing until the same finger
  tries it on the device. This feature cost a full day of on-device debugging,
  instrumented overlays on the phone screen, and patient feedback loop. It is
  the most expensive feature in the project so far, and it would not have
  shipped without it.

## [2.4.0] - 2026-08-09

### Added

- **Project sharing and membership (#50).** Projects now have members. A
  personal project is simply a project with no other members, and you can share
  a project with one or more specific people. Only members can see a project
  and its tasks; creating or editing tasks requires membership, and the assignee
  must be a member of the project. Existing projects are migrated so nobody
  loses access on upgrade. Owners manage members from the project form; other
  members get read-only project settings.
- **Board scope filter (part of #50).** An "All / Mine / Others" control on the
  board to focus on tasks assigned to you, to others, or all. Cards always show
  the assignee, so it is clear whose task it is without greying the shared board.
- **More project icons (#52).** The project icon picker ships ~25 additional
  curated Lucide icons (tools and maintenance, money and admin, travel and
  outdoors, tech and media, family and leisure).

### Changed

- **Sidebar entry to Projects (#51).** The tiny `+` text link next to the
  Projects section is now a clear icon button with a tooltip, and the section
  label is clickable too.

## [2.3.3] - 2026-08-08

### Fixed

- **In-app "Update now" works again.** The apply used to run the update script
  from inside the sandboxed service, which cannot write /opt/deltos or restart,
  so it failed with 500. It now writes a flag file in the data directory; a
  systemd `.path` unit watches it and starts the root update service on demand.
  The apply is asynchronous: the page polls the server version until it changes.

### Thanks

- To **Carlos Nebot**, whose feedback on the installer and demo shaped this
  whole 2.3 line: the dry-run honesty, the read-only demo behind a login
  button, and the long list of update-flow bugs that turned out to be hiding
  behind "Update now".

## [2.3.2] - 2026-08-08

### Fixed

- **Update script no longer deletes .env on the flat layout.** The flat-layout
  branch replaced the whole `server/` directory, wiping the local `.env`
  (DATA_DIR, PORT, VAPID) and crash-looping the service after an update. It now
  replaces only the code (src, node_modules, package.json) and leaves `.env`
  and other local files untouched.

## [2.3.1] - 2026-08-08

### Fixed

- **In-app update apply flow** (three bugs that prevented "Update now" from
  ever succeeding): the update script aborted on the flat layout because `$TS`
  was used but never assigned under `set -eu`; the checksums.txt download hit a
  stale CDN cache right after a release shipped (now fetched with a
  cache-buster); and the installer wrote `Restart=on-failure`, which does not
  restart on the apply's clean `process.exit(0)` (now `Restart=always`).

## [2.3.0] - 2026-08-08

### Changed

- **Demo is now a read-only database behind a login button.** Previously demo
  was a global toggle in the production database (defaulting on) with a fully
  writable demo database; after an update a user could land on the demo data
  and think their own was gone. Now every mutation on a demo session is
  rejected with `403 DEMO_READ_ONLY`, browsing and logout still work, and the
  admin toggle only controls whether the demo button is visible on the login
  screen (no persistent state that can be left on by mistake).

### Fixed

- **Installer `--dry-run` now tells the truth about timers.** It used to
  announce the weekly update timer even when the installed release did not
  ship it. The dry-run and the real install now agree, by gating each timer on
  whether its script is bundled in the release tarball. The weekly update
  timer scripts now ship in the release too.

## [2.2.0] - 2026-08-07

### Added

- **Icon picker for projects**: when creating or editing a project, instead of
  typing an emoji you pick from a curated catalogue of **63 Lucide icons**
  (home, household chores, garden, transport, office, everyday objects, food,
  family/leisure and tech). Icons are monochrome and follow the light/dark
  theme.
- **Compact picker**: the icon is a button next to the name; clicking it opens
  the selection, and choosing one closes it leaving the picked icon in place.
- **Monochrome icons in the board selector** in the top bar and in the project
  selector when creating a task (replacing native `<select>` elements, which
  could only show colored emojis).

### Changed

- Existing projects with an emoji (e.g. 🏡) migrate to their equivalent icon
  (`home`); any legacy emoji still renders as text (compatibility).

## [2.1.0] - 2026-08-07

### Added

- **Edit and delete projects from the Projects view**: every card has actions
  to edit (name, emoji, color with the prefilled inline form) and to delete,
  with confirmation.
- **Edit and delete projects from their board**: the header actions button
  opens the edit form directly and, at the bottom, offers deleting the project
  with confirmation.

### Changed

- **Shared project form** (`ProjectForm`): the Projects view and the board use
  the same create/edit component, with the same fields and validation.
- **Board actions button**: from a dropdown menu to direct editing, with a
  sliders icon, placed to the right of the open-tasks counter.
- **Delete warning**: explains that the project's tasks, comments and
  attachments are removed too, and suggests moving tasks to another project
  first if you want to keep them. The confirm button is now pastel red with
  centered text.

### Thanks

- To **Carlos Nebot** for the feedback.

## [2.0.0] - 2026-08-06

### Changed

- **Build toolchain migration**: Vite 7 → 8 (Rolldown), @vitejs/plugin-react 4 → 6, Tailwind CSS 3 → 4 (CSS config via `@theme`, Vite plugin `@tailwindcss/vite`).
- **React Router 7 → 8.3.0**: imports migrated from `react-router-dom` to `react-router`.
- **Backend**: Hono 4.12 → 4.13, better-sqlite3 13.0.2 → 13.0.3, @hono/node-server 2.0.12 → 2.1.0, i18next 25 → 26 (frontend).

### Fixed

- **HIGH vulnerability (CSRF in RSC mode)**: GHSA-qwww-vcr4-c8h2, affecting react-router 7.12.0–8.2.0; fixed by react-router 8.3.0.
- **Real body cap on `/api/*`** (`hono/body-limit`): the previous check relied on `Content-Length` and could be bypassed with chunked bodies; both are now covered.
- **Minimum password length 10** in signup, user creation, password reset and password change (previously 6), aligned with the rest of the stack.

## [1.9.2] - 2026-08-01

### Added

- Horizontal AdminBar with update status (release check), demo, automatic backups with export and timer.
- About screen with real versions and uptime.

### Changed

- Settings cards reordered; AdminBar accent; simplified backups (3 days); users with active status.

## [1.9.1] - 2026-07-31

### Added

- Canonical "My profile" card with email icon, language, password, notifications and logout.
- Editable display name and working email in the profile.
- Subtle radial background from the accent; Appearance/Labels cards at 50/50 with equal height.

### Fixed

- Redirect to login on `CSRF_INVALID` so the app does not get stuck.

## [1.9.0] - 2026-07-30

### Added

- `PhotoCropDialog` to attach images with cropping.

## [1.8.0] - 2026-07-29

### Added

- Audit log.
- Rate limiting.
- Soft delete (trash).
- Data export.
- Session fingerprint.
- Mutation idempotency.

## [1.7.0] - 2026-07-28

### Added

- Server settings (backups + attachment limits).

### Fixed

- CSRF token, MIME whitelist, session invalidation on password change.

## [1.6.1] - 2026-07-27

### Fixed

- `PATCH` on labels/projects no longer resets fields with default values.

## [1.6.0] - 2026-07-27

### Added

- Label management.
- Canonical layout for Settings/Activity/Projects.
- Anti-black-screen protection on deployments.

## [1.5.0] - 2026-07-26

### Added

- API error envelope, JSON log-ops, Node 24 and accent picker.
- Interactive port dialog on fresh installs.
- Installer resource pre-flight (disk/memory/free port).

## [1.4.0] - 2026-07-25

### Added

- Web Push (VAPID) notifications for task activity.

## [1.3.0] - 2026-07-24

### Added

- Admin user management, update checker and offline PWA (webapp-shell gap).

## [1.2.0] - 2026-07-23

### Changed

- Project renamed from Nido to **Deltos**.

### Fixed

- `deltos_session` cookie and release tarball patterns renamed correctly.

## [1.0.0] - 2026-07-22

### Added

- One-liner installer and release pipeline (pre-built node_modules per architecture).
- Unified webapp shell (collapsible sidebar, rail, topbar, DemoBanner).
- Canonical tokens with compact density and reduce-motion.
- EN/ES README with AGPL-3.0 license.
- First stable public release of the Kanban PWA (formerly Nido).
