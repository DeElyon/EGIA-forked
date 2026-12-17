import 'server-only'
import { z } from 'zod'
import {
  getSmeApiCatalog,
  getSmeApiDataPlans,
  getSmeApiData,
  smeApiRequest,
} from '@/lib/vtu/smeapi'

export const BILL_SERVICES = [
  'AIRTIME',
  'DATA',
  'ELECTRICITY',
  'CABLE',
  'EXAM_PIN',
  'DATA_PIN',
  'RECHARGE_PIN',
  'BULK_SMS',
  'SMILE_DATA',
  'ALPHA_TOPUP',
  'KIRANI',
  'NIN_VERIFY',
  'BVN_VERIFY',
  'PNV_VERIFY',
  'TIN_VERIFY',
  'TIN_REGISTER',
] as const
export type BillService = typeof BILL_SERVICES[number]

const phone = z.string().trim().regex(/^\+?[0-9]{10,15}$/)
const ref = z.string().trim().min(1).max(128).optional()
const slip = z.enum(['regular', 'standard', 'premium']).default('regular')

export const billPurchaseSchema = z.discriminatedUnion('service', [
  z.object({
    service: z.literal('AIRTIME'),
    networkId: z.string().trim().min(1).max(16),
    phone,
    amount: z.number().int().min(50).max(500_000),
    airtimeType: z.enum(['VTU', 'Share And Sell', 'Momo', 'Awoof']).default('VTU'),
    portedNumber: z.boolean().default(false),
    ref,
  }).strict(),
  z.object({
    service: z.literal('DATA'),
    planId: z.string().trim().min(1).max(64),
    phone,
    portedNumber: z.boolean().default(false),
    ref,
  }).strict(),
  z.object({
    service: z.literal('ELECTRICITY'),
    providerId: z.string().trim().min(1).max(64),
    meterNumber: z.string().trim().min(5).max(32).regex(/^[A-Za-z0-9-]+$/),
    meterType: z.enum(['PREPAID', 'POSTPAID']),
    amount: z.number().int().min(1_000).max(1_000_000),
    phone,
    ref,
  }).strict(),
  z.object({
    service: z.literal('CABLE'),
    providerId: z.string().trim().min(1).max(64),
    planId: z.string().trim().min(1).max(64),
    iucNumber: z.string().trim().min(5).max(32).regex(/^[A-Za-z0-9-]+$/),
    phone,
    subtype: z.enum(['renew', 'change']).default('renew'),
    ref,
  }).strict(),
  z.object({
    service: z.literal('EXAM_PIN'),
    providerId: z.string().trim().min(1).max(64),
    quantity: z.number().int().min(1).max(20),
    ref,
  }).strict(),
  z.object({
    service: z.literal('DATA_PIN'),
    networkId: z.string().trim().min(1).max(16),
    planId: z.string().trim().min(1).max(64),
    quantity: z.number().int().min(1).max(1_000),
    businessName: z.string().trim().min(1).max(80),
    ref,
  }).strict(),
  z.object({
    service: z.literal('RECHARGE_PIN'),
    networkId: z.string().trim().min(1).max(16),
    amount: z.number().int().min(50).max(500_000),
    quantity: z.number().int().min(1).max(1_000),
    businessName: z.string().trim().min(1).max(80),
    ref,
  }).strict(),
  z.object({
    service: z.literal('BULK_SMS'),
    sender: z.string().trim().min(1).max(12),
    message: z.string().trim().min(1).max(1_000),
    phone: z.string().trim().min(11).max(500),
    amount: z.number().int().min(1).max(1_000_000),
    ref,
  }).strict(),
  z.object({
    service: z.literal('SMILE_DATA'),
    phone,
    actype: z.enum(['PhoneNumber', 'AccountNumber']).default('PhoneNumber'),
    bundleTypeCode: z.string().trim().min(1).max(128),
    amount: z.number().int().min(1).max(1_000_000),
    ref,
  }).strict(),
  z.object({
    service: z.literal('ALPHA_TOPUP'),
    amount: z.number().int().min(1).max(1_000_000),
    phone,
    ref,
  }).strict(),
  z.object({
    service: z.literal('KIRANI'),
    planId: z.string().trim().min(1).max(128),
    phone,
    amount: z.number().int().min(1).max(1_000_000),
    ref,
  }).strict(),
  z.object({
    service: z.literal('NIN_VERIFY'),
    nin: z.string().trim().regex(/^\d{11}$/),
    slip,
    amount: z.number().int().min(1).max(1_000_000),
    ref,
  }).strict(),
  z.object({
    service: z.literal('BVN_VERIFY'),
    bvn: z.string().trim().regex(/^\d{11}$/),
    slip,
    amount: z.number().int().min(1).max(1_000_000),
    ref,
  }).strict(),
  z.object({
    service: z.literal('PNV_VERIFY'),
    phone,
    slip,
    amount: z.number().int().min(1).max(1_000_000),
    ref,
  }).strict(),
  z.object({
    service: z.literal('TIN_VERIFY'),
    tin: z.string().trim().min(1).max(80).regex(/^[A-Za-z0-9-]+$/),
    amount: z.number().int().min(1).max(1_000_000),
    ref,
  }).strict(),
  z.object({
    service: z.literal('TIN_REGISTER'),
    type: z.enum(['individual', 'corporate']),
    nin: z.string().trim().regex(/^\d{11}$/).optional(),
    firstName: z.string().trim().min(1).max(80).optional(),
    lastName: z.string().trim().min(1).max(80).optional(),
    dateOfBirth: z.string().trim().max(32).optional(),
    rc: z.string().trim().min(1).max(80).optional(),
    cacTypeId: z.string().trim().min(1).max(80).optional(),
    amount: z.number().int().min(1).max(1_000_000),
    ref,
  }).strict(),
]).superRefine((value, context) => {
  if (value.service === 'TIN_REGISTER' && value.type === 'individual' &&
    (!value.nin || !value.firstName || !value.lastName || !value.dateOfBirth)) {
    context.addIssue({ code: 'custom', message: 'Individual TIN registration requires NIN, first name, last name and date of birth.' })
  }
  if (value.service === 'TIN_REGISTER' && value.type === 'corporate' &&
    (!value.rc || !value.cacTypeId)) {
    context.addIssue({ code: 'custom', message: 'Corporate TIN registration requires RC number and CAC type ID.' })
  }
})

export type BillPurchaseInput = z.infer<typeof billPurchaseSchema>
export type ResolvedBill = {
  amount: number
  description: string
  recipientMasked: string | null
  providerPath: string
  providerBody: Record<string, string | number | boolean>
}

const NETWORKS = [
  { id: '1', name: 'MTN' },
  { id: '2', name: 'GLO' },
  { id: '3', name: '9MOBILE' },
  { id: '4', name: 'AIRTEL' },
] as const

export async function getBillCatalog(
  service: BillService,
  providerId?: string,
  boardId?: string,
  networkId?: string,
): Promise<Record<string, unknown>[]> {
  if (service === 'AIRTIME') {
    return NETWORKS.map((network) => ({ id: network.id, name: network.name }) as Record<string, unknown>)
  }
  if (service === 'DATA') {
    const data = getSmeApiData(await getSmeApiDataPlans())
    return data.filter((item) => !networkId || itemNetworkId(item) === networkId)
  }

  const catalog = getSmeApiData(await getSmeApiCatalog())
  const section = catalogSection(catalog, service)
  if (service === 'CABLE' && providerId) {
    const provider = section.find((item) => matchesId(item, providerId))
    return arrayField(provider, ['plans', 'packages', 'cable_plans'])
  }
  if (service === 'EXAM_PIN' && boardId) {
    return section.filter((item) => matchesId(item, boardId))
  }
  return section
}

export async function verifyCableIuc(providerId: string, iucNumber: string) {
  const result = await smeApiRequest('/api/cabletv/verify/', {
    provider: numericProviderId(providerId),
    iucnumber: iucNumber,
  })
  return result.data
}

export async function verifyElectricityMeter(providerId: string, meterNumber: string, meterType: 'PREPAID' | 'POSTPAID') {
  const result = await smeApiRequest('/api/electricity/verify/', {
    provider: numericProviderId(providerId),
    meternumber: meterNumber,
    metertype: meterType.toLowerCase(),
  })
  return result.data
}

export async function resolveBill(input: BillPurchaseInput, idempotencyKey: string): Promise<ResolvedBill> {
  const reference = input.ref || idempotencyKey
  if (input.service === 'AIRTIME') {
    return {
      amount: input.amount,
      description: `Airtime top-up`,
      recipientMasked: mask(input.phone),
      providerPath: '/api/airtime/',
      providerBody: {
        network: numericProviderId(input.networkId),
        phone: input.phone,
        amount: input.amount,
        airtime_type: input.airtimeType,
        ported_number: input.portedNumber,
        ref: reference,
      },
    }
  }
  if (input.service === 'DATA') {
    const plan = (await getBillCatalog('DATA')).find((item) => matchesId(item, input.planId))
    if (!plan) throw new Error('Choose a valid data plan from the available options.')
    const networkId = itemNetworkId(plan)
    if (!networkId) throw new Error('The selected data plan does not include a network ID.')
    const amount = numericField(plan, ['amount', 'price', 'cost'])
    if (amount <= 0) throw new Error('The provider did not return a valid price for this data plan.')
    if (amount > 1_000_000) throw new Error('The bill amount returned by the provider is invalid.')
    return {
      amount,
      description: String(plan.name || plan.plan_name || plan.plan_size || 'Data plan').slice(0, 100),
      recipientMasked: mask(input.phone),
      providerPath: '/api/data/',
      providerBody: {
        network: numericProviderId(networkId),
        data_plan: numericProviderId(input.planId),
        phone: input.phone,
        ported_number: input.portedNumber,
        ref: reference,
      },
    }
  }
  if (input.service === 'ELECTRICITY') {
    await verifyElectricityMeter(input.providerId, input.meterNumber, input.meterType)
    return {
      amount: input.amount,
      description: `${input.meterType} electricity payment`,
      recipientMasked: mask(input.meterNumber),
      providerPath: '/api/electricity/',
      providerBody: {
        provider: numericProviderId(input.providerId),
        meternumber: input.meterNumber,
        metertype: input.meterType.toLowerCase(),
        phone: input.phone,
        amount: input.amount,
        ref: reference,
      },
    }
  }
  if (input.service === 'CABLE') {
    await verifyCableIuc(input.providerId, input.iucNumber)
    const plans = await getBillCatalog('CABLE', input.providerId)
    const plan = plans.find((item) => matchesId(item, input.planId))
    if (!plan) throw new Error('Choose a valid cable plan from the available options.')
    const amount = numericField(plan, ['amount', 'price', 'cost'])
    if (amount <= 0) throw new Error('The provider did not return a valid price for this cable plan.')
    return {
      amount,
      description: String(plan.name || plan.plan_name || 'Cable TV plan').slice(0, 100),
      recipientMasked: mask(input.iucNumber),
      providerPath: '/api/cabletv/',
      providerBody: {
        provider: numericProviderId(input.providerId),
        plan: numericProviderId(input.planId),
        iucnumber: input.iucNumber,
        phone: input.phone,
        subtype: input.subtype,
        ref: reference,
      },
    }
  }
  if (input.service === 'EXAM_PIN') {
    const provider = (await getBillCatalog('EXAM_PIN')).find((item) => matchesId(item, input.providerId))
    const amount = numericField(provider, ['amount', 'price', 'cost'])
    if (!provider || amount <= 0) throw new Error('The provider did not return a valid exam PIN price.')
    return {
      amount: amount * input.quantity,
      description: `Exam PINs x ${input.quantity}`,
      recipientMasked: null,
      providerPath: '/api/exam/',
      providerBody: { provider: numericProviderId(input.providerId), quantity: input.quantity, ref: reference },
    }
  }
  if (input.service === 'DATA_PIN') {
    return {
      amount: input.quantity * providerAmount(await getBillCatalog('DATA_PIN'), input.planId),
      description: `Data cards x ${input.quantity}`,
      recipientMasked: null,
      providerPath: '/api/datapin/',
      providerBody: {
        network: numericProviderId(input.networkId),
        data_plan: numericProviderId(input.planId),
        quantity: input.quantity,
        businessname: input.businessName,
        ref: reference,
      },
    }
  }
  if (input.service === 'RECHARGE_PIN') {
    return {
      amount: input.amount * input.quantity,
      description: `Recharge cards x ${input.quantity}`,
      recipientMasked: null,
      providerPath: '/api/rechargepin/',
      providerBody: {
        network: numericProviderId(input.networkId),
        amount: input.amount,
        quantity: input.quantity,
        businessname: input.businessName,
        ref: reference,
      },
    }
  }
  if (input.service === 'BULK_SMS') {
    return {
      amount: input.amount,
      description: 'Bulk SMS',
      recipientMasked: mask(input.phone),
      providerPath: '/api/bulksms/',
      providerBody: { sender: input.sender, message: input.message, phone: input.phone, ref: reference },
    }
  }
  if (input.service === 'SMILE_DATA') {
    return {
      amount: input.amount,
      description: 'Smile data bundle',
      recipientMasked: mask(input.phone),
      providerPath: '/api/smile-data/',
      providerBody: {
        PhoneNumber: input.phone,
        actype: input.actype,
        BundleTypeCode: input.bundleTypeCode,
        ref: reference,
      },
    }
  }
  if (input.service === 'ALPHA_TOPUP') {
    return {
      amount: input.amount,
      description: 'Alpha top-up',
      recipientMasked: mask(input.phone),
      providerPath: '/api/alphatopup/',
      providerBody: { amount: input.amount, phone: input.phone, ref: reference },
    }
  }
  if (input.service === 'KIRANI') {
    return {
      amount: input.amount,
      description: 'Kirani package',
      recipientMasked: mask(input.phone),
      providerPath: '/api/kirani/',
      providerBody: { plan_id: input.planId, number: input.phone, ref: reference },
    }
  }
  if (input.service === 'NIN_VERIFY') {
    return {
      amount: input.amount,
      description: 'NIN verification',
      recipientMasked: mask(input.nin),
      providerPath: '/api/nin/',
      providerBody: { nin: input.nin, slip: input.slip, ref: reference },
    }
  }
  if (input.service === 'BVN_VERIFY') {
    return {
      amount: input.amount,
      description: 'BVN verification',
      recipientMasked: mask(input.bvn),
      providerPath: '/api/bvn/',
      providerBody: { bvn: input.bvn, slip: input.slip, ref: reference },
    }
  }
  if (input.service === 'PNV_VERIFY') {
    return {
      amount: input.amount,
      description: 'NIN by phone verification',
      recipientMasked: mask(input.phone),
      providerPath: '/api/pnv/',
      providerBody: { phone: input.phone, slip: input.slip, ref: reference },
    }
  }
  if (input.service === 'TIN_VERIFY') {
    return {
      amount: input.amount,
      description: 'TIN / CAC verification',
      recipientMasked: null,
      providerPath: '/api/tin/',
      providerBody: { tin: input.tin, ref: reference },
    }
  }
  const body: Record<string, string | number | boolean> = {
    type: input.type,
    ref: reference,
  }
  if (input.type === 'individual') {
    body.nin = input.nin!
    body.firstName = input.firstName!
    body.lastName = input.lastName!
    body.dateOfBirth = input.dateOfBirth!
  } else {
    body.rc = input.rc!
    body.cac_type_id = input.cacTypeId!
  }
  return {
    amount: input.amount,
    description: 'TIN registration',
    recipientMasked: null,
    providerPath: '/api/v1/tin/register/',
    providerBody: body,
  }
}

function catalogSection(catalog: Record<string, unknown>[], service: BillService) {
  const keyMap: Partial<Record<BillService, string[]>> = {
    CABLE: ['cable', 'cabletv', 'cable_tv'],
    ELECTRICITY: ['electricity'],
    EXAM_PIN: ['exam', 'exam_pin', 'exampin'],
    DATA_PIN: ['datapin', 'data_pin', 'data_cards'],
    RECHARGE_PIN: ['rechargepin', 'recharge_pin', 'recharge_cards'],
  }
  const keys = keyMap[service] || []
  const root = catalog[0] || {}
  for (const key of keys) {
    const value = root[key]
    if (Array.isArray(value)) return value.filter(isRecord)
    if (isRecord(value)) {
      const nested = Object.values(value).find(Array.isArray)
      if (Array.isArray(nested)) return nested.filter(isRecord)
    }
  }
  return catalog
}

function arrayField(record: Record<string, unknown> | undefined, keys: string[]) {
  if (!record) return []
  for (const key of keys) {
    const value = record[key]
    if (Array.isArray(value)) return value.filter(isRecord)
  }
  return []
}

function providerAmount(catalog: Record<string, unknown>[], id: string) {
  const item = catalog.find((entry) => matchesId(entry, id))
  const amount = numericField(item, ['amount', 'price', 'cost'])
  if (amount <= 0) throw new Error('The provider did not return a valid price for this plan.')
  return amount
}

function matchesId(item: Record<string, unknown> | undefined, id: string) {
  if (!item) return false
  return ['id', 'plan_id', 'network_id', 'provider_id', 'package_id', 'board_id', 'plan', 'provider']
    .some((key) => String(item[key] ?? '') === id)
}

function itemNetworkId(item: Record<string, unknown>) {
  for (const key of ['network_id', 'networkId', 'network', 'operator_id']) {
    const value = item[key]
    if (typeof value === 'string' || typeof value === 'number') return String(value)
  }
  return ''
}

function numericField(item: Record<string, unknown> | undefined, keys: string[]) {
  if (!item) return 0
  for (const key of keys) {
    const amount = Number(item[key])
    if (Number.isFinite(amount) && amount > 0) return amount
  }
  return 0
}

function numericProviderId(value: string) {
  const numeric = Number(value)
  if (!Number.isSafeInteger(numeric) || numeric < 1) {
    throw new Error('The selected provider returned an invalid ID.')
  }
  return numeric
}

function mask(value: string) {
  return `${'*'.repeat(Math.max(0, value.length - 4))}${value.slice(-4)}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
