// The hero's moving picture: a customer writes on a channel, it travels to
// Sheuli, Sheuli turns, looks something up in the business and answers.
import { useEffect, useState } from 'react';
import { LuCalendarDays, LuCheck, LuMail, LuMessageCircle, LuPackage, LuSend, LuShoppingBag } from 'react-icons/lu';
import { tr } from '../lib/i18n.js';

// Positions are in the drawing's own units (400 × 380).
const WIDTH = 400;
const HEIGHT = 380;
const MIDDLE = HEIGHT / 2;
const NODES = {
  whatsapp: { icon: LuMessageCircle, name: 'WhatsApp', tint: '#25D366', x: 54, y: 52 },
  telegram: { icon: LuSend, name: 'Telegram', tint: '#4DB6F0', x: 54, y: MIDDLE },
  gmail: { icon: LuMail, name: 'Gmail', note: tr('early access'), tint: '#F87171', x: 54, y: 328 },
  products: { icon: LuPackage, name: tr('Products'), tint: '#FBBF24', x: 346, y: 52 },
  orders: { icon: LuShoppingBag, name: tr('Orders'), tint: '#FB923C', x: 346, y: MIDDLE },
  calendar: { icon: LuCalendarDays, name: tr('Calendar'), tint: '#A5B4FC', x: 346, y: 328 }
};
const CHANNELS = ['whatsapp', 'telegram', 'gmail'];
const TOOLS = ['products', 'orders', 'calendar'];

const STORIES = [
  { from: 'whatsapp', to: 'products', ask: 'Cotton panjabi koto?', reply: '৳1,250. 2 ta nile ৳2,500.', done: tr('Price taken from your product list') },
  { from: 'whatsapp', to: 'orders', ask: 'ha, 2 ta confirm koren', reply: 'Order hoye geche ✅ ID: SH-1001', done: tr('Order saved, you get an alert') },
  { from: 'gmail', to: 'products', ask: 'Please send your price list.', reply: 'Here are our current prices…', done: tr('Answered with a designed email') },
  { from: 'telegram', to: 'calendar', ask: 'Kal 5 tay free achen?', reply: '5 tay busy, 6 tay free.', done: tr('Checked against your calendar') }
];
const STEP_MS = 5000;

// The night above the courtyard. [left %, top %, size px, delay s]
const STARS = [
  [4, 12, 2, 0], [11, 38, 1, 1.2], [17, 7, 2, 2.1], [24, 62, 1, 0.6], [31, 18, 1, 1.8], [38, 48, 2, 2.7],
  [44, 9, 1, 0.3], [49, 71, 1, 1.5], [55, 26, 2, 2.4], [62, 5, 1, 0.9], [68, 57, 1, 2.0], [73, 15, 2, 0.4],
  [79, 41, 1, 1.1], [85, 8, 1, 2.9], [90, 33, 2, 1.7], [96, 19, 1, 0.2], [93, 66, 1, 2.3], [7, 74, 1, 1.9]
];

export function NightSky() {
  return (
    <div className="pointer-events-none absolute inset-0" aria-hidden="true">
      {/* A low moon behind the picture on wide screens, higher on phones. */}
      <div className="absolute right-[-20%] top-[45%] h-[620px] w-[620px] rounded-full bg-[radial-gradient(closest-side,rgb(129_140_248_/_0.28),transparent)] lg:right-[-4%] lg:top-[4%] lg:h-[760px] lg:w-[760px]" />
      <div className="absolute bottom-[8%] left-[-18%] h-[480px] w-[480px] rounded-full bg-[radial-gradient(closest-side,rgb(249_115_22_/_0.16),transparent)]" />
      {STARS.map(([left, top, size, delay], i) => (
        <span key={i} className="hub-star absolute rounded-full bg-white" style={{ left: `${left}%`, top: `${top}%`, width: size + 1, height: size + 1, '--delay': `${delay}s` }} />
      ))}
    </div>
  );
}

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
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="absolute inset-0 h-full w-full overflow-visible" aria-hidden="true">
          {/* Always connected: each wire plugs in once, then data keeps trickling along it. */}
          {Object.keys(NODES).map((id, i) => {
            const { d, start, end } = wire(id);
            const delay = `${0.15 + i * 0.16}s`;
            return (
              <g key={id}>
                <path d={d} pathLength="100" fill="none" stroke="rgb(255 255 255 / 0.16)" strokeWidth="2" className="hub-draw" style={{ '--delay': delay }} />
                <g className="hub-appear" style={{ '--delay': `${0.75 + i * 0.16}s` }}>
                  <path d={d} pathLength="100" fill="none" stroke={NODES[id].tint} strokeOpacity="0.75" strokeWidth="2.5" strokeLinecap="round" className="hub-flow" />
                  {[start, end].map(([x, y], p) => (
                    <circle key={p} cx={x} cy={y} r="3.5" fill="#0D0B24" stroke={NODES[id].tint} strokeWidth="1.8" />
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
                <path d={d} pathLength="100" fill="none" stroke="#F97316" strokeOpacity="0.35" strokeWidth="9" strokeLinecap="round" className="hub-connect" style={{ '--delay': `${at}s` }} />
                <path d={d} pathLength="100" fill="none" stroke="#FDBA74" strokeWidth="2.5" strokeLinecap="round" className="hub-connect" style={{ '--delay': `${at}s` }} />
                <path d={d} pathLength="100" fill="none" stroke="#FFFFFF" strokeWidth="6" strokeLinecap="round" className="hub-bead" style={{ '--delay': `${at}s` }} />
                {[
                  [start, at],
                  [end, at + 0.75]
                ].map(([[x, y], when], p) => (
                  <g key={p}>
                    <circle cx={x} cy={y} r="5" fill="#FDBA74" className="hub-appear" style={{ '--delay': `${when}s` }} />
                    <circle cx={x} cy={y} r="6" fill="none" stroke="#FDBA74" strokeWidth="2" className="hub-spark" style={{ '--delay': `${when}s` }} />
                  </g>
                ))}
              </g>
            );
          })}

          <circle cx={WIDTH / 2} cy={MIDDLE} r="64" fill="none" stroke="rgb(249 115 22 / 0.45)" strokeWidth="1.5" strokeDasharray="2 9" strokeLinecap="round" className="hub-orbit" />
          <g className="hub-orbit-back">
            <circle cx={WIDTH / 2} cy={MIDDLE} r="76" fill="none" stroke="rgb(165 180 252 / 0.22)" strokeWidth="1" />
            <circle cx={WIDTH / 2 + 76} cy={MIDDLE} r="3" fill="#A5B4FC" />
            <circle cx={WIDTH / 2 - 76} cy={MIDDLE} r="2" fill="#FDBA74" />
          </g>
        </svg>

        {/* Sheuli in the middle: the twisted petals turn when a message lands. */}
        <div className="absolute w-[27%] -translate-x-1/2 -translate-y-1/2" style={place(WIDTH / 2, MIDDLE)}>
          <span className="hub-breathe absolute -inset-5 rounded-full bg-[radial-gradient(closest-side,rgb(249_115_22_/_0.55),transparent)]" aria-hidden="true" />
          {BURST.map(([dx, dy], i) => (
            <span key={`${step}-${i}`} className="hub-petal absolute left-1/2 top-1/2 h-2.5 w-1.5 rounded-full bg-white" style={{ '--dx': `${dx}px`, '--dy': `${dy}px`, '--delay': '1.05s' }} aria-hidden="true" />
          ))}
          <span key={`ring${step}`} className="hub-ring absolute inset-0 rounded-full border-2 border-saffron" style={{ '--delay': '1s' }} aria-hidden="true" />
          <div className="relative flex aspect-square items-center justify-center rounded-full bg-[#0D0B24] shadow-[0_0_0_8px_rgb(249_115_22_/_0.12),0_18px_50px_rgb(0_0_0_/_0.45)] ring-1 ring-white/15">
            <svg key={step} viewBox="0 0 64 64" className="hub-turn w-[78%]" style={{ '--delay': '0.95s' }} aria-hidden="true">
              <g fill="#FFFFFF">
                {[0, 60, 120, 180, 240, 300].map((deg) => (
                  <path key={deg} d="M32 32C31.2 25.5 30.6 18.6 30.8 12.6C30.9 9.9 33.4 8.9 35 10.4L35.9 11.2L37 10.6C38.9 9.8 41 11.4 40.8 13.9C40.2 20.6 36.6 27.4 32 32Z" transform={`rotate(${deg} 32 32)`} />
                ))}
              </g>
              <circle cx="32" cy="32" r="4.4" fill="#F97316" />
            </svg>
          </div>
          <p className="absolute inset-x-0 top-full mt-2.5 text-center text-sm font-semibold">Sheuli</p>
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
              className={`absolute flex h-[22%] w-[26%] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center gap-1 rounded-2xl border px-1 transition-colors duration-500 ${
                on ? 'border-saffron bg-white/[0.14] shadow-[0_0_28px_rgb(249_115_22_/_0.45)]' : 'border-white/10 bg-white/[0.05] hover:bg-white/10'
              }`}
            >
              <span className="hub-appear absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-emerald-400" style={{ '--delay': '1.7s' }} aria-hidden="true" />
              <node.icon className="h-5 w-5 sm:h-6 sm:w-6" style={{ color: node.tint }} aria-hidden="true" />
              <span className="text-xs font-semibold sm:text-sm">{node.name}</span>
              {node.note && <span className="text-[10px] leading-none text-white/55">{node.note}</span>}
            </button>
          );
        })}
      </div>

      <figcaption className="mt-5">
        <div key={step} className="min-h-[148px] space-y-2 text-[14px] leading-snug text-[#111B21]">
          <p className="hub-after w-fit max-w-[85%] rounded-xl rounded-tl-none bg-white px-3 py-2" style={{ '--delay': '0s' }}>
            <span className="mb-0.5 block text-[11px] font-semibold text-[#667781]">{NODES[story.from].name}</span>
            {story.ask}
          </p>
          <div className="grid justify-items-end">
            <p className="hub-typing flex h-9 items-center gap-1 self-start rounded-xl rounded-tr-none bg-[#D9FDD3] px-3 [grid-area:1/1]" style={{ '--delay': '0.9s' }} aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#54656F]" style={{ animationDelay: `${i * 160}ms` }} />
              ))}
            </p>
            <p className="hub-after max-w-[85%] rounded-xl rounded-tr-none bg-[#D9FDD3] px-3 py-2 [grid-area:1/1]" style={{ '--delay': '2.1s' }}>
              <span className="mb-0.5 block text-[11px] font-semibold text-[#B54708]">Sheuli</span>
              {story.reply}
            </p>
          </div>
          <p className="hub-pop ml-auto flex w-fit items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-xs font-medium text-emerald-200" style={{ '--delay': '2.6s' }}>
            <LuCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {story.done}
          </p>
        </div>
        <div className="mt-2 flex justify-center">
          {STORIES.map((s, i) => (
            <button key={s.ask} type="button" onClick={() => setStep(i)} aria-label={tr('Example {n}', { n: i + 1 })} aria-current={i === step} className="flex h-8 min-w-8 items-center justify-center px-1">
              <span className={`block h-1.5 overflow-hidden rounded-full transition-all duration-300 ${i === step ? 'w-10 bg-white/20' : 'w-1.5 bg-white/35'}`}>
                {i === step && <span key={`${step}-${held}`} className={`block h-full w-full origin-left rounded-full bg-saffron ${held ? '' : 'hub-progress'}`} style={{ '--step': `${STEP_MS}ms` }} />}
              </span>
            </button>
          ))}
        </div>
      </figcaption>
    </figure>
  );
}
