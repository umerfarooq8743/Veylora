/**
 * The in-app path a user should return to after signing in. Anything that could leave the
 * site ("//host", "/\host", absolute URLs) is ignored.
 * @param {string | URLSearchParams} search
 * @returns {string | null}
 */
export function safeNextPath(search) {
  const next = new URLSearchParams(search).get('next');
  return next && /^\/(?![/\\])/.test(next) ? next : null;
}

/** Login link that returns to the given location. @param {{ pathname: string, search?: string }} location */
export const loginPath = (location) => `/login?next=${encodeURIComponent(location.pathname + (location.search || ''))}`;
