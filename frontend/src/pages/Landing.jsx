import {
  LuArrowRight,
  LuCheck,
  LuClock,
  LuImage,
  LuLanguages,
  LuLogIn,
  LuMic,
  LuMoon,
  LuQrCode,
  LuShieldCheck,
  LuSmile,
  LuSparkles,
  LuUserPlus,
  LuWallet
} from 'react-icons/lu';
import { Link } from 'react-router-dom';
import Logo from '../components/Logo.jsx';
import ThemeToggle from '../components/ThemeToggle.jsx';
import LanguageToggle from '../components/LanguageToggle.jsx';
import CommandGuide from '../components/CommandGuide.jsx';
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
    icon: LuSparkles,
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
    icon: LuShieldCheck,
    title: tr('Private & safe'),
    text: tr('Your own separate assistant and data. Never shares your private info or makes promises for you.')
  }
];

const STEPS = [
  { icon: LuUserPlus, title: tr('Create an account'), text: tr('Sign up with your email — $1 free credit is added right away.') },
  { icon: LuQrCode, title: tr('Link WhatsApp'), text: tr('Scan the QR code from WhatsApp → Linked devices, just like WhatsApp Web.') },
  { icon: LuSparkles, title: tr('Set your style'), text: tr('Add your greeting, answers and rules, switch it on — done.') }
];

const CHAT = [
  { from: 'them', text: tr('Assalamu Alaikum, kemon acho?') },
  { from: 'bot', text: tr('Wa Alaikum Assalam! Alhamdulillah, bhalo achi 😊 Rahim ekhon class e ache, free hole reply dibe.') },
  { from: 'them', text: tr('[Photo] Ei dress ta kemon?') },
  { from: 'bot', text: tr('Wow, blue panjabi ta khub sundor lagche! 👌 Rahim dekhe janabe.') }
];

function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-card/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5">
          <Logo size={36} />
          <span className="whitespace-nowrap text-lg font-extrabold tracking-tight text-brand">AI HELPER</span>
        </Link>
        <nav className="hidden items-center gap-1 md:flex">
          <a href="#features" className="rounded-full px-4 py-2 text-sm font-semibold text-muted hover:bg-soft hover:text-ink">
            {tr('Features')}
          </a>
          <a href="#how" className="rounded-full px-4 py-2 text-sm font-semibold text-muted hover:bg-soft hover:text-ink">
            {tr('How it works')}
          </a>
          <a href="#guide" className="rounded-full px-4 py-2 text-sm font-semibold text-muted hover:bg-soft hover:text-ink">
            {tr('Guide')}
          </a>
          <a href="#pricing" className="rounded-full px-4 py-2 text-sm font-semibold text-muted hover:bg-soft hover:text-ink">
            {tr('Pricing')}
          </a>
        </nav>
        <div className="flex items-center gap-2">
          <LanguageToggle />
          <ThemeToggle />
          <Link
            to="/login"
            className="hidden h-10 items-center gap-1.5 rounded-full border border-line px-4 text-sm font-bold text-ink transition hover:border-accent/50 sm:flex"
          >
            <LuLogIn className="h-4 w-4" aria-hidden="true" />{' '}{tr('Log in')}
          </Link>
          <Link
            to="/login?mode=signup"
            className="flex h-10 items-center rounded-full bg-accent px-4 text-sm font-bold text-white shadow-glow-sm transition hover:bg-accent-hover"
          >
            {tr('Register')}
          </Link>
        </div>
      </div>
    </header>
  );
}

function ChatPreview() {
  return (
    <div className="card mx-auto w-full max-w-sm overflow-hidden">
      <div className="flex items-center gap-3 bg-[rgb(var(--band-from))] px-4 py-3 text-white">
        <Logo size={32} />
        <div>
          <p className="text-sm font-bold">AI HELPER</p>
          <p className="text-[11px] text-white/70">{tr('replying for you · online')}</p>
        </div>
      </div>
      <div className="space-y-2.5 bg-soft p-4">
        {CHAT.map((m, i) => (
          <div key={i} className={`flex ${m.from === 'bot' ? 'justify-end' : 'justify-start'}`}>
            <p
              className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm shadow-sm ${
                m.from === 'bot' ? 'rounded-br-md bg-accent text-white' : 'rounded-bl-md bg-card text-ink'
              }`}
            >
              {m.text}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Landing() {
  return (
    <div className="min-h-screen">
      <Header />

      <main>
        {/* Hero */}
        <section className="px-4 pb-16 pt-12 sm:px-6 sm:pt-20">
          <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-2">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-accent/10 px-3 py-1 text-xs font-bold text-accent-strong">
                <LuSparkles className="h-3.5 w-3.5" aria-hidden="true" />{' '}{tr('$1 free credit on sign up')}
              </span>
              <h1 className="mt-5 text-4xl font-extrabold leading-tight tracking-tight text-brand sm:text-5xl">
                {tr('Your WhatsApp replies itself — warmly, in your style.')}
              </h1>
              <p className="mt-5 max-w-xl text-lg text-muted">
                {tr('AI HELPER answers your WhatsApp messages when you can’t: in Bangla, Banglish or English, with your own greeting, rules and emoji. It even understands photos and voice notes.')}
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link
                  to="/login?mode=signup"
                  className="flex items-center gap-2 rounded-full bg-accent px-6 py-3 font-bold text-white shadow-glow transition hover:bg-accent-hover"
                >
                  {tr('Register free')}{' '}<LuArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  to="/login"
                  className="flex items-center gap-2 rounded-full border border-line bg-card px-6 py-3 font-bold text-ink transition hover:border-accent/50"
                >
                  <LuLogIn className="h-4 w-4" aria-hidden="true" />{' '}{tr('Log in')}
                </Link>
              </div>
              <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted">
                {[tr('No card needed'), tr('Works with your own number'), tr('Turn on/off anytime')].map((t) => (
                  <li key={t} className="flex items-center gap-1.5">
                    <LuCheck className="h-4 w-4 text-emerald-600" aria-hidden="true" /> {t}
                  </li>
                ))}
              </ul>
            </div>
            <ChatPreview />
          </div>
        </section>

        {/* Features */}
        <section id="features" className="scroll-mt-20 px-4 py-16 sm:px-6">
          <div className="mx-auto max-w-6xl">
            <h2 className="text-3xl font-extrabold tracking-tight text-brand">{tr('Everything a busy person needs')}</h2>
            <p className="mt-2 max-w-2xl text-muted">{tr('One assistant that keeps your chats warm while you focus on life.')}</p>
            <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {FEATURES.map((f) => (
                <div key={f.title} className="card p-5">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent/10 text-accent-strong">
                    <f.icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <h3 className="mt-4 font-bold text-ink">{f.title}</h3>
                  <p className="mt-1.5 text-sm text-muted">{f.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* How it works */}
        <section id="how" className="scroll-mt-20 px-4 py-16 sm:px-6">
          <div className="mx-auto max-w-6xl">
            <h2 className="text-3xl font-extrabold tracking-tight text-brand">{tr('Ready in 2 minutes')}</h2>
            <div className="mt-8 grid gap-4 md:grid-cols-3">
              {STEPS.map((s, i) => (
                <div key={s.title} className="card relative p-6">
                  <span className="absolute right-5 top-4 text-4xl font-extrabold text-line">{i + 1}</span>
                  <s.icon className="h-7 w-7 text-accent-strong" aria-hidden="true" />
                  <h3 className="mt-4 text-lg font-bold text-ink">{s.title}</h3>
                  <p className="mt-1.5 text-sm text-muted">{s.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <CommandGuide />

        {/* Pricing */}
        <section id="pricing" className="scroll-mt-20 px-4 py-16 sm:px-6">
          <div className="band mx-auto max-w-6xl p-8 sm:p-12">
            <div className="grid items-center gap-8 lg:grid-cols-[1.3fr_1fr]">
              <div>
                <h2 className="text-3xl font-extrabold tracking-tight">{tr('Pay only for what you use')}</h2>
                <p className="mt-3 text-white/80">
                  {tr('Start with')}{' '}<strong className="text-white">{tr('$1 free credit')}</strong>{' '}{tr('— enough for hundreds of replies. When it runs low, top up any amount through the admin. No monthly fee, no lock-in.')}
                </p>
                <ul className="mt-5 space-y-2 text-sm text-white/85">
                  {[
                    tr('Text reply ≈ $0.0003'),
                    tr('Photo reading ≈ $0.0005'),
                    tr('Voice note ≈ $0.006 per minute'),
                    tr('Daily spending limit so you never get a surprise')
                  ].map((t) => (
                    <li key={t} className="flex items-center gap-2">
                      <LuWallet className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" /> {t}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-3xl bg-white/10 p-6 text-center">
                <p className="text-sm font-semibold uppercase tracking-wide text-white/70">{tr('Free to start')}</p>
                <p className="mt-2 text-5xl font-extrabold">$1</p>
                <p className="mt-1 text-sm text-white/70">{tr('credit on sign up')}</p>
                <Link
                  to="/login?mode=signup"
                  className="mt-6 flex items-center justify-center gap-2 rounded-full bg-accent px-6 py-3 font-bold text-white transition hover:bg-accent-hover"
                >
                  {tr('Create free account')}{' '}<LuArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link to="/login" className="mt-3 block text-sm font-semibold text-white/80 hover:text-white">
                  {tr('Already have an account? Log in')}
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-line px-4 py-8 text-center text-sm text-muted sm:px-6">
        © {new Date().getFullYear()}{' '}{tr('AI HELPER · Your WhatsApp AI helper')}
      </footer>
    </div>
  );
}
