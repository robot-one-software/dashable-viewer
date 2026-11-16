// Viewer stub for 'next/navigation' — the panel has no Next router.
// IMPORTANT: every hook returns a STABLE singleton. Fresh objects per render
// invalidate useCallback/useEffect deps downstream on every HA entity update —
// which reset timers (idle return's 10s countdown never fired in the panel).
const noop = () => {};

const ROUTER = {
  push: (_href: string, _options?: unknown) => {},
  replace: (_href: string, _options?: unknown) => {},
  back: noop,
  forward: noop,
  refresh: noop,
  prefetch: (_href: string, _options?: unknown) => {},
};
const SEARCH_PARAMS = new URLSearchParams();
const PARAMS = {};

export const useRouter = () => ROUTER;
export const usePathname = () => '/';
export const useSearchParams = () => SEARCH_PARAMS;
export const useParams = () => PARAMS;
export const redirect = (_url: string, _type?: unknown): never => { throw new Error('redirect() is not available in the viewer'); };
export const notFound = (): never => { throw new Error('notFound() is not available in the viewer'); };
