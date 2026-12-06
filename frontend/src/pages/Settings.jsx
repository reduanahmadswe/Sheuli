import { LuSlidersHorizontal, LuMessageSquare, LuSunrise, LuCheck, LuLock } from 'react-icons/lu';
import PhoneApp from '../components/PhoneApp.jsx';
import ChatBehaviour from '../components/ChatBehaviour.jsx';
import { useEffect, useRef, useState } from 'react';
import api from '../lib/api.js';
import { tr } from '../lib/i18n.js';
import { formatPoints } from '../lib/account.js';

// Every change on this page saves by itself; a small "Saved" note confirms it.

const TABS = [
  { id: 'general', label: tr('General'), icon: LuSlidersHorizontal },
  { id: 'replies', label: tr('Replies'), icon: LuMessageSquare },
  { id: 'summary', label: tr('Summary'), icon: LuSunrise }
];

const MODEL_OPTIONS = [
  { value: 'gpt-4o-mini', label: tr('gpt-4o-mini (cheapest, recommended)') },
  { value: 'gpt-4.1-mini', label: 'gpt-4.1-mini' },
  { value: 'gpt-4o', label: tr('gpt-4o (smarter, costs more)') }
];
const VOICE_OPTIONS = [
  { value: 'nova', label: tr('Nova (warm female)') },
  { value: 'shimmer', label: tr('Shimmer (clear female)') },
  { value: 'alloy', label: tr('Alloy (neutral)') },
  { value: 'echo', label: tr('Echo (calm male)') },
  { value: 'fable', label: tr('Fable (expressive)') },
  { value: 'onyx', label: tr('Onyx (deep male)') }
];
const RATE_LIMITS = [5, 10, 20, 50, 100, 0];
const OWNER_PAUSES = [10, 30, 60, 180, 0];
const COST_LIMITS = [0.25, 0.5, 1, 2, 5];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const FIELD = 'input';

function Card({ title, hint, children }) {
  return (
    <section className="card p-4 sm:p-6">
      <h2 className="section-title">{title}</h2>
      {hint && <p className="mt-1.5 text-sm text-muted">{hint}</p>}
      <div className="mt-2 divide-y divide-line">{children}</div>
    </section>
  );
}

// One setting: what it is on the left, the control on the right (below on phones).
function Row({ label, hint, children }) {
  return (
    <div className="flex flex-col gap-2 py-4 last:pb-0 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">{label}</p>
        {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
      </div>
      <div className="w-full shrink-0 sm:w-64">{children}</div>
    </div>
  );
}

function Toggle({ checked, onChange, label }) {
  return (
    <button
      type="button"
      onClick={onChange}
      aria-pressed={checked}
      aria-label={label}
      className={`relative h-7 w-12 rounded-full transition-colors sm:ml-auto sm:block ${checked ? 'bg-accent' : 'bg-line'}`}
    >
      <span
        className={`absolute left-0 top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </button>
  );
}

function Choice({ selected, onClick, title, text }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={`rounded-2xl border p-4 text-left transition ${
        selected ? 'border-saffron bg-saffron/10' : 'border-line bg-card hover:border-saffron/50'
      }`}
    >
      <span className="flex items-center justify-between gap-2 text-sm font-semibold text-ink">
        {title}
        {selected && <LuCheck className="shrink-0 text-accent-strong" aria-hidden="true" />}
      </span>
      <span className="mt-1 block text-xs text-muted">{text}</span>
    </button>
  );
}

// Saves when the field is left (or Enter is pressed), and only if it changed.
function NameField({ value, placeholder, onSave, label }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);

  return (
    <input
      value={draft}
      maxLength={40}
      placeholder={placeholder}
      aria-label={label}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft.trim() !== value && onSave(draft.trim())}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      className={FIELD}
    />
  );
}


export default function Settings() {

  const [tab, setTab] = useState('general');
  const [settings, setSettings] = useState(null);
  const [schedule, setSchedule] = useState(null);
  const [notice, setNotice] = useState(null);
  const noticeTimer = useRef(null);

  useEffect(() => {
    api.get('/settings').then(({ data }) => setSettings(data));
    api.get('/settings/schedule').then(({ data }) => setSchedule(data));
    return () => clearTimeout(noticeTimer.current);
  }, []);

  const flash = (text, error = false) => {
    clearTimeout(noticeTimer.current);
    setNotice({ text, error });
    noticeTimer.current = setTimeout(() => setNotice(null), error ? 5000 : 2000);
  };

  // Sends only what changed.
  const save = async (changes) => {
    try {
      const { data } = await api.put('/settings', changes);
      setSettings(data);
      flash('Saved');
    } catch (err) {
      flash(tr(err.response?.data?.error || 'Could not save. Please try again.'), true);
    }
  };

  const saveSchedule = async (changes) => {
    const next = { ...schedule, ...changes };
    setSchedule(next);
    if (next.scheduleStart === next.scheduleEnd) {
      flash(tr('Start and end time cannot be the same.'), true);
      return;
    }
    try {
      const { data } = await api.put('/settings/schedule', {
        mode: next.mode,
        scheduleStart: next.scheduleStart,
        scheduleEnd: next.scheduleEnd,
        scheduleDays: next.scheduleDays
      });
      setSchedule(data);
      flash('Saved');
    } catch (err) {
      flash(tr(err.response?.data?.error || 'Could not save the timetable.'), true);
    }
  };

  const toggleDay = (day) => {
    const current = schedule.scheduleDays || [];
    saveSchedule({ scheduleDays: current.includes(day) ? current.filter((d) => d !== day) : [...current, day] });
  };


  if (!settings || !schedule) {
    return <p className="text-muted">{tr('Loading settings…')}</p>;
  }

  const voiceMode = settings.voiceReplyMode || 'auto';
  // Keep a previously chosen value selectable even if it isn't one of the presets.
  const rateLimits = RATE_LIMITS.includes(settings.rateLimitPerHour) ? RATE_LIMITS : [settings.rateLimitPerHour, ...RATE_LIMITS];
  const costLimits = COST_LIMITS.includes(Number(settings.costLimitDaily))
    ? COST_LIMITS
    : [Number(settings.costLimitDaily), ...COST_LIMITS];

  return (
    <div className="flex max-w-5xl flex-col gap-4 sm:gap-6">
      <div>
        <h1 className="page-title">{tr('Replies')}</h1>
        <p className="page-lede">{tr('Changes are saved automatically.')}</p>
      </div>

      <div role="tablist" className="card grid grid-cols-3 gap-1 p-1">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={`flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-xs font-semibold transition sm:flex-row sm:justify-center sm:gap-2 sm:text-sm ${
              tab === item.id ? 'bg-accent text-white' : 'text-muted hover:bg-soft hover:text-ink'
            }`}
          >
            <item.icon className="h-4 w-4" aria-hidden="true" />
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'general' && (
        <>
          <Card title={tr('Names')}>
            <Row label={tr('Assistant name')} hint={tr('What your assistant calls itself.')}>
              <NameField value={settings.assistantName} placeholder="Sheuli" label={tr('Assistant name')} onSave={(v) => save({ assistantName: v })} />
            </Row>
            <Row label={tr('Your name')} hint={tr('Empty means your WhatsApp account name.')}>
              <NameField value={settings.ownerName} placeholder={settings.effectiveOwnerName} label={tr('Your name')} onSave={(v) => save({ ownerName: v })} />
            </Row>
          </Card>

          <Card title={tr('WhatsApp groups')} hint={tr('All groups stay off by default. Enable each group separately in Contacts after turning this on.')}>
            <Row label={tr('Allow group replies')} hint={tr('Group messages can appear in your inbox. Sheuli replies only to groups you enable individually.')}>
              <Toggle checked={Boolean(settings.whatsappGroupsEnabled)} onChange={() => save({ whatsappGroupsEnabled: !settings.whatsappGroupsEnabled })} label={tr('Allow WhatsApp group replies')} />
            </Row>
          </Card>

          <Card title={tr('Phone app & notifications')}>
            <div className="pt-3">
              <PhoneApp />
            </div>
          </Card>

          <Card title={tr('When should it reply?')}>
            <div className="grid gap-3 pt-3 sm:grid-cols-2">
              <Choice
                selected={schedule.mode === 'manual'}
                onClick={() => saveSchedule({ mode: 'manual' })}
                title={tr('I\'ll switch it myself')}
                text={tr('Use the switch on Overview, or send /on and /off to yourself.')}
              />
              <Choice
                selected={schedule.mode === 'schedule'}
                onClick={() => saveSchedule({ mode: 'schedule' })}
                title={tr('On a timetable')}
                text={tr('Replies only during the hours you pick.')}
              />
            </div>

            {schedule.mode === 'schedule' && (
              <div className="mt-4 flex flex-col gap-4 pt-4">
                <div className="grid grid-cols-2 gap-3">
                  {[
                    ['scheduleStart', 'From'],
                    ['scheduleEnd', 'Until']
                  ].map(([key, label]) => (
                    <label key={key} className="text-sm font-semibold text-ink">
                      {label}
                      <input
                        type="time"
                        value={schedule[key]}
                        onChange={(e) => setSchedule({ ...schedule, [key]: e.target.value })}
                        onBlur={() => saveSchedule({})}
                        className={`${FIELD} mt-1`}
                      />
                    </label>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {WEEKDAYS.map((day) => {
                    const on = (schedule.scheduleDays || []).includes(day);
                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => toggleDay(day)}
                        aria-pressed={on}
                        className={`rounded-lg border py-2 text-xs font-semibold ${
                          on ? 'border-saffron bg-saffron/10 text-accent-strong' : 'border-line text-muted'
                        }`}
                      >
                        {day}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-muted">
                  {tr('Times are in {timezone}.', { timezone: schedule.timezone })}
                  {schedule.scheduleStart > schedule.scheduleEnd && tr(' This window runs overnight.')}
                </p>
              </div>
            )}
          </Card>
        </>
      )}

      {tab === 'replies' && (
        <>
          <Card title={tr('Voice notes')}>
            <Row label={tr('Reply with')} hint={tr('How to answer incoming messages.')}>
              <select value={voiceMode} onChange={(e) => save({ voiceReplyMode: e.target.value })} className={FIELD}>
                <option value="auto">{tr('Same as they sent')}</option>
                <option value="text">{tr('Always text')}</option>
                <option value="voice">{tr('Always voice')}</option>
              </select>
            </Row>
            {voiceMode !== 'text' && (
              <Row label={tr('Voice')}>
                <select value={settings.ttsVoice || 'nova'} onChange={(e) => save({ ttsVoice: e.target.value })} className={FIELD}>
                  {VOICE_OPTIONS.map((voice) => (
                    <option key={voice.value} value={voice.value}>
                      {voice.label}
                    </option>
                  ))}
                </select>
              </Row>
            )}
          </Card>

          <Card title={tr('Control')}>
            <Row label={tr('Approve replies first')} hint={tr('Replies are written but wait under Live Messages until you send them.')}>
              <Toggle
                checked={Boolean(settings.draftMode)}
                onChange={() => save({ draftMode: !settings.draftMode })}
                label={tr('Approve replies before sending')}
              />
            </Row>
            <Row
              label={tr('Make reminders')}
              hint={tr('When someone writes “kal 5 tay call dio”, remind you in your own chat at that time.')}
            >
              <Toggle
                checked={Boolean(settings.remindersEnabled)}
                onChange={() => save({ remindersEnabled: !settings.remindersEnabled })}
                label={tr('Make reminders from messages')}
              />
            </Row>
            <Row
              label={tr('Ask me when it does not know')}
              hint={tr('Instead of guessing, the assistant says it will check, then tells you on your phone and in your own chat. You answer or take the chat over.')}
            >
              <Toggle
                checked={settings.askOwnerEnabled !== false}
                onChange={() => save({ askOwnerEnabled: settings.askOwnerEnabled === false })}
                label={tr('Ask me when it does not know')}
              />
            </Row>
            <Row
              label={tr('Chat with your assistant')}
              hint={tr('Write to yourself on WhatsApp (Message yourself) or in your Telegram owner chat in plain words: “how many orders today?”, “today’s update”, “order 1001 shipped, tracking SF123”. It uses a little credit for each answer. Commands like /on and /summary always work.')}
            >
              <Toggle
                checked={settings.ownerChatEnabled !== false}
                onChange={() => save({ ownerChatEnabled: settings.ownerChatEnabled === false })}
                label={tr('Chat with your assistant')}
              />
            </Row>
          </Card>

          <Card title={tr('Reply style')}>
            <Row
              label={tr('Emoji in replies')}
              hint={tr('Understands the mood of each message and adds 1–2 fitting emoji (😊 🙏 😂 🤲). Turn off for plain text.')}
            >
              <Toggle
                checked={settings.emojiEnabled !== false}
                onChange={() => save({ emojiEnabled: settings.emojiEnabled === false })}
                label={tr('Emoji in replies')}
              />
            </Row>
            <Row
              label={tr('Don’t answer “ok” and “bye”')}
              hint={tr('A message that only closes the chat gets a reaction (👍 ❤️) instead of a reply.')}
            >
              <Toggle
                checked={settings.quietEndings !== false}
                onChange={() => save({ quietEndings: settings.quietEndings === false })}
                label={tr('React instead of replying to closing messages')}
              />
            </Row>
            <Row
              label={tr('Remember things about contacts')}
              hint={tr('Notes useful facts from chats, which you can read and delete under Contacts. Uses a little extra credit.')}
            >
              <Toggle
                checked={Boolean(settings.memoryEnabled)}
                onChange={() => save({ memoryEnabled: !settings.memoryEnabled })}
                label={tr('Remember things about contacts')}
              />
            </Row>
          </Card>

          <Card title={tr('Limits')} hint={tr('These protect you from spam and surprise bills.')}>
            <Row label={tr('When you reply yourself')} hint={tr('How long the assistant stays quiet in that chat.')}>
              <select
                value={settings.ownerPauseMinutes}
                onChange={(e) => save({ ownerPauseMinutes: Number(e.target.value) })}
                className={FIELD}
              >
                {(OWNER_PAUSES.includes(settings.ownerPauseMinutes) ? OWNER_PAUSES : [settings.ownerPauseMinutes, ...OWNER_PAUSES]).map((minutes) => (
                  <option key={minutes} value={minutes}>
                    {minutes === 0 ? tr('Do not pause') : tr('{n} minutes', { n: minutes })}
                  </option>
                ))}
              </select>
            </Row>
            <Row label={tr('Replies per person')} hint={tr('Most replies to one contact in an hour.')}>
              <select
                value={settings.rateLimitPerHour}
                onChange={(e) => save({ rateLimitPerHour: Number(e.target.value) })}
                className={FIELD}
              >
                {rateLimits.map((n) => (
                  <option key={n} value={n}>
                    {n === 0 ? tr('No limit') : tr('{n} per hour', { n })}
                  </option>
                ))}
              </select>
            </Row>
            <Row label={tr('Daily spending limit')} hint={tr('Replies pause until midnight once reached.')}>
              <select
                value={Number(settings.costLimitDaily)}
                onChange={(e) => save({ costLimitDaily: Number(e.target.value) })}
                className={FIELD}
              >
                {costLimits.map((n) => (
                  <option key={n} value={n}>
                    {formatPoints(n)}{' '}{tr('per day')}
                  </option>
                ))}
              </select>
            </Row>
            <Row label={tr('AI model')}>
              <select value={settings.model} onChange={(e) => save({ model: e.target.value })} className={FIELD}>
                {MODEL_OPTIONS.map((model) => (
                  <option key={model.value} value={model.value}>
                    {model.label}
                  </option>
                ))}
              </select>
            </Row>
          </Card>
          <p className="flex items-start gap-2 text-xs text-muted">
            <LuLock className="mt-0.5 shrink-0" aria-hidden="true" />
            {tr('Only personal chats get replies. Groups, channels and broadcasts are always ignored.')}
          </p>
        </>
      )}

      {tab === 'summary' && (
        <Card title={tr('Daily summary')} hint={tr('A short Bangla recap, sent to your own WhatsApp chat.')}>
          <Row label={tr('Send me a summary')}>
            <Toggle
              label={tr('Daily summary')}
              checked={Boolean(settings.dailySummaryEnabled)}
              onChange={() => save({ dailySummaryEnabled: !settings.dailySummaryEnabled })}
            />
          </Row>
          {Boolean(settings.dailySummaryEnabled) && (
            <>
              <Row label={tr('Time')} hint={schedule.timezone}>
                <input
                  type="time"
                  value={settings.dailySummaryTime}
                  onChange={(e) => setSettings({ ...settings, dailySummaryTime: e.target.value })}
                  onBlur={() => save({ dailySummaryTime: settings.dailySummaryTime })}
                  className={FIELD}
                />
              </Row>
              <Row label={tr('Skip quiet days')} hint={tr('Send nothing when there were no messages.')}>
                <Toggle
                  label={tr('Skip quiet days')}
                  checked={Boolean(settings.dailySummarySkipIfEmpty)}
                  onChange={() => save({ dailySummarySkipIfEmpty: !settings.dailySummarySkipIfEmpty })}
                />
              </Row>
            </>
          )}
          <p className="pt-4 text-xs text-muted">
            {tr('Want one now? Send')}{' '}<span className="font-mono font-semibold text-ink">/summary</span>{' '}{tr('to yourself. Old ones are on the Logs page.')}
          </p>
        </Card>
      )}


      {notice && (
        <div
          role="status"
          className={`fixed bottom-24 left-1/2 z-50 w-max max-w-[90vw] -translate-x-1/2 rounded-full px-4 py-2 text-sm font-semibold text-white shadow-card md:bottom-8 ${
            notice.error ? 'bg-red-600' : 'bg-emerald-600'
          }`}
        >
          {!notice.error && <LuCheck className="mr-1 inline" aria-hidden="true" />}
          {notice.text}
        </div>
      )}

      {tab === 'replies' && <ChatBehaviour settings={settings} onSave={save} onChange={setSettings} />}
    </div>
  );
}
