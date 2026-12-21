import { Check, ChevronDown, Search, X } from "lucide-react";
import React, { useEffect, useId, useMemo, useRef, useState } from "react";

export interface SelectOption {
  value: string;
  label: string;
  meta?: string;
  keywords?: string;
  disabled?: boolean;
}

export type TealSelectOption = SelectOption;

interface SelectProps {
  id?: string;
  value?: string;
  values?: string[];
  multiple?: boolean;
  onChange?: (value: string) => void;
  onChangeMultiple?: (values: string[]) => void;
  options: SelectOption[];
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyMessage?: string;
  ariaLabel?: string;
  disabled?: boolean;
  resetAfterSelect?: boolean;
  compact?: boolean;
}

export function Select({
  id,
  value = "",
  values = [],
  multiple = false,
  onChange,
  onChangeMultiple,
  options,
  placeholder = "Select...",
  searchable = true,
  searchPlaceholder = "Type to filter...",
  emptyMessage = "No results",
  ariaLabel,
  disabled = false,
  resetAfterSelect = false,
  compact = false,
}: SelectProps) {
  const autoId = useId();
  const baseId = id || `select-${autoId}`;
  const listboxId = `${baseId}-listbox`;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightedIndex, setHighlightedIndex] = useState<number>(0);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const optionRefs = useRef<(HTMLLIElement | null)[]>([]);

  const selectedOption = useMemo(
    () => (!multiple ? options.find((opt) => opt.value === value) || null : null),
    [multiple, options, value]
  );

  const selectedOptions = useMemo(
    () => (multiple ? options.filter((opt) => values.includes(opt.value)) : []),
    [multiple, options, values]
  );

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!searchable || !q) return options;
    return options.filter((opt) => {
      const haystack = `${opt.label} ${opt.meta || ""} ${opt.keywords || ""}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [options, query, searchable]);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent | TouchEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("touchstart", handleOutside);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("touchstart", handleOutside);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const selIdx = !multiple
      ? options.findIndex((o) => o.value === value && !o.disabled)
      : options.findIndex((o) => values.includes(o.value) && !o.disabled);
    setHighlightedIndex(selIdx >= 0 ? selIdx : 0);
    if (searchable) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    if (filteredOptions.length === 0) {
      setHighlightedIndex(-1);
    } else if (highlightedIndex < 0 || highlightedIndex >= filteredOptions.length) {
      setHighlightedIndex(0);
    }
  }, [filteredOptions.length]);

  useEffect(() => {
    if (!open || highlightedIndex < 0) return;
    optionRefs.current[highlightedIndex]?.scrollIntoView({ block: "nearest" });
  }, [open, highlightedIndex]);

  function selectOption(opt: SelectOption) {
    if (opt.disabled) return;
    if (multiple) {
      const exists = values.includes(opt.value);
      const next = exists ? values.filter((v) => v !== opt.value) : [...values, opt.value];
      onChangeMultiple?.(next);
      return;
    }
    onChange?.(opt.value);
    setOpen(false);
    setQuery("");
    triggerRef.current?.focus();
  }

  function moveHighlight(delta: number) {
    if (filteredOptions.length === 0) return;
    let next = highlightedIndex;
    for (let step = 0; step < filteredOptions.length; step++) {
      next = (next + delta + filteredOptions.length) % filteredOptions.length;
      if (!filteredOptions[next].disabled) {
        setHighlightedIndex(next);
        return;
      }
    }
  }

  function handleKeyDown(e: React.KeyboardEvent) {
    if (disabled) return;

    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }

    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        moveHighlight(1);
        break;
      case "ArrowUp":
        e.preventDefault();
        moveHighlight(-1);
        break;
      case "Home":
        e.preventDefault();
        setHighlightedIndex(0);
        break;
      case "End":
        e.preventDefault();
        setHighlightedIndex(Math.max(0, filteredOptions.length - 1));
        break;
      case "Enter":
        e.preventDefault();
        if (highlightedIndex >= 0 && filteredOptions[highlightedIndex]) {
          selectOption(filteredOptions[highlightedIndex]);
        }
        break;
      case "Escape":
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        break;
      case "Tab":
        setOpen(false);
        break;
    }
  }

  const activeDescendantId =
    open && highlightedIndex >= 0 && filteredOptions[highlightedIndex]
      ? `${baseId}-opt-${highlightedIndex}`
      : undefined;

  return (
    <div className="relative w-full" ref={rootRef} onKeyDown={handleKeyDown}>
      <button
        id={baseId}
        ref={triggerRef}
        type="button"
        disabled={disabled}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        aria-activedescendant={activeDescendantId}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        className={`flex w-full items-center justify-between gap-2 rounded-lg border bg-surface text-left text-sm text-ink transition duration-150 ease-out focus:outline-none focus:ring-2 focus:ring-link/30 disabled:cursor-not-allowed disabled:bg-surface-subtle disabled:opacity-60 ${
          compact ? "min-h-[34px] px-2.5 py-1 text-xs" : "min-h-[38px] px-3 py-1.5"
        } ${open ? "border-link ring-2 ring-link/25" : "border-border-strong hover:border-sapphire"}`}
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
          {multiple ? (
            selectedOptions.length === 0 ? (
              <span className="truncate text-ink-muted">{placeholder}</span>
            ) : selectedOptions.length <= 2 ? (
              selectedOptions.map((opt) => (
                <span
                  key={opt.value}
                  className="inline-flex items-center gap-1 rounded-md border border-ice-border bg-ice px-1.5 py-0.5 text-[11px] font-medium text-sapphire"
                >
                  <span className="max-w-[120px] truncate">{opt.label}</span>
                  <span
                    role="button"
                    tabIndex={-1}
                    aria-label={`Remove ${opt.label}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onChangeMultiple?.(values.filter((v) => v !== opt.value));
                    }}
                    className="rounded hover:bg-sapphire/15"
                  >
                    <X className="h-3 w-3" />
                  </span>
                </span>
              ))
            ) : (
              <span className="inline-flex items-center rounded-md border border-ice-border bg-ice px-2 py-0.5 text-xs font-semibold text-sapphire">
                {selectedOptions.length} selected
              </span>
            )
          ) : selectedOption && !resetAfterSelect ? (
            <span className="truncate text-ink">{selectedOption.label}</span>
          ) : (
            <span className="truncate text-ink-muted">{placeholder}</span>
          )}
        </div>
        <ChevronDown
          className={`h-4 w-4 shrink-0 transition-transform duration-150 ${
            open ? "rotate-180 text-sapphire" : "text-ink-muted"
          }`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-[calc(100%+4px)] z-50 min-w-[210px] overflow-hidden rounded-lg border border-border-strong bg-surface shadow-modal">
          {searchable && (
            <div className="flex items-center gap-2 border-b border-border-subtle bg-surface-subtle px-2.5 py-2">
              <Search className="h-3.5 w-3.5 shrink-0 text-ink-muted" aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                aria-autocomplete="list"
                aria-controls={listboxId}
                aria-activedescendant={activeDescendantId}
                className="w-full rounded border border-border-strong bg-surface px-2 py-1 text-xs text-ink placeholder:text-ink-muted focus:border-link focus:outline-none focus:ring-2 focus:ring-link/20"
              />
            </div>
          )}

          <ul
            id={listboxId}
            role="listbox"
            aria-multiselectable={multiple || undefined}
            aria-label={ariaLabel || placeholder}
            className="scroll-thin max-h-60 overflow-y-auto p-1"
          >
            {filteredOptions.length === 0 ? (
              <li
                className="px-3 py-3 text-center text-xs text-ink-muted"
                role="option"
                aria-selected={false}
                aria-disabled
              >
                {emptyMessage}
              </li>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = multiple
                  ? values.includes(opt.value)
                  : !resetAfterSelect && opt.value === value;
                const isHighlighted = idx === highlightedIndex;
                return (
                  <li
                    key={`${opt.value}-${idx}`}
                    id={`${baseId}-opt-${idx}`}
                    ref={(el) => {
                      optionRefs.current[idx] = el;
                    }}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={opt.disabled}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectOption(opt);
                    }}
                    className={`flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-sm transition duration-150 ${
                      opt.disabled
                        ? "cursor-not-allowed opacity-45"
                        : isSelected
                        ? "bg-ice font-semibold text-sapphire"
                        : isHighlighted
                        ? "bg-ice/70 text-sapphire"
                        : "text-ink hover:bg-ice/60"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{opt.label}</div>
                      {opt.meta && (
                        <div className="truncate text-[11px] font-normal text-ink-muted">
                          {opt.meta}
                        </div>
                      )}
                    </div>
                    {isSelected && (
                      <Check className="h-4 w-4 shrink-0 text-sapphire" aria-hidden="true" />
                    )}
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

export const TealSelect = Select;
