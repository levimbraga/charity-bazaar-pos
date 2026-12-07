// Shared Vitest setup. DOM-only helpers are loaded lazily so node-environment
// tests (domain, db) do not need jsdom.
import { afterEach } from 'vitest';

if (typeof document !== 'undefined') {
  await import('@testing-library/jest-dom/vitest');
  const { cleanup } = await import('@testing-library/react');
  afterEach(() => cleanup());
}
