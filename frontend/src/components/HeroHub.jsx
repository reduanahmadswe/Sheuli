// The hero's moving picture: a customer writes on a channel, it travels to
// Sheuli, Sheuli turns, looks something up in the business and answers.
import { useEffect, useState } from 'react';
import { LuCalendarDays, LuCheck, LuPackage, LuShoppingBag } from 'react-icons/lu';
import { SiInstagram, SiMessenger, SiTelegram, SiWhatsapp } from 'react-icons/si';
import { tr } from '../lib/i18n.js';

// Positions are in the drawing's own units (400 × 380).
const WIDTH = 400;
const HEIGHT = 380;
const MIDDLE = HEIGHT / 2;
const NODES = {
  whatsapp: { icon: SiWhatsapp, name: 'WhatsApp', tint: '#25D366', x: 54, y: 44, brand: 'bg-[#25D366]' },
  messenger: { icon: SiMessenger, name: 'Messenger', tint: '#0866FF', x: 54, y: 141, brand: 'bg-[linear-gradient(135deg,#00B2FF,#006AFF_45%,#A033FF_80%,#FF5C87)]' },
  instagram: { icon: SiInstagram, name: 'Instagram', tint: '#E1306C', x: 54, y: 239, brand: 'bg-[radial-gradient(circle_at_30%_107%,#FDF497_0%,#FDF497_5%,#FD5949_45%,#D6249F_60%,#285AEB_90%)]' },
  telegram: { icon: SiTelegram, name: 'Telegram', tint: '#229ED9', x: 54, y: 336, brand: 'bg-[#229ED9]' },
  products: { icon: LuPackage, name: tr('Products'), tint: '#FBBF24', x: 346, y: 52 },
  orders: { icon: LuShoppingBag, name: tr('Orders'), tint: '#FB923C', x: 346, y: MIDDLE },
  calendar: { icon: LuCalendarDays, name: tr('Calendar'), tint: '#38BDF8', x: 346, y: 328 }
};
const CHANNELS = ['whatsapp', 'messenger', 'instagram', 'telegram'];
const TOOLS = ['products', 'orders', 'calendar'];

const STORIES = [
  { from: 'whatsapp', to: 'products', ask: 'Cotton panjabi koto?', reply: '৳1,250. 2 ta nile ৳2,500.', done: tr('Price taken from your product list') },
  { from: 'whatsapp', to: 'orders', ask: 'ha, 2 ta confirm koren', reply: 'Order hoye geche ✅ ID: SH-1001', done: tr('Order saved, you get an alert') },
  { from: 'messenger', to: 'products', ask: 'Ei dress ta stock e ache?', reply: 'Ji ache! M ar L size, ৳1,450.', done: tr('Answered on your Facebook Page') },
  { from: 'instagram', to: 'orders', ask: 'Delivery charge koto?', reply: 'Dhaka te ৳60, baire ৳120.', done: tr('Replied in Instagram Direct') },
  { from: 'telegram', to: 'calendar', ask: 'Kal 5 tay free achen?', reply: '5 tay busy, 6 tay free.', done: tr('Checked against your calendar') }
];
const STEP_MS = 5000;

// Where the loose petals fly when a message lands, in pixels.
const BURST = [
  [-86, -58], [-38, -96], [44, -92], [92, -50], [96, 46], [40, 94], [-46, 90], [-94, 40]
];

// The picture leans a little towards the mouse.
function lean(event) {
  if (event.pointerType !== 'mouse') return;
  const box = event.currentTarget.getBoundingClientRect();
  const x = (event.clientX - box.left) / box.width - 0.5;
  const y = (event.clientY - box.top) / box.height - 0.5;
  event.currentTarget.style.setProperty('--ry', `${x * 9}deg`);
  event.currentTarget.style.setProperty('--rx', `${-y * 9}deg`);
}
const settle = (event) => {
  event.currentTarget.style.setProperty('--ry', '0deg');
  event.currentTarget.style.setProperty('--rx', '0deg');
};

// Each connection runs from where the data starts to where it goes.
const wire = (id) => {
  const n = NODES[id];
  return CHANNELS.includes(id)
    ? { d: `M106 ${n.y} C 136 ${n.y}, 128 ${MIDDLE}, 148 ${MIDDLE}`, start: [106, n.y], end: [148, MIDDLE] }
    : { d: `M252 ${MIDDLE} C 272 ${MIDDLE}, 264 ${n.y}, 294 ${n.y}`, start: [252, MIDDLE], end: [294, n.y] };
};
const place = (x, y) => ({ left: `${(x / WIDTH) * 100}%`, top: `${(y / HEIGHT) * 100}%` });

export default function HeroHub() {
  const [step, setStep] = useState(0);
  const [held, setHeld] = useState(false);
  const story = STORIES[step];

  useEffect(() => {
    if (held) return undefined;
    const timer = setTimeout(() => setStep((s) => (s + 1) % STORIES.length), STEP_MS);
    return () => clearTimeout(timer);
  }, [step, held]);

  const pick = (id) => {
    const found = STORIES.findIndex((s) => s.from === id || s.to === id);
    if (found >= 0) setStep(found);
  };

  return (
    <figure
      className="relative mx-auto w-full max-w-[500px]"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <div
        onPointerMove={lean}
        onPointerLeave={settle}
        className="relative w-full transition-transform duration-300 ease-out [transform:perspective(900px)_rotateX(var(--rx,0deg))_rotateY(var(--ry,0deg))]"
        style={{ aspectRatio: `${WIDTH} / ${HEIGHT}` }}
      >
        <div
          className="pointer-events-none absolute -inset-6 [background-image:radial-gradient(rgb(var(--muted)/0.28)_1px,transparent_1px)] [background-size:18px_18px] [mask-image:radial-gradient(closest-side,black,transparent)]"
          aria-hidden="true"
        />
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
          <defs>
            <radialGradient id="hub-glow">
              <stop offset="0%" stopColor="#F97316" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#F97316" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx={WIDTH / 2} cy={MIDDLE} r="92" fill="url(#hub-glow)" />
          <circle cx={WIDTH / 2} cy={MIDDLE} r="74" fill="none" stroke="rgb(var(--line))" strokeWidth="1" strokeDasharray="2 5" />
          <circle cx={WIDTH / 2} cy={MIDDLE} r="96" fill="none" stroke="rgb(var(--line))" strokeOpacity="0.6" strokeWidth="1" />
          {/* Always connected: each wire plugs in once, then data keeps trickling along it. */}
          {Object.keys(NODES).map((id, i) => {
            const { d, start, end } = wire(id);
            const delay = `${0.15 + i * 0.16}s`;
            return (
              <g key={id}>
                <path d={d} pathLength="100" fill="none" stroke="rgb(var(--line))" strokeWidth="1.5" className="hub-draw" style={{ '--delay': delay }} />
                <g className="hub-appear" style={{ '--delay': `${0.75 + i * 0.16}s` }}>
                  <path d={d} pathLength="100" fill="none" stroke="rgb(var(--muted))" strokeOpacity="0.55" strokeWidth="2" strokeLinecap="round" className="hub-flow" />
                  {[start, end].map(([x, y], p) => (
                    <circle key={p} cx={x} cy={y} r="3" fill="rgb(var(--card))" stroke="rgb(var(--muted))" strokeOpacity="0.6" strokeWidth="1.5" />
                  ))}
                </g>
              </g>
            );
          })}

          {/* The conversation happening now: the wire lights up, a spark crosses it
              and the plug at the far end flashes. */}
          {[
            [story.from, 0.1],
            [story.to, 1.15]
          ].map(([id, at]) => {
            const { d, start, end } = wire(id);
            return (
              <g key={`${step}-${id}`}>
                <path d={d} pathLength="100" fill="none" stroke="#F97316" strokeWidth="2.5" strokeLinecap="round" className="hub-connect" style={{ '--delay': `${at}s` }} />
                <path d={d} pathLength="100" fill="none" stroke="rgb(var(--ink))" strokeWidth="5" strokeLinecap="round" className="hub-bead" style={{ '--delay': `${at}s` }} />
                {[
                  [start, at],
                  [end, at + 0.75]
                ].map(([[x, y], when], p) => (
                  <g key={p}>
                    <circle cx={x} cy={y} r="5" fill="#F97316" className="hub-appear" style={{ '--delay': `${when}s` }} />
                    <circle cx={x} cy={y} r="6" fill="none" stroke="#F97316" strokeWidth="2" className="hub-spark" style={{ '--delay': `${when}s` }} />
                  </g>
                ))}
              </g>
            );
          })}

        </svg>

        {/* Sheuli in the middle: the twisted petals turn when a message lands. */}
        <div className="absolute w-[27%] -translate-x-1/2 -translate-y-1/2" style={place(WIDTH / 2, MIDDLE)}>
          {BURST.map(([dx, dy], i) => (
            <span key={`${step}-${i}`} className="hub-petal absolute left-1/2 top-1/2 h-2.5 w-1.5 rounded-full bg-saffron" style={{ '--dx': `${dx}px`, '--dy': `${dy}px`, '--delay': '1.05s' }} aria-hidden="true" />
          ))}
          <span key={`ring${step}`} className="hub-ring absolute inset-0 rounded-full border-2 border-saffron" style={{ '--delay': '1s' }} aria-hidden="true" />
          <div className="relative flex aspect-square items-center justify-center rounded-full bg-[radial-gradient(circle_at_30%_25%,#2A2A2A,#0A0A0A_70%)] shadow-[0_18px_40px_-12px_rgb(0_0_0/0.45),inset_0_1px_0_rgb(255_255_255/0.12)] ring-1 ring-black/40 dark:ring-white/10">
            <svg key={step} viewBox="0 0 64 64" className="hub-turn w-[78%]" style={{ '--delay': '0.95s' }} aria-hidden="true">
              <g fill="#FFFFFF">
                {[0, 60, 120, 180, 240, 300].map((deg) => (
                  <path key={deg} d="M32 32C31.2 25.5 30.6 18.6 30.8 12.6C30.9 9.9 33.4 8.9 35 10.4L35.9 11.2L37 10.6C38.9 9.8 41 11.4 40.8 13.9C40.2 20.6 36.6 27.4 32 32Z" transform={`rotate(${deg} 32 32)`} />
                ))}
              </g>
              <circle cx="32" cy="32" r="4.4" fill="#F97316" />
            </svg>
          </div>
          <p className="absolute left-1/2 top-full mt-3 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-line bg-card/90 px-2.5 py-1 text-xs font-semibold shadow-sm backdrop-blur">
            <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
              <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:hidden" />
              <span className="relative h-1.5 w-1.5 rounded-full bg-emerald-500" />
            </span>
            Sheuli
          </p>
        </div>

        {Object.entries(NODES).map(([id, node]) => {
          const on = story.from === id || story.to === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => pick(id)}
              aria-pressed={on}
              style={place(node.x, node.y)}
              className={`absolute flex ${node.brand ? 'h-[21%]' : 'h-[22%]'} w-[26%] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center gap-1.5 rounded-[18px] border bg-card/90 px-1 backdrop-blur transition-all duration-500 ${
                on
                  ? 'border-saffron/70 shadow-[0_0_0_4px_rgb(249_115_22/0.12),0_14px_30px_-12px_rgb(249_115_22/0.45)] -mt-[3px]'
                  : 'border-line shadow-[0_6px_18px_-10px_rgb(0_0_0/0.25)] hover:border-muted/40'
              }`}
            >
              <span className="hub-appear absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-emerald-400" style={{ '--delay': '1.7s' }} aria-hidden="true" />
              {node.brand ? (
                <span className={`flex h-8 w-8 items-center justify-center rounded-xl text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25)] sm:h-9 sm:w-9 ${node.brand}`}>
                  <node.icon className="h-4 w-4 sm:h-[18px] sm:w-[18px]" aria-hidden="true" />
                </span>
              ) : (
                <span className="flex h-8 w-8 items-center justify-center rounded-xl sm:h-10 sm:w-10" style={{ backgroundColor: `${node.tint}1F` }}>
                  <node.icon className="h-4 w-4 sm:h-5 sm:w-5" style={{ color: node.tint }} aria-hidden="true" />
                </span>
              )}
              <span className="text-xs font-semibold leading-none sm:text-sm">{node.name}</span>
              {node.note && <span className="text-[11px] leading-none text-muted">{node.note}</span>}
            </button>
          );
        })}
      </div>

      <figcaption className="mt-7">
        <div className="overflow-hidden rounded-2xl border border-line bg-card/90 shadow-[0_10px_30px_-18px_rgb(0_0_0/0.35)] backdrop-blur">
          <div className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-xs">
            {(() => {
              const From = NODES[story.from];
              return (
                <span className={`flex h-6 w-6 items-center justify-center rounded-lg text-white ${From.brand}`}>
                  <From.icon className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              );
            })()}
            <span className="font-semibold text-ink">{NODES[story.from].name}</span>
            <span className="text-muted">→ {NODES[story.to].name}</span>
            <span className="ml-auto tabular-nums text-muted">{step + 1} / {STORIES.length}</span>
          </div>
        <div key={step} className="min-h-[148px] space-y-2 bg-[#EFEAE2] p-3 text-[14px] leading-snug text-[#111B21] dark:bg-[#0B141A] dark:text-[#E9EDEF]">
          <p className="hub-after w-fit max-w-[85%] rounded-xl rounded-tl-none bg-white px-3 py-2 shadow-[0_1px_0.5px_rgb(0_0_0/0.13)] dark:bg-[#202C33]" style={{ '--delay': '0s' }}>
            <span className="mb-0.5 block text-[11px] font-semibold text-[#667781] dark:text-[#8696A0]">{NODES[story.from].name}</span>
            {story.ask}
          </p>
          <div className="grid justify-items-end">
            <p className="hub-typing flex h-9 items-center gap-1 self-start rounded-xl rounded-tr-none bg-[#D9FDD3] px-3 [grid-area:1/1] dark:bg-[#005C4B]" style={{ '--delay': '0.9s' }} aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#54656F] dark:bg-[#E9EDEF]" style={{ animationDelay: `${i * 160}ms` }} />
              ))}
            </p>
            <p className="hub-after max-w-[85%] rounded-xl rounded-tr-none bg-[#D9FDD3] px-3 py-2 shadow-[0_1px_0.5px_rgb(0_0_0/0.13)] [grid-area:1/1] dark:bg-[#005C4B]" style={{ '--delay': '2.1s' }}>
              <span className="mb-0.5 block text-[11px] font-semibold text-[#B54708] dark:text-[#FDBA74]">Sheuli</span>
              {story.reply}
            </p>
          </div>
          <p className="hub-pop ml-auto flex w-fit items-center gap-1.5 rounded-full border border-emerald-600/30 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-800 dark:text-emerald-300" style={{ '--delay': '2.6s' }}>
            <LuCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {story.done}
          </p>
        </div>
        </div>
        <div className="mt-3 flex justify-center">
          {STORIES.map((s, i) => (
            <button key={s.ask} type="button" onClick={() => setStep(i)} aria-label={tr('Example {n}', { n: i + 1 })} aria-current={i === step} className="flex h-8 min-w-8 items-center justify-center px-1">
              <span className={`block h-1.5 overflow-hidden rounded-full transition-all duration-300 ${i === step ? 'w-10 bg-line' : 'w-1.5 bg-muted/40'}`}>
                {i === step && <span key={`${step}-${held}`} className={`block h-full w-full origin-left rounded-full bg-saffron ${held ? '' : 'hub-progress'}`} style={{ '--step': `${STEP_MS}ms` }} />}
              </span>
            </button>
          ))}
        </div>
      </figcaption>
    </figure>
  );
}
