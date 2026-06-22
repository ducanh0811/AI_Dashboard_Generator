import type { Config } from 'tailwindcss';

export default {
  content: [
    './src/**/*.tsx',
    './src/**/*.ts',
  ],
  darkMode: 'class',
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-sans)', 'sans-serif'],
      },
      colors: {
        surface: {
          0: 'var(--surface-0)',
          1: 'var(--surface-1)',
          2: 'var(--surface-2)',
          3: 'var(--surface-3)',
          4: 'var(--surface-4)',
        },
        on: {
          surface: 'var(--on-surface)',
          'surface-dim': 'var(--on-surface-dim)',
          'surface-faint': 'var(--on-surface-faint)',
        },
        accent: {
          DEFAULT: 'var(--accent)',
          hover: 'var(--accent-hover)',
          faint: 'var(--accent-faint)',
        },
      },
    },
  },
  plugins: [],
} satisfies Config;