// Colours are CSS variables (see src/index.css) so one set of class names serves
// both the light theme and the black dark theme.
const token = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        page: token('page'),
        card: token('card'),
        soft: token('soft'),
        line: token('line'),
        ink: token('ink'),
        muted: token('muted'),
        brand: token('brand'),
        saffron: token('saffron'),
        accent: {
          DEFAULT: token('accent'),
          strong: token('accent-strong'),
          hover: token('accent-hover')
        }
      },
      fontFamily: {
        // Both are variables so the signed-in app can use its own faces (index.css).
        sans: ['var(--font-sans)', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        // Large headlines only, never labels or buttons.
        display: ['var(--font-display)', 'ui-serif', 'Georgia', 'serif'],
        bengali: ['"Noto Sans Bengali"', 'ui-sans-serif', 'sans-serif']
      },
      boxShadow: {
        card: '0 1px 2px rgb(0 0 0 / 0.04)',
        lift: '0 8px 24px rgb(0 0 0 / 0.08)',
        // Kept as names so old classes stay valid; no coloured glow.
        glow: 'none',
        'glow-sm': 'none'
      },
      transitionTimingFunction: {
        DEFAULT: 'cubic-bezier(0.22, 1, 0.36, 1)'
      },
      transitionDuration: {
        DEFAULT: '160ms'
      },
      keyframes: {
        bloom: {
          '0%': { transform: 'scale(0.85)', opacity: '0.6' },
          '50%': { transform: 'scale(1.05)', opacity: '1' },
          '100%': { transform: 'scale(1)', opacity: '1' }
        },
        rise: {
          '0%': { transform: 'translateY(8px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' }
        },
        fall: {
          '0%': { transform: 'translateY(-10vh) rotate(0deg)', opacity: '0' },
          '10%': { opacity: '1' },
          '100%': { transform: 'translateY(110vh) rotate(540deg)', opacity: '0' }
        },
        twinkle: {
          '0%, 100%': { opacity: '0.2' },
          '50%': { opacity: '1' }
        }
      },
      animation: {
        bloom: 'bloom 2.4s ease-in-out infinite',
        twinkle: 'twinkle 3s ease-in-out infinite',
        rise: 'rise 0.4s cubic-bezier(0.22, 1, 0.36, 1) both',
        fall: 'fall 14s linear infinite'
      }
    }
  },
  plugins: []
};
