// The landing page's business story: a real order, from the first message to
// the order ID. (The hero picture already shows what connects to what.)
import { tr } from '../lib/i18n.js';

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
        <h2 className="section-heading">{tr('Connect once, run your shop from chat')}</h2>
        <p className="section-lede">{tr('A business account joins your chats, your email and your product list to one assistant.')}</p>

        <div className="mt-12 grid items-start gap-10 lg:grid-cols-2">
          <ol className="space-y-6">
            {ORDER_STEPS.map(([title, text], i) => (
              <li key={title} className="flex gap-4">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-saffron/10 font-semibold tabular-nums text-accent-strong">{i + 1}</span>
                <span>
                  <span className="block font-medium text-ink">{title}</span>
                  <span className="mt-1 block text-sm leading-6 text-muted">{text}</span>
                </span>
              </li>
            ))}
          </ol>
          <div className="space-y-2 rounded-2xl border border-line bg-[#EFEAE2] p-4 text-[14px] leading-snug text-[#111B21]" aria-label={tr('Example order chat')}>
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
