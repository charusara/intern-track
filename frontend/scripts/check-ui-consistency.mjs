/**
 * UI Consistency Regression Guard (Step 6)
 * Fails CI if hardcoded hex colours, arbitrary pixel height classes, or ad-hoc pill chips
 * slip in outside the shared tokens & component primitives.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(__dirname, "../src");

const ALLOWED_HEX_FILES = new Set(["tokens.css"]);
const ALLOWED_PIXEL_HEIGHT_FILES = new Set(["tokens.css"]);
const ALLOWED_ROUNDED_FULL_FILES = new Set([
  "index.css",
  "ui.tsx",
  "StatusBadge.tsx",
  "EmptyState.tsx",
  "Layout.tsx",
  "App.tsx",
]);

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walk(full));
    } else if (/\.(ts|tsx|css)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const files = walk(SRC_DIR);
const failures = [];

for (const file of files) {
  const base = path.basename(file);
  const rel = path.relative(SRC_DIR, file).replaceAll("\\", "/");
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);

  lines.forEach((line, idx) => {
    const lineNo = idx + 1;

    // 1. Disallow extra stylesheets outside tokens.css and index.css
    if (base.endsWith(".css") && base !== "tokens.css" && base !== "index.css") {
      failures.push(`${rel}:${lineNo}: unexpected stylesheet '${base}' (consolidate into tokens.css / index.css)`);
    }

    // 2. Disallow hardcoded hex colours outside tokens.css (except inline SVG data URIs)
    if (!ALLOWED_HEX_FILES.has(base) && !line.includes("data:image/svg+xml")) {
      const hexMatch = line.match(/#[0-9a-fA-F]{3,8}\b/);
      if (hexMatch && !line.trimStart().startsWith("//") && !line.trimStart().startsWith("*")) {
        failures.push(`${rel}:${lineNo}: hardcoded hex colour '${hexMatch[0]}' (use design tokens)`);
      }
    }

    // 3. Disallow hardcoded pixel height/min-height/max-height utilities outside tokens
    if (!ALLOWED_PIXEL_HEIGHT_FILES.has(base)) {
      const pxMatch = line.match(/\b(?:min-|max-)?h-\[\d+px\]/);
      if (pxMatch) {
        failures.push(`${rel}:${lineNo}: hardcoded pixel height '${pxMatch[0]}' (use tokens like h-control-md / h-row / h-chip)`);
      }
    }

    // 4. Disallow ad-hoc rounded-full pills/chips outside shared UI files
    if (!ALLOWED_ROUNDED_FULL_FILES.has(base) && line.includes("rounded-full")) {
      const isProgressBar = line.includes("overflow-hidden") || line.includes("bg-sapphire");
      const isFocusWrapper = line.includes("focus:outline-none");
      if (!isProgressBar && !isFocusWrapper) {
        failures.push(`${rel}:${lineNo}: ad-hoc 'rounded-full' pill outside shared ui.tsx / StatusBadge.tsx`);
      }
    }
  });
}

if (failures.length > 0) {
  console.error("UI consistency check failed:\n" + failures.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}

console.log(`UI consistency check passed (${files.length} source files verified).`);
