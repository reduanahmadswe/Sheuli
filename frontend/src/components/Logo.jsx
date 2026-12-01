// The Sheuli mark: a night-jasmine (শিউলি) flower, white twisted petals around
// a saffron centre, on a flat night-ink tile. Same drawing as
// public/brand/sheuli-mark.svg.
const PETAL =
  'M32 32C31.2 25.5 30.6 18.6 30.8 12.6C30.9 9.9 33.4 8.9 35 10.4L35.9 11.2L37 10.6C38.9 9.8 41 11.4 40.8 13.9C40.2 20.6 36.6 27.4 32 32Z';
const ANGLES = [0, 60, 120, 180, 240, 300];

export default function Logo({ size = 40, className = '', title }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      <rect width="64" height="64" rx="16" fill="#1E1B4B" />
      <g fill="#FFFFFF">
        {ANGLES.map((deg) => (
          <path key={deg} d={PETAL} transform={deg ? `rotate(${deg} 32 32)` : undefined} />
        ))}
      </g>
      <circle cx="32" cy="32" r="4.4" fill="#F97316" />
    </svg>
  );
}

// Logo + "Sheuli" wordmark in the interface family, optionally with a small line under it.
export function Brand({ size = 36, tagline, className = '' }) {
  return (
    <span className={`flex items-center gap-2.5 ${className}`}>
      <Logo size={size} />
      <span className="flex flex-col">
        <span className="text-lg font-semibold leading-none text-brand">Sheuli</span>
        {tagline && <span className="mt-1 text-xs leading-none text-muted">{tagline}</span>}
      </span>
    </span>
  );
}
