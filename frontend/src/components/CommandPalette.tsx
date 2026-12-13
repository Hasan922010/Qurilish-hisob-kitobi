import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Search, X } from "lucide-react";
import { apiClient } from "../api/client";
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
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIdx(0);
    setRemoteHits([]);
    setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  useEffect(() => {
    if (!open || !onNavigate) return;
    const clean = query.trim();
    if (clean.length < 2) {
      setRemoteHits([]);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      apiClient
        .get<{ results: GlobalSearchHit[] }>("/finance/global-search/", { params: { q: clean } })
        .then((res) => {
          if (active) setRemoteHits(res.data?.results ?? []);
        })
        .catch(() => {
          if (active) setRemoteHits([]);
        });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, query, onNavigate]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const local = !q
      ? items.slice(0, 10)
      : items
          .filter((it) => `${it.group} ${it.label} ${it.keywords || ""}`.toLowerCase().includes(q))
          .slice(0, 8);
    if (!q || !onNavigate || remoteHits.length === 0) return local;
    const remoteItems: QuickJumpItem[] = remoteHits.map((h) => ({
      id: `remote:${h.kind}:${h.id}`,
      group: h.subtitle || h.kind,
      label: h.title,
      onSelect: () => onNavigate(h.route),
    }));
    return [...local, ...remoteItems].slice(0, 16);
  }, [items, query, remoteHits, onNavigate]);

  if (!open) return null;

  const safeIdx = Math.min(activeIdx, Math.max(0, filtered.length - 1));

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
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-[6px] border border-[#CBD5E1] bg-white shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            onClose();
          } else if (e.key === "ArrowDown") {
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
            className="p-1 rounded hover:bg-slate-200 text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[340px] overflow-y-auto divide-y divide-[#F1F5F9]">
          {filtered.length === 0 ? (
            <div className="px-4 py-6 text-center text-[12.5px] text-slate-500">Hech narsa topilmadi</div>
          ) : (
            filtered.map((it, idx) => (
              <button
                key={it.id}
                type="button"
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
          <span>Ctrl+K</span>
        </div>
      </div>
    </div>
  );
}
