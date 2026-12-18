/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "Inter",
          "-apple-system",
          "BlinkMacSystemFont",
          '"Segoe UI"',
          "Roboto",
          "sans-serif",
        ],
      },
      colors: {
        sidebar: {
          from: "#0A2A33",
          to: "#0B3A4A",
          accent: "#14B8A6",
          muted: "#9CC3CB",
          light: "#E6F4F1",
        },
        primary: {
          DEFAULT: "#0F766E",
          hover: "#115E59",
          pressed: "#134E4A",
          soft: "#E6F4F1",
          border: "#99D5CA",
        },
        secondary: {
          DEFAULT: "#2563A6",
          soft: "#EFF6FF",
          border: "#BFDBFE",
          ink: "#1E40AF",
        },
        cyan: {
          brand: "#0891B2",
          sky: "#38BDF8",
          soft: "#ECFEFF",
          border: "#A5F3FC",
          ink: "#155E75",
        },
        page: "#EEF4F5",
        surface: {
          DEFAULT: "#FFFFFF",
          subtle: "#F4F9FA",
          hover: "#EBF4F6",
        },
        border: {
          subtle: "#D5E3E6",
          strong: "#B7CDD2",
        },
        ink: {
          DEFAULT: "#0F2A33",
          muted: "#52707A",
        },
        "table-head": {
          DEFAULT: "#E6F4F1",
          ink: "#134E4A",
        },
        amber: {
          DEFAULT: "#D97706",
          soft: "#FEF3C7",
          border: "#FDE68A",
          ink: "#92400E",
        },
        rose: {
          DEFAULT: "#E11D48",
          soft: "#FFF1F2",
          border: "#FECDD3",
          ink: "#9F1239",
        },
        danger: {
          DEFAULT: "#DC2626",
          soft: "#FEF2F2",
          border: "#FECACA",
          ink: "#991B1B",
        },
        slate: {
          soft: "#F1F5F9",
          border: "#CBD5E1",
          ink: "#334155",
        },
      },
      boxShadow: {
        card: "0 1px 3px rgba(15, 42, 51, 0.06), 0 1px 2px rgba(15, 42, 51, 0.04)",
        dropdown: "0 10px 26px rgba(15, 42, 51, 0.14)",
        modal: "0 20px 44px rgba(15, 42, 51, 0.22)",
      },
    },
  },
  plugins: [],
};
