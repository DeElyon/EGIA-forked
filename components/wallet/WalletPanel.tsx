'use client'

import { FormEvent, useCallback, useEffect, useState } from 'react'
import { ArrowDownToLine, Loader2, LockKeyhole, ShieldAlert, Wallet } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { estimatePaystackFeeNaira } from '@/lib/wallet/paystack-fees'
import { AppStatusOverlay } from '@/components/ui/app-status-overlay'

type WalletData = {
  role: 'TEACHER' | 'SCHOOL_ADMIN' | 'PARENT' | 'STUDENT' | 'SUPER_ADMIN'
  balance: string
  heldBalance: string
  currency: string
  walletId: string
  studentId?: string | null
  isWalletLocked: boolean
  pinLockedUntil: string | null
  hasPin: boolean
  bankAccount: { bankName: string; accountName: string; accountNumberLast4: string; isActive: boolean } | null
  scholarshipHeld: string
  transactions: Array<{
    id: string
    type: string
    status: string
    amount: string
    paystackFees: string | null
    amountCharged: string | null
    amountRequested: string | null
    platformFee: string
    createdAt: string
    reference: string
  }>
}

type Bank = { name: string; code: string }
type FeeOption = { studentId: string; studentName: string; feeType: string; amount: string }
type TransactionCategory = 'All' | 'Funding' | 'Withdrawals' | 'School fees' | 'Bills' | 'Rewards' | 'Other'

async function readJson<T>(response: Response): Promise<T> {
  const raw = await response.text()
  if (!raw.trim()) throw new Error(response.ok ? 'The server returned an empty response. Please retry.' : `Request failed (${response.status}). Please retry.`)
  try { return JSON.parse(raw) as T }
  catch { throw new Error(response.ok ? 'The server returned an unreadable response. Please retry.' : `Request failed (${response.status}). Please retry.`) }
}

async function postJson(url: string, body: Record<string, string | number | boolean>, idempotencyKey?: string) {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'X-Idempotency-Key': idempotencyKey } : {}),
    },
    body: JSON.stringify(body),
  })
  const result = await readJson<{ error?: string; message?: string; checkoutUrl?: string; authorizationUrl?: string; status?: string; success?: boolean; accountName?: string; bankName?: string; resolvedName?: string; accountNumber?: string; bankCode?: string }>(response)
  if (!response.ok) throw new Error(result.error || 'Wallet request failed.')
  return result
}

const formatNaira = (amount: string | number) =>
  `₦${Number(amount || 0).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export function WalletPanel() {
  const [data, setData] = useState<WalletData | null>(null)
  const [banks, setBanks] = useState<Bank[]>([])
  const [fees, setFees] = useState<FeeOption[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [amount, setAmount] = useState('')
  const [fundingAmount, setFundingAmount] = useState('1000')
  const [selectedFee, setSelectedFee] = useState('')
  const [pin, setPin] = useState('')
  const [newPin, setNewPin] = useState('')
  const [otp, setOtp] = useState('')
  const [bankCode, setBankCode] = useState('')
  const [bankSearch, setBankSearch] = useState('')
  const [accountNumber, setAccountNumber] = useState('')
  const [resolvedBank, setResolvedBank] = useState<{ resolvedName: string; accountNumber: string; bankCode: string; bankName: string } | null>(null)
  const [bankChangeOpen, setBankChangeOpen] = useState(false)
  const [bankChangeOtpRequested, setBankChangeOtpRequested] = useState(false)
  const [bankChangeOtp, setBankChangeOtp] = useState('')
  const [bankChangePin, setBankChangePin] = useState('')
  const [otpMode, setOtpMode] = useState<'unlock' | 'reset' | null>(null)
  const [transactionCategory, setTransactionCategory] = useState<TransactionCategory>('All')
  const [withdrawalStatus, setWithdrawalStatus] = useState<'processing' | 'success' | null>(null)

  const load = useCallback(async () => {
    setError('')
    try {
      const [walletResponse, banksResponse] = await Promise.all([
        fetch('/api/v1/wallet', { cache: 'no-store' }),
        fetch('/api/v1/wallet/banks', { cache: 'no-store' }),
      ])
      const walletResult = await readJson<WalletData & { error?: string }>(walletResponse)
      const bankResult = await readJson<{ banks?: Bank[]; error?: string }>(banksResponse)
      if (!walletResponse.ok) throw new Error(walletResult.error || 'Wallet could not be loaded.')
      if (!banksResponse.ok) throw new Error(bankResult.error || 'Bank list could not be loaded.')
      if (walletResult.role === 'PARENT') {
        const feesResponse = await fetch('/api/v1/wallet/fees', { cache: 'no-store' })
        const feesResult = await readJson<{ fees?: FeeOption[]; error?: string }>(feesResponse)
        if (!feesResponse.ok) throw new Error(feesResult.error || 'School fees could not be loaded.')
        setFees(feesResult.fees || [])
      }
      setData(walletResult)
      setBanks(bankResult.banks || [])
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Wallet could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const reference = params.get('reference') || params.get('trxref')
    if (!reference) return
    let active = true
    void postJson('/api/v1/wallet/fund/confirm', { reference }).then((result) => {
      if (!active) return
      if (result.status === 'success' || result.success) setMessage('Paystack funding confirmed. Your wallet balance has been updated.')
      else setMessage('Paystack is still confirming this funding. Your balance will update automatically once confirmed.')
      void load()
    }).catch((confirmError: unknown) => {
      if (active) setError(confirmError instanceof Error ? confirmError.message : 'Wallet funding status could not be confirmed yet.')
    }).finally(() => {
      if (active) window.history.replaceState({}, '', window.location.pathname)
    })
    return () => { active = false }
  }, [load])

  useEffect(() => {
    if (!data?.walletId) return
    const supabase = createClient()
    let channel = supabase.channel(`wallet-live:${data.walletId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wallet_account', filter: `id=eq.${data.walletId}` }, () => { void load() })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wallet_transaction', filter: `wallet_id=eq.${data.walletId}` }, () => { void load() })
    if (data.studentId) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table: 'wallet_transaction', filter: `beneficiary_student_id=eq.${data.studentId}` }, () => { void load() })
    }
    channel.subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [data?.walletId, load])

  const submit = async (event: FormEvent<HTMLFormElement>, action: () => Promise<void>) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await action()
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Wallet request failed.')
      setWithdrawalStatus(null)
    } finally {
      setBusy(false)
    }
  }

  const saveBankAccount = (event: FormEvent<HTMLFormElement>) => submit(event, async () => {
    if (!resolvedBank) {
      const result = await postJson('/api/v1/wallet/bank-account/resolve', { bankCode, accountNumber })
      if (!result.resolvedName || !result.accountNumber || !result.bankCode || !result.bankName) throw new Error('Bank resolution returned incomplete details.')
      setResolvedBank({ resolvedName: result.resolvedName, accountNumber: result.accountNumber, bankCode: result.bankCode, bankName: result.bankName })
      return
    }
    const result = await postJson('/api/v1/wallet/bank-account', {
      ...resolvedBank,
      confirmed: true,
      ...(data?.bankAccount ? { pin: bankChangePin, otp: bankChangeOtp } : {}),
    })
    setAccountNumber('')
    setBankCode('')
    setBankSearch('')
    setResolvedBank(null)
    setBankChangeOpen(false)
    setBankChangeOtpRequested(false)
    setBankChangeOtp('')
    setBankChangePin('')
    setMessage(`Verified ${result.accountName} at ${result.bankName}.`)
    await load()
  })

  const requestBankChangeCode = async () => {
    setBusy(true)
    setError('')
    try {
      const result = await postJson('/api/v1/wallet/bank-account/change/request', {})
      setBankChangeOtpRequested(true)
      setMessage(result.message || 'A bank change verification code was sent to your email.')
    } catch (otpError) {
      setError(otpError instanceof Error ? otpError.message : 'Could not send a bank change code.')
    } finally {
      setBusy(false)
    }
  }

  const paySchoolFee = (event: FormEvent<HTMLFormElement>) => submit(event, async () => {
    const [studentId, feeType] = selectedFee.split('::')
    if (!studentId || !feeType) throw new Error('Choose a linked student and school fee.')
    await postJson('/api/v1/school/fees/pay', { studentId, feeType }, window.crypto.randomUUID())
    setMessage('School fee paid successfully from your wallet.')
    await load()
  })

  const savePin = (event: FormEvent<HTMLFormElement>) => submit(event, async () => {
    await postJson('/api/v1/wallet/set-pin', { pin: newPin })
    setNewPin('')
    setMessage('Wallet PIN set.')
    await load()
  })

  const withdraw = (event: FormEvent<HTMLFormElement>) => submit(event, async () => {
    const withdrawalAmount = Number(amount)
    setWithdrawalStatus('processing')
    const result = await postJson('/api/v1/wallet/withdraw', { amount: withdrawalAmount, pin }, window.crypto.randomUUID())
    setMessage(`Withdrawal ${result.status?.toLowerCase() || 'submitted'}: ${formatNaira(withdrawalAmount)}. Fee: NGN 30.`)
    setAmount('')
    setPin('')
    await load()
    setWithdrawalStatus('success')
    window.setTimeout(() => setWithdrawalStatus(null), 1800)
  })

  const fundWallet = (event: FormEvent<HTMLFormElement>) => submit(event, async () => {
    const result = await postJson('/api/v1/wallet/deposit/initialize', {
      amount: Number(fundingAmount),
    }, window.crypto.randomUUID())
    if (typeof result.authorizationUrl !== 'string' || new URL(result.authorizationUrl).origin !== 'https://checkout.paystack.com') {
      throw new Error('Paystack did not return a valid checkout link.')
    }
    window.location.assign(result.authorizationUrl)
  })

  const walletCredit = Number(fundingAmount || 0)
  const estimatedPaystackFee = estimatePaystackFeeNaira(walletCredit)
  const estimatedTotal = walletCredit + estimatedPaystackFee

  const startOtp = async (mode: 'unlock' | 'reset') => {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const endpoint = mode === 'unlock' ? '/api/v1/wallet/unlock/request' : '/api/v1/wallet/reset-pin/request'
      const result = await postJson(endpoint, {})
      setOtpMode(mode)
      setMessage(result.message || 'A verification code has been sent to your email.')
    } catch (otpError) {
      setError(otpError instanceof Error ? otpError.message : 'Could not send verification code.')
    } finally {
      setBusy(false)
    }
  }

  const confirmOtp = (event: FormEvent<HTMLFormElement>) => submit(event, async () => {
    if (otpMode === 'unlock') {
      await postJson('/api/v1/wallet/unlock', { otp })
      setMessage('Wallet unlocked.')
    } else {
      await postJson('/api/v1/wallet/reset-pin', { otp, pin: newPin })
      setMessage('Withdrawal PIN reset.')
      setNewPin('')
    }
    setOtp('')
    setOtpMode(null)
    await load()
  })

  if (loading) {
    return <div className="my-6 flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white p-8 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"><Loader2 className="size-5 animate-spin" /> Loading wallet…</div>
  }
  if (!data) {
    return <div className="my-6 rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">{error || 'Wallet is unavailable.'}</div>
  }

  const minimumBalance = Number(amount || 0) + 30
  const canWithdraw = ['TEACHER', 'SCHOOL_ADMIN', 'STUDENT'].includes(data.role)
  const visibleTransactions = data.transactions.filter((transaction) =>
    transactionCategory === 'All' || getTransactionCategory(transaction.type) === transactionCategory,
  )

  return (
    <section className="my-6 space-y-5 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-7" aria-label="Wallet">
      <AppStatusOverlay
        status={withdrawalStatus === 'processing' ? 'withdrawal' : 'success'}
        open={withdrawalStatus !== null}
        title={withdrawalStatus === 'success' ? 'Withdrawal successful' : undefined}
        message={withdrawalStatus === 'success' ? 'Your wallet is updating now. Redirecting shortly...' : undefined}
      />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2 text-sm font-bold text-indigo-700 dark:text-indigo-300"><Wallet className="size-4" /> {data.role === 'SCHOOL_ADMIN' ? 'School wallet' : 'Wallet'}</div>
          <p className="text-3xl font-black tracking-tight text-slate-950 dark:text-white">{formatNaira(data.balance)}</p>
          {data.role === 'STUDENT' && (
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
              Scholarship: {formatNaira(data.scholarshipHeld)} (held by school) — see transaction history.
            </p>
          )}
          {data.heldBalance !== '0.00' && data.role === 'SCHOOL_ADMIN' && (
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">Scholarships held: {formatNaira(data.heldBalance)}</p>
          )}
        </div>
        {data.bankAccount && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs dark:border-slate-700 dark:bg-slate-950">
            <p className="font-semibold text-slate-900 dark:text-slate-100">{data.bankAccount.bankName}</p>
            <p className="mt-1 text-slate-600 dark:text-slate-300">{data.bankAccount.accountName} · •••• {data.bankAccount.accountNumberLast4}</p>
            {canWithdraw && <button type="button" onClick={() => { setBankChangeOpen(true); setResolvedBank(null) }} className="mt-2 font-semibold text-indigo-700 underline dark:text-indigo-300">Change bank</button>}
          </div>
        )}
      </div>

      {data.isWalletLocked && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          <span className="flex items-center gap-2"><ShieldAlert className="size-4" /> Your wallet is currently locked. No funds can be withdrawn.</span>
          <button type="button" disabled={busy} onClick={() => void startOtp('unlock')} className="rounded-lg border border-rose-300 px-3 py-2 font-semibold hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800 dark:hover:bg-rose-900/40">Unlock wallet</button>
        </div>
      )}

      {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/40 dark:text-rose-200">{error}</p>}
      {message && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">{message}</p>}

      <div className="grid gap-4 lg:grid-cols-2">
        <>
          {['PARENT', 'TEACHER', 'SCHOOL_ADMIN', 'SUPER_ADMIN'].includes(data.role) && (
            <form onSubmit={fundWallet} className="space-y-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
              <h2 className="font-bold text-slate-900 dark:text-white">Fund {data.role === 'SCHOOL_ADMIN' ? 'school wallet' : 'wallet'}</h2>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="wallet-fund-amount">Amount (minimum NGN 100)</label>
              <input id="wallet-fund-amount" type="number" min={100} step={1} required value={fundingAmount} onChange={(event) => setFundingAmount(event.target.value)} className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
              <div className="flex flex-wrap gap-2" role="group" aria-label="Quick wallet funding amounts">
                {[1_000, 5_000, 10_000, 20_000].map((amount) => <button key={amount} type="button" onClick={() => setFundingAmount(String(amount))} className="rounded-full border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">₦{amount.toLocaleString('en-NG')}</button>)}
              </div>
              <div className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-950" aria-live="polite">
                <div className="flex justify-between gap-3"><span>Wallet credit</span><span>{formatNaira(walletCredit)}</span></div>
                <div className="flex justify-between gap-3"><span>Estimated Paystack fee</span><span>{formatNaira(estimatedPaystackFee)}</span></div>
                <div className="flex justify-between gap-3 border-t border-slate-200 pt-1 font-bold dark:border-slate-700"><span>Total to pay</span><span>{formatNaira(estimatedTotal)}</span></div>
                <p className="pt-1 text-xs text-slate-500 dark:text-slate-400">The fee is an estimate based on Paystack’s published local NGN rate. The confirmed fee appears in your transaction record; your wallet receives the Wallet Credit amount.</p>
              </div>
              <button type="submit" disabled={busy} className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-500">
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Wallet className="size-4" />} Continue to secure payment
              </button>
            </form>
          )}
            {data.role === 'PARENT' && <form onSubmit={paySchoolFee} className="space-y-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
              <h2 className="font-bold text-slate-900 dark:text-white">Pay school fees</h2>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="wallet-school-fee">Linked student and fee</label>
              <select id="wallet-school-fee" required value={selectedFee} onChange={(event) => setSelectedFee(event.target.value)} className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white">
                <option value="">Select a fee</option>
                {fees.map((fee) => <option key={`${fee.studentId}:${fee.feeType}`} value={`${fee.studentId}::${fee.feeType}`}>{fee.studentName} · {fee.feeType} · {formatNaira(fee.amount)}</option>)}
              </select>
              {fees.length === 0 && <p className="text-xs text-slate-500 dark:text-slate-400">No active fees for your linked students.</p>}
              <button type="submit" disabled={busy || !selectedFee} className="h-11 w-full rounded-lg bg-indigo-700 px-4 text-sm font-bold text-white hover:bg-indigo-800 disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-500">Pay from wallet</button>
            </form>}
        </>
        {canWithdraw && (
          <form onSubmit={withdraw} className="space-y-3 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
            <h2 className="font-bold text-slate-900 dark:text-white">Withdraw funds</h2>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="wallet-withdraw-amount">Amount (minimum NGN 1,000)</label>
            <input id="wallet-withdraw-amount" type="number" min={1000} step={1} required value={amount} onChange={(event) => setAmount(event.target.value)} className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
            {data.bankAccount && <p className="text-xs text-slate-600 dark:text-slate-400">Payout to {data.bankAccount.accountName} · {data.bankAccount.bankName} · •••• {data.bankAccount.accountNumberLast4}</p>}
            <div className="space-y-1 rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-950" aria-live="polite">
              <div className="flex justify-between gap-3"><span>Withdrawal amount</span><span>{formatNaira(Number(amount || 0))}</span></div>
              <div className="flex justify-between gap-3"><span>Processing fee</span><span>{formatNaira(30)}</span></div>
              <div className="flex justify-between gap-3 border-t border-slate-200 pt-1 font-bold dark:border-slate-700"><span>Total deducted</span><span>{formatNaira(minimumBalance)}</span></div>
            </div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="wallet-withdraw-pin">6-digit wallet PIN</label>
            <input id="wallet-withdraw-pin" type="password" inputMode="numeric" maxLength={6} required value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 6))} className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 tracking-[0.3em] text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
            {!data.hasPin ? <p className="text-xs text-amber-700 dark:text-amber-300">Set a wallet PIN before your first withdrawal.</p> : null}
            <button type="button" disabled={busy} onClick={() => void startOtp('reset')} className="text-xs font-semibold text-indigo-700 underline dark:text-indigo-300">Forgot PIN?</button>
            <button type="submit" disabled={busy || data.isWalletLocked || !data.hasPin || !data.bankAccount?.isActive || Number(data.balance) < minimumBalance} className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-indigo-700 px-4 text-sm font-bold text-white hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-500">
              {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowDownToLine className="size-4" />} Withdraw
            </button>
          </form>
        )}

        <div className="space-y-4 rounded-2xl border border-slate-200 p-4 dark:border-slate-700">
          <h2 className="font-bold text-slate-900 dark:text-white">Wallet security</h2>
          {(!data.bankAccount || bankChangeOpen) && canWithdraw && (
            <form onSubmit={saveBankAccount} className="space-y-3">
              {!resolvedBank ? <>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="wallet-bank-search">Search bank</label>
                <input id="wallet-bank-search" type="search" placeholder="Type a bank name" value={bankSearch} onChange={(event) => setBankSearch(event.target.value)} className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="wallet-bank">Payout bank</label>
                <select id="wallet-bank" required value={bankCode} onChange={(event) => setBankCode(event.target.value)} className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white">
                  <option value="">Select a bank</option>
                  {banks.filter((bank) => bank.name.toLowerCase().includes(bankSearch.trim().toLowerCase())).map((bank) => <option key={bank.code} value={bank.code}>{bank.name}</option>)}
                </select>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="wallet-bank-account">10-digit account number</label>
                <input id="wallet-bank-account" type="text" inputMode="numeric" maxLength={10} required value={accountNumber} onChange={(event) => setAccountNumber(event.target.value.replace(/\D/g, '').slice(0, 10))} className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
              </> : <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-200"><p className="font-semibold">Resolved as {resolvedBank.resolvedName}</p><p>{resolvedBank.bankName} · •••• {resolvedBank.accountNumber.slice(-4)}</p><button type="button" className="mt-2 text-xs font-semibold underline" onClick={() => setResolvedBank(null)}>Edit account</button></div>}
              {data.bankAccount && resolvedBank && <>
                <button type="button" disabled={busy} onClick={() => void requestBankChangeCode()} className="text-xs font-semibold text-indigo-700 underline disabled:opacity-50 dark:text-indigo-300">{bankChangeOtpRequested ? 'Verification code sent' : 'Send email verification code'}</button>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="bank-change-pin">Wallet PIN</label>
                <input id="bank-change-pin" type="password" inputMode="numeric" maxLength={6} required value={bankChangePin} onChange={(event) => setBankChangePin(event.target.value.replace(/\D/g, '').slice(0, 6))} className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 tracking-[0.3em] text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
                {bankChangeOtpRequested && <><label className="block text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="bank-change-otp">Email code</label><input id="bank-change-otp" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={bankChangeOtp} onChange={(event) => setBankChangeOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 tracking-[0.3em] text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" /></>}
              </>}
              <button type="submit" disabled={busy || (Boolean(data.bankAccount && resolvedBank) && (!bankChangeOtpRequested || bankChangePin.length !== 6 || bankChangeOtp.length !== 6))} className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">{resolvedBank ? 'Confirm & Save' : 'Verify account'}</button>
              {data.bankAccount && <button type="button" onClick={() => { setBankChangeOpen(false); setResolvedBank(null); setBankChangeOtpRequested(false); setBankChangePin(''); setBankChangeOtp('') }} className="w-full text-xs font-semibold text-slate-500 underline">Cancel bank change</button>}
            </form>
          )}

          {!data.hasPin && (
            <form onSubmit={savePin} className="space-y-3">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="wallet-new-pin">Set six-digit wallet PIN</label>
              <input id="wallet-new-pin" type="password" inputMode="numeric" maxLength={6} minLength={6} required value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, '').slice(0, 6))} className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 tracking-[0.3em] text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
              <button type="submit" disabled={busy} className="h-10 w-full rounded-lg border border-slate-300 px-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800">Set PIN</button>
            </form>
          )}
          {data.hasPin && <button type="button" disabled={busy} onClick={() => void startOtp('reset')} className="text-xs font-semibold text-indigo-700 underline dark:text-indigo-300">Forgot wallet PIN?</button>}

          {otpMode && (
            <form onSubmit={confirmOtp} className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-700">
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="wallet-otp">Email verification code</label>
              <input id="wallet-otp" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, '').slice(0, 6))} className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 tracking-[0.3em] text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
              {otpMode === 'reset' && (
                <>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300" htmlFor="wallet-reset-pin">New 6-digit PIN</label>
                  <input id="wallet-reset-pin" type="password" inputMode="numeric" maxLength={6} minLength={6} required value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, '').slice(0, 6))} className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 tracking-[0.3em] text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-white" />
                </>
              )}
              <button type="submit" disabled={busy} className="h-10 w-full rounded-lg bg-indigo-700 px-3 text-sm font-semibold text-white hover:bg-indigo-800 disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-500">Confirm</button>
            </form>
          )}
          <p className="flex items-start gap-2 text-xs leading-5 text-slate-500 dark:text-slate-400"><LockKeyhole className="mt-0.5 size-3.5 shrink-0" /> PINs are stored as bcrypt hashes. Bank account numbers are encrypted at rest.</p>
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="font-bold text-slate-900 dark:text-white">Wallet transactions</h2><span className="text-xs text-slate-500">Updates live from your wallet</span></div>
        <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Transaction categories">{(['All', 'Funding', 'Withdrawals', 'School fees', 'Bills', 'Rewards', 'Other'] as TransactionCategory[]).map((category) => <button key={category} type="button" aria-pressed={transactionCategory === category} onClick={() => setTransactionCategory(category)} className={`min-h-9 shrink-0 rounded-full border px-3 text-xs font-semibold ${transactionCategory === category ? 'border-indigo-700 bg-indigo-700 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'}`}>{category}</button>)}</div>
        {visibleTransactions.length === 0 ? <p className="text-sm text-slate-500 dark:text-slate-400">{data.transactions.length === 0 ? 'No wallet transactions yet.' : `No ${transactionCategory.toLowerCase()} transactions yet.`}</p> : (
          <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
            {visibleTransactions.slice(0, 50).map((transaction) => (
                <div key={transaction.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                <div><p className="font-semibold text-slate-900 dark:text-slate-100">{getTransactionLabel(transaction.type, transaction.status)}</p><p className="text-xs text-slate-500">{new Date(transaction.createdAt).toLocaleString()} · {transaction.reference}</p>{transaction.type === 'WALLET_FUNDING' && transaction.amountCharged && <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">Wallet credit {formatNaira(transaction.amountRequested || transaction.amount)} · Paystack fee {formatNaira(transaction.paystackFees || 0)} · Paid {formatNaira(transaction.amountCharged)}</p>}</div>
                <div className="text-right"><p className="font-bold text-slate-900 dark:text-slate-100">{formatNaira(transaction.amount)}</p><p className="text-xs text-slate-500">{transaction.status}</p></div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  )
}

function getTransactionCategory(type: string): Exclude<TransactionCategory, 'All'> {
  const normalized = type.toUpperCase()
  if (normalized.includes('FUND')) return 'Funding'
  if (normalized.includes('WITHDRAW')) return 'Withdrawals'
  if (normalized.includes('FEE') || normalized.includes('PAYMENT')) return 'School fees'
  if (normalized.includes('BILL') || ['AIRTIME', 'DATA', 'ELECTRICITY', 'CABLE', 'TALKMORE', 'EXAM_PIN'].some((item) => normalized.includes(item))) return 'Bills'
  if (normalized.includes('PRIZE') || normalized.includes('SCHOLARSHIP') || normalized.includes('REWARD')) return 'Rewards'
  return 'Other'
}

function getTransactionLabel(type: string, status: string) {
  const normalized = type.toUpperCase()
  const state = status.toUpperCase()
  if (normalized === 'WALLET_FUNDING' && state === 'SUCCESS') return 'Wallet funded — Paystack'
  if (normalized.includes('WITHDRAW')) {
    if (state === 'PENDING') return 'Withdrawal processing'
    if (state === 'SUCCESS') return 'Withdrawal to bank'
    if (state === 'FAILED' || state === 'REVERSED') return 'Withdrawal failed — funds returned'
  }
  if (normalized === 'SCHOLARSHIP_GRANT') return 'Scholarship awarded (held by school)'
  if (normalized === 'PRIZE_AWARD') return 'Tournament prize'
  if (normalized === 'SCHOOL_FEES_PAYMENT') return 'School fees paid'
  if (normalized === 'SALARY_TRANSFER') return 'Salary received'
  return type.replaceAll('_', ' ')
}
