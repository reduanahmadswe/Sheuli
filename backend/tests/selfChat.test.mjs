// WhatsApp reports the assistant's own "Message yourself" replies the same way
// as the owner's typed commands, so no reply may ever be run as a command.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCases } from './helpers/run.mjs';

process.env.STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sheuli-selfchat-'));
process.env.OPENAI_API_KEY = 'test';
process.env.TENANT_MODE = '';
process.env.LOG_LEVEL = 'silent';

const { isOwnerCommand, runOwnerCommand, ownerTypedCommand } = await import('../ownerCommands.js');
const { createSendTracker } = await import('../conversation.js');
const { runCalendarCommand } = await import('../calendarCommands.js');
const db = await import('../db.js');

const deps = { calendar: { connected: () => false }, getSettings: () => ({ timezone: 'Asia/Dhaka' }) };

async function repliesTo(body) {
  const replies = [];
  await runOwnerCommand(body, { reply: async (text) => replies.push(text) });
  return replies;
}

// Sends `text` the way whatsapp.js does and returns the 'message_create' event
// WhatsApp raises for it, which can arrive before the send has returned.
async function echoOf(sends, text, { withId = true } = {}) {
  const event = { id: { _serialized: 'true_self_BOT' }, body: text };
  let seen;
  await sends.track({ body: text }, async () => {
    seen = ownerTypedCommand(event, sends);
    await new Promise((resolve) => setImmediate(resolve));
    return withId ? { id: event.id } : undefined;
  });
  return seen;
}

await runCases('self-chat', {
  'a reply the assistant sent is never run, even if it reads like a command': async () => {
    assert.equal(await echoOf(createSendTracker(), '/calendar help'), null);
    assert.equal(await echoOf(createSendTracker(), 'schedule dentist 5pm', { withId: false }), null);
  },
  'a command the owner types is still run': async () => {
    const sends = createSendTracker();
    await echoOf(sends, '/calendar help');
    const typed = { id: { _serialized: 'true_self_OWNER' }, body: ' /calendar help ' };
    assert.equal(await ownerTypedCommand(typed, sends), '/calendar help');
  },
  'the calendar help is not itself a command': async () => {
    const help = await runCalendarCommand('/calendar help', deps);
    assert.equal(isOwnerCommand(help), false, help);
  },
  'no command reply is itself a command': async () => {
    const commands = [
      '/', '/zzz', '/lunch 30m', '/on', '/off',
      '/calendar help', '/calendar nonsense', '/calendar', '/calendar connect', '/calendar add',
      '/calendar delete 9', '/availability', '/busy x', '/busy 1h', '/free',
      '/remind', '/remind kal 5 tay Rafi ke call', '/schedule dentist tomorrow 5pm'
    ];
    for (const command of commands) {
      const replies = await repliesTo(command);
      assert.ok(replies.length, `no reply to ${command}`);
      for (const text of replies) assert.equal(isOwnerCommand(text), false, `${command} → ${text}`);
    }
  },
  'a failed schedule save is not answered with another command': async () => {
    db.getDb().exec('DROP TABLE IF EXISTS calendar_events; CREATE VIEW calendar_events AS SELECT 1 AS id');
    const [text] = await repliesTo('/schedule dentist tomorrow 5pm');
    db.getDb().exec('DROP VIEW calendar_events');
    assert.match(text, /save/i);
    assert.equal(isOwnerCommand(text), false, text);
  }
});
