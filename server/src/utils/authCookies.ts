export function getAuthCookieNames(production: boolean) {
  return production
    ? {
        access: '__Host-worksync_access',
        refresh: '__Host-worksync_refresh',
        challenge: '__Host-worksync_challenge',
      }
    : {
        access: 'worksync_access',
        refresh: 'worksync_refresh',
        challenge: 'worksync_challenge',
      };
}
