import { setServers } from 'node:dns/promises';

const ATLAS_DNS_RESOLVERS = ['8.8.8.8', '8.8.4.4'] as const;

export function configureAtlasDnsResolvers(): void {
  setServers([...ATLAS_DNS_RESOLVERS]);
}
