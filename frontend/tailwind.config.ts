import type { Config } from 'tailwindcss';

// Map legacy utility colors by their role: dark surfaces and light text.
// Brand gold and chart series keep their original identity.
const neutrals = ['gray', 'slate', 'zinc', 'neutral', 'stone'];
const neutralBackgrounds = Object.fromEntries(neutrals.map(name => [name, {
  50: 'var(--ph-bg)', 100: 'var(--ph-neutral-bg)', 200: 'var(--ph-line-soft)',
  300: 'var(--ph-line)', 400: '#555963', 500: '#656a75', 600: '#464b55',
  700: '#30343c', 800: 'var(--ph-surface)', 900: 'var(--ph-navy)', 950: '#070809',
}]));
const neutralText = Object.fromEntries(neutrals.map(name => [name, {
  400: 'var(--ph-subtle)', 500: 'var(--ph-muted)', 600: '#c1c3ca',
  700: '#d3d4da', 800: '#e3e3e7', 900: 'var(--ph-ink)', 950: 'var(--ph-ink)',
}]));
const neutralBorders = Object.fromEntries(neutrals.map(name => [name, {
  50: 'var(--ph-line-soft)', 100: 'var(--ph-line-soft)', 200: 'var(--ph-line)',
  300: '#4a4e57', 400: '#606570',
}]));
const statusTones = { red: 'danger', rose: 'danger', orange: 'warning', amber: 'warning', yellow: 'warning', green: 'success', emerald: 'success', teal: 'success', cyan: 'info', sky: 'info', blue: 'info', indigo: 'info', violet: 'info', purple: 'info' };
const statusBackgrounds = Object.fromEntries(Object.entries(statusTones).map(([name, tone]) => [name,
  Object.fromEntries([50, 100, 200].map(level => [level, `var(--ph-${tone}-bg)`])),
]));
const statusText = Object.fromEntries(Object.entries(statusTones).map(([name, tone]) => [name,
  Object.fromEntries([400, 500, 600, 700, 800, 900].map(level => [level, `var(--ph-${tone})`])),
]));

// Identidad de marca: nunca repetir estos valores sueltos en el código,
// siempre a través de las clases dorado/tinta/crema (bg-dorado,
// text-tinta, etc.) — así un cambio de paleta se hace en un solo lugar.
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        dorado: 'rgb(var(--ph-gold-rgb) / <alpha-value>)',
        tinta: 'rgb(var(--ph-tinta-rgb) / <alpha-value>)',
        crema: 'rgb(var(--ph-bg-rgb) / <alpha-value>)',
      },
      backgroundColor: {
        white: 'rgb(var(--ph-surface-rgb) / <alpha-value>)',
        tinta: 'rgb(11 12 14 / <alpha-value>)',
        ...neutralBackgrounds,
        ...statusBackgrounds,
      },
      textColor: { ...neutralText, ...statusText },
      borderColor: neutralBorders,
      divideColor: neutralBorders,
      keyframes: {
        fadeIn: {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
      },
      animation: {
        'fade-in': 'fadeIn 400ms ease-out',
      },
    },
  },
  plugins: [],
} satisfies Config;
