/** The number in the field, or null while it is empty / out of range. */
export function parseCount(value: string, min: number, max: number): number | null {
  const number = Number.parseInt(value, 10);
  return Number.isInteger(number) && number >= min && number <= max ? number : null;
}
