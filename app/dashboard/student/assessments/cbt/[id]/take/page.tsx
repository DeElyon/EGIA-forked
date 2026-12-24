'use client'

import React, { useState, useEffect, useRef } from 'react'
import DashboardLayout from '@/components/layout/dashboard-layout'
import { Card, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { AlertCircle, ShieldAlert, Camera, CheckCircle2, Clock, Play, AlertOctagon, Calculator, ChevronLeft, ChevronRight, Flag, Grid2X2, X, Eraser } from 'lucide-react'
import { useRouter, useParams } from 'next/navigation'
import { saveProctoredAssessmentResult, getLoggedInStudentAndQuestions, startCbtSession, recordCbtProctorEvent } from '@/app/actions/assessments'
import { toast } from 'sonner'

type CbtQuestion = { id: string; text: string; options: string[]; questionType: string; imageUrl?: string | null }
type CbtProctorLog = { timestamp: string; type: string; message: string }
type CbtDraft = { answers: Record<string, string | string[]>; flagged: string[]; currentIndex: number; roughWork: string }

export default function CBTExamTakingPage() {
  const router = useRouter()
  const params = useParams()
  const assessmentId = (params?.id as string) || 'wa-1'

  const [examStarted, setExamStarted] = useState(false)
  const [examFinished, setExamFinished] = useState(false)
  const [warningCount, setWarningCount] = useState(0)
  const [review, setReview] = useState<Record<string, { isCorrect: boolean; correctAnswer: string }>>({})
  const submissionInFlight = useRef(false)
  const [timeLeft, setTimeLeft] = useState(1800)
  const [durationSeconds, setDurationSeconds] = useState(1800)

  const [currentQuestionIdx, setCurrentQuestion] = useState(0)
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, string | string[]>>({})
  const [flaggedQuestions, setFlaggedQuestions] = useState<Record<string, boolean>>({})
  const [candidate, setCandidate] = useState({ name: '', profileImage: '', className: '', schoolName: '', schoolLocation: '', subject: 'Assessment', type: 'ASSESSMENT_CBT' })
  const [activeSessionStartedAt, setActiveSessionStartedAt] = useState<string | null>(null)
  const [questionGridOpen, setQuestionGridOpen] = useState(false)
  const [showCalculator, setShowCalculator] = useState(false)
  const [showRoughWork, setShowRoughWork] = useState(false)
  const [showSubmitDialog, setShowSubmitDialog] = useState(false)
  const [roughWork, setRoughWork] = useState('')
  const [calculatorDisplay, setCalculatorDisplay] = useState('0')
  const [calculatorStoredValue, setCalculatorStoredValue] = useState<number | null>(null)
  const [calculatorOperator, setCalculatorOperator] = useState<string | null>(null)
  const [calculatorStartNewValue, setCalculatorStartNewValue] = useState(false)
  const draftKey = `el-learners:cbt:${assessmentId}`
  const focusWarningAt = useRef(0)
  const deadlinePerf = useRef<number | null>(null)

  // Real Database state
  const [studentId, setStudentId] = useState<string>('current-student-id')
  const [questions, setQuestions] = useState<CbtQuestion[]>([])
  const [assessmentTitle, setAssessmentTitle] = useState<string>('CBT Assessment')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  // Active Warning Overlay state (blocks exam progression)
  const [activeWarning, setActiveWarning] = useState<{
    type: 'LOOK_AWAY' | 'PHONE_DETECTED' | 'BOOK_DETECTED' | 'CAMERA_INTERRUPTED' | null
    message: string
  } | null>(null)

  // Webcam Stream & Video Recording Chunks
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const mediaRecorderRef = useRef<MediaRecorder | null>(null)
  const recordedChunksRef = useRef<Blob[]>([])
  const [proctorLogs, setProctorLogs] = useState<CbtProctorLog[]>([])


  // Load actual data from PostgreSQL Database on mount
  useEffect(() => {
    async function loadData() {
      try {
        const accessCode = window.sessionStorage.getItem(`cbt-access-code:${assessmentId}`) || undefined
        const data = await getLoggedInStudentAndQuestions(assessmentId, accessCode)
        if (data) {
          setStudentId(data.studentId)
          setQuestions(data.questions)
          setAssessmentTitle(data.title)
          setDurationSeconds(data.durationSeconds)
          setCandidate({
            name: data.studentName,
            profileImage: data.profileImage || '',
            className: data.className,
            schoolName: data.schoolName,
            schoolLocation: data.schoolLocation,
            subject: data.subjectName,
            type: data.assessmentType,
          })
          setActiveSessionStartedAt(data.activeSessionStartedAt)
          if (data.activeSessionStartedAt) {
            const elapsed = Math.max(0, Math.floor((Date.parse(data.serverNow) - Date.parse(data.activeSessionStartedAt)) / 1000))
            const remaining = Math.max(0, data.durationSeconds - elapsed)
            setTimeLeft(remaining)
            deadlinePerf.current = performance.now() + remaining * 1000
          }
          try {
            const saved = window.localStorage.getItem(`${draftKey}:${data.studentId}`)
            if (saved) {
              const draft = JSON.parse(saved) as Partial<CbtDraft>
              const validIds = new Set(data.questions.map((question: CbtQuestion) => question.id))
              if (draft.answers && typeof draft.answers === 'object') {
                setSelectedAnswers(Object.fromEntries(Object.entries(draft.answers).filter(([id, answer]) => validIds.has(id) && (typeof answer === 'string' || (Array.isArray(answer) && answer.every((part) => typeof part === 'string'))))))
              }
              if (Array.isArray(draft.flagged)) setFlaggedQuestions(Object.fromEntries(draft.flagged.filter((id): id is string => typeof id === 'string' && validIds.has(id)).map((id) => [id, true])))
              if (typeof draft.currentIndex === 'number') setCurrentQuestion(Math.min(Math.max(0, draft.currentIndex), Math.max(0, data.questions.length - 1)))
              if (typeof draft.roughWork === 'string') setRoughWork(draft.roughWork)
            }
          } catch (error) {
            console.warn('Could not restore the local CBT draft.', error)
          }
        } else setLoadError('This assessment is unavailable or has no questions.')
      } catch (err) {
        console.error('Could not load assessment from the database.', err)
        setLoadError(err instanceof Error ? err.message : 'Could not load this assessment. Please try again.')
      } finally {
        setLoading(false)
      }
    }
    loadData()
  }, [assessmentId])

  useEffect(() => {
    if (!studentId || studentId === 'current-student-id' || questions.length === 0) return
    const draft: CbtDraft = {
      answers: selectedAnswers,
      flagged: Object.keys(flaggedQuestions).filter((questionId) => flaggedQuestions[questionId]),
      currentIndex: currentQuestionIdx,
      roughWork,
    }
    try {
      window.localStorage.setItem(`${draftKey}:${studentId}`, JSON.stringify(draft))
    } catch (error) {
      console.warn('Could not save the local CBT draft.', error)
    }
  }, [assessmentId, studentId, questions.length, selectedAnswers, flaggedQuestions, currentQuestionIdx, roughWork])

  // Record focus changes as proctor events. The server applies the warning threshold.
  useEffect(() => {
    if (!examStarted || examFinished) return

    const recordFocusWarning = (type: 'WINDOW_CLOSED' | 'WINDOW_UNFOCUSED', message: string) => {
      const now = Date.now()
      if (now - focusWarningAt.current < 1800) return
      focusWarningAt.current = now
      setActiveWarning({ type: type === 'WINDOW_CLOSED' ? 'LOOK_AWAY' : 'LOOK_AWAY', message })
      void logProctorEvent(type, message)
    }
    const handleVisibilityChange = () => {
      if (document.hidden) recordFocusWarning('WINDOW_CLOSED', 'This assessment tab was hidden or switched away from.')
    }
    const handleWindowBlur = () => {
      recordFocusWarning('WINDOW_UNFOCUSED', 'The assessment window lost focus.')
    }

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = 'Leaving the exam will result in immediate automatic submission.'
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('blur', handleWindowBlur)
    window.addEventListener('beforeunload', handleBeforeUnload)

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      window.removeEventListener('blur', handleWindowBlur)
      window.removeEventListener('beforeunload', handleBeforeUnload)
    }
  }, [examStarted, examFinished])

  // Clean up media tracks on unmount
  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try { mediaRecorderRef.current.stop() } catch { mediaRecorderRef.current = null }
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach(track => track.stop())
      }
    }
  }, [])

  useEffect(() => {
    if (videoRef.current && streamRef.current) videoRef.current.srcObject = streamRef.current
  }, [examStarted])

  // Camera and recording are required before the server creates an active exam session.
  const startWebcamAndRecorder = async (): Promise<boolean> => {
    recordedChunksRef.current = []
    setProctorLogs([])

    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        toast.error('This browser cannot provide the required camera recording. Use an updated browser on a secure connection.')
        return false
      }
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user' }, audio: false })
      streamRef.current = stream

      if (videoRef.current) {
        videoRef.current.srcObject = stream
      }

      // Initialize MediaRecorder with multi-codec fallback logic to actively record the assessment video
      let recorder: MediaRecorder | null = null
      const optionsToTry = [
        { mimeType: 'video/webm;codecs=vp9' },
        { mimeType: 'video/webm;codecs=vp8' },
        { mimeType: 'video/webm' },
        { mimeType: 'video/mp4' }
      ]

      for (const opt of optionsToTry) {
        try {
          if (MediaRecorder.isTypeSupported(opt.mimeType)) {
            recorder = new MediaRecorder(stream, opt)
            console.log(`MediaRecorder initiated successfully with format: ${opt.mimeType}`)
            break
          }
        } catch {
          // ignore and try next
        }
      }

      if (!recorder) {
        recorder = new MediaRecorder(stream)
      }

      mediaRecorderRef.current = recorder
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          recordedChunksRef.current.push(e.data)
        }
      }
      recorder.start(1000)
      if (recorder.state !== 'recording' || !stream.getVideoTracks().some((track) => track.readyState === 'live' && track.enabled)) {
        throw new Error('The required camera recording did not start.')
      }
      logProctorEvent('MEDIA_STREAM_SUCCESS', 'Required camera recording activated.')
      return true
    } catch (err) {
      console.warn('Required camera access or recording could not be started.', err)
      mediaRecorderRef.current = null
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
      toast.error('Camera access and recording are required to take this assessment. Allow camera access, then try again.')
      return false
    }
  }

  const logProctorEvent = (type: string, message: string) => {
    const log = {
      timestamp: new Date().toLocaleTimeString(),
      type,
      message
    }
    setProctorLogs(prev => [...prev, log])
    if (examStarted && !examFinished && ['WINDOW_CLOSED', 'WINDOW_UNFOCUSED', 'CAMERA_INTERRUPTED', 'MEDIA_STREAM_SUCCESS'].includes(type)) {
      void recordCbtProctorEvent(assessmentId, type, message)
        .then((result) => {
          setWarningCount(result.warningCount)
          if (result.terminated) void autoSubmitExam('The proctoring warning limit was reached.')
        })
        .catch((error: unknown) => console.warn('Could not record this proctor event.', error))
    }
  }

  useEffect(() => {
    if (!examStarted || examFinished) return
    const track = streamRef.current?.getVideoTracks()[0]
    if (!track) {
      setActiveWarning({ type: 'CAMERA_INTERRUPTED', message: 'The required camera feed is unavailable. This assessment will be submitted for proctoring review.' })
      void logProctorEvent('CAMERA_INTERRUPTED', 'Required camera track was unavailable during the assessment.')
      void autoSubmitExam('The required camera feed was unavailable.', true)
      return
    }

    let interrupted = false
    const reportInterruption = () => {
      if (interrupted || examFinished) return
      interrupted = true
      const message = 'The required camera feed stopped or was disabled. This assessment is being submitted for proctoring review.'
      setActiveWarning({ type: 'CAMERA_INTERRUPTED', message })
      void logProctorEvent('CAMERA_INTERRUPTED', message)
      void autoSubmitExam('The required camera feed was interrupted.', true)
    }
    const verifyTrack = () => {
      if (track.readyState !== 'live' || !track.enabled) reportInterruption()
    }
    track.addEventListener('ended', reportInterruption)
    track.addEventListener('mute', reportInterruption)
    const interval = window.setInterval(verifyTrack, 1000)
    verifyTrack()
    return () => {
      track.removeEventListener('ended', reportInterruption)
      track.removeEventListener('mute', reportInterruption)
      window.clearInterval(interval)
    }
  }, [examStarted, examFinished])

  // 3. Timer Countdown
  useEffect(() => {
    if (!examStarted || examFinished) return

    const interval = setInterval(() => {
      const remaining = deadlinePerf.current === null
        ? Math.max(0, timeLeft - 1)
        : Math.max(0, Math.ceil((deadlinePerf.current - performance.now()) / 1000))
      setTimeLeft(remaining)
      if (remaining === 0) void autoSubmitExam('Time expired.', false)
    }, 250)

    return () => clearInterval(interval)
  }, [examStarted, examFinished, timeLeft])

  const startExam = async () => {
    const cameraReady = await startWebcamAndRecorder()
    if (!cameraReady) return

    try {
      const accessCode = window.sessionStorage.getItem(`cbt-access-code:${assessmentId}`) || undefined
      const session = await startCbtSession(assessmentId, accessCode)
      setActiveSessionStartedAt(session.startedAt)
      const elapsed = Math.max(0, Math.floor((Date.parse(session.serverNow) - Date.parse(session.startedAt)) / 1000))
      const remaining = Math.max(0, durationSeconds - elapsed)
      setTimeLeft(remaining)
      deadlinePerf.current = performance.now() + remaining * 1000
    } catch (error) {
      if (mediaRecorderRef.current?.state === 'recording') mediaRecorderRef.current.stop()
      streamRef.current?.getTracks().forEach((track) => track.stop())
      mediaRecorderRef.current = null
      streamRef.current = null
      const { toast } = await import('sonner')
      toast.error(error instanceof Error ? error.message : 'Could not start the CBT session.')
      return
    }
    setExamStarted(true)
    logProctorEvent('SESSION_START', 'Exam started. Active camera recording initialized.')
  }

  const handleSelectOption = (qId: string, option: string) => {
    const question = questions.find((item) => item.id === qId)
    setSelectedAnswers((previous) => {
      if (question?.questionType === 'MCQ_MULTIPLE') {
        const current = Array.isArray(previous[qId]) ? previous[qId] as string[] : []
        return { ...previous, [qId]: current.includes(option) ? current.filter((item) => item !== option) : [...current, option] }
      }
      return { ...previous, [qId]: option }
    })
  }

  const toggleFlag = (questionId: string) => {
    setFlaggedQuestions((current) => ({ ...current, [questionId]: !current[questionId] }))
  }

  useEffect(() => {
    if (!examStarted || examFinished || questionGridOpen || showCalculator || showRoughWork || showSubmitDialog) return
    const handleExamKeys = (event: KeyboardEvent) => {
      const target = event.target
      if (target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return
      if (/^[a-e]$/i.test(event.key)) {
        const option = questions[currentQuestionIdx]?.options[event.key.toLowerCase().charCodeAt(0) - 97]
        if (option) {
          event.preventDefault()
          handleSelectOption(questions[currentQuestionIdx].id, option)
        }
      } else if (event.key === 'ArrowRight' || event.key.toLowerCase() === 'n') {
        event.preventDefault()
        setCurrentQuestion((index) => Math.min(index + 1, questions.length - 1))
      } else if (event.key === 'ArrowLeft' || event.key.toLowerCase() === 'p') {
        event.preventDefault()
        setCurrentQuestion((index) => Math.max(index - 1, 0))
      } else if (event.key.toLowerCase() === 'f') {
        event.preventDefault()
        const current = questions[currentQuestionIdx]
        if (current) toggleFlag(current.id)
      }
    }
    window.addEventListener('keydown', handleExamKeys)
    return () => window.removeEventListener('keydown', handleExamKeys)
  }, [examStarted, examFinished, questionGridOpen, showCalculator, showRoughWork, showSubmitDialog, questions, currentQuestionIdx])

  const pressCalculatorKey = (key: string) => {
    if (key === 'C') {
      setCalculatorDisplay('0')
      setCalculatorStoredValue(null)
      setCalculatorOperator(null)
      setCalculatorStartNewValue(false)
      return
    }
    if (['+', '−', '×', '÷'].includes(key)) {
      setCalculatorStoredValue(Number(calculatorDisplay))
      setCalculatorOperator(key)
      setCalculatorStartNewValue(true)
      return
    }
    if (key === '=') {
      if (calculatorStoredValue === null || !calculatorOperator) return
      const right = Number(calculatorDisplay)
      const result = calculatorOperator === '+' ? calculatorStoredValue + right
        : calculatorOperator === '−' ? calculatorStoredValue - right
          : calculatorOperator === '×' ? calculatorStoredValue * right
            : right === 0 ? Number.NaN : calculatorStoredValue / right
      setCalculatorDisplay(Number.isFinite(result) ? String(Number(result.toFixed(8))) : 'Error')
      setCalculatorStoredValue(null)
      setCalculatorOperator(null)
      setCalculatorStartNewValue(true)
      return
    }
    setCalculatorDisplay((current) => {
      if (calculatorStartNewValue) return key === '.' ? '0.' : key
      if (key === '.' && current.includes('.')) return current
      return current === '0' && key !== '.' ? key : `${current}${key}`
    })
    setCalculatorStartNewValue(false)
  }

  const answerCount = questions.filter((question) => {
    const answer = selectedAnswers[question.id]
    return typeof answer === 'string' ? answer.trim().length > 0 : Boolean(answer?.length)
  }).length
  const flaggedCount = Object.values(flaggedQuestions).filter(Boolean).length

  const compileVideoBlobAndSave = async () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop())
    }

    // Convert recorded blobs to storable base64 WebM format
    return new Promise<string>((resolve) => {
      if (recordedChunksRef.current.length === 0) {
        resolve('')
        return
      }

      const videoBlob = new Blob(recordedChunksRef.current, { type: 'video/webm' })
      if (videoBlob.size > 1_000_000) {
        resolve('')
        return
      }
      const reader = new FileReader()
      reader.onloadend = () => {
        resolve(reader.result as string)
      }
      reader.readAsDataURL(videoBlob)
    })
  }

  const autoSubmitExam = async (reason = 'Proctoring violation detected.', failedProctoring = true) => {
    if (examFinished || submissionInFlight.current) return
    submissionInFlight.current = true
    setActiveWarning(null)
    try {
      const base64Vid = await compileVideoBlobAndSave()
      const result = await saveProctoredAssessmentResult({
        assessmentId,
        studentId,
        answers: Object.entries(selectedAnswers).map(([questionId, answer]) => ({ questionId, answer })),
        timeSpent: durationSeconds - timeLeft,
        status: failedProctoring ? 'failed_proctoring' : 'completed',
        assessmentVideo: base64Vid,
        warningCount: warningCount + 1,
        proctorLogs: [...proctorLogs, { timestamp: new Date().toLocaleTimeString(), type: 'AUTO_SUBMIT', message: `Exam auto-submitted: ${reason}` }],
      })
      setReview(Object.fromEntries(result.review.map((item) => [item.questionId, item])))
      if (failedProctoring) setWarningCount((count) => Math.min(count + 1, 100))
      setExamFinished(true)
      window.localStorage.removeItem(`${draftKey}:${studentId}`)
      toast.error(failedProctoring ? `Exam auto-submitted: ${reason}` : 'Time is up. Your assessment was submitted.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The assessment could not be submitted. Please try again.')
    } finally {
      submissionInFlight.current = false
    }
  }

  const manualSubmitExam = async () => {
    if (submissionInFlight.current) return
    setShowSubmitDialog(false)
    submissionInFlight.current = true
    try {
      const base64Vid = await compileVideoBlobAndSave()
      const result = await saveProctoredAssessmentResult({
        assessmentId,
        studentId,
        answers: Object.entries(selectedAnswers).map(([questionId, answer]) => ({ questionId, answer })),
        timeSpent: durationSeconds - timeLeft,
        status: 'completed',
        assessmentVideo: base64Vid,
        warningCount,
        proctorLogs: [...proctorLogs, { timestamp: new Date().toLocaleTimeString(), type: 'MANUAL_SUBMIT', message: 'Exam manually submitted.' }],
      })
      setReview(Object.fromEntries(result.review.map((item) => [item.questionId, item])))
      setExamFinished(true)
      window.localStorage.removeItem(`${draftKey}:${studentId}`)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'The assessment could not be submitted. Please try again.')
    } finally {
      submissionInFlight.current = false
    }
  }

  const formatTime = (secs: number) => {
    const hours = Math.floor(secs / 3600)
    const mins = Math.floor((secs % 3600) / 60)
    const s = secs % 60
    return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }

  return (
    <DashboardLayout role="student" immersive>
      <div
        className="flex h-dvh min-h-0 w-full select-none flex-col overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100"
        onContextMenu={(event) => event.preventDefault()}
        onCopy={(event) => event.preventDefault()}
      >
        {/* Strict Real-time Warning Overlay Modal */}
        {activeWarning && (
          <div className="fixed inset-0 bg-slate-950/90 z-50 flex items-center justify-center p-6 animate-in fade-in duration-300">
            <Card className="border-4 border-red-500 bg-white shadow-2xl p-8 max-w-md w-full text-center space-y-6 rounded-[2.5rem] relative overflow-hidden">
              <div className="absolute top-0 left-0 h-3 bg-red-500 w-full" />
              <div className="mx-auto bg-red-100 p-6 rounded-full w-fit">
                <AlertOctagon className="w-16 h-16 text-red-600 animate-bounce" />
              </div>
              <div className="space-y-2">
                <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
                  {activeWarning.type === 'CAMERA_INTERRUPTED' ? 'Required camera interrupted' : 'Assessment focus changed'}
                </h2>
                <p className="text-slate-500 font-semibold tracking-wide text-xs">Proctoring warning recorded</p>
                <p className="text-red-600 font-black text-lg bg-red-50 py-3 px-4 rounded-xl border border-red-100 mt-4 leading-normal">
                  {activeWarning.message}
                </p>
              </div>
              <p className="text-xs text-slate-500 font-medium max-w-xs mx-auto leading-relaxed">
                {activeWarning.type === 'CAMERA_INTERRUPTED' ? 'The assessment is being submitted because camera recording is required.' : 'Keep the assessment tab in focus.'} Warning count: <span className="font-black text-red-600">{warningCount} / 3</span>.
              </p>
              <Button
                onClick={() => setActiveWarning(null)}
                disabled={warningCount >= 3 || activeWarning.type === 'CAMERA_INTERRUPTED'}
                className="w-full bg-slate-900 hover:bg-slate-800 text-white h-14 rounded-2xl font-black text-sm uppercase tracking-wider shadow-xl shadow-slate-200"
              >
                Return to assessment
              </Button>
            </Card>
          </div>
        )}

        {loading ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center space-y-4 px-5 text-center">
            {/* Dynamic, responsive SVG loader custom built for EL LEARN App */}
            <svg className="w-16 h-16 animate-spin text-orange-600" viewBox="0 0 50 50">
              <circle className="opacity-25" cx="25" cy="25" r="20" stroke="currentColor" strokeWidth="4" fill="none" />
              <path className="opacity-75" fill="currentColor" d="M4 25a21 21 0 0 1 21-21v4a17 17 0 0 0-17 17z" />
            </svg>
            <p className="text-sm font-black text-slate-500 uppercase tracking-widest animate-pulse">Connecting to database & preparing assessment questions...</p>
          </div>
        ) : loadError ? (
          <Card role="alert" className="m-auto max-w-xl border border-red-200 bg-white p-8 text-center shadow-lg">
            <AlertCircle className="mx-auto mb-4 size-10 text-red-600" aria-hidden="true" />
            <h1 className="text-xl font-bold text-slate-900">Assessment unavailable</h1>
            <p className="mt-2 text-sm text-slate-600">{loadError}</p>
            <Button onClick={() => router.back()} className="mt-6">Return to assessments</Button>
          </Card>
        ) : !examStarted ? (
          <Card className="relative m-auto w-[min(46rem,calc(100vw-2rem))] border-none bg-white p-6 text-center shadow-2xl shadow-slate-200 sm:p-10">
            <div className="h-2 bg-orange-600 w-full absolute top-0 left-0" />
            <div className="mx-auto bg-orange-50 p-6 rounded-full w-fit mb-6">
              <ShieldAlert className="w-16 h-16 text-orange-600" />
            </div>
            <h1 className="text-4xl font-black text-slate-900 tracking-tight">{assessmentTitle}</h1>
            <p className="mt-2 text-xs font-bold uppercase tracking-widest text-slate-500">Exam centre · {candidate.schoolName}{candidate.schoolLocation ? ` · ${candidate.schoolLocation}` : ''}</p>

            <div className="mx-auto mt-6 flex max-w-xl items-center gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-left">
              <img src={candidate.profileImage || '/placeholder-user.jpg'} alt={`${candidate.name || 'Student'} profile`} onError={(event) => { event.currentTarget.src = '/placeholder-user.jpg' }} className="size-14 shrink-0 rounded-xl object-cover" />
              <div className="min-w-0">
                <p className="truncate font-bold text-slate-900">{candidate.name || 'Student'}</p>
                <p className="mt-0.5 text-sm text-slate-600">{candidate.className} · {candidate.subject} · {formatTime(durationSeconds)}</p>
                <p className="mt-0.5 truncate text-xs font-semibold text-slate-500">{candidate.schoolName}{candidate.schoolLocation ? `, ${candidate.schoolLocation}` : ''}</p>
              </div>
            </div>

            <div className="mx-auto my-6 max-w-xl space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-5 text-left">
              <h3 className="text-base font-bold text-slate-800">Before you begin</h3>
              <ul className="space-y-2 text-sm leading-6 text-slate-600">
                <li className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 size-4 shrink-0 text-orange-600" />
                  <span>Your answers are saved on this device as you work. Leaving this tab may be recorded as a proctoring warning.</span>
                </li>
                <li className="flex items-start gap-2">
                  <Camera className="mt-0.5 size-4 shrink-0 text-orange-600" />
                  <span>Camera permission and an active recording are required before the assessment can start. Keep your camera enabled and the assessment tab in focus throughout the exam.</span>
                </li>
              </ul>
            </div>

            <Button onClick={startExam} className="h-14 rounded-xl bg-orange-600 px-8 text-base font-bold text-white shadow-lg shadow-orange-900/10 hover:bg-orange-700">
              <Play className="mr-2 size-4" /> {activeSessionStartedAt ? 'Resume assessment' : 'Start assessment'}
            </Button>
          </Card>
        ) : examFinished ? (
          <div className="space-y-8 animate-in fade-in duration-300">
            <Card className="border-none shadow-2xl shadow-slate-200 rounded-[2.5rem] bg-white overflow-hidden text-center p-10 relative">
              <div className="h-2 bg-emerald-600 w-full absolute top-0 left-0" />
              <div className="mx-auto bg-emerald-50 p-5 rounded-full w-fit mb-4">
                <CheckCircle2 className="w-14 h-14 text-emerald-600" />
              </div>
              <h1 className="text-3xl font-black text-slate-900 tracking-tight">CBT Submitted Successfully</h1>
              <p className="text-slate-500 font-bold mt-2 leading-relaxed text-sm">
                Your answers and result have been recorded. See below for your review.
              </p>
              <div className="mt-4 text-xs text-slate-400 font-bold uppercase tracking-widest">Logged Warnings: {warningCount}</div>
            </Card>

            <Card className="border-none shadow-2xl shadow-slate-200 rounded-[2.5rem] bg-white p-8">
              <CardHeader className="px-0 pb-6 border-b border-slate-100 mb-6">
                <CardTitle className="text-xl font-black text-slate-900">Performance Review & Correct Answers</CardTitle>
                <CardDescription className="text-slate-500 font-medium text-xs mt-1">Review your selections against the correct answer keys below.</CardDescription>
              </CardHeader>
              <div className="space-y-8">
                {questions.map((q, idx) => {
                  const selected = selectedAnswers[q.id]
                  const questionReview = review[q.id]
                  const correct = questionReview?.correctAnswer || ''
                  const correctOptions = correct.split(',').map((value: string) => value.trim())
                  const isCorrect = questionReview?.isCorrect === true

                  return (
                    <div key={q.id} className="p-6 rounded-2xl bg-slate-50/50 border border-slate-100 space-y-4">
                      <div className="flex items-start justify-between gap-4">
                        <div>
                          <p className="text-xs font-black text-slate-400 uppercase tracking-widest">Question {idx + 1}</p>
                          <p className="text-lg font-bold text-slate-800 mt-1">{q.text}</p>
                        </div>
                        <span className={`inline-block border-none font-black text-[10px] tracking-wider uppercase px-2.5 py-1 rounded-full ${isCorrect ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
                          {isCorrect ? 'Correct' : 'Incorrect'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {q.options.map((opt: string) => {
                          const isSelectedOpt = Array.isArray(selected) ? selected.includes(opt) : selected === opt
                          const isCorrectOpt = correctOptions.includes(opt)

                          let borderStyle = 'border-slate-200 bg-white text-slate-700'
                          if (isCorrectOpt) {
                            borderStyle = 'border-emerald-500 bg-emerald-50 text-emerald-950 font-black'
                          } else if (isSelectedOpt) {
                            borderStyle = 'border-rose-500 bg-rose-50 text-rose-950 font-black'
                          }

                          return (
                            <div key={opt} className={`p-4 rounded-xl border-2 text-xs flex justify-between items-center ${borderStyle}`}>
                              <span>{opt}</span>
                              {isCorrectOpt && <span className="text-[10px] font-black uppercase text-emerald-800 tracking-wider">Correct Answer</span>}
                              {isSelectedOpt && !isCorrectOpt && <span className="text-[10px] font-black uppercase text-rose-800 tracking-wider">Your Selection</span>}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>
              <div className="mt-8 flex justify-center">
                <Button onClick={() => router.push('/dashboard/student/assessments/weekend')} className="bg-slate-900 hover:bg-slate-800 text-white h-14 px-8 rounded-2xl font-black text-sm uppercase tracking-wider">
                  Back to Assessments
                </Button>
              </div>
            </Card>
          </div>
        ) : (
          <div className="flex h-full min-h-0 flex-col">
            <header className="relative z-20 flex min-h-16 shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-slate-200 bg-white px-3 py-2 shadow-sm sm:px-5 lg:h-[4.5rem] lg:flex-nowrap lg:px-6">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <img src={candidate.profileImage || '/placeholder-user.jpg'} alt="" onError={(event) => { event.currentTarget.src = '/placeholder-user.jpg' }} className="size-9 shrink-0 rounded-lg object-cover" />
                <div className="min-w-0">
                  <h1 className="truncate text-sm font-bold text-slate-900 sm:text-base">{candidate.subject} — {assessmentTitle}</h1>
                  <p className="truncate text-xs text-slate-500">{candidate.name} · {candidate.className} · {answerCount} of {questions.length} answered</p>
                </div>
              </div>
              <div className={`order-3 flex w-full items-center justify-center gap-2 rounded-xl border px-4 py-2 text-lg font-black tabular-nums sm:order-none sm:w-auto ${timeLeft <= 300 ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-slate-200 bg-slate-50 text-slate-900'}`} aria-live="off">
                <Clock className={`size-4 ${timeLeft <= 300 ? 'text-rose-600' : 'text-slate-500'}`} aria-hidden="true" /> {formatTime(timeLeft)}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button type="button" onClick={() => setQuestionGridOpen(true)} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 md:hidden">
                  <Grid2X2 className="size-4" aria-hidden="true" /> Grid {answerCount}/{questions.length}
                </button>
                <button type="button" onClick={() => setShowRoughWork(true)} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 sm:px-3">
                  <span className="sm:hidden">Notes</span><span className="hidden sm:inline">Rough work</span>
                </button>
                <button type="button" onClick={() => setShowCalculator((visible) => !visible)} aria-label="Open calculator" aria-expanded={showCalculator} className="grid size-10 place-items-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600">
                  <Calculator className="size-4" aria-hidden="true" />
                </button>
                <Button onClick={() => setShowSubmitDialog(true)} className="h-10 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white hover:bg-blue-800">Submit exam</Button>
              </div>
            </header>

            <div className="flex min-h-0 flex-1">
              <section className="relative flex min-h-0 min-w-0 flex-1 flex-col md:w-[72%]">
                <div className="flex min-h-12 shrink-0 items-center gap-3 border-b border-slate-200 bg-slate-100/70 px-4 sm:px-6">
                  <span className="truncate text-xs text-slate-700"><strong className="font-bold">Exam centre:</strong> {candidate.schoolName}{candidate.schoolLocation ? ` · ${candidate.schoolLocation}` : ''}</span>
                  <span className="ml-auto shrink-0 rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-slate-600">{warningCount} / 3 warnings</span>
                  <span className="hidden shrink-0 text-[11px] font-semibold text-emerald-700 sm:inline">Saved on this device</span>
                </div>

                <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-8 sm:py-7 lg:px-12">
                  {questions[currentQuestionIdx] && (() => {
                    const question = questions[currentQuestionIdx]
                    const selected = selectedAnswers[question.id]
                    return (
                      <article className="mx-auto max-w-4xl pb-5">
                        <div className="mb-5 flex items-center justify-between gap-3">
                          <p className="text-xs font-bold text-slate-500">Question {currentQuestionIdx + 1} of {questions.length}</p>
                          <button type="button" onClick={() => toggleFlag(question.id)} aria-pressed={Boolean(flaggedQuestions[question.id])} className={`inline-flex min-h-10 items-center gap-2 rounded-xl border px-3 text-xs font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${flaggedQuestions[question.id] ? 'border-amber-300 bg-amber-100 text-amber-900' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>
                            <Flag className="size-4" aria-hidden="true" /> {flaggedQuestions[question.id] ? 'Flagged' : 'Flag for review'}
                          </button>
                        </div>
                        <h2 className="whitespace-pre-wrap text-lg font-semibold leading-[1.6] text-slate-900 sm:text-xl">{question.text}</h2>
                        {question.imageUrl && <img src={question.imageUrl} alt="Question diagram" className="mt-5 max-h-80 max-w-full rounded-xl border border-slate-200 bg-white object-contain" />}
                        <div className="mt-6 space-y-3" role={question.questionType === 'MCQ_MULTIPLE' ? 'group' : 'radiogroup'} aria-label="Answer choices">
                          {question.options.map((option, index) => {
                            const isSelected = Array.isArray(selected) ? selected.includes(option) : selected === option
                            return (
                              <button key={`${question.id}-${index}`} type="button" onClick={() => handleSelectOption(question.id, option)} aria-pressed={isSelected} className={`flex min-h-[4.25rem] w-full items-center gap-4 rounded-2xl border-2 px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 ${isSelected ? 'border-blue-600 bg-blue-50 text-slate-950 shadow-sm' : 'border-slate-200 bg-white text-slate-800 hover:border-blue-300 hover:bg-blue-50/40'}`}>
                                <span className={`grid size-9 shrink-0 place-items-center rounded-xl text-sm font-bold ${isSelected ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-600'}`}>{String.fromCharCode(65 + index)}</span>
                                <span className="whitespace-pre-wrap text-sm leading-6 sm:text-base">{option}</span>
                              </button>
                            )
                          })}
                          {question.options.length === 0 && (
                            <textarea value={typeof selected === 'string' ? selected : ''} onChange={(event) => setSelectedAnswers((answers) => ({ ...answers, [question.id]: event.target.value }))} rows={4} maxLength={4000} placeholder="Write your answer here" className="min-h-28 w-full rounded-xl border border-slate-300 bg-white p-4 text-sm leading-6 text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20" />
                          )}
                        </div>
                      </article>
                    )
                  })()}
                </div>

                <footer className="z-10 flex shrink-0 items-center justify-between gap-2 border-t border-slate-200 bg-white px-3 py-2 pb-[calc(.5rem+env(safe-area-inset-bottom))] sm:px-5 md:pb-2">
                  <Button variant="outline" disabled={currentQuestionIdx === 0} onClick={() => setCurrentQuestion((index) => Math.max(0, index - 1))} className="h-11 rounded-xl px-3 sm:px-5"><ChevronLeft className="mr-1 size-4" /> Previous</Button>
                  <Button variant="ghost" aria-label="Clear selection" disabled={!questions[currentQuestionIdx] || !selectedAnswers[questions[currentQuestionIdx]?.id]} onClick={() => { const current = questions[currentQuestionIdx]; if (current) setSelectedAnswers((answers) => { const next = { ...answers }; delete next[current.id]; return next }) }} className="inline-flex h-11 rounded-xl px-2 text-slate-600 sm:px-4"><Eraser className="size-4 sm:mr-2" /><span className="hidden sm:inline">Clear selection</span></Button>
                  {currentQuestionIdx < questions.length - 1 ? (
                    <Button onClick={() => setCurrentQuestion((index) => Math.min(questions.length - 1, index + 1))} className="h-11 rounded-xl bg-blue-700 px-4 font-semibold text-white hover:bg-blue-800 sm:px-6">Next <ChevronRight className="ml-1 size-4" /></Button>
                  ) : (
                    <Button onClick={() => setShowSubmitDialog(true)} className="h-11 rounded-xl bg-blue-700 px-4 font-semibold text-white hover:bg-blue-800 sm:px-6">Review and submit</Button>
                  )}
                </footer>
              </section>

              <aside className="hidden min-h-0 w-[28%] max-w-[22rem] shrink-0 flex-col border-l border-slate-200 bg-white md:flex">
                <div className="shrink-0 border-b border-slate-200 p-4">
                  <h2 className="text-sm font-bold text-slate-900">Question palette</h2>
                  <div className="mt-3 grid grid-cols-2 gap-x-2 gap-y-2 text-[10px] text-slate-600">
                    <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-full bg-emerald-500" /> Answered</span>
                    <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-full bg-amber-400" /> Flagged</span>
                    <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-full border border-slate-300 bg-slate-100" /> Unanswered</span>
                    <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-full bg-blue-600" /> Current</span>
                  </div>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto p-4">
                  <div className="grid grid-cols-5 gap-2">
                    {questions.map((question, index) => {
                      const answer = selectedAnswers[question.id]
                      const answered = typeof answer === 'string' ? Boolean(answer.trim()) : Boolean(answer?.length)
                      const flagged = Boolean(flaggedQuestions[question.id])
                      return <button key={question.id} type="button" onClick={() => setCurrentQuestion(index)} aria-label={`Question ${index + 1}${answered ? ', answered' : ', unanswered'}${flagged ? ', flagged' : ''}`} aria-current={index === currentQuestionIdx ? 'step' : undefined} className={`aspect-square rounded-xl border text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${index === currentQuestionIdx ? 'border-2 border-blue-600 bg-blue-50 text-blue-800' : flagged ? 'border-amber-300 bg-amber-100 text-amber-900' : answered ? 'border-emerald-300 bg-emerald-100 text-emerald-900' : 'border-slate-200 bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{index + 1}</button>
                    })}
                  </div>
                  <div className="mt-5 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-600">
                    <p><strong className="text-slate-900">{answerCount}</strong> answered · <strong className="text-slate-900">{questions.length - answerCount}</strong> unanswered</p>
                    <p><strong className="text-slate-900">{flaggedCount}</strong> flagged for review</p>
                  </div>
                  {examStarted && (
                    <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-slate-950 text-white">
                      <video ref={videoRef} autoPlay playsInline muted className="aspect-video w-full bg-black object-cover" />
                      <div className="flex items-center gap-2 px-3 py-2 text-[11px] font-semibold text-slate-300"><Camera className="size-3.5 text-emerald-400" /> Camera preview</div>
                    </div>
                  )}
                </div>
              </aside>
            </div>

            {questionGridOpen && (
              <div className="fixed inset-0 z-[100] flex items-end bg-slate-950/50 p-0 md:hidden" onClick={() => setQuestionGridOpen(false)}>
                <section role="dialog" aria-modal="true" aria-labelledby="mobile-question-grid-title" onClick={(event) => event.stopPropagation()} className="max-h-[82dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-2xl">
                  <div className="flex items-center justify-between"><div><h2 id="mobile-question-grid-title" className="font-bold text-slate-900">Question grid</h2><p className="text-xs text-slate-500">{answerCount} of {questions.length} answered</p></div><button type="button" onClick={() => setQuestionGridOpen(false)} aria-label="Close question grid" className="grid size-10 place-items-center rounded-xl hover:bg-slate-100"><X className="size-5" /></button></div>
                  <div className="mt-4 grid grid-cols-5 gap-2">
                    {questions.map((question, index) => {
                      const answer = selectedAnswers[question.id]
                      const answered = typeof answer === 'string' ? Boolean(answer.trim()) : Boolean(answer?.length)
                      return <button key={question.id} type="button" onClick={() => { setCurrentQuestion(index); setQuestionGridOpen(false) }} className={`aspect-square rounded-xl border text-sm font-bold ${index === currentQuestionIdx ? 'border-2 border-blue-600 bg-blue-50 text-blue-800' : flaggedQuestions[question.id] ? 'border-amber-300 bg-amber-100 text-amber-900' : answered ? 'border-emerald-300 bg-emerald-100 text-emerald-900' : 'border-slate-200 bg-slate-100 text-slate-600'}`}>{index + 1}</button>
                    })}
                  </div>
                </section>
              </div>
            )}

            {showCalculator && (
              <section role="dialog" aria-label="On-screen calculator" className="fixed bottom-20 right-3 z-[110] w-64 rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl sm:bottom-5 sm:right-5">
                <div className="mb-2 flex items-center justify-between"><h2 className="text-sm font-bold">Calculator</h2><button type="button" onClick={() => setShowCalculator(false)} aria-label="Close calculator" className="grid size-8 place-items-center rounded-lg hover:bg-slate-100"><X className="size-4" /></button></div>
                <output className="mb-2 block overflow-hidden rounded-lg bg-slate-100 px-3 py-2 text-right font-mono text-lg text-slate-900">{calculatorDisplay}</output>
                <div className="grid grid-cols-4 gap-1.5">
                  {['7', '8', '9', '÷', '4', '5', '6', '×', '1', '2', '3', '−', 'C', '0', '.', '+', '='].map((key) => <button key={key} type="button" onClick={() => pressCalculatorKey(key)} className={`min-h-10 rounded-lg text-sm font-semibold ${['+', '−', '×', '÷', '='].includes(key) ? 'bg-blue-700 text-white hover:bg-blue-800' : key === 'C' ? 'bg-rose-50 text-rose-700 hover:bg-rose-100' : 'bg-slate-100 text-slate-800 hover:bg-slate-200'}`}>{key}</button>)}
                </div>
              </section>
            )}

            {showRoughWork && (
              <div className="fixed inset-0 z-[120] grid place-items-center bg-slate-950/50 p-4" onClick={() => setShowRoughWork(false)}>
                <section role="dialog" aria-modal="true" aria-labelledby="rough-work-title" onClick={(event) => event.stopPropagation()} className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl">
                  <div className="mb-3 flex items-center justify-between"><h2 id="rough-work-title" className="font-bold text-slate-900">Rough work</h2><button type="button" onClick={() => setShowRoughWork(false)} aria-label="Close rough work" className="grid size-9 place-items-center rounded-lg hover:bg-slate-100"><X className="size-4" /></button></div>
                  <p className="mb-3 text-xs text-slate-500">Notes stay on this device and are not submitted with your answers.</p>
                  <textarea value={roughWork} onChange={(event) => setRoughWork(event.target.value)} maxLength={12000} rows={12} autoFocus className="w-full resize-y rounded-xl border border-slate-300 p-3 text-sm leading-6 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/20" placeholder="Write working notes here…" />
                </section>
              </div>
            )}

            {showSubmitDialog && (
              <div className="fixed inset-0 z-[130] grid place-items-center bg-slate-950/55 p-4" onClick={() => setShowSubmitDialog(false)}>
                <section role="dialog" aria-modal="true" aria-labelledby="submit-exam-title" onClick={(event) => event.stopPropagation()} className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
                  <h2 id="submit-exam-title" className="text-xl font-bold text-slate-900">Submit this assessment?</h2>
                  <p className="mt-2 text-sm leading-6 text-slate-600">You have <strong>{answerCount} answered</strong>, <strong>{questions.length - answerCount} unanswered</strong>, and <strong>{flaggedCount} flagged</strong> questions. Submit now?</p>
                  {questions.length - answerCount > 0 && <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs font-semibold text-amber-900">You can return to unanswered questions before submitting.</p>}
                  <div className="mt-5 flex justify-end gap-2"><Button variant="outline" onClick={() => setShowSubmitDialog(false)}>Keep working</Button><Button onClick={manualSubmitExam} className="bg-blue-700 text-white hover:bg-blue-800">Submit assessment</Button></div>
                </section>
              </div>
            )}
          </div>
        )}
      </div>
    </DashboardLayout>
  )
}
