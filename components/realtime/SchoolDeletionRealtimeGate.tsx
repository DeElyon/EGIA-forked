'use client'

import { useRealtimeSubscription } from '@/hooks/useRealtimeSubscription'

export function SchoolDeletionRealtimeGate({ schoolId }: { schoolId: string }) {
  useRealtimeSubscription('school_deletion_requests', (event) => {
    const row = event.new as Record<string, unknown> | null
    if (row?.school_id === schoolId && ['PENDING', 'PROCESSING', 'FAILED', 'REJECTED'].includes(String(row.status))) {
      window.location.reload()
    }
  }, { filter: `school_id=eq.${schoolId}` })
  return null
}
