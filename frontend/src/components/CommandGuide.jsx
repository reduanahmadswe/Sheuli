import { useRef } from 'react';
import { LuCheck, LuChevronDown, LuInfo, LuUser } from 'react-icons/lu';
import { Bubble, DayChip, PhoneFrame, ReplayButton, usePlayOnView } from './Phone.jsx';
import { tr } from '../lib/i18n.js';

// How to control the assistant from the owner's own "Message yourself" chat.
// The commands and replies mirror backend/whatsapp.js, and the numbered mode
// list mirrors backend/modeCommands.js — keep them in step.

const CHAT = [
  { from: 'you', text: '/on', time: '1:28 PM' },
  { from: 'bot', text: tr('Sheuli is now ON'), time: '1:28 PM' },
  { from: 'you', text: '/', time: '1:29 PM' },
  {
    from: 'bot',
    text: tr('Modes\n\n1. Normal (now)\n8. Lunch Break\n13. Sleep\n33. Class\n…\nSend /number or /name. Add a time if you like: /8 30m or /lunch 1h'),
    time: '1:29 PM'
  },
  { from: 'you', text: '/lunch 1h', time: '1:30 PM' },
  { from: 'bot', text: tr('Mode: Lunch Break until 2:30 PM'), time: '1:30 PM' },
  { from: 'you', text: '/off', time: '1:31 PM' },
  { from: 'bot', text: tr('Sheuli is now OFF'), time: '1:31 PM' }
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

// The owner's own "Message yourself" chat on a phone: commands go out on the
// right, the assistant's answers come back on the left, one by one.
function SelfChat() {
  const ref = useRef(null);
  const { shown, done, replay } = usePlayOnView(ref, CHAT.length, 850);

  return (
    <figure ref={ref} className="mx-auto w-[296px] sm:w-[340px]">
      <figcaption className="mb-4 flex items-center justify-between gap-3 px-2 text-sm text-muted">
        <span>{tr('Example chat. Replies use the name you give your assistant.')}</span>
        {done && <ReplayButton onClick={replay} />}
      </figcaption>
      <PhoneFrame
        time="1:31"
        name={tr('You')}
        status={tr('Message yourself')}
        composer={tr('Message')}
        avatar={
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#DFE5E7] text-[#8696A0] dark:bg-[#6A7175] dark:text-[#CFD4D6]" aria-hidden="true">
            <LuUser className="h-5 w-5" />
          </span>
        }
      >
        {/* Like a real chat, the newest message sits just above the message box
            and older ones move up and out of view. */}
        <div className="flex h-[460px] flex-col justify-end gap-2 overflow-hidden px-3 pt-4 sm:h-[500px]">
          <DayChip>{tr('Today')}</DayChip>
          {CHAT.slice(0, shown).map((m, i) => (
            <div key={i} className={`flex shrink-0 ${m.from === 'you' ? 'justify-end' : 'justify-start'}`}>
              <Bubble out={m.from === 'you'} sender={m.from === 'bot' ? 'Sheuli' : null} time={m.time} className="animate-rise">
                <p className={`whitespace-pre-line ${m.from === 'you' ? 'font-semibold tracking-wide' : ''}`}>{m.text}</p>
              </Bubble>
            </div>
          ))}
        </div>
      </PhoneFrame>
    </figure>
  );
}

export default function CommandGuide() {
  return (
    <section id="guide" className="scroll-mt-20 px-4 py-20 sm:px-6 lg:py-28">
      <div className="mx-auto max-w-6xl">
        <h2 className="section-heading">{tr('Control it from your own WhatsApp')}</h2>
        <p className="section-lede max-w-2xl">
          {tr('No need to open the website. Message yourself to turn your assistant on or off, change its mode or ask for a summary.')}
        </p>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-muted">
          {tr('In WhatsApp, open “Message yourself”, send a command such as /on, and the reply arrives in the same chat.')}
        </p>

        <div className="mt-10 grid items-start gap-8 lg:grid-cols-2">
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

            <details className="card group p-5 sm:p-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold text-ink [&::-webkit-details-marker]:hidden">
                <span className="flex items-center gap-2">
                  <LuInfo className="h-5 w-5 text-accent-strong" aria-hidden="true" />
                  {tr('Good to know')}
                </span>
                <LuChevronDown className="h-5 w-5 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <ul className="mt-4 space-y-2.5">
                {RULES.map((rule) => (
                  <li key={rule} className="flex gap-2 text-sm text-muted">
                    <LuCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" /> {rule}
                  </li>
                ))}
              </ul>
            </details>

            <details className="card group p-5 sm:p-6">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold text-ink [&::-webkit-details-marker]:hidden">
                {tr('See all 42 modes and their numbers')}
                <LuChevronDown className="h-5 w-5 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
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
