import DashboardLayout from '@/components/layout/dashboard-layout'
import { WalletPanel } from '@/components/wallet/WalletPanel'

export const dynamic = 'force-dynamic'

export default function SuperAdminWalletPage() {
  return <DashboardLayout role="super-admin"><WalletPanel /></DashboardLayout>
}
