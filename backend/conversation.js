// What makes replies feel like a person's: waiting for someone to finish,
// typing at a believable pace, and staying quiet while the owner is chatting.
// Dependency-free so it can be unit tested (see tests/conversation.test.mjs).

// Wait this long after the latest message before answering, so several short
// messages get one reply. Never wait longer than BURST_MAX_WAIT_MS in total.
export const BURST_QUIET_MS = { min: 6000, max: 10000 };
export const BURST_MAX_WAIT_MS = 30000;

export function burstDelayMs(random = Math.random) {
  return Math.round(BURST_QUIET_MS.min + random() * (BURST_QUIET_MS.max - BURST_QUIET_MS.min));
}

// How much longer to show "typing…" for a reply of this length, given the time
// already spent generating it.
export function typingDelayMs(text, elapsedMs = 0, random = Math.random) {
  const target = Math.min(12000, Math.max(2500, 1500 + String(text || '').length * 60));
  const jittered = target * (0.85 + random() * 0.3);
  return Math.round(Math.max(800, jittered - elapsedMs));
}

// `repliedAt` is SQLite's UTC "YYYY-MM-DD HH:MM:SS".
export function isOwnerActive(repliedAt, pauseMinutes, now = Date.now()) {
  if (!repliedAt || !(pauseMinutes > 0)) return false;
  const at = Date.parse(`${String(repliedAt).replace(' ', 'T')}Z`);
  return !Number.isNaN(at) && now - at < pauseMinutes * 60000;
}

// Collects items per key and hands them over together once the key has been
// quiet for a moment.
export function createBurstBuffer({ onFlush, delay = burstDelayMs, maxWait = BURST_MAX_WAIT_MS, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const bursts = new Map();

  function take(key) {
    const burst = bursts.get(key);
    if (!burst) return [];
    clearTimer(burst.timer);
    bursts.delete(key);
    return burst.items;
  }

  return {
    add(key, item) {
      const burst = bursts.get(key) || { items: [], startedAt: now(), timer: null };
      burst.items.push(item);
      clearTimer(burst.timer);
      const wait = Math.max(0, Math.min(delay(), burst.startedAt + maxWait - now()));
      burst.timer = setTimer(() => {
        const items = take(key);
        if (items.length) onFlush(key, items);
      }, wait);
      bursts.set(key, burst);
    },
    cancel: take,
    clear() {
      for (const key of [...bursts.keys()]) take(key);
    }
  };
}

// WhatsApp reports the assistant's own messages and the owner's typed ones the
// same way. Every message the assistant sends goes through track(), so anything
// else was written by the owner.
export function createSendTracker({ now = Date.now, keepMs = 10 * 60000 } = {}) {
  let sends = [];
  const inFlight = new Set();

  const prune = () => {
    sends = sends.filter((s) => now() - s.at < keepMs);
  };

  return {
    // `expected` describes the message in case the library returns no ID for it.
    async track({ body = '', voice = false }, send) {
      prune();
      const entry = { body, voice, at: now(), id: null };
      sends.push(entry);
      const run = (async () => {
        const sent = await send();
        entry.id = sent?.id?._serialized || null;
        return sent;
      })();
      inFlight.add(run);
      try {
        return await run;
      } catch (err) {
        sends = sends.filter((s) => s !== entry);
        throw err;
      } finally {
        inFlight.delete(run);
      }
    },

    async isOwnSend(message) {
      // The event can arrive before the send call has returned the ID.
      await Promise.allSettled([...inFlight]);
      prune();
      const id = message.id?._serialized;
      if (id && sends.some((s) => s.id === id)) return true;
      const index = sends.findIndex(
        (s) => !s.id && (s.voice ? message.type === 'ptt' || message.type === 'audio' : message.body === s.body)
      );
      if (index === -1) return false;
      sends.splice(index, 1);
      return true;
    }
  };
}

// True at most once per key in each window.
export function createThrottle(windowMs, now = Date.now) {
  const last = new Map();
  return (key) => {
    if (last.has(key) && now() - last.get(key) < windowMs) return false;
    last.set(key, now());
    return true;
  };
}
