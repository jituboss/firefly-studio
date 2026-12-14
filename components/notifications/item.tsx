import {
  ArrowLeftRight,
  Bell,
  CircleAlert,
  CircleCheck,
  Info,
  Landmark,
  PieChart,
  PiggyBank,
  PlugZap,
  Receipt,
  ShieldAlert,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import type { NotificationView } from '@/lib/notifications/view';
import { cn } from '@/lib/utils';

const ICONS: Record<NotificationView['category'], LucideIcon> = {
  transactions: ArrowLeftRight,
  budgets: PieChart,
  bills: Receipt,
  savings: PiggyBank,
  accounts: Landmark,
  reports: Info,
  connections: PlugZap,
  security: ShieldAlert,
  system: Bell,
};

/** Severity is carried by shape and by colour, never colour alone. */
const SEVERITY: Record<
  NotificationView['severity'],
  { icon?: LucideIcon; tone: string; label: string }
> = {
  info: { tone: 'text-muted-foreground', label: '' },
  success: { icon: CircleCheck, tone: 'text-income', label: 'Good news: ' },
  warning: { icon: TriangleAlert, tone: 'text-expense', label: 'Warning: ' },
  critical: { icon: CircleAlert, tone: 'text-expense', label: 'Important: ' },
};

export function NotificationIcon({ item }: { item: NotificationView }) {
  const severity = SEVERITY[item.severity];
  const Icon = severity.icon ?? ICONS[item.category];
  return (
    <>
      <Icon className={cn('mt-0.5 size-4 shrink-0', severity.tone)} aria-hidden="true" />
      {severity.label ? <span className="sr-only">{severity.label}</span> : null}
    </>
  );
}

export function relativeTime(iso: string, nowMs: number): string {
  const minutes = Math.max(0, Math.round((nowMs - Date.parse(iso)) / 60_000));
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)}h`;
  return `${Math.round(minutes / (24 * 60))}d`;
}
