# Facebook Messenger and Instagram for Sheuli

Sheuli answers messages sent to a Facebook Page, and to the Instagram business
account linked to that Page, with the same assistant, contacts, credit and
logs as WhatsApp and Telegram.

## How it works

```
Meta ──HTTPS──▶ nginx ──▶ gateway.js  /api/webhooks/messenger
                             │  checks X-Hub-Signature-256 (META_APP_SECRET)
                             │  finds which user owns the page (master DB: meta_pages)
                             ▼
                    that user's bot  /api/meta-internal/events   (gateway only)
                             │  skips echoes, repeats, messages older than 10 min
                             ▼
                    shared reply pipeline (AI, credit, rules) ──▶ Graph API /{page}/messages
```

- Code: `backend/meta/graph.js` (Graph API, signature, webhook parsing),
  `backend/meta/gatewayRoutes.js` (webhook, login), `backend/meta/service.js`
  (bot side), `frontend/src/components/MetaCard.jsx` (Account → Connections).
- Page tokens are encrypted (AES-256-GCM) in the master database and never
  sent to the browser. Contact ids look like `fb:<pageId>:<psid>` and
  `ig:<instagramId>:<igsid>`.
- Broadcasts reach Messenger and Instagram contacts only if they wrote within
  the last 23 hours (Meta's 24-hour window); anyone else is left out or skipped.
- Tests: `backend/tests/meta.test.mjs` (`npm test --prefix backend`).

## Server environment (`~/Sheuli/.env`, never in git)

| Variable | Required | What it is |
|---|---|---|
| `META_APP_ID` | yes | App ID from App settings → Basic |
| `META_APP_SECRET` | yes | App secret from the same page; used to check webhook signatures and finish the login |
| `META_VERIFY_TOKEN` | yes | Any long random text; must match "Verify token" in Meta |
| `META_LOGIN_CONFIG_ID` | for the Connect button | Configuration ID from Facebook Login for Business → Configurations |
| `META_PAGE_ACCESS_TOKEN` | optional | A Page access token, to connect one page without the Connect button |
| `META_PAGE_OWNER_EMAIL` | with the token above | The Sheuli account that page belongs to |

After changing `.env`, redeploy (or restart the container) so it is read again.

## Meta dashboard settings

1. **Messenger → Messenger API Settings → 1. Configure webhooks**
   - Callback URL: `https://sheuli.bornosoft.bd/api/webhooks/messenger`
   - Verify token: the value of `META_VERIFY_TOKEN`
   - Press **Verify and save**, then subscribe the fields `messages` and `messaging_postbacks`.
2. **Instagram** (Messenger → Instagram settings): same Callback URL and token, field `messages`.
3. **Facebook Login for Business → Configurations → Create configuration**
   - Access token type: User access token
   - Permissions: `pages_show_list`, `pages_messaging`, `pages_manage_metadata`,
     `pages_read_engagement`, `business_management`, `instagram_basic`,
     `instagram_manage_messages`
   - Put the Configuration ID in `META_LOGIN_CONFIG_ID`.
4. **Facebook Login for Business → Settings → Valid OAuth Redirect URIs:**
   `https://sheuli.bornosoft.bd/meta/callback`
5. **App settings → Basic:** App domain `sheuli.bornosoft.bd`, Privacy policy
   `https://sheuli.bornosoft.bd/privacy`, Terms `https://sheuli.bornosoft.bd/terms`,
   Data deletion `https://sheuli.bornosoft.bd/data-deletion`.
6. **App roles:** while the app is in Development mode, only Pages of people
   with a role on the app work. Add testers there.
7. **Going live:** Business Verification, then App Review for the permissions
   above (with a screen recording of connecting a Page and getting a reply),
   then switch the app to Live.

## Connecting a page

Sign in to Sheuli → **Account → Connections → Facebook & Instagram → Connect
Facebook Page**, choose the Page (and its Instagram account), and allow the
permissions. For Instagram, the account must be Professional, linked to the
Page, with *Settings → Messages → Allow access to messages* turned on.

## Checking it

```bash
curl "https://sheuli.bornosoft.bd/api/webhooks/messenger?hub.mode=subscribe&hub.verify_token=$META_VERIFY_TOKEN&hub.challenge=ok"
```

prints `ok`. A wrong token gets `403`; a POST without a valid signature gets `403`.
Problems are logged by the gateway as "Meta webhook …" and "Meta connect failed".
