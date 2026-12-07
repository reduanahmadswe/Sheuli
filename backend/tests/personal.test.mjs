import assert from 'node:assert/strict';
import {
  cleanStyleSamples,
  styleContext,
  contactContext,
  timeContext,
  unreadableContext,
  quietReaction,
  splitReply,
  parseFacts,
  matchCustomRule
} from '../personal.js';
import { buildSystemPrompt, buildFallback } from '../prompt.js';

const emoji = (body) => quietReaction(body)?.emoji ?? null;

const cases = {
  'closing words get a fitting reaction': () => {
    for (const body of ['ok', 'Ok.', 'accha bhai', 'ঠিক আছে', 'হুম', 'ok 👍', 'thik ache then']) assert.equal(emoji(body), '👍', body);
    for (const body of ['thanks', 'Thank you so much!', 'ধন্যবাদ ভাই', 'ok thanks']) assert.equal(emoji(body), '❤️', body);
    for (const body of ['bye', 'Allah hafez', 'আচ্ছা, আল্লাহ হাফেজ', 'good night']) assert.equal(emoji(body), '👋', body);
  },

  'anything that needs an answer is not closing': () => {
    for (const body of ['ok?', 'ok kal ashbo', 'thanks, ar taka ta?', 'na', 'yes', 'hello', 'bhai', '😢', 'ok 😡', '[Image]', '']) {
      assert.equal(quietReaction(body), null, body);
    }
  },

  'every line of a burst must be closing': () => {
    assert.equal(emoji('ok\nthanks'), '❤️');
    assert.equal(quietReaction('ok\nkokhon ashbe'), null);
  },

  'stickers and friendly emoji need no earlier reply, words do': () => {
    assert.equal(quietReaction('[Sticker]').needsEarlierReply, false);
    assert.equal(quietReaction('😂😂').needsEarlierReply, false);
    assert.equal(quietReaction('ok').needsEarlierReply, true);
  },

  'a short reply stays one message': () => assert.deepEqual(splitReply('Hi. I am fine.'), ['Hi. I am fine.']),

  'a long reply splits at a sentence near the middle': () => {
    const first = 'Walaikum assalam bhai, Rahim ekhon class e ache ar phone ta silent kore rekheche. 😊';
    const second = 'Class shesh hole apnake nije call dibe, joruri hole amake ekhane likhe rakhte paren.';
    assert.deepEqual(splitReply(`${first} ${second}`), [first, second]);
  },

  'Bangla sentences split on the dari': () => {
    const first = 'ওয়ালাইকুম আসসালাম ভাই, রহিম এখন ক্লাসে আছে আর ফোনটা সাইলেন্ট করে রেখেছে।';
    const second = 'ক্লাস শেষ হলে আপনাকে নিজে কল দেবে, জরুরি হলে এখানে লিখে রাখতে পারেন।';
    assert.deepEqual(splitReply(`${first} ${second}`), [first, second]);
  },

  'numbers and text without a break are left whole': () => {
    const text = `${'a'.repeat(80)} 3.5 ${'b'.repeat(80)}`;
    assert.deepEqual(splitReply(text), [text]);
  },

  'style samples are cleaned and capped': () => {
    assert.equal(cleanStyleSamples('nope'), null);
    assert.deepEqual(cleanStyleSamples(['  ha   bhai ', '', null]), ['ha bhai']);
    assert.equal(cleanStyleSamples(Array(50).fill('x')).length, 20);
    assert.equal(styleContext([]), null);
    assert.match(styleContext(['ha bhai']), /- ha bhai/);
  },

  'contact details only appear when there are some': () => {
    assert.equal(contactContext({}), null);
    const text = contactContext({ relationship: 'family', note: 'say apni', facts: [{ fact: 'has exams', created_at: '2026-01-02 10:00:00' }] });
    assert.match(text, /family/);
    assert.match(text, /say apni/);
    assert.match(text, /has exams \(noted 2026-01-02\)/);
  },

  'the time is told in the owner’s timezone': () => {
    // 2026-01-02 17:30 UTC is Friday 11:30 PM in Dhaka.
    const text = timeContext(new Date('2026-01-02T17:30:00Z'), 'Asia/Dhaka', 'islam');
    assert.match(text, /Friday, 11:30/);
    assert.match(text, /Jumma Mubarak/);
    assert.doesNotMatch(timeContext(new Date('2026-01-02T17:30:00Z'), 'Asia/Dhaka', 'hindu'), /Jumma/);
  },

  'attachments that cannot be opened are flagged': () => {
    assert.match(unreadableContext('[Video] dekho', 'Rahim'), /Rahim will check/);
    assert.equal(unreadableContext('[Image: a cat]', 'Rahim'), null);
    assert.equal(unreadableContext('hello', 'Rahim'), null);
  },

  'only new, well-formed facts are kept': () => {
    assert.deepEqual(parseFacts('not json'), []);
    assert.deepEqual(parseFacts('{"facts": "x"}'), []);
    assert.deepEqual(parseFacts('{"facts": ["Has exams", 4, "has exams", "Lives in Sylhet"]}', ['Lives in sylhet']), ['Has exams']);
  },

  "an exact trigger gets the owner's answer, anything looser does not": () => {
    const rules = [{ trigger: 'Price koto?', reply: '500 taka' }, { trigger: 'ঠিকানা কী', reply: 'Mirpur 10' }, { trigger: 'x', reply: '' }];
    for (const body of ['price koto', 'PRICE KOTO?', ' price  koto ?? 🙂', 'price koto!']) assert.equal(matchCustomRule(body, rules), '500 taka', body);
    assert.equal(matchCustomRule('ঠিকানা কী?', rules), 'Mirpur 10');
    for (const body of ['price koto bhai', 'ar price koto?', 'price koto\nkal ashbo', 'x', '', null]) {
      assert.equal(matchCustomRule(body, rules), null, String(body));
    }
    assert.equal(matchCustomRule('price koto', null), null);
  },

  'personal replies prioritize the last 4–5 messages over a generic mode answer': () => {
    const text = buildSystemPrompt({ assistant: 'Sheuli', owner: 'Nayeem', profile: { religion: 'islam' } });
    assert.match(text, /previous 4–5 messages/);
    assert.match(text, /Answer that pending request directly/);
    assert.match(text, /Oke mail korte bole dibo/);
    assert.match(text, /Do not replace a useful contextual answer with a generic availability message/);
    assert.match(text, /Do not use robotic wording or canned empathy\/filler/);
  },

  'personal fallback is short, responsible and not signed like a bot': () => {
    assert.equal(buildFallback({ assistant: 'Sheuli', owner: 'Nayeem' }, 'banglish'), 'Sorry, Nayeem ekhon available nai. Free hole uni nijei reply diben.');
    assert.equal(buildFallback({ assistant: 'Sheuli', owner: 'Nayeem' }, 'english'), "Sorry, Nayeem isn't available right now. Nayeem will reply personally when free.");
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
console.log(`\n${total - failed}/${total} personal reply test cases passed.`);
if (failed) process.exit(1);
