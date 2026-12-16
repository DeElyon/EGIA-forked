import { SuperAdminBillPurchase } from '@/components/admin/super-admin-bill-purchase'
import DashboardLayout from '@/components/layout/dashboard-layout'

export const dynamic = 'force-dynamic'

export default function ParentBillsPage() {
  return <DashboardLayout role="parent"><SuperAdminBillPurchase role="parent" /></DashboardLayout>
}
