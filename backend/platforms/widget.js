import { registerPlatform } from './registry.js';
import { getWidgetConfig } from '../db.js';
import logger from '../logger.js';

registerPlatform({
  platform: 'widget',

  isConnected() {
    const cfg = getWidgetConfig();
    return Boolean(cfg?.enabled);
  },

  isPaused() {
    return false;
  },

  refuses() {
    return null;
  },

  async startTyping() {
    return Object.assign(() => {}, { resume: async () => {} });
  },

  async react() {},

  async sendReply(job, text) {
    if (typeof job.widgetReply === 'function') {
      job.widgetReply(text);
    } else {
      logger.debug({ chatId: job.chatId }, 'Widget reply has no callback — message logged only');
    }
  },

  async sendVoice(job, _audio) {
    if (typeof job.widgetReply === 'function') {
      job.widgetReply('[Voice message]');
    }
  },

  async sendAsOwner(contactId, text) {
    logger.debug({ contactId }, 'Widget sendAsOwner — no live push yet');
  },

  contactIds(contactId) {
    return [contactId];
  },

  async notifyOwner() {
    throw new Error('Widget cannot notify the owner directly');
  }
});
