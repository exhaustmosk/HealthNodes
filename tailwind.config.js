/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,jsx,ts,tsx}",
    "./components/**/*.{js,jsx,ts,tsx}",
    "./src/**/*.{js,jsx,ts,tsx}",
  ],
  presets: [require("nativewind/preset")],
  theme: {
    extend: {
      colors: {
        canvas: "#F4F6F8",
        surface: "#FFFFFF",
        "surface-muted": "#F8FAFC",
        hairline: "#E2E8F0",
        accent: "#38BDF8",
        "accent-deep": "#1E40AF",
        "accent-light": "#E0F2FE",
        "accent-glow": "#BAE6FD",
        amber: "#D97706",
        "amber-light": "#FEF3C7",
        "text-primary": "#0F172A",
        "text-secondary": "#475569",
        "text-muted": "#94A3B8",
        success: "#2563EB",
        "success-light": "#DBEAFE",
      },
      borderRadius: {
        "4xl": "2rem",
      },
    },
  },
  plugins: [],
};
