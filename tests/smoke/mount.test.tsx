// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import type { Root } from 'react-dom/client';
import { mountApp } from '../../src/main';

describe('minimal React mount', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('mounts the scaffold marker into a supplied container without console errors', () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const container = document.createElement('div');
    document.body.appendChild(container);
    let root: Root | null = null;
    act(() => {
      root = mountApp(container);
    });
    expect(container.querySelector('[data-testid="scaffold-root"]')).not.toBeNull();
    expect(container.textContent).toContain('RANGE-02');
    expect(container.textContent).toContain('工程脚手架已就绪');
    expect(errors).not.toHaveBeenCalled();
    act(() => {
      root?.unmount();
    });
    expect(container.textContent).toBe('');
  });
});
