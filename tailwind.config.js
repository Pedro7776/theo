/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        cream: '#FAF6F0',
        cream2: '#F3ECE1',
        sage: '#7FB086',
        blush: '#F4A6B8',
        cocoa: '#6B4F3A',
      },
      fontFamily: {
        round: ['Nunito', 'ui-rounded', '"SF Pro Rounded"', 'Quicksand', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        soft: '0 6px 20px rgba(107, 79, 58, 0.16)',
        pill: '0 3px 0 rgba(107, 79, 58, 0.18), 0 8px 18px rgba(107, 79, 58, 0.14)',
      },
    },
  },
  plugins: [],
};
