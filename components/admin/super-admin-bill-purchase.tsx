'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, CreditCard, Loader2, RefreshCw, ShieldCheck, Wallet, Zap } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

type Service = 'AIRTIME' | 'DATA' | 'ELECTRICITY' | 'CABLE' | 'TALKMORE' | 'EXAM_PIN'
type CatalogItem = Record<string, unknown>
type PurchaseRecord = {
  id: string
  service: string
  status: string
  paymentMethod?: string
  paymentReference?: string | null
  amount: string | null
  providerReference: string | null
  recipientMasked: string | null
  description: string | null
  providerResult?: unknown
  createdAt: string
}
type BillRole = 'super-admin' | 'teacher' | 'admin' | 'parent' | 'guest'

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

async function readJsonResponse(response: Response): Promise<Record<string, unknown>> {
  const raw = await response.text()
  if (!raw.trim()) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    return asRecord(parsed) ?? {}
  } catch {
    throw new Error(response.ok ? 'The server returned an unreadable response. Please retry.' : `Request failed (${response.status}). Please retry.`)
  }
}

function responseError(body: Record<string, unknown>, fallback: string) {
  if (typeof body.error === 'string') return body.error
  if (typeof body.message === 'string') return body.message
  if (typeof body.desc === 'string') return body.desc
  if (typeof body.detail === 'string') return body.detail
  if (typeof body.code === 'string') return `${fallback} (provider code ${body.code})`
  return fallback
}

const serviceNames: Record<Service, string> = {
  AIRTIME: 'Airtime',
  DATA: 'Mobile data',
  ELECTRICITY: 'Electricity',
  CABLE: 'Cable TV',
  TALKMORE: 'Talkmore',
  EXAM_PIN: 'Exam PINs',
}

const serviceLabels: Service[] = ['AIRTIME', 'DATA', 'ELECTRICITY', 'CABLE', 'TALKMORE', 'EXAM_PIN']

export function SuperAdminBillPurchase({ role = 'super-admin' }: { role?: BillRole }) {
  const isSuperAdmin = role === 'super-admin'
  const isGuest = role === 'guest'
  const [email, setEmail] = useState('')
  const [service, setService] = useState<Service>('AIRTIME')
  const [items, setItems] = useState<CatalogItem[]>([])
  const [packages, setPackages] = useState<CatalogItem[]>([])
  const [providerId, setProviderId] = useState('')
  const [dataNetworkId, setDataNetworkId] = useState('')
  const [selectionId, setSelectionId] = useState('')
  const [phone, setPhone] = useState('')
  const [amount, setAmount] = useState('')
  const [meterNumber, setMeterNumber] = useState('')
  const [meterType, setMeterType] = useState<'PREPAID' | 'POSTPAID'>('PREPAID')
  const [smartcardNumber, setSmartcardNumber] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerAddress, setCustomerAddress] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [verifiedMeter, setVerifiedMeter] = useState<unknown>(null)
  const [loadingCatalog, setLoadingCatalog] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [purchasing, setPurchasing] = useState(false)
  const [result, setResult] = useState<unknown>(null)
  const [history, setHistory] = useState<PurchaseRecord[]>([])
  const [loadingHistory, setLoadingHistory] = useState(true)
  const [paymentMethod, setPaymentMethod] = useState<'WALLET' | 'PAYSTACK' | 'PROVIDER_BALANCE'>(() => isGuest ? 'PAYSTACK' : 'WALLET')
  const [walletPin, setWalletPin] = useState('')
  const [walletBalance, setWalletBalance] = useState<string | null>(null)
  const [providerBalance, setProviderBalance] = useState<number | null>(null)
  const [providerBalanceError, setProviderBalanceError] = useState('')
  const checkingPayments = useRef(false)

  const requestCatalog = useCallback(async (targetService: Service, extra?: Record<string, string>) => {
    const params = new URLSearchParams({ service: targetService, ...extra })
    const url = isSuperAdmin ? '/api/v1/admin/vtu/catalog' : isGuest ? '/api/v1/public/bills/catalog' : '/api/v1/bills/catalog'
    const response = await fetch(`${url}?${params}`, { cache: 'no-store' })
    const body = await readJsonResponse(response)
    if (!response.ok) throw new Error(responseError(body, 'Bill options could not be loaded.'))
    return Array.isArray(body.data) ? body.data as CatalogItem[] : []
  }, [isGuest, isSuperAdmin])

  const loadHistory = useCallback(async () => {
    if (isGuest) {
      setHistory([])
      return
    }
    const response = await fetch(isSuperAdmin ? '/api/v1/admin/vtu/purchases' : '/api/v1/bills/purchases', { cache: 'no-store' })
    const body = await readJsonResponse(response)
    if (!response.ok) throw new Error(responseError(body, 'Purchase history could not be loaded.'))
    setHistory(Array.isArray(body.purchases) ? body.purchases as PurchaseRecord[] : [])
    if (typeof body.walletBalance === 'string') setWalletBalance(body.walletBalance)
  }, [isGuest, isSuperAdmin])

  const loadProviderBalance = useCallback(async () => {
    if (!isSuperAdmin) return
    try {
      const response = await fetch('/api/v1/admin/vtu/account', { cache: 'no-store' })
      const body = await readJsonResponse(response)
      if (!response.ok) throw new Error(responseError(body, 'DirectCoupon balance could not be loaded.'))
      const balance = Number(body.walletBalance)
      if (!Number.isFinite(balance) || balance < 0) throw new Error('DirectCoupon balance response is invalid.')
      setProviderBalance(balance)
      setProviderBalanceError('')
    } catch (error) {
      setProviderBalance(null)
      setProviderBalanceError(error instanceof Error ? error.message : 'DirectCoupon balance could not be loaded.')
    }
  }, [isSuperAdmin])

  useEffect(() => {
    let active = true
    setLoadingCatalog(true)
    setItems([])
    setPackages([])
    setProviderId('')
    setDataNetworkId('')
    setSelectionId('')
    setVerifiedMeter(null)
    requestCatalog(service).then((catalog) => {
      if (active) setItems(catalog)
    }).catch((error: unknown) => {
      if (active) toast.error(error instanceof Error ? error.message : 'Bill options could not be loaded.')
    }).finally(() => {
      if (active) setLoadingCatalog(false)
    })
    return () => { active = false }
  }, [requestCatalog, service])

  useEffect(() => {
    if (!['CABLE', 'TALKMORE'].includes(service) || !providerId) {
      setPackages([])
      return
    }
    let active = true
    const catalogRequest = service === 'TALKMORE'
      ? requestCatalog(service, { networkId: providerId })
      : requestCatalog(service, { providerId })
    catalogRequest.then((catalog) => {
      if (active) setPackages(catalog)
    }).catch((error: unknown) => {
      if (active) toast.error(error instanceof Error ? error.message : 'Service plans could not be loaded.')
    })
    return () => { active = false }
  }, [providerId, requestCatalog, service])

  useEffect(() => {
    if (service !== 'EXAM_PIN' || !selectionId) {
      setPackages([])
      return
    }
    let active = true
    requestCatalog(service, { boardId: selectionId }).then((catalog) => {
      if (active) setPackages(catalog)
    }).catch((error: unknown) => {
      if (active) toast.error(error instanceof Error ? error.message : 'Exam PIN details could not be loaded.')
    })
    return () => { active = false }
  }, [requestCatalog, selectionId, service])

  useEffect(() => {
    setLoadingHistory(true)
    loadHistory().catch((error: unknown) => {
      toast.error(error instanceof Error ? error.message : 'Purchase history could not be loaded.')
    }).finally(() => setLoadingHistory(false))
  }, [loadHistory])

  useEffect(() => {
    if (!isSuperAdmin) return
    void loadProviderBalance()
    const timer = window.setInterval(() => { void loadProviderBalance() }, 30_000)
    return () => window.clearInterval(timer)
  }, [isSuperAdmin, loadProviderBalance])

  useEffect(() => {
    const callbackParams = new URLSearchParams(window.location.search)
    const reference = callbackParams.get('reference') || callbackParams.get('trxref')
    if (!reference) return
    let active = true
    fetch(isSuperAdmin ? '/api/v1/admin/vtu/purchases/confirm' : isGuest ? '/api/v1/public/bills/purchases/confirm' : '/api/v1/bills/purchases/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference }),
    }).then(async (response) => {
      const body = await readJsonResponse(response)
      if (!response.ok) throw new Error(responseError(body, 'Payment status could not be confirmed.'))
      if (!active) return
      setResult(body.data ?? null)
      if (body.status === 'SUCCESS') toast.success('Payment confirmed and bill purchased.')
      else if (body.status === 'PENDING_PAYMENT' || body.status === 'FULFILLING') toast.info('Payment is being confirmed. Refresh purchase history shortly.')
      else toast.error(`Bill purchase status: ${body.status}. Check purchase history.`)
      await loadHistory()
    }).catch((error: unknown) => {
      if (active) toast.error(error instanceof Error ? error.message : 'Payment status could not be confirmed.')
    }).finally(() => {
      if (active) window.history.replaceState({}, '', window.location.pathname)
    })
    return () => { active = false }
  }, [isGuest, isSuperAdmin, loadHistory])

  useEffect(() => {
    const hasPendingPaystack = history.some((purchase) =>
      purchase.paymentMethod === 'PAYSTACK'
      && (purchase.status === 'PENDING_PAYMENT' || purchase.status === 'INITIALIZING_PAYMENT')
      && purchase.paymentReference,
    )
    if (!hasPendingPaystack) return

    const timer = window.setInterval(async () => {
      if (checkingPayments.current) return
      checkingPayments.current = true
      try {
        const pending = history.filter((purchase) =>
          purchase.paymentMethod === 'PAYSTACK'
          && (purchase.status === 'PENDING_PAYMENT' || purchase.status === 'INITIALIZING_PAYMENT')
          && purchase.paymentReference,
        )
        await Promise.all(pending.map(async (purchase) => {
          const response = await fetch(isSuperAdmin ? '/api/v1/admin/vtu/purchases/confirm' : '/api/v1/bills/purchases/confirm', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ reference: purchase.paymentReference }),
          })
          if (!response.ok) throw new Error('Pending Paystack payment could not be refreshed.')
        }))
        await loadHistory()
      } catch (error) {
        console.error('Paystack bill status refresh failed.', error)
      } finally {
        checkingPayments.current = false
      }
    }, 12_000)

    return () => window.clearInterval(timer)
  }, [history, isSuperAdmin, loadHistory])

  const amountPreview = useMemo(() => {
    if (service === 'DATA') return itemPrice(items.find((item) => itemId(item) === selectionId))
    if (service === 'CABLE' || service === 'TALKMORE') return itemPrice(packages.find((item) => itemId(item) === selectionId))
    if (service === 'EXAM_PIN') return itemPrice(packages[0]) * Number(quantity || 0)
    return Number(amount)
  }, [amount, items, packages, quantity, selectionId, service])

  const dataNetworks = useMemo(() => {
    const networks = new Map<string, CatalogItem>()
    for (const plan of items) {
      const id = itemNetworkId(plan)
      if (id && !networks.has(id)) networks.set(id, { id, name: itemNetworkName(plan) || id })
    }
    return [...networks.values()].sort((a, b) => itemName(a).localeCompare(itemName(b)))
  }, [items])
  const dataPlans = useMemo(
    () => items.filter((plan) => itemNetworkId(plan) === dataNetworkId),
    [dataNetworkId, items],
  )

  async function verifyMeter() {
    if (!providerId || !meterNumber) {
      toast.error('Choose an electricity provider and enter the meter number.')
      return
    }
    setVerifying(true)
    setVerifiedMeter(null)
    try {
      const response = await fetch(isSuperAdmin ? '/api/v1/admin/vtu/verify-electricity' : isGuest ? '/api/v1/public/bills/electricity/verify' : '/api/v1/bills/electricity/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ providerId, meterNumber, meterType }),
      })
      const body = await readJsonResponse(response)
      if (!response.ok) throw new Error(responseError(body, 'The meter could not be verified.'))
      setVerifiedMeter(body.data ?? {})
      const details = asRecord(body.data)
      setCustomerName(String(details?.customer_name ?? details?.name ?? ''))
      setCustomerAddress(String(details?.customer_address ?? details?.address ?? ''))
      toast.success('Meter verified. Confirm the customer details before continuing.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The meter could not be verified.')
    } finally {
      setVerifying(false)
    }
  }

  async function submitPurchase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (isGuest && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      toast.error('Enter a valid email address for your Paystack receipt.')
      return
    }
    const paymentCopy = paymentMethod === 'PROVIDER_BALANCE'
      ? 'This uses the Super Admin DirectCoupon provider balance.'
      : paymentMethod === 'WALLET' ? 'The amount will be deducted from your wallet.' : 'You will be redirected to Paystack.'
    if (!window.confirm(`Confirm ${serviceNames[service]} purchase${amountPreview > 0 ? ` for ₦${amountPreview.toLocaleString()}` : ''}? ${paymentCopy}`)) return

    const body = buildPurchaseBody({
      service,
      selectionId,
      providerId,
      phone,
      amount,
      meterNumber,
      meterType,
      smartcardNumber,
      customerName,
      customerAddress,
      quantity,
      verifiedMeter,
    })
    if (!body) {
      toast.error('Complete the required bill details before purchasing.')
      return
    }
    if (isSuperAdmin && paymentMethod === 'WALLET' && !/^\d{6}$/.test(walletPin)) {
      toast.error('Enter your six-digit wallet PIN.')
      return
    }

    setPurchasing(true)
    setResult(null)
    try {
      const response = await fetch(isSuperAdmin ? '/api/v1/admin/vtu/purchases' : isGuest ? '/api/v1/public/bills/purchases' : '/api/v1/bills/purchases', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify(isGuest ? {
          email: email.trim().toLowerCase(),
          bill: body,
        } : isSuperAdmin ? {
          paymentMethod,
          ...(paymentMethod === 'WALLET' ? { pin: walletPin } : {}),
          bill: body,
        } : {
          paymentMethod,
          ...(paymentMethod === 'WALLET' ? { pin: walletPin } : {}),
          bill: body,
        }),
      })
      const responseBody = await readJsonResponse(response)
      if (!response.ok) {
        setResult(responseBody)
        throw new Error(responseError(responseBody, `The purchase could not be completed (HTTP ${response.status}).`))
      }
      if (typeof responseBody.authorizationUrl === 'string') {
        window.location.assign(responseBody.authorizationUrl)
        return
      }
      setResult(responseBody.data ?? responseBody)
      setWalletPin('')
      const status = typeof responseBody.status === 'string' ? responseBody.status : ''
      if (status === 'SUCCESS' || responseBody.success === true) {
        toast.success('Bill purchase completed.')
      } else if (['UNKNOWN', 'PROCESSING', 'FULFILLING', 'PENDING_PAYMENT', 'INITIALIZING_PAYMENT'].includes(status)) {
        toast.info('The purchase is still being confirmed. Check purchase history before trying again.')
      } else {
        toast.error(`Bill purchase status: ${status || 'not confirmed'}. Check purchase history.`)
      }
      await loadHistory()
      await loadProviderBalance()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The purchase could not be completed.')
      loadHistory().catch((historyError: unknown) => {
        console.error('VTU history refresh failed.', historyError)
      })
    } finally {
      setPurchasing(false)
    }
  }

  const networkServices = service === 'AIRTIME'
  const providerServices = service === 'ELECTRICITY' || service === 'CABLE' || service === 'TALKMORE'
  const catalogForSelection = service === 'CABLE' || service === 'TALKMORE' || service === 'EXAM_PIN' ? packages : items
  const selectedProduct = catalogForSelection.find((item) => itemId(item) === selectionId)

  return (
    <div className={`grid gap-6 ${isGuest ? 'mx-auto max-w-3xl' : 'xl:grid-cols-[minmax(0,1.35fr)_minmax(340px,0.8fr)]'}`}>
      <Card className="overflow-hidden rounded-3xl border border-slate-200 shadow-sm">
        <CardHeader className="border-b border-slate-100 bg-slate-950 px-6 py-6 text-white sm:px-8">
          <div className="flex items-start justify-between gap-4">
            <div>
              <CardTitle className="text-2xl font-black tracking-tight">Pay a bill</CardTitle>
              <CardDescription className="mt-2 max-w-xl text-slate-300">
                {isGuest
                  ? 'Buy airtime, data, electricity, cable TV, Talkmore, and exam PINs without creating an account. Pay securely through Paystack.'
                  : `Buy airtime, data, electricity, cable TV, Talkmore, and exam PINs with your wallet or Paystack${isSuperAdmin ? ', or use the DirectCoupon provider balance.' : '.'}`}
              </CardDescription>
            </div>
            <span className="rounded-2xl bg-violet-500/15 p-3 text-violet-200">
              <Zap className="h-6 w-6" aria-hidden="true" />
            </span>
          </div>
        </CardHeader>
        <CardContent className="space-y-6 p-6 sm:p-8">
          {!isGuest && <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4" aria-label="Wallet balance">
            <div>
              <p className="text-xs font-semibold text-slate-500">Available wallet balance</p>
              <p className="mt-1 text-xl font-black text-slate-900">
                {walletBalance === null ? '—' : `₦${Number(walletBalance).toLocaleString(undefined, { minimumFractionDigits: 2 })}`}
              </p>
            </div>
            <a href={`/${role === 'admin' ? 'dashboard/admin' : `dashboard/${role}`}/wallet`} className="text-sm font-bold text-violet-800 underline-offset-4 hover:underline">
              Open wallet
            </a>
          </section>
          }
          {isSuperAdmin && <section className="rounded-2xl border border-violet-200 bg-violet-50 p-4" aria-label="DirectCoupon provider balance">
            <p className="text-xs font-semibold text-violet-700">DirectCoupon provider balance</p>
            <p className="mt-1 text-xl font-black text-violet-950">{providerBalance === null ? 'Unavailable' : `₦${providerBalance.toLocaleString('en-NG', { minimumFractionDigits: 2 })}`}</p>
            {providerBalanceError && <p className="mt-1 text-xs text-rose-700">{providerBalanceError}</p>}
          </section>}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {serviceLabels.map((option) => (
              <button
                key={option}
                type="button"
                onClick={() => setService(option)}
                aria-pressed={service === option}
                className={`min-h-11 rounded-xl border px-3 py-2 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-600 focus-visible:ring-offset-2 ${
                  service === option
                    ? 'border-violet-700 bg-violet-700 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-violet-300 hover:bg-violet-50'
                }`}
              >
                {serviceNames[option]}
              </button>
            ))}
          </div>

          <form onSubmit={submitPurchase} className="space-y-5">
            {loadingCatalog ? (
              <div className="flex min-h-32 items-center justify-center gap-3 text-sm font-semibold text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin text-violet-700" /> Loading provider options
              </div>
            ) : (
              <>
                {isGuest && <Field label="Email for Paystack receipt">
                  <input className={inputClass} type="email" autoComplete="email" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} required />
                </Field>}
                {networkServices && (
                  <Field label="Network">
                    <Select value={selectionId} onChange={(value) => setSelectionId(value)} options={items} placeholder="Choose a network" />
                  </Field>
                )}

                {service === 'DATA' && (
                  <>
                    <Field label="Network">
                      <Select value={dataNetworkId} onChange={(value) => { setDataNetworkId(value); setSelectionId('') }} options={dataNetworks} placeholder="Choose a network" />
                    </Field>
                    {dataNetworkId && <Field label="Available data plans">
                      <Select value={selectionId} onChange={(value) => setSelectionId(value)} options={dataPlans} placeholder="Choose a data plan" showPrice />
                    </Field>}
                    {!loadingCatalog && items.length > 0 && dataNetworks.length === 0 && (
                      <p className="text-sm text-amber-800">Network information is unavailable for the current data plans. Please refresh the catalog or try again later.</p>
                    )}
                    {isGuest && <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-6 text-emerald-950">
                      Pay through Paystack using an email address you can access. We’ll confirm the bill purchase after payment.
                    </p>}
                  </>
                )}

                {providerServices && (
                  <Field label={service === 'CABLE' ? 'TV provider' : service === 'TALKMORE' ? 'Talkmore network' : 'Electricity provider'}>
                    <Select value={providerId} onChange={(value) => { setProviderId(value); setSelectionId(''); setVerifiedMeter(null) }} options={items} placeholder={service === 'TALKMORE' ? 'Choose a network' : 'Choose a provider'} />
                  </Field>
                )}

                {service === 'CABLE' && providerId && (
                  <Field label="Cable package">
                    <Select value={selectionId} onChange={(value) => setSelectionId(value)} options={packages} placeholder="Choose a package" />
                  </Field>
                )}
                {service === 'TALKMORE' && providerId && (
                  <Field label="Talkmore plan">
                    <Select value={selectionId} onChange={(value) => setSelectionId(value)} options={packages} placeholder="Choose a plan" />
                  </Field>
                )}

                {service === 'EXAM_PIN' && (
                  <>
                    <Field label="Exam board">
                      <Select value={selectionId} onChange={(value) => setSelectionId(value)} options={items} placeholder="Choose an exam board" />
                    </Field>
                    <Field label="Quantity">
                      <input className={inputClass} type="number" min="1" max="20" value={quantity} onChange={(event) => setQuantity(event.target.value)} required />
                    </Field>
                    {packages[0] && <p className="text-sm text-slate-600">Price per PIN: ₦{itemPrice(packages[0]).toLocaleString()}</p>}
                  </>
                )}

                {(networkServices || service === 'DATA' || service === 'TALKMORE') && (
                  <Field label="Phone number">
                    <input className={inputClass} inputMode="tel" autoComplete="tel" maxLength={16} value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="e.g. 08012345678" required />
                  </Field>
                )}

                {(service === 'AIRTIME' || service === 'ELECTRICITY') && (
                  <Field label="Amount (₦)">
                    <input className={inputClass} type="number" min={service === 'ELECTRICITY' ? 500 : 50} max={service === 'ELECTRICITY' ? 1_000_000 : 500_000} step="1" value={amount} onChange={(event) => setAmount(event.target.value)} required />
                  </Field>
                )}

                {service === 'ELECTRICITY' && (
                  <>
                    <Field label="Meter number">
                      <input className={inputClass} maxLength={32} value={meterNumber} onChange={(event) => { setMeterNumber(event.target.value); setVerifiedMeter(null) }} required />
                    </Field>
                    <Field label="Meter type">
                      <select className={inputClass} value={meterType} onChange={(event) => { setMeterType(event.target.value as 'PREPAID' | 'POSTPAID'); setVerifiedMeter(null) }}>
                        <option value="PREPAID">Prepaid</option>
                        <option value="POSTPAID">Postpaid</option>
                      </select>
                    </Field>
                    <Button type="button" variant="outline" onClick={verifyMeter} disabled={verifying || !providerId || !meterNumber} className="h-11 rounded-xl border-violet-200 text-violet-800">
                      {verifying ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ShieldCheck className="mr-2 h-4 w-4" />}
                      Verify meter
                    </Button>
                    {verifiedMeter !== null && <SafeDetails value={verifiedMeter} />}
                    {verifiedMeter !== null && <>
                      <Field label="Customer name"><input className={inputClass} value={customerName} onChange={(event) => setCustomerName(event.target.value)} maxLength={120} required /></Field>
                      <Field label="Customer address"><input className={inputClass} value={customerAddress} onChange={(event) => setCustomerAddress(event.target.value)} maxLength={250} required /></Field>
                      <Field label="Contact phone"><input className={inputClass} inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} maxLength={16} required /></Field>
                    </>}
                  </>
                )}

                {service === 'CABLE' && providerId && (
                  <>
                    <Field label="Smart card number"><input className={inputClass} maxLength={32} value={smartcardNumber} onChange={(event) => setSmartcardNumber(event.target.value)} required /></Field>
                    <Field label="Customer name"><input className={inputClass} value={customerName} onChange={(event) => setCustomerName(event.target.value)} maxLength={120} required /></Field>
                  </>
                )}

                {selectedProduct && service !== 'EXAM_PIN' && amountPreview > 0 && (
                  <p className="rounded-xl bg-violet-50 px-4 py-3 text-sm font-semibold text-violet-900">
                    Provider price: ₦{amountPreview.toLocaleString()}
                  </p>
                )}

                {!isGuest && <>
                    <fieldset className="space-y-3">
                      <legend className="text-sm font-semibold text-slate-800">Payment method</legend>
                      <div className={`grid gap-3 ${isSuperAdmin ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                        <PaymentChoice
                          selected={paymentMethod === 'WALLET'}
                          onClick={() => setPaymentMethod('WALLET')}
                          icon={<Wallet className="h-4 w-4" />}
                          title="Wallet"
                          description="Pay from your available balance"
                        />
                        <PaymentChoice
                          selected={paymentMethod === 'PAYSTACK'}
                          onClick={() => setPaymentMethod('PAYSTACK')}
                          icon={<CreditCard className="h-4 w-4" />}
                          title="Paystack"
                          description="Pay securely online"
                        />
                        {isSuperAdmin && <PaymentChoice
                          selected={paymentMethod === 'PROVIDER_BALANCE'}
                          onClick={() => setPaymentMethod('PROVIDER_BALANCE')}
                          icon={<Zap className="h-4 w-4" />}
                          title="DirectCoupon balance"
                          description="Use the provider account balance"
                        />}
                      </div>
                    </fieldset>
                    {paymentMethod === 'WALLET' && (
                      <Field label="Six-digit wallet PIN">
                        <input className={inputClass} type="password" inputMode="numeric" autoComplete="current-password" maxLength={6} value={walletPin} onChange={(event) => setWalletPin(event.target.value.replace(/\D/g, '').slice(0, 6))} required />
                      </Field>
                    )}
                </>}

                {items.length === 0 && !loadingCatalog && (
                  <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
                    No options were returned. Refresh the provider catalog or check the DirectCoupon configuration.
                  </p>
                )}

                <Button
                  type="submit"
                  disabled={purchasing || loadingCatalog || items.length === 0 || (isGuest && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) || (service === 'ELECTRICITY' && verifiedMeter === null) || (isSuperAdmin && paymentMethod === 'PROVIDER_BALANCE' && (providerBalance === null || providerBalance < amountPreview))}
                  className="h-12 w-full rounded-xl bg-violet-700 font-bold text-white hover:bg-violet-800"
                >
                  {purchasing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Zap className="mr-2 h-4 w-4" />}
                  {purchasing ? 'Processing purchase' : `${isSuperAdmin ? 'Buy' : 'Continue'} ${serviceNames[service]}`}
                </Button>
              </>
            )}
          </form>

          {result !== null && (
            <SafeDetails value={result} title="Provider response" />
          )}
          <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-950">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            If the provider response is uncertain, the transaction is marked unknown. Check purchase history before attempting another purchase.
          </div>
        </CardContent>
      </Card>

      {!isGuest && <Card className="rounded-3xl border border-slate-200 shadow-sm">
        <CardHeader className="border-b border-slate-100 px-6 py-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <CardTitle className="text-lg font-extrabold text-slate-900">Recent purchases</CardTitle>
              <CardDescription className="mt-1">Last 50 bill transactions.</CardDescription>
            </div>
            <Button type="button" variant="outline" size="icon" aria-label="Refresh purchases" onClick={() => loadHistory().catch((error: unknown) => toast.error(error instanceof Error ? error.message : 'History could not be loaded.'))}>
              <RefreshCw className="h-4 w-4" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {loadingHistory ? (
            <div className="flex items-center justify-center gap-2 p-8 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading history</div>
          ) : history.length === 0 ? (
            <p className="p-8 text-sm text-slate-500">No platform bill purchases yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {history.map((purchase) => (
                <li key={purchase.id} className="flex items-start justify-between gap-3 px-5 py-4">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-slate-900">{purchase.description || serviceNames[purchase.service as Service] || purchase.service}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {purchase.recipientMasked || 'No recipient'} · {purchase.paymentMethod === 'WALLET' ? 'Wallet' : purchase.paymentMethod === 'PAYSTACK' ? 'Paystack' : isSuperAdmin && purchase.paymentMethod === 'PROVIDER_BALANCE' ? 'DirectCoupon balance' : 'Legacy'} · {new Date(purchase.createdAt).toLocaleString()}
                    </p>
                    {purchase.amount && <p className="mt-1 text-sm font-semibold text-slate-700">₦{Number(purchase.amount).toLocaleString()}</p>}
                    {purchase.providerResult != null && (
                      <details className="mt-2 text-xs">
                        <summary className="cursor-pointer font-semibold text-violet-800">View purchase details</summary>
                        <SafeDetails value={purchase.providerResult} title="Purchase details" />
                      </details>
                    )}
                  </div>
                  <StatusBadge status={purchase.status} />
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
      }
    </div>
  )
}

const inputClass = 'min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus-visible:border-violet-700 focus-visible:ring-2 focus-visible:ring-violet-200'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-2 text-sm font-semibold text-slate-800">
      <span>{label}</span>
      {children}
    </label>
  )
}

function PaymentChoice({
  selected,
  onClick,
  icon,
  title,
  description,
}: {
  selected: boolean
  onClick: () => void
  icon: ReactNode
  title: string
  description: string
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={`flex min-h-16 items-center gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-600 ${
        selected ? 'border-violet-700 bg-violet-50 text-violet-950' : 'border-slate-200 bg-white text-slate-700 hover:border-violet-300'
      }`}
    >
      <span className="rounded-lg bg-white p-2 text-violet-800 shadow-sm">{icon}</span>
      <span>
        <span className="block text-sm font-bold">{title}</span>
        <span className="mt-0.5 block text-xs text-slate-500">{description}</span>
      </span>
    </button>
  )
}

function Select({ value, onChange, options, placeholder, showPrice = false }: { value: string; onChange: (value: string) => void; options: CatalogItem[]; placeholder: string; showPrice?: boolean }) {
  return (
    <select className={inputClass} value={value} onChange={(event) => onChange(event.target.value)} required>
      <option value="">{placeholder}</option>
      {options.map((option, index) => {
        const id = itemId(option)
        const price = itemPrice(option)
        return <option key={`${id}-${index}`} value={id}>{itemName(option)}{showPrice ? ` — ${price > 0 ? `₦${price.toLocaleString('en-NG')}` : 'Price unavailable'}` : ''}</option>
      })}
    </select>
  )
}

function SafeDetails({ value, title = 'Details to confirm' }: { value: unknown; title?: string }) {
  return (
    <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-4" aria-live="polite">
      <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-emerald-900">
        <CheckCircle2 className="h-4 w-4" /> {title}
      </h3>
      <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words text-xs text-emerald-950">{formatDetails(value)}</pre>
    </section>
  )
}

function StatusBadge({ status }: { status: string }) {
  const success = status === 'SUCCESS'
  const unknown = status === 'UNKNOWN' || status === 'PROCESSING'
  const colors = success
    ? 'bg-emerald-100 text-emerald-800'
    : unknown ? 'bg-amber-100 text-amber-900' : 'bg-rose-100 text-rose-800'
  return <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${colors}`}>{status}</span>
}

function itemId(item?: CatalogItem) {
  if (!item) return ''
  for (const key of ['id', 'plan_id', 'network_id', 'provider_id', 'package_id', 'board_id']) {
    const value = item[key]
    if (typeof value === 'string' || typeof value === 'number') return String(value)
  }
  return ''
}

function itemName(item: CatalogItem) {
  for (const key of ['name', 'network_name', 'provider_name', 'plan_name', 'plan_size', 'package_name', 'board_name', 'description']) {
    const value = item[key]
    if (typeof value === 'string' && value.trim()) return value
  }
  if (item.size !== undefined && item.size !== null) {
    const size = `${item.size}${typeof item.volume === 'string' ? ` ${item.volume}` : ''}`
    const details = [size, item.validity, item.type].filter((value) => typeof value === 'string' && value.trim())
    if (details.length) return details.join(' · ')
  }
  return itemId(item) || 'Unnamed option'
}

function itemPrice(item?: CatalogItem) {
  if (!item) return 0
  for (const key of ['amount', 'price', 'amount_paid', 'cost']) {
    const value = Number(item[key])
    if (Number.isFinite(value) && value > 0) return value
  }
  return 0
}

function itemNetworkId(item: CatalogItem) {
  for (const key of ['network_id', 'networkId', 'mobile_network_id', 'operator_id', 'operatorId', 'provider_id', 'providerId']) {
    const value = item[key]
    if (typeof value === 'string' || typeof value === 'number') return String(value)
  }
  const network = item.network
  if (typeof network === 'string' || typeof network === 'number') return String(network)
  const record = asRecord(network)
  const id = record?.id ?? record?.network_id
  return typeof id === 'string' || typeof id === 'number' ? String(id) : ''
}

function itemNetworkName(item: CatalogItem) {
  for (const key of ['network_name', 'networkName', 'mobile_network', 'operator_name', 'operatorName', 'provider_name', 'providerName', 'network', 'operator']) {
    const value = item[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
    const record = asRecord(value)
    const name = record?.name ?? record?.network_name
    if (typeof name === 'string' && name.trim()) return name.trim()
  }
  return ''
}

function formatDetails(value: unknown) {
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return 'Provider details are unavailable.'
  }
}

function buildPurchaseBody(input: {
  service: Service
  selectionId: string
  providerId: string
  phone: string
  amount: string
  meterNumber: string
  meterType: 'PREPAID' | 'POSTPAID'
  smartcardNumber: string
  customerName: string
  customerAddress: string
  quantity: string
  verifiedMeter: unknown
}) {
  const sum = Number(input.amount)
  if (input.service === 'AIRTIME') {
    return input.selectionId && input.phone && Number.isInteger(sum) ? { service: input.service, networkId: input.selectionId, phone: input.phone, amount: sum } : null
  }
  if (input.service === 'TALKMORE') {
    return input.providerId && input.selectionId && input.phone
      ? { service: input.service, networkId: input.providerId, planId: input.selectionId, phone: input.phone }
      : null
  }
  if (input.service === 'DATA') {
    return input.selectionId && input.phone ? { service: input.service, planId: input.selectionId, phone: input.phone } : null
  }
  if (input.service === 'ELECTRICITY') {
    return input.providerId && input.meterNumber && input.verifiedMeter !== null && input.phone && input.customerName.trim() && input.customerAddress.trim() && Number.isInteger(sum)
      ? { service: input.service, providerId: input.providerId, meterNumber: input.meterNumber, meterType: input.meterType, amount: sum, phone: input.phone, customerName: input.customerName.trim(), customerAddress: input.customerAddress.trim() }
      : null
  }
  if (input.service === 'CABLE') {
    return input.providerId && input.selectionId && input.smartcardNumber && input.customerName.trim()
      ? { service: input.service, providerId: input.providerId, packageId: input.selectionId, smartcardNumber: input.smartcardNumber, customerName: input.customerName.trim() }
      : null
  }
  const count = Number(input.quantity)
  return input.selectionId && Number.isInteger(count) ? { service: input.service, boardId: input.selectionId, quantity: count } : null
}
