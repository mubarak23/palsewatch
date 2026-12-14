import { buildMockData, type MockData } from './fixtures';

let data: MockData = buildMockData();

/** Mutable in-memory store shared by all handlers. Resets on page reload. */
export const db = {
  get current(): MockData {
    return data;
  },
  /** Rebuild fixtures. Tests call this between cases. */
  reset(now?: number): void {
    data = buildMockData(now);
  },
};
