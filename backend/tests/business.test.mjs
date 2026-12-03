// Business profile checks, opening hours and the business prompt.
import assert from 'node:assert/strict';
import { runCases } from './helpers/run.mjs';
import { validateBusiness, isOpenNow, businessContext, buildBusinessSystemPrompt } from '../business.js';

const input = { name: 'Rina Boutique', category: 'shop', workingDays: ['Sat', 'Thu'], openTime: '10:00', closeTime: '20:00', timezone: 'Asia/Dhaka', website: 'rina.example.com' };
const at = (iso) => new Date(`${iso}+06:00`); // 2026-12-17 is a Thursday

await runCases('business', {
  'a valid profile is accepted and tidied': () => {
    const { value } = validateBusiness(input);
    assert.equal(value.website, 'https://rina.example.com');
    assert.deepEqual(value.workingDays, ['Thu', 'Sat']);
  },
  'bad input is refused': () => {
    assert.match(validateBusiness({ ...input, name: ' ' }).error, /name/);
    assert.match(validateBusiness({ ...input, email: 'nope' }).error, /email/);
    assert.match(validateBusiness({ ...input, openTime: '25:00' }).error, /HH:MM/);
    assert.match(validateBusiness({ ...input, timezone: 'Mars/Base' }).error, /Timezone/);
    assert.match(validateBusiness({ ...input, workingDays: ['Someday'] }).error, /Working days/);
    assert.match(validateBusiness({ ...input, logoUrl: 'javascript:alert(1)' }).error, /Logo/);
  },
  'open and closed follow days and hours': () => {
    const b = validateBusiness(input).value;
    assert.equal(isOpenNow(b, at('2026-12-17T11:00:00')), true);
    assert.equal(isOpenNow(b, at('2026-12-17T21:00:00')), false);
    assert.equal(isOpenNow(b, at('2026-12-18T11:00:00')), false);
  },
  'hours past midnight belong to the opening day': () => {
    const b = validateBusiness({ ...input, openTime: '18:00', closeTime: '02:00', workingDays: ['Thu'] }).value;
    assert.equal(isOpenNow(b, at('2026-12-18T01:00:00')), true);
    assert.equal(isOpenNow(b, at('2026-12-17T01:00:00')), false);
  },
  'the prompt says whether the business is open': () => {
    const b = validateBusiness(input).value;
    assert.match(businessContext(b, at('2026-12-17T11:00:00')), /is OPEN/);
    assert.match(businessContext(b, at('2026-12-17T23:00:00')), /is CLOSED/);
    assert.equal(businessContext(null), '');
    assert.match(buildBusinessSystemPrompt({ assistant: 'Sheuli', business: b }), /customer assistant of Rina Boutique/);
  }
});
