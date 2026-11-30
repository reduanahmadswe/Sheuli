import OpenAI from 'openai';
import config from './config.js';
import { getAllSettings, getContact, listFacts } from './db.js';
import { styleContext, contactContext, timeContext, unreadableContext, knowledgeContext } from './personal.js';
import logger from './logger.js';
import { buildSystemPrompt, buildFallback } from './prompt.js';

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

function buildMessages({ owner, systemPrompt, personalContext, history, incomingBody, isFirstReply, languageHint, activityContext, modeContext, scheduleContext }) {
  const messages = [{ role: 'system', content: systemPrompt }];

  for (const content of personalContext) {
    if (content) messages.push({ role: 'system', content });
  }

  if (scheduleContext) {
    messages.push({
      role: 'system',
      content: `CALENDAR & SCHEDULE INFORMATION:\n${scheduleContext}`
    });
  }

  for (const entry of history) {
    // The owner's own messages are context, not something the assistant said.
    if (entry.status === 'owner') {
      messages.push({
        role: 'system',
        content: `${owner} personally sent this to the contact: "${entry.body}". Take it into account and never contradict it.`
      });
      continue;
    }
    messages.push({
      role: entry.direction === 'in' ? 'user' : 'assistant',
      content: entry.body
    });
  }

  const liveContext = activityContext || modeContext;
  if (liveContext) {
    messages.push({
      role: 'system',
      content: `CURRENT STATUS & PRIORITY INSTRUCTION (MUST FOLLOW FOR THIS REPLY):\n${liveContext}`
    });
  }

  messages.push({
    role: 'system',
    content: isFirstReply
      ? 'This is the first reply in this conversation. Begin with the greeting from the GREETING RULE, then introduce yourself briefly and answer.'
      : 'You have already introduced yourself earlier in this conversation. Do NOT repeat the introduction — answer directly.'
  });

  messages.push({
    role: 'system',
    content: `The user's latest message appears to be in: ${languageHint}. Reply in ${languageHint}.`
  });

  // Several messages may be answered together, so a marker can be on any line.
  if (incomingBody.includes('[Image:')) {
    messages.push({
      role: 'system',
      content: 'The user sent an image. Its short description is given in [Image: ...]. Reply naturally to what the image shows (and the caption, if any). Do not say you cannot see images.'
    });
  } else if (incomingBody.includes('[Voice Note Transcribed]:')) {
    messages.push({
      role: 'system',
      content: 'The user sent a voice message. The transcribed text of their voice message is provided. Answer their voice message content directly and naturally.'
    });
  } else if (incomingBody.includes('[Voice Note Received]')) {
    messages.push({
      role: 'system',
      content: 'The user sent a voice message. Inform them warmly that you received their voice note and ' + owner + ' will listen to it soon.'
    });
  }

  const unreadable = unreadableContext(incomingBody, owner);
  if (unreadable) messages.push({ role: 'system', content: unreadable });

  messages.push({ role: 'user', content: incomingBody });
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

  const messages = buildMessages({
    owner: names.owner,
    personalContext: [
      knowledgeContext(settings.knowledge, names.owner),
      styleContext(settings.styleSamples),
      contactContext({
        relationship: contact?.relationship,
        note: contact?.note,
        facts: settings.memoryEnabled ? listFacts(contactId) : []
      }),
      timeContext(new Date(), config.timezone, settings.religion)
    ],
    systemPrompt: buildSystemPrompt({
      ...names,
      profile: {
        religion: settings.religion,
        customRules: settings.customRules,
        customInstructions: settings.customInstructions,
        emojiEnabled: settings.emojiEnabled
      }
    }),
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
      completionTokens: usage.completion_tokens || 0,
      fallback: false
    };
  } catch (err) {
    logger.error({ err: err.message, contactId }, 'OpenAI request failed, using fallback message');

    return {
      reply: buildFallback(names, languageHint, currentActivity?.type === 'mode' ? currentActivity.title : ''),
      model,
      promptTokens: 0,
      completionTokens: 0,
      fallback: true
    };
  }
}

// Reads an incoming WhatsApp image cheaply: low-detail vision (fixed small
// token cost no matter the image size) and a very short description, which
// then goes into the normal text reply flow and chat history.
export async function describeImage(media, caption = '') {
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
              'Describe this WhatsApp image in ONE short sentence (max 25 words) so a chat assistant can reply to it. ' +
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
    completionTokens: usage.completion_tokens || 0
  };
}

export default { generateReply, describeImage };
