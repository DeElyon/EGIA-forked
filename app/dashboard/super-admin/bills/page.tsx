import DashboardLayout from '@/components/layout/dashboard-layout'
import { SuperAdminBillPurchase } from '@/components/admin/super-admin-bill-purchase'

export const dynamic = 'force-dynamic'

export default function SuperAdminBillsPage() {
  return <DashboardLayout role="super-admin"><SuperAdminBillPurchase role="super-admin" /></DashboardLayout>
}
