/** @type {import('tailwindcss').Config} */
const tok = (name) => `rgb(var(--rgb-${name}) / <alpha-value>)`;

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
        midnight: tok("midnight"),
        sapphire: {
          DEFAULT: tok("sapphire"),
          hover: tok("sapphire-hover"),
          pressed: tok("sapphire-pressed"),
        },
        steel: tok("steel"),
        link: tok("link"),
        ice: {
          DEFAULT: tok("ice"),
          border: tok("ice-border"),
        },
        champagne: {
          DEFAULT: tok("champagne"),
          soft: tok("champagne-soft"),
          border: tok("champagne-border"),
          ink: tok("champagne-ink"),
        },
        sidebar: {
          from: tok("sidebar-from"),
          to: tok("sidebar-to"),
          accent: tok("sidebar-accent"),
          muted: tok("sidebar-muted"),
          light: tok("sidebar-light"),
        },
        primary: {
          DEFAULT: tok("primary"),
          hover: tok("primary-hover"),
          pressed: tok("primary-pressed"),
          soft: tok("primary-soft"),
          border: tok("primary-border"),
        },
        secondary: {
          DEFAULT: tok("secondary"),
          soft: tok("secondary-soft"),
          border: tok("secondary-border"),
          ink: tok("secondary-ink"),
        },
        cyan: {
          brand: tok("cyan-brand"),
          sky: tok("cyan-sky"),
          soft: tok("cyan-soft"),
          border: tok("cyan-border"),
          ink: tok("cyan-ink"),
        },
        page: tok("page"),
        surface: {
          DEFAULT: tok("surface"),
          subtle: tok("surface-subtle"),
          hover: tok("surface-hover"),
        },
        border: {
          subtle: tok("border-subtle"),
          strong: tok("border-strong"),
        },
        ink: {
          DEFAULT: tok("ink"),
          muted: tok("ink-muted"),
        },
        "table-head": {
          DEFAULT: tok("table-head"),
          ink: tok("table-head-ink"),
        },
        slate: {
          soft: tok("slate-soft"),
          border: tok("slate-border"),
          ink: tok("slate-ink"),
        },
        success: {
          DEFAULT: tok("success"),
          soft: tok("success-soft"),
          border: tok("success-border"),
          ink: tok("success-ink"),
        },
        warning: {
          DEFAULT: tok("amber"),
          soft: tok("amber-soft"),
          border: tok("amber-border"),
          ink: tok("amber-ink"),
        },
        amber: {
          DEFAULT: tok("amber"),
          soft: tok("amber-soft"),
          border: tok("amber-border"),
          ink: tok("amber-ink"),
        },
        danger: {
          DEFAULT: tok("danger"),
          soft: tok("danger-soft"),
          border: tok("danger-border"),
          ink: tok("danger-ink"),
        },
        rose: {
          DEFAULT: tok("rose"),
          soft: tok("rose-soft"),
          border: tok("rose-border"),
          ink: tok("rose-ink"),
        },
        "role-de": {
          DEFAULT: tok("role-de"),
          soft: tok("role-de-soft"),
          border: tok("role-de-border"),
          ink: tok("role-de-ink"),
        },
        "role-pbi": {
          DEFAULT: tok("role-pbi"),
          soft: tok("role-pbi-soft"),
          border: tok("role-pbi-border"),
          ink: tok("role-pbi-ink"),
        },
        "role-ds": {
          DEFAULT: tok("role-ds"),
          soft: tok("role-ds-soft"),
          border: tok("role-ds-border"),
          ink: tok("role-ds-ink"),
        },
      },
      boxShadow: {
        card: "var(--shadow-card)",
        modal: "var(--shadow-modal)",
      },
      height: {
        "control-sm": "var(--control-sm)",
        "control-md": "var(--control-md)",
        "control-lg": "var(--control-lg)",
        row: "var(--row-height)",
        "row-compact": "var(--row-height-compact)",
        "table-head": "var(--table-head-height)",
        "card-head": "var(--card-head-height)",
        "list-card-body": "var(--list-card-body-height)",
        chip: "var(--chip-height)",
        "avatar-sm": "var(--avatar-sm)",
        "avatar-lg": "var(--avatar-lg)",
      },
      minHeight: {
        "control-sm": "var(--control-sm)",
        "control-md": "var(--control-md)",
        "control-lg": "var(--control-lg)",
        "card-head": "var(--card-head-height)",
        chip: "var(--chip-height)",
      },
      width: {
        "status-col": "var(--status-col-width)",
        "action-col": "var(--action-col-width)",
        chip: "var(--chip-height)",
        "avatar-sm": "var(--avatar-sm)",
        "avatar-lg": "var(--avatar-lg)",
      },
      minWidth: {
        "chip-days": "var(--chip-min-days)",
        "chip-ratio": "var(--chip-min-ratio)",
        "chip-score": "var(--chip-min-score)",
        "chip-score-short": "var(--chip-min-score-short)",
        "chip-count": "var(--chip-min-count)",
        "status-col": "var(--status-col-width)",
        "control-sm": "var(--control-sm)",
      },
    },
  },
  plugins: [],
};
