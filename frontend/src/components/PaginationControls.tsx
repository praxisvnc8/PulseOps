import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { PaginationMeta } from '../types/api';

interface PaginationControlsProps {
  meta: PaginationMeta;
  onPageChange: (nextPage: number) => void;
}

export function PaginationControls({ meta, onPageChange }: PaginationControlsProps) {
  if (meta.total <= meta.limit && meta.page === 1) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#232B36] px-4 py-3 text-xs text-[#8B949E]">
      <span className="tabular-nums">
        Page <strong className="font-medium text-[#E6EDF3]">{meta.page}</strong> of{' '}
        <strong className="font-medium text-[#E6EDF3]">{meta.totalPages}</strong> ({meta.total}{' '}
        total)
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={meta.page <= 1}
          onClick={() => onPageChange(meta.page - 1)}
          className="inline-flex items-center gap-1 rounded-md border border-[#232B36] bg-[#161C24] px-2.5 py-1.5 font-medium text-[#E6EDF3] transition hover:border-[#303A48] hover:bg-[#1C242E] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Prev
        </button>
        <button
          type="button"
          disabled={meta.page >= meta.totalPages}
          onClick={() => onPageChange(meta.page + 1)}
          className="inline-flex items-center gap-1 rounded-md border border-[#232B36] bg-[#161C24] px-2.5 py-1.5 font-medium text-[#E6EDF3] transition hover:border-[#303A48] hover:bg-[#1C242E] disabled:cursor-not-allowed disabled:opacity-40"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
