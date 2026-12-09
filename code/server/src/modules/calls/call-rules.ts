import { CallStatus } from '@prisma/client';

export const RING_TIMEOUT_MS = 60_000;
// clients report every 10s; the margin covers throttled tabs and short outages
export const ABANDON_TIMEOUT_MS = 90_000;
export const ACTIVE: CallStatus[] = ['RINGING', 'ONGOING'];
