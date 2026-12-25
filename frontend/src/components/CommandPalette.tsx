import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowRight, Search, X } from "lucide-react";
import { apiClient, extractErrorMessage } from "../api/client";
import { trapFocusOnTab } from "./ListShell";
import type { GlobalSearchHit } from "../types";

export interface QuickJumpItem {
  id: string;
  group: string;
  label: string;
  keywords?: string;
  onSelect: () => void;
}

export function CommandPalette({
  open,
  onClose,
  items,
  onNavigate,
}: {
  open: boolean;
  onClose: () => void;
  items: QuickJumpItem[];
  onNavigate?: (route: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const [remoteHits, setRemoteHits] = useState<GlobalSearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchErr, setSearchErr] = useState("");
  const listId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const prevFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onNavigateRef = useRef(onNavigate);
  onNavigateRef.current = onNavigate;

  useEffect(() => {
    if (!open) return;
    prevFocusRef.current = document.activeElement as HTMLElement | null;
    setQuery("");
    setActiveIdx(0);
    setRemoteHits([]);
    setSearching(false);
    setSearchErr("");
    const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      trapFocusOnTab(dialogRef.current, e);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
      if (prevFocusRef.current?.isConnected) prevFocusRef.current.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open || !onNavigateRef.current) return;
    const clean = query.trim();
    if (clean.length < 2) {
      setRemoteHits([]);
      setSearching(false);
      setSearchErr("");
      return;
    }
    let active = true;
    setSearching(true);
    setSearchErr("");
    const timer = setTimeout(() => {
      apiClient
        .get<{ results: GlobalSearchHit[] }>("/finance/global-search/", { params: { q: clean } })
        .then((res) => {
          if (active) {
            setRemoteHits(res.data?.results ?? []);
            setSearching(false);
          }
        })
        .catch((err) => {
          if (active) {
            setRemoteHits([]);
            setSearching(false);
            setSearchErr(extractErrorMessage(err));
          }
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, query]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const local = !q
      ? items.slice(0, 10)
      : items
          .filter((it) => `${it.group} ${it.label} ${it.keywords || ""}`.toLowerCase().includes(q))
          .slice(0, 8);
    if (!q || !onNavigateRef.current || remoteHits.length === 0) return local;
    const remoteItems: QuickJumpItem[] = remoteHits.map((h) => ({
      id: `remote:${h.kind}:${h.id}`,
      group: h.subtitle || h.kind,
      label: h.title,
      onSelect: () => onNavigateRef.current?.(h.route),
    }));
    return [...local, ...remoteItems].slice(0, 16);
  }, [items, query, remoteHits]);

  const safeIdx = Math.min(activeIdx, Math.max(0, filtered.length - 1));

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.children[safeIdx] as HTMLElement | undefined;
    el?.scrollIntoView({ block: "nearest" });
  }, [open, safeIdx]);

  if (!open) return null;

  const runItem = (it: QuickJumpItem | undefined) => {
    if (!it) return;
    onClose();
    it.onSelect();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Tezkor o'tish (1C Qidiruv)"
      className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center pt-[10vh] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="w-full max-w-lg rounded-[6px] border border-[#CBD5E1] bg-white shadow-xl overflow-hidden"
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiveIdx((i) => Math.min(Math.max(0, filtered.length - 1), i + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIdx((i) => Math.max(0, i - 1));
          } else if (e.key === "Enter") {
            e.preventDefault();
            runItem(filtered[safeIdx]);
          }
        }}
      >
        <div className="flex items-center gap-2 px-3 py-2.5 border-b border-[#E2E8F0] bg-[#F8FAFC]">
          <Search className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
          <input
            ref={inputRef}
            id="command-palette-search"
            name="command_palette_search"
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={filtered[safeIdx] ? `${listId}-opt-${safeIdx}` : undefined}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            placeholder="Bo'lim, hujjat №, yetkazib beruvchi, material izlang..."
            aria-label="Tezkor o'tish qidiruvi"
            className="flex-1 bg-transparent text-[13.5px] text-slate-900 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Yopish"
            className="min-w-[28px] min-h-[28px] flex items-center justify-center rounded hover:bg-slate-200 text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label="Qidiruv natijalari"
          className="max-h-[340px] overflow-y-auto divide-y divide-[#F1F5F9]"
        >
          {searchErr && (
            <div role="alert" className="px-4 py-2 bg-red-50 text-[#B91C1C] text-[12px]">
              Server qidiruvida xatolik: {searchErr}
            </div>
          )}
          {searching && filtered.length === 0 ? (
            <div role="status" className="px-4 py-6 text-center text-[12.5px] text-slate-500">Qidirilmoqda...</div>
          ) : filtered.length === 0 ? (
            <div className="px-4 py-6 text-center text-[12.5px] text-slate-500">Hech narsa topilmadi</div>
          ) : (
            filtered.map((it, idx) => (
              <button
                key={it.id}
                id={`${listId}-opt-${idx}`}
                type="button"
                role="option"
                aria-selected={idx === safeIdx}
                onClick={() => runItem(it)}
                onMouseEnter={() => setActiveIdx(idx)}
                className={`w-full px-3.5 py-2 text-left flex items-center justify-between gap-2 text-[13px] ${
                  idx === safeIdx ? "bg-[#ECFDF5] text-[#0B5C2F]" : "text-slate-800 hover:bg-slate-50"
                }`}
              >
                <div className="min-w-0 truncate">
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mr-2">
                    {it.group}
                  </span>
                  <span className="font-medium">{it.label}</span>
                </div>
                <ArrowRight className="w-3.5 h-3.5 shrink-0 opacity-60" aria-hidden="true" />
              </button>
            ))
          )}
        </div>

        <div className="px-3.5 py-1.5 bg-[#F8FAFC] border-t border-[#E2E8F0] text-[11px] text-slate-500 flex justify-between">
          <span>↑↓ tanlash · Enter ochish · Esc yopish</span>
          <span>{searching ? "Qidirilmoqda..." : "Ctrl+K"}</span>
        </div>
      </div>
    </div>
  );
}
