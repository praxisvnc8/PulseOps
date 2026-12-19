import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  HelpCircle,
  PauseCircle,
  XCircle,
} from 'lucide-react';
import type { CheckOutcome, IncidentStatus, MonitorStatus } from '../types/api';
import { cn } from '../utils/format';

type BadgeStatus = MonitorStatus | CheckOutcome | IncidentStatus;

interface StatusMeta {
  label: string;
  classes: string;
  dot: string;
  Icon: typeof CheckCircle2;
}

const STATUS_MAP: Record<BadgeStatus, StatusMeta> = {
  UP: {
    label: 'UP',
    classes: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400',
    dot: 'bg-emerald-400',
    Icon: CheckCircle2,
  },
  DOWN: {
    label: 'DOWN',
    classes: 'border-rose-500/25 bg-rose-500/10 text-rose-400',
    dot: 'bg-rose-400',
    Icon: XCircle,
  },
  PENDING: {
    label: 'PENDING',
    classes: 'border-amber-500/25 bg-amber-500/10 text-amber-400',
    dot: 'bg-amber-400',
    Icon: Clock,
  },
  PAUSED: {
    label: 'PAUSED',
    classes: 'border-slate-500/25 bg-slate-500/10 text-slate-300',
    dot: 'bg-slate-400',
    Icon: PauseCircle,
  },
  UNKNOWN: {
    label: 'UNKNOWN',
    classes: 'border-slate-500/25 bg-slate-500/10 text-slate-300',
    dot: 'bg-slate-400',
    Icon: HelpCircle,
  },
  OPEN: {
    label: 'OPEN',
    classes: 'border-rose-500/25 bg-rose-500/10 text-rose-400',
    dot: 'bg-rose-400',
    Icon: AlertTriangle,
  },
  RESOLVED: {
    label: 'RESOLVED',
    classes: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400',
    dot: 'bg-emerald-400',
    Icon: CheckCircle2,
  },
};

interface StatusBadgeProps {
  status: BadgeStatus;
  compact?: boolean;
  className?: string;
}

export function StatusBadge({ status, compact = false, className }: StatusBadgeProps) {
  const meta = STATUS_MAP[status];
  const Icon = meta.Icon;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border font-medium tracking-wide whitespace-nowrap',
        compact ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-0.5 text-xs',
        meta.classes,
        className,
      )}
    >
      <Icon className={compact ? 'h-3 w-3' : 'h-3.5 w-3.5'} aria-hidden="true" />
      {meta.label}
    </span>
  );
}
