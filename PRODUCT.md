# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Two primary audiences, equally important (confirmed):

- **Busy individuals in Bangladesh** (students, professionals) who want their WhatsApp answered while they are in class, at work, praying or asleep.
- **Small online shops** (Facebook / f-commerce sellers) who need customer chats answered with real prices and stock, orders taken in chat, and business email answered.

People use the dashboard on **desktop and phone equally** (confirmed), in **Bangla and English** (both supported through the language toggle).

## Product Purpose

Sheuli, a Bornosoft product, is an AI assistant that replies to a person's WhatsApp (and Telegram) messages for them: short, polite, in their own voice and in the sender's language. For business accounts it also quotes prices from the owner's sheet, takes orders and answers email. Success means people trust it enough to leave it on: replies sound like them, never promise things on their behalf, and never leak private details.

## Positioning

- Replies in the same language and script the sender used: Bangla, Banglish or English.
- Sounds like the owner: religion-aware greetings (Salam / Alhamdulillah by default), the owner's own answers and rules, optional mood-matched emoji.
- Knows when the owner is busy: own mode first, then Google Calendar, then the schedule, without revealing calendar details.
- Business answers come only from the owner's uploaded Excel / linked Google Sheet.

## Operating Context

- Each user links their own WhatsApp by scanning a QR (WhatsApp Web), like linking a device.
- Owner controls it from the dashboard or by texting commands (/on, /off, modes, /summary) to "Message yourself".
- Credit is shown as **points** (1 USD = 10,000 points). New accounts get free credit; more is bought in taka via Bangla QR, bKash, Nagad, Rocket or bank, approved by a super admin.
- A super admin manages accounts, payments and credit; super admins have no assistant of their own.

## Capabilities and Constraints

- Auto-replies, voice notes (transcribe and voice reply), image reading, daily summary, contacts blacklist/whitelist, rate and daily spend limits, logs, live chat feed.
- Business: products from file or Google Sheet, orders, Gmail replies (early access).
- WhatsApp connection uses the unofficial whatsapp-web.js (one headless Chrome per user, so a limited number of concurrent users). A move to the official Meta WhatsApp Cloud API is planned once approved.
- Currently a **pilot project** offered to a small number of people.

## Brand Commitments

- Name: **Sheuli**, "a product of Bornosoft". Existing logo (white shiuli flower on navy with an orange centre, `frontend/src/components/Logo.jsx`).
- Voice: warm, brief, polite, culturally local (Islamic greetings by default, other religions supported).

## Evidence on Hand

- Real payment assets: `frontend/public/payment/banglaqr-pay.jpg`, `banglaqr-apps.jpg`.
- No customer testimonials, usage numbers, press or case studies exist. Do not fabricate any.

## Product Principles

1. Trust before cleverness: never promise, never leak private info, always let the owner switch it off.
2. Speak the sender's language and the owner's voice.
3. Money is clear: points, prices and payments are shown plainly with no surprises.
4. Works the same on a phone in a hurry and on a desktop at a desk.
5. Bangla is a first-class language, not a translation afterthought.

## Accessibility & Inclusion

- Full Bangla and English UI; Bangla text must fit and read well (longer strings, Bengali script).
- Mobile users at small widths and with large text sizes; QR codes must be easy to scan.
