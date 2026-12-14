/**
 * `?mock=empty|error|loading` switch, read from the page URL (browser) or the request URL.
 * - empty:   lists return no rows, summaries return zeros, detail endpoints 404
 * - error:   data endpoints return 500
 * - loading: data endpoints never respond (to inspect skeletons)
 * Auth endpoints ignore the switch so the app shell still renders.
 */
export type MockMode = 'normal' | 'empty' | 'error' | 'loading';

const MODES: readonly MockMode[] = ['normal', 'empty', 'error', 'loading'];

let override: MockMode | null = null;

/** Force a mode (tests). Pass null to go back to URL-driven behavior. */
export function setMockMode(mode: MockMode | null): void {
  override = mode;
}

function parse(value: string | null | undefined): MockMode | null {
  return value && (MODES as readonly string[]).includes(value) ? (value as MockMode) : null;
}

export function getMockMode(request?: Request): MockMode {
  if (override) return override;
  const fromRequest = request ? parse(new URL(request.url).searchParams.get('mock')) : null;
  if (fromRequest) return fromRequest;
  if (typeof window !== 'undefined') {
    const fromPage = parse(new URLSearchParams(window.location.search).get('mock'));
    if (fromPage) return fromPage;
  }
  return 'normal';
}
