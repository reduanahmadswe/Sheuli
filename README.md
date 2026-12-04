# 🤖 Sheuli — your WhatsApp AI auto-reply assistant

Sheuli is a personal WhatsApp AI auto-reply assistant. When you're busy or asleep, she
replies to your incoming WhatsApp messages using OpenAI's `gpt-4o-mini`, politely, briefly, and
on your behalf — with per-contact memory, a blacklist/whitelist, rate limiting, and a beautiful
dark dashboard to control it all.

> ⚠️ **Honesty note on risk**: Sheuli is built on [`whatsapp-web.js`](https://github.com/pedroslopez/whatsapp-web.js),
> an **unofficial** library that automates the WhatsApp Web client. It is not sanctioned by WhatsApp/Meta,
> and using any automation on WhatsApp carries a small but real risk of your number being temporarily or
> permanently banned. **Test with a secondary/non-critical WhatsApp number first**, and only move Sheuli to
> your main number once you're comfortable with how she behaves.

---

## Contents

- [What Sheuli does](#what-sheuli-does)
- [Tech stack](#tech-stack)
- [Local setup](#local-setup)
- [Getting an OpenAI API key](#getting-an-openai-api-key)
- [Daily API cost guard](#daily-api-cost-guard)
- [Automatic database backups](#automatic-database-backups)
- [🌅 Daily Summary](#-daily-summary)
- [First run & QR scan](#first-run--qr-scan)
- [Using Sheuli](#using-sheuli)
- [Project structure](#project-structure)
- [Troubleshooting](#troubleshooting)

---

## What Sheuli does

- Watches your personal WhatsApp chats (never groups, never status/broadcasts).
- When enabled, replies automatically using GPT with a warm, brief, editable personality.
- Remembers the last 10 messages per contact for context.
- Lets you toggle her on/off from the dashboard **or** by texting yourself `/on` / `/off` on WhatsApp.
- Supports a nightly schedule window (e.g. auto-on from 00:00–08:00 Asia/Dhaka).
- Blacklist contacts she should never answer, or flip on whitelist mode to *only* answer approved contacts.
- Rate-limits replies (default: 10 per contact per hour, configurable 1–100 in Settings, or turn it off entirely
  for unlimited replies — the daily cost guard is still your safety net) and adds a human-like typing delay (3–8s).
- Guards against a surprise bill with a **daily API cost limit** (default $0.50) — auto-replies pause for the rest
  of the day if it's hit, with a dashboard banner.
- **Backs up her SQLite database automatically** every night, keeping the last 7 backups.
- Sends you a **🌅 Daily Summary** each morning on your own WhatsApp chat — who messaged, what mattered, and
  whether she replied — in Bangla. Ask for one anytime with `/summary`.

## Tech stack

| Layer        | Choice                                                    |
|--------------|------------------------------------------------------------|
| Runtime      | Node.js 20+, ES Modules                                    |
| WhatsApp     | `whatsapp-web.js` + `LocalAuth` session persistence         |
| AI           | official `openai` SDK, model `gpt-4o-mini`                  |
| Backend      | Express + `socket.io` (live dashboard updates)              |
| Database     | `better-sqlite3` (contacts, messages, settings)              |
| Dashboard    | React + Vite + Tailwind CSS                                  |

## Local setup

**Prerequisites:** Node.js 20+, npm, and a WhatsApp account on your phone.

```bash
# 1. Clone / copy this project, then install everything (root + dashboard)
npm run install:all

# 2. Copy the environment template and fill in your secrets
cp .env.example .env
```

Edit `.env`:

```
OPENAI_API_KEY=sk-...your-key...
DASHBOARD_PASSWORD=choose-a-strong-password
SESSION_SECRET=output-of-openssl-rand-hex-32
PORT=5000
TIMEZONE=Asia/Dhaka

BACKUP_TIME=03:00
```

```bash
# 3. Build the dashboard (production bundle served by Express)
npm run build

# 4. Start Sheuli
npm start
```

Open **http://localhost:5000**, log in with your `DASHBOARD_PASSWORD`, and you'll land on the
Overview page. The backend serves the built dashboard only when `NODE_ENV=production`
(the Docker image sets it); for that run use `NODE_ENV=production npm start`.

Optional settings for email (password reset, email check), Telegram/email alerts
when a bot keeps crashing, HTTPS and the free-trial limits are explained at the
end of `.env.example`.

Day to day, run it the development way below instead.

### Developing (backend on :5000, frontend on :5173)

Run these two in separate terminals:

```bash
npm start                # terminal 1: backend API with accounts (gateway), on :5000
                         #   (npm run dev runs the single-user backend instead, with live reload)
npm run frontend:dev     # terminal 2: Vite dev server on :5173 (proxies /api and /socket.io to :5000)
```

Then browse **http://localhost:5173**. That is the only frontend in development: opening
http://localhost:5000 sends you there (set `FRONTEND_URL` to change where).


## 🏢 SaaS mode (multi-user)

`npm start` runs the **gateway** (`backend/gateway.js`), which turns Sheuli into a multi-user service:

- **Sign up / log in** with email + password. Every new account gets **free credit** (`FREE_CREDIT_USD`, default $1).
- **Each user has their own bot**: a separate `backend/index.js` process with its own WhatsApp session, contacts,
  settings and logs under `STORAGE_DIR/tenants/<userId>/`. The gateway forwards each user's dashboard traffic to it.
- **Credits**: every AI call (replies, image reading, voice notes, voice replies, daily summary) is charged at real
  OpenAI cost. At $0 the bot stops replying until credit is added.
- **Roles:** there are two, `user` and `superadmin`.
  - A **super admin** only manages accounts: users, balances, add/remove credit, disable accounts, restart bots and
    change roles. They have **no bot, no modes and no WhatsApp login**; the server refuses those requests.
  - The super admin from `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD` (server `.env`, seeded on start) cannot be
    demoted or disabled from the dashboard. Nobody can change their own role.
  - Making a user a super admin stops their bot. Their data stays on disk and is used again if they are made a user.
  - To use WhatsApp yourself, sign up a separate `user` account with another email.
- `MAX_BOTS` caps how many bots run at once (each uses one Chromium, ~300–400 MB RAM).
- Data from an older single-user install (`STORAGE_DIR/data`, `.wwebjs_auth`, …) is not attached to any account.
  To give it to a user, stop the server and move those folders into `STORAGE_DIR/tenants/<userId>/`.

`npm run start:single` still runs the original single-user app with `DASHBOARD_PASSWORD`.

## Getting an OpenAI API key

1. Go to <https://platform.openai.com/api-keys> and sign in (or create an account).
2. Click **Create new secret key**, name it (e.g. "sheuli"), and copy it immediately — you won't
   be able to see it again.
3. Make sure your OpenAI account has billing set up (Settings → Billing) — `gpt-4o-mini` is very
   inexpensive, but it isn't free.
4. Paste the key into `.env` as `OPENAI_API_KEY`.


## Daily API cost guard

To protect you from a surprise bill (e.g. someone message-flooding Sheuli), she tracks the real per-call OpenAI
cost (from actual token usage, priced for the model used — see `backend/models.js`) and keeps a running total for the day, reset at local midnight
(`TIMEZONE`). Once the daily limit is reached (default **$0.50**, configurable on the Settings page):

- Sheuli stops making OpenAI calls for the rest of the day — incoming messages are logged as `skipped-cost-limit`.
- The dashboard Overview page shows a warning banner until the limit resets at midnight.

## Automatic database backups

Once a day (default **03:00**, `TIMEZONE`, configurable via `BACKUP_TIME` in `.env`), Sheuli makes a safe hot
backup of her SQLite database into `backups/sheuli-YYYY-MM-DD.db` using `better-sqlite3`'s online backup API (not
a raw file copy, which could grab a half-written page). Only the last **7** backups are kept — older ones are
deleted automatically.

## 🌅 Daily Summary

Every morning (default **08:00**, `TIMEZONE`, configurable on the Settings page), Sheuli sends a Bangla recap of
everything that happened in your personal chats since the last summary — to your own **"Message Yourself"**
WhatsApp chat and to the dashboard. It groups messages by urgency (🔴 needs action, 🟡 worth replying to, ⚪
casual), mentions contact names, and stays compact enough to read in one glance. If nothing happened, she sends a
short friendly note instead (or nothing at all, if you turn on "skip if empty" in Settings).

You can also ask for one anytime by sending `/summary` to your own chat — it summarizes everything since the last
summary was sent. Past summaries live on the **Logs → Summaries** tab in the dashboard.

## First run & QR scan

The first time Sheuli starts, she has no saved WhatsApp session yet, so she'll generate a QR code:

1. Start Sheuli (`npm start`) and open the dashboard at `http://localhost:5173`.
2. Log in with your dashboard password. On the **Overview** page you'll see "Waiting for QR scan"
   with a live QR code image (it also prints to the terminal as ASCII art).
3. On your phone: **WhatsApp → Settings → Linked Devices → Link a Device**, then scan the code.
4. Once scanned, the dashboard flips to "Connected" and the session is saved to
   `data/wwebjs_auth/` via `LocalAuth` — you won't need to scan again unless you unlink the device
   or delete that folder.

## Using Sheuli

- **Dashboard toggle**: Overview page → the big switch. "Sheuli is awake 🌸" = auto-replying,
  "Sheuli is resting 🌙" = not replying.
- **WhatsApp commands**: open "Message Yourself" in WhatsApp and send `/on` or `/off`. Sheuli
  replies in that same chat to confirm: *"🌸 Sheuli is now ON"* / *"🌙 Sheuli is now OFF"*.
- **Modes from WhatsApp**: in "Message Yourself", send `/` for the numbered mode list, then `/5` or
  `/lunch` to switch. Add a time to end it automatically: `/lunch 30m`, `/5 2h`.
- **How replies behave**: it waits a few seconds so several quick messages get one reply, shows "typing…" for a
  time that fits the reply, and sends it without quoting. Voice replies go out as voice notes. If you answer a chat
  yourself, it stays quiet there for 30 minutes (Settings → "When you reply yourself"); your messages are saved so
  it knows what you said. Urgent-sounding messages are copied to your "Message Yourself" chat.
- **Fitting each person**: under Contacts → Details, say who a contact is (family, friend, work, stranger) and how
  to talk to them. Under Profile → "My writing style", paste your own messages so replies sound like you.
- **Knowing when to stop**: "ok", "thanks" or "bye" after an answer gets a reaction instead of a reply, and a long
  reply is sent as two messages. Settings → "Remember things about contacts" (off by default, uses a little extra
  credit) lets it note useful facts, which you can read and delete.
- **Approve first** (Settings): replies are written as drafts; send, edit or discard them under Live Messages, where
  you can also write to a contact yourself.
- **Information to share** (Profile): prices, address, FAQ the assistant may answer from. **Test your assistant** on
  the same page tries a reply without sending anything.
- **Reminders**: `/remind kal 5 tay call` in "Message Yourself", or turn on "Make reminders" so times that contacts
  mention are remembered. Times (including `/schedule`) are read in `TIMEZONE`.
- **Insights** (Logs page): messages per day and hour, top contacts and AI cost.
- **Install as an app, notifications** (Settings): needs an **https** address (or localhost). Notifications cover urgent
  messages, drafts waiting, reminders and a lost WhatsApp link; set `PUSH_SUBJECT` in `.env`.
- **Bangla / English**: the বাং / EN button in the header. Dashboard text lives in `frontend/src/lib/bn.js`; wrap new
  strings in `tr()`.
- **First visit**: a new account is walked through names, greeting, WhatsApp linking and turning replies on.
- **Schedule mode** (Settings page): enable an automatic nightly window (e.g. 00:00–08:00) in
  your timezone — Sheuli turns herself on during that window even if the master switch is off.
- **Contacts page**: blacklist people Sheuli should never answer, or (with whitelist mode on in
  Settings) whitelist the only people she's allowed to answer.
- **Live Messages**: a real-time WhatsApp-style feed of everything coming in and going out.
- **Logs**: a searchable/filterable table of every message event and why it was replied to or
  skipped, plus a **Summaries** tab with every past daily summary.
- **Daily Summary**: sent automatically each morning to your own WhatsApp chat, or on-demand with `/summary`.

## Project structure

```
sheuli/
├── backend/
│   ├── index.js           # Express + Socket.IO bootstrap, starts the WhatsApp client
│   ├── whatsapp.js        # whatsapp-web.js client, message handler, safety rules
│   ├── ai.js              # OpenAI call + conversation/prompt building
│   ├── modes.js           # life modes and their reply instructions
│   ├── schedule.js        # schedule window logic
│   ├── costGuard.js       # daily API cost tracking + limit enforcement
│   ├── backup.js          # SQLite hot backup + pruning
│   ├── summary.js         # daily summary collection + GPT generation + send
│   ├── jobs.js            # per-minute scheduler for backups + daily summary
│   ├── db.js              # better-sqlite3 schema + queries
│   ├── logger.js          # pino logger (stdout + file in production)
│   ├── config.js          # env + default settings, STORAGE_DIR path resolution
│   ├── middleware/auth.js # signed-cookie session auth
│   ├── routes/            # REST API
│   ├── services/          # voice notes, calendar events
│   ├── package.json       # backend dependencies
│   ├── scripts/           # postinstall + whatsapp-web.js patch
│   └── tests/
├── frontend/              # React + Vite + Tailwind app (Sheuli UI)
│
│   ── Everything below lives under STORAGE_DIR (defaults to project root
│      locally; or the STORAGE_DIR env var) ──
├── data/                   # SQLite DB (created at runtime)
├── .wwebjs_auth/            # WhatsApp session, created by LocalAuth (created at runtime)
├── backups/                 # daily SQLite backups (created at runtime, last 7 kept)
├── logs/                   # file logs (created at runtime)
│
├── .env.example
└── package.json
```

## Google sign in, account types and Calendar

- **Setup**: in Google Cloud Console enable the **Google Calendar API**, create an OAuth client (Web application) and
  add the redirect URI `<your address>/api/auth/google/callback`. Put `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
  `GOOGLE_REDIRECT_BASE` and `TOKEN_ENCRYPTION_KEY` in `.env` (see `.env.example`). Without them the Google buttons stay hidden.
  Google only accepts `http://localhost` or a public **https** domain, not a bare IP address.
- **Accounts**: sign up as **Personal** or **Business** (changeable under Account). Existing accounts stay personal. A password
  account is never linked to Google by email alone: log in, then connect Google under Account.
- **Calendar** page: connect Google Calendar, choose calendars, add / edit / delete events. Without Google, events stay in Sheuli.
- **Calendar-aware replies**: order is mode set by hand → calendar → timetable mode → normal (changeable). By default people
  only hear a general word ("in a meeting"); descriptions and guests are never read into replies.
- **From WhatsApp** ("Message Yourself"): `/calendar`, `/calendar today|week`, `/calendar add dentist tomorrow 5pm`,
  `/calendar edit 2 tomorrow 6pm`, `/calendar delete 2`, `/availability`, `/busy 1h`, `/free`.

## Products and orders (business accounts)

- **Product list**: upload an `.xlsx` / `.csv` (up to 1 MB, 2000 products) or paste the link of one Google Sheet on the
  **Products** page. Columns: Name, Price, Stock, Description, SKU, Category (Bangla headers work). A sheet is re-read
  every 30 minutes and on **Sync now**; if a read fails the last list is kept.
- **Replies**: only the products matching the chat are sent to the model. Prices and stock come from the list; when
  nothing matches, the assistant says it will check.
- **Orders**: switch on under **Orders**. The assistant collects product, quantity, name, phone, address (and up to 5
  extra details), shows a summary, and saves the order only after the customer agrees in a later message. Prices are
  taken from the list. The owner gets a push notification and a note on WhatsApp / Telegram. Orders can be appended to
  an `Orders` tab of the sheet.
- **Google setup**: enable the **Google Sheets API** and add the scopes `spreadsheets.readonly` (reading) and
  `spreadsheets` (only asked if the owner turns on writing orders) to the OAuth consent screen. The redirect URI is the
  same as above. Both are *sensitive* scopes: until Google verifies the app, users see an "unverified app" warning and
  the project is limited to 100 such users. Include them in the verification request (justification and demo video).

## Telegram (second channel)

Telegram runs beside WhatsApp in the same per-user bot process, with the same assistant, contacts,
drafts, reminders, calendar context and credit. A Telegram failure never stops WhatsApp.

1. In Telegram, open **@BotFather**, send `/newbot` and copy the token.
2. In the dashboard open **Account → Telegram bot**, paste the token and press **Connect**.
   The token is stored encrypted and is never sent back to the browser.
3. Press **Link my Telegram** and open the link (valid for 10 minutes). That chat becomes the owner
   chat: it accepts commands (`/on`, `/off`, `/summary`, `/schedule`, `/remind`, `/calendar`, …) and
   receives reminders, summaries and urgent alerts.

- Messages: private chats only; text, voice (up to 10 MB) and photos (up to 5 MB).
- Updates are fetched by long polling, so no public webhook is needed. Connecting removes any
  webhook already set on the bot, so use a bot that nothing else is serving.
- Contacts are stored as `tg:<chat id>`. Blacklist, draft mode and the welcome message apply;
  **Reply only to people I allow** limits replies to contacts marked *Allowed* on the Contacts page.
- Logs can be filtered by channel.
- Tests use a fake Bot API. `TELEGRAM_API_BASE` overrides the API address for local testing.

## Deploy on Railway

Railway builds from the `Dockerfile` (Node 20 + Chromium). Keep the GitHub repo private.

1. **New Project → Deploy from GitHub repo** and pick this repo.
2. Add a **Volume** to the service with mount path `/app/storage`. Without it, every deploy loses the
   WhatsApp session and database.
3. Under **Variables**, add `OPENAI_API_KEY`, `DASHBOARD_PASSWORD`, `SESSION_SECRET`,
   `TIMEZONE=Asia/Dhaka`, `TZ=Asia/Dhaka` and `STORAGE_DIR=/app/storage`. Do not set `PORT`.
4. **Settings → Networking → Generate Domain**, open it, log in and scan the QR code.

## Troubleshooting

- **QR code never appears / Puppeteer crashes**: almost always a missing Chromium
  dependency — check the server log for the
  specific missing browser or library.
- **A new session on Windows is logged out (`LOGOUT`) before any QR code**: the session folder path is too long for
  Chrome's storage. Move the project, or set `STORAGE_DIR` to a short path such as `C:\aih`.
- **Phone shows linked, but dashboard is stuck on "Waiting for QR scan" or `ready` times out**: by default Sheuli
  does not pin a WhatsApp Web version — whatsapp-web.js serves the live/current page, which is what stays
  compatible as WhatsApp updates its web frontend. If `ready` does not fire within 90 seconds after
  `authenticated`, Sheuli's watchdog automatically cleans stale lockfiles and re-initializes the client up to 3
  times. If you experience repeated link hangs, open WhatsApp on your
  phone (`Settings → Linked Devices`), log out of old or duplicate "Google Chrome" sessions, and scan the fresh
  QR code on the dashboard.
- **Pairing succeeds, then WhatsApp instantly logs the session back out (`reason: LOGOUT` within ~2 minutes of
  scanning)**: this is WhatsApp rejecting the web-client version right after accepting the pairing — a
  library/version incompatibility, not an account or device-limit issue. Sheuli detects this pattern, logs a
  specific warning, and shows a matching hint on the dashboard's QR card. Try updating `whatsapp-web.js` to its
  latest published version, or as a stopgap set `WA_WEB_VERSION` in `.env` to a known-good version from
  [wa-version](https://github.com/wppconnect-team/wa-version/tree/main/html). This also counts toward the normal
  loop guard (more than 2 LOGOUT-disconnects within 5 minutes stops auto-retry and waits for a manual QR scan).
- **"WhatsApp disconnected" loops repeatedly**: usually means the linked session was invalidated
  from your phone (Settings → Linked Devices). Delete the `.wwebjs_auth/` folder (under `STORAGE_DIR` — the
  project root by default) and re-scan.
- **OpenAI errors in the logs**: check your API key and billing status at
  platform.openai.com — Sheuli will fall back to a polite generic message rather than staying
  silent, but won't retry automatically.
- **Dashboard shows 401 / keeps logging you out**: make sure `SESSION_SECRET` in `.env` is set
  and stable across restarts (changing it invalidates existing sessions).
- **Daily summary never arrives**: check the server log around the scheduled time — if WhatsApp wasn't
  connected at that moment, Sheuli retries on the next minute's check rather than skipping the day. Make sure
  "Enable daily summary" is on in Settings.
