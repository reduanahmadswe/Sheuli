import DocPage from '../../components/DocPage.jsx';
import { tr } from '../../lib/i18n.js';

// Describes the data Sheuli really handles (see backend/db.js, ai.js,
// whatsapp.js, push.js). Keep in step with the code; review with a lawyer.
const SECTIONS = [
  {
    title: 'Summary',
    body: [
      [
        'We collect what is needed to answer your WhatsApp for you, and nothing for advertising.',
        'Message text, photos and voice notes are sent to our AI provider only to write a reply or a summary.',
        'We do not sell your data or share it with advertisers.',
        'You can clear your history, delete contact notes and ask us to delete your account.'
      ]
    ]
  },
  {
    title: 'Who is responsible',
    body: [
      'Bornosoft (bornosoft.bd), Bangladesh, runs Sheuli and is responsible for your personal data. For the people who message you, you decide to use Sheuli on your chats, and we process their messages on your behalf.'
    ]
  },
  {
    title: 'What we collect',
    body: [
      [
        'Account: your name, email address, a securely hashed password, your role, points balance and usage.',
        'Payments: the package you buy, the payment method, the number or account you paid from and the transaction ID, so we can confirm the payment. We never see your PIN or app password.',
        'WhatsApp link: the session that keeps Sheuli linked to your WhatsApp as a linked device.',
        'Messages: the text of incoming and outgoing personal chats while Sheuli runs, with the contact’s name and number, time and reply status. Group chats are not answered.',
        'Media: photos and voice notes sent to you are read to write a reply; we store the short description or transcript, not the original file.',
        'Your settings: assistant name, greeting, your own answers, rules, modes, schedule, writing samples and the information you choose to share.',
        'Optional features you switch on: notes about contacts, reminders, drafts, daily summaries and phone notifications.',
        'Business accounts with Gmail connected: we read new inbox email that arrives after you connect, keep its sender, subject and text so you can see and answer it, send it to our AI provider only to write the reply, and send replies from your address. We do not delete or change your email, use it for advertising or use it to train AI models. Our use of Gmail data follows the Google API Services User Data Policy, including its Limited Use requirements.',
        'Business accounts: your product list (from a file you upload or a Google Sheet you choose) and the orders customers place, with the details you ask them for. With Google Sheets, we read only the sheet whose link you paste and, if you allow it, add orders to its Orders tab. Our use of Google data follows the Google API Services User Data Policy, including its Limited Use requirements.',
        'Technical data: server logs with errors and request details, kept to run and protect the service.'
      ]
    ]
  },
  {
    title: 'How we use it',
    body: [
      [
        'to write and send replies in your name, following your settings',
        'to show your messages, contacts, logs and insights in your dashboard',
        'to measure usage and charge your credit',
        'to send summaries, reminders and notifications you asked for',
        'to keep the service secure, fix problems and prevent abuse'
      ],
      'We do not use your messages to train AI models, and we do not use them for advertising.'
    ]
  },
  {
    title: 'Who we share it with',
    body: [
      'We use a few service providers, only to run Sheuli:',
      [
        'OpenAI, to write replies, read photos, transcribe voice notes and create voice replies. It receives the message, recent conversation and your settings needed for that reply. Under OpenAI’s API terms this data is not used to train their models.',
        'Amazon Web Services, which hosts our servers and stores the data.',
        'WhatsApp (Meta), which carries the messages, as it does for any WhatsApp message.',
        'Your browser’s push service, if you turn on phone notifications, to deliver them.',
        'Google Fonts, which serves the typefaces of this website.'
      ],
      'We may also disclose data if Bangladeshi law or a valid legal order requires it.'
    ]
  },
  {
    title: 'How long we keep it',
    body: [
      'Messages and notes stay until you clear them in the dashboard or delete your account. When an account is deleted, its WhatsApp is logged out and its chats, contacts, WhatsApp session and daily backups are erased at once, with its payment requests. Only the transaction IDs of accepted payments are kept, so the same payment cannot be claimed twice.'
    ]
  },
  {
    title: 'Security',
    body: [
      'Each account runs in its own separate process with its own database. Passwords are hashed, sessions use a signed, HTTP-only cookie, and the server is protected by a firewall. No system is perfectly secure, so please use a strong password and tell us if you notice anything wrong.'
    ]
  },
  {
    title: 'Your choices and rights',
    body: [
      [
        'Switch replies off at any time, or unlink Sheuli from WhatsApp → Linked devices.',
        'Block a contact from ever getting replies.',
        'Clear message history, and read or delete every note kept about a contact.',
        'Ask for a copy of your data, a correction, or deletion of your account.'
      ],
      'To use these rights, contact us through bornosoft.bd. We reply within 30 days.'
    ]
  },
  {
    title: 'People who message you',
    body: [
      'People who message you do not use Sheuli themselves. Please let your contacts know that an assistant may answer for you when appropriate, and block anyone who should never get an automatic reply. If a contact asks us to delete their data, we will help you do so.'
    ]
  },
  {
    title: 'Children',
    body: ['Sheuli is not for anyone under 18, and we do not knowingly create accounts for children.']
  },
  {
    title: 'Changes',
    body: [
      'If we change how we handle data in an important way, we will tell you in the dashboard or by email before the change applies. The date at the top shows the latest version.'
    ]
  },
  {
    title: 'Contact',
    body: ['Privacy questions or requests: contact Bornosoft through bornosoft.bd.']
  }
];

export default function Privacy() {
  return (
    <DocPage
      title={tr('Privacy Policy')}
      updated="4 December 2026"
      intro={tr('What Sheuli stores, why, who else sees it, and how you stay in control.')}
      sections={SECTIONS}
    />
  );
}
