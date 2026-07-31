/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        // White & Blue engineering palette
        brand: {
          DEFAULT: '#2563eb', // blue-600
          dark: '#1d4ed8',
          light: '#dbeafe',
          accent: '#38bdf8', // sky-400 highlight
        },
        status: {
          green: '#10b981',
          amber: '#f59e0b',
          red: '#ef4444',
          slate: '#64748b',
        },
      },
      backdropBlur: {
        xs: '2px',
      },
      boxShadow: {
        glass: '0 8px 32px 0 rgba(31, 66, 135, 0.12)',
      },
    },
  },
  plugins: [],
};
