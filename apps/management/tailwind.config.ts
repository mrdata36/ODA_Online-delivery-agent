import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      'app-bg': '#F5F7F6',
      bg: '#F5F7F6',
      surface: '#FFFFFF',
      sidebar: '#FFFFFF',
      'surface-2': '#F5F7F6',
      border: '#E5EAE8',
      'brand-primary': '#1A3C34',
      'brand-secondary': '#1A3C34',
      'brand-green': '#2E7D32',
      'brand-accent': '#B8430D',
      'brand-orange': '#B8430D',
      'brand-orange-dark': '#8F3309',
      'brand-gold': '#E5B80B',
      tint: '#E8F0EE',
      text: '#0F172A',
      ink: '#0F172A',
      'text-secondary': '#1E293B',
      'text-muted': '#526070',
      muted: '#526070',
      success: '#16A34A',
      warning: '#F59E0B',
      error: '#DC2626',
      gps: '#2563EB',
    },
    extend: {
      boxShadow: {
        card: '0 1px 3px rgba(0,0,0,0.04)',
      },
      fontFamily: {
        display: ['Poppins', 'Inter', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
    },
  },
} satisfies Config;
