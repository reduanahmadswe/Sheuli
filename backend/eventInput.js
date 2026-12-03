// Checks an event sent by the dashboard. `partial` is for edits.
export function cleanEventInput(body = {}, { partial = false } = {}) {
  const value = {};
  if (body.title !== undefined || !partial) {
    const title = String(body.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!title) return { error: 'Give the event a title.' };
    value.title = title;
  }
  if (body.location !== undefined) value.location = String(body.location ?? '').trim().slice(0, 200);
  if (body.calendarId) value.calendarId = String(body.calendarId).slice(0, 300);
  const hasTimes = body.start !== undefined || body.end !== undefined;
  if (hasTimes || !partial) {
    const start = new Date(body.start);
    const end = new Date(body.end);
    if (!body.start || !body.end || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return { error: 'Choose a start and end time.' };
    if (end <= start) return { error: 'The end must be after the start.' };
    if (end - start > 14 * 24 * 3600 * 1000) return { error: 'An event can be at most 14 days long.' };
    value.start = start;
    value.end = end;
  }
  if (!Object.keys(value).some((k) => k !== 'calendarId')) return { error: 'Nothing to change.' };
  return { value };
}
