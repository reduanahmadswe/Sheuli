// A stand-in for the Telegram Bot API: records every call, serves queued
// updates to long polling, and can be told to fail. No network.
const json = (status, body) => new Response(JSON.stringify(body), { status });

export function createFakeTelegram({ token, botId = 111, username = 'sheuli_test_bot' } = {}) {
  const fake = {
    token,
    calls: [],
    queue: [],
    files: new Map(), // file id -> Buffer
    failures: new Map(), // method -> { code, description } or 'network'
    nextUpdate: 1,
    nextMessage: 1,
    waiting: null,

    sent: (method = 'sendMessage') => fake.calls.filter((c) => c.method === method),
    reset() {
      fake.calls.length = 0;
      fake.failures.clear();
    },
    push(message) {
      const update = {
        update_id: fake.nextUpdate++,
        message: {
          message_id: fake.nextMessage++,
          date: Math.floor(Date.now() / 1000),
          chat: { id: message.from?.id ?? 500, type: 'private' },
          from: { id: 500, first_name: 'Rafi', username: 'rafi' },
          ...message
        }
      };
      fake.queue.push(update);
      fake.waiting?.();
      return update;
    },

    async fetch(url, options = {}) {
      const { pathname } = new URL(url);
      if (pathname.startsWith('/file/')) {
        const id = pathname.split('/').pop();
        return new Response(fake.files.get(id) || null, { status: fake.files.has(id) ? 200 : 404 });
      }
      const [, bot, method] = pathname.split('/');
      const params = options.body instanceof FormData ? Object.fromEntries(options.body) : JSON.parse(options.body || '{}');
      fake.calls.push({ method, params });
      if (bot !== `bot${fake.token}`) return json(401, { ok: false, error_code: 401, description: 'Unauthorized' });
      const failure = fake.failures.get(method);
      if (failure === 'network') throw new TypeError(`fetch failed for ${url}`);
      if (failure) return json(failure.code, { ok: false, error_code: failure.code, description: failure.description });

      if (method === 'getUpdates') {
        const ready = () => fake.queue.filter((u) => u.update_id >= params.offset);
        if (!ready().length) {
          await new Promise((resolve, reject) => {
            const timer = setTimeout(resolve, 20);
            fake.waiting = () => { clearTimeout(timer); resolve(); };
            options.signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('aborted')); }, { once: true });
          });
        }
        return json(200, { ok: true, result: ready() });
      }
      if (method === 'getMe') return json(200, { ok: true, result: { id: botId, is_bot: true, first_name: 'Test Bot', username } });
      if (method === 'getFile') {
        return json(200, { ok: true, result: { file_path: `media/${params.file_id}`, file_size: fake.files.get(params.file_id)?.length } });
      }
      return json(200, { ok: true, result: method.startsWith('send') ? { message_id: fake.nextMessage++ } : true });
    }
  };
  return fake;
}
