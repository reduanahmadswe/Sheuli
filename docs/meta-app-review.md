# Meta App Review kit for Sheuli

Everything to paste into **App Review → Permissions and Features** so any
Facebook user (not only app testers) can connect a Page. Order of work:

1. **Business Verification** (Meta Business Suite → Settings → Business info →
   Start verification). Needs the trade license, office address and phone
   exactly as on the document, and the website `bornosoft.bd`.
2. **Test it yourself** in Development mode: connect your own Page, get a reply
   on Messenger and Instagram. The reviewer must see it work.
3. **Create a reviewer login** on Sheuli (a normal account with points) and put
   it in "App verification details".
4. Record the screencast (script below), request **Advanced Access** for each
   permission with the texts below, and submit.
5. After approval: switch **App Mode** to **Live**.

---

## App verification details (for the reviewer)

```
Sheuli (https://sheuli.bornosoft.bd) is an AI assistant that answers customer
messages for small online shops in Bangladesh, in Bangla and English.

How to test:
1. Open https://sheuli.bornosoft.bd/login and sign in with:
   Email: <reviewer email>   Password: <reviewer password>
2. Go to Account → Connections → Facebook & Instagram → "Connect Facebook Page".
3. Log in with Facebook, choose a Page (and its linked Instagram professional
   account) and allow the permissions.
4. Send a message to that Page on Messenger (or to the Instagram account) from
   another Facebook/Instagram account. Sheuli replies within a few seconds.
5. The conversation appears in Live Messages. "Disconnect" on the same card
   removes the Page and stops all replies.
```

---

## Permission texts (paste into each request)

### pages_show_list
```
After the business owner logs in with Facebook Login for Business, Sheuli lists
the Pages they manage so they can choose which Page Sheuli should answer for.
We read only the Page id, name and the linked Instagram account. The list is
shown once on the connect screen; we store only the Pages the owner chose.
```

### pages_messaging
```
Sheuli's core feature: it replies to messages that customers send to the
business's Facebook Page. When a customer writes, Sheuli writes a short answer
using the shop's own price list and rules and sends it with the Send API within
the 24-hour standard messaging window. We only message people who wrote to the
Page first. The owner can also send one notice or offer to the people who
messaged the Page within the last 24 hours; nothing is ever sent outside that
window, and anyone can reply STOP to stop these notices. The owner can switch
replies off at any time or disconnect the Page.
```

### pages_manage_metadata
```
Used once, when the owner connects a Page, to subscribe our app to the Page's
"messages" and "messaging_postbacks" webhooks (POST /{page-id}/subscribed_apps),
and to unsubscribe when the owner disconnects. Without it we cannot receive the
customer messages we answer.
```

### pages_read_engagement
```
Needed together with pages_messaging to read basic Page information and the
sender's public name (first and last name) for a conversation, so the owner
sees who wrote in the Sheuli inbox. We do not read posts, comments or
insights.
```

### instagram_basic
```
Used to read the id and username of the Instagram professional account linked
to the Page the owner connected, so Sheuli can show it in the dashboard and
route Instagram Direct messages to the right shop.
```

### instagram_manage_messages
```
Sheuli answers Instagram Direct messages sent to the business's Instagram
professional account, the same way it answers Messenger: only replies to
messages the customer started, within the 24-hour window, using the shop's own
information. Conversations appear in the owner's Sheuli inbox. Nothing is sent
outside that window.
```

### public_profile
```
Required by Facebook Login for Business to identify the person who connects a
Page. We do not store their profile; we keep only which Sheuli account
connected which Page.
```

---

## Screencast script (one video, 2–4 minutes, English UI)

Record the browser at 1280×800, no editing tricks, mouse visible.

1. Open `https://sheuli.bornosoft.bd`, sign in with the reviewer account.
2. Account → Connections → **Facebook & Instagram** → **Connect Facebook Page**.
3. Show the Facebook dialog: choose the business portfolio, the **Page**, the
   **Instagram account**, and the permission screen. Press Continue.
4. Back in Sheuli: the notice "Facebook Page connected." and the Page listed.
5. On a phone or second browser (another Facebook account): send the Page a
   Messenger message, e.g. "What is the price of the cotton panjabi?"
6. Show Sheuli's reply arriving in Messenger, then the same chat in Sheuli →
   **Live Messages**.
7. Repeat steps 5–6 with an Instagram Direct message to the linked account.
8. In Sheuli, press **Disconnect** on the Page, confirm, and show it is removed.

Upload one video per permission request (the same video is fine) and note the
timestamps where each permission is used.

---

## Data handling answers

| Question | Answer |
|---|---|
| What data do you collect? | Page id, name, Page access token; Instagram account id and username; messages sent to the Page and our replies; the sender's public name. |
| Why? | Only to answer messages for the business that connected the Page and show them the conversation. |
| Where is it stored? | On our own server (AWS, Sydney region). Page tokens are encrypted (AES-256-GCM). |
| Is it shared or sold? | Never sold. Message text is sent to OpenAI only to write the reply (data processor). |
| How can it be deleted? | The owner can disconnect the Page any time; deleting the Sheuli account deletes all its data. Instructions: https://sheuli.bornosoft.bd/data-deletion |
| Privacy policy | https://sheuli.bornosoft.bd/privacy |
