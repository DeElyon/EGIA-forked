import { SuperAdminBillPurchase } from '@/components/admin/super-admin-bill-purchase'
import DashboardLayout from '@/components/layout/dashboard-layout'

export const dynamic = 'force-dynamic'

export default function TeacherBillsPage() {
  return <DashboardLayout role="teacher"><SuperAdminBillPurchase role="teacher" /></DashboardLayout>
}
