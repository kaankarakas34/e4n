export function membershipEntryReferral(params: URLSearchParams) {
  return ['ref', 'referral', 'sponsor', 'refId']
    .map(key => params.get(key)?.trim())
    .find(Boolean) ?? '';
}
