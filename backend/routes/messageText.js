// A message typed on the dashboard: trimmed, and neither empty nor huge.
export function cleanMessage(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  return text && text.length <= 2000 ? text : null;
}
