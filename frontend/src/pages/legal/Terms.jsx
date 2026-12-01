import DocPage from '../../components/DocPage.jsx';
import { tr } from '../../lib/i18n.js';

// Plain-language terms that match how Sheuli actually works. Review with a
// lawyer before relying on them.
const SECTIONS = [
  {
    title: 'Who we are',
    body: [
      'Sheuli is a WhatsApp reply assistant made and operated by Bornosoft, a software company in Bangladesh (bornosoft.bd). In these terms, “we” and “us” means Bornosoft, and “you” means the person who creates a Sheuli account.',
      'By creating an account or using Sheuli you agree to these terms. If you do not agree, please do not use the service.'
    ]
  },
  {
    title: 'What Sheuli does',
    body: [
      'Sheuli links to your own WhatsApp account as a linked device, the same way WhatsApp Web does, and replies to your personal chats on your behalf while it is switched on. Replies are written by an AI model using your settings: your greeting, your own answers, your rules, your current mode and the recent conversation.',
      'Sheuli can also read photos and voice notes sent to you, keep optional notes about contacts, make reminders, draft replies for your approval and send you a daily summary, depending on what you turn on.'
    ]
  },
  {
    title: 'Your account',
    body: [
      [
        'You must be at least 18 years old, or the age of majority where you live, to create an account.',
        'Give a real email address and keep your password safe. You are responsible for what happens under your account.',
        'Only link a WhatsApp number that you own or are allowed to use.',
        'One account is for one person. Do not share or resell access.'
      ]
    ]
  },
  {
    title: 'You stay in charge of your messages',
    body: [
      'Sheuli sends messages in your name, from your number. You are responsible for those messages as if you had sent them yourself. Check your settings, rules and modes, and use draft mode if you want to approve replies before they go out.',
      'AI can make mistakes. A reply may be wrong, out of date or not what you would have said. Do not rely on Sheuli for urgent, medical, legal, financial or safety matters, and do not use it where a missed or wrong message could cause serious harm.',
      'You can switch replies off at any time from the dashboard or by sending /off in your own “Message yourself” chat.'
    ]
  },
  {
    title: 'WhatsApp',
    body: [
      'Sheuli is not made, endorsed or supported by WhatsApp or Meta. It connects through WhatsApp’s linked-devices feature using an unofficial method. WhatsApp may change how this works, limit it, or restrict accounts that use automation, and we cannot control that.',
      'You use Sheuli with your WhatsApp account at your own risk and must follow WhatsApp’s own terms. Do not use Sheuli to send bulk, promotional or unwanted messages.'
    ]
  },
  {
    title: 'Acceptable use',
    body: [
      'You must not use Sheuli to:',
      [
        'send spam, scams, harassment, threats or hateful content',
        'pretend to be someone else in a way that misleads people to their harm',
        'break any law of Bangladesh or of the place you live',
        'try to break, overload, copy or get around the limits of the service',
        'collect other people’s personal data without a lawful reason'
      ],
      'We may suspend or close an account that breaks these rules.'
    ]
  },
  {
    title: 'Points and payment',
    body: [
      'Your credit is counted in points. New accounts receive 10,000 free points. After that, Sheuli is pay as you go: each AI action (a text reply, reading a photo, a voice note, a voice reply, a summary, a contact note) uses a few points, based on what the AI provider charges us. Current example costs are on the pricing section of our home page.',
      'You buy points in Bangladeshi taka through Buy credit, using Bangla QR, bKash, Nagad, Rocket or a bank transfer, and then send us the transaction ID. Prices include 15% VAT. We add the points after we confirm the payment, usually within a few hours. If we cannot find a payment, we reject the request and tell you why.',
      'There is no monthly fee and no lock-in. When your points run out, automatic replies pause until you buy more. You can set a daily spending limit. Prices may change; new prices are shown before you pay. Points are not cash, cannot be transferred and, unless the law requires otherwise, are not refundable once used. If you paid by mistake and have not used the points, contact us.'
    ]
  },
  {
    title: 'Your content',
    body: [
      'Your messages, contacts, settings and notes remain yours. You give us permission to store and process them only to run Sheuli for you, as described in our Privacy Policy.',
      'The Sheuli name, logo, software and design belong to Bornosoft. You may not copy or reuse them without our written permission.'
    ]
  },
  {
    title: 'Service availability',
    body: [
      'We work to keep Sheuli running, but it is provided “as is” and “as available”. It may be interrupted by maintenance, outages at our hosting or AI providers, changes made by WhatsApp, or your phone or internet connection. We do not promise that every message will be answered.'
    ]
  },
  {
    title: 'Limitation of liability',
    body: [
      'To the extent the law allows, Bornosoft is not liable for indirect or consequential losses, or for any loss caused by a message Sheuli sent or did not send, by WhatsApp restricting your account, or by a service interruption. Our total liability to you for any claim is limited to the amount you paid us for credit in the three months before the claim.',
      'Nothing in these terms limits rights you have under the consumer protection laws of Bangladesh that cannot be limited.'
    ]
  },
  {
    title: 'Ending your use',
    body: [
      'You can stop using Sheuli at any time: switch replies off and remove Sheuli from WhatsApp → Linked devices on your phone. To delete your account and data, contact us through bornosoft.bd.',
      'We may close accounts that break these terms or that have been inactive for a long time, with notice where we reasonably can.'
    ]
  },
  {
    title: 'Changes and governing law',
    body: [
      'We may update these terms. When the change is important we will tell you in the dashboard or by email before it applies. Using Sheuli after that means you accept the new terms.',
      'These terms are governed by the laws of Bangladesh, and the courts of Dhaka have jurisdiction over any dispute.'
    ]
  },
  {
    title: 'Contact',
    body: ['Questions about these terms: contact Bornosoft through bornosoft.bd.']
  }
];

export default function Terms() {
  return (
    <DocPage
      title={tr('Terms & Conditions')}
      updated="1 December 2026"
      intro={tr('The rules for using Sheuli, in plain words.')}
      sections={SECTIONS}
    />
  );
}
