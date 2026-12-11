/** @type {import('tailwindcss').Config} — tokens carried over from the original CCTU SRC design */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        'surface-container': '#e5eeff', 'secondary-container': '#fecb00', 'on-secondary': '#ffffff',
        'primary-fixed': '#d5e3ff', 'outline-variant': '#c3c6d1', 'on-primary-fixed': '#001b3c',
        'surface-container-lowest': '#ffffff', 'surface-container-highest': '#d3e4fe',
        background: '#f8f9ff', 'on-surface': '#0b1c30', 'on-surface-variant': '#43474f',
        'on-primary-container': '#799dd6', 'primary-container': '#003366', 'secondary-fixed-dim': '#f1c100',
        'secondary-fixed': '#ffe08b', 'on-secondary-container': '#6e5700', 'tertiary-container': '#1a3455',
        primary: '#001e40', 'error-container': '#ffdad6', error: '#ba1a1a', surface: '#f8f9ff',
        'surface-container-high': '#dce9ff', 'surface-container-low': '#eff4ff', secondary: '#745b00',
        outline: '#737780', 'inverse-surface': '#213145',
      },
      borderRadius: { DEFAULT: '0.5rem', lg: '0.75rem', xl: '1rem', '2xl': '1.25rem' },
      fontFamily: { sans: ['Inter', 'system-ui', 'sans-serif'] },
      fontSize: {
        'headline-xl': ['clamp(1.75rem, 4.5vw, 2rem)', { lineHeight: '1.2', fontWeight: '700' }],
        'headline-lg': ['clamp(1.25rem, 4vw, 1.5rem)', { lineHeight: '1.3', fontWeight: '700' }],
        'title-md': ['clamp(1rem, 3.5vw, 1.125rem)', { lineHeight: '1.4', fontWeight: '600' }],
        'body-lg': ['0.9375rem', { lineHeight: '1.5' }],
      },
      keyframes: {
        rise: { '0%': { opacity: '0', transform: 'translateY(12px)' }, '100%': { opacity: '1', transform: 'translateY(0)' } },
        softPulse: { '0%,100%': { transform: 'scale(1)', opacity: '1' }, '50%': { transform: 'scale(0.96)', opacity: '0.92' } },
      },
      animation: { rise: 'rise .45s ease-out both', 'soft-pulse': 'softPulse 2.4s infinite ease' },
    },
  },
  plugins: [],
}
