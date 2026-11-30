// Stand-in for whatsapp-web.js: no browser, no network. Like the real library,
// every message sent through it is also reported on 'message_create'.
import { EventEmitter } from 'node:events';

export const sent = [];
export const reactions = [];
export let client = null;
let counter = 0;

const nowSec = () => Math.floor(Date.now() / 1000);
const nextId = () => `msg-${(counter += 1)}`;

class Client extends EventEmitter {
  constructor() {
    super();
    client = this;
    this.info = { wid: { _serialized: 'owner@c.us', user: 'owner' }, pushname: 'Rahim' };
    this.pupPage = { evaluate: async () => [] };
  }

  async initialize() {}
  async destroy() {}
  async sendPresenceAvailable() {}
  async sendPresenceUnavailable() {}
  async getContactLidAndPhone() {
    return [{}];
  }

  async sendMessage(to, content, options = {}) {
    const voice = Boolean(options.sendAudioAsVoice);
    const message = {
      id: { _serialized: nextId() },
      fromMe: true,
      to,
      type: voice ? 'ptt' : 'chat',
      body: typeof content === 'string' ? content : '',
      timestamp: nowSec()
    };
    sent.push({ to, content, options });
    // Reported before sendMessage returns, the harder case to tell apart.
    this.emit('message_create', message);
    await new Promise((resolve) => setImmediate(resolve));
    return message;
  }

  // What a contact sends to the owner.
  receive(from, body, type = 'chat') {
    this.emit('message', {
      id: { _serialized: nextId() },
      from,
      fromMe: false,
      type,
      body,
      hasMedia: false,
      timestamp: nowSec(),
      getChat: async () => ({}),
      getContact: async () => ({ pushname: 'Rafi' }),
      reply: (content) => this.sendMessage(from, content, { quotedMessageId: 'quoted' }),
      react: async (emoji) => reactions.push({ from, emoji })
    });
  }

  // What the owner types on their own phone.
  ownerTypes(to, body) {
    this.emit('message_create', {
      id: { _serialized: nextId() },
      fromMe: true,
      to,
      type: 'chat',
      body,
      timestamp: nowSec(),
      reply: (content) => this.sendMessage(to, content)
    });
  }
}

class LocalAuth {}

class MessageMedia {
  constructor(mimetype, data, filename) {
    Object.assign(this, { mimetype, data, filename });
  }
}

export default { Client, LocalAuth, MessageMedia };
