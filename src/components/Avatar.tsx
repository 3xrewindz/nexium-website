import { initials } from "../lib/format";

export function Avatar({
  name,
  src,
  size = 40,
  className = "",
}: {
  name: string;
  src?: string | null;
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={`avatar ${className}`.trim()}
      style={{ width: size, height: size, fontSize: Math.max(11, size * 0.34) }}
      aria-hidden="true"
    >
      {src ? <img src={src} alt="" loading="lazy" /> : <span>{initials(name) || "N"}</span>}
    </span>
  );
}
