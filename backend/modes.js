import config from './config.js';
import { getUpcomingEvents } from './services/googleCalendar.js';
import { normalizeLocalEvent } from './services/calendar.js';
import { resolveAvailability, publicLabel, formatTime } from './availability.js';

export const MODES = {
  normal: { id: 'normal', name: 'Normal', description: 'Standard personal AI assistant' },
  sleep: { id: 'sleep', name: 'Sleep', description: 'Sleeping (Midnight to Morning gatekeeper)' },
  home: { id: 'home', name: 'At Home', description: 'At family home / hometown' },
  commute: { id: 'commute', name: 'Commute', description: 'On bus, train, or in transit' },
  shopping: { id: 'shopping', name: 'Shopping', description: 'Out shopping / at the market' },
  adda: { id: 'adda', name: 'Adda', description: 'Hanging out / adda with friends' },
  movie: { id: 'movie', name: 'Movie', description: 'Watching a movie / show' },
  barber: { id: 'barber', name: 'Salon', description: 'At salon / barber shop' },
  errands: { id: 'errands', name: 'Errands', description: 'Out running personal errands' },
  lowbat: { id: 'lowbat', name: 'Low Battery', description: 'Phone battery low / about to die' },
  class: { id: 'class', name: 'Class', description: 'Attending university class' },
  study: { id: 'study', name: 'Study', description: 'Deep focus study session' },
  exam: { id: 'exam', name: 'Exam', description: 'Exams in progress — silent mode' },
  lab: { id: 'lab', name: 'Lab', description: 'University lab experiment/session' },
  meeting: { id: 'meeting', name: 'Meeting', description: 'In a meeting or project discussion' },
  coding: { id: 'coding', name: 'Coding', description: 'Deep programming & software work' },
  dnd: { id: 'dnd', name: 'DND', description: 'Do Not Disturb / Digital Detox' },
  prayer: { id: 'prayer', name: 'Prayer', description: 'Prayer / Namaz / Jummah' },
  dining: { id: 'dining', name: 'Dining', description: 'Eating lunch/dinner or family meal' },
  resting: { id: 'resting', name: 'Resting', description: 'Sick or resting at home' },
  driving: { id: 'driving', name: 'Driving', description: 'Driving or commuting' },
  workout: { id: 'workout', name: 'Gym', description: 'Working out at gym / exercise' },
  gaming: { id: 'gaming', name: 'Gaming', description: 'Gaming or esports session' },
  travel: { id: 'travel', name: 'Travel', description: 'Travelling or on a vacation/tour' },
  medical: { id: 'medical', name: 'Medical', description: 'At doctor appointment or hospital' },
  rainy: { id: 'rainy', name: 'Rainy/Jam', description: 'Stuck in heavy rain or traffic jam' },
  party: { id: 'party', name: 'Party', description: 'At a wedding, party or event' },
  teabreak: { id: 'teabreak', name: 'Tea Break', description: 'Short 10-min tea/coffee break' },
  chores: { id: 'chores', name: 'Chores', description: 'Doing house chores or cleaning' },
  oncall: { id: 'oncall', name: 'On Call', description: 'On a phone call with someone' },
  charging: { id: 'charging', name: 'Charging', description: 'Phone charging away from hands' },
  reading: { id: 'reading', name: 'Reading', description: 'Reading a book or novel' },
  outdoors: { id: 'outdoors', name: 'Outdoors', description: 'Outdoors, park or camping' },
  thinking: { id: 'thinking', name: 'Thinking', description: 'Deep thinking & strategy planning' },
  office: { id: 'office', name: 'At Office', description: 'Working at the office' },
  focus: { id: 'focus', name: 'Focus Work', description: 'Concentrating on urgent work' },
  presentation: { id: 'presentation', name: 'Presentation', description: 'Giving a presentation or demo' },
  onlinemeeting: { id: 'onlinemeeting', name: 'Online Meet', description: 'In an online call' },
  lunch: { id: 'lunch', name: 'Lunch Break', description: 'Out for lunch' },
  deadline: { id: 'deadline', name: 'Deadline', description: 'Working against a deadline' },
  wfh: { id: 'wfh', name: 'Work From Home', description: 'Working from home' },
  leave: { id: 'leave', name: 'On Leave', description: 'On leave from work' }
};

export const EMERGENCY_KEYWORDS = [
  'emergency', 'urgent', 'জরুরি', 'জরুরী', 'বিপদ', 'অসুস্থ', 'হাসপাতাল', 'call de', 'call me', 'kol de', 'kol me'
];

export function isEmergencyMessage(text = '') {
  const normalized = text.toLowerCase();
  return EMERGENCY_KEYWORDS.some((kw) => normalized.includes(kw));
}

// What the owner is doing, by their priority order (default: a mode set by
// hand, then the calendar, then the schedule's mode). `events` come from
// services/calendar.js; without them only locally saved events are looked at.
export function getCurrentActivity(settings = {}, db = null, now = new Date(), events = null) {
  const timezone = settings.timezone || config.timezone;
  const known = events || (db ? getUpcomingEvents(db, 2).map(normalizeLocalEvent) : []);
  const result = resolveAvailability({ ...settings, timezone }, known, now);

  if (result.source === 'calendar') {
    // Only the privacy-filtered label goes any further than this.
    const label = publicLabel(result.event, settings);
    const endTime = formatTime(result.freeAt, timezone, now);
    return {
      priority: 2,
      type: 'calendar',
      mode: 'calendar',
      title: label,
      category: result.category,
      startTime: formatTime(result.event.start, timezone, now),
      endTime,
      endsAt: result.freeAt.toISOString(),
      details: `${label} until ${endTime}`
    };
  }

  if (result.mode !== 'normal') {
    const modeInfo = MODES[result.mode] || MODES.normal;
    return {
      priority: result.source === 'manual' ? 1 : 3,
      type: 'mode',
      source: result.source,
      mode: result.mode,
      title: modeInfo.name,
      info: modeInfo,
      details: modeInfo.description
    };
  }

  return {
    priority: 4,
    type: 'normal',
    mode: 'normal',
    title: 'Normal',
    info: MODES.normal,
    details: 'Normal Assistant Mode. Away from phone right now.'
  };
}

export function getActiveModeDetails(settings, db = null, now = new Date()) {
  const activity = getCurrentActivity(settings, db, now);
  if (activity.type === 'calendar') {
    return {
      mode: 'calendar',
      info: { id: 'calendar', name: 'Calendar Event', description: activity.details },
      details: activity.details,
      activity
    };
  }
  const modeInfo = MODES[activity.mode] || MODES.normal;
  return {
    mode: activity.mode,
    info: modeInfo,
    details: modeInfo.description,
    activity
  };
}

const fillOwner = (text, settings) => text.replaceAll('{owner}', () => settings.effectiveOwnerName || 'the owner');

export function getActivitySystemInstruction(activity, settings = {}) {
  // "Away from the phone" is a personal note; a business only mentions a mode
  // or calendar entry that was actually chosen.
  if (settings.isBusiness && (!activity || (activity.type === 'mode' && activity.mode === 'normal'))) return '';
  let text = activityTemplate(activity, settings);
  if (activity?.type === 'mode' && settings.modeUntil) {
    const time = new Date(settings.modeUntil).toLocaleTimeString('en-US', {
      timeZone: settings.timezone || config.timezone,
      hour: 'numeric',
      minute: '2-digit'
    });
    text += `\nMention that {owner} expects to be free after ${time}.`;
  }
  return fillOwner(text, settings);
}

function activityTemplate(activity, settings) {
  if (!activity) {
    return 'CURRENT STATUS & INSTRUCTION: Normal Assistant Mode. {owner} is away from the phone right now.';
  }

  if (activity.type === 'calendar') {
    return (
      'CURRENT STATUS & INSTRUCTION (from the calendar):\n' +
      `{owner} is ${activity.title} right now and expects to be free after ${activity.endTime}.\n` +
      'Tell the sender this politely and when to expect {owner}. Add no other calendar detail and make no promises.'
    );
  }

  // Fallback to mode instruction
  return getModeSystemInstruction({ mode: activity.mode }, settings);
}


export function getModeSystemInstruction(modeDetails, settings = {}) {
  return fillOwner(modeTemplate(modeDetails, settings), settings);
}

function modeTemplate(modeDetails, settings) {
  const { mode } = modeDetails;

  const customKey = `modePrompt_${mode}`;
  if (settings && settings[customKey]) {
    return `CURRENT MODE INSTRUCTION (${mode.toUpperCase()} MODE):\n${settings[customKey]}`;
  }

  switch (mode) {
    case 'sleep':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is currently SLEEPING (Sleep Mode).\n' +
        'Inform the sender warmly that {owner} is asleep and will reply in the morning.\n' +
        'If it is an URGENT emergency, tell them to reply with the word "EMERGENCY" to alert {owner}.'
      );
    case 'home':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is AT HOME / HOMETOWN spending time with family.\n' +
        'Inform the sender warmly that {owner} is at home with family and will reply when free.'
      );
    case 'commute':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is COMMUTING (on bus, train or in transit).\n' +
        'Inform the sender politely that {owner} is in transit/on the move and will check messages after reaching.'
      );
    case 'shopping':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is SHOPPING / AT THE MARKET.\n' +
        'Inform the sender politely that {owner} is out shopping and will check messages after finishing.'
      );
    case 'adda':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is HANGING OUT / ADDA WITH FRIENDS.\n' +
        'Inform the sender in a friendly tone that {owner} is hanging out with friends and will reply shortly.'
      );
    case 'movie':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is WATCHING A MOVIE / SHOW.\n' +
        'Inform the sender politely that {owner} is watching a movie and will reply after the show ends.'
      );
    case 'barber':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is AT THE SALON / BARBER.\n' +
        'Inform the sender politely that {owner} is at the salon and will check messages soon.'
      );
    case 'errands':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is OUT RUNNING PERSONAL ERRANDS.\n' +
        'Inform the sender politely that {owner} is busy outside with errands and will reply after returning.'
      );
    case 'lowbat':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner}\'s PHONE BATTERY IS VERY LOW.\n' +
        'Inform the sender that {owner}\'s phone is about to die/charging, so responses might be delayed until charged.'
      );
    case 'medical':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is AT A MEDICAL APPOINTMENT / HOSPITAL.\n' +
        'Inform the sender politely that {owner} is at a doctor appointment/hospital and will reply when free.'
      );
    case 'rainy':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is STUCK IN HEAVY RAIN / TRAFFIC JAM.\n' +
        'Inform the sender politely that {owner} is stuck in rain/traffic and will check messages after getting to safety.'
      );
    case 'party':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is AT A WEDDING / PARTY / EVENT.\n' +
        'Inform the sender politely that {owner} is attending an event/party and will reply after the event.'
      );
    case 'teabreak':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is ON A SHORT TEA BREAK.\n' +
        'Inform the sender warmly that {owner} is taking a 10-min tea break and will reply shortly.'
      );
    case 'chores':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is BUSY WITH HOUSE CHORES / CLEANING.\n' +
        'Inform the sender politely that {owner} is busy with house chores and will check messages after finishing.'
      );
    case 'oncall':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is ON ANOTHER PHONE CALL.\n' +
        'Inform the sender politely that {owner} is currently on a phone call and will reply after hanging up.'
      );
    case 'charging':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner}\'s PHONE IS CHARGING AWAY.\n' +
        'Inform the sender that {owner}\'s phone is charging in another room and they will check messages when back at the desk.'
      );
    case 'reading':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is READING A BOOK / NOVEL.\n' +
        'Inform the sender politely that {owner} is quietly reading and will reply after taking a break.'
      );
    case 'outdoors':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is OUTDOORS / AT A PARK.\n' +
        'Inform the sender warmly that {owner} is outdoors enjoying nature and will reply when back.'
      );
    case 'thinking':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is BRAINSHORMING / STRATEGY THINKING.\n' +
        'Inform the sender politely that {owner} is deep in thought/planning and will get back to them when free.'
      );
    case 'class':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is currently in CLASS.\n' +
        'Inform the sender politely that {owner} is attending class right now and will check messages once class ends.'
      );
    case 'study':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is in FOCUS / STUDY MODE.\n' +
        'Politely inform the sender that {owner} is currently studying/focusing and will get back to them when free.'
      );
    case 'exam':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} has EXAMS today.\n' +
        'Politely inform the sender that {owner} is currently taking exams and will reply after exams are completed.'
      );
    case 'lab':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is currently in a UNIVERSITY LAB SESSION.\n' +
        'Inform the sender politely that {owner} is conducting a lab experiment and cannot respond immediately.'
      );
    case 'meeting':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is in an IMPORTANT MEETING.\n' +
        'Inform the sender politely that {owner} is in a meeting and will reply as soon as the meeting finishes.'
      );
    case 'coding':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is in DEEP CODING MODE.\n' +
        'Politely inform the sender that {owner} is programming/debugging and will check messages after completing the sprint.'
      );
    case 'dnd':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is in DO NOT DISTURB / DIGITAL DETOX.\n' +
        'Politely inform the sender that {owner} is away from screens right now. Ask them to leave a message.'
      );
    case 'prayer':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is currently in PRAYER / NAMAZ.\n' +
        'Inform the sender warmly that {owner} is praying right now and will reply right after prayer.'
      );
    case 'dining':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is currently HAVING DINNER / MEAL.\n' +
        'Inform the sender warmly that {owner} is eating and will reply after finishing the meal.'
      );
    case 'resting':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is RESTING / UNWELL.\n' +
        'Inform the sender warmly that {owner} is resting and will reach out when feeling better.'
      );
    case 'driving':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is DRIVING / COMMUTING.\n' +
        'Politely inform the sender that {owner} is driving and will check messages after reaching the destination safely.'
      );
    case 'workout':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is AT THE GYM / WORKING OUT.\n' +
        'Inform the sender that {owner} is exercising and will reply after the workout.'
      );
    case 'gaming':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is in a GAMING / CHILL SESSION.\n' +
        'Inform the sender in a friendly tone that {owner} is gaming and will reply shortly.'
      );
    case 'travel':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is TRAVELLING / ON TOUR.\n' +
        'Inform the sender warmly that {owner} is traveling and responses might be slightly delayed.'
      );
    case 'office':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is AT THE OFFICE working.\n' +
        'Inform the sender politely that {owner} is busy with office work and will reply when free.'
      );
    case 'focus':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is doing FOCUSED WORK.\n' +
        'Inform the sender politely that {owner} is concentrating on important work and will reply later.'
      );
    case 'presentation':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is in a PRESENTATION.\n' +
        'Inform the sender politely that {owner} is presenting right now and will reply after it ends.'
      );
    case 'onlinemeeting':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is in an ONLINE MEETING.\n' +
        'Inform the sender politely that {owner} is on a video call and will reply after the meeting.'
      );
    case 'lunch':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is on a LUNCH BREAK.\n' +
        'Inform the sender politely that {owner} is having lunch and will reply shortly.'
      );
    case 'deadline':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is working on a DEADLINE.\n' +
        'Inform the sender politely that {owner} has a deadline today, so replies may be delayed.'
      );
    case 'wfh':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is WORKING FROM HOME.\n' +
        'Inform the sender politely that {owner} is working from home and busy with office tasks.'
      );
    case 'leave':
      return (
        'CURRENT STATUS & INSTRUCTION: {owner} is ON LEAVE.\n' +
        'Inform the sender politely that {owner} is on leave and will respond after returning.'
      );
    case 'normal':
    default:
      return 'CURRENT STATUS & INSTRUCTION: Normal Assistant Mode. {owner} is away from the phone right now.';
  }
}

export default {
  MODES,
  EMERGENCY_KEYWORDS,
  isEmergencyMessage,
  getCurrentActivity,
  getActiveModeDetails,
  getModeSystemInstruction,
  getActivitySystemInstruction
};
