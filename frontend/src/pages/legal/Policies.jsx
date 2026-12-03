import DocPage from '../../components/DocPage.jsx';
import { tr } from '../../lib/i18n.js';

// Shorter policies beside the Terms and Privacy Policy. Keep them in step with
// those two and with how the product works. Review with a lawyer before
// relying on them.
const UPDATED = '4 December 2026';

const REFUNDS = [
  {
    title: 'How you pay',
    body: [
      'Sheuli is pay as you go. You buy points in Bangladeshi taka with Bangla QR, bKash, Nagad, Rocket or a bank transfer, send us the transaction ID, and we add the points after we confirm the payment. There is no subscription and nothing renews by itself.'
    ]
  },
  {
    title: 'When a payment is rejected',
    body: ['If we cannot find your payment we reject the request, add no points and tell you why. If money did leave your account, contact us with the transaction ID so we can look again.']
  },
  {
    title: 'Refunds',
    body: [
      'Points that have been used are not refundable. Unused points are not cash and cannot be transferred.',
      'If you paid by mistake and have not used the points, contact us. Nothing here limits a refund the consumer protection laws of Bangladesh give you.'
    ]
  },
  {
    title: 'Cancelling',
    body: ['You can stop at any time: switch replies off and remove Sheuli from WhatsApp → Linked devices. Because there is no monthly fee, nothing more is charged.']
  },
  { title: 'Contact', body: ['Payment questions: contact Bornosoft through bornosoft.bd.'] }
];

const USE = [
  {
    title: 'What is not allowed',
    body: [
      'You must not use Sheuli to:',
      [
        'send spam, bulk or promotional messages people did not ask for',
        'scam, harass, threaten or send hateful content',
        'pretend to be someone else in a way that misleads people to their harm',
        'sell goods or services that are illegal where you or your customer live',
        'collect other people’s personal data without a lawful reason',
        'try to break, overload, copy or get around the limits of the service'
      ]
    ]
  },
  {
    title: 'Messaging other people',
    body: ['Replies go out in your name. Follow the rules of WhatsApp, Telegram and Gmail, tell people an assistant may answer where that is appropriate, and stop replying to anyone who asks you to.']
  },
  {
    title: 'What happens if the rules are broken',
    body: ['We may pause replies, suspend the account or delete it. Where we reasonably can, we tell you first.']
  },
  { title: 'Reporting abuse', body: ['If Sheuli was used to send you something against these rules, tell Bornosoft through bornosoft.bd.'] }
];

const DELETION = [
  {
    title: 'What you can delete yourself',
    body: [
      [
        'Message history and the notes kept about contacts, from the dashboard.',
        'Google Calendar, Google Sheets and Gmail access, by disconnecting them in Settings → Account & connections. You can also remove Sheuli in your Google Account under third-party access.',
        'The WhatsApp link, by logging out in the dashboard or removing Sheuli from WhatsApp → Linked devices.'
      ]
    ]
  },
  {
    title: 'Deleting your whole account',
    body: ['Contact Bornosoft through bornosoft.bd from the email address of your account and ask for deletion. We may ask you to confirm that the account is yours.']
  },
  {
    title: 'What happens then',
    body: [
      [
        'Your WhatsApp is logged out and your assistant stops.',
        'Your login, business details, Google access, chats, contacts, settings, backups, points history and usage are erased at once. This cannot be undone.',
        'Payment requests are erased too. Only the transaction IDs of accepted payments are kept, so the same payment cannot be claimed twice.'
      ]
    ]
  },
  {
    title: 'People who message a Sheuli user',
    body: ['If you messaged someone who uses Sheuli and want your data deleted, ask them or contact us. We will help.']
  }
];

const DISCLAIMER = [
  {
    title: 'Replies are written by AI',
    body: ['AI can be wrong, out of date or say something you would not have said. Check your settings and rules, and use approval mode where a reply matters. Do not rely on Sheuli for medical, legal, financial, safety or emergency matters.']
  },
  {
    title: 'Prices and orders',
    body: ['Prices come from the product list the business provides. The business is responsible for that list, for confirming and delivering orders, and for any charge that is not in the order total, such as delivery.']
  },
  {
    title: 'Other companies',
    body: ['Sheuli is not made, endorsed or supported by WhatsApp, Meta, Telegram or Google. Their names belong to them. WhatsApp is connected through its linked-devices feature using an unofficial method, and WhatsApp may limit or restrict accounts that use automation.']
  }
];

const page = (title, intro, sections) =>
  function Policy() {
    return <DocPage title={title} updated={UPDATED} intro={intro} sections={sections} />;
  };

export const Refunds = page(tr('Refund Policy'), tr('How payments, refunds and cancelling work.'), REFUNDS);
export const AcceptableUse = page(tr('Acceptable Use Policy'), tr('What Sheuli may not be used for.'), USE);
export const DataDeletion = page(tr('Data Deletion'), tr('How to remove your data from Sheuli.'), DELETION);
export const Disclaimer = page(tr('Disclaimer'), tr('What Sheuli cannot promise.'), DISCLAIMER);
