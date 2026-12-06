// Commands only the owner may give: in WhatsApp's "Message yourself" chat, or
// in the Telegram chat they linked from the dashboard. `reply(text)` answers in
// that same chat.
import logger from './logger.js';
import { runDailySummary } from './summary.js';
import { MODES } from './modes.js';
import { buildModeList, parseModeCommand } from './modeCommands.js';
import { isAssistantActive } from './schedule.js';
import { parseWhen, formatWhen } from './reminders.js';
import { parseNaturalLanguageEvent, saveCalendarEvent, deleteLocalEvent } from './services/googleCalendar.js';
import { calendarService } from './services/calendar.js';
import { isCalendarCommand, runCalendarCommand } from './calendarCommands.js';
import { getAllSettings, setSetting, setModeTimer, addReminder, getDb } from './db.js';
import { runOwnerAssistant } from './ownerAssistant.js';

// Only these are ever treated as commands, so ordinary messages are dismissed
// before any further lookup.
const COMMAND_RE = /^(\/|schedule )/i;

export function isOwnerCommand(body) {
  const named = `${getAllSettings().assistantName.toLowerCase()}, schedule`;
  return COMMAND_RE.test(body) || body.toLowerCase().startsWith(named);
}

// The command the owner typed in "Message yourself", or null. WhatsApp reports
// the assistant's own messages there the same way, so nothing `sends` (see
// createSendTracker) sent is ever a command.
export async function ownerTypedCommand(message, sends) {
  const body = (message.body || '').trim();
  if (!isOwnerCommand(body) || (await sends.isOwnSend(message))) return null;
  return body;
}

// What the owner typed in their own chat: a command, or (unless they turned
// it off) a plain-words message for the assistant. Null for anything else,
// including everything the assistant itself sent.
export async function ownerTypedMessage(message, sends) {
  const command = await ownerTypedCommand(message, sends);
  if (command) return command;
  if (getAllSettings().ownerChatEnabled === false) return null;
  const body = (message.body || '').trim();
  if (!body || body.length > 600 || (message.type && message.type !== 'chat')) return null;
  if (await sends.isOwnSend(message)) return null;
  return body;
}

// A command runs as before; anything else is asked of the assistant.
export async function runOwnerMessage(body, ctx) {
  if (isOwnerCommand(body)) return runOwnerCommand(body, ctx);
  return runOwnerAssistant(body, ctx);
}

// "/" lists the modes; "/<number or name> [time]" switches to one.
async function runModeCommand(body, { reply, io }) {
  const request = parseModeCommand(body);
  if (request.type === 'list') {
    await reply(buildModeList(getAllSettings().activeMode));
    return;
  }
  if (request.type === 'unknown') {
    await reply('No such command. Send / to see the mode list.');
    return;
  }

  setSetting('activeMode', request.id);
  setModeTimer(request.id, request.minutes);
  const settings = getAllSettings();
  io?.emit('settings:updated', settings);

  const until = settings.modeUntil
    ? ` until ${new Date(settings.modeUntil).toLocaleTimeString('en-US', { timeZone: settings.timezone, hour: 'numeric', minute: '2-digit' })}`
    : '';
  // A mode alone sends nothing while auto-reply is off, so say so.
  const off = isAssistantActive(settings) ? '' : `\n${settings.assistantName} is OFF — send /on to start replying.`;
  await reply(`Mode: ${MODES[request.id].name}${until}${off}`);
}

// Resolves to false when the text was not a command.
export async function runOwnerCommand(body, { reply, io = null, platform = 'whatsapp' }) {
  const command = body.trim().toLowerCase();

  // On-demand daily summary, covering everything since the last one.
  if (command === '/summary') {
    try {
      const result = await runDailySummary('manual', { prefer: platform });
      if (result?.reason === 'no-credit') {
        await reply('Credit শেষ, তাই summary বানানো যাচ্ছে না। Admin-এর কাছ থেকে credit নিন।');
      }
    } catch (err) {
      logger.error({ err: err?.message || err }, 'Manual /summary command failed');
      try {
        await reply('Summary বানাতে সমস্যা হয়েছে, একটু পরে আবার চেষ্টা করো।');
      } catch {
        // Ignore — best-effort error notice only.
      }
    }
    return true;
  }

  if (command === '/chat on' || command === '/chat off') {
    const on = command === '/chat on';
    setSetting('ownerChatEnabled', on);
    io?.emit('settings:updated', getAllSettings());
    await reply(on ? 'Chat is ON: write to me here in plain words.' : 'Chat is OFF: only commands like /on, /off and /summary work here.');
    return true;
  }

  if (isCalendarCommand(body)) {
    const answer = await runCalendarCommand(body, {
      calendar: calendarService(),
      getSettings: getAllSettings,
      setSetting,
      setModeTimer,
      addLocalEvent: (event) => saveCalendarEvent(getDb(), event),
      deleteLocalEvent: (id) => deleteLocalEvent(getDb(), id)
    });
    io?.emit('settings:updated', getAllSettings());
    await reply(answer);
    return true;
  }

  if (command.startsWith('/schedule') || command.startsWith(`${getAllSettings().assistantName.toLowerCase()}, schedule`) || command.startsWith('schedule ')) {
    try {
      const parsed = parseNaturalLanguageEvent(body);
      // With Google connected the event belongs there, not in a second place.
      const calendar = calendarService();
      let saved = parsed;
      if (calendar.connected()) {
        await calendar.create({ title: parsed.summary, start: new Date(parsed.startTime), end: new Date(parsed.endTime) });
      } else {
        saved = saveCalendarEvent(getDb(), parsed);
      }
      await reply(`Event scheduled!\n**${saved.summary}**\n${saved.displayDate} at ${saved.displayTime}\nAdded to your Calendar.`);
    } catch (err) {
      await reply(`Could not save the event: ${err.message}`);
    }
    return true;
  }

  if (command === '/remind' || command.startsWith('/remind ')) {
    const settings = getAllSettings();
    const text = body.trim().slice('/remind'.length).trim();
    const when = parseWhen(text, new Date(), settings.timezone);
    if (!when) {
      await reply('When? For example: /remind kal 5 tay Rafi ke call');
      return true;
    }
    // The id says which channel should deliver it.
    addReminder({ contactId: platform === 'telegram' ? 'tg:self' : 'self', contactName: null, text, dueAt: when.at });
    io?.emit('reminders:updated');
    await reply(`Reminder set for ${formatWhen(when.at, settings.timezone)}`);
    return true;
  }

  if (command !== '/on' && command !== '/off') {
    if (!command.startsWith('/')) return false;
    await runModeCommand(body, { reply, io });
    return true;
  }

  const settings = getAllSettings();

  // While schedule mode is in control, /on and /off don't toggle anything —
  // the schedule is the single source of truth for when to reply.
  if (settings.mode === 'schedule') {
    await reply(
      `${settings.assistantName} is in schedule mode (${settings.scheduleStart}–${settings.scheduleEnd}). ` +
        'Switch to manual mode from the dashboard to control it manually.'
    );
    return true;
  }

  const on = command === '/on';
  setSetting('autoReplyEnabled', on);
  io?.emit('settings:updated', getAllSettings());
  await reply(`${settings.assistantName} is now ${on ? 'ON' : 'OFF'}`);
  return true;
}
