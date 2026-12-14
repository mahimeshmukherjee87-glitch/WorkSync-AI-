import '@testing-library/jest-dom/vitest';

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserverMock implements ResizeObserver {
    constructor(callback: ResizeObserverCallback) {
      void callback;
    }

    observe(target: Element, options?: ResizeObserverOptions) {
      void target;
      void options;
    }

    unobserve(target: Element) {
      void target;
    }

    disconnect() {}
  };
}
