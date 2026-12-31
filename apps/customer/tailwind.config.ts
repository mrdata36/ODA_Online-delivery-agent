import type { Config } from 'tailwindcss';

// Semantic tokens only — components must never hardcode hex values.
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      'brand-primary': '#B8430D', // Burnt Orange: CTA buttons & badges
      'brand-primary-dark': '#8F3309',
      'brand-secondary': '#1A3C34', // Deep Forest Teal: headers, active tabs, dark buttons
      'brand-leaf': '#144A06', // Deep Leaf Green: status pill text
      background: '#F5F7F6',
      surface: '#FFFFFF',
      text: '#1A3C34',
      muted: '#526070',
      border: '#E5EAE8',
      success: '#2E7D32', // Fresh Green
      warning: '#E5B80B', // Golden Yellow: ratings & dark-surface highlights only
      error: '#DC2626',
    },
    extend: { fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] } },
  },
} satisfies Config;
