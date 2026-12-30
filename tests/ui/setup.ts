import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, vi } from 'vitest';

// Every UI test fails if React or an app component logs a console error.
let capturedConsoleErrors: unknown[][] = [];
beforeEach(() => {
  capturedConsoleErrors = [];
  vi.spyOn(console, 'error').mockImplementation((...args: unknown[]) => {
    capturedConsoleErrors.push(args);
  });
});
afterEach(() => {
  const captured = capturedConsoleErrors;
  capturedConsoleErrors = [];
  vi.restoreAllMocks();
  if (captured.length > 0) {
    throw new Error('console.error during UI test:\n' + captured.map((args) => args.map(String).join(' ')).join('\n'));
  }
});
