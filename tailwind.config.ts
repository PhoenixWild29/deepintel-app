import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Stadium-dark theme — ESPN/arena vibe.
        stadium: {
          bg: "#0A1929",
          panel: "#0F1F2E",
          panelHover: "#13283C",
          border: "#1B2F44",
          text: "#E2E8F0",
          muted: "#94A3B8",
        },
        accent: {
          blue: "#00B4D8",
          gold: "#FFB400",
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        display: ["var(--font-bebas)", "Impact", "Oswald", "sans-serif"],
      },
      boxShadow: {
        critical: "0 0 24px rgba(239, 68, 68, 0.35)",
        high: "0 0 16px rgba(251, 191, 36, 0.25)",
      },
    },
  },
  plugins: [],
};

export default config;
