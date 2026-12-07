import { ASK_OWNER_RULE, extractAskOwner } from './handoff.js';
import OpenAI from 'openai';
import config from './config.js';
import { getAllSettings, getContact, listFacts } from './db.js';
import { styleContext, contactContext, timeContext, unreadableContext, knowledgeContext, matchCustomRule } from './personal.js';
import { getKnowledgeBase } from './db.js';
import { personaContext, selectKnowledge } from './knowledgeBase.js';
import logger from './logger.js';
import { buildSystemPrompt, buildProfileRules, buildFallback } from './prompt.js';
import { replyVoice } from './account.js';
import { businessContext, buildBusinessSystemPrompt } from './business.js';
import { cachedTokensOf } from './models.js';
import { platformLabel } from './platforms/ids.js';
import { shopFor, orderFallback, takePhotos } from './shop.js';
import { shopNotes } from './orders.js';

// A reply that can quote products or run an order needs more room.
const SHOP_MAX_TOKENS = 350;
// Calls per reply: enough to update an order, confirm it and then answer.
const MAX_ROUNDS = 3;

export const openai = new OpenAI({ apiKey: config.openaiApiKey });

// Image reading always uses this model, whatever the user picked for replies.
const IMAGE_MODEL = 'gpt-4o-mini';

const BANGLA_UNICODE_RANGE = /[ঀ-৿]/;
// Bangla written in English letters, as customers type it. Only words that are
// not also ordinary English.
const BANGLISH_WORDS = new Set(
  (
    'ami amra amar amader tumi tomar tomader tui tor apni apnar apnara apnader kemon ache acche achhe achi acho achen ase asen nai nei ' +
    'ki kii keno kothay koi kokhon kobe koto koy kot kivabe kibhabe kemne korbo korben korbe korte koro koren kore korchi korsi hobe hoy hocche hoise hoyeche ' +
    'lagbe lagse chai chaile nibo niben nite nibe dibo diben dibe dite daw dao den dekhan dekhaben janan janaben bolen bolun bolo pathan pathaben pabo paoa pawa ' +
    'bhalo valo bhai vai apu vaiya bhaiya ji hae haa accha acha thik bujhi bujhlam jabo asbe ashbe ekhon ekhono akhon shomoy somoy kaj ' +
    'dam daam taka koyta gula gulo guli eta ota seta ei oi konta kono kichu onek kom beshi theke jonno sathe kintu tahole jodi shob sob ar er te ' +
    'bahire baire vitore bhitore dhakar lagbena parbo parben parbi dorkar pari hbe hbe naki dhonnobad assalamualaikum walaikum'
  ).split(/\s+/)
);

export function detectLanguageHint(text) {
  const trimmed = (text || '').trim();
  if (!trimmed) return 'english';
  if (BANGLA_UNICODE_RANGE.test(trimmed)) return 'bangla';
  const words = trimmed.toLowerCase().match(/[a-z]+/g) || [];
  return words.some((w) => BANGLISH_WORDS.has(w)) ? 'banglish' : 'english';
}

const LANGUAGE_NAMES = {
  bangla: 'Bangla, in Bangla script',
  banglish: 'Banglish (Bangla written in English letters), not Bangla script and not English',
  english: 'English'
};

// A personal reply deliberately sees five recent message pairs: enough to
// resolve short continuations without dragging an old topic back in. Shops can
// use a little more history for multi-step orders.
export const PERSONAL_HISTORY_MESSAGES = 10;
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
export function buildMessages({ assistant, owner, isBusiness = false, systemPrompt, personalContext, timeNote, history, incomingBody, isFirstReply, languageHint, activityContext, modeContext, scheduleContext, shopContext }) {
  const messages = [{ role: 'system', content: systemPrompt }];

  for (const content of personalContext) {
    if (content) messages.push({ role: 'system', content });
  }

  const historyLimit = isBusiness ? HISTORY_MESSAGES : PERSONAL_HISTORY_MESSAGES;
  for (const entry of history.slice(-historyLimit)) {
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
  if (shopContext) notes.push(shopContext);
  if (scheduleContext) notes.push(`AVAILABILITY:\n${scheduleContext}`);
  const liveContext = activityContext || modeContext;
  if (liveContext) {
    notes.push(
      isBusiness
        ? `CURRENT STATUS (MUST FOLLOW FOR THIS REPLY):\n${liveContext}`
        : 'CURRENT STATUS (supporting detail only; conversation continuity has priority):\n' +
            `${liveContext}\nUse this status only if it helps answer the current request. Do not give a generic status-only reply when the recent conversation contains a specific request.`
    );
  }

  if (incomingBody.includes('[Image:')) {
    notes.push('They sent an image, described in [Image: ...]. Reply naturally to it; never say you cannot see images.');
  } else if (incomingBody.includes('[Voice Note Transcribed]:')) {
    notes.push('They sent a voice message, transcribed above. Answer what they said.');
  } else if (incomingBody.includes('[Voice Note Received]')) {
    notes.push(`They sent a voice message. Say warmly that it arrived and ${owner} will listen to it soon.`);
  }
  const unreadable = unreadableContext(incomingBody, owner);
  if (unreadable) notes.push(unreadable);

  const introduction = isBusiness
    ? `This is your first reply to them: start with the GREETING, thank them for contacting ${owner}, answer anything they asked, ` +
      'and ask how you can help: which product or service they need, or whether they want to order. Never call yourself anyone’s assistant.'
    : `This is your first reply to them: start with the GREETING, then introduce yourself ("I'm ${assistant}, ${owner}'s assistant"), then answer.`;
  notes.push(isFirstReply ? introduction : 'You have already introduced yourself: do not do it again, answer directly.');
  notes.push(`Their latest message is in ${languageHint}: write the whole reply in ${LANGUAGE_NAMES[languageHint] || languageHint}. Translate any information you quote.`);

  messages.push({ role: 'system', content: notes.join('\n') });
  messages.push({ role: 'user', content: clip(incomingBody, 2000) });
  return messages;
}

// What is known about this contact. "Family" or "friend" is the owner's own
// life, and so is anything noted before the account became a business.
function personAnswered(contact, facts, voice) {
  if (!voice.isBusiness) return { relationship: contact?.relationship, note: contact?.note, facts };
  const since = voice.since || '';
  return { note: since ? '' : contact?.note, facts: facts.filter((f) => f.created_at > since) };
}

export async function generateReply({
  contactId,
  incomingBody,
  history = [],
  isFirstReply = history.length === 0,
  currentActivity = null,
  activityContext = null,
  modeContext = null,
  scheduleContext = null,
  contactName = '',
  allowOrders = true,
  canPhoto = false
}) {
  const settings = getAllSettings();
  // A bare phone number or quantity says nothing about the language: keep the
  // one they were using.
  const spoken = /\p{L}/u.test(incomingBody) ? incomingBody : [...history].reverse().find((h) => h.direction === 'in' && /\p{L}/u.test(h.body || ''))?.body;
  const languageHint = detectLanguageHint(spoken || incomingBody);
  const voice = replyVoice(settings);
  const names = { assistant: settings.assistantName, owner: voice.owner, isBusiness: voice.isBusiness };
  const contact = getContact(contactId);

  // An exact trigger gets the owner's own answer at no cost. Not on the first
  // reply, which still needs the greeting and introduction.
  const ruleReply = isFirstReply ? null : matchCustomRule(incomingBody, settings.customRules);
  if (ruleReply) {
    return { reply: ruleReply, model: settings.model, promptTokens: 0, cachedTokens: 0, completionTokens: 0, fallback: false, fromRule: true };
  }

  const { business } = voice;
  const shop = shopFor({ contactId, contactName, message: incomingBody, history, allowOrders, canPhoto });
  const platform = platformLabel(contactId);
  const profile = {
    religion: settings.religion,
    customRules: settings.customRules,
    customInstructions: settings.customInstructions,
    emojiEnabled: settings.emojiEnabled
  };

  const knowledgeBase = getKnowledgeBase();
  const messages = buildMessages({
    assistant: names.assistant,
    owner: names.owner,
    isBusiness: voice.isBusiness,
    personalContext: [
      business ? businessContext(business) : '',
      voice.isBusiness ? shopNotes({ takingOrders: Boolean(shop?.tools) }) : '',
      settings.askOwnerEnabled !== false ? ASK_OWNER_RULE : '',
      personaContext(knowledgeBase),
      knowledgeContext(selectKnowledge(knowledgeBase, incomingBody, settings.knowledge), business ? business.name : names.owner),
      shop?.rules,
      styleContext(settings.styleSamples),
      contactContext(personAnswered(contact, settings.memoryEnabled ? listFacts(contactId) : [], voice))
    ],
    timeNote: timeContext(new Date(), config.timezone, settings.religion),
    systemPrompt: voice.isBusiness
      ? `${buildBusinessSystemPrompt({ assistant: names.assistant, business, platform })}\n${buildProfileRules(profile)}`
      : buildSystemPrompt({ ...names, profile, platform }),
    history,
    incomingBody,
    isFirstReply,
    languageHint,
    activityContext,
    modeContext,
    scheduleContext,
    shopContext: shop?.context
  });

  // Already limited to the allowed list by getAllSettings(). Returned with the
  // usage so the charge is priced for the model actually called.
  const { model } = settings;

  // Summed over every call, so a reply that used tools is charged in full.
  const usage = { promptTokens: 0, cachedTokens: 0, completionTokens: 0 };
  let orderResult = null;
  let placedOrderId = null;

  try {
    let reply = '';
    for (let round = 1; round <= MAX_ROUNDS && !reply; round += 1) {
      const completion = await openai.chat.completions.create({
        model,
        messages,
        max_tokens: shop ? SHOP_MAX_TOKENS : config.defaults.maxTokens,
        temperature: config.defaults.temperature,
        ...(shop?.tools ? { tools: shop.tools, tool_choice: round === MAX_ROUNDS ? 'none' : 'auto' } : {})
      });
      usage.promptTokens += completion.usage?.prompt_tokens || 0;
      usage.cachedTokens += cachedTokensOf(completion.usage);
      usage.completionTokens += completion.usage?.completion_tokens || 0;

      const message = completion.choices?.[0]?.message;
      if (!message?.tool_calls?.length || !shop?.tools) {
        reply = message?.content?.trim() || '';
        break;
      }
      messages.push({ role: 'assistant', content: message.content || null, tool_calls: message.tool_calls });
      for (const call of message.tool_calls) {
        let result;
        try {
          result = shop.run(call.function?.name, JSON.parse(call.function?.arguments || '{}'));
        } catch (err) {
          logger.warn({ err: err.message, contactId }, 'Order action failed');
          result = { status: 'error', reason: 'That did not work. Say the team will check.' };
        }
        // Kept for the pipeline (the invoice); the model has no use for it.
        if (result?.orderId) {
          placedOrderId = result.orderId;
          const { orderId: _, ...told } = result;
          result = told;
        }
        // A placed order matters more than anything done after it.
        if (orderResult?.status !== 'placed') orderResult = result;
        messages.push({ role: 'tool', tool_call_id: call.id, content: JSON.stringify(result) });
      }
    }

    // The owner is asked; the customer never sees the marker.
    const extracted = extractAskOwner(reply);
    const { askOwner } = extracted;
    const pictured = shop ? shop.photosIn(extracted.reply) : takePhotos(extracted.reply);
    const visible =
      pictured.reply ||
      (pictured.photos.length ? (languageHint === 'english' ? 'Here it is.' : languageHint === 'banglish' ? 'Ei je dekhun.' : 'এই যে দেখুন।') : '') ||
      (askOwner
        ? languageHint === 'english'
          ? 'Let me check that and get back to you shortly.'
          : languageHint === 'banglish'
            ? 'Ektu check kore apnake janacchi.'
            : 'একটু দেখে আপনাকে জানাচ্ছি।'
        : '');
    if (!visible) {
      throw new Error('Empty completion from OpenAI');
    }

    return { reply: visible, photos: pictured.photos, askOwner, model, ...usage, fallback: false, language: languageHint, placedOrderId };
  } catch (err) {
    logger.error({ err: err.message, contactId }, 'OpenAI request failed, using fallback message');

    return {
      reply: orderFallback(orderResult, languageHint) || buildFallback(names, languageHint, currentActivity?.type === 'mode' ? currentActivity.title : ''),
      model,
      ...usage,
      fallback: true,
      language: languageHint,
      placedOrderId
    };
  }
}

// Reads an incoming image cheaply: low-detail vision (fixed small
// token cost no matter the image size) and a very short description, which
// then goes into the normal text reply flow and chat history.
// A shop (`productNames` given) gets a closer read: the whole picture's text,
// order lists line by line, and which listed product it shows, so the normal
// product search and order tools can work from it.
// How sure a photo must look like a product before it is named.
const MATCHING = {
  strict: 'say "looks like <exact product name>" only when type, colour and pattern all match; otherwise "not in the list"',
  balanced: 'say "looks like <exact product name>", or "not in the list"',
  off: ''
};

export function imagePrompt(platform, caption = '', productNames = null, matching = 'balanced') {
  const said = caption ? ` The sender's caption: "${caption.slice(0, 200)}"` : '';
  if (!productNames) {
    return (
      `Describe this ${platform} image in ONE short sentence (max 25 words) so a chat assistant can reply to it. ` +
      'Include any important visible text (names, prices, dates, numbers). No intro, just the description.' + said
    );
  }
  const rule = MATCHING[matching] ?? MATCHING.balanced;
  const list = rule && productNames.length ? ` The shop sells: ${productNames.join('; ')}.` : '';
  return (
    `A customer sent this image to an online shop on ${platform}. Write what a shop assistant needs, in plain English, max 90 words, no intro. ` +
    `If it is a product photo: the product type, colour, pattern, material and any brand, size or price visible${rule ? `, and which of the shop's products it is (${rule})` : '; do not guess which product of the shop it is'}. ` +
    'If it is a list, order slip, screenshot, spreadsheet or handwriting: copy every item line as "item x quantity (size/colour, price)", and any name, phone number and address. ' +
    'If it is a payment screenshot: the method, amount, sender number and transaction id. Keep numbers exact.' + list + said
  );
}

export async function describeImage(media, caption = '', platform = 'WhatsApp', { productNames = null, matching = 'balanced' } = {}) {
  const shop = Array.isArray(productNames);
  const completion = await openai.chat.completions.create({
    model: IMAGE_MODEL,
    max_tokens: shop ? 260 : 80,
    temperature: 0.2,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: imagePrompt(platform, caption, shop ? productNames : null, matching) },
          { type: 'image_url', image_url: { url: `data:${media.mimetype};base64,${media.data}`, detail: shop ? 'auto' : 'low' } }
        ]
      }
    ]
  });

  const description = completion.choices?.[0]?.message?.content?.trim();
  if (!description) return null;
  const usage = completion.usage || {};
  return {
    description: description.replace(/\s+/g, ' ').slice(0, shop ? 900 : 300),
    model: IMAGE_MODEL,
    promptTokens: usage.prompt_tokens || 0,
    cachedTokens: cachedTokensOf(usage),
    completionTokens: usage.completion_tokens || 0
  };
}

// A photo or screenshot of a price list becomes table rows (a header row
// first), which then go through the same column matching as an Excel file.
export async function readProductTable(media) {
  const completion = await openai.chat.completions.create({
    model: IMAGE_MODEL,
    max_tokens: 4000,
    temperature: 0,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text:
              'This image is a shop\'s product or price list (a photo, screenshot, spreadsheet or handwriting). ' +
              'Return JSON {"rows": [[...], ...]} where the first row is exactly ["Name","Price","Stock","Description","SKU","Category"] ' +
              'and every following row is one product with those six cells as strings ("" when not shown). ' +
              'Copy names and prices exactly as written (keep Bangla as Bangla). Stock: the quantity, or "in stock"/"out of stock" if marked. ' +
              'If the image holds no product list, return {"rows": []}.'
          },
          { type: 'image_url', image_url: { url: `data:${media.mimetype};base64,${media.data}`, detail: 'high' } }
        ]
      }
    ]
  });
  let rows = [];
  try {
    const parsed = JSON.parse(completion.choices?.[0]?.message?.content || '{}');
    if (Array.isArray(parsed.rows)) rows = parsed.rows.filter(Array.isArray).map((r) => r.map((c) => String(c ?? '')));
  } catch {
    rows = [];
  }
  const usage = completion.usage || {};
  return { rows, model: IMAGE_MODEL, promptTokens: usage.prompt_tokens || 0, cachedTokens: cachedTokensOf(usage), completionTokens: usage.completion_tokens || 0 };
}

export default { generateReply, describeImage, readProductTable };
