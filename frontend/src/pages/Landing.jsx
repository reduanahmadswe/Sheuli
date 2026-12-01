import {
  LuArrowRight,
  LuCheck,
  LuClock,
  LuImage,
  LuLanguages,
  LuMic,
  LuMoon,
  LuQrCode,
  LuShieldCheck,
  LuSmile,
  LuPenLine,
  LuUserPlus,
  LuWallet,
  LuCheckCheck
} from 'react-icons/lu';
import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import PublicHeader from '../components/PublicHeader.jsx';
import Logo from '../components/Logo.jsx';
import CommandGuide from '../components/CommandGuide.jsx';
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
    icon: LuShieldCheck,
    title: tr('Private & safe'),
    text: tr('Your own separate assistant and data. Never shares your private info or makes promises for you.')
  }
];

const STEPS = [
  { icon: LuUserPlus, title: tr('Create an account'), text: tr('Sign up with your email — 10,000 free points are added right away.') },
  { icon: LuQrCode, title: tr('Link WhatsApp'), text: tr('Scan the QR code from WhatsApp → Linked devices, just like WhatsApp Web.') },
  { icon: LuPenLine, title: tr('Set your style'), text: tr('Add your greeting, answers and rules, switch it on — done.') }
];

const CHAT = [
  { from: 'them', text: tr('Assalamu Alaikum, kemon acho?'), time: '9:41' },
  { from: 'bot', text: tr('Wa Alaikum Assalam! Alhamdulillah, bhalo achi 😊 Rahim ekhon class e ache, free hole reply dibe.'), time: '9:41' },
  { from: 'them', text: tr('[Photo] Ei dress ta kemon?'), time: '9:43' },
  { from: 'bot', text: tr('Wow, blue panjabi ta khub sundor lagche! 👌 Rahim dekhe janabe.'), time: '9:43' }
];

function ChatPreview() {
  return (
    <div className="relative mx-auto w-full max-w-sm">
      <figure className="relative overflow-hidden rounded-[20px] border border-white/10 bg-card shadow-lift">
        <div className="flex items-center gap-3 bg-[#1E1B4B] px-4 py-3 text-white">
          <Logo size={36} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Sheuli</p>
            <p className="flex items-center gap-1.5 text-[11px] text-white/75">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              {tr('replying for you · online')}
            </p>
          </div>
        </div>
        <div className="space-y-2.5 bg-soft p-4">
          {CHAT.map((m, i) => (
            <div
              key={i}
              className={`flex ${m.from === 'bot' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-xl px-3 py-2 text-sm shadow-card ${
                  m.from === 'bot' ? 'rounded-br-sm bg-[#1E1B4B] text-white' : 'rounded-bl-sm bg-card text-ink'
                }`}
              >
                <p>{m.text}</p>
                <p className={`mt-1 flex items-center justify-end gap-1 text-[10px] ${m.from === 'bot' ? 'text-white/60' : 'text-muted'}`}>
                  {m.time}
                  {m.from === 'bot' && <LuCheckCheck className="h-3 w-3 text-sky-300" aria-hidden="true" />}
                </p>
              </div>
            </div>
          ))}
        </div>
      </figure>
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
        {/* Hero: night ink, the conversation is the moment */}
        <section className="bg-[#16133B] text-white">
          <div className="mx-auto grid min-h-[calc(100svh-4rem)] max-w-6xl items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-[1.1fr_1fr] lg:py-24">
            <div>
              <h1 className="font-display text-[40px] font-normal leading-[1.05] tracking-[-0.02em] sm:text-[56px] lg:text-[64px] lg:tracking-[-0.03em]">
                {tr('Your WhatsApp replies itself — warmly, in your style.')}
              </h1>
              <p className="mt-6 max-w-[36rem] text-lg leading-8 text-white/75">
                {tr('Sheuli answers your WhatsApp messages when you can’t: in Bangla, Banglish or English, with your own greeting, rules and emoji. It even understands photos and voice notes.')}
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
              <ul className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-sm text-white/70">
                {[tr('10,000 free points on sign up'), tr('No card needed'), tr('Works with your own number')].map((t) => (
                  <li key={t} className="flex items-center gap-2">
                    <LuCheck className="h-4 w-4 text-white/50" aria-hidden="true" /> {t}
                  </li>
                ))}
              </ul>
            </div>
            <ChatPreview />
          </div>
        </section>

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
