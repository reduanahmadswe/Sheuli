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
import CommandGuide from '../components/CommandGuide.jsx';
import BusinessShowcase from '../components/ConnectDiagram.jsx';
import HeroHub from '../components/HeroHub.jsx';
import { SiGmail, SiInstagram, SiMessenger, SiTelegram, SiWhatsapp } from 'react-icons/si';
import { Bubble, DayChip, PhoneFrame, ReplayButton } from '../components/Phone.jsx';
import { SiteFooter } from '../components/Footer.jsx';
import { tr } from '../lib/i18n.js';

// Grouped by the job they do, so the list reads as three things, not fifteen.
const FEATURE_GROUPS = [
  {
    id: 'replies',
    title: tr('Replies like you'),
    lede: tr('Answers in your voice, in whatever language people write.'),
    items: [
      { icon: LuClock, title: tr('Replies 24/7'), text: tr('Busy, in class or asleep? It answers your WhatsApp chats for you — short, polite and on time.') },
      { icon: LuLanguages, title: tr('Bangla, Banglish & English'), text: tr('Replies in the same language and script the other person used. No awkward switching.') },
      { icon: LuPenLine, title: tr('Sounds like you'), text: tr('Set your religion and greeting, your own answers (“How are you?” → “Alhamdulillah, good”) and extra rules.') },
      { icon: LuImage, title: tr('Understands photos'), text: tr('Someone sends a picture? It reads what is in it and replies to that — at a tiny cost.') },
      { icon: LuMic, title: tr('Voice notes'), text: tr('Listens to voice messages and answers them, by text or with a natural voice reply.') },
      { icon: LuSmile, title: tr('Smart emoji'), text: tr('Picks emoji that fit the mood of each message. Prefer plain text? Turn it off in one click.') },
      { icon: LuSend, title: tr('Telegram too'), text: tr('Connect your own Telegram bot. Anyone who messages it gets the same smart replies, next to WhatsApp.') }
    ]
  },
  {
    id: 'busy',
    title: tr('Knows when you are busy'),
    lede: tr('Checks your mode, then your calendar, then your schedule.'),
    items: [
      { icon: LuMoon, title: tr('Schedule & modes'), text: tr('Auto-on at night, or set a mode like class, lunch or prayer, and replies adjust to it.') },
      { icon: LuCalendarDays, title: tr('Knows your calendar'), text: tr('Connect Google Calendar. In a meeting till 11? It tells people you are busy and free after 11.') },
      { icon: LuCalendarClock, title: tr('Smart availability'), text: tr('Your own mode comes first, then your calendar, then your schedule. You choose the order.') },
      { icon: LuEyeOff, title: tr('Calendar stays private'), text: tr('Event names, places and guests are never shared. People only hear “busy” or “in a meeting”.') }
    ]
  },
  {
    id: 'shop',
    title: tr('Runs your shop'),
    lede: tr('For business accounts: prices, orders and email.'),
    items: [
      { icon: LuShoppingBag, title: tr('Takes orders like a person'), text: tr('Business: it collects what you need in a natural chat, confirms, and creates an order ID.') },
      { icon: LuPackage, title: tr('Quotes your prices'), text: tr('Business: upload Excel or link a Google Sheet. Price and stock answers come only from it.') },
      { icon: LuMail, title: tr('Answers business email'), text: tr('Connect Gmail (early access). Approve each reply or let it send, in your own design. Block anyone you like.') }
    ]
  }
];

// A small picture at the top of each feature panel, showing the job itself.
function RepliesPicture() {
  return (
    <div className="space-y-2 rounded-2xl bg-[#EFEAE2] p-4 text-[#111B21] dark:bg-[#0B141A] dark:text-[#E9EDEF]" aria-hidden="true">
      <div className="flex">
        <Bubble time="10:02 PM">Kemon acho? Kal ki free?</Bubble>
      </div>
      <div className="flex justify-end">
        <Bubble out sender="Sheuli" time="10:02 PM">
          Alhamdulillah bhalo! Kal 5 tar pore free, tokhon kotha boli?
        </Bubble>
      </div>
      <div className="flex flex-wrap gap-1.5 pt-1">
        {['বাংলা', 'Banglish', 'English'].map((l) => (
          <span key={l} className="rounded-full bg-white/70 px-2.5 py-0.5 text-[11px] font-medium text-[#54656F] dark:bg-[#202C33] dark:text-[#AEBAC1]">
            {l}
          </span>
        ))}
      </div>
    </div>
  );
}

function BusyPicture() {
  const rows = [
    [LuUser, tr('Your mode'), tr('Class'), true],
    [LuCalendarDays, tr('Calendar'), tr('Meeting till 11 AM'), false],
    [LuMoon, tr('Schedule'), tr('Auto-on at night'), false]
  ];
  return (
    <ol className="space-y-2 rounded-2xl bg-soft p-3" aria-label={tr('Checks your mode, then your calendar, then your schedule.')}>
      {rows.map(([Icon, label, value, first]) => (
        <li key={label} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm ${first ? 'border border-saffron/40 bg-card' : ''}`}>
          <Icon className={`h-4 w-4 shrink-0 ${first ? 'text-accent-strong' : 'text-muted'}`} aria-hidden="true" />
          <span className="text-muted">{label}</span>
          <span className={`ml-auto truncate font-medium ${first ? 'text-ink' : 'text-muted'}`}>{value}</span>
        </li>
      ))}
    </ol>
  );
}

function ShopPicture() {
  return (
    <div className="flex items-center gap-4 rounded-2xl bg-soft p-4" aria-hidden="true">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-card text-accent-strong ring-1 ring-line">
        <LuShoppingBag className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1 leading-tight">
        <p className="text-sm font-semibold tabular-nums text-ink">SH-1001</p>
        <p className="mt-0.5 truncate text-xs text-muted">Cotton Panjabi × 2</p>
      </div>
      <div className="text-right leading-tight">
        <p className="text-sm font-semibold tabular-nums text-ink">৳2,500</p>
        <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
          <LuCheck className="h-3 w-3" />
          {tr('Confirmed')}
        </p>
      </div>
    </div>
  );
}

const PICTURES = { replies: RepliesPicture, busy: BusyPicture, shop: ShopPicture };

function FeaturePanel({ group, className = '' }) {
  const Picture = PICTURES[group.id];
  return (
    <article className={`flex flex-col rounded-[24px] border border-line bg-card p-5 sm:p-7 ${className}`}>
      <Picture />
      <h3 className="mt-6 text-xl font-semibold text-ink">{group.title}</h3>
      <p className="mt-1 text-sm leading-6 text-muted">{group.lede}</p>
      <ul className="mt-5 divide-y divide-line border-t border-line">
        {group.items.map((f) => (
          <li key={f.title} className="flex gap-3.5 py-4">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-saffron/10 text-accent-strong">
              <f.icon className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h4 className="font-medium text-ink">{f.title}</h4>
              <p className="mt-0.5 text-sm leading-6 text-muted">{f.text}</p>
            </div>
          </li>
        ))}
      </ul>
    </article>
  );
}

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
      <span className="text-[12px] text-[#54656F] dark:text-[#8696A0]">writing</span>
      {[0, 1, 2].map((i) => (
        <span key={i} className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#8696a0]" style={{ animationDelay: `${i * 160}ms` }} />
      ))}
    </span>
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
      <span className="text-[11px] tabular-nums text-[#667781] dark:text-[#8696A0]">{length}</span>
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
      <figcaption className="mb-4 flex items-center justify-between gap-3 px-2 text-sm text-muted">
        <span>{tr('Rahim is asleep. Sheuli is answering his mother.')}</span>
        {done && <ReplayButton onClick={replay} />}
      </figcaption>
      <PhoneFrame
        time="11:44"
        name="আম্মু"
        status="online"
        avatar={
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#D9C7B0] text-[15px] font-medium text-[#5B4636]" aria-hidden="true">
            আ
          </span>
        }
      >
        <div className="space-y-2 px-3 pb-24 pt-4">
          <DayChip>Today</DayChip>
          {NIGHT_CHAT.map((m, i) => {
            const visible = i < shown;
            const writing = typing && i === shown && m.from === 'bot';
            return (
              <div key={i} className={`grid ${m.from === 'bot' ? 'justify-items-end' : 'justify-items-start'}`} aria-hidden={!visible || undefined}>
                {writing && (
                  <div className="z-10 self-end rounded-lg rounded-tr-none bg-[#D9FDD3] px-3 py-1 shadow-[0_1px_0.5px_rgb(0_0_0_/_0.13)] [grid-area:1/1] dark:bg-[#005C4B]">
                    <WritingDots />
                  </div>
                )}
                <Bubble
                  out={m.from === 'bot'}
                  sender={m.from === 'bot' ? 'Sheuli' : null}
                  time={m.time}
                  className={`[grid-area:1/1] ${visible ? (calm ? '' : 'animate-rise') : 'invisible'}`}
                >
                  {m.voice ? <VoiceNote length={m.voice} /> : <p lang="bn">{m.text}</p>}
                </Bubble>
              </div>
            );
          })}
        </div>
      </PhoneFrame>
    </figure>
  );
}

// The apps Sheuli answers on, with their real marks. Messenger and Instagram
// connect through a Facebook Page, for business accounts.
const BRANDS = [
  { icon: SiWhatsapp, name: 'WhatsApp', bg: 'bg-[#25D366]' },
  { icon: SiMessenger, name: 'Messenger', bg: 'bg-[linear-gradient(135deg,#00B2FF,#006AFF_45%,#A033FF_80%,#FF5C87)]', page: true },
  { icon: SiInstagram, name: 'Instagram', bg: 'bg-[radial-gradient(circle_at_30%_107%,#FDF497_0%,#FDF497_5%,#FD5949_45%,#D6249F_60%,#285AEB_90%)]', page: true },
  { icon: SiTelegram, name: 'Telegram', bg: 'bg-[#229ED9]' },
  { icon: SiGmail, name: 'Gmail', bg: 'bg-[#EA4335]' }
];

function ConnectsWith() {
  return (
    <div className="hub-after mt-8 max-w-[34rem]" style={{ '--delay': '0.5s' }}>
      <p className="text-xs font-semibold text-muted">{tr('Answers on')}</p>
      <ul className="mt-3 flex flex-wrap gap-2">
        {BRANDS.map(({ icon: Icon, name, bg, page }) => (
          <li key={name} className="flex items-center gap-2 rounded-full border border-line bg-card py-1 pl-1 pr-3 text-sm font-semibold text-ink shadow-[0_4px_14px_-10px_rgb(0_0_0/0.35)]">
            <span className={`flex h-7 w-7 items-center justify-center rounded-full text-white ${bg}`}>
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            </span>
            {name}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-muted">{tr('Connect your Facebook Page and Instagram in one click. Customers get answers in Messenger and Instagram Direct.')}</p>
    </div>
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
        {/* Hero: the words, and beside them everything connects to Sheuli */}
        <section className="relative overflow-clip bg-page text-ink">
          <div className="relative mx-auto grid min-h-[calc(100svh-4rem)] max-w-6xl items-center gap-14 px-4 pb-20 pt-14 sm:px-6 sm:pb-24 lg:grid-cols-[1.05fr_1fr] lg:gap-10 lg:pt-8">
            <div>
              <p className="mb-6 inline-block max-w-[34rem] rounded-2xl border border-saffron/40 bg-saffron/10 px-4 py-2.5 text-sm leading-6 text-ink">
                <strong className="font-semibold">{tr('Pilot project.')}</strong>{' '}
                {tr('For now we are offering Sheuli publicly to only a few people.')}
              </p>
              <h1 className="hub-after max-w-[12ch] font-display text-[46px] font-normal leading-[1.04] tracking-[-0.02em] text-brand sm:text-[64px] lg:text-[76px] lg:tracking-[-0.03em]" style={{ '--delay': '0.05s' }}>
                {tr('When you can’t reply, Sheuli does.')}
              </h1>
              <p className="hub-after mt-6 max-w-[34rem] text-lg leading-8 text-muted" style={{ '--delay': '0.2s' }}>
                {tr('Sheuli answers your WhatsApp in Bangla, Banglish or English, the way you would. For a business it also answers your Facebook Page and Instagram, quotes prices and takes orders.')}
              </p>
              <div className="hub-after mt-8 flex flex-wrap gap-3" style={{ '--delay': '0.35s' }}>
                <Link to="/login?mode=signup" className="btn-primary h-12 px-6 text-base">
                  {tr('Register free')}
                  <LuArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link to="/login" className="btn-secondary h-12 px-5 text-base">
                  {tr('Log in')}
                </Link>
              </div>
              <p className="mt-6 text-sm text-muted">{tr('10,000 free points to start. No card needed.')}</p>
              <ConnectsWith />
            </div>
            <HeroHub />
          </div>
        </section>

        <section className="border-y border-line bg-card px-4 py-20 text-ink sm:px-6 lg:py-24">
          <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-[1.05fr_1fr]">
            <div>
              <h2 className="section-heading max-w-[16ch]">{tr('At midnight, someone still gets an answer')}</h2>
              <p className="section-lede max-w-[32rem]">{tr('Voice notes and messages get a reply in your own style, and you read everything in the morning.')}</p>
            </div>
            <NightPhone />
          </div>
        </section>

        <BusinessShowcase />

        {/* Features */}
        <section id="features" className="scroll-mt-20 px-4 py-20 sm:px-6 lg:py-28">
          <div className="mx-auto max-w-6xl">
            <h2 className="section-heading">{tr('Everything a busy person needs')}</h2>
            <p className="section-lede">{tr('One assistant that keeps your chats warm while you focus on life.')}</p>
            {/* The longest group on the left, the two shorter ones stacked beside it,
                so both columns end together. */}
            <div className="mt-12 grid gap-6 lg:grid-cols-2">
              <FeaturePanel group={FEATURE_GROUPS[0]} className="lg:row-span-2" />
              <FeaturePanel group={FEATURE_GROUPS[1]} />
              <FeaturePanel group={FEATURE_GROUPS[2]} />
            </div>
            <p className="mt-10 flex max-w-2xl items-start gap-2.5 text-sm leading-6 text-muted">
              <LuShieldCheck className="mt-0.5 h-[18px] w-[18px] shrink-0 text-emerald-600 dark:text-emerald-400" strokeWidth={1.75} aria-hidden="true" />
              <span>
                <strong className="font-medium text-ink">{tr('Private & safe')}.</strong>{' '}
                {tr('Your own separate assistant and data. Never shares your private info or makes promises for you.')}
              </span>
            </p>
          </div>
        </section>

        {/* Personal or business */}
        <section id="accounts" className="scroll-mt-20 border-t border-line px-4 py-20 sm:px-6 lg:py-28">
          <div className="mx-auto max-w-6xl">
            <h2 className="section-heading">{tr('For you, or for your business')}</h2>
            <p className="section-lede">{tr('Choose when you sign up. One login with Google, and the assistant fits the way you work.')}</p>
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
            <h2 className="section-heading">{tr('Ready in 2 minutes')}</h2>
            <ol className="mt-12 grid gap-10 md:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s.title}>
                  <span className="font-display text-[40px] leading-none text-accent-strong tabular-nums">{i + 1}</span>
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
              <div className="border-t border-white/15 pt-8 text-center lg:border-l lg:border-t-0 lg:pl-10 lg:pt-0">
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
      </main>

      <SiteFooter />
    </div>
  );
}
