import { LuCheck, LuChevronDown, LuInfo } from 'react-icons/lu';
import Logo from './Logo.jsx';
import { tr } from '../lib/i18n.js';

// How to control the assistant from the owner's own "Message yourself" chat.
// The commands and replies mirror backend/whatsapp.js, and the numbered mode
// list mirrors backend/modeCommands.js — keep them in step.

const STEPS = [
  { title: tr('Open your own chat'), text: tr('In WhatsApp, search your own name or number and open “Message yourself”.') },
  { title: tr('Send a command'), text: tr('Type a command that starts with “/”, for example /on, and send it like any message.') },
  { title: tr('Read the reply'), text: tr('Your assistant answers in the same chat, so you know the change is done.') }
];

const CHAT = [
  { from: 'you', text: '/on' },
  { from: 'bot', text: tr('Sheuli is now ON') },
  { from: 'you', text: '/' },
  {
    from: 'bot',
    text: tr('Modes\n\n1. Normal (now)\n8. Lunch Break\n13. Sleep\n33. Class\n…\nSend /number or /name. Add a time if you like: /8 30m or /lunch 1h')
  },
  { from: 'you', text: '/lunch 1h' },
  { from: 'bot', text: tr('Mode: Lunch Break until 2:30 PM') },
  { from: 'you', text: '/13' },
  { from: 'bot', text: tr('Mode: Sleep') },
  { from: 'you', text: '/summary' },
  { from: 'bot', text: tr('Sheuli Daily Summary — 30 November\n\nমোট: ৩ জন থেকে ৫টা message, আমি ৪টার reply দিয়েছি। …') },
  { from: 'you', text: '/off' },
  { from: 'bot', text: tr('Sheuli is now OFF') }
];

const COMMANDS = [
  { command: '/on', text: tr('Start replying to your messages.') },
  { command: '/off', text: tr('Stop replying.') },
  { command: '/', text: tr('See every mode with its number. /modes works too.') },
  { command: '/sleep  or  /13', text: tr('Switch mode by name or number. It stays until you change it.') },
  { command: '/lunch 1h  or  /8 30m', text: tr('Use a mode for a set time (up to 24 hours), then go back to Normal.') },
  { command: '/normal', text: tr('Go back to the normal mode.') },
  { command: '/summary', text: tr('Get a summary of the messages since the last one.') },
  { command: '/remind kal 5 tay …', text: tr('Set a reminder. It arrives in this chat at that time.') },
  { command: '/calendar  or  /calendar week', text: tr('See your coming events, today or this week.') },
  { command: '/calendar add dentist kal 5pm', text: tr('Add an event to your calendar. Edit or delete with /calendar edit 2 … and /calendar delete 2.') },
  { command: '/availability', text: tr('See if you look busy or free right now, and why.') },
  { command: '/busy 1h  or  /free', text: tr('Mark yourself busy for a while, or available again.') }
];

const RULES = [
  tr('Reply to someone yourself and the assistant stays quiet in that chat for 30 minutes. You can change this in Settings.'),
  tr('Commands work only in your own “Message yourself” chat. Nobody else can control your assistant.'),
  tr('A mode changes what replies say. Nothing is sent while the assistant is OFF, so send /on first.'),
  tr('If you use schedule mode, the schedule decides ON and OFF. Switch to manual in the dashboard to use /on and /off.'),
  tr('Your WhatsApp must stay linked. A command sent while the assistant was offline is ignored, so send it again.')
];

const MODE_GROUPS = [
  {
    title: tr('Office'),
    start: 1,
    modes: ['Normal', 'At Office', 'Focus Work', 'Presentation', 'Online Meet', 'Meeting', 'Coding', 'Lunch Break', 'Deadline', 'Work From Home', 'On Leave', 'On Call']
  },
  {
    title: tr('Personal'),
    start: 13,
    modes: ['Sleep', 'At Home', 'Shopping', 'Adda', 'Movie', 'Salon', 'Errands', 'Low Battery', 'DND', 'Prayer', 'Dining', 'Resting', 'Gym', 'Gaming', 'Medical', 'Party', 'Tea Break', 'Chores', 'Charging', 'Thinking']
  },
  { title: tr('Student'), start: 33, modes: ['Class', 'Study', 'Exam', 'Lab', 'Reading'] },
  { title: tr('Travel'), start: 38, modes: ['Commute', 'Driving', 'Travel', 'Outdoors', 'Rainy/Jam'] }
];

function SelfChat() {
  return (
    <figure className="card mx-auto w-full max-w-md overflow-hidden">
      <div className="flex items-center gap-3 bg-[rgb(var(--band-from))] px-4 py-3 text-white">
        <Logo size={32} />
        <div>
          <p className="text-sm font-semibold">{tr('You')}</p>
          <p className="text-[11px] text-white/70">{tr('Message yourself')}</p>
        </div>
      </div>
      <div className="space-y-2.5 bg-soft p-4">
        {CHAT.map((m, i) => (
          <div key={i} className={`flex ${m.from === 'you' ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm shadow-sm ${
                m.from === 'you' ? 'rounded-br-md bg-accent font-mono font-semibold text-white' : 'rounded-bl-md bg-card text-ink'
              }`}
            >
              {m.from === 'bot' && <p className="mb-0.5 text-[11px] font-semibold text-accent-strong">Sheuli</p>}
              <p className="whitespace-pre-line">{m.text}</p>
            </div>
          </div>
        ))}
      </div>
      <figcaption className="border-t border-line px-4 py-2.5 text-center text-xs text-muted">
        {tr('Example chat. Replies use the name you give your assistant.')}
      </figcaption>
    </figure>
  );
}

export default function CommandGuide() {
  return (
    <section id="guide" className="scroll-mt-20 px-4 py-16 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <h2 className="text-3xl font-semibold tracking-tight text-brand">{tr('Control it from your own WhatsApp')}</h2>
        <p className="mt-2 max-w-2xl text-muted">
          {tr('No need to open the website. Message yourself to turn your assistant on or off, change its mode or ask for a summary.')}
        </p>

        <ol className="mt-8 grid gap-4 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="card p-5">
              <span className="flex h-8 w-8 items-center justify-center rounded-full border border-line bg-soft text-sm font-semibold tabular-nums text-ink">
                {i + 1}
              </span>
              <h3 className="mt-3 font-semibold text-ink">{s.title}</h3>
              <p className="mt-1.5 text-sm text-muted">{s.text}</p>
            </li>
          ))}
        </ol>

        <div className="mt-8 grid items-start gap-8 lg:grid-cols-2">
          <SelfChat />

          <div className="min-w-0 space-y-4">
            <div className="card p-5 sm:p-6">
              <h3 className="text-lg font-semibold text-ink">{tr('Commands')}</h3>
              <dl className="mt-3 divide-y divide-line">
                {COMMANDS.map((c) => (
                  <div key={c.command} className="grid gap-1 py-3 sm:grid-cols-[13.5rem_1fr] sm:gap-3 lg:grid-cols-1 xl:grid-cols-[13.5rem_1fr]">
                    <dt>
                      <code className="whitespace-pre-wrap rounded-lg bg-soft px-2 py-1 text-sm font-semibold text-accent-strong">
                        {c.command}
                      </code>
                    </dt>
                    <dd className="text-sm text-muted">{c.text}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="card p-5 sm:p-6">
              <h3 className="flex items-center gap-2 text-lg font-semibold text-ink">
                <LuInfo className="h-5 w-5 text-accent-strong" aria-hidden="true" />{' '}{tr('Good to know')}
              </h3>
              <ul className="mt-3 space-y-2.5">
                {RULES.map((rule) => (
                  <li key={rule} className="flex gap-2 text-sm text-muted">
                    <LuCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" /> {rule}
                  </li>
                ))}
              </ul>
            </div>

            <details className="card group p-5 sm:p-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold text-ink [&::-webkit-details-marker]:hidden">
                {tr('See all 42 modes and their numbers')}
                <LuChevronDown className="h-5 w-5 shrink-0 transition group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div className="mt-4 space-y-4">
                {MODE_GROUPS.map((group) => (
                  <div key={group.title}>
                    <h4 className="text-xs font-semibold text-muted">{group.title}</h4>
                    <ul className="mt-2 flex flex-wrap gap-2">
                      {group.modes.map((name, i) => (
                        <li key={name} className="rounded-full border border-line px-3 py-1 text-xs text-ink">
                          <strong className="text-accent-strong">/{group.start + i}</strong> {tr(name)}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </details>
          </div>
        </div>
      </div>
    </section>
  );
}
