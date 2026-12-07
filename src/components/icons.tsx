// Tiny inline icons (no icon library, nothing to download).

export function TagIcon({ size = 96 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 96 96" fill="none" aria-hidden="true">
      <path
        d="M10 30h52l24 18-24 18H10z"
        stroke="currentColor"
        strokeWidth="5"
        strokeLinejoin="round"
      />
      <circle cx="68" cy="48" r="5" fill="currentColor" />
      <path
        d="M22 40v16M30 40v16M36 40v16M46 40v16M52 40v16"
        stroke="currentColor"
        strokeWidth="4"
      />
    </svg>
  );
}

export function LockIcon({ size = 72 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 72 72" fill="none" aria-hidden="true">
      <rect x="14" y="32" width="44" height="30" rx="5" stroke="currentColor" strokeWidth="5" />
      <path d="M24 32V22a12 12 0 0 1 24 0v10" stroke="currentColor" strokeWidth="5" />
    </svg>
  );
}
