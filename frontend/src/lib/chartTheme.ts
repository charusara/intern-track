import { useEffect, useState } from "react";

export interface ChartPalette {
  teal: string;
  blue: string;
  cyan: string;
  sky: string;
  amber: string;
  rose: string;
  slate: string;
  grid: string;
  axis: string;
}

function resolveClassBgColor(className: string): string {
  const el = document.createElement("span");
  el.className = className;
  el.style.display = "none";
  document.body.appendChild(el);
  const color = getComputedStyle(el).backgroundColor;
  el.remove();
  return color;
}

export function useChartPalette(): ChartPalette {
  const [palette, setPalette] = useState<ChartPalette>({
    teal: "currentColor",
    blue: "currentColor",
    cyan: "currentColor",
    sky: "currentColor",
    amber: "currentColor",
    rose: "currentColor",
    slate: "currentColor",
    grid: "currentColor",
    axis: "currentColor",
  });

  useEffect(() => {
    setPalette({
      teal: resolveClassBgColor("bg-primary"),
      blue: resolveClassBgColor("bg-secondary"),
      cyan: resolveClassBgColor("bg-cyan-brand"),
      sky: resolveClassBgColor("bg-cyan-sky"),
      amber: resolveClassBgColor("bg-amber"),
      rose: resolveClassBgColor("bg-rose"),
      slate: resolveClassBgColor("bg-slate-ink"),
      grid: resolveClassBgColor("bg-border-subtle"),
      axis: resolveClassBgColor("bg-ink-muted"),
    });
  }, []);

  return palette;
}
