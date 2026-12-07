import { describe, expect, it } from 'vitest';
import {
  daysBetween,
  fileStamp,
  formatDate,
  formatDateTime,
  formatTime,
  isDayInRange,
  isDayKey,
  localDayKey,
} from './dates';

const SP = 'America/Sao_Paulo'; // UTC-3, no daylight saving time

describe('local day near midnight (America/Sao_Paulo)', () => {
  it('23:59 local is still the same day although it is already tomorrow in UTC', () => {
    const iso = '2026-12-16T02:59:00.000Z'; // 15/12 23:59 in São Paulo
    expect(localDayKey(iso, SP)).toBe('2026-12-15');
    expect(formatDate(iso, SP)).toBe('15/12/2026');
    expect(formatTime(iso, SP)).toBe('23:59');
    expect(localDayKey(iso, 'UTC')).toBe('2026-12-16');
  });

  it('00:00 local starts the next day', () => {
    const iso = '2026-12-16T03:00:00.000Z';
    expect(localDayKey(iso, SP)).toBe('2026-12-16');
    expect(formatDateTime(iso, SP)).toBe('16/12/2026 00:00');
  });

  it('year boundary', () => {
    expect(localDayKey('2027-01-01T02:30:00.000Z', SP)).toBe('2026-12-31');
    expect(localDayKey('2027-01-01T03:00:00.000Z', SP)).toBe('2027-01-01');
  });

  it('file stamp uses local time', () => {
    expect(fileStamp('2026-12-14T19:00:00.000Z', SP)).toBe('2026-12-14-1600');
    expect(fileStamp('2026-12-15T02:05:00.000Z', SP)).toBe('2026-12-14-2305');
  });

  it('works without an explicit time zone', () => {
    expect(localDayKey('2026-12-15T15:00:00.000Z')).toMatch(/^2026-12-1[56]$/);
  });
});

describe('day helpers', () => {
  it('isDayInRange is inclusive', () => {
    expect(isDayInRange('2026-12-15', '2026-12-15', '2026-12-15')).toBe(true);
    expect(isDayInRange('2026-12-15', '2026-12-01', '2026-12-31')).toBe(true);
    expect(isDayInRange('2026-11-30', '2026-12-01', '2026-12-31')).toBe(false);
    expect(isDayInRange('2027-01-01', '2026-12-01', '2026-12-31')).toBe(false);
  });

  it('isDayKey', () => {
    expect(isDayKey('2026-12-15')).toBe(true);
    expect(isDayKey('15/12/2026')).toBe(false);
    expect(isDayKey('2026-13-40')).toBe(false);
    expect(isDayKey('2026-02-30')).toBe(false); // would silently roll over into March
    expect(isDayKey('2028-02-29')).toBe(true);
    expect(isDayKey('')).toBe(false);
  });

  it('daysBetween floors', () => {
    expect(daysBetween('2026-12-01T00:00:00.000Z', '2026-12-08T00:00:00.000Z')).toBe(7);
    expect(daysBetween('2026-12-01T00:00:00.000Z', '2026-12-07T23:59:59.000Z')).toBe(6);
  });
});
