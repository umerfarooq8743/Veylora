import * as matchers from '@testing-library/jest-dom/matchers';

// Register on the global expect (vitest 5 can load a second instance via explicit imports).
expect.extend(matchers);
import { cleanup } from '@testing-library/react';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

if (!window.matchMedia) {
  window.matchMedia = (query) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
}
