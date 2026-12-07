import { LuMic, LuArrowLeft, LuMessageCircleQuestion, LuHand, LuBot, LuMegaphone } from 'react-icons/lu';
import { useSearchParams } from 'react-router-dom';
import { useAssistantName } from '../lib/identity.js';
import { useEffect, useMemo, useRef, useState } from 'react';
import api from '../lib/api.js';
import getSocket from '../lib/socket.js';
import Logo from '../components/Logo.jsx';
import ContactDetails from '../components/ContactDetails.jsx';
import ReplyBox from '../components/ReplyBox.jsx';
import { getDisplayName, formatPhoneNumber, isTelegramId, channelName } from '../lib/formatContact.js';
import { ChannelAvatar, ChannelMark, CHANNELS, CHANNEL_ORDER } from '../components/ChannelBadge.jsx';
import { tr, dateLocale } from '../lib/i18n.js';

const STATUS_TAG = {
  skipped: tr('skipped'),
  rate_limited: tr('rate limited'),
  blacklisted: tr('skipped — blacklisted'),
  'skipped-owner-active': tr('you replied — assistant paused'),
  reacted: tr('reacted instead of replying'),
  'skipped-not-whitelisted': tr('skipped — not on your allowed list'),
  drafted: tr('draft written — waiting for you'),
  'skipped-taken-over': tr('you took this chat over — assistant quiet'),
  error: tr('error')
};

function initials(name = '') {
  const clean = name.trim();
  if (!clean) return '?';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function isGroupChat(chat) {
  return Boolean(chat?.isGroup) || String(chat?.contactId || '').endsWith('@g.us');
}

function formatTime(iso) {
  if (!iso) return '';
  try {
    const d = iso.includes('T') ? new Date(iso) : new Date(`${iso.replace(' ', 'T')}Z`);
    return d.toLocaleTimeString(dateLocale, { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function toDate(iso) {
  if (!iso) return new Date();
  return iso.includes('T') ? new Date(iso) : new Date(`${iso.replace(' ', 'T')}Z`);
}

function isSameDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function dayLabel(iso) {
  const d = toDate(iso);
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (isSameDay(d, now)) return 'Today';
  if (isSameDay(d, yesterday)) return 'Yesterday';
  return d.toLocaleDateString(dateLocale, {
    month: 'long',
    day: 'numeric',
    year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined
  });
}

function ChatListItem({ chat, active, onClick }) {
  const assistant = useAssistantName();
  const displayName = getDisplayName(chat.name, chat.number, chat.contactId);
  const preview = chat.lastMessageBody
    ? chat.lastMessageDirection === 'out'
      ? `${assistant}: ${chat.lastMessageBody}`
      : chat.lastMessageBody
    : chat.lastMessageStatus
      ? `— ${(STATUS_TAG[chat.lastMessageStatus] || chat.lastMessageStatus).replace('_', ' ')}`
      : tr('No messages yet');

  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-3 border-b border-line px-4 py-3 text-left transition-colors ${
        active ? 'bg-saffron/10' : 'hover:bg-soft'
      }`}
    >
      <ChannelAvatar contactId={chat.contactId} label={initials(displayName)} size={44} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <p className="flex min-w-0 items-center gap-1.5 truncate text-sm font-medium text-ink">
            <span className="truncate">{displayName}</span>
            {chat.needsOwnerAt && (
              <span className="shrink-0 rounded-full bg-sky-500/15 px-1.5 py-0.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300">{tr('Needs you')}</span>
            )}
            {Boolean(chat.aiPaused) && <LuHand className="h-3.5 w-3.5 shrink-0 text-muted" aria-label={tr('You took this chat over')} />}
          </p>
          <span className="shrink-0 text-[11px] text-muted">{formatTime(chat.lastMessageAt)}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-xs text-muted">
            {preview}
          </p>
          {chat.unreadCount > 0 && (
            <span className="flex h-5 min-w-[1.25rem] shrink-0 items-center justify-center rounded-full bg-accent px-1.5 text-[11px] font-semibold text-white">
              {chat.unreadCount}
            </span>
          )}
        </div>
      </div>
    </button>
  );
}

function MessageBubble({ msg, contactId }) {
  const isOut = msg.direction === 'out';

  // Older logs hold empty rows for WhatsApp system events — nothing to show.
  if (!isOut && !msg.body) return null;

  if (isOut && !msg.body) {
    const tag = STATUS_TAG[msg.status] || msg.status;
    return (
      <div className="flex justify-center">
        <span className="rounded-full bg-soft px-3 py-1 text-[11px] text-muted">{tag}</span>
      </div>
    );
  }

  const isVoiceMsg = msg.isVoice || (msg.body && msg.body.includes('[Voice Note'));
  const photo = contactId?.startsWith('web:') && /^[a-f0-9]{32}\.(jpg|png|webp)$/.test(msg.media || '')
    ? `/api/chats/${encodeURIComponent(contactId)}/photos/${msg.media}`
    : '';

  return (
    <div className={`flex ${isOut ? 'justify-end' : 'justify-start'}`}>
      <div className="flex max-w-[85%] flex-col gap-1 break-words sm:max-w-[75%]">
        <div
          className={`rounded-2xl px-4 py-2.5 text-sm shadow-sm ${
            isOut
              ? 'rounded-br-sm bg-accent font-medium text-white'
              : 'rounded-bl-sm border border-line bg-soft text-ink'
          }`}
        >
          {isVoiceMsg && (
            <div className="flex items-center gap-1.5 text-xs font-semibold mb-1 opacity-80">
              <LuMic aria-hidden="true" />
              <span>{tr('Voice Note')}</span>
            </div>
          )}
          {photo && <img src={photo} alt={tr('Photo')} className="mb-1 block h-auto w-56 max-w-full rounded-xl" />}
          {msg.body}
        </div>
        <span className={`px-1 text-[11px] text-muted ${isOut ? 'text-right' : 'text-left'}`}>
          {msg.status === 'owner' && tr('You · ')}
          {msg.status === 'broadcast' && (
            <span className="inline-flex items-center gap-1">
              <LuMegaphone className="h-3 w-3" aria-hidden="true" />
              {tr('Broadcast')} ·{' '}
            </span>
          )}
          {formatTime(msg.created_at || msg.createdAt)}
        </span>
      </div>
    </div>
  );
}

function DateSeparator({ label }) {
  return (
    <div className="flex justify-center py-2">
      <span className="rounded-full bg-soft px-3 py-1 text-[11px] text-muted">{label}</span>
    </div>
  );
}

export default function LiveMessages() {
  const assistant = useAssistantName();
  const [chats, setChats] = useState([]);
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [clearing, setClearing] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [drafts, setDrafts] = useState([]);
  const [params] = useSearchParams();
  const [needsOnly, setNeedsOnly] = useState(() => params.get('filter') === 'needs-you');
  const [channel, setChannel] = useState('all');
  const [chatType, setChatType] = useState('people');
  const bottomRef = useRef(null);
  const selectedIdRef = useRef(null);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  const loadChats = async () => {
    const { data } = await api.get('/chats');
    setChats(data);
  };

  useEffect(() => {
    const loadDrafts = () => api.get('/drafts').then(({ data }) => setDrafts(data)).catch(() => {});
    loadDrafts();
    const socket = getSocket();
    socket.on('drafts:updated', loadDrafts);
    return () => socket.off('drafts:updated', loadDrafts);
  }, []);

  useEffect(() => {
    loadChats();

    const socket = getSocket();
    const onMessage = (msg) => {
      setChats((prev) => {
        const idx = prev.findIndex((c) => c.contactId === msg.contactId);
        const existing = idx >= 0 ? prev[idx] : null;
        const isOpenChat = selectedIdRef.current === msg.contactId;
        // Skip/status placeholder events (rate_limited, blacklisted, etc.) always
        // log with an empty body — they must never overwrite the chat-list
        // preview, which should always show the last real message text.
        const hasRealBody = Boolean(msg.body);
        const bumped = {
          contactId: msg.contactId,
          name: (existing && existing.name) || msg.contactName,
          number: existing ? existing.number : msg.contactId.replace('@c.us', '').replace('@lid', ''),
          blacklisted: existing ? existing.blacklisted : 0,
          whitelisted: existing ? existing.whitelisted : 0,
          isGroup: existing?.isGroup ?? (msg.contactId.endsWith('@g.us') ? 1 : 0),
          groupEnabled: existing?.groupEnabled ?? 0,
          groupMentionOnly: existing?.groupMentionOnly ?? 1,
          needsOwnerAt: existing?.needsOwnerAt ?? null,
          needsOwnerNote: existing?.needsOwnerNote ?? '',
          aiPaused: existing?.aiPaused ?? 0,
          lastMessageBody: hasRealBody ? msg.body : (existing?.lastMessageBody ?? null),
          lastMessageDirection: hasRealBody ? msg.direction : (existing?.lastMessageDirection ?? null),
          lastMessageStatus: hasRealBody ? msg.status : (existing?.lastMessageStatus ?? null),
          lastMessageAt: hasRealBody ? msg.createdAt : (existing?.lastMessageAt ?? msg.createdAt),
          unreadCount:
            msg.direction === 'in' && !isOpenChat ? (existing ? (existing.unreadCount || 0) + 1 : 1) : existing ? existing.unreadCount : 0
        };
        const rest = idx >= 0 ? [...prev.slice(0, idx), ...prev.slice(idx + 1)] : prev;
        return [bumped, ...rest];
      });

      if (selectedIdRef.current === msg.contactId) {
        setMessages((prev) => [...prev, msg]);
        api.post(`/chats/${msg.contactId}/read`).catch(() => {});
      }
    };

    socket.on('message:new', onMessage);
    const onHandoff = () => loadChats().catch(() => {});
    socket.on('handoff:updated', onHandoff);
    return () => {
      socket.off('message:new', onMessage);
      socket.off('handoff:updated', onHandoff);
    };
  }, []);

  useEffect(() => {
    // Scroll only the message list; scrollIntoView would drag the whole page on phones.
    const list = bottomRef.current?.parentElement;
    list?.scrollTo({ top: list.scrollHeight, behavior: 'smooth' });
  }, [messages.length]);

  const openChat = async (contactId) => {
    setSelectedId(contactId);
    setChats((prev) => prev.map((c) => (c.contactId === contactId ? { ...c, unreadCount: 0 } : c)));
    const { data } = await api.get(`/chats/${contactId}/messages`, { params: { limit: 100 } });
    setMessages(data);
    api.post(`/chats/${contactId}/read`).catch(() => {});
  };

  const closeChat = () => setSelectedId(null);

  const selectedChat = chats.find((c) => c.contactId === selectedId);

  const switchChatType = (next) => {
    setChatType(next);
    setChannel('all');
    setNeedsOnly(false);
    if (selectedChat && isGroupChat(selectedChat) !== (next === 'groups')) {
      setSelectedId(null);
      setMessages([]);
    }
  };

  const toggleFlag = async (field) => {
    if (!selectedChat) return;
    const { data } = await api.patch(`/contacts/${selectedId}`, { [field]: !selectedChat[field] });
    setChats((prev) => prev.map((c) => (c.contactId === selectedId ? { ...c, ...data } : c)));
  };
  const toggleGroupMentionOnly = async () => {
    if (!selectedChat) return;
    const { data } = await api.patch(`/contacts/${selectedId}`, { groupMentionOnly: !selectedChat.groupMentionOnly });
    setChats((prev) => prev.map((c) => c.contactId === selectedId ? { ...c, groupMentionOnly: data.group_mention_only } : c));
  };

  // Take the chat over (the assistant stays quiet there) or hand it back.
  const toggleTakeover = async () => {
    if (!selectedChat) return;
    const on = !selectedChat.aiPaused;
    await api.post('/handoff/takeover', { contactId: selectedId, on });
    setChats((prev) => prev.map((c) => (c.contactId === selectedId ? { ...c, aiPaused: on ? 1 : 0, needsOwnerAt: on ? null : c.needsOwnerAt } : c)));
  };

  const resolveHandoff = async () => {
    await api.post('/handoff/resolve', { contactId: selectedId }).catch(() => {});
    setChats((prev) => prev.map((c) => (c.contactId === selectedId ? { ...c, needsOwnerAt: null, needsOwnerNote: '' } : c)));
  };

  const clearMemory = async () => {
    if (!selectedId) return;
    setClearing(true);
    try {
      await api.post(`/contacts/${selectedId}/clear-memory`);
      setMessages([]);
    } finally {
      setClearing(false);
    }
  };

  const scopedChats = useMemo(
    () => chats.filter((chat) => isGroupChat(chat) === (chatType === 'groups')),
    [chats, chatType]
  );
  const chatTypeCounts = useMemo(
    () => ({
      people: chats.filter((chat) => !isGroupChat(chat)).length,
      groups: chats.filter(isGroupChat).length
    }),
    [chats]
  );
  const filteredChats = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = needsOnly ? scopedChats.filter((c) => c.needsOwnerAt || c.aiPaused) : scopedChats;
    if (channel !== 'all') list = list.filter((c) => channelName(c.contactId) === channel);
    if (!q) return list;
    return list.filter(
      (c) => (c.name || '').toLowerCase().includes(q) || (c.number || '').toLowerCase().includes(q)
    );
  }, [scopedChats, search, needsOnly, channel]);
  // Channels that have chats, with counts, for the filter chips.
  const channelCounts = useMemo(() => {
    const counts = {};
    for (const c of scopedChats) counts[channelName(c.contactId)] = (counts[channelName(c.contactId)] || 0) + 1;
    return CHANNEL_ORDER.filter((name) => counts[name]).map((name) => [name, counts[name]]);
  }, [scopedChats]);
  const needsCount = scopedChats.filter((c) => c.needsOwnerAt).length;

  const groupedMessages = useMemo(() => {
    const groups = [];
    let lastLabel = null;
    for (const msg of messages) {
      const label = dayLabel(msg.created_at || msg.createdAt);
      if (label !== lastLabel) {
        groups.push({ type: 'separator', label, key: `sep-${groups.length}` });
        lastLabel = label;
      }
      groups.push({ type: 'message', msg, key: `msg-${msg.id || groups.length}` });
    }
    return groups;
  }, [messages]);

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="page-title">{tr('Live Messages')}</h1>
        <p className="page-lede">{tr('Conversations of {assistant}, one contact at a time.', { assistant })}</p>
      </div>

      {drafts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-muted">{tr('Waiting for approval:')}</span>
          {drafts.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => openChat(d.contact_id)}
              className="rounded-full border border-accent/50 bg-saffron/10 px-3 py-1 text-xs font-semibold text-accent-strong"
            >
              {d.contact_name || getDisplayName(null, null, d.contact_id)}
            </button>
          ))}
        </div>
      )}

      <div
        className={`flex min-h-[26rem] overflow-hidden rounded-2xl border border-line bg-card shadow-card ${
          drafts.length > 0 ? "h-[calc(100dvh-18rem)] md:h-[calc(100dvh-14rem)]" : "h-[calc(100dvh-15rem)] md:h-[calc(100dvh-10rem)]"
        }`}
      >
        {/* Chat list pane */}
        <div className={`${selectedId ? 'hidden md:flex' : 'flex'} w-full flex-col md:w-80 md:shrink-0 md:border-r md:border-line xl:w-96`}>
          <div className="border-b border-line p-3">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={tr('Search chats…')}
              type="search"
              aria-label={tr('Search chats')}
              className="w-full rounded-xl border border-line bg-soft px-3 py-2 text-sm text-ink outline-none ring-accent/50 focus:ring-2"
            />
            <div role="group" aria-label={tr('Chat type')} className="mt-2 grid grid-cols-2 rounded-xl bg-soft p-1">
              {[
                ['people', tr('People'), chatTypeCounts.people],
                ['groups', tr('Groups'), chatTypeCounts.groups]
              ].map(([type, label, count]) => (
                <button
                  key={type}
                  type="button"
                  aria-pressed={chatType === type}
                  onClick={() => switchChatType(type)}
                  className={`min-h-[34px] rounded-lg px-3 text-xs font-semibold transition ${
                    chatType === type ? 'bg-card text-accent-strong shadow-sm ring-1 ring-line' : 'text-muted hover:text-ink'
                  }`}
                >
                  {label} <span className="tabular-nums opacity-75">{count}</span>
                </button>
              ))}
            </div>
            {channelCounts.length > 1 && (
              <div role="group" aria-label={tr('Show chats from')} className="mt-2 flex flex-wrap gap-1.5">
                {[['all', scopedChats.length], ...channelCounts].map(([name, count]) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={channel === name}
                    onClick={() => setChannel(name)}
                    className={`inline-flex min-h-[32px] shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold transition ${
                      channel === name ? 'border-accent/50 bg-saffron/10 text-accent-strong' : 'border-line text-muted hover:text-ink'
                    }`}
                  >
                    {name !== 'all' && <ChannelMark channel={name} size={16} />}
                    {name === 'all' ? tr('All') : name}
                    <span className="tabular-nums opacity-80">{count}</span>
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              aria-pressed={needsOnly}
              onClick={() => setNeedsOnly((v) => !v)}
              className={`mt-2 inline-flex min-h-[32px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition ${
                needsOnly ? 'border-sky-500/50 bg-sky-500/15 text-sky-700 dark:text-sky-300' : 'border-line text-muted hover:text-ink'
              }`}
            >
              <LuMessageCircleQuestion className="h-3.5 w-3.5" aria-hidden="true" />
              {tr('Needs you')} {needsCount > 0 && `(${needsCount})`}
            </button>
          </div>
          <div className="flex-1 overflow-y-auto">
            {filteredChats.length === 0 && (
              <p className="p-6 text-center text-sm text-muted">
                {search.trim()
                  ? tr('No chat matches “{q}”.', { q: search.trim() })
                  : chatType === 'groups'
                    ? tr('No group conversations yet.')
                    : tr('No personal conversations yet.')}
              </p>
            )}
            {filteredChats.map((chat) => (
              <ChatListItem
                key={chat.contactId}
                chat={chat}
                active={chat.contactId === selectedId}
                onClick={() => openChat(chat.contactId)}
              />
            ))}
          </div>
        </div>

        {/* Conversation pane */}
        <div className={`${selectedId ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}>
          {!selectedChat && (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
              <Logo size={56} />
              <p className="text-sm text-muted">{tr('Select a chat to view the conversation')}</p>
            </div>
          )}

          {selectedChat && (
            <>
              <div className="flex items-center gap-2 border-b border-line px-3 py-3 sm:gap-3 sm:px-4">
                <button
                  onClick={closeChat}
                  className="rounded-lg p-1.5 text-muted hover:bg-soft hover:text-ink md:hidden"
                  aria-label={tr('Back to chat list')}
                >
                  <LuArrowLeft aria-hidden="true" />
                </button>
                <ChannelAvatar contactId={selectedChat.contactId} label={initials(getDisplayName(selectedChat.name, selectedChat.number, selectedChat.contactId))} size={38} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">
                    {getDisplayName(selectedChat.name, selectedChat.number, selectedChat.contactId)}
                  </p>
                  <p className="flex min-w-0 items-center gap-1.5 truncate text-xs text-muted">
                    <span className={`font-semibold ${CHANNELS[channelName(selectedChat.contactId)].text}`}>{channelName(selectedChat.contactId)}</span>
                    {!['Messenger', 'Instagram'].includes(channelName(selectedChat.contactId)) &&
                      formatPhoneNumber(selectedChat.number || selectedChat.contactId) !== getDisplayName(selectedChat.name, selectedChat.number, selectedChat.contactId) && (
                        <span className="truncate">· {formatPhoneNumber(selectedChat.number || selectedChat.contactId)}</span>
                      )}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-stretch gap-1 sm:flex-row sm:items-center sm:gap-2">
                  <button
                    onClick={toggleTakeover}
                    aria-pressed={Boolean(selectedChat.aiPaused)}
                    title={selectedChat.aiPaused ? tr('Let the assistant reply in this chat again') : tr('Stop the assistant in this chat and reply yourself')}
                    className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition-colors ${
                      selectedChat.aiPaused ? 'border-accent/50 bg-saffron/15 text-accent-strong' : 'border-line text-muted hover:text-ink'
                    }`}
                  >
                    {selectedChat.aiPaused ? <LuBot className="h-3.5 w-3.5" aria-hidden="true" /> : <LuHand className="h-3.5 w-3.5" aria-hidden="true" />}
                    {selectedChat.aiPaused ? tr('Hand back') : tr('Take over')}
                  </button>
                  {isTelegramId(selectedChat.contactId) && (
                    <button
                      onClick={() => toggleFlag('whitelisted')}
                      aria-pressed={Boolean(selectedChat.whitelisted)}
                      className={`rounded-lg border px-2.5 py-1 text-xs transition-colors ${
                        selectedChat.whitelisted
                          ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                          : 'border-line text-muted hover:text-ink'
                      }`}
                    >
                      {selectedChat.whitelisted ? tr('Allowed') : tr('Allow')}
                    </button>
                  )}
                  {selectedChat.contactId.endsWith('@g.us') && (
                    <>
                      <button type="button" onClick={() => toggleFlag('group_enabled')} aria-pressed={Boolean(selectedChat.groupEnabled)} className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${selectedChat.groupEnabled ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700' : 'border-line text-muted hover:text-ink'}`}>
                        {selectedChat.groupEnabled ? tr('Group replies on') : tr('Enable this group')}
                      </button>
                      <button type="button" onClick={toggleGroupMentionOnly} aria-pressed={Boolean(selectedChat.groupMentionOnly)} className={`rounded-lg border px-2.5 py-1 text-xs font-semibold ${selectedChat.groupMentionOnly ? 'border-accent/40 bg-saffron/10 text-accent-strong' : 'border-line text-muted hover:text-ink'}`}>
                        {selectedChat.groupMentionOnly ? tr('Mention-only on') : tr('Mention-only off')}
                      </button>
                    </>
                  )}
                  <button
                    onClick={() => toggleFlag('blacklisted')}
                    className={`rounded-lg border px-2.5 py-1 text-xs transition-colors ${
                      selectedChat.blacklisted
                        ? 'border-red-400/40 bg-red-500/15 text-red-700 dark:text-red-300'
                        : 'border-line text-muted hover:text-ink'
                    }`}
                  >
                    {selectedChat.blacklisted ? tr('Blacklisted') : tr('Blacklist')}
                  </button>
                  <button
                    onClick={() => setShowDetails(true)}
                    className="rounded-lg border border-line px-2.5 py-1 text-xs text-muted transition-colors hover:text-ink"
                  >
                    {tr('Details')}
                  </button>
                  <button
                    onClick={clearMemory}
                    disabled={clearing}
                    className="rounded-lg border border-line px-2.5 py-1 text-xs text-muted transition-colors hover:text-ink disabled:opacity-50"
                  >
                    {clearing ? tr('Clearing…') : tr('Clear memory')}
                  </button>
                </div>
              </div>

              {selectedChat.needsOwnerAt && (
                <div role="alert" className="flex flex-col gap-2 border-b border-sky-500/30 bg-sky-500/10 px-4 py-3 text-sm text-ink sm:flex-row sm:items-center">
                  <LuMessageCircleQuestion className="h-5 w-5 shrink-0 text-sky-600" aria-hidden="true" />
                  <p className="flex-1">
                    <strong>{tr('{assistant} did not know this:', { assistant })}</strong> {selectedChat.needsOwnerNote}
                    <span className="block text-xs text-muted">{tr('Reply below; your answer clears this. Or take the chat over.')}</span>
                  </p>
                  <button type="button" onClick={resolveHandoff} className="btn-secondary min-h-[32px] shrink-0 px-3 text-xs sm:min-h-[32px]">{tr('Mark done')}</button>
                </div>
              )}
              {Boolean(selectedChat.aiPaused) && (
                <p className="border-b border-line bg-soft px-4 py-2 text-xs text-muted">
                  {tr('You took this chat over. {assistant} will not reply here until you hand it back.', { assistant })}
                </p>
              )}

              <div className="flex-1 space-y-3 overflow-y-auto px-4 py-4">
                {groupedMessages.length === 0 && (
                  <p className="mt-10 text-center text-sm text-muted">{tr('No messages in this conversation yet.')}</p>
                )}
                {groupedMessages.map((item) =>
                  item.type === 'separator' ? (
                    <DateSeparator key={item.key} label={item.label} />
                  ) : (
                    <MessageBubble key={item.key} msg={item.msg} contactId={selectedId} />
                  )
                )}
                <div ref={bottomRef} />
              </div>

              <ReplyBox
                key={selectedId}
                contactId={selectedId}
                draft={drafts.find((d) => d.contact_id === selectedId)}
              />
            </>
          )}
        </div>
      </div>

      {showDetails && selectedChat && (
        <ContactDetails
          contactId={selectedChat.contactId}
          name={getDisplayName(selectedChat.name, selectedChat.number, selectedChat.contactId)}
          onClose={() => setShowDetails(false)}
        />
      )}
    </div>
  );
}
