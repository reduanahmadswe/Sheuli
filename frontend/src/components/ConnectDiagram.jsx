// The landing page's picture of how everything connects: where people write,
// Sheuli in the middle, and what it works with.
import { LuArrowRight, LuCalendarDays, LuMail, LuMessageCircle, LuPackage, LuSend, LuShoppingBag } from 'react-icons/lu';
import Logo from './Logo.jsx';
import { tr } from '../lib/i18n.js';

const CHANNELS = [
  { icon: LuMessageCircle, name: 'WhatsApp', note: tr('Scan a QR code') },
  { icon: LuSend, name: 'Telegram', note: tr('Paste your bot token') },
  { icon: LuMail, name: 'Gmail', note: tr('Google button · early access') }
];
const TOOLS = [
  { icon: LuPackage, name: tr('Products'), note: tr('Excel, CSV or Google Sheet') },
  { icon: LuShoppingBag, name: tr('Orders'), note: tr('Order ID, your sheet and a phone alert') },
  { icon: LuCalendarDays, name: tr('Google Calendar'), note: tr('Knows when you are busy') }
];

// A thin strip for the hero.
export function HeroFlow() {
  const group = (items) => (
    <span className="flex gap-1.5">
      {items.map((i) => (
        <span key={i.name} title={i.name} className="flex h-9 w-9 items-center justify-center rounded-full border border-white/15 bg-white/[0.06]">
          <i.icon className="h-4 w-4" aria-hidden="true" />
          <span className="sr-only">{i.name}</span>
        </span>
      ))}
    </span>
  );
  return (
    <a href="#business" className="mt-8 block w-fit rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-white/90 transition-colors hover:bg-white/[0.08]">
      <span className="flex flex-wrap items-center gap-2.5">
        {group(CHANNELS)}
        <LuArrowRight className="h-4 w-4 text-white/40" aria-hidden="true" />
        <span className="rounded-full bg-saffron px-3 py-1.5 text-sm font-semibold text-white">Sheuli</span>
        <LuArrowRight className="h-4 w-4 text-white/40" aria-hidden="true" />
        {group(TOOLS)}
      </span>
      <span className="mt-2 block text-xs text-white/60">{tr('For business: chats and email in, products, orders and calendar connected.')}</span>
    </a>
  );
}

function Column({ title, items }) {
  return (
    <div>
      <h3 className="text-sm font-semibold text-muted">{title}</h3>
      <ul className="mt-3 space-y-3">
        {items.map((i) => (
          <li key={i.name} className="card flex items-center gap-3 p-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-saffron/10 text-saffron">
              <i.icon className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className="block font-medium text-ink">{i.name}</span>
              <span className="block text-xs text-muted">{i.note}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const Arrow = () => <LuArrowRight className="mx-auto h-7 w-7 rotate-90 text-saffron lg:rotate-0" aria-hidden="true" />;

// A real order, the way a customer would type it.
const CHAT = [
  ['them', 'vai cotton panjabi 2 ta nibo. nam Rahim, Mirpur 10, 01711000000'],
  ['bot', 'Ji! Cotton Panjabi × 2 = ৳2,500. Rahim, Mirpur 10, 01711000000. Confirm korbo?'],
  ['them', 'ha'],
  ['bot', 'Order hoye geche ✅ Apnar order ID: SH-1001']
];

const ORDER_STEPS = [
  [tr('Customer writes naturally'), tr('In Bangla, English or Banglish, all at once or bit by bit.')],
  [tr('Sheuli asks only what is missing'), tr('You decide what is needed and write your own rules in a text box.')],
  [tr('Customer says yes'), tr('Prices come only from your product list.')],
  [tr('Order ID is created'), tr('With your own prefix. You get it on your phone and in your sheet.')]
];

export default function BusinessShowcase() {
  return (
    <section id="business" className="scroll-mt-20 border-t border-line px-4 py-20 sm:px-6 lg:py-28">
      <div className="mx-auto max-w-6xl">
        <h2 className="font-display text-[32px] font-normal leading-tight tracking-[-0.01em] text-brand sm:text-[40px]">{tr('Connect once, run your shop from chat')}</h2>
        <p className="mt-4 max-w-xl text-muted">{tr('A business account joins your chats, your email and your product list to one assistant.')}</p>

        <div className="mt-12 grid items-center gap-5 lg:grid-cols-[1fr_auto_0.9fr_auto_1fr]">
          <Column title={tr('1. Customers write here')} items={CHANNELS} />
          <Arrow />
          <div className="band flex flex-col items-center p-8 text-center">
            <Logo size={56} />
            <p className="mt-4 font-display text-2xl">Sheuli</p>
            <p className="mt-2 text-sm text-white/75">{tr('2. Answers in their language, from your information only.')}</p>
          </div>
          <Arrow />
          <Column title={tr('3. Works with your business')} items={TOOLS} />
        </div>

        <div className="mt-16 grid gap-10 lg:grid-cols-2">
          <ol className="space-y-6">
            {ORDER_STEPS.map(([title, text], i) => (
              <li key={title} className="flex gap-4">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-saffron/10 font-semibold tabular-nums text-saffron">{i + 1}</span>
                <span>
                  <span className="block font-medium text-ink">{title}</span>
                  <span className="mt-1 block text-sm leading-6 text-muted">{text}</span>
                </span>
              </li>
            ))}
          </ol>
          <div className="space-y-2 self-start rounded-2xl bg-[#EFEAE2] p-4 text-[14px] leading-snug text-[#111B21]" aria-label={tr('Example order chat')}>
            {CHAT.map(([from, text]) => (
              <div key={text} className={`flex ${from === 'bot' ? 'justify-end' : ''}`}>
                <p className={`max-w-[85%] rounded-lg px-3 py-2 shadow-sm ${from === 'bot' ? 'rounded-tr-none bg-[#D9FDD3]' : 'rounded-tl-none bg-white'}`}>{text}</p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
