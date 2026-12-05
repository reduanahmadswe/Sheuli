// Which app a chat came from: WhatsApp, Messenger, Instagram or Telegram.
// A small brand mark on the avatar, plus a filter chip, so mixed inboxes are
// easy to scan. Brand colours are darkened enough for a white glyph.
import { SiWhatsapp, SiMessenger, SiInstagram, SiTelegram } from 'react-icons/si';
import { LuGlobe } from 'react-icons/lu';
import { channelName } from '../lib/formatContact.js';

export const CHANNELS = {
  WhatsApp: { icon: SiWhatsapp, bg: 'bg-[#128C7E]', text: 'text-[#0E7A6D] dark:text-[#4ADE80]' },
  Messenger: { icon: SiMessenger, bg: 'bg-[#0866FF]', text: 'text-[#0757D6] dark:text-[#6EA8FF]' },
  Instagram: { icon: SiInstagram, bg: 'bg-[#C13584]', text: 'text-[#A62D72] dark:text-[#F28AC0]' },
  Telegram: { icon: SiTelegram, bg: 'bg-[#1C82B8]', text: 'text-[#17709F] dark:text-[#6CC4F0]' },
  Website: { icon: LuGlobe, bg: 'bg-[#6366f1]', text: 'text-[#5558d9] dark:text-[#a5b4fc]' }
};
export const CHANNEL_ORDER = ['WhatsApp', 'Messenger', 'Instagram', 'Telegram', 'Website'];

// The round brand mark. `size` is the badge's own size in px.
export function ChannelMark({ channel, size = 18, className = '' }) {
  const c = CHANNELS[channel] || CHANNELS.WhatsApp;
  const Icon = c.icon;
  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center rounded-full text-white ${c.bg} ${className}`}
      style={{ width: size, height: size }}
      title={channel}
      aria-hidden="true"
    >
      <Icon style={{ width: size * 0.58, height: size * 0.58 }} />
    </span>
  );
}

// An avatar (initials) with the channel mark at its lower right corner.
export function ChannelAvatar({ contactId, label, size = 44 }) {
  const channel = channelName(contactId);
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      <span
        className="flex h-full w-full items-center justify-center rounded-full bg-soft font-semibold text-accent-strong ring-1 ring-line"
        style={{ fontSize: size >= 40 ? 14 : 12 }}
      >
        {label}
      </span>
      <ChannelMark channel={channel} size={Math.round(size * 0.42)} className="absolute -bottom-0.5 -right-0.5 ring-2 ring-card" />
      <span className="sr-only">{channel}</span>
    </span>
  );
}
