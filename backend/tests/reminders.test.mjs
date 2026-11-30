import assert from 'node:assert/strict';
import { parseWhen, detectReminder } from '../reminders.js';

const TZ = 'Asia/Dhaka';
// Monday 30 November 2026, 2:00 PM in Dhaka (UTC+6).
const NOW = new Date('2026-11-30T08:00:00Z');

// The parsed time as Dhaka wall-clock "YYYY-MM-DD HH:MM", or null.
function dhaka(text, now = NOW) {
  const result = parseWhen(text, now, TZ);
  return result && new Date(result.at.getTime() + 6 * 3600000).toISOString().slice(0, 16).replace('T', ' ');
}

const cases = {
  'Banglish, Bangla and English times': () => {
    assert.equal(dhaka('kal 5 tay call dio'), '2026-12-01 17:00');
    assert.equal(dhaka('কাল ৫টায় ফোন দিও'), '2026-12-01 17:00');
    assert.equal(dhaka('tomorrow at 5pm'), '2026-12-01 17:00');
    assert.equal(dhaka('ajke rat 9 ta'), '2026-11-30 21:00');
    assert.equal(dhaka('today 3:30 pm'), '2026-11-30 15:30');
    assert.equal(dhaka('কাল সকাল ১০টায় দেখা হবে'), '2026-12-01 10:00');
    assert.equal(dhaka('porshu bikale 4 tay'), '2026-12-02 16:00');
    assert.equal(dhaka('আগামীকাল দুপুর ১২টায়'), '2026-12-01 12:00');
  },

  'relative times': () => {
    assert.equal(dhaka('30 minute por call dio'), '2026-11-30 14:30');
    assert.equal(dhaka('২ ঘণ্টা পর'), '2026-11-30 16:00');
    assert.equal(dhaka('in 45 mins'), '2026-11-30 14:45');
  },

  'a bare time means the next time it comes round': () => {
    assert.equal(dhaka('5 tay ashbo'), '2026-11-30 17:00');
    assert.equal(dhaka('9 tay'), '2026-11-30 21:00');
    assert.equal(dhaka('at 1:00'), '2026-12-01 13:00');
  },

  'counts and money are not times': () => {
    for (const text of ['5 taka pathao', '৫ টাকা দিও', '2 ta shirt pathao', 'ami 5 jon', 'call me', 'version 2.5']) {
      assert.equal(dhaka(text), null, text);
    }
  },

  'the same words give the same time a moment later': () => {
    const first = parseWhen('kal 5 tay', new Date('2026-11-30T08:00:00.123Z'), TZ);
    const later = parseWhen('kal 5 tay', new Date('2026-11-30T08:00:09.987Z'), TZ);
    assert.equal(first.at.toISOString(), '2026-12-01T11:00:00.000Z');
    assert.equal(later.at.getTime(), first.at.getTime());
  },

  'a time already gone today is not a reminder': () => assert.equal(dhaka('ajke sokal 9 tay'), null),

  'impossible times are refused': () => {
    assert.equal(dhaka('kal 27 tay'), null);
    assert.equal(dhaka('900 hours por'), null);
  },

  'only messages asking for something become reminders': () => {
    assert.ok(detectReminder('kal 5 tay call dio', NOW, TZ));
    assert.ok(detectReminder('কাল ৫টায় ফাইলটা পাঠাবেন', NOW, TZ));
    assert.equal(detectReminder('ami kal 5 tay ghum theke uthi', NOW, TZ), null);
    assert.equal(detectReminder('call dio', NOW, TZ), null);
  }
};

let failed = 0;
for (const [name, run] of Object.entries(cases)) {
  try {
    run();
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`FAIL  ${name}: ${err.message}`);
  }
}

const total = Object.keys(cases).length;
console.log(`\n${total - failed}/${total} reminder test cases passed.`);
if (failed) process.exit(1);
