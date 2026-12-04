// A phone showing a WhatsApp chat, for the landing page pictures. It follows
// the site theme: WhatsApp's light look in light mode, its dark look in dark
// mode. Colours are WhatsApp's own, so they are fixed values, not site tokens.
import { useEffect, useRef, useState } from 'react';
import { tr } from '../lib/i18n.js';

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// Shows messages one by one the first time the phone scrolls into view.
// Returns how many are visible and a function to play it again.
export function usePlayOnView(ref, count, stepMs = 900) {
  const [shown, setShown] = useState(() => (reducedMotion() ? count : 0));
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (reducedMotion()) {
      setShown(count);
      return undefined;
    }
    let timers = [];
    let started = false;
    const start = () => {
      if (started) return;
      started = true;
      setShown(0);
      for (let i = 1; i <= count; i += 1) timers.push(setTimeout(() => setShown(i), 400 + i * stepMs));
    };
    const el = ref.current;
    if (!el || !('IntersectionObserver' in window)) {
      start();
      return () => timers.forEach(clearTimeout);
    }
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && start(), { threshold: 0.35 });
    io.observe(el);
    return () => {
      io.disconnect();
      timers.forEach(clearTimeout);
      timers = [];
    };
  }, [ref, count, stepMs, run]);

  return { shown, done: shown >= count, replay: () => setRun((r) => r + 1) };
}

export function ReadTicks() {
  return (
    <svg viewBox="0 0 16 11" className="h-[11px] w-4 text-[#53BDEB]" fill="currentColor" aria-hidden="true">
      <path d="M11.07.65 4.6 7.13 2.1 4.62.9 5.83l3.7 3.7L12.27 1.85zM14.9.65 8.43 7.13l-.67-.67-1.2 1.2 1.87 1.87L16.1 1.85z" />
    </svg>
  );
}

// One message. `out` is a message sent from this phone (green, on the right).
export function Bubble({ out, sender, time, children, className = '' }) {
  return (
    <div
      className={`max-w-[86%] rounded-lg px-2.5 py-1.5 text-[14px] leading-snug shadow-[0_1px_0.5px_rgb(0_0_0_/_0.13)] ${
        out ? 'rounded-tr-none bg-[#D9FDD3] dark:bg-[#005C4B]' : 'rounded-tl-none bg-white dark:bg-[#202C33]'
      } ${className}`}
    >
      {sender && <p className="mb-0.5 text-[11px] font-semibold text-[#B54708] dark:text-[#FDBA74]">{sender}</p>}
      {children}
      {time && (
        <p className="mt-0.5 flex items-center justify-end gap-1 text-[11px] tabular-nums text-[#54656F] dark:text-[#8696A0]">
          {time}
          {out && <ReadTicks />}
        </p>
      )}
    </div>
  );
}

export function DayChip({ children }) {
  return <p className="mx-auto w-fit rounded-md bg-white/80 px-2 py-0.5 text-[11px] text-[#54656F] shadow-sm dark:bg-[#182229] dark:text-[#8696A0]">{children}</p>;
}

// The phone itself: frame, status bar, chat header, wallpaper and, if given, a message box.
export function PhoneFrame({ time, avatar, name, status, composer, children, className = '' }) {
  return (
    <div className={`rounded-[52px] bg-[#0A0A0D] p-[10px] shadow-lift ring-1 ring-line ${className}`}>
      <div className="overflow-hidden rounded-[42px] bg-[#EFEAE2] text-[#111B21] dark:bg-[#0B141A] dark:text-[#E9EDEF]">
        <div className="flex items-center justify-between bg-white px-7 pb-1 pt-3 text-[12px] font-semibold tabular-nums dark:bg-[#202C33]">
          <span>{time}</span>
          <span className="h-[22px] w-[86px] rounded-full bg-[#0A0A0D]" aria-hidden="true" />
          <span className="h-2.5 w-4 rounded-[3px] border border-current opacity-70" aria-hidden="true" />
        </div>
        <div className="flex items-center gap-3 border-b border-black/5 bg-white px-4 pb-3 pt-2 dark:border-white/5 dark:bg-[#202C33]">
          <svg viewBox="0 0 24 24" className="h-5 w-5 text-[#54656F] dark:text-[#AEBAC1]" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M15 18l-6-6 6-6" />
          </svg>
          {avatar}
          <div className="min-w-0 flex-1 leading-tight">
            <p className="truncate text-[15px] font-semibold">{name}</p>
            <p className="truncate text-[12px] text-[#54656F] dark:text-[#8696A0]">{status}</p>
          </div>
        </div>
        {children}
        {composer && (
          <div className="flex items-center gap-2 px-2.5 pb-5 pt-2" aria-hidden="true">
            <div className="flex h-10 min-w-0 flex-1 items-center rounded-full bg-white px-4 text-[14px] text-[#667781] shadow-[0_1px_0.5px_rgb(0_0_0_/_0.13)] dark:bg-[#202C33] dark:text-[#8696A0]">
              <span className="truncate">{composer}</span>
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#00A884] text-white">
              <svg viewBox="0 0 24 24" className="ml-0.5 h-[18px] w-[18px]" fill="currentColor">
                <path d="M3.4 20.4 21 12 3.4 3.6 3.4 10l12.6 2-12.6 2z" />
              </svg>
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export function ReplayButton({ onClick }) {
  return (
    <button type="button" onClick={onClick} className="shrink-0 rounded-md px-2 py-1 text-sm text-ink underline-offset-4 transition-colors hover:text-accent-strong hover:underline">
      {tr('Play again')}
    </button>
  );
}
