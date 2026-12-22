/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      // Tailwind's default scale stops at 2xl (1536px) — AppShell's main
      // container already authored a 3xl:max-w-[2200px] step for very
      // wide/ultrawide monitors, but with no 3xl screen defined that
      // class was a silent no-op. 1920px is the real-world "ultrawide"
      // threshold the extra expansion was meant for.
      screens: {
        '3xl': '1920px',
      },
      fontFamily: {
        display: ['Lora', 'Georgia', 'serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      colors: {
        // The values live in index.css, one set for dark and one for light. "paper" is the neutral
        // scale (50 is the page, 900 the text), "moss" the accent, "ember" a warm second accent.
        paper: {
          50: 'rgb(var(--paper-50) / <alpha-value>)',
          100: 'rgb(var(--paper-100) / <alpha-value>)',
          200: 'rgb(var(--paper-200) / <alpha-value>)',
          300: 'rgb(var(--paper-300) / <alpha-value>)',
          400: 'rgb(var(--paper-400) / <alpha-value>)',
          500: 'rgb(var(--paper-500) / <alpha-value>)',
          600: 'rgb(var(--paper-600) / <alpha-value>)',
          700: 'rgb(var(--paper-700) / <alpha-value>)',
          800: 'rgb(var(--paper-800) / <alpha-value>)',
          900: 'rgb(var(--paper-900) / <alpha-value>)',
        },
        moss: {
          50: 'rgb(var(--moss-50) / <alpha-value>)',
          100: 'rgb(var(--moss-100) / <alpha-value>)',
          200: 'rgb(var(--moss-200) / <alpha-value>)',
          300: 'rgb(var(--moss-300) / <alpha-value>)',
          400: 'rgb(var(--moss-400) / <alpha-value>)',
          500: 'rgb(var(--moss-500) / <alpha-value>)',
          600: 'rgb(var(--moss-600) / <alpha-value>)',
          700: 'rgb(var(--moss-700) / <alpha-value>)',
          800: 'rgb(var(--moss-800) / <alpha-value>)',
          900: 'rgb(var(--moss-900) / <alpha-value>)',
        },
        ember: {
          400: 'rgb(var(--ember-400) / <alpha-value>)',
          500: 'rgb(var(--ember-500) / <alpha-value>)',
          600: 'rgb(var(--ember-600) / <alpha-value>)',
        },
        chart: {
          'bar': 'rgb(var(--chart-bar) / <alpha-value>)',
          'bar-hover': 'rgb(var(--chart-bar-hover) / <alpha-value>)',
        },
        // Text printed on book art and wood, the same in both themes.
        cream: { DEFAULT: '#FBF8F3', dim: '#F4EEE3' },
        // "wood" — the bookcase chrome for the Shelves view (T-016 UI):
        // frame/plank tones, not used anywhere else in the app.
        wood: {
          200: '#C9A877',
          400: '#9C6B3E',
          600: '#7A4E2B',
          700: '#5E3A20',
          900: '#3B2417',
        },
      },
      boxShadow: {
        card: '0 1px 2px rgba(0, 0, 0, 0.18), 0 6px 16px rgba(0, 0, 0, 0.12)',
        plank: '0 3px 6px rgba(59, 36, 23, 0.35)',
      },
    },
  },
  plugins: [],
};
