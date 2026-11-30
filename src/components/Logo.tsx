import { useId } from "react";

interface LogoProps {
  compact?: boolean;
  className?: string;
}

export function Logo({ compact = false, className = "" }: LogoProps) {
  const id = useId().replace(/:/g, "");
  return (
    <span className={`logo ${className}`.trim()} aria-label="NexiumFN">
      <svg className="logo-mark" viewBox="0 0 64 64" role="img" aria-hidden="true">
        <defs>
          <linearGradient id={`logo-${id}`} x1="8" y1="4" x2="56" y2="60" gradientUnits="userSpaceOnUse">
            <stop stopColor="#d4bcff" />
            <stop offset=".48" stopColor="#8b5cf6" />
            <stop offset="1" stopColor="#f472d0" />
          </linearGradient>
        </defs>
        <path
          d="M32 5.5 55 18.5v27L32 58.5 9 45.5v-27Z"
          fill="none"
          stroke={`url(#logo-${id})`}
          strokeWidth="2.6"
        />
        <path d="M22 44V20h5.6L36.4 35V20H42v24h-5.6L28.4 29v15Z" fill={`url(#logo-${id})`} />
      </svg>
      {!compact && (
        <span className="logo-word">
          NEXIUM<span>FN</span>
        </span>
      )}
    </span>
  );
}
