# Axiaway: handoff

Written on 27 December 2026. Use this to continue the project somewhere else: on another computer, with another developer, or in a new AI session.

The first part is for the founder, in plain words. The technical part starts at [For the developer or AI assistant](#for-the-developer-or-ai-assistant).

## 1. What Axiaway is

Axiaway is a navigation app for Iraq, like Waze, but it never talks. It shows the way on the screen. People report traffic jams, accidents, police, hazards, checkpoints and closed roads, and others see them. Taxi drivers and riders also find each other: a driver posts tomorrow's trips, a rider books a seat, and they agree the price in chat. The app works in English, Arabic and Kurdish (Sorani).

## 2. Your request, in your own words

> I want to make a app like waze but i have some ideas that is different from the original waze app i want the same things as waz but without the talking just showing the way and connecting with others that have the app and knowing where there is a traffic jam or something like that just like waze but the different is what i want a part that taxi drivers and normal people find each other the driver sets his home location or work location and the user can see who is close to him so maybe 3 4 users chat with him and book him for the next day its better like that so that they don't get out of the house empty handed the drivers and the users can get a cheaper and faster ride like that do you have any questions if not start making the app and when every thing is done we will do the data base and server and this thinks just tell me how much will something like this cost as you work on making the app and also make the app secure very good looking smooth and user friendly any questions?

## 3. What you decided

- The app is for **all of Iraq**.
- Three languages: **English, Arabic and Kurdish (Sorani)**.
- Rider and driver **agree the price themselves in chat**. The app never touches money.
- **No prices** are shown on driver or trip lists.
- **No voice.**
- The working name was Waymate. You renamed it **Axiaway** on 27 December 2026.

All product rules are in [SPEC.md](SPEC.md), section 4. It also says that only licensed taxi drivers may offer rides.

## 4. Where things stand today

- **The app is finished on demo data.** Every screen works, but the drivers, trips, messages and reports are made up.
- **It has not been tried on a real iPhone or Android phone yet.** It was tested by automatic tests and in a web browser.
- **The server and database are written and tested, but not online.** So real people cannot use the app yet.
- **No accounts have been opened** (Apple, Google, Supabase, a domain, SMS or WhatsApp). **No real passwords or keys exist.** The passwords in the setup steps below are practice values for your own computer.
- **Demo page:** https://claude.ai/artifact/KKjRZCwrAfrRsJxg5ihNRK. It still shows the old name, Waymate. The same demo with the new name is in the second zip (`axiaway-web-demo`).

**Please check the demo page's sharing.** It was made as a private page for you. When we checked on 27 December 2026, it was set to **public**: anyone who has the link can open it. It holds only made-up data. If only you should see it, open the page and change its sharing to private.

## 5. What is left, in order

All amounts come from [COSTS.md](COSTS.md). They are estimates and prices change.

| Step | What happens | What you need to give or do |
|---|---|---|
| 1. Keep the project safe | Save the zip in two places (see section 7). | A few minutes. |
| 2. Answer the open questions | See section 6. Check the name before you pay for anything with the name on it. | Your answers. |
| 3. Try it on real phones | A developer installs test versions and fixes what breaks. Arabic and Kurdish speakers read the texts. | An Android phone and an iPhone ($0-$600 if you need to buy them). A free Expo account (the service that builds the app). A Google Maps key, which needs Google billing and a bank card; Google may not accept Iraq (COSTS.md, sections 4 and 7). For the iPhone: an Apple developer account. |
| 4. Company and store accounts (start early, they are slow) | Register a company, ask a lawyer the questions in COSTS.md section 7, open the store accounts. | Company about $1,000-$3,000. Lawyer about $300-$1,500. D-U-N-S company number: free, up to 30 days. Apple $99 a year. Google Play $25 once. |
| 5. Put the server online | The database, the server, a web address for it, backups, and private storage for driver documents. | Accounts for Supabase (database) and a server host, a domain (about $11 a year), a bank card. |
| 6. Login codes | Send sign-in codes by WhatsApp, with SMS as backup. **The sending part is not written yet.** | A WhatsApp Business or OTPIQ account and an SMS company. Registering the sender name takes 5-10 working days. |
| 7. A page to approve drivers | **Not built.** Without it, a driver can become "verified" on the real server only if a developer edits the database by hand. Riders see verified drivers only, unless they change the filter. | Say who checks the documents, and how fast. |
| 8. Notifications | Messages that pop up when the app is closed. **Not built.** | A free Firebase account and the Apple account. |
| 9. Our own route and search server | The free public map services used now are not for real users. **Not set up.** | About $7-$48 a month. |
| 10. Publish | Store pages, terms and privacy policy, a support email, a web page to delete an account, a security check, then a small test in 1-2 cities. | Your approval, the lawyer, test drivers and riders. |
| 11. CarPlay and Android Auto | **Not built.** Rough estimate: 80 to 140 hours of work for both. It is not part of the costs below. | Decide later if you want it. |

**Money in short:**

| | Estimate |
|---|---|
| One-time launch basics (accounts, company, lawyer, domain, test phones) | about $1,400-$6,400 |
| Finishing the work, with Claude and a part-time developer | about $1,200-$5,100 |
| Finishing the work, with a freelancer or an Iraqi agency | about $1,500-$19,000 |
| Each month in the pilot (about 1,000 users), including developer and ads | about $600-$2,700 |
| The technical bills alone, in the pilot | about $50-$140 a month |

COSTS.md also gives the numbers for 10,000 and 100,000 users.

## 6. Questions still open for you

1. **A test server database.** May we create a free Supabase test project in Frankfurt (Germany) and connect a test version of the app to it? Nothing is created until you say yes. The free plan has no backups and pauses after a week without use, so it is only for testing.
2. **The name.** Please ask a trademark lawyer to check "Axiaway". Axway is an existing software company with registered trademarks, and the names are close. Do this before publishing: the app's store ID (`com.axiaway.app`) cannot be changed after it is published.
3. **The domain** (your web address). Do you want to buy it? About $11 a year for .com. On 27 December 2026 nobody had registered axiaway.com, axiaway.net or axiaway.app. That can change any day.

More questions come later, for example police reports, where data is stored and pilot cities. They are listed at the end of [BACKEND_PLAN.md](BACKEND_PLAN.md) (section 15).

## 7. Keeping your project safe

- There is **no copy on GitHub** and no useful history of changes. **The zip is your master copy.**
- Keep it in two different places, for example your computer and a cloud drive or a USB stick.
- After any change, make a new zip with the date in its name. Keep the old ones.
- Later, ask a developer or AI assistant to put the project on **GitHub as a private repository** (an online folder that keeps every version). The steps are at the end of this document.
- Never send passwords or keys in a chat, and never put them inside the project folder you share.

## 8. Continuing with an AI assistant

1. Unzip the file.
2. Open the folder called **axiaway** in an AI tool that can read files and run commands (for example Claude Code).
3. Copy this as your first message:

```text
This folder is Axiaway, my app. I am the founder. I am not a developer and English is
my second language, so please use short, plain sentences.

First read docs/HANDOFF.md, CLAUDE.md and AGENTS.md, and follow the project rules.
Read other documents only when the task needs them. Some rules in CLAUDE.md are for
several agents working at the same time.

Please keep AI usage low: work alone, do not start helper agents or large reviews
unless I agree, and do not read the whole project again.

Check that the app still works (the steps are in docs/HANDOFF.md). Then tell me in a
few lines what the next step is and what you need from me. Ask me before you create
accounts, spend money or put anything online.
```

The old chat is also in the zip, as `documents/conversation.html`. You do not need to give it to the AI: what matters from it is written in this folder.

---

## For the developer or AI assistant

### 9. Set up on a new computer

The commands are for a Mac or Linux terminal. On Windows, use WSL (Linux inside Windows). The app and server commands below were tried on 27 December 2026 on Linux with Node 22.23.5, in a clean copy of the project. Installing Node.js and PostgreSQL themselves, and anything marked "not tried", was not.

#### The app (do this first)

You need **Node.js 22.13 or newer (22.x), or 24.3 or newer (24.x)**, npm, and an internet connection. Open a terminal in the `axiaway` folder.

| Step | Command | It worked if |
|---|---|---|
| 1 | `node -v` | It shows a version in the range above. |
| 2 | `npm install` | It ends with "added ... packages", and `public/maplibre-gl-worker.mjs` exists. |
| 3 | `npm run typecheck` | No error lines. |
| 4 | `npm test` | "Tests: 933 passed, 933 total". A warning about a worker that "failed to exit gracefully" did not fail the run. |
| 5 | `npm run lint` | No error lines. |
| 6 | `npx expo start`, then press `w` | The app opens in the browser (usually http://localhost:8081) on "Choose your language". |

- To sign in on the demo, type any Iraqi mobile number (for example 0770 123 4567). The demo shows the code on screen; press "Fill".
- To skip sign-in, open `http://localhost:8081/?wm_demo=1`. Add `&driver=1` to see the driver side.

#### On a phone (not tried: needs accounts)

Read [README.md](../README.md), "Native maps and development builds" and "EAS build profiles". `npx eas-cli@latest build --profile preview --platform android` makes an installable demo `.apk`. Watch for these:

- Android maps stay blank without `GOOGLE_MAPS_ANDROID_KEY`. For cloud builds, set it as an EAS environment variable; `.env.local` is only for builds on your own computer.
- `app.config.ts` is a dynamic config, so EAS cannot write its project ID into it. Add `extra.eas.projectId` by hand when EAS asks.
- EAS expects a Git repository and offers to create one.
- The `production` profile in `eas.json` sets `EXPO_PUBLIC_BACKEND=live` but **no `EXPO_PUBLIC_API_URL` yet**. Add it, and your own route and search addresses (`EXPO_PUBLIC_OSRM_URL`, `EXPO_PUBLIC_PHOTON_URL`).

#### The server (after the app)

The server uses code and packages from the app, so step 2 above must be done first. Without it, the server stops with "Cannot find module 'zod'".

1. Install PostgreSQL 16 with PostGIS and make sure it is running. Ubuntu: `sudo apt-get install postgresql-16 postgresql-16-postgis-3`. macOS (not tried): see [backend/README.md](../backend/README.md).
2. Install and create the local database:

   ```bash
   cd backend
   npm install
   npm run db:local        # on a Mac with Homebrew you will likely need: PSQL_ADMIN=psql npm run db:local
   ```

   It worked if it ends with "Ready: DATABASE_URL=...". This creates a database account `axiaway` with the password `axiaway` and full rights. **Use it only on your own computer, never on a server.**

3. Start the server:

   ```bash
   DATABASE_URL=postgres://axiaway:axiaway@127.0.0.1:5432/axiaway_dev \
   AXIAWAY_PEPPER=local-dev-pepper-change-me-0123456789 \
   CORS_ORIGINS=http://localhost:8081 \
   npm run dev
   ```

   It worked if it says "axiaway api listening". In a second terminal, `curl http://localhost:8787/v1/health` answers `{"data":{"ok":true}}`.

4. Check it: `npm test` ("Tests 396 passed (396)"), `npm run typecheck`, `npm run lint` (no error lines).
5. Connect the app. Stop any running `npx expo start`, then in the `axiaway` folder:

   ```bash
   EXPO_PUBLIC_BACKEND=live EXPO_PUBLIC_API_URL=http://localhost:8787 npx expo start --clear
   ```

   Press `w` and sign in. It worked if the server terminal prints "[dev] login code for ..." and that code is accepted. The live app starts empty: no made-up drivers or trips.

Settings and going online: [backend/README.md](../backend/README.md), "Settings" and "Going live". Production refuses to start until a real WhatsApp or SMS sender is written.

#### Screenshot, icon and web demo tools

`scripts/web-check.mjs`, `scripts/make-icons.mjs` and the tools in `scripts/web-preview/` need Playwright with Chromium. It is not in `package.json`:

```bash
npm install --no-save playwright
npx playwright install chromium
node scripts/web-check.mjs --port 4101 --out /tmp/axiaway-check --routes "/,/rides" --lang en
```

It worked if the last lines report "2 screenshots, 0 with errors". A later `npm install` removes Playwright again, so repeat the first line. `node scripts/make-icons.mjs` overwrites the icons in `assets/images`.

### 10. Map of documents and folders

Read in this order. Stop when you have what you need.

| Document | What it is for |
|---|---|
| `docs/HANDOFF.md` | This file. Start here. |
| [README.md](../README.md) | Features, commands, demo mode, folder structure. |
| [docs/SPEC.md](SPEC.md) | What the app must do. It wins on behaviour. |
| [docs/ARCHITECTURE.md](ARCHITECTURE.md) | How the app is built and how to check a change. It wins on structure. |
| [backend/README.md](../backend/README.md) | The server as built. |
| [docs/COSTS.md](COSTS.md) | All money, the recommended setup, legal questions. |
| [docs/BACKEND_PLAN.md](BACKEND_PLAN.md) | The server plan. The "As built" notes say where the real server differs. |
| [docs/PROGRESS.md](PROGRESS.md) | Build log and open issues, including what to check on real phones. Long: search it. |
| [docs/DECISIONS.md](DECISIONS.md) | Why things are the way they are. Long: search it. |
| [docs/TRANSLATIONS.md](TRANSLATIONS.md) | Word list. All translations are drafts. |
| `docs/superpowers/plans/` | The original build plans. History only. |
| `CLAUDE.md`, `AGENTS.md` | Rules for AI agents. Read before changing code. |

| Folder | Content |
|---|---|
| `src/` | The app. `app/` screens, `features/` screen logic, `components/`, `services/` (`mock/` demo, `live/` real server), `i18n/` texts. |
| `backend/` | The server: code, database migrations, tests. |
| `assets/`, `public/` | Icons and the web map helper file. |
| `scripts/` | Screenshot, icon and helper scripts. `web-preview/` holds the tools that build the web demo (see the notes inside it). |

Good to know:

- The short prefix `wm` (CSS classes, the `wm_demo` URL parameter, `wm_` session tokens, the `wm` folder in the web demo) stays on purpose. Users do not see it as a name.
- `CLAUDE.md` forbids commits because several agents shared one folder. When one person or agent works alone with Git, the founder can allow commits.
- `LICENSE` is from the Expo starter template. No license is chosen for Axiaway's own code.
- `SUPPORT_EMAIL` (`src/features/profile/contact.ts`) is a placeholder. Terms and Privacy are short summaries, not full legal texts.

### 11. Put it on GitHub (later)

1. On github.com, create a repository named `axiaway`. Choose **Private**. Do not add a README, `.gitignore` or license there.
2. In the `axiaway` folder:

   ```bash
   git init
   git add -A
   git status        # check: no node_modules, no .env, no key files, no driver documents
   git commit -m "Axiaway: first copy"
   git branch -M main
   git remote add origin https://github.com/YOUR-NAME/axiaway.git
   git push -u origin main
   ```

It worked if the files show on the repository page and the page says "Private". Even in a private repository, keep keys out of the files.
