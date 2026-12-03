import OpenAI from 'openai';
import config from './config.js';
import { getAllSettings, getContact, listFacts } from './db.js';
import { styleContext, contactContext, timeContext, unreadableContext, knowledgeContext, matchCustomRule } from './personal.js';
import logger from './logger.js';
import { buildSystemPrompt, buildProfileRules, buildFallback } from './prompt.js';
import { accountProfile } from './account.js';
import { businessContext, buildBusinessSystemPrompt } from './business.js';
import { cachedTokensOf } from './models.js';
import { platformLabel } from './platforms/ids.js';

export const openai = new OpenAI({ apiKey: config.openaiApiKey });

// Image reading always uses this model, whatever the user picked for replies.
const IMAGE_MODEL = 'gpt-4o-mini';

const BANGLA_UNICODE_RANGE = /[ঀ-৿]/;
const BANGLISH_WORDS = [
  'ami', 'tumi', 'tui', 'apni', 'kemon', 'ache', 'achi', 'acho', 'achen', 'kothay', 'korbo',
  'korte', 'koro', 'korchi', 'hobe', 'hocche', 'keno', 'bhalo', 'valo', 'lagbe', 'dite', 'diben',
  'parbo', 'parben', 'parbi', 'bhai', 'tomar', 'tor', 'amar', 'apnar', 'ki', 'na', 'hae', 'jabo',
  'asbe', 'ashbe', 'ekhon', 'ekhono', 'busy', 'kaj', 'shomoy', 'somoy', 'bolo', 'bolun', 'bolen'
];

function detectLanguageHint(text) {
  const trimmed = (text || '').trim();
  if (!trimmed) return 'english';
  if (BANGLA_UNICODE_RANGE.test(trimmed)) return 'bangla';

  const words = trimmed.toLowerCase().match(/[a-z]+/g) || [];
  const banglishHits = words.filter((w) => BANGLISH_WORDS.includes(w)).length;
  if (banglishHits > 0) return 'banglish';

  return 'english';
}

// History sent with each reply. Replies are 1–2 lines, so the last dozen
// messages are plenty, and a long forwarded message is cut short.
export const HISTORY_MESSAGES = 12;
export const HISTORY_MESSAGE_CHARS = 400;

function clip(text, max) {
  const s = String(text || '');
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

// Order matters for cost: OpenAI bills a repeated prompt start at half price
// (prompt caching), so everything that stays the same between replies comes
// first, and everything that changes (time, status, language) comes last in a
// single short message.
export function buildMessages({ assistant, owner, systemPrompt, personalContext, timeNote, history, incomingBody, isFirstReply, languageHint, activityContext, modeContext, scheduleContext }) {
  const messages = [{ role: 'system', content: systemPrompt }];

  for (const content of personalContext) {
    if (content) messages.push({ role: 'system', content });
  }

  for (const entry of history.slice(-HISTORY_MESSAGES)) {
    const body = clip(entry.body, HISTORY_MESSAGE_CHARS);
    // The owner's own messages are context, not something the assistant said.
    if (entry.status === 'owner') {
      messages.push({ role: 'system', content: `${owner} personally sent the contact: "${body}". Never contradict it.` });
      continue;
    }
    messages.push({ role: entry.direction === 'in' ? 'user' : 'assistant', content: body });
  }

  const notes = [];
  if (timeNote) notes.push(timeNote);
  if (scheduleContext) notes.push(`AVAILABILITY:\n${scheduleContext}`);
  const liveContext = activityContext || modeContext;
  if (liveContext) notes.push(`CURRENT STATUS (MUST FOLLOW FOR THIS REPLY):\n${liveContext}`);

  if (incomingBody.includes('[Image:')) {
    notes.push('They sent an image, described in [Image: ...]. Reply naturally to it; never say you cannot see images.');
  } else if (incomingBody.includes('[Voice Note Transcribed]:')) {
    notes.push('They sent a voice message, transcribed above. Answer what they said.');
  } else if (incomingBody.includes('[Voice Note Received]')) {
    notes.push(`They sent a voice message. Say warmly that it arrived and ${owner} will listen to it soon.`);
  }
  const unreadable = unreadableContext(incomingBody, owner);
  if (unreadable) notes.push(unreadable);

  notes.push(
    isFirstReply
      ? `This is your first reply to them: start with the GREETING, then introduce yourself ("I'm ${assistant}, ${owner}'s assistant"), then answer.`
      : 'You have already introduced yourself: do not do it again, answer directly.'
  );
  notes.push(`Their latest message is in ${languageHint}: reply in ${languageHint}.`);

  messages.push({ role: 'system', content: notes.join('\n') });
  messages.push({ role: 'user', content: clip(incomingBody, 2000) });
  return messages;
}

export async function generateReply({
  contactId,
  incomingBody,
  history = [],
  isFirstReply = history.length === 0,
  currentActivity = null,
  activityContext = null,
  modeContext = null,
  scheduleContext = null
}) {
  const settings = getAllSettings();
  const languageHint = detectLanguageHint(incomingBody);
  const names = { assistant: settings.assistantName, owner: settings.effectiveOwnerName };
  const contact = getContact(contactId);

  // An exact trigger gets the owner's own answer at no cost. Not on the first
  // reply, which still needs the greeting and introduction.
  const ruleReply = isFirstReply ? null : matchCustomRule(incomingBody, settings.customRules);
  if (ruleReply) {
    return { reply: ruleReply, model: settings.model, promptTokens: 0, cachedTokens: 0, completionTokens: 0, fallback: false, fromRule: true };
  }

  const { business } = accountProfile();
  const platform = platformLabel(contactId);
  const profile = {
    religion: settings.religion,
    customRules: settings.customRules,
    customInstructions: settings.customInstructions,
    emojiEnabled: settings.emojiEnabled
  };

  const messages = buildMessages({
    assistant: names.assistant,
    owner: names.owner,
    personalContext: [
      business ? businessContext(business) : '',
      knowledgeContext(settings.knowledge, business ? business.name : names.owner),
      styleContext(settings.styleSamples),
      contactContext({
        relationship: contact?.relationship,
        note: contact?.note,
        facts: settings.memoryEnabled ? listFacts(contactId) : []
      })
    ],
    timeNote: timeContext(new Date(), config.timezone, settings.religion),
    systemPrompt: business
      ? `${buildBusinessSystemPrompt({ assistant: names.assistant, business, platform })}\n${buildProfileRules(profile)}`
      : buildSystemPrompt({ ...names, profile, platform }),
    history,
    incomingBody,
    isFirstReply,
    languageHint,
    activityContext,
    modeContext,
    scheduleContext
  });

  // Already limited to the allowed list by getAllSettings(). Returned with the
  // usage so the charge is priced for the model actually called.
  const { model } = settings;

  try {
    const completion = await openai.chat.completions.create({
      model,
      messages,
      max_tokens: config.defaults.maxTokens,
      temperature: config.defaults.temperature
    });

    const reply = completion.choices?.[0]?.message?.content?.trim();
    const usage = completion.usage || {};

    if (!reply) {
      throw new Error('Empty completion from OpenAI');
    }

    return {
      reply,
      model,
      promptTokens: usage.prompt_tokens || 0,
      cachedTokens: cachedTokensOf(usage),
      completionTokens: usage.completion_tokens || 0,
      fallback: false
    };
  } catch (err) {
    logger.error({ err: err.message, contactId }, 'OpenAI request failed, using fallback message');

    return {
      reply: buildFallback(names, languageHint, currentActivity?.type === 'mode' ? currentActivity.title : ''),
      model,
      promptTokens: 0,
      cachedTokens: 0,
      completionTokens: 0,
      fallback: true
    };
  }
}

// Reads an incoming image cheaply: low-detail vision (fixed small
// token cost no matter the image size) and a very short description, which
// then goes into the normal text reply flow and chat history.
export async function describeImage(media, caption = '', platform = 'WhatsApp') {
  const completion = await openai.chat.completions.create({
    model: IMAGE_MODEL,
    max_tokens: 80,
    temperature: 0.2,
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text:
              `Describe this ${platform} image in ONE short sentence (max 25 words) so a chat assistant can reply to it. ` +
              'Include any important visible text (names, prices, dates, numbers). No intro, just the description.' +
              (caption ? ` The sender's caption: "${caption.slice(0, 200)}"` : '')
          },
          { type: 'image_url', image_url: { url: `data:${media.mimetype};base64,${media.data}`, detail: 'low' } }
        ]
      }
    ]
  });

  const description = completion.choices?.[0]?.message?.content?.trim();
  if (!description) return null;
  const usage = completion.usage || {};
  return {
    description: description.replace(/\s+/g, ' ').slice(0, 300),
    model: IMAGE_MODEL,
    promptTokens: usage.prompt_tokens || 0,
    cachedTokens: cachedTokensOf(usage),
    completionTokens: usage.completion_tokens || 0
  };
}

export default { generateReply, describeImage };
