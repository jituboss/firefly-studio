import { definitionOf, describeNotification, type Category, type Severity } from './catalog';

/** A notification as the browser sees it: words, not payload. */
export interface NotificationView {
  id: string;
  kind: string;
  title: string;
  detail: string;
  category: Category;
  severity: Severity;
  action: string;
  read: boolean;
  archived: boolean;
  resolved: boolean;
  createdAt: string;
}

export function toView(row: {
  id: string;
  kind: string;
  payload: Record<string, unknown>;
  readAt: Date | null;
  archivedAt: Date | null;
  resolvedAt: Date | null;
  createdAt: Date;
}): NotificationView {
  const definition = definitionOf(row.kind);
  const { title, detail } = describeNotification(row.kind, row.payload);
  return {
    id: row.id,
    kind: row.kind,
    title,
    detail: detail ?? '',
    category: definition?.category ?? 'system',
    severity: definition?.severity ?? 'info',
    action: definition?.action ?? 'Open',
    read: row.readAt !== null,
    archived: row.archivedAt !== null,
    resolved: row.resolvedAt !== null,
    createdAt: row.createdAt.toISOString(),
  };
}
