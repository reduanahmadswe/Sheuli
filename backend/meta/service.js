// Messenger and Instagram inside one user's bot. The gateway owns the webhook
// and the login (../gateway.js → ./gatewayRoutes.js); it hands this bot the
// events for its pages. Page tokens live encrypted in the master database.
import config from '../config.js';
import logger from '../logger.js';
import { decryptSecret } from '../secrets.js';
import { openMasterDb, listMetaPages, getMetaPage, getMetaPageByInstagram } from '../master.js';
import { registerPlatform } from '../platforms/registry.js';
import { metaContactId, parseMetaContactId } from '../platforms/ids.js';
import { receiveMessage, logSkip } from '../pipeline.js';
import { getContact, hasProcessedMessage, markMessageProcessed } from '../db.js';
import { createGraph, describeMetaMessage } from './graph.js';
import { handleComment } from './comments.js';

// Older events were queued by Meta while the server was down; a reply now would be odd.
const STALE_MS = 10 * 60 * 1000;

const enabled = Boolean(config.tenantMode && config.tenantId && config.masterDbPath);
if (enabled) openMasterDb(config.masterDbPath);
const me = () => Number(config.tenantId);

let graph = createGraph();
export function setMetaGraph(next) {
  graph = next;
}

// Only this user's own pages, never another tenant's.
function pageFor(platform, accountId) {
  if (!enabled) return null;
  const row = platform === 'instagram' ? getMetaPageByInstagram(accountId) : getMetaPage(accountId);
  if (!row || Number(row.user_id) !== me()) return null;
  const token = decryptSecret(row.page_token);
  return token ? { ...row, token } : null;
}

function connectedTo(platform) {
  if (!enabled) return false;
  return listMetaPages(me()).some((p) => (platform === 'instagram' ? Boolean(p.ig_id) : true));
}

export function metaStatus() {
  if (!enabled) return { pages: [] };
  return {
    pages: listMetaPages(me()).map((p) => ({
      id: p.page_id,
      name: p.page_name,
      instagram: p.ig_id ? { id: p.ig_id, username: p.ig_username } : null,
      connectedAt: p.connected_at
    }))
  };
}

// Messages of one person are handled in order; other people do not wait.
const chains = new Map();
export const metaSettled = () => Promise.allSettled([...chains.values()]);

export function receiveMetaEvents(events = []) {
  let accepted = 0;
  for (const event of events) {
    const page = pageFor(event.platform, event.accountId);
    if (!page) continue;
    accepted += 1;
    const key = `${event.type || 'message'}:${event.platform}:${event.accountId}:${event.senderId}`;
    const next = (chains.get(key) || Promise.resolve())
      .then(() => (event.type === 'comment' ? handleComment(event, page, graph) : handleEvent(event, page)))
      .catch((err) => logger.error({ err: err?.message || String(err), platform: event.platform }, 'Could not handle a Meta message'))
      .finally(() => {
        if (chains.get(key) === next) chains.delete(key);
      });
    chains.set(key, next);
  }
  return accepted;
}

async function handleEvent(event, page) {
  logger.info({ platform: event.platform, echo: event.echo, hasText: Boolean(event.text), attachments: event.attachments?.length || 0 }, 'Meta message received');
  // Our own replies (and the owner's, from Meta's inbox) come back as echoes.
  if (event.echo || event.deleted) return;
  // A message from the page itself (Instagram can send these).
  if (event.senderId === event.accountId || event.senderId === page.page_id) return;
  if (event.mid) {
    if (hasProcessedMessage(event.mid)) return;
    markMessageProcessed(event.mid);
  }
  const chatId = metaContactId(event.platform, event.accountId, event.senderId);
  const known = getContact(chatId);
  const contactName = known?.name || (await graph.profileName(event.senderId, page.token, event.platform));

  if (Date.now() - event.timestamp > STALE_MS) {
    logSkip(chatId, 'skipped-offline-history', contactName || chatId);
    return;
  }
  const described = describeMetaMessage(event);
  if (!described) return;
  // Show "Seen" on the customer's side, like WhatsApp's blue ticks.
  graph.senderAction(page.page_id, page.token, event.senderId, 'mark_seen').catch((err) =>
    logger.debug({ err: err?.message }, 'Could not mark a Meta message as seen')
  );

  const { file } = described;
  await receiveMessage({
    chatId,
    contactName,
    contactNumber: event.platform === 'instagram' ? 'Instagram' : 'Messenger',
    content: described.content,
    kind: described.kind,
    caption: described.caption,
    durationSec: described.durationSec,
    loadMedia: async () => (file?.url ? graph.download(file.url, file.maxBytes) : null),
    extra: { metaMessageId: event.mid }
  });
}

// ── Messenger's and Instagram's side of the shared reply pipeline ────────

function target(contactId) {
  const parsed = parseMetaContactId(contactId);
  if (!parsed) throw new Error('Not a Messenger or Instagram contact');
  const page = pageFor(parsed.platform, parsed.accountId);
  if (!page) throw new Error(`This ${parsed.platform === 'instagram' ? 'Instagram account' : 'Facebook Page'} is no longer connected`);
  return { page, recipient: parsed.senderId };
}

const send = (contactId, text) => {
  const { page, recipient } = target(contactId);
  return graph.sendText(page.page_id, page.token, recipient, text);
};

function adapterFor(platform) {
  return {
    platform,
    isConnected: () => connectedTo(platform),
    isPaused: () => false,
    refuses: () => null,
    async startTyping(contactId) {
      const show = async () => {
        try {
          const { page, recipient } = target(contactId);
          await graph.senderAction(page.page_id, page.token, recipient, 'typing_on');
        } catch (err) {
          logger.debug({ err: err.message }, 'Could not show typing');
        }
      };
      await show();
      const refresh = setInterval(show, 15000);
      refresh.unref?.();
      const stop = async () => clearInterval(refresh);
      stop.resume = show;
      return stop;
    },
    react: async () => {}, // Pages cannot react to a message through the API
    sendReply: ({ chatId }, text) => send(chatId, text),
    // Voice replies are not sent here; the pipeline answers in text instead.
    sendsVoice: false,
    sendVoice: async () => {
      throw new Error(`${platform} voice replies are not supported`);
    },
    sendAsOwner: send,
    sendsMedia: platform === 'messenger',
    async sendMedia({ chatId }, media) {
      const { page, recipient } = target(chatId);
      await graph.sendAttachment(page.page_id, page.token, recipient, media);
      if (media.caption) await send(chatId, media.caption);
    },
    contactIds: async (contactId) => [contactId],
    notifyOwner: async () => {
      throw new Error(`${platform} has no owner chat`);
    }
  };
}

registerPlatform(adapterFor('messenger'));
registerPlatform(adapterFor('instagram'));
