'use client'

import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, CreditCard, Loader2, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

type Service =
  | 'AIRTIME'
  | 'DATA'
  | 'ELECTRICITY'
  | 'CABLE'
  | 'EXAM_PIN'
  | 'DATA_PIN'
  | 'RECHARGE_PIN'
  | 'BULK_SMS'
  | 'SMILE_DATA'
  | 'ALPHA_TOPUP'
  | 'KIRANI'
  | 'NIN_VERIFY'
  | 'BVN_VERIFY'
  | 'PNV_VERIFY'
  | 'TIN_VERIFY'
  | 'TIN_REGISTER'

type CatalogItem = Record<string, unknown>

const serviceNames: Record<Service, string> = {
  AIRTIME: 'Airtime',
  DATA: 'Mobile data',
  ELECTRICITY: 'Electricity',
  CABLE: 'Cable TV',
  EXAM_PIN: 'Exam PIN',
  DATA_PIN: 'Data card PIN',
  RECHARGE_PIN: 'Recharge card PIN',
  BULK_SMS: 'Bulk SMS',
  SMILE_DATA: 'Smile data',
  ALPHA_TOPUP: 'Alpha top-up',
  KIRANI: 'Kirani',
  NIN_VERIFY: 'NIN verification',
  BVN_VERIFY: 'BVN verification',
  PNV_VERIFY: 'NIN by phone',
  TIN_VERIFY: 'TIN / CAC verification',
  TIN_REGISTER: 'TIN registration',
}

const serviceLabels = Object.keys(serviceNames) as Service[]

export function UtilityPurchasePanel() {
  const [email, setEmail] = useState('')
  const [service, setService] = useState<Service>('AIRTIME')
  const [items, setItems] = useState<CatalogItem[]>([])
  const [packages, setPackages] = useState<CatalogItem[]>([])
  const [loadingCatalog, setLoadingCatalog] = useState(false)
  const [catalogError, setCatalogError] = useState('')
  const [catalogRetry, setCatalogRetry] = useState(0)
  const [purchasing, setPurchasing] = useState(false)
  const [verifying, setVerifying] = useState(false)
  const [checkingStatus, setCheckingStatus] = useState(false)
  const [verified, setVerified] = useState<unknown>(null)
  const [result, setResult] = useState<unknown>(null)

  const [networkId, setNetworkId] = useState('')
  const [planId, setPlanId] = useState('')
  const [providerId, setProviderId] = useState('')
  const [phone, setPhone] = useState('')
  const [amount, setAmount] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [portedNumber, setPortedNumber] = useState(false)
  const [airtimeType, setAirtimeType] = useState<'VTU' | 'Share And Sell' | 'Momo' | 'Awoof'>('VTU')
  const [meterNumber, setMeterNumber] = useState('')
  const [meterType, setMeterType] = useState<'PREPAID' | 'POSTPAID'>('PREPAID')
  const [iucNumber, setIucNumber] = useState('')
  const [subtype, setSubtype] = useState<'renew' | 'change'>('renew')
  const [businessName, setBusinessName] = useState('')
  const [sender, setSender] = useState('')
  const [message, setMessage] = useState('')
  const [bundleTypeCode, setBundleTypeCode] = useState('')
  const [actype, setActype] = useState<'PhoneNumber' | 'AccountNumber'>('PhoneNumber')
  const [kiraniPlanId, setKiraniPlanId] = useState('')
  const [nin, setNin] = useState('')
  const [bvn, setBvn] = useState('')
  const [tin, setTin] = useState('')
  const [slip, setSlip] = useState<'regular' | 'standard' | 'premium'>('regular')
  const [tinType, setTinType] = useState<'individual' | 'corporate'>('individual')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [dateOfBirth, setDateOfBirth] = useState('')
  const [rc, setRc] = useState('')
  const [cacTypeId, setCacTypeId] = useState('')

  const requestCatalog = useCallback(async (target: Service, extra?: Record<string, string>) => {
    const params = new URLSearchParams({ service: target, ...extra })
    const response = await fetch(`/api/v1/public/bills/catalog?${params}`, { cache: 'no-store' })
    const body = await readJson(response)
    if (!response.ok) throw new Error(responseError(body, 'Options could not be loaded.'))
    return Array.isArray(body.data) ? body.data as CatalogItem[] : []
  }, [])

  useEffect(() => {
    let active = true
    setLoadingCatalog(true)
    setCatalogError('')
    setItems([])
    setPackages([])
    setNetworkId('')
    setPlanId('')
    setProviderId('')
    setVerified(null)
    requestCatalog(service).then((catalog) => {
      if (active) setItems(catalog)
    }).catch((error: unknown) => {
      if (active) {
        const message = error instanceof Error ? error.message : 'Options could not be loaded.'
        setCatalogError(message)
      }
    }).finally(() => {
      if (active) setLoadingCatalog(false)
    })
    return () => { active = false }
  }, [catalogRetry, requestCatalog, service])

  useEffect(() => {
    if (service === 'DATA_PIN') {
      setPackages(items)
      return
    }
    if (service !== 'CABLE' || !providerId) {
      setPackages([])
      return
    }
    let active = true
    setCatalogError('')
    requestCatalog(service, { providerId }).then((catalog) => {
      if (active) setPackages(catalog)
    }).catch((error: unknown) => {
      if (active) {
        const message = error instanceof Error ? error.message : 'Cable plans could not be loaded.'
        setCatalogError(message)
      }
    })
    return () => { active = false }
  }, [items, providerId, requestCatalog, service])

  useEffect(() => {
    const callbackParams = new URLSearchParams(window.location.search)
    const reference = callbackParams.get('reference') || callbackParams.get('trxref')
    if (!reference) return
    let active = true
    fetch('/api/v1/public/bills/purchases/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reference }),
    }).then(async (response) => {
      const body = await readJson(response)
      if (!response.ok) throw new Error(responseError(body, 'Payment status could not be confirmed.'))
      if (!active) return
      setResult({ ...body, paymentReference: reference })
      if (body.status === 'SUCCESS') toast.success('Payment confirmed and utility purchased.')
      else if (body.status === 'PROCESSING') toast.info('The provider is processing the transaction. Keep the reference.')
      else if (body.status === 'FAILED') toast.error('The payment was not completed. You can start a new purchase.')
      else toast.info(`Payment status: ${formatStatus(body.status)}`)
      window.history.replaceState({}, '', window.location.pathname)
    }).catch((error: unknown) => {
      if (active) toast.error(error instanceof Error ? error.message : 'Payment status could not be confirmed.')
    })
    return () => { active = false }
  }, [])

  const dataNetworks = useMemo(() => {
    const networks = new Map<string, CatalogItem>()
    for (const plan of items) {
      const id = itemNetworkId(plan)
      if (id && !networks.has(id)) networks.set(id, { id, name: itemNetworkName(plan) || id })
    }
    return [...networks.values()]
  }, [items])
  const dataPlans = useMemo(
    () => items.filter((plan) => itemNetworkId(plan) === networkId),
    [items, networkId],
  )

  async function verifyUtility() {
    if (service === 'ELECTRICITY') {
      if (!providerId || !meterNumber) return toast.error('Choose a provider and enter the meter number.')
      setVerifying(true)
      try {
        const response = await fetch('/api/v1/public/bills/electricity/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ providerId, meterNumber, meterType }),
        })
        const body = await readJson(response)
        if (!response.ok) throw new Error(responseError(body, 'Meter verification failed.'))
        setVerified(body.data ?? {})
        toast.success('Meter verified.')
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Meter verification failed.')
      } finally {
        setVerifying(false)
      }
      return
    }
    if (service === 'CABLE') {
      if (!providerId || !iucNumber) return toast.error('Choose a provider and enter the IUC number.')
      setVerifying(true)
      try {
        const response = await fetch('/api/v1/public/bills/cable/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ providerId, iucNumber }),
        })
        const body = await readJson(response)
        if (!response.ok) throw new Error(responseError(body, 'Cable verification failed.'))
        setVerified(body.data ?? {})
        toast.success('Cable IUC verified.')
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'Cable verification failed.')
      } finally {
        setVerifying(false)
      }
    }
  }

  async function refreshPurchaseStatus(reference: string) {
    setCheckingStatus(true)
    try {
      const response = await fetch('/api/v1/public/bills/purchases/confirm', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reference }),
      })
      const body = await readJson(response)
      if (!response.ok) throw new Error(responseError(body, 'Payment status could not be confirmed.'))
      setResult({ ...body, paymentReference: reference })
      if (body.status === 'SUCCESS') toast.success('Payment confirmed and utility purchased.')
      else if (body.status === 'FAILED') toast.error('The payment was not completed. Check your payment account before trying again.')
      else toast.info(`Payment status: ${formatStatus(body.status)}`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Payment status could not be confirmed.')
    } finally {
      setCheckingStatus(false)
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      toast.error('Enter a valid email address.')
      return
    }
    const bill = buildBill({
      service,
      networkId,
      planId,
      providerId,
      phone,
      amount,
      quantity,
      portedNumber,
      airtimeType,
      meterNumber,
      meterType,
      iucNumber,
      subtype,
      businessName,
      sender,
      message,
      bundleTypeCode,
      actype,
      kiraniPlanId,
      nin,
      bvn,
      tin,
      slip,
      tinType,
      firstName,
      lastName,
      dateOfBirth,
      rc,
      cacTypeId,
      verified,
    })
    if (!bill) {
      toast.error('Complete every required field.')
      return
    }
    setPurchasing(true)
    setResult(null)
    try {
      const response = await fetch('/api/v1/public/bills/purchases', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({ email: email.trim().toLowerCase(), bill }),
      })
      const body = await readJson(response)
      if (!response.ok) throw new Error(responseError(body, 'The utility purchase could not be started.'))
      if (typeof body.authorizationUrl === 'string') {
        window.location.assign(body.authorizationUrl)
        return
      }
      setResult({ ...body, paymentReference: body.reference })
      toast.info('The utility purchase is still being confirmed.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The utility purchase could not be started.')
    } finally {
      setPurchasing(false)
    }
  }

  return (
    <Card className="mx-auto max-w-4xl overflow-hidden rounded-3xl border border-slate-200 shadow-sm">
      <CardHeader className="border-b border-slate-100 bg-slate-950 px-6 py-6 text-white sm:px-8">
        <CardTitle className="text-2xl font-black">Pay for a utility</CardTitle>
        <CardDescription className="mt-2 max-w-2xl text-slate-300">
          Use your email and the required utility details. No EL LEARNERS account or dashboard is needed.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6 p-6 sm:p-8">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {serviceLabels.map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => { setService(option); setResult(null); setVerified(null) }}
              aria-pressed={service === option}
              className={`min-h-11 rounded-xl border px-3 py-2 text-sm font-bold ${service === option ? 'border-violet-700 bg-violet-700 text-white' : 'border-slate-200 bg-white text-slate-700 hover:border-violet-300'}`}
            >
              {serviceNames[option]}
            </button>
          ))}
        </div>
        <form onSubmit={submit} className="space-y-5">
          <Field label="Customer email">
            <input className={inputClass} type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </Field>
          {loadingCatalog && <div className="flex items-center gap-2 text-sm text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> Loading options</div>}
          {catalogError && (
            <div role="alert" className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 sm:flex-row sm:items-center sm:justify-between">
              <span className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{catalogError}</span>
              <Button type="button" variant="outline" onClick={() => setCatalogRetry((attempt) => attempt + 1)} disabled={loadingCatalog} className="shrink-0 border-rose-300">Try again</Button>
            </div>
          )}

          {service === 'AIRTIME' && <>
            <Field label="Network"><Select value={networkId} onChange={setNetworkId} options={items} placeholder="Choose network" /></Field>
            <Field label="Phone number"><input className={inputClass} inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} required /></Field>
            <Field label="Airtime amount"><input className={inputClass} type="number" min="50" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
            <Field label="Airtime type"><select className={inputClass} value={airtimeType} onChange={(event) => setAirtimeType(event.target.value as typeof airtimeType)}><option>VTU</option><option>Share And Sell</option><option>Momo</option><option>Awoof</option></select></Field>
            <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={portedNumber} onChange={(event) => setPortedNumber(event.target.checked)} /> Number has been ported</label>
          </>}

          {service === 'DATA' && <>
            <Field label="Network"><Select value={networkId} onChange={(value) => { setNetworkId(value); setPlanId('') }} options={dataNetworks} placeholder="Choose network" /></Field>
            {networkId && <Field label="Data plan"><Select value={planId} onChange={setPlanId} options={dataPlans} placeholder="Choose plan" showPrice /></Field>}
            <Field label="Phone number"><input className={inputClass} inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} required /></Field>
            <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={portedNumber} onChange={(event) => setPortedNumber(event.target.checked)} /> Number has been ported</label>
          </>}

          {service === 'ELECTRICITY' && <>
            <Field label="Provider"><Select value={providerId} onChange={(value) => { setProviderId(value); setVerified(null) }} options={items} placeholder="Choose provider" /></Field>
            <Field label="Meter number"><input className={inputClass} value={meterNumber} onChange={(event) => { setMeterNumber(event.target.value); setVerified(null) }} required /></Field>
            <Field label="Meter type"><select className={inputClass} value={meterType} onChange={(event) => { setMeterType(event.target.value as typeof meterType); setVerified(null) }}><option>PREPAID</option><option>POSTPAID</option></select></Field>
            <Field label="Phone number"><input className={inputClass} inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} required /></Field>
            <Field label="Amount"><input className={inputClass} type="number" min="1000" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
            <Button type="button" variant="outline" onClick={() => void verifyUtility()} disabled={verifying || !providerId || !meterNumber}><ShieldCheck className="mr-2 h-4 w-4" /> Verify meter</Button>
            {verified !== null && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">Meter verified. Review the meter details before paying.</p>}
          </>}

          {service === 'CABLE' && <>
            <Field label="Cable provider"><Select value={providerId} onChange={(value) => { setProviderId(value); setPlanId(''); setVerified(null) }} options={items} placeholder="Choose provider" /></Field>
            {providerId && <Field label="Cable plan"><Select value={planId} onChange={setPlanId} options={packages} placeholder="Choose plan" showPrice /></Field>}
            <Field label="IUC / smart-card number"><input className={inputClass} value={iucNumber} onChange={(event) => { setIucNumber(event.target.value); setVerified(null) }} required /></Field>
            <Field label="Phone number"><input className={inputClass} inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} required /></Field>
            <Field label="Subscription type"><select className={inputClass} value={subtype} onChange={(event) => setSubtype(event.target.value as typeof subtype)}><option value="renew">Renew</option><option value="change">Change</option></select></Field>
            <Button type="button" variant="outline" onClick={() => void verifyUtility()} disabled={verifying || !providerId || !iucNumber}><ShieldCheck className="mr-2 h-4 w-4" /> Verify IUC</Button>
            {verified !== null && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">IUC verified. Review the subscriber details before paying.</p>}
          </>}

          {service === 'EXAM_PIN' && <>
            <Field label="Exam provider"><Select value={providerId} onChange={setProviderId} options={items} placeholder="Choose provider" /></Field>
            <Field label="Quantity"><input className={inputClass} type="number" min="1" max="20" value={quantity} onChange={(event) => setQuantity(event.target.value)} required /></Field>
          </>}

          {service === 'DATA_PIN' && <>
            <Field label="Network"><Select value={networkId} onChange={setNetworkId} options={items} placeholder="Choose network" /></Field>
            <Field label="Data card plan"><Select value={planId} onChange={setPlanId} options={packages} placeholder="Choose plan" showPrice /></Field>
            <Field label="Quantity"><input className={inputClass} type="number" min="1" max="1000" value={quantity} onChange={(event) => setQuantity(event.target.value)} required /></Field>
            <Field label="Business name"><input className={inputClass} value={businessName} onChange={(event) => setBusinessName(event.target.value)} required /></Field>
          </>}

          {service === 'RECHARGE_PIN' && <>
            <Field label="Network"><Select value={networkId} onChange={setNetworkId} options={items} placeholder="Choose network" /></Field>
            <Field label="Card denomination"><input className={inputClass} type="number" min="50" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
            <Field label="Quantity"><input className={inputClass} type="number" min="1" max="1000" value={quantity} onChange={(event) => setQuantity(event.target.value)} required /></Field>
            <Field label="Business name"><input className={inputClass} value={businessName} onChange={(event) => setBusinessName(event.target.value)} required /></Field>
          </>}

          {service === 'BULK_SMS' && <>
            <Field label="Sender name"><input className={inputClass} maxLength={12} value={sender} onChange={(event) => setSender(event.target.value)} required /></Field>
            <Field label="Message"><textarea className={`${inputClass} min-h-28`} maxLength={1000} value={message} onChange={(event) => setMessage(event.target.value)} required /></Field>
            <Field label="Phone numbers"><input className={inputClass} value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="080...,080..." required /></Field>
            <Field label="Amount"><input className={inputClass} type="number" min="1" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
          </>}

          {service === 'SMILE_DATA' && <>
            <Field label="Phone / account number"><input className={inputClass} value={phone} onChange={(event) => setPhone(event.target.value)} required /></Field>
            <Field label="Account type"><select className={inputClass} value={actype} onChange={(event) => setActype(event.target.value as typeof actype)}><option>PhoneNumber</option><option>AccountNumber</option></select></Field>
            <Field label="Bundle type code"><input className={inputClass} value={bundleTypeCode} onChange={(event) => setBundleTypeCode(event.target.value)} required /></Field>
            <Field label="Amount"><input className={inputClass} type="number" min="1" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
          </>}

          {service === 'ALPHA_TOPUP' && <>
            <Field label="Phone number"><input className={inputClass} inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} required /></Field>
            <Field label="Package amount"><input className={inputClass} type="number" min="1" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
          </>}

          {service === 'KIRANI' && <>
            <Field label="Plan ID"><input className={inputClass} value={kiraniPlanId} onChange={(event) => setKiraniPlanId(event.target.value)} required /></Field>
            <Field label="Phone number"><input className={inputClass} inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} required /></Field>
            <Field label="Amount"><input className={inputClass} type="number" min="1" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
          </>}

          {(service === 'NIN_VERIFY' || service === 'BVN_VERIFY' || service === 'PNV_VERIFY') && <>
            {service === 'NIN_VERIFY' && <Field label="NIN"><input className={inputClass} inputMode="numeric" maxLength={11} value={nin} onChange={(event) => setNin(event.target.value)} required /></Field>}
            {service === 'BVN_VERIFY' && <Field label="BVN"><input className={inputClass} inputMode="numeric" maxLength={11} value={bvn} onChange={(event) => setBvn(event.target.value)} required /></Field>}
            {service === 'PNV_VERIFY' && <Field label="Phone number"><input className={inputClass} inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} required /></Field>}
            <Field label="Slip type"><select className={inputClass} value={slip} onChange={(event) => setSlip(event.target.value as typeof slip)}><option>regular</option><option>standard</option><option>premium</option></select></Field>
            <Field label="Amount"><input className={inputClass} type="number" min="1" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
          </>}

          {service === 'TIN_VERIFY' && <>
            <Field label="TIN / CAC number"><input className={inputClass} value={tin} onChange={(event) => setTin(event.target.value)} required /></Field>
            <Field label="Amount"><input className={inputClass} type="number" min="1" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
          </>}

          {service === 'TIN_REGISTER' && <>
            <Field label="Registration type"><select className={inputClass} value={tinType} onChange={(event) => setTinType(event.target.value as typeof tinType)}><option value="individual">Individual</option><option value="corporate">Corporate</option></select></Field>
            {tinType === 'individual' ? <>
              <Field label="NIN"><input className={inputClass} inputMode="numeric" maxLength={11} value={nin} onChange={(event) => setNin(event.target.value)} required /></Field>
              <Field label="First name"><input className={inputClass} value={firstName} onChange={(event) => setFirstName(event.target.value)} required /></Field>
              <Field label="Last name"><input className={inputClass} value={lastName} onChange={(event) => setLastName(event.target.value)} required /></Field>
              <Field label="Date of birth"><input className={inputClass} type="date" value={dateOfBirth} onChange={(event) => setDateOfBirth(event.target.value)} required /></Field>
            </> : <>
              <Field label="RC / registration number"><input className={inputClass} value={rc} onChange={(event) => setRc(event.target.value)} required /></Field>
              <Field label="CAC type ID"><input className={inputClass} value={cacTypeId} onChange={(event) => setCacTypeId(event.target.value)} required /></Field>
            </>}
            <Field label="Amount"><input className={inputClass} type="number" min="1" value={amount} onChange={(event) => setAmount(event.target.value)} required /></Field>
          </>}

          <Button type="submit" disabled={purchasing || loadingCatalog} className="h-12 w-full rounded-xl bg-violet-700 font-bold text-white hover:bg-violet-800">
            {purchasing ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CreditCard className="mr-2 h-4 w-4" />}
            {purchasing ? 'Starting secure payment' : `Pay for ${serviceNames[service]}`}
          </Button>
        </form>
        {result !== null && <PurchaseReceipt result={result} checking={checkingStatus} onCheckStatus={refreshPurchaseStatus} />}
        <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-700"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" /> Keep your payment reference. If a payment is processing, check its status before starting another purchase.</div>
      </CardContent>
    </Card>
  )
}

const inputClass = 'min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus-visible:border-violet-700 focus-visible:ring-2 focus-visible:ring-violet-200'

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="block space-y-2 text-sm font-semibold text-slate-800"><span>{label}</span>{children}</label>
}

function Select({ value, onChange, options, placeholder, showPrice = false }: { value: string; onChange: (value: string) => void; options: CatalogItem[]; placeholder: string; showPrice?: boolean }) {
  return <select className={inputClass} value={value} onChange={(event) => onChange(event.target.value)}><option value="">{placeholder}</option>{options.map((item) => {
    const category = typeof item.type === 'string' ? item.type.trim() : ''
    const validityValue = item.days ?? item.validity
    const validity = typeof validityValue === 'string' || typeof validityValue === 'number' ? String(validityValue).trim() : ''
    const details = [category, validity].filter(Boolean).join(' · ')
    return <option key={itemId(item)} value={itemId(item)}>{itemName(item)}{details ? ` (${details})` : ''}{showPrice && itemPrice(item) > 0 ? ` — ₦${itemPrice(item).toLocaleString()}` : ''}</option>
  })}</select>
}

function readJson(response: Response) {
  return response.text().then((raw) => {
    if (!raw.trim()) return {}
    try { return JSON.parse(raw) as Record<string, unknown> } catch { throw new Error(response.ok ? 'The server returned an unreadable response.' : `Request failed (${response.status}).`) }
  })
}

function responseError(body: Record<string, unknown>, fallback: string) {
  if (typeof body.error === 'string') return body.error
  if (typeof body.message === 'string') return body.message
  return fallback
}

function formatStatus(status: unknown) {
  if (typeof status !== 'string') return 'unknown'
  return status.toLowerCase().replaceAll('_', ' ')
}

function PurchaseReceipt({ result, checking, onCheckStatus }: { result: unknown; checking: boolean; onCheckStatus: (reference: string) => void }) {
  if (typeof result !== 'object' || result === null || Array.isArray(result)) return null
  const receipt = result as Record<string, unknown>
  const status = formatStatus(receipt.status)
  const reference = typeof receipt.paymentReference === 'string' ? receipt.paymentReference : null
  const successful = receipt.status === 'SUCCESS'
  const failed = receipt.status === 'FAILED'
  const StatusIcon = failed ? AlertTriangle : successful ? CheckCircle2 : Loader2
  const statusMessage = successful
    ? 'Your payment was confirmed and the utility provider completed the purchase.'
    : failed
      ? 'The purchase did not complete. Check your payment account before trying again.'
      : receipt.status === 'UNKNOWN' || receipt.status === 'PAYMENT_MISMATCH'
        ? 'We could not confirm this payment. Contact support with the reference before trying again.'
        : `Your transaction is ${status}. Check its status again before starting another purchase.`
  return (
    <section aria-live="polite" className={`rounded-2xl border p-5 ${successful ? 'border-emerald-200 bg-emerald-50' : failed ? 'border-rose-200 bg-rose-50' : 'border-amber-200 bg-amber-50'}`}>
      <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
        <StatusIcon className={`h-5 w-5 ${successful ? 'text-emerald-700' : failed ? 'text-rose-700' : 'animate-spin text-amber-700'}`} aria-hidden="true" />
        {successful ? 'Purchase complete' : failed ? 'Purchase not completed' : 'Payment status'}
      </div>
      <p className="mt-2 text-sm leading-6 text-slate-700">{statusMessage}</p>
      {reference && <p className="mt-3 break-all rounded-lg bg-white/80 px-3 py-2 text-xs font-semibold text-slate-700">Reference: {reference}</p>}
      {reference && !successful && !failed && receipt.status !== 'UNKNOWN' && receipt.status !== 'PAYMENT_MISMATCH' && (
        <Button type="button" variant="outline" onClick={() => onCheckStatus(reference)} disabled={checking} className="mt-4 min-h-10 border-slate-300 bg-white">
          {checking && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {checking ? 'Checking status' : 'Check payment status'}
        </Button>
      )}
    </section>
  )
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
  return itemId(item) || 'Unnamed option'
}

function itemPrice(item?: CatalogItem) {
  if (!item) return 0
  for (const key of ['amount', 'price', 'cost']) {
    const value = Number(item[key])
    if (Number.isFinite(value) && value > 0) return value
  }
  return 0
}

function itemNetworkId(item: CatalogItem) {
  for (const key of ['network_id', 'networkId', 'network', 'operator_id']) {
    const value = item[key]
    if (typeof value === 'string' || typeof value === 'number') return String(value)
  }
  return ''
}

function itemNetworkName(item: CatalogItem) {
  for (const key of ['network_name', 'networkName', 'operator_name', 'provider_name', 'network']) {
    const value = item[key]
    if (typeof value === 'string' && value.trim()) return value
  }
  return ''
}

function buildBill(input: {
  service: Service
  networkId: string
  planId: string
  providerId: string
  phone: string
  amount: string
  quantity: string
  portedNumber: boolean
  airtimeType: 'VTU' | 'Share And Sell' | 'Momo' | 'Awoof'
  meterNumber: string
  meterType: 'PREPAID' | 'POSTPAID'
  iucNumber: string
  subtype: 'renew' | 'change'
  businessName: string
  sender: string
  message: string
  bundleTypeCode: string
  actype: 'PhoneNumber' | 'AccountNumber'
  kiraniPlanId: string
  nin: string
  bvn: string
  tin: string
  slip: 'regular' | 'standard' | 'premium'
  tinType: 'individual' | 'corporate'
  firstName: string
  lastName: string
  dateOfBirth: string
  rc: string
  cacTypeId: string
  verified: unknown
}) {
  const amount = Number(input.amount)
  const quantity = Number(input.quantity)
  if (input.service === 'AIRTIME') return input.networkId && input.phone && Number.isInteger(amount) ? { service: input.service, networkId: input.networkId, phone: input.phone, amount, airtimeType: input.airtimeType, portedNumber: input.portedNumber } : null
  if (input.service === 'DATA') return input.planId && input.phone ? { service: input.service, planId: input.planId, phone: input.phone, portedNumber: input.portedNumber } : null
  if (input.service === 'ELECTRICITY') return input.providerId && input.meterNumber && input.phone && input.verified !== null && Number.isInteger(amount) ? { service: input.service, providerId: input.providerId, meterNumber: input.meterNumber, meterType: input.meterType, phone: input.phone, amount } : null
  if (input.service === 'CABLE') return input.providerId && input.planId && input.iucNumber && input.phone && input.verified !== null ? { service: input.service, providerId: input.providerId, planId: input.planId, iucNumber: input.iucNumber, phone: input.phone, subtype: input.subtype } : null
  if (input.service === 'EXAM_PIN') return input.providerId && Number.isInteger(quantity) ? { service: input.service, providerId: input.providerId, quantity } : null
  if (input.service === 'DATA_PIN') return input.networkId && input.planId && input.businessName && Number.isInteger(quantity) ? { service: input.service, networkId: input.networkId, planId: input.planId, quantity, businessName: input.businessName } : null
  if (input.service === 'RECHARGE_PIN') return input.networkId && input.businessName && Number.isInteger(amount) && Number.isInteger(quantity) ? { service: input.service, networkId: input.networkId, amount, quantity, businessName: input.businessName } : null
  if (input.service === 'BULK_SMS') return input.sender && input.message && input.phone && Number.isInteger(amount) ? { service: input.service, sender: input.sender, message: input.message, phone: input.phone, amount } : null
  if (input.service === 'SMILE_DATA') return input.phone && input.bundleTypeCode && Number.isInteger(amount) ? { service: input.service, phone: input.phone, actype: input.actype, bundleTypeCode: input.bundleTypeCode, amount } : null
  if (input.service === 'ALPHA_TOPUP') return input.phone && Number.isInteger(amount) ? { service: input.service, phone: input.phone, amount } : null
  if (input.service === 'KIRANI') return input.kiraniPlanId && input.phone && Number.isInteger(amount) ? { service: input.service, planId: input.kiraniPlanId, phone: input.phone, amount } : null
  if (input.service === 'NIN_VERIFY') return /^\d{11}$/.test(input.nin) && Number.isInteger(amount) ? { service: input.service, nin: input.nin, slip: input.slip, amount } : null
  if (input.service === 'BVN_VERIFY') return /^\d{11}$/.test(input.bvn) && Number.isInteger(amount) ? { service: input.service, bvn: input.bvn, slip: input.slip, amount } : null
  if (input.service === 'PNV_VERIFY') return input.phone && Number.isInteger(amount) ? { service: input.service, phone: input.phone, slip: input.slip, amount } : null
  if (input.service === 'TIN_VERIFY') return input.tin && Number.isInteger(amount) ? { service: input.service, tin: input.tin, amount } : null
  if (input.service === 'TIN_REGISTER') {
    if (input.tinType === 'individual') return input.nin && input.firstName && input.lastName && input.dateOfBirth && Number.isInteger(amount) ? { service: input.service, type: input.tinType, nin: input.nin, firstName: input.firstName, lastName: input.lastName, dateOfBirth: input.dateOfBirth, amount } : null
    return input.rc && input.cacTypeId && Number.isInteger(amount) ? { service: input.service, type: input.tinType, rc: input.rc, cacTypeId: input.cacTypeId, amount } : null
  }
  return null
}
