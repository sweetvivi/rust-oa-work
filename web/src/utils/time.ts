import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import { create } from 'zustand';

dayjs.extend(utc);

const DEFAULT_TIMEZONE = '+08:00';

export function parseOffset(value: string | null | undefined): number {
  const text = (value || DEFAULT_TIMEZONE).trim();
  const body = text.replace(/^utc/i, '');
  if (!body || body === 'Z' || body === 'z') return 0;
  const match = body.match(/^([+-])(\d{1,2})(?::?(\d{2}))?$/);
  if (!match) return 8 * 60;
  const sign = match[1] === '-' ? -1 : 1;
  const minutes = sign * (Number(match[2]) * 60 + Number(match[3] || 0));
  if (minutes < -12 * 60 || minutes > 14 * 60) return 8 * 60;
  return minutes;
}

export function timezoneLabel(value: string): string {
  const minutes = parseOffset(value);
  if (minutes === 0) return 'UTC';
  const sign = minutes > 0 ? '+' : '-';
  const abs = Math.abs(minutes);
  const hour = Math.floor(abs / 60);
  const minute = abs % 60;
  return minute ? `UTC${sign}${hour}:${String(minute).padStart(2, '0')}` : `UTC${sign}${hour}`;
}

export const TIMEZONE_OPTIONS = [
  -12, -11, -10, -9.5, -9, -8, -7, -6, -5, -4, -3.5, -3, -2, -1, 0,
  1, 2, 3, 3.5, 4, 4.5, 5, 5.5, 5.75, 6, 6.5, 7, 8, 8.75, 9, 9.5,
  10, 10.5, 11, 12, 12.75, 13, 14,
].map((hour) => {
  const minutes = Math.round(hour * 60);
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  const timezone = `${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
  return { value: timezone, label: timezoneLabel(timezone) };
});

function asUtc(value: string) {
  const text = value.trim();
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(text)) return dayjs.utc(text);
  return dayjs.utc(text.replace(' ', 'T'));
}

export function formatInstant(
  value: string | null | undefined,
  minutes: number,
  pattern = 'YYYY-MM-DD HH:mm',
) {
  if (!value) return '—';
  const parsed = asUtc(value);
  if (!parsed.isValid()) return value;
  return parsed.utcOffset(minutes).format(pattern);
}

export function isPastInstant(value: string | null | undefined) {
  if (!value) return false;
  const parsed = asUtc(value);
  return parsed.isValid() && parsed.isBefore(dayjs.utc());
}

interface TimeState {
  timezone: string;
  minutes: number;
  setTimezone: (timezone: string) => void;
}

export const useTimeStore = create<TimeState>((set) => ({
  timezone: DEFAULT_TIMEZONE,
  minutes: 8 * 60,
  setTimezone: (timezone) => set({ timezone, minutes: parseOffset(timezone) }),
}));

export function useAppTime() {
  const timezone = useTimeStore((state) => state.timezone);
  const minutes = useTimeStore((state) => state.minutes);
  return {
    timezone,
    minutes,
    label: timezoneLabel(timezone),
    format: (value?: string | null, pattern = 'YYYY-MM-DD HH:mm') => formatInstant(value, minutes, pattern),
    isPast: isPastInstant,
  };
}
