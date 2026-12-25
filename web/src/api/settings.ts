import { useQuery } from '@tanstack/react-query';
import { callApi } from './client.ts';

export interface PublicSettings {
  depositPercent: string;
  quoteHours: number;
  /** A day such as "2027-01-10", or null if no batch is planned. */
  nextBatchDate: string | null;
}

export function usePublicSettings(): PublicSettings | undefined {
  return useQuery({
    queryKey: ['settings', 'public'],
    queryFn: ({ signal }) =>
      callApi<PublicSettings>('/settings/public', { signal }),
  }).data;
}
