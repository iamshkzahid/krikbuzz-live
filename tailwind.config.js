/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./client/index.html",
    "./client/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        cricket: {
          dark: '#0B132B',
          card: '#1C2541',
          accent: '#4CC9F0',
          green: '#2EC4B6',
          gold: '#FFB703',
          danger: '#E71D36'
        }
      }
    },
  },
  plugins: [],
}
