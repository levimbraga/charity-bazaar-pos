import type { SharedSettings } from '@charity-bazaar-pos/domain/sync';
import { designTag, tagProblems, type TagArt } from '@charity-bazaar-pos/domain/tagArt';
import type { PriceTier } from '@charity-bazaar-pos/domain/types';
import { barRuns, encodeCode128 } from '../lib/code128';

/** What the art of the tag needs: the contacts and the size. */
export type TagArtSettings = Pick<SharedSettings, 'contacts' | 'tagWidthMm' | 'tagHeightMm'>;
/** The art plus the bazaar's name, used in the titles of the files. */
export type TagSettings = TagArtSettings & Pick<SharedSettings, 'storeName'>;

/** Why no tag can be made with these settings; empty when everything fits. */
export function settingsProblems(settings: TagArtSettings): string[] {
  return tagProblems(
    { widthMm: settings.tagWidthMm, heightMm: settings.tagHeightMm },
    encodeCode128('BZ000').length,
    settings.contacts,
  );
}

/** The back of the tag of one price tier. */
export function buildTag(
  tier: Pick<PriceTier, 'code' | 'priceCents'>,
  settings: TagArtSettings,
): TagArt {
  const modules = encodeCode128(tier.code);
  return designTag({
    widthMm: settings.tagWidthMm,
    heightMm: settings.tagHeightMm,
    priceCents: tier.priceCents,
    code: tier.code,
    modules: modules.length,
    bars: barRuns(modules),
    contacts: settings.contacts,
  });
}

/** SVG path of a rectangle with round corners; also what the PDF library draws. */
export function roundedRectPath(
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): string {
  const right = x + width;
  const bottom = y + height;
  const r = radius;
  return [
    `M ${x + r} ${y}`,
    `L ${right - r} ${y}`,
    `A ${r} ${r} 0 0 1 ${right} ${y + r}`,
    `L ${right} ${bottom - r}`,
    `A ${r} ${r} 0 0 1 ${right - r} ${bottom}`,
    `L ${x + r} ${bottom}`,
    `A ${r} ${r} 0 0 1 ${x} ${bottom - r}`,
    `L ${x} ${y + r}`,
    `A ${r} ${r} 0 0 1 ${x + r} ${y}`,
    'Z',
  ].join(' ');
}
