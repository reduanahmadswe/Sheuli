import {
  LuArrowRight,
  LuCalendarClock,
  LuCalendarDays,
  LuCheck,
  LuClock,
  LuEyeOff,
  LuImage,
  LuLanguages,
  LuMail,
  LuPackage,
  LuShoppingBag,
  LuMic,
  LuMoon,
  LuQrCode,
  LuSend,
  LuShieldCheck,
  LuSmile,
  LuStore,
  LuUser,
  LuPenLine,
  LuUserPlus,
  LuWallet
} from 'react-icons/lu';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import PublicHeader from '../components/PublicHeader.jsx';
import Logo from '../components/Logo.jsx';
import CommandGuide from '../components/CommandGuide.jsx';
import BusinessShowcase from '../components/ConnectDiagram.jsx';
import HeroHub from '../components/HeroHub.jsx';
import { SiteFooter, MadeBy } from '../components/Footer.jsx';
import { tr } from '../lib/i18n.js';

const FEATURES = [
  {
    icon: LuClock,
    title: tr('Replies 24/7'),
    text: tr('Busy, in class or asleep? It answers your WhatsApp chats for you — short, polite and on time.')
  },
  {
    icon: LuLanguages,
    title: tr('Bangla, Banglish & English'),
    text: tr('Replies in the same language and script the other person used. No awkward switching.')
  },
  {
    icon: LuPenLine,
    title: tr('Sounds like you'),
    text: tr('Set your religion and greeting, your own answers (“How are you?” → “Alhamdulillah, good”) and extra rules.')
  },
  {
    icon: LuImage,
    title: tr('Understands photos'),
    text: tr('Someone sends a picture? It reads what is in it and replies to that — at a tiny cost.')
  },
  {
    icon: LuMic,
    title: tr('Voice notes'),
    text: tr('Listens to voice messages and answers them, by text or with a natural voice reply.')
  },
  {
    icon: LuSmile,
    title: tr('Smart emoji'),
    text: tr('Picks emoji that fit the mood of each message. Prefer plain text? Turn it off in one click.')
  },
  {
    icon: LuMoon,
    title: tr('Schedule & modes'),
    text: tr('Auto-on at night, or set a mode like class, lunch or prayer, and replies adjust to it.')
  },
  {
    icon: LuSend,
    title: tr('Telegram too'),
    text: tr('Connect your own Telegram bot. Anyone who messages it gets the same smart replies, next to WhatsApp.')
  },
  {
    icon: LuCalendarDays,
    title: tr('Knows your calendar'),
    text: tr('Connect Google Calendar. In a meeting till 11? It tells people you are busy and free after 11.')
  },
  {
    icon: LuCalendarClock,
    title: tr('Smart availability'),
    text: tr('Your own mode comes first, then your calendar, then your schedule. You choose the order.')
  },
  {
    icon: LuEyeOff,
    title: tr('Calendar stays private'),
    text: tr('Event names, places and guests are never shared. People only hear “busy” or “in a meeting”.')
  },
  {
    icon: LuShoppingBag,
    title: tr('Takes orders like a person'),
    text: tr('Business: it collects what you need in a natural chat, confirms, and creates an order ID.')
  },
  {
    icon: LuPackage,
    title: tr('Quotes your prices'),
    text: tr('Business: upload Excel or link a Google Sheet. Price and stock answers come only from it.')
  },
  {
    icon: LuMail,
    title: tr('Answers business email'),
    text: tr('Connect Gmail (early access). Approve each reply or let it send, in your own design. Block anyone you like.')
  },
  {
    icon: LuShieldCheck,
    title: tr('Private & safe'),
    text: tr('Your own separate assistant and data. Never shares your private info or makes promises for you.')
  }
];

const STEPS = [
  { icon: LuUserPlus, title: tr('Create an account'), text: tr('Sign up with Google or email, as Personal or Business — 10,000 free points are added right away.') },
  { icon: LuQrCode, title: tr('Link WhatsApp'), text: tr('Scan the QR code from WhatsApp → Linked devices, just like WhatsApp Web.') },
  { icon: LuPenLine, title: tr('Set your style'), text: tr('Add your greeting, answers and rules, switch it on — done.') }
];

// Two kinds of account share one assistant; mirrors the sign-up choice
// (AccountTypeChoice.jsx).
const ACCOUNT_TYPES = [
  {
    icon: LuUser,
    title: tr('Personal'),
    text: tr('For you: family, friends and work chats.'),
    points: [
      tr('Replies in your own style'),
      tr('Sleep, Class, Exam, Meeting and 30+ modes'),
      tr('Reminders and Google Calendar'),
      tr('Daily summary every morning')
    ]
  },
  {
    icon: LuStore,
    title: tr('Business'),
    text: tr('For shops, agencies, freelancers and teams.'),
    points: [
      tr('Your business name, hours and contact'),
      tr('Answers from your FAQ, products and prices'),
      tr('Takes orders with your own order ID and rules'),
      tr('Replies to business email (Gmail, early access)'),
      tr('Says when you are closed and when you open'),
      tr('Every customer chat in one place')
    ]
  }
];

// The hero's story: it is late, Rahim is asleep, his mother writes in Bangla
// and Sheuli answers her, voice note included. Kept in Bangla in both
// languages, because answering in Bangla script is the point.
const NIGHT_CHAT = [
  { from: 'them', text: 'বাবা ঘুমাইছস? কাল সকালে বাসায় আসবি?', time: '11:42 PM' },
  { from: 'bot', text: 'আসসালামু আলাইকুম আম্মু। রহিম এখন ঘুমাচ্ছে, উঠলেই আপনার মেসেজ দেখবে।', time: '11:42 PM' },
  { from: 'them', voice: '0:14', time: '11:44 PM' },
  { from: 'bot', text: 'ভয়েস মেসেজটা পেয়েছি আম্মু। ওষুধের কথাটা সকালে রহিমকে মনে করিয়ে দেব।', time: '11:44 PM' }
];

// The conversation plays once: a message arrives, Sheuli writes, the reply
// lands. [what happens, wait before it in ms]
const TIMELINE = [
  ['show', 700],
  ['typing', 900],
  ['show', 1700],
  ['show', 1400],
  ['typing', 900],
  ['show', 1900]
];

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Plays the timeline when the phone comes into view. Returns how many
// messages are visible, whether Sheuli is writing, and a replay function.
function useConversation(ref) {
  const total = NIGHT_CHAT.length;
  const [state, setState] = useState({ shown: 0, typing: false, done: false });
  const [run, setRun] = useState(0);

  useEffect(() => {
    let timers = [];
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      setState({ shown: 0, typing: false, done: false });
      let at = 0;
      let shown = 0;
      for (const [step, wait] of TIMELINE) {
        at += wait;
        if (step === 'typing') {
          timers.push(setTimeout(() => setState((st) => ({ ...st, typing: true })), at));
        } else {
          shown += 1;
          const n = shown;
          timers.push(setTimeout(() => setState({ shown: n, typing: false, done: n === total }), at));
        }
      }
    };
    const el = ref.current;
    if (!el || !('IntersectionObserver' in window)) {
      start();
      return () => timers.forEach(clearTimeout);
    }
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && start(), { threshold: 0.3 });
    io.observe(el);
    return () => {
      io.disconnect();
      timers.forEach(clearTimeout);
      timers = [];
    };
  }, [ref, run, total]);

  return { ...state, replay: () => setRun((r) => r + 1) };
}

function WritingDots() {
  return (
    <span className="flex items-center gap-1.5 py-1" aria-hidden="true">
      <span className="text-[12px] text-[#667781]">writing</span>
      {[0, 1, 2].map((i) => (
        <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#8696a0]" style={{ animationDelay: `${i * 160}ms` }} />
      ))}
    </span>
  );
}

const PETAL_PATH =
  'M32 32C31.2 25.5 30.6 18.6 30.8 12.6C30.9 9.9 33.4 8.9 35 10.4L35.9 11.2L37 10.6C38.9 9.8 41 11.4 40.8 13.9C40.2 20.6 36.6 27.4 32 32Z';

// Shiuli bloom at night and are found on the ground at dawn. Fixed
// positions, so the scene is the same on every visit; nothing moves.
const FALLEN = [
  [1, 66, 26, 10], [5, 40, 18, 80], [9, 74, 30, 35], [13, 52, 20, 150], [17, 80, 24, 200],
  [21, 60, 16, 20], [25, 76, 28, 110], [29, 46, 18, 260], [33, 82, 22, 300], [37, 62, 30, 45],
  [41, 78, 18, 170], [45, 54, 24, 230], [49, 84, 20, 90], [53, 66, 26, 330], [57, 44, 16, 15],
  [61, 78, 28, 190], [65, 58, 20, 280], [70, 82, 24, 60], [75, 50, 18, 130], [80, 74, 30, 250],
  [84, 60, 20, 5], [88, 84, 26, 310], [92, 48, 18, 100], [96, 70, 28, 220]
];

function Flower({ size, rotate, style }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className="absolute" style={{ ...style, transform: `rotate(${rotate}deg)` }} aria-hidden="true">
      <g fill="#F4F1EA">
        {[0, 60, 120, 180, 240, 300].map((deg) => (
          <path key={deg} d={PETAL_PATH} transform={`rotate(${deg} 32 32)`} />
        ))}
      </g>
      <circle cx="32" cy="32" r="5" fill="#F97316" />
    </svg>
  );
}

// [left %, size px, fall s, sway s, delay s]
const FALLING = [
  [8, 22, 15, 3.4, 0],
  [22, 16, 12, 2.8, 5.5],
  [37, 26, 17, 3.8, 2.5],
  [51, 18, 13, 3.0, 8],
  [64, 24, 16, 3.6, 4],
  [79, 16, 11.5, 2.6, 10],
  [92, 20, 14, 3.2, 6.5]
];

function FallingShiuli() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {FALLING.map(([left, size, fall, sway, delay], i) => (
        <span
          key={i}
          className="shiuli-fall absolute top-0"
          style={{ left: `${left}%`, '--fall': `${fall}s`, '--delay': `${delay}s` }}
        >
          <span className="shiuli-sway block" style={{ '--sway': `${sway}s`, '--delay': `${delay}s` }}>
            <Flower size={size} rotate={0} style={{ position: 'relative' }} />
          </span>
        </span>
      ))}
    </div>
  );
}

function Ground() {
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 sm:h-36" aria-hidden="true">
      <div className="absolute inset-0 bg-gradient-to-b from-transparent to-[#0D0B24]" />
      {FALLEN.map(([left, top, size, rotate], i) => (
        <Flower key={i} size={size} rotate={rotate} style={{ left: `${left}%`, top: `${top}%`, opacity: i % 3 === 0 ? 0.7 : 0.95 }} />
      ))}
    </div>
  );
}

function VoiceNote({ length }) {
  const bars = [6, 12, 9, 16, 11, 7, 14, 18, 10, 6, 13, 9, 15, 8, 11, 6, 9, 12];
  return (
    <div className="flex items-center gap-2.5 py-0.5">
      <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#5c6b73] text-white" aria-hidden="true">
        <svg viewBox="0 0 24 24" className="ml-0.5 h-3.5 w-3.5" fill="currentColor">
          <path d="M8 5v14l11-7z" />
        </svg>
      </span>
      <span className="flex h-6 items-center gap-[2px]" aria-hidden="true">
        {bars.map((h, i) => (
          <span key={i} className="w-[3px] rounded-full bg-[#8696a0]" style={{ height: h }} />
        ))}
      </span>
      <span className="text-[11px] tabular-nums text-[#667781]">{length}</span>
    </div>
  );
}

// A phone with a real-looking WhatsApp conversation, where Sheuli answers.
function NightPhone() {
  const ref = useRef(null);
  const { shown, typing, done, replay } = useConversation(ref);
  const calm = reducedMotion();

  return (
    <figure ref={ref} className="relative mx-auto w-[296px] sm:w-[340px]">
      <figcaption className="mb-4 flex items-center justify-between gap-3 px-2 text-sm text-white/70">
        <span>{tr('Rahim is asleep. Sheuli is answering his mother.')}</span>
        {done && (
          <button type="button" onClick={replay} className="shrink-0 rounded-md px-2 py-1 text-white/80 underline-offset-4 transition-colors hover:text-white hover:underline">
            {tr('Play again')}
          </button>
        )}
      </figcaption>
      <div className="rounded-[52px] bg-[#0A0A0D] p-[10px] shadow-[0_30px_80px_rgb(0_0_0_/_0.45)] ring-1 ring-white/10">
        <div className="overflow-hidden rounded-[42px] bg-[#EFEAE2] text-[#111B21]">
          {/* status bar */}
          <div className="flex items-center justify-between bg-white px-7 pb-1 pt-3 text-[12px] font-semibold tabular-nums">
            <span>11:44</span>
            <span className="h-[22px] w-[86px] rounded-full bg-[#0A0A0D]" aria-hidden="true" />
            <span className="flex items-center gap-1" aria-hidden="true">
              <span className="h-2.5 w-4 rounded-[3px] border border-[#111B21]/70" />
            </span>
          </div>
          {/* chat header */}
          <div className="flex items-center gap-3 border-b border-black/5 bg-white px-4 pb-3 pt-2">
            <svg viewBox="0 0 24 24" className="h-5 w-5 text-[#54656F]" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M15 18l-6-6 6-6" />
            </svg>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#D9C7B0] text-[15px] font-medium text-[#5B4636]" aria-hidden="true">
              আ
            </span>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="text-[15px] font-semibold">আম্মু</p>
              <p className="text-[12px] text-[#667781]">online</p>
            </div>
          </div>
          {/* messages */}
          <div className="space-y-2 px-3 pb-24 pt-4">
            <p className="mx-auto w-fit rounded-md bg-white/80 px-2 py-0.5 text-[11px] text-[#54656F] shadow-sm">Today</p>
            {NIGHT_CHAT.map((m, i) => {
              const visible = i < shown;
              const writing = typing && i === shown && m.from === 'bot';
              return (
              <div key={i} className={`grid ${m.from === 'bot' ? 'justify-items-end' : 'justify-items-start'}`} aria-hidden={!visible || undefined}>
                {writing && (
                  <div className="z-10 self-end rounded-lg rounded-tr-none bg-[#D9FDD3] px-3 py-1 shadow-[0_1px_0.5px_rgb(0_0_0_/_0.13)] [grid-area:1/1]">
                    <WritingDots />
                  </div>
                )}
                <div
                  className={`max-w-[86%] rounded-lg px-2.5 py-1.5 text-[14px] leading-snug shadow-[0_1px_0.5px_rgb(0_0_0_/_0.13)] [grid-area:1/1] ${
                    m.from === 'bot' ? 'rounded-tr-none bg-[#D9FDD3]' : 'rounded-tl-none bg-white'
                  } ${visible ? (calm ? '' : 'animate-rise') : 'invisible'}`}
                >
                  {m.from === 'bot' && <p className="mb-0.5 text-[11px] font-semibold text-[#B54708]">Sheuli</p>}
                  {m.voice ? <VoiceNote length={m.voice} /> : <p lang="bn">{m.text}</p>}
                  <p className="mt-0.5 flex items-center justify-end gap-1 text-[10px] tabular-nums text-[#667781]">
                    {m.time}
                    {m.from === 'bot' && (
                      <svg viewBox="0 0 16 11" className="h-[11px] w-4 text-[#53BDEB]" fill="currentColor" aria-hidden="true">
                        <path d="M11.07.65 4.6 7.13 2.1 4.62.9 5.83l3.7 3.7L12.27 1.85zM14.9.65 8.43 7.13l-.67-.67-1.2 1.2 1.87 1.87L16.1 1.85z" />
                      </svg>
                    )}
                  </p>
                </div>
              </div>
              );
            })}
          </div>
        </div>
      </div>
    </figure>
  );
}

export default function Landing() {
  // Links like /#pricing from other pages land here before the section exists.
  useEffect(() => {
    if (window.location.hash) document.querySelector(window.location.hash)?.scrollIntoView();
  }, []);

  return (
    <div className="min-h-screen">
      <a href="#main" className="sr-only z-[60] rounded-[10px] bg-accent px-4 py-2 font-semibold text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        {tr('Skip to content')}
      </a>
      <PublicHeader />

      <main id="main">
        {/* Hero: a night courtyard where shiuli have fallen; beside the words, everything connects to Sheuli */}
        <section className="relative overflow-hidden bg-gradient-to-b from-[#16133B] to-[#1B1847] text-white">
          <Ground />
          <FallingShiuli />
          <div className="relative mx-auto grid min-h-[calc(100svh-4rem)] max-w-6xl items-center gap-14 px-4 pb-32 pt-14 sm:px-6 sm:pb-40 lg:grid-cols-[1.05fr_1fr] lg:gap-10 lg:pt-8">
            <div>
              <h1 className="max-w-[12ch] font-display text-[44px] font-normal leading-[1.04] tracking-[-0.02em] sm:text-[60px] lg:text-[68px] lg:tracking-[-0.03em]">
                {tr('When you can’t reply, Sheuli does.')}
              </h1>
              <p className="mt-6 max-w-[34rem] text-lg leading-8 text-white/75">
                {tr('Sheuli answers your WhatsApp in Bangla, Banglish or English, the way you would. For a business it also quotes prices, takes orders and answers email.')}
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link to="/login?mode=signup" className="btn-primary h-12 px-5 text-base">
                  {tr('Register free')}
                  <LuArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link to="/login" className="btn h-12 border border-white/15 px-5 text-base text-white hover:bg-white/10">
                  {tr('Log in')}
                </Link>
              </div>
              <p className="mt-6 text-sm text-white/60">{tr('10,000 free points to start. No card needed.')}</p>
            </div>
            <HeroHub />
          </div>
        </section>

        <section className="bg-gradient-to-b from-[#0D0B24] to-[#1B1847] px-4 py-20 text-white sm:px-6 lg:py-24">
          <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-[1.05fr_1fr]">
            <div>
              <h2 className="max-w-[16ch] font-display text-[32px] font-normal leading-tight tracking-[-0.01em] sm:text-[44px]">{tr('At midnight, someone still gets an answer')}</h2>
              <p className="mt-5 max-w-[32rem] leading-7 text-white/75">{tr('Voice notes and messages get a reply in your own style, and you read everything in the morning.')}</p>
            </div>
            <NightPhone />
          </div>
        </section>

        <BusinessShowcase />

        {/* Features */}
        <section id="features" className="scroll-mt-20 px-4 py-20 sm:px-6 lg:py-28">
          <div className="mx-auto grid max-w-6xl gap-12 lg:grid-cols-[1fr_2fr]">
            <div>
              <h2 className="font-display text-[32px] font-normal leading-tight tracking-[-0.01em] text-brand sm:text-[40px]">
                {tr('Everything a busy person needs')}
              </h2>
              <p className="mt-4 max-w-sm text-muted">{tr('One assistant that keeps your chats warm while you focus on life.')}</p>
            </div>
            <ul className="grid gap-x-10 sm:grid-cols-2">
              {FEATURES.map((f) => (
                <li key={f.title} className="flex gap-4 border-t border-line py-6">
                  <f.icon className="mt-0.5 h-[18px] w-[18px] shrink-0 text-muted" strokeWidth={1.5} aria-hidden="true" />
                  <div>
                    <h3 className="font-medium text-ink">{f.title}</h3>
                    <p className="mt-1 text-sm leading-6 text-muted">{f.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Personal or business */}
        <section id="accounts" className="scroll-mt-20 border-t border-line px-4 py-20 sm:px-6 lg:py-28">
          <div className="mx-auto max-w-6xl">
            <h2 className="font-display text-[32px] font-normal leading-tight tracking-[-0.01em] text-brand sm:text-[40px]">
              {tr('For you, or for your business')}
            </h2>
            <p className="mt-4 max-w-xl text-muted">{tr('Choose when you sign up. One login with Google, and the assistant fits the way you work.')}</p>
            <div className="mt-12 grid gap-6 md:grid-cols-2">
              {ACCOUNT_TYPES.map((a) => (
                <div key={a.title} className="card p-6 sm:p-8">
                  <a.icon className="h-6 w-6 text-saffron" strokeWidth={1.5} aria-hidden="true" />
                  <h3 className="mt-4 text-xl font-medium text-ink">{a.title}</h3>
                  <p className="mt-1 text-sm text-muted">{a.text}</p>
                  <ul className="mt-6 space-y-3 text-sm text-ink">
                    {a.points.map((p) => (
                      <li key={p} className="flex items-start gap-2.5">
                        <LuCheck className="mt-0.5 h-4 w-4 shrink-0 text-saffron" aria-hidden="true" />
                        {p}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="scroll-mt-20 border-y border-line bg-card px-4 py-20 sm:px-6 lg:py-28">
          <div className="mx-auto max-w-6xl">
            <h2 className="font-display text-[32px] font-normal leading-tight tracking-[-0.01em] text-brand sm:text-[40px]">{tr('Ready in 2 minutes')}</h2>
            <ol className="mt-12 grid gap-10 md:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s.title}>
                  <span className="font-display text-[40px] leading-none text-saffron tabular-nums">{i + 1}</span>
                  <h3 className="mt-4 font-medium text-ink">{s.title}</h3>
                  <p className="mt-1 text-sm leading-6 text-muted">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <CommandGuide />

        {/* Pricing */}
        <section id="pricing" className="scroll-mt-20 px-4 py-20 sm:px-6 lg:py-28">
          <div className="band mx-auto max-w-6xl p-8 sm:p-12">
            <div className="grid items-center gap-10 lg:grid-cols-[1.3fr_1fr]">
              <div>
                <h2 className="font-display text-[32px] font-normal leading-tight tracking-[-0.01em] sm:text-[40px]">{tr('Pay only for what you use')}</h2>
                <p className="mt-3 leading-relaxed text-white/80">
                  {tr('Start with')} <strong className="text-white">{tr('10,000 free points')}</strong>{' '}
                  {tr('— enough for about 3,000 replies. Then buy points in taka with Bangla QR, bKash, Nagad, Rocket or your bank. No card, no monthly fee.')}
                </p>
                <ul className="mt-8 grid gap-x-8 text-sm text-white/85 sm:grid-cols-2">
                  {[
                    tr('Text reply ≈ 3 points'),
                    tr('Photo reading ≈ 5 points'),
                    tr('Voice note ≈ 60 points per minute'),
                    tr('Daily spending limit so you never get a surprise')
                  ].map((t) => (
                    <li key={t} className="flex items-start gap-2.5 border-t border-white/10 py-3 tabular-nums">
                      <LuWallet className="mt-0.5 h-4 w-4 shrink-0 text-white/50" strokeWidth={1.5} aria-hidden="true" /> {t}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-6 text-center">
                <p className="text-sm text-white/70">{tr('Free to start')}</p>
                <p className="mt-2 font-display text-[56px] font-normal leading-none tabular-nums">10,000</p>
                <p className="mt-1 text-sm text-white/75">{tr('free points on sign up')}</p>
                <p className="mt-4 border-t border-white/10 pt-4 text-sm text-white/75">{tr('Then from ৳160 for 10,000 points, VAT included')}</p>
                <Link to="/login?mode=signup" className="btn-primary mt-6 h-12 w-full text-base">
                  {tr('Create free account')}
                  <LuArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link to="/login" className="mt-2 inline-flex min-h-[44px] items-center text-sm text-white/70 transition-colors hover:text-white">
                  {tr('Already have an account? Log in')}
                </Link>
              </div>
            </div>
          </div>
        </section>

        {/* Made by */}
        <section className="px-4 pb-20 sm:px-6">
          <div className="card mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 p-6 text-center sm:flex-row sm:text-left">
            <div className="flex items-center gap-3">
              <Logo size={44} />
              <div>
                <p className="font-medium text-ink">{tr('Built in Bangladesh, for Bangladesh')}</p>
                <p className="text-sm text-muted">{tr('Sheuli is designed and run by Bornosoft')}</p>
              </div>
            </div>
            <MadeBy />
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
