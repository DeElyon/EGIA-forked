import 'server-only'
import { z } from 'zod'
import { directCouponRequest, getProviderData } from '@/lib/vtu/directcoupon'

export const BILL_SERVICES = ['AIRTIME', 'DATA', 'ELECTRICITY', 'CABLE', 'TALKMORE', 'EXAM_PIN'] as const
export type BillService = typeof BILL_SERVICES[number]

const commonPhone = {
  phone: z.string().trim().regex(/^\+?[0-9]{10,15}$/),
}

export const billPurchaseSchema = z.discriminatedUnion('service', [
  z.object({ service: z.literal('AIRTIME'), networkId: z.string().trim().min(1).max(64), amount: z.number().int().min(50).max(500_000), ...commonPhone }).strict(),
  z.object({ service: z.literal('DATA'), planId: z.string().trim().min(1).max(64), ...commonPhone }).strict(),
  z.object({
    service: z.literal('ELECTRICITY'),
    providerId: z.string().trim().min(1).max(64),
    meterNumber: z.string().trim().min(5).max(32).regex(/^[A-Za-z0-9-]+$/),
    meterType: z.enum(['PREPAID', 'POSTPAID']),
    amount: z.number().int().min(500).max(1_000_000),
    phone: z.string().trim().regex(/^\+?[0-9]{10,15}$/),
    customerName: z.string().trim().min(2).max(120),
    customerAddress: z.string().trim().min(3).max(250),
  }).strict(),
  z.object({ service: z.literal('CABLE'), providerId: z.string().trim().min(1).max(64), packageId: z.string().trim().min(1).max(64), smartcardNumber: z.string().trim().min(5).max(32).regex(/^[A-Za-z0-9-]+$/), customerName: z.string().trim().min(2).max(120) }).strict(),
  z.object({ service: z.literal('TALKMORE'), networkId: z.string().trim().min(1).max(64), planId: z.string().trim().min(1).max(64), ...commonPhone }).strict(),
  z.object({ service: z.literal('EXAM_PIN'), boardId: z.string().trim().min(1).max(64), quantity: z.number().int().min(1).max(20) }).strict(),
])

export type BillPurchaseInput = z.infer<typeof billPurchaseSchema>
export type ResolvedBill = {
  amount: number
  description: string
  recipientMasked: string | null
  providerPath: string
  providerBody: Record<string, string | number>
}

export async function getBillCatalog(service: BillService, providerId?: string, boardId?: string, networkId?: string) {
  const path = service === 'DATA' ? '/api/plans'
    : service === 'AIRTIME' ? '/api/airtime?networks'
    : service === 'ELECTRICITY' ? '/api/electricity?providers'
    : service === 'CABLE' ? providerId ? `/api/cable?packages&provider_id=${encodeURIComponent(providerId)}` : '/api/cable?providers'
    : service === 'TALKMORE' ? networkId ? `/api/talkmore?plans&network_id=${encodeURIComponent(networkId)}` : '/api/talkmore?networks'
    : '/api/exam_pin?boards'
  const data = getProviderData(await directCouponRequest(path))
  // DirectCoupon's boards endpoint includes both board IDs and prices; it has no board_id detail endpoint.
  return service === 'EXAM_PIN' && boardId
    ? data.filter((item) => matchesId(item, boardId))
    : data
}

export async function verifyElectricityMeter(providerId: string, meterNumber: string, meterType: 'PREPAID' | 'POSTPAID') {
  const result = await directCouponRequest('/api/electricity?verify', {
    method: 'POST',
    body: { provider_id: providerId, meter_number: meterNumber, type: meterType.toLowerCase() },
  })
  if (!result.data) throw new Error('The meter could not be verified.')
  return result.data
}

export async function resolveBill(input: BillPurchaseInput, idempotencyKey: string): Promise<ResolvedBill> {
  let amount: number
  let description: string
  let recipientMasked: string | null = null
  let providerPath: string
  let providerBody: Record<string, string | number>

  if (input.service === 'AIRTIME') {
    const catalog = await getBillCatalog(input.service)
    if (!catalog.some((item) => matchesId(item, input.networkId))) throw new Error('Choose a valid network from the available options.')
    amount = input.amount
    description = 'AIRTIME top-up'
    recipientMasked = mask(input.phone)
    providerPath = '/api/airtime'
    providerBody = { network_id: input.networkId, phone: input.phone, amount: input.amount }
  } else if (input.service === 'TALKMORE') {
    const networks = await getBillCatalog('TALKMORE')
    if (!networks.some((item) => matchesId(item, input.networkId))) throw new Error('Choose a valid Talkmore network.')
    const plans = await getBillCatalog('TALKMORE', undefined, undefined, input.networkId)
    const plan = plans.find((item) => matchesId(item, input.planId))
    if (!plan) throw new Error('Choose a valid Talkmore plan for this network.')
    amount = numericField(plan, ['price', 'amount', 'amount_paid', 'cost'])
    if (amount <= 0) throw new Error('The provider did not return a valid price for this Talkmore plan.')
    description = String(plan.name || plan.plan_name || 'Talkmore plan').slice(0, 100)
    recipientMasked = mask(input.phone)
    const networkNumericId = Number(input.networkId)
    const planNumericId = Number(input.planId)
    if (!Number.isSafeInteger(networkNumericId) || networkNumericId < 1 || !Number.isSafeInteger(planNumericId) || planNumericId < 1) {
      throw new Error('The selected Talkmore network or plan has an invalid provider ID.')
    }
    providerPath = '/api/talkmore'
    providerBody = { network_id: networkNumericId, plan_id: planNumericId, phone: input.phone }
  } else if (input.service === 'DATA') {
    const plans = await getBillCatalog('DATA')
    const plan = plans.find((item) => matchesId(item, input.planId))
    if (!plan) throw new Error('Choose a valid data plan from the available options.')
    amount = numericField(plan, ['amount', 'price', 'amount_paid', 'cost'])
    if (amount <= 0) throw new Error('The provider did not return a valid price for this data plan.')
    description = String(plan.name || plan.plan_name || plan.plan_size || 'Data plan').slice(0, 100)
    recipientMasked = mask(input.phone)
    const planId = Number(input.planId)
    if (!Number.isSafeInteger(planId) || planId < 1) throw new Error('The selected data plan has an invalid provider ID.')
    providerPath = '/api/loadCoupon'
    providerBody = { plan_id: planId, phone_number: input.phone, custom_ref: idempotencyKey }
  } else if (input.service === 'ELECTRICITY') {
    await verifyElectricityMeter(input.providerId, input.meterNumber, input.meterType)
    amount = input.amount
    description = `${input.meterType} electricity bill`
    recipientMasked = mask(input.meterNumber)
    providerPath = '/api/electricity'
    providerBody = {
      provider_id: numericProviderId(input.providerId),
      meter_number: input.meterNumber,
      type: input.meterType.toLowerCase(),
      amount: input.amount,
      phone: input.phone,
      customer_name: input.customerName,
      customer_address: input.customerAddress,
    }
  } else if (input.service === 'CABLE') {
    const packages = await getBillCatalog('CABLE', input.providerId)
    const selected = packages.find((item) => matchesId(item, input.packageId))
    if (!selected) throw new Error('Choose a valid cable package from the available options.')
    amount = numericField(selected, ['amount', 'price', 'cost'])
    if (amount <= 0) throw new Error('The provider did not return a valid price for this package.')
    description = String(selected.name || selected.package_name || 'Cable TV package').slice(0, 100)
    recipientMasked = mask(input.smartcardNumber)
    providerPath = '/api/cable'
    providerBody = {
      package_id: numericProviderId(input.packageId),
      smart_card: input.smartcardNumber,
      customer_name: input.customerName,
    }
  } else {
    const boards = await getBillCatalog('EXAM_PIN')
    if (!boards.some((item) => matchesId(item, input.boardId))) throw new Error('Choose a valid exam board from the available options.')
    const board = boards.find((item) => matchesId(item, input.boardId))
    if (!board) throw new Error('The provider did not return pricing for this exam board.')
    const price = numericField(board, ['amount', 'price', 'cost'])
    if (price <= 0) throw new Error('The provider did not return a valid price for this exam PIN.')
    amount = price * input.quantity
    description = `${String(board.name || board.board_name || 'Exam PIN').slice(0, 80)} x ${input.quantity}`
    providerPath = '/api/exam_pin'
    providerBody = { board_id: numericProviderId(input.boardId), quantity: input.quantity }
  }

  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000) {
    throw new Error('The bill amount returned by the provider is invalid.')
  }
  return { amount: Math.round(amount * 100) / 100, description, recipientMasked, providerPath, providerBody }
}

function matchesId(item: Record<string, unknown>, id: string) {
  return ['id', 'plan_id', 'network_id', 'provider_id', 'package_id', 'board_id']
    .some((key) => String(item[key] ?? '') === id)
}

function numericField(item: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const amount = Number(item[key])
    if (Number.isFinite(amount) && amount > 0) return amount
  }
  return 0
}

function mask(value: string) {
  return `${'*'.repeat(Math.max(0, value.length - 4))}${value.slice(-4)}`
}

function numericProviderId(value: string) {
  const numeric = Number(value)
  if (!Number.isSafeInteger(numeric) || numeric < 1) throw new Error('The selected provider returned an invalid ID.')
  return numeric
}
