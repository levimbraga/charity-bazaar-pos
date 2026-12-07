import { InvalidTierError } from './errors';
import { MAX_INPUT_CENTS, formatBRL, isCents } from './money';
import type { Cents, TierColorKey } from './types';

export interface TierColor {
  key: TierColorKey;
  name: string;
  hex: string;
}

/** Spec 10.2. Colour is only a helper: the written price is the information. */
export const TIER_COLORS: readonly TierColor[] = [
  { key: 'blue', name: 'Azul', hex: '#1D4ED8' },
  { key: 'red', name: 'Vermelho', hex: '#B91C1C' },
  { key: 'green', name: 'Verde', hex: '#15803D' },
  { key: 'purple', name: 'Roxo', hex: '#7E22CE' },
  { key: 'orange', name: 'Laranja', hex: '#C2410C' },
  { key: 'teal', name: 'Verde-água', hex: '#0F766E' },
  { key: 'amber', name: 'Mostarda', hex: '#A16207' },
  { key: 'pink', name: 'Rosa', hex: '#BE185D' },
  { key: 'slate', name: 'Cinza', hex: '#374151' },
  { key: 'indigo', name: 'Anil', hex: '#4338CA' },
];

export function isTierColorKey(value: unknown): value is TierColorKey {
  return TIER_COLORS.some((color) => color.key === value);
}

export function tierColor(key: TierColorKey): TierColor {
  return TIER_COLORS.find((color) => color.key === key) ?? (TIER_COLORS[0] as TierColor);
}

export const MAX_TIER_LABEL_LENGTH = 20;

/** "R$ 10" for whole reais, "R$ 2,50" when there are cents. Plain spaces. */
export function defaultTierLabel(priceCents: Cents): string {
  const full = formatBRL(priceCents).replace(/\u00a0/g, ' ');
  return priceCents % 100 === 0 ? full.replace(/,00$/, '') : full;
}

export function validateTierPrice(priceCents: unknown): Cents {
  if (!isCents(priceCents) || priceCents <= 0 || priceCents > MAX_INPUT_CENTS) {
    throw new InvalidTierError('price must be > 0');
  }
  return priceCents;
}

export function validateTierLabel(label: string, priceCents: Cents): string {
  const clean = label.trim().slice(0, MAX_TIER_LABEL_LENGTH);
  return clean === '' ? defaultTierLabel(priceCents) : clean;
}
