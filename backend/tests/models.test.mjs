// Model allow-list and billing. Runs the real settings route, AI calls and
// credit charging as a per-user bot process would, against throwaway databases
// and a local stand-in for the OpenAI API (nothing leaves this machine).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

// Every call reports one million tokens each way, so a charge in USD is simply
// the model's input price plus its output price.
const USAGE = { prompt_tokens: 1_000_000, completion_tokens: 1_000_000 };
const calledModels = [];

const fakeOpenAi = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (chunk) => (raw += chunk));
  req.on('end', () => {
    calledModels.push(JSON.parse(raw).model);
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }], usage: USAGE }));
  });
});
const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
await listen(fakeOpenAi);

// Set before importing the app: config.js reads these once, and dotenv never
// overrides a variable that already exists.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-helper-models-'));
Object.assign(process.env, {
  STORAGE_DIR: tmp,
  TENANT_MODE: '1',
  TENANT_ID: '1',
  MASTER_DB_PATH: path.join(tmp, 'master.db'),
  OPENAI_API_KEY: 'test-key',
  OPENAI_BASE_URL: `http://127.0.0.1:${fakeOpenAi.address().port}/v1`,
  NODE_ENV: 'test',
  LOG_LEVEL: 'silent'
});

const { default: express } = await import('express');
const { openMasterDb, createUser, getUserById, getUsage, closeMasterDb } = await import('../master.js');
openMasterDb(process.env.MASTER_DB_PATH);
createUser({ email: 'user@example.com', password: 'test-password', credit: 1000 });

const { MODEL_PRICES, computeCost, resolveModel } = await import('../models.js');
const { getAllSettings, setSetting, upsertContact, logMessage, closeDb } = await import('../db.js');
const { generateReply, describeImage } = await import('../ai.js');
const { recordApiCost, getTodayCost } = await import('../costGuard.js');
const { buildDailySummaryText } = await import('../summary.js');
const { default: settingsRouter } = await import('../routes/settings.js');

const app = express();
app.use(express.json());
app.use('/api/settings', settingsRouter);
const api = http.createServer(app);
await listen(api);

async function putSettings(body) {
  const res = await fetch(`http://127.0.0.1:${api.address().port}/api/settings`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  return { status: res.status, body: await res.json() };
}

const used = () => getUserById(1).used_usd;

// Runs `action` and returns what it took from the user's credit.
async function charged(action) {
  const before = used();
  await action();
  return used() - before;
}

const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);

const reply = async () => {
  const result = await generateReply({ contactId: 'c1@c.us', incomingBody: 'hello' });
  assert.equal(result.fallback, false);
  await recordApiCost(result.model, result.promptTokens, result.completionTokens);
};

// OpenAI standard-tier list prices (input + output, USD per million tokens),
// written out separately so a typo in models.js is caught.
const EXPECTED = { 'gpt-4o-mini': 0.15 + 0.6, 'gpt-4.1-mini': 0.4 + 1.6, 'gpt-4o': 2.5 + 10 };

const cases = {
  'exactly the three offered models are priced': () =>
    assert.deepEqual(Object.keys(MODEL_PRICES).sort(), Object.keys(EXPECTED).sort()),

  'the Settings page offers only allowed models': () => {
    const page = fs.readFileSync(new URL('../../frontend/src/pages/Settings.jsx', import.meta.url), 'utf8');
    const list = page.match(/const MODEL_OPTIONS = \[([\s\S]*?)\];/)[1];
    const offered = [...list.matchAll(/value: '([^']+)'/g)].map((m) => m[1]);
    assert.deepEqual(offered.sort(), Object.keys(MODEL_PRICES).sort());
  },

  'input and output tokens are priced separately': () => {
    close(computeCost('gpt-4o', 1_000_000, 0), 2.5);
    close(computeCost('gpt-4o', 0, 1_000_000), 10);
  },

  'input served from the prompt cache is charged at the cached rate': () => {
    close(computeCost('gpt-4o-mini', 1_000_000, 0, 400_000), 0.6 * 0.15 + 0.4 * 0.075);
    close(computeCost('gpt-4o', 1_000_000, 0, 1_000_000), 1.25);
    close(computeCost('gpt-4o-mini', 100, 0, 5_000), (100 / 1_000_000) * 0.075);
  },

  'an unpriced model is never charged at a guessed rate': () =>
    assert.throws(() => computeCost('o1-pro', 10, 10), /No price/),

  'names that are not on the list resolve to the default': () => {
    for (const bad of ['o1-pro', '', null, undefined, 'toString', '__proto__', ['gpt-4o'], 'GPT-4O']) {
      assert.equal(resolveModel(bad), 'gpt-4o-mini', String(bad));
    }
  },

  'the API saves each allowed model': async () => {
    for (const model of Object.keys(EXPECTED)) {
      const res = await putSettings({ model });
      assert.equal(res.status, 200, model);
      assert.equal(res.body.model, model);
    }
  },

  'the API rejects other models and saves nothing from that request': async () => {
    await putSettings({ model: 'gpt-4o-mini', assistantName: 'Before' });
    for (const model of ['o1-pro', 'gpt-4o-2024-05-13', '', null, 5, ['gpt-4o'], 'toString']) {
      const res = await putSettings({ model, assistantName: 'After' });
      assert.equal(res.status, 400, JSON.stringify(model));
      assert.match(res.body.error, /model must be one of/);
    }
    assert.equal(getAllSettings().model, 'gpt-4o-mini');
    assert.equal(getAllSettings().assistantName, 'Before');
  },

  'each reply calls the chosen model and is charged its price': async () => {
    for (const [model, price] of Object.entries(EXPECTED)) {
      setSetting('model', model);
      close(await charged(reply), price);
      assert.equal(calledModels.at(-1), model);
    }
  },

  'a disallowed model already in the database is ignored': async () => {
    setSetting('model', 'o1-pro');
    assert.equal(getAllSettings().model, 'gpt-4o-mini');
    close(await charged(reply), EXPECTED['gpt-4o-mini']);
    assert.equal(calledModels.at(-1), 'gpt-4o-mini');
  },

  'image reading stays on gpt-4o-mini and is charged at its price': async () => {
    setSetting('model', 'gpt-4o');
    close(
      await charged(async () => {
        const seen = await describeImage({ mimetype: 'image/png', data: 'AA==' });
        await recordApiCost(seen.model, seen.promptTokens, seen.completionTokens, 'image');
      }),
      EXPECTED['gpt-4o-mini']
    );
    assert.equal(calledModels.at(-1), 'gpt-4o-mini');
  },

  'the daily summary stays on gpt-4o-mini and is charged at its price': async () => {
    setSetting('model', 'gpt-4o');
    upsertContact({ id: '8801700000000@c.us', name: 'Test', number: '8801700000000' });
    logMessage({ contactId: '8801700000000@c.us', direction: 'in', body: 'hello' });
    const before = calledModels.length;
    close(
      await charged(() =>
        buildDailySummaryText({ sinceIso: '2000-01-01 00:00:00', untilIso: '2999-01-01 00:00:00', now: new Date() })
      ),
      EXPECTED['gpt-4o-mini']
    );
    assert.deepEqual(calledModels.slice(before), ['gpt-4o-mini']);
  },

  "today's spend and the usage log match the credit taken": () => {
    close(getTodayCost(), used());
    close(getUsage(1).reduce((sum, row) => sum + row.cost, 0), used());
  }
};

let failed = 0;
for (const [name, run] of Object.entries(cases)) {
  try {
    await run();
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.log(`FAIL  ${name}: ${err.message}`);
  }
}

const total = Object.keys(cases).length;
console.log(`\n${total - failed}/${total} model and billing test cases passed.`);

api.close();
fakeOpenAi.close();
closeDb();
closeMasterDb();
try {
  fs.rmSync(tmp, { recursive: true, force: true });
} catch {
  // A log file can still be held open on Windows; the OS temp folder is cleaned later.
}
process.exit(failed ? 1 : 0);
