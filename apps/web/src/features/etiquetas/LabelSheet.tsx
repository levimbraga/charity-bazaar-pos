import { useMemo } from 'react';
import {
  designLabel,
  layoutLabels,
  type LabelDesign,
  type LabelPosition,
} from '@charity-bazaar-pos/domain/labels';
import { defaultTierLabel, tierColor } from '@charity-bazaar-pos/domain/tiers';
import type { LabelTemplate, PriceTier } from '@charity-bazaar-pos/domain/types';
import { useStoreName } from '../../hooks/useTagSettings';
import { barRuns, encodeCode128 } from '../../lib/code128';

/** Average glyph width of the bold UI font, as a fraction of the font size (measured generously). */
const BOLD_CHAR_WIDTH = 0.62;

const n = (value: number) => Math.round(value * 1000) / 1000;

/**
 * One label, drawn in millimetres inside the sheet's SVG (viewBox = page in mm).
 * Top to bottom, centred: store name (optional), price, Code 128 bars, readable code.
 * A band in the tier colour runs down the left edge.
 */
function Label({
  position,
  tier,
  design,
  showStoreName,
}: {
  position: LabelPosition;
  tier: PriceTier;
  design: LabelDesign;
  showStoreName: boolean;
}) {
  const storeName = useStoreName();
  const runs = useMemo(() => barRuns(encodeCode128(tier.code)), [tier.code]);
  const { barcode } = design;
  const contentX = position.xMm + design.bandMm;
  const contentWidth = position.widthMm - design.bandMm;
  const centreX = contentX + contentWidth / 2;

  const rows = showStoreName ? 4 : 3;
  const contentHeight =
    design.storeNameMm +
    design.priceMm +
    barcode.heightMm +
    design.codeTextMm +
    (rows - 1) * design.rowGapMm;
  let y = position.yMm + (position.heightMm - contentHeight) / 2;

  const storeY = y;
  if (showStoreName) y += design.storeNameMm + design.rowGapMm;
  const priceY = y;
  y += design.priceMm + design.rowGapMm;
  const barsY = y;
  y += barcode.heightMm + design.rowGapMm;
  const codeY = y;

  const price = defaultTierLabel(tier.priceCents);
  const maxPriceWidth = contentWidth - 2 * design.paddingMm;
  const priceFont = Math.min(
    design.priceMm * 0.86,
    maxPriceWidth / (price.length * BOLD_CHAR_WIDTH),
  );
  const barsX = centreX - barcode.widthMm / 2 + barcode.quietMm;

  return (
    <g data-label-code={tier.code}>
      <rect
        x={n(position.xMm)}
        y={n(position.yMm)}
        width={design.bandMm}
        height={n(position.heightMm)}
        fill={tierColor(tier.colorKey).hex}
      />
      {showStoreName && (
        <text
          x={n(centreX)}
          y={n(storeY + design.storeNameMm * 0.78)}
          fontSize={n(design.storeNameMm * 0.82)}
          textAnchor="middle"
          {...(storeName.length * design.storeNameMm * 0.82 * 0.55 > maxPriceWidth
            ? { textLength: n(maxPriceWidth), lengthAdjust: 'spacingAndGlyphs' }
            : {})}
          fill="#000"
        >
          {storeName}
        </text>
      )}
      <text
        x={n(centreX)}
        y={n(priceY + design.priceMm / 2 + priceFont * 0.36)}
        fontSize={n(priceFont)}
        fontWeight="700"
        textAnchor="middle"
        fill="#000"
        data-label-price=""
      >
        {price}
      </text>
      <g shapeRendering="crispEdges" fill="#000" data-barcode="">
        {runs.map((run) => (
          <rect
            key={run.start}
            x={n(barsX + run.start * barcode.moduleMm)}
            y={n(barsY)}
            width={n(run.width * barcode.moduleMm)}
            height={n(barcode.heightMm)}
          />
        ))}
      </g>
      <text
        x={n(centreX)}
        y={n(codeY + design.codeTextMm * 0.8)}
        fontSize={n(design.codeTextMm * 0.9)}
        textAnchor="middle"
        fill="#000"
        letterSpacing="0.3"
      >
        {tier.code}
      </text>
    </g>
  );
}

export interface LabelSheetProps {
  template: LabelTemplate;
  /** One entry per position of the sheet; null = leave blank. */
  slots: readonly (PriceTier | null)[];
  showStoreName: boolean;
  /** Thin dashed outline around every label (plain paper, to cut with scissors). */
  cutLines?: boolean;
  /** Fits the available width on screen instead of using real millimetres. */
  preview?: boolean;
  className?: string;
}

/**
 * A whole sheet as one SVG whose user unit is the millimetre: what is 63.5
 * wide here prints 63.5 mm wide (at 100% scale). Throws InvalidTemplateError
 * when the template is invalid or the barcode cannot fit the label within spec.
 */
export function LabelSheet({
  template,
  slots,
  showStoreName,
  cutLines = false,
  preview = false,
  className = '',
}: LabelSheetProps) {
  const positions = useMemo(() => layoutLabels(template), [template]);
  const design = useMemo(
    // Every tier code ("BZ" + 3 digits) has the same 90 modules.
    () => designLabel(template, encodeCode128('BZ000').length, { showStoreName }),
    [template, showStoreName],
  );
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${template.pageWidthMm} ${template.pageHeightMm}`}
      width={preview ? undefined : `${template.pageWidthMm}mm`}
      height={preview ? undefined : `${template.pageHeightMm}mm`}
      className={`label-sheet block bg-white ${className}`}
      role="img"
      aria-label="Folha de etiquetas"
    >
      {positions.map((position, index) => {
        const tier = slots[index];
        return (
          <g key={position.number}>
            {(cutLines || preview) && (
              <rect
                x={n(position.xMm)}
                y={n(position.yMm)}
                width={n(position.widthMm)}
                height={n(position.heightMm)}
                fill="none"
                stroke={cutLines ? '#666' : '#cbd5e1'}
                strokeWidth={cutLines ? 0.15 : 0.25}
                strokeDasharray={cutLines ? '1.5 1.5' : undefined}
                className={cutLines ? undefined : 'no-print'}
              />
            )}
            {tier && (
              <Label
                position={position}
                tier={tier}
                design={design}
                showStoreName={showStoreName}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}

const TICKS = Array.from({ length: 101 }, (_, index) => index);

/**
 * Alignment test: the outline and number of every label plus two 100 mm
 * rulers. Printed on plain paper and held against a label sheet (or measured
 * with a ruler), it shows whether the printer is scaling or shifting the page.
 */
export function AlignmentSheet({
  template,
  preview = false,
  className = '',
}: {
  template: LabelTemplate;
  preview?: boolean;
  className?: string;
}) {
  const positions = useMemo(() => layoutLabels(template), [template]);
  const rulerX = template.pageWidthMm / 2 - 50;
  const rulerY = template.pageHeightMm / 2;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${template.pageWidthMm} ${template.pageHeightMm}`}
      width={preview ? undefined : `${template.pageWidthMm}mm`}
      height={preview ? undefined : `${template.pageHeightMm}mm`}
      className={`label-sheet block bg-white ${className}`}
      role="img"
      aria-label="Folha de teste de alinhamento"
    >
      {positions.map((position) => (
        <g key={position.number}>
          <rect
            x={n(position.xMm)}
            y={n(position.yMm)}
            width={n(position.widthMm)}
            height={n(position.heightMm)}
            fill="none"
            stroke="#000"
            strokeWidth={0.2}
            data-outline=""
          />
          <text x={n(position.xMm + 2)} y={n(position.yMm + 5)} fontSize={3} fill="#000">
            {position.number}
          </text>
        </g>
      ))}

      {/* Horizontal ruler on a white strip so it stays readable over the outlines. */}
      <rect
        x={rulerX - 4}
        y={rulerY - 11}
        width={108}
        height={18}
        fill="#fff"
        stroke="#000"
        strokeWidth={0.2}
      />
      <text
        x={template.pageWidthMm / 2}
        y={rulerY - 6}
        fontSize={3.2}
        textAnchor="middle"
        fill="#000"
      >
        Esta régua deve medir exatamente 100 mm (10 cm)
      </text>
      <g stroke="#000" strokeWidth={0.2} shapeRendering="crispEdges" data-ruler="horizontal">
        <line x1={rulerX} y1={rulerY + 4} x2={rulerX + 100} y2={rulerY + 4} />
        {TICKS.map((tick) => (
          <line
            key={tick}
            x1={rulerX + tick}
            x2={rulerX + tick}
            y1={rulerY + 4}
            y2={rulerY + 4 - (tick % 10 === 0 ? 5 : tick % 5 === 0 ? 3.5 : 2)}
          />
        ))}
      </g>
      {[0, 50, 100].map((tick) => (
        <text
          key={tick}
          x={rulerX + tick}
          y={rulerY - 1.6}
          fontSize={2.6}
          textAnchor={tick === 0 ? 'start' : tick === 100 ? 'end' : 'middle'}
          fill="#000"
        >
          {tick}
        </text>
      ))}

      {/* Vertical ruler: catches printers that stretch only one direction. */}
      <rect
        x={template.pageWidthMm / 2 - 6}
        y={rulerY + 12}
        width={12}
        height={104}
        fill="#fff"
        stroke="#000"
        strokeWidth={0.2}
      />
      <g stroke="#000" strokeWidth={0.2} shapeRendering="crispEdges" data-ruler="vertical">
        <line
          x1={template.pageWidthMm / 2 - 3}
          y1={rulerY + 14}
          x2={template.pageWidthMm / 2 - 3}
          y2={rulerY + 114}
        />
        {TICKS.map((tick) => (
          <line
            key={tick}
            y1={rulerY + 14 + tick}
            y2={rulerY + 14 + tick}
            x1={template.pageWidthMm / 2 - 3}
            x2={template.pageWidthMm / 2 - 3 + (tick % 10 === 0 ? 5 : tick % 5 === 0 ? 3.5 : 2)}
          />
        ))}
      </g>
    </svg>
  );
}
