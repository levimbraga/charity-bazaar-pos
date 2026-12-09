import { TAG_COLORS, type TagArt, type TagColor } from '@charity-bazaar-pos/domain/tagArt';
import { roundedRectPath } from './buildTag';
import { ICON_BOX, ICON_PATHS } from './icons';

const fill = (color: TagColor) => (color === 'black' ? '#000' : TAG_COLORS[color]);

/** The same shapes of the PDF, on the screen. */
export function TagPreview({
  art,
  guides,
  label,
  className = '',
}: {
  art: TagArt;
  guides: boolean;
  label: string;
  className?: string;
}) {
  const { hole, safe } = art.guides;
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${art.widthMm} ${art.heightMm}`}
      className={className}
    >
      <rect width={art.widthMm} height={art.heightMm} fill="#fff" />
      {art.shapes.map((shape, index) => {
        switch (shape.kind) {
          case 'bar':
            return (
              <rect
                key={index}
                x={shape.x}
                y={shape.y}
                width={shape.width}
                height={shape.height}
                fill="#000"
              />
            );
          case 'frame':
            return (
              <path
                key={index}
                d={roundedRectPath(shape.x, shape.y, shape.width, shape.height, shape.radius)}
                fill="none"
                stroke={fill(shape.color)}
                strokeWidth={shape.line}
              />
            );
          case 'text':
            return (
              <text
                key={index}
                x={shape.x}
                y={shape.y}
                fontFamily="'Bebas Neue'"
                fontSize={shape.size}
                fill={fill(shape.color)}
              >
                {shape.text}
              </text>
            );
          case 'icon':
            return (
              <path
                key={index}
                transform={`translate(${shape.x} ${shape.y}) scale(${shape.size / ICON_BOX})`}
                d={ICON_PATHS[shape.icon]}
                fill={fill(shape.color)}
              />
            );
        }
      })}
      {guides && (
        <g data-guides fill="none" stroke={TAG_COLORS.guide}>
          <circle cx={hole.x} cy={hole.y} r={hole.radius} strokeWidth={0.28} />
          <rect
            x={safe.x}
            y={safe.y}
            width={safe.width}
            height={safe.height}
            strokeWidth={0.18}
            strokeDasharray="0.35 0.53"
          />
        </g>
      )}
    </svg>
  );
}
