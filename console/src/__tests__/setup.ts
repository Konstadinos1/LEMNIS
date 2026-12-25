import '@testing-library/jest-dom/vitest';

// The tests of the build tools run without a browser page.
if (typeof window !== 'undefined') {
  Object.defineProperty(window, 'scrollTo', {
    value: () => {},
    writable: true,
  });
}
