---
name: erp-1c-ux-ui-architect
description: Build high-density, keyboard-first, Excel-like enterprise accounting, ERP, and POS user interfaces inspired by 1C:Enterprise (Taxi UI) using React, TypeScript, and Tailwind CSS.
---

# ERP / 1C-Style High-Density UX/UI Skill

## Core Philosophy
Design interfaces for power users (accountants, cashiers, warehouse operators) who spend 8+ hours daily entering data. Prioritize **data entry speed, keyboard navigation, high information density, and predictability** over consumer-grade decorative whitespace or animations.

---

## 1. Visual Hierarchy & Layout Rules (Predictability)
Every document or transaction form (Invoice, Sales Order, Stock Transfer, Receipt) MUST follow a strict, uniform 3-zone vertical structure so users never search for controls:

1. **Top Action & Header Bar (Sticky):**
   - Primary action buttons on the far left: `Saqlash va yopish` (Primary), `Saqlash` (Secondary), `Chop etish` / `Excelga eksport`.
   - Compact 2-to-3 column grid for document metadata (`Sana`, `Raqam`, `Kontragent`, `Ombor`, `Valyuta`) with label-left or compact top-label alignment (`text-xs`, height `28px`–`32px`).
2. **Center Data Grid (The Workspace):**
   - Occupies 70%+ of the viewport height.
   - Multi-column, Excel-style editable table with sticky headers and virtual scrolling for large datasets.
3. **Bottom Summary & Totals Footer (Sticky):**
   - Real-time calculated aggregates aligned directly under relevant numeric columns (`Jami soni`, `QQS summasi`, `Umumiy summa`).
   - Status indicators and audit info (`Yaratdi`, `O'zgartirdi`) in muted text.

---

## 2. Information Density & Styling (Tailwind CSS Standards)
Eliminate SaaS bloat (no large rounded cards, no `p-6` padding inside data views, no drop shadows or bounce animations).

- **Typography:**
  - Base UI font size: `text-[13px]` (`13px`) or `text-xs` (`12px`).
  - **Numbers & Currency:** MUST use `tabular-nums` (`font-variant-numeric: tabular-nums`) and right-alignment (`text-right`) so decimal points align vertically.
- **Spacing & Borders:**
  - Table row height: compact `28px` to `32px` (`h-7` or `h-8`), cell padding `px-2 py-0.5`.
  - Sharp or minimal border radius: `rounded-[3px]` or `rounded-sm`.
  - Crisp `1px` grid borders (`border-slate-300` or `border-neutral-300`) separating every cell—never borderless lists.
- **Color Palette (Eye-Fatigue Reduction):**
  - **Backgrounds:** Neutral light gray (`#F3F4F6` / `bg-neutral-100`) for app shell; crisp off-white or pure white (`#FFFFFF`) for active input cells; subtle zebra striping (`even:bg-neutral-50/70`) for read-only rows.
  - **Active Cell Highlight:** Soft warm amber/yellow (`bg-amber-50` with `ring-1 ring-amber-400`) or clean blue focus ring (`ring-1 ring-blue-600`) inspired by 1C Taxi UI.
  - **Semantic Colors (Signal Only):** Reserve saturated colors strictly for alerts and states:
    - Red (`text-red-600 bg-red-50`): Negative stock, validation errors, unpaid overdue debt.
    - Green (`text-emerald-700 bg-emerald-50`): Posted/confirmed documents (`Tasdiqlangan`).
    - Blue (`text-blue-700`): Interactive links and primary actions.

---

## 3. Keyboard-First Navigation (Zero-Mouse Workflow)
Every table, modal, and form MUST support full keyboard operation without touching a mouse:

| Shortcut | Action |
| :--- | :--- |
| `Insert` | Append a new empty row to the active table and focus its first editable cell. |
| `Enter` | Confirm current cell value, trigger autocomplete/lookup if unresolved, and move focus to the **next editable cell** (or next row at row end). |
| `Tab` / `Shift+Tab` | Move horizontally between focusable inputs. |
| `ArrowUp` / `ArrowDown` | Navigate vertically across rows in the same column (when not inside an open dropdown). |
| `F2` | Enter edit mode on the currently selected cell and select all text (`input.select()`). |
| `F4` | Open the full selection modal/catalog (`Ma'lumotnoma`) for a reference field (e.g., Product or Client picker). |
| `Delete` / `Ctrl+Delete` | Delete the currently selected table row (with instant undo or lightweight confirmation). |
| `Ctrl + Enter` | Save and post (`Tasdiqlash`) the entire document from anywhere inside the form. |
| `Escape` | Cancel cell edit (revert to previous value) or close active dropdown/modal. |

---

## 4. Excel-Like Table & Input Mechanics
- **Inline Autocomplete Lookups:** Reference cells (Product name, SKU, Client) must support typing partial text or barcode directly inside the cell, filtering a floating dropdown immediately, and selecting via `ArrowDown` + `Enter`.
- **Auto-Select on Focus:** Focusing any numeric input (`Miqdor`, `Narx`, `Chegirma`) automatically highlights the existing value so typing immediately overwrites `0` without manual backspacing.
- **Live Selection Aggregates:** When a user selects multiple rows or numeric cells (via `Shift + Click` or `Shift + Arrow`), display a compact status pill in the footer showing `Tanlangan: N | Jami: X`.
- **Instant Column Filtering & Sorting:** Clicking column headers sorts ascending/descending; typing while a column is focused triggers instant quick-filter (`Tezkor qidiruv`).
- **Zero-Latency Feedback:** Disable all CSS transitions (`transition-none`) on table cell focus, dropdown open/close, and row addition. Focus movement must feel instantaneous (`0ms`).

---

## 5. Implementation Checklist for AI Agents
Before completing any frontend task in this project, verify:
- [ ] Are all numeric columns right-aligned with `tabular-nums`?
- [ ] Can a user create a document, add 5 items, enter quantities/prices, and save (`Ctrl+Enter`) **without touching the mouse**?
- [ ] Are animations/transitions removed from data grids and inputs?
- [ ] Does the screen fit maximum columns cleanly at `1366x768` and `1920x1080` resolutions without horizontal layout breakage?