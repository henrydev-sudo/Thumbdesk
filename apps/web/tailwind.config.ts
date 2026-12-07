import type { Config } from 'tailwindcss';

/** DIGINOVATE shared tokens with the ThumbDesk accent (docs/05-design-tokens.md). */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bg: '#0F1419',
        surface: '#171D24',
        'surface-2': '#1E2630',
        border: { DEFAULT: '#2A323C', strong: '#3A4552' },
        text: { DEFAULT: '#E8ECF1', 2: '#8B96A5', 3: '#5B6472' },
        accent: { DEFAULT: '#E040C8', hover: '#E65AD1', soft: 'rgba(224,64,200,0.12)' },
        'on-accent': '#0F1419',
        canvas: { ground: '#222222', panel: '#1B1B1B' },
        success: '#30A46C',
        warning: '#F0B429',
        danger: '#E5484D',
        info: '#4E80EE',
      },
      fontFamily: { sans: ['Inter', 'sans-serif'], mono: ['"JetBrains Mono"', 'monospace'] },
      fontSize: {
        xs: ['12px', '16px'],
        sm: ['13px', '18px'],
        base: ['14px', '20px'],
        lg: ['16px', '24px'],
        xl: ['20px', '28px'],
      },
      borderRadius: { DEFAULT: '6px', card: '10px' },
    },
  },
  plugins: [],
} satisfies Config;
