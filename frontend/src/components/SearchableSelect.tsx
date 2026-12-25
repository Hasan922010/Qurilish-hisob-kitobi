import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Plus, Search, X } from "lucide-react";
import { filterSelectOptions, type SelectOption } from "../utils/tableHelpers";

export type { SelectOption };

interface SearchableSelectProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  emptyLabel?: string;
  searchPlaceholder?: string;
  ariaLabel?: string;
  variant?: "cell" | "form";
  className?: string;
  disabled?: boolean;
  onCreateNew?: (query: string) => void;
  createNewLabel?: string;
}

export function SearchableSelect({
  id,
  value,
  onChange,
  options,
  placeholder = "Tanlang...",
  emptyLabel,
  searchPlaceholder = "Izlab tanlang...",
  ariaLabel,
  variant = "cell",
  className = "",
  disabled = false,
  onCreateNew,
  createNewLabel = "Yangi qo'shish",
}: SearchableSelectProps) {
  const uid = useId();
  const listboxId = `ss-list-${uid}`;
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 240,
  });

  const selectedOption = useMemo(
    () => options.find((o) => o.value === value),
    [options, value]
  );

  const filtered = useMemo(() => filterSelectOptions(options, query), [options, query]);

  const renderedItems = useMemo(() => {
    if (emptyLabel !== undefined && !query.trim()) {
      return [{ value: "", label: emptyLabel }, ...filtered];
    }
    return filtered;
  }, [emptyLabel, filtered, query]);

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const minW = Math.min(Math.max(rect.width, 240), Math.max(200, window.innerWidth - 16));
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - minW - 8));
    const spaceBelow = window.innerHeight - rect.bottom;
    const estHeight = menuRef.current?.offsetHeight || 284;
    const top =
      spaceBelow >= estHeight || spaceBelow >= rect.top
        ? rect.bottom + 2
        : Math.max(8, rect.top - estHeight - 2);
    setCoords({ top, left, width: minW });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    const raf = requestAnimationFrame(updatePosition);
    const onScrollOrResize = () => updatePosition();
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [open, renderedItems.length]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIdx(0);
    const t = setTimeout(() => inputRef.current?.focus(), 0);
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!triggerRef.current?.contains(target) && !menuRef.current?.contains(target)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onOutside);
    return () => {
      clearTimeout(t);
      document.removeEventListener("mousedown", onOutside);
    };
  }, [open]);

  useEffect(() => {
    if (activeIdx >= renderedItems.length) setActiveIdx(Math.max(0, renderedItems.length - 1));
  }, [activeIdx, renderedItems.length]);

  useEffect(() => {
    if (!open) return;
    const item = listRef.current?.children[activeIdx] as HTMLElement | undefined;
    item?.scrollIntoView({ block: "nearest" });
  }, [activeIdx, open]);

  const commit = (val: string) => {
    onChange(val);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const triggerClass =
    variant === "cell"
      ? "excel-cell-input flex items-center justify-between gap-1 text-left w-full min-w-0"
      : "excel-input flex items-center justify-between gap-1.5 text-left py-1.5 text-[12.5px] bg-white w-full min-w-0";

  return (
    <div className={`relative flex items-center w-full min-w-0 ${className}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        role={!open ? "combobox" : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={ariaLabel}
        onClick={() => !disabled && setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === "F4" || e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen(true);
          }
        }}
        className={`${triggerClass} ${value && emptyLabel !== undefined ? "pr-8" : ""}`}
      >
        <span className={`truncate ${selectedOption ? "text-slate-900" : "text-slate-500"}`}>
          {selectedOption ? selectedOption.label : emptyLabel ?? placeholder}
        </span>
        <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" aria-hidden="true" />
      </button>

      {value && emptyLabel !== undefined && !disabled && (
        <button
          type="button"
          aria-label={`${ariaLabel ?? "Tanlov"} ni tozalash`}
          onClick={() => {
            onChange("");
            triggerRef.current?.focus();
          }}
          className="absolute right-6 min-w-[24px] min-h-[24px] flex items-center justify-center rounded hover:bg-slate-200 text-slate-500"
        >
          <X className="w-3 h-3" aria-hidden="true" />
        </button>
      )}

      {open &&
        createPortal(
          <div
            ref={menuRef}
            style={{
              position: "fixed",
              top: coords.top,
              left: coords.left,
              width: coords.width,
              zIndex: 9999,
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                setOpen(false);
                triggerRef.current?.focus();
              }
            }}
            className="bg-white border border-[#94A3B8] rounded-[3px] shadow-lg overflow-hidden"
          >
            <div className="p-1.5 border-b border-[#E2E8F0] bg-[#F8FAFC] flex items-center gap-1.5">
              <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" aria-hidden="true" />
              <input
                ref={inputRef}
                id={`${listboxId}-search`}
                name="select_search"
                type="text"
                role="combobox"
                aria-expanded={open}
                aria-controls={listboxId}
                aria-activedescendant={renderedItems[activeIdx] ? `${listboxId}-opt-${activeIdx}` : undefined}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActiveIdx((i) => Math.min(renderedItems.length - 1, i + 1));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActiveIdx((i) => Math.max(0, i - 1));
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    if (renderedItems[activeIdx]) commit(renderedItems[activeIdx].value);
                  } else if (e.key === "Escape") {
                    e.preventDefault();
                    e.stopPropagation();
                    setOpen(false);
                    triggerRef.current?.focus();
                  } else if (e.key === "F4" && onCreateNew) {
                    e.preventDefault();
                    const q = query.trim();
                    setOpen(false);
                    onCreateNew(q);
                  } else if (e.key === "Tab") {
                    setOpen(false);
                    triggerRef.current?.focus();
                  }
                }}
                aria-label={`${ariaLabel ?? "Ro'yxat"} ichidan qidirish`}
                placeholder={searchPlaceholder}
                className="w-full text-[12px] bg-white border border-[#CBD5E1] rounded px-2 py-1 focus:outline-none focus:border-[#107C41]"
              />
            </div>

            <div
              ref={listRef}
              id={listboxId}
              role="listbox"
              aria-label={ariaLabel}
              className="max-h-[210px] overflow-y-auto py-0.5 text-[12px]"
            >
              {renderedItems.length === 0 ? (
                <div className="px-3 py-2.5 text-center text-slate-500">Topilmadi</div>
              ) : (
                renderedItems.map((opt, idx) => {
                  const isSelected = opt.value === value;
                  const isActive = idx === activeIdx;
                  return (
                    <button
                      key={`${opt.value}-${idx}`}
                      id={`${listboxId}-opt-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => commit(opt.value)}
                      className={`w-full text-left px-2.5 py-2 md:py-1 flex items-center justify-between gap-2 transition-none ${
                        isActive
                          ? "bg-amber-50 text-slate-900 font-medium"
                          : isSelected
                          ? "bg-slate-100 font-semibold text-slate-900"
                          : "text-slate-800 hover:bg-slate-50"
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      {isSelected && <Check className="w-3.5 h-3.5 text-[#107C41] shrink-0" aria-hidden="true" />}
                    </button>
                  );
                })
              )}
            </div>
            {onCreateNew && (
              <div className="border-t border-[#E2E8F0] bg-[#F8FAFC] p-1">
                <button
                  type="button"
                  onClick={() => {
                    const q = query.trim();
                    setOpen(false);
                    onCreateNew(q);
                  }}
                  className="w-full text-left px-2 py-1.5 rounded text-[12px] font-semibold text-[#107C41] hover:bg-[#E6F4EA] flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {createNewLabel}
                    {query.trim() ? `: "${query.trim()}"` : ""}
                  </span>
                </button>
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}
