import { useEffect, useState } from 'react';
import { api } from '../api/api';

export function useMembershipPilotMode(ownerId?: string, read = true) {
  const [result, setResult] = useState<{ ownerId: string; mode: 'legacy' | 'offer' }>();
  useEffect(() => {
    if (!ownerId || !read) return;
    let current = true;
    api.getMembershipOffer().then(({ mode }) => {
      if (current) setResult({ ownerId, mode });
    }).catch(() => {
      if (current) setResult(undefined);
    });
    return () => { current = false; };
  }, [ownerId, read]);
  return read && result?.ownerId === ownerId ? result?.mode : undefined;
}
