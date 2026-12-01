/**
 * Resolves a local asset path (e.g. "/art/cat-mochi.jpg") against Vite's BASE_URL
 * so builds work identically at root "/" (self-hosted/offline) and subpath "/meo-cafe-pos/" (GitHub Pages).
 * Leaves uploaded data:/blob:/https: URLs untouched.
 */
export function assetUrl(
  path: string | null | undefined,
  fallback = '/art/mascot-coffee-cat.jpg',
): string {
  const raw = path || fallback;
  if (/^(data:|blob:|https?:)/i.test(raw)) {
    return raw;
  }
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '');
  const clean = raw.startsWith('/') ? raw : `/${raw}`;
  return `${base}${clean}`;
}
