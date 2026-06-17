import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#0c0a09',
        ember: '#f97316',
        fog: '#e7e5e4',
        tide: '#0f766e'
      },
      boxShadow: {
        glow: '0 24px 80px rgba(249, 115, 22, 0.25)'
      }
    }
  },
  plugins: []
} satisfies Config;