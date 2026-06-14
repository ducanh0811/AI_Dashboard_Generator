import type { Config } from 'tailwindcss';

export default {
  content: [
    './src/**/*.tsx',
    './src/**/*.ts',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['var(--font-sans)', 'sans-serif'],
      },
    },
  },
  plugins: [],
} satisfies Config;
