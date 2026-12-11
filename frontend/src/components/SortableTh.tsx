import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { toggleOrdering } from "../utils/tableHelpers";

export { sortRowsClient, toggleOrdering } from "../utils/tableHelpers";

interface SortableThProps {
  label: string;
  field: string;
  ordering: string;
  onSort: (nextOrdering: string) => void;
  align?: "left" | "right";
  className?: string;
}

export function SortableTh({
  label,
  field,
  ordering,
  onSort,
  align = "left",
  className = "",
}: SortableThProps) {
  const isAsc = ordering === field;
  const isDesc = ordering === `-${field}`;
  const ariaSort = isAsc ? "ascending" : isDesc ? "descending" : "none";

  return (
    <th aria-sort={ariaSort} className={className}>
      <button
        type="button"
        onClick={() => onSort(toggleOrdering(ordering, field))}
        className={`w-full inline-flex items-center gap-1 min-h-[24px] font-semibold hover:text-[#107C41] focus-visible:outline-none focus-visible:underline ${
          align === "right" ? "justify-end" : "justify-start"
        } ${isAsc || isDesc ? "text-[#107C41]" : ""}`}
        title={`${label} bo'yicha saralash`}
      >
        <span>{label}</span>
        {isAsc ? (
          <ArrowUp className="w-3 h-3 shrink-0" aria-hidden="true" />
        ) : isDesc ? (
          <ArrowDown className="w-3 h-3 shrink-0" aria-hidden="true" />
        ) : (
          <ArrowUpDown className="w-3 h-3 shrink-0 opacity-45" aria-hidden="true" />
        )}
      </button>
    </th>
  );
}
