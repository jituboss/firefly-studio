/** The per-user delivery settings stored in `user_preferences.notification_settings`. */

export interface NotificationSettings {
  /** Local hours 0–23. Null on either means no quiet hours. */
  quietStart: number | null;
  quietEnd: number | null;
  /** 1 = Monday … 7 = Sunday. */
  digestDay: number;
  digestHour: number;
  pushShowAmounts: boolean;
}

export const DEFAULT_SETTINGS: NotificationSettings = {
  quietStart: null,
  quietEnd: null,
  digestDay: 1,
  digestHour: 8,
  pushShowAmounts: false,
};

const int = (value: unknown, min: number, max: number): number | null => {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max ? n : null;
};

export function parseSettings(raw: unknown): NotificationSettings {
  const value = (raw ?? {}) as Record<string, unknown>;
  return {
    quietStart: int(value.quietStart, 0, 23),
    quietEnd: int(value.quietEnd, 0, 23),
    digestDay: int(value.digestDay, 1, 7) ?? DEFAULT_SETTINGS.digestDay,
    digestHour: int(value.digestHour, 0, 23) ?? DEFAULT_SETTINGS.digestHour,
    pushShowAmounts: value.pushShowAmounts === true,
  };
}

/** The wall-clock parts of an instant in a zone. */
export function localParts(at: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
  }).formatToParts(at);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    weekday: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday')) + 1,
  };
}

export function isQuiet(hour: number, settings: NotificationSettings): boolean {
  const { quietStart: from, quietEnd: to } = settings;
  if (from === null || to === null || from === to) return false;
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
}

/**
 * When a push or email raised now may go out: now, or the end of quiet hours.
 * Stepped in quarter hours so zones with odd offsets and DST changes land right.
 */
export function releaseAt(at: Date, timezone: string, settings: NotificationSettings): Date {
  if (!isQuiet(localParts(at, timezone).hour, settings)) return at;
  const step = 15 * 60_000;
  let next = new Date(Math.ceil(at.getTime() / step) * step);
  for (let i = 0; i < 25 * 4 && isQuiet(localParts(next, timezone).hour, settings); i += 1) {
    next = new Date(next.getTime() + step);
  }
  return next;
}
