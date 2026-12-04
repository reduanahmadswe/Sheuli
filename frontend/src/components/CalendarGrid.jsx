import { useEffect, useRef } from 'react';
import { dayKey, eventsOfDay, formatKey, placeInColumns } from '../lib/calendarDays.js';
import { tr, dateLocale } from '../lib/i18n.js';

const HOUR = 48; // pixels
const HOURS = Array.from({ length: 24 }, (_, h) => h);

const tone = (event) =>
  event.source === 'local'
    ? 'border-saffron bg-saffron/20 text-ink hover:bg-saffron/30'
    : 'border-sky-500 bg-sky-500/20 text-ink hover:bg-sky-500/30';

const hourLabel = (h) => new Date(2020, 0, 1, h).toLocaleTimeString(dateLocale, { hour: 'numeric' });
const clock = (iso, timezone) => new Date(iso).toLocaleTimeString(dateLocale, { timeZone: timezone, hour: 'numeric', minute: '2-digit' });
const label = (e) => e.title || tr('(no title)');

function DayHeading({ day, today, onDay }) {
  const isToday = day === today;
  return (
    <button type="button" onClick={() => onDay(day)} className="flex min-w-0 flex-col items-center gap-0.5 py-2 hover:bg-soft">
      <span className="text-[11px] font-semibold uppercase text-muted">{formatKey(day, dateLocale, { weekday: 'short' })}</span>
      <span className={`flex h-8 w-8 items-center justify-center rounded-full text-sm font-semibold ${isToday ? 'bg-accent text-white' : 'text-ink'}`}>
        {formatKey(day, dateLocale, { day: 'numeric' })}
      </span>
    </button>
  );
}

// Day and week: hours down the side, one column per day.
export function TimeGrid({ days, events, timezone, onDay, onSlot, onEvent }) {
  const scroller = useRef(null);
  const today = dayKey(new Date(), timezone);
  const now = new Date();
  const nowMinutes = days.includes(today)
    ? eventsOfDay([{ start: now.toISOString(), end: new Date(now.getTime() + 1000).toISOString() }], today, timezone)[0]?.top
    : null;

  // Open on the working day rather than at midnight.
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 7 * HOUR;
  }, [days[0], days.length]);

  const perDay = days.map((day) => eventsOfDay(events, day, timezone));
  const columns = { gridTemplateColumns: `3.5rem repeat(${days.length}, minmax(0, 1fr))` };

  return (
    <div className="overflow-x-auto rounded-2xl border border-line bg-card">
      <div className={days.length > 1 ? 'min-w-[640px]' : ''}>
        <div className="grid border-b border-line pr-2" style={columns}>
          <span />
          {days.map((day) => (
            <DayHeading key={day} day={day} today={today} onDay={onDay} />
          ))}
        </div>
        {perDay.some((list) => list.some((x) => x.allDay)) && (
          <div className="grid border-b border-line pr-2" style={columns}>
            <span className="py-1 pr-2 text-right text-[11px] text-muted">{tr('All day')}</span>
            {perDay.map((list, i) => (
              <div key={days[i]} className="min-w-0 space-y-1 border-l border-line p-1">
                {list.filter((x) => x.allDay).map(({ event }) => (
                  <button key={`${event.calendarId || ''}${event.id}`} type="button" onClick={() => onEvent(event)} className={`block w-full truncate rounded border-l-4 px-1.5 py-0.5 text-left text-xs font-semibold ${tone(event)}`}>
                    {label(event)}
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
        <div ref={scroller} className="max-h-[60vh] min-h-[360px] overflow-y-auto pr-2">
          <div className="grid" style={columns}>
            <div>
              {HOURS.map((h) => (
                <div key={h} style={{ height: HOUR }} className="relative">
                  {h > 0 && <span className="absolute -top-2 right-2 whitespace-nowrap text-[11px] text-muted">{hourLabel(h)}</span>}
                </div>
              ))}
            </div>
            {perDay.map((list, i) => (
              <div key={days[i]} className="relative min-w-0 border-l border-line">
                {HOURS.map((h) => (
                  <button
                    key={h}
                    type="button"
                    aria-label={`${tr('New event')} ${formatKey(days[i], dateLocale, { weekday: 'long', day: 'numeric', month: 'long' })} ${hourLabel(h)}`}
                    onClick={() => onSlot(days[i], h)}
                    style={{ height: HOUR }}
                    className="block w-full border-b border-line/70 hover:bg-saffron/5"
                  />
                ))}
                {days[i] === today && nowMinutes != null && (
                  <div className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-red-500" style={{ top: (nowMinutes / 60) * HOUR }}>
                    <span className="absolute -left-1 -top-[3px] h-2 w-2 rounded-full bg-red-500" />
                  </div>
                )}
                {placeInColumns(list.filter((x) => !x.allDay)).map((x) => {
                  const height = Math.max(24, ((x.bottom - x.top) / 60) * HOUR - 2);
                  return (
                    <button
                      key={`${x.event.calendarId || ''}${x.event.id}`}
                      type="button"
                      onClick={() => onEvent(x.event)}
                      title={`${label(x.event)} · ${clock(x.event.start, timezone)} – ${clock(x.event.end, timezone)}`}
                      style={{ top: (x.top / 60) * HOUR, height, left: `${(x.column / x.columns) * 100}%`, width: `calc(${100 / x.columns}% - 2px)` }}
                      className={`absolute overflow-hidden rounded-md border-l-4 px-1.5 py-0.5 text-left text-xs leading-tight ${tone(x.event)}`}
                    >
                      <span className="block truncate font-semibold">{label(x.event)}</span>
                      {height > 34 && <span className="block truncate text-[11px] text-muted">{clock(x.event.start, timezone)} – {clock(x.event.end, timezone)}</span>}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function MonthGrid({ days, month, events, timezone, onDay, onEvent }) {
  const today = dayKey(new Date(), timezone);
  return (
    <div className="overflow-hidden rounded-2xl border border-line bg-card">
      <div className="grid grid-cols-7 border-b border-line">
        {days.slice(0, 7).map((day) => (
          <span key={day} className="py-2 text-center text-[11px] font-semibold uppercase text-muted">{formatKey(day, dateLocale, { weekday: 'short' })}</span>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((day) => {
          const list = eventsOfDay(events, day, timezone);
          return (
            <div key={day} className={`min-h-[72px] min-w-0 border-b border-r border-line p-1 sm:min-h-[104px] ${day.startsWith(month) ? '' : 'bg-soft/50'}`}>
              <button type="button" onClick={() => onDay(day)} className={`mx-auto flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${day === today ? 'bg-accent text-white' : day.startsWith(month) ? 'text-ink hover:bg-soft' : 'text-muted'}`}>
                {formatKey(day, dateLocale, { day: 'numeric' })}
              </button>
              <div className="mt-1 hidden space-y-0.5 sm:block">
                {list.slice(0, 3).map(({ event }) => (
                  <button key={`${event.calendarId || ''}${event.id}`} type="button" onClick={() => onEvent(event)} className={`block w-full truncate rounded border-l-4 px-1 text-left text-[11px] ${tone(event)}`}>
                    {label(event)}
                  </button>
                ))}
                {list.length > 3 && (
                  <button type="button" onClick={() => onDay(day)} className="block w-full text-left text-[11px] font-semibold text-muted">+{list.length - 3}</button>
                )}
              </div>
              {/* Phones have no room for names: dots, and the day opens on tap. */}
              {list.length > 0 && (
                <button type="button" onClick={() => onDay(day)} aria-label={tr('Events')} className="mt-1 flex w-full justify-center gap-0.5 sm:hidden">
                  {list.slice(0, 3).map(({ event }) => (
                    <span key={`${event.calendarId || ''}${event.id}`} className={`h-1.5 w-1.5 rounded-full ${event.source === 'local' ? 'bg-saffron' : 'bg-sky-500'}`} />
                  ))}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
