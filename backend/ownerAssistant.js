// The owner talking to the assistant in plain words, in their own chat
// ("Message yourself" on WhatsApp, or the linked Telegram chat): "how many
// orders today?", "what is today's update?", "mark order 1001 shipped, tracking
// SF123", "turn replies off". Only the owner can reach this: customers never
// write to that chat. Facts and changes come from tools, never from the model's
// memory, so a number it says is a number the database gave it.
import logger from './logger.js';
import { openai, detectLanguageHint } from './ai.js';
import { getDb, getAllSettings, setSetting } from './db.js';
import { accountProfile } from './account.js';
import { hasCredit } from './credits.js';
import { isCostLimitReached, recordApiCost } from './costGuard.js';
import { cachedTokensOf } from './models.js';
import { getZonedDayBoundsUtc, toSqliteUtc, isAssistantActive } from './schedule.js';
import { ordersBetween, countOrders, listOrders, changeOrder, ORDER_STATUSES, getOrderSettings } from './orders.js';
import { notifyCustomer } from './orderNotify.js';
import { listHandoffs } from './handoff.js';
import { money } from './productSearch.js';
import { PLATFORM_LABELS } from './platforms/ids.js';
import config from './config.js';

const MAX_ROUNDS = 4;
const MAX_INPUT = 600;
const MAX_PER_MINUTE = 8;
const HISTORY_TURNS = 6;
const HISTORY_MINUTES = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

// ── Guards: this chat also holds the assistant's own notes ────────────────

const recent = [];
const recentReplies = [];

function rateLimited(now = Date.now()) {
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) return true;
  recent.push(now);
  return false;
}

const remember = (text) => {
  recentReplies.push(String(text).trim());
  if (recentReplies.length > 30) recentReplies.shift();
};

// The conversation so far, kept in memory for a short while per channel.
const histories = new Map();
function historyFor(platform, now = Date.now()) {
  const kept = histories.get(platform);
  if (!kept || now - kept.at > HISTORY_MINUTES * 60_000) return [];
  return kept.messages;
}
function saveHistory(platform, messages, now = Date.now()) {
  histories.set(platform, { at: now, messages: messages.slice(-HISTORY_TURNS * 2) });
}

// ── Periods ───────────────────────────────────────────────────────────────

export function periodRange(period, now = new Date(), timezone = config.timezone) {
  const today = getZonedDayBoundsUtc(now, timezone);
  const bounds = (from, to) => ({ from: toSqliteUtc(from), to: toSqliteUtc(to) });
  switch (period) {
    case 'yesterday': {
      const day = getZonedDayBoundsUtc(new Date(now.getTime() - DAY_MS), timezone);
      return bounds(day.startUtc, day.endUtc);
    }
    case 'week':
      return bounds(new Date(today.startUtc.getTime() - 6 * DAY_MS), today.endUtc);
    case 'month':
      return bounds(new Date(today.startUtc.getTime() - 29 * DAY_MS), today.endUtc);
    case 'all':
      return { from: null, to: null };
    default:
      return bounds(today.startUtc, today.endUtc);
  }
}

// ── Tools ─────────────────────────────────────────────────────────────────

const tool = (name, description, properties = {}, required = []) => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } }
});

const PERIODS = ['today', 'yesterday', 'week', 'month', 'all'];

export function ownerTools(isBusiness) {
  const tools = [
    tool('today_update', 'Today’s overview: orders, chats waiting for the owner, messages, and whether auto-reply is on. Use for "what is today’s update / status / report".'),
    tool('assistant_power', 'Turn automatic replies on or off.', { on: { type: 'boolean' } }, ['on'])
  ];
  if (isBusiness) {
    tools.push(
      tool(
        'orders_report',
        'Count and list orders for a period, with totals. Use for "how many orders today / this week", "pending orders", "sales".',
        {
          period: { type: 'string', enum: PERIODS },
          status: { type: 'string', enum: ORDER_STATUSES, description: 'Only orders in this status; leave out for all' }
        }
      ),
      tool(
        'update_order_status',
        'Change an order’s status and optionally its courier and tracking number. Only when the owner clearly asks. The customer is messaged only if the owner asks for that or has turned that on.',
        {
          order: { type: 'string', description: 'The order ID, for example 1001 or SH-1001' },
          status: { type: 'string', enum: ORDER_STATUSES },
          courier: { type: 'string' },
          tracking: { type: 'string', description: 'Tracking number' },
          tell_customer: { type: 'boolean', description: 'true if the owner asked to tell the customer, false if they said not to; leave out otherwise' }
        },
        ['order']
      )
    );
  }
  return tools;
}

const brief = (o) => ({
  order: o.number,
  customer: o.fields.find((f) => f.key === 'name')?.value || o.contactName || PLATFORM_LABELS[o.platform],
  channel: PLATFORM_LABELS[o.platform],
  status: o.status,
  total: o.total === null ? 'to be confirmed' : money(o.total),
  items: o.items.map((i) => `${i.name} × ${i.quantity}`).join(', ')
});

// What was sold: cancelled, returned and refunded orders are not sales.
const COUNTS_AS_SALE = (o) => !['cancelled', 'returned', 'refunded'].includes(o.status);

function ordersReport({ period = 'today', status = '' }, now) {
  const when = PERIODS.includes(period) ? period : 'today';
  const { from, to } = periodRange(when, now, getAllSettings().timezone);
  const all = ordersBetween(from, to, { status });
  const byStatus = {};
  for (const o of all) byStatus[o.status] = (byStatus[o.status] || 0) + 1;
  const sold = all.filter(COUNTS_AS_SALE);
  return {
    period: when,
    ...(status ? { statusFilter: status } : {}),
    orders: all.length,
    byStatus,
    salesTotal: money(sold.reduce((sum, o) => sum + (o.total || 0), 0)),
    ordersWithPriceToConfirm: sold.filter((o) => o.total === null).length,
    list: all.slice(0, 10).map(brief),
    ...(all.length > 10 ? { more: all.length - 10 } : {})
  };
}

function todayUpdate(now, isBusiness) {
  const settings = getAllSettings();
  const { startUtc, endUtc } = getZonedDayBoundsUtc(now, settings.timezone);
  const [from, to] = [toSqliteUtc(startUtc), toSqliteUtc(endUtc)];
  const messages = getDb()
    .prepare("SELECT direction, COUNT(*) AS n FROM messages WHERE created_at >= ? AND created_at < ? AND direction IN ('in','out') AND status IN ('received','replied','owner') GROUP BY direction")
    .all(from, to);
  const count = (direction) => messages.find((m) => m.direction === direction)?.n || 0;
  const waiting = listHandoffs().filter((h) => h.needsOwnerAt);
  const update = {
    autoReply: isAssistantActive(settings, now) ? 'on' : 'off',
    messagesReceivedToday: count('in'),
    repliesSentToday: count('out'),
    chatsWaitingForOwner: waiting.length,
    waiting: waiting.slice(0, 5).map((h) => ({ name: h.name || h.number, needs: h.needsOwnerNote }))
  };
  if (!isBusiness) return update;
  const today = ordersReport({ period: 'today' }, now);
  const counts = countOrders();
  return {
    ...update,
    ordersToday: today.orders,
    ordersTodayByStatus: today.byStatus,
    salesToday: today.salesTotal,
    newOrdersWaitingForConfirmation: counts.new,
    readyToShip: counts.confirmed + counts.processing,
    returnRequestsOpen: counts.return_requested
  };
}

function findOrder(reference) {
  const wanted = String(reference ?? '').replace(/^#/, '').trim().toLowerCase();
  if (!wanted) return { error: 'Which order? Ask for the order ID.' };
  const orders = listOrders({ limit: 500 });
  const exact = orders.filter((o) => o.number.toLowerCase() === wanted);
  const found = exact.length ? exact : orders.filter((o) => o.number.toLowerCase().endsWith(wanted));
  if (!found.length) return { error: `No order ${reference}.` };
  if (found.length > 1) return { error: `More than one order matches ${reference}: ${found.slice(0, 5).map((o) => o.number).join(', ')}. Ask which.` };
  return { order: found[0] };
}

async function updateOrderStatus(args) {
  const { order, error } = findOrder(args.order);
  if (error) return { ok: false, error };
  if (args.status !== undefined && !ORDER_STATUSES.includes(args.status)) return { ok: false, error: 'Unknown status.' };
  if (args.status === undefined && args.courier === undefined && args.tracking === undefined && args.tell_customer !== true) {
    return { ok: false, error: 'Nothing to change. Ask which status, courier or tracking number.' };
  }
  const changes = { status: args.status, courier: args.courier, tracking: args.tracking };
  const nothingToSave = Object.values(changes).every((v) => v === undefined);
  const changed = nothingToSave ? { order, notifiable: false } : changeOrder(order.id, changes);
  const tell = args.tell_customer === undefined ? getOrderSettings().notifyCustomer : args.tell_customer;
  // Asking to tell the customer sends the current status even if nothing changed.
  const customer = tell && (changed.notifiable || args.tell_customer === true) ? await notifyCustomer(order.id) : { state: 'off' };
  return {
    ok: true,
    order: changed.order.number,
    status: changed.order.status,
    courier: changed.order.courier || undefined,
    tracking: changed.order.tracking || undefined,
    customerMessage: customer.state === 'off' ? 'not sent (owner can ask to tell the customer)' : customer.state === 'sent' ? 'sent' : `not sent (${customer.reason})`
  };
}

async function runTool(name, args, { io, now }) {
  const isBusiness = accountProfile().accountType === 'business';
  if (name === 'today_update') return todayUpdate(now, isBusiness);
  if (name === 'orders_report' && isBusiness) return ordersReport(args, now);
  if (name === 'update_order_status' && isBusiness) return updateOrderStatus(args);
  if (name === 'assistant_power') {
    const settings = getAllSettings();
    if (settings.mode === 'schedule') {
      return { ok: false, error: `Replies follow the schedule (${settings.scheduleStart}–${settings.scheduleEnd}). Switch to manual mode in the dashboard to turn them on or off by hand.` };
    }
    setSetting('autoReplyEnabled', Boolean(args.on));
    io?.emit('settings:updated', getAllSettings());
    return { ok: true, autoReply: args.on ? 'on' : 'off' };
  }
  return { ok: false, error: 'Unknown action' };
}

// ── The chat ──────────────────────────────────────────────────────────────

const LANGUAGE = {
  bangla: 'Bangla script',
  banglish: 'Banglish (Bangla in English letters)',
  english: 'English'
};

function systemPrompt(isBusiness, now) {
  const settings = getAllSettings();
  const business = accountProfile().business?.name;
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: settings.timezone, dateStyle: 'full', timeStyle: 'short' }).format(now);
  return [
    `You are ${settings.assistantName}, the private assistant of ${business || 'the account owner'}. You are talking to the OWNER in their own chat, not to a customer.`,
    'Answer in a few short lines, plain text suitable for WhatsApp (use *bold* sparingly, no tables, no markdown headings).',
    'Reply in the language and script the owner wrote in.',
    'Every number, count, total, order and status must come from a tool result. Never guess or invent one. If a tool did not give it, say you do not have it.',
    isBusiness
      ? 'You can: give today’s update, count and list orders for a period, change an order’s status with courier and tracking number (and tell the customer if asked), and turn auto-reply on or off.'
      : 'You can: give today’s update and turn auto-reply on or off.',
    'Only change something when the owner clearly asked. If the order or the status is unclear, ask one short question first.',
    'After a change, say exactly what changed and whether the customer was messaged.',
    'If asked for something you cannot do, say so briefly and mention what you can. The owner can also type /summary for the daily summary, /remind for a reminder, /on and /off.',
    `Now: ${clock} (${settings.timezone}).`
  ].join('\n');
}

const fallbackText = (language, kind) => {
  const texts = {
    credit: {
      bangla: 'Credit শেষ, তাই এখন উত্তর দিতে পারছি না।',
      banglish: 'Credit shesh, tai ekhon uttor dite parchi na.',
      english: 'You are out of credit, so I cannot answer right now.'
    },
    limit: {
      bangla: 'আজকের খরচের সীমা শেষ, তাই এখন উত্তর দিতে পারছি না।',
      banglish: 'Ajker kharoch er sima shesh, tai ekhon uttor dite parchi na.',
      english: 'Today’s spending limit is reached, so I cannot answer right now.'
    },
    error: {
      bangla: 'একটু সমস্যা হয়েছে, আবার চেষ্টা করো।',
      banglish: 'Ektu somossa hoyeche, abar chesta koro.',
      english: 'Something went wrong. Please try again.'
    }
  };
  return texts[kind][language] || texts[kind].english;
};

// Resolves to true when the message was answered (or dropped on purpose).
export async function runOwnerAssistant(text, { reply, io = null, platform = 'whatsapp', now = new Date() }) {
  const body = String(text || '').trim();
  if (!body || body.length > MAX_INPUT) return false;
  if (getAllSettings().ownerChatEnabled === false) return false;
  // The assistant's own earlier answer arriving back is never a question.
  if (recentReplies.includes(body)) return true;
  if (rateLimited()) {
    logger.warn('Owner chat is being asked too often; ignoring a message');
    return true;
  }

  const language = detectLanguageHint(body);
  if (!hasCredit()) {
    await reply(fallbackText(language, 'credit'));
    return true;
  }
  if (isCostLimitReached()) {
    await reply(fallbackText(language, 'limit'));
    return true;
  }

  const isBusiness = accountProfile().accountType === 'business';
  const { model } = getAllSettings();
  const history = historyFor(platform);
  const messages = [
    { role: 'system', content: systemPrompt(isBusiness, now) },
    ...history,
    { role: 'user', content: body }
  ];
  const usage = { promptTokens: 0, cachedTokens: 0, completionTokens: 0 };
  try {
    let answer = '';
    for (let round = 1; round <= MAX_ROUNDS && !answer; round += 1) {
      const completion = await openai.chat.completions.create({
        model,
        messages,
        max_tokens: 400,
        temperature: 0.3,
        tools: ownerTools(isBusiness),
        tool_choice: round === MAX_ROUNDS ? 'none' : 'auto'
      });
      usage.promptTokens += completion.usage?.prompt_tokens || 0;
      usage.cachedTokens += cachedTokensOf(completion.usage);
      usage.completionTokens += completion.usage?.completion_tokens || 0;
      const message = completion.choices?.[0]?.message;
      if (!message?.tool_calls?.length) {
        answer = message?.content?.trim() || '';
        break;
      }
      messages.push({ role: 'assistant', content: message.content || null, tool_calls: message.tool_calls });
      for (const call of message.tool_calls) {
        let result;
        try {
          result = await runTool(call.function?.name, JSON.parse(call.function?.arguments || '{}'), { io, now });
        } catch (err) {
          logger.warn({ err: err?.message || err, tool: call.function?.name }, 'Owner chat action failed');
          result = { ok: false, error: 'That did not work.' };
        }
        messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
      }
    }
    if (!answer) throw new Error('Empty answer');
    remember(answer);
    await reply(answer);
    saveHistory(platform, [...history, { role: 'user', content: body }, { role: 'assistant', content: answer }]);
  } catch (err) {
    logger.error({ err: err?.message || err }, 'Owner chat failed');
    const failure = fallbackText(language, 'error');
    remember(failure);
    try {
      await reply(failure);
    } catch {
      // Best effort only.
    }
  } finally {
    // Charged for what was used, even if the answer failed half way.
    if (usage.promptTokens || usage.completionTokens) {
      recordApiCost(model, usage.promptTokens, usage.completionTokens, 'chat', usage.cachedTokens).catch(() => {});
    }
  }
  return true;
}

// For tests: forget the rate limit, the conversation and the replies seen.
export function resetOwnerChatState() {
  recent.length = 0;
  recentReplies.length = 0;
  histories.clear();
}
