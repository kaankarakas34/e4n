/** @type {import('tailwindcss').Config} */

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    container: {
      center: true,
    },
    extend: {
      // E4N Brand System v1 (Pathways) — kaynak: e4nbrand/developer/tokens.css
      colors: {
        e4n: {
          black: '#050505', surface: '#111111', elevated: '#191919', border: '#292929',
          red: '#D00000', symbol: '#E31B23', white: '#F5F5F5', muted: '#A1A1AA',
        },
      },
      fontFamily: { display: ['"Inter Display"', 'Inter', 'system-ui', 'sans-serif'] },
    },
  },
  plugins: [],
};
