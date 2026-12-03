// <input type="datetime-local"> has no timezone; these read and write it in the
// owner's timezone, whatever the device is set to.
function offsetMs(date, timezone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: timezone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value])
  );
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - Math.floor(date.getTime() / 1000) * 1000;
}

export function inputToIso(value, timezone) {
  const asUtc = new Date(`${value}:00Z`);
  if (Number.isNaN(asUtc.getTime())) return '';
  return new Date(asUtc.getTime() - offsetMs(asUtc, timezone)).toISOString();
}

export function isoToInput(iso, timezone) {
  const date = new Date(iso);
  return new Date(date.getTime() + offsetMs(date, timezone)).toISOString().slice(0, 16);
}
