/**
 * Resolve a file in `public/` against Vite's configured base path.
 *
 * Local development and root deployments use `/`; a GitHub Pages project site
 * uses `/nexium-website/`. Absolute `/assets/...` strings would otherwise point
 * at the github.io root and 404.
 */
export function asset(path: string): string {
  const base = (import.meta.env.BASE_URL || "/").replace(/\/+$/, "/");
  return `${base}${path.replace(/^\/+/, "")}`;
}
