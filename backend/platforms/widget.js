// The website chat widget as a channel. Nothing is pushed to the visitor: every
// reply is logged, and the widget reads its own history.
import { registerPlatform } from './registry.js';
import { getWidgetConfig } from '../db.js';

const stop = Object.assign(async () => {}, { resume: async () => {} });

registerPlatform({
  platform: 'widget',
  sendsVoice: false,
  sendsDocuments: false,
  isConnected: () => Boolean(getWidgetConfig()?.enabled),
  isPaused: () => false,
  refuses: () => null,
  startTyping: async () => stop,
  react: async () => {},
  sendReply: async () => {},
  sendVoice: async () => {
    throw new Error('The widget sends text only');
  },
  sendAsOwner: async () => {},
  // The file is named in the logged message; the widget fetches it from there.
  sendMedia: async () => {},
  contactIds: async (contactId) => [contactId],
  notifyOwner: async () => {
    throw new Error('The widget cannot reach the owner');
  }
});
