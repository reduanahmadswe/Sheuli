// Broadcasts to Messenger and Instagram: only people who wrote within Meta's
// 24-hour window (kept at 23 hours) are counted and sent to. No network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runCases } from './helpers/run.mjs';

process.env.STORAGE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'sheuli-bcmeta-'));
process.env.OPENAI_API_KEY = 'test';
process.env.TENANT_MODE = '';
process.env.LOG_LEVEL = 'silent';

const db = await import('../db.js');
const bc = await import('../broadcast.js');

const d = db.getDb();
const hoursAgo = (h) => `datetime('now', '-${h} hours')`;
const inbound = (contactId, h) => d.prepare(`INSERT INTO messages (contact_id, direction, body, status, created_at) VALUES (?, 'in', 'hi', 'received', ${hoursAgo(h)})`).run(contactId);
const person = (id) => db.upsertContact({ id, name: id, number: id });

person('fb:111:1');
inbound('fb:111:1', 1);
person('fb:111:2');
inbound('fb:111:2', 30);
person('ig:222:3');
inbound('ig:222:3', 5);
person('8801700000009@c.us');
inbound('8801700000009@c.us', 500);

await runCases('broadcast to Messenger and Instagram', {
  'only people inside the 24-hour window are counted': () => {
    assert.deepEqual(bc.audience({ platform: 'messenger' }).map((c) => c.id), ['fb:111:1']);
    assert.deepEqual(bc.audience({ platform: 'instagram' }).map((c) => c.id), ['ig:222:3']);
    assert.deepEqual(bc.audience({ platform: 'all' }).map((c) => c.id).sort(), ['8801700000009@c.us', 'fb:111:1', 'ig:222:3'].sort());
    assert.equal(bc.audienceCounts().messenger, 1);
    assert.equal(bc.audienceCounts().instagram, 1);
  },

  'the window check is per person, and closes after 23 hours': () => {
    assert.equal(bc.windowOpen('fb:111:1'), true);
    assert.equal(bc.windowOpen('fb:111:2'), false);
  },

  'a Messenger broadcast only goes to open windows, and is accepted': () => {
    const result = bc.createBroadcast({ text: 'Eid offer!', platform: 'messenger' });
    assert.equal(result.broadcast.total, 1);
    assert.equal(result.broadcast.platform, 'messenger');
    bc.cancelBroadcast(result.broadcast.id);
  },

  'an unknown channel is refused': () => {
    assert.match(bc.createBroadcast({ text: 'hi', platform: 'sms' }).error, /Choose where to send it/);
  }
});

db.closeDb?.();
process.exit(process.exitCode || 0);
