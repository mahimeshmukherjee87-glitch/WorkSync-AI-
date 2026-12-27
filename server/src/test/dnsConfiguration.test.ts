import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:dns/promises', () => ({
  setServers: vi.fn(),
}));

import { setServers } from 'node:dns/promises';
import { configureAtlasDnsResolvers } from '../config/dns.js';

describe('Atlas DNS configuration', () => {
  beforeEach(() => {
    vi.mocked(setServers).mockClear();
  });

  it('uses the same Google DNS resolvers as the application server', () => {
    configureAtlasDnsResolvers();

    expect(setServers).toHaveBeenCalledExactlyOnceWith(['8.8.8.8', '8.8.4.4']);
  });
});
