/**
 * Resolves static asset URLs with Vite's BASE_URL (essential for GitHub Pages subpath routing).
 */
export function resolveAssetUrl(url) {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) {
    return url;
  }
  const base = import.meta.env?.BASE_URL || '/';
  const cleanBase = base.endsWith('/') ? base : `${base}/`;
  const cleanUrl = url.startsWith('/') ? url.slice(1) : url;
  return `${cleanBase}${cleanUrl}`;
}

/**
 * Returns the full origin + deployment base path (preserving '/HealPath/' on GitHub Pages).
 */
export function getAppBaseUrl() {
  if (typeof window === 'undefined') return '';
  let pathname = window.location.pathname || '/';
  if (pathname.endsWith('index.html')) {
    pathname = pathname.slice(0, -'index.html'.length);
  }
  if (!pathname.endsWith('/')) {
    pathname = `${pathname}/`;
  }
  return `${window.location.origin}${pathname}`;
}

/**
 * Builds an absolute shareable/QR-scannable hash URL preserving subpath deployments.
 */
export function buildAppHashUrl(hashRoute) {
  const cleanRoute = hashRoute.startsWith('#')
    ? hashRoute
    : `#${hashRoute.startsWith('/') ? hashRoute : `/${hashRoute}`}`;
  return `${getAppBaseUrl()}${cleanRoute}`;
}

/**
 * Validates post-login internal redirect targets cleanly, blocking protocol-relative
 * ('//'), backslash ('/\evil.com'), control-character, and external URL open-redirect vectors.
 */
export function sanitizeNextRoute(rawNext) {
  if (typeof rawNext !== 'string') return '';
  const candidate = rawNext.trim();
  if (!candidate.startsWith('/')) return '';
  if (candidate.startsWith('//')) return '';
  if (candidate.includes('\\') || candidate.includes('://')) return '';
  if (/[\x00-\x1f\x7f]/.test(candidate)) return '';
  if (/^\/[\s]*[/\\]/.test(candidate)) return '';
  return candidate;
}
