export interface SelectOption {
  value: string;
  label: string;
  keywords?: string;
}

export function filterSelectOptions(options: SelectOption[], query: string): SelectOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  const terms = q.split(/\s+/);
  return options.filter((opt) => {
    const haystack = `${opt.label} ${opt.keywords ?? ""}`.toLowerCase();
    return terms.every((t) => haystack.includes(t));
  });
}

export function toggleOrdering(current: string, field: string): string {
  if (current === field) return `-${field}`;
  if (current === `-${field}`) return "";
  return field;
}

export function sortRowsClient<T>(
  rows: T[],
  ordering: string,
  getters: Record<string, (row: T) => string | number>
): T[] {
  if (!ordering) return rows;
  const desc = ordering.startsWith("-");
  const field = desc ? ordering.slice(1) : ordering;
  const get = getters[field];
  if (!get) return rows;
  const copy = [...rows];
  copy.sort((a, b) => {
    const va = get(a);
    const vb = get(b);
    const cmp =
      typeof va === "number" && typeof vb === "number"
        ? va - vb
        : String(va).localeCompare(String(vb), "uz", { numeric: true, sensitivity: "base" });
    return desc ? -cmp : cmp;
  });
  return copy;
}
