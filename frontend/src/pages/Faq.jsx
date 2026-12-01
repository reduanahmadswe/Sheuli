import { Link } from 'react-router-dom';
import { LuChevronDown } from 'react-icons/lu';
import DocPage from '../components/DocPage.jsx';
import { tr } from '../lib/i18n.js';

// Answers match how Sheuli works today (backend/config.js defaults,
// whatsapp.js, CommandGuide). Keep them in step.
const GROUPS = [
  {
    title: 'Getting started',
    items: [
      {
        q: 'What is Sheuli?',
        a: 'An assistant that answers your personal WhatsApp chats for you while you are busy, in class, at work or asleep. It replies politely, in the language the other person used, following your own greeting, answers and rules.'
      },
      {
        q: 'How do I set it up?',
        a: 'Create an account, then scan the QR code from WhatsApp → Settings → Linked devices, the same way you use WhatsApp Web. Choose your greeting and switch replies on. It takes about two minutes.'
      },
      {
        q: 'Do I need a new number or a second phone?',
        a: 'No. Sheuli works with your own WhatsApp number as a linked device. You keep using WhatsApp on your phone as usual.'
      },
      {
        q: 'How do I turn it on and off?',
        a: 'Use the switch on the Overview page, or send /on and /off in your own “Message yourself” chat on WhatsApp. You can also set a schedule, for example on every night from 11 PM to 7:30 AM.'
      }
    ]
  },
  {
    title: 'Replies',
    items: [
      {
        q: 'Which languages does it reply in?',
        a: 'Bangla, Banglish (Bangla written in English letters) and English. It answers in the same language and script as the message it received.'
      },
      {
        q: 'Will it make promises for me?',
        a: 'No. Sheuli is told never to make promises or commitments for you and never to share your private information. For urgent matters it asks the person to call you.'
      },
      {
        q: 'Does it reply in groups?',
        a: 'No. Sheuli only answers personal one-to-one chats. Groups, communities and channels are ignored.'
      },
      {
        q: 'What if I reply myself?',
        a: 'When you answer a chat yourself, Sheuli stays quiet in that chat for a while so it never talks over you.'
      },
      {
        q: 'Can I check replies before they are sent?',
        a: 'Yes. Turn on draft mode in Settings: Sheuli writes the reply and waits for you to approve, edit or discard it.'
      },
      {
        q: 'Can it read photos and voice notes?',
        a: 'Yes. It reads what is in a photo and listens to voice notes, then replies to them by text, or with a voice reply if you turn that on.'
      }
    ]
  },
  {
    title: 'Cost and credit',
    items: [
      {
        q: 'How much does it cost?',
        a: 'You get 10,000 free points when you sign up, enough for about 3,000 replies. After that you pay only for what you use: a text reply is about 3 points, reading a photo about 5 points and a voice note about 60 points per minute. 10,000 points cost ৳160, VAT included. There is no monthly fee.'
      },
      {
        q: 'How do I buy points?',
        a: 'Open Buy credit in the dashboard, choose a package and pay in taka with Bangla QR (any app), bKash, Nagad, Rocket or a bank transfer. Then enter your number and the transaction ID. We check the payment and add the points, usually within a few hours.'
      },
      {
        q: 'Do I need a card or an international payment?',
        a: 'No. You pay in taka with Bangladeshi apps and banks. There is no card payment and no international gateway.'
      },
      {
        q: 'What happens when my credit runs out?',
        a: 'Automatic replies pause and you see a notice in the dashboard. Nothing else is lost; replies continue as soon as you buy more points.'
      },
      {
        q: 'Can I limit how much I spend?',
        a: 'Yes. Set a daily spending limit in Settings. When today’s limit is reached, Sheuli stops spending until the next day.'
      }
    ]
  },
  {
    title: 'Privacy and safety',
    items: [
      {
        q: 'Who can see my messages?',
        a: 'Only you, in your own dashboard. To write a reply, the message and recent conversation are sent to our AI provider, which does not use them to train its models. We never sell your data or use it for ads.'
      },
      {
        q: 'Can I stop Sheuli replying to certain people?',
        a: 'Yes. Block any contact from the Contacts page and they will never get an automatic reply.'
      },
      {
        q: 'Is it allowed by WhatsApp?',
        a: 'Sheuli connects through WhatsApp’s linked-devices feature but is not an official WhatsApp product. WhatsApp may limit accounts that use automation, so use it for normal personal replies, never for bulk or promotional messages.'
      },
      {
        q: 'How do I remove Sheuli completely?',
        a: 'Switch replies off, then remove Sheuli from WhatsApp → Linked devices on your phone. To delete your account and data, contact Bornosoft through bornosoft.bd.'
      }
    ]
  }
];

export default function Faq() {
  return (
    <DocPage
      title={tr('Frequently asked questions')}
      intro={tr('Short answers about setup, replies, cost and privacy.')}
    >
      <div className="space-y-12">
        {GROUPS.map((g) => (
          <section key={g.title}>
            <h2 className="text-xl font-medium text-brand">{g.title}</h2>
            <div className="mt-4 divide-y divide-line rounded-2xl border border-line bg-card">
              {g.items.map((item) => (
                <details key={item.q} className="group px-5">
                  <summary className="flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-4 py-4 font-medium text-ink [&::-webkit-details-marker]:hidden">
                    {item.q}
                    <LuChevronDown
                      className="h-[18px] w-[18px] shrink-0 text-muted transition-transform group-open:rotate-180"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                  </summary>
                  <p className="pb-5 text-[15px] leading-7 text-ink/85">{item.a}</p>
                </details>
              ))}
            </div>
          </section>
        ))}

        <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-line bg-soft p-6 sm:flex-row sm:items-center">
          <div>
            <p className="font-medium text-ink">{tr('Still have a question?')}</p>
            <p className="mt-1 text-sm text-muted">{tr('Start with the free credit, or ask the Bornosoft team.')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a href="https://bornosoft.bd" target="_blank" rel="noopener" className="btn-secondary">
              {tr('Contact Bornosoft')}
            </a>
            <Link to="/login?mode=signup" className="btn-primary">
              {tr('Create free account')}
            </Link>
          </div>
        </div>
      </div>
    </DocPage>
  );
}
