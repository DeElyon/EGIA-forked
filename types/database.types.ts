/**
 * The public Supabase schema used by the application.
 *
 * This is a hand-maintained contract aligned with `lib/db/schema.ts` (Drizzle)
 * and the SQL migration files under `supabase/migrations/`. Run
 * `supabase gen types typescript` during a schema release to replace it with a
 * generated definition.
 */
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type UserRole =
  | "SUPER_ADMIN"
  | "SCHOOL_ADMIN"
  | "ADMIN"
  | "TEACHER"
  | "PARENT"
  | "STUDENT"
  | "PUPIL";
export type TermType = "FIRST" | "SECOND" | "THIRD";
export type AssessmentType = "CBT" | "ASSIGNMENT" | "TEST" | "EXAM";
export type PaymentStatus = "PENDING" | "SUCCESS" | "FAILED" | "REFUNDED";
export type PaymentMethod = "PAYSTACK" | "CASH" | "BANK_TRANSFER" | "POS" | "CHEQUE" | "OTHER" | "SCHOOL_ACCOUNT";
export type WalletType = "USER" | "SCHOOL";
export type WalletTransactionType =
  | "WALLET_FUNDING"
  | "WITHDRAWAL"
  | "PRIZE_WITHDRAWAL"
  | "FEE_PAYMENT"
  | "REGISTRATION_FEE"
  | "GIFT_CREDIT"
  | "PLATFORM_FEE";
export type WalletTransactionStatus =
  | "PENDING"
  | "SUCCESS"
  | "FAILED"
  | "REVERSED";

export interface PublicRow {
  id: string;
  createdAt?: string;
  updatedAt?: string;
  // Note: No broad [key: string] index signature here, so that specific
  // property types in extending interfaces are properly resolved.
}

type PublicTable = {
  Row: PublicRow;
  Insert: Partial<PublicRow> & { id?: string };
  Update: Partial<PublicRow>;
  Relationships: [];
};

// ===== CORE TABLES =====
export interface UserRow extends PublicRow {
  email: string;
  name?: string | null;
  image?: string | null;
  schoolId?: string | null;
  lastIdentityId?: string | null;
  lastIdentityAt?: string | null;
  gender?: string | null;
  adminLevel?: string | null;
  mustChangePassword?: boolean;
}

export interface UserRoleRow extends PublicRow {
  userid: string;
  role: UserRole;
}

export interface SchoolRow extends PublicRow {
  name: string;
  code: string;
  location: string;
  registeredClasses?: Json | null;
  allowParents?: boolean;
  adminName: string;
  adminPhone: string;
  adminEmail: string;
  bankName?: string | null;
  accountNumber?: string | null;
  accountName?: string | null;
  customPaymentLink?: string | null;
  paymentStatus?: string;
  paymentReference?: string | null;
  registrationPaidAt?: string | null;
  registrationDueDate?: string | null;
  salaryPaymentDate?: string | null;
  logoUrl?: string | null;
  logoPath?: string | null;
  logoUploadedAt?: string | null;
}

export interface StudentRow extends PublicRow {
  userid?: string | null;
  schoolId?: string | null;
  firstname: string;
  middlename?: string | null;
  lastname: string;
  phoneNumber?: string | null;
  dateOfBirth?: string | null;
  dateOfResumption?: string | null;
  gender?: string | null;
  class: string;
  arm?: string | null;
  department?: string | null;
  admissionNumber?: string | null;
  parentId?: string | null;
  termId?: string | null;
  sessionId?: string | null;
  profileImage?: string | null;
  facialVerificationVideo?: string | null;
  subjectsDone?: Json | null;
  isActive?: boolean;
  registrationPaid?: boolean;
  registrationReference?: string | null;
  lastRegistrationFeePaidAt?: string | null;
  registrationDueDate?: string | null;
  enrollmentType?: string | null;
  registrationStatus?: string;
}

export interface TeacherRow extends PublicRow {
  userid: string;
  schoolId?: string | null;
  department?: string | null;
  staffCode?: string | null;
  firstname: string;
  lastname: string;
  phoneNumber?: string | null;
  gender?: string | null;
  type?: string;
  isClassTeacher?: boolean;
  isPartTime?: boolean;
  assignedClassId?: string | null;
  daysPresent?: Json | null;
  handlingClasses?: Json | null;
  teachingSubjects?: Json | null;
  presentDays?: Json | null;
  resumptionTime?: string | null;
  resumptionDate?: string | null;
  bio?: string | null;
  applicationLetterUrl?: string | null;
  cvUrl?: string | null;
  qualification?: string | null;
  specialization?: string | null;
  profileImage?: string | null;
  facialVerificationVideo?: string | null;
  status?: string;
  isActive?: boolean;
}

export interface ParentRow extends PublicRow {
  userid: string;
  schoolId?: string | null;
  firstname: string;
  lastname: string;
  gender?: string | null;
  phoneNumber?: string | null;
  address?: string | null;
  profileImage?: string | null;
  facialVerificationVideo?: string | null;
  occupation?: string | null;
}

export interface AcademicSessionRow extends PublicRow {
  name: string;
  startDate: string;
  endDate: string;
  isCurrent?: boolean;
}

export interface TermRow extends PublicRow {
  sessionId: string;
  name: string;
  startDate: string;
  endDate: string;
  isCurrent?: boolean;
}

export interface ClassRow extends PublicRow {
  name: string;
  schoolId?: string | null;
  teacherId?: string | null;
}

export interface SubjectRow extends PublicRow {
  name: string;
  code?: string | null;
  isActive?: boolean;
  isCustom?: boolean;
  educationLevels?: string[] | null;
  departments?: string[] | null;
}

export interface AssessmentRow extends PublicRow {
  schoolId?: string | null;
  title: string;
  description?: string | null;
  subjectId: string;
  termId: string;
  createdBy: string;
  duration: number;
  type: AssessmentType;
  status?: string;
  accessCode?: string | null;
  targetClassId?: string | null;
  targetDepartment?: string | null;
  adminComment?: string | null;
  passingScore?: number;
  totalPoints?: number;
  scheduledDate?: string | null;
  scheduledTime?: string | null;
}

export interface AssessmentResultRow extends PublicRow {
  assessmentId: string;
  studentId: string;
  score: number;
  totalQuestions: number;
  correctAnswers: number;
  timeSpent: number;
  status: string;
  gradedBy?: string | null;
  assessmentVideo?: string | null;
  warningCount?: number;
}

export interface AttendanceRow extends PublicRow {
  studentId: string;
  classId: string;
  date: string;
  status: string;
  remarks?: string | null;
  recordedBy?: string | null;
}

export interface FeeStructureRow extends PublicRow {
  schoolId?: string | null;
  class: string;
  department?: string | null;
  feeType: string;
  amount: number;
  dueDate?: string | null;
  warningDate?: string | null;
  description?: string | null;
  isActive?: boolean;
}

export interface PaymentRow extends PublicRow {
  schoolId?: string | null;
  studentId: string;
  parentId?: string | null;
  termId?: string | null;
  amount: number;
  feeType: string;
  description?: string | null;
  paymentMethod: PaymentMethod;
  status: PaymentStatus;
  transactionReference?: string | null;
  paystackReference?: string | null;
  paymentDate?: string | null;
  paidAt?: string | null;
  reconciliationStatus?: string | null;
  reconciledBy?: string | null;
  reconciledAt?: string | null;
}

export interface PaymentInstallmentRow extends PublicRow {
  studentId: string;
  parentId: string;
  schoolId: string;
  termId: string;
  feeType: string;
  installmentNumber: number;
  amount: number;
  paidAmount?: number;
  status: string;
  paymentId?: string | null;
  paidAt?: string | null;
  dueDate?: string | null;
}

export interface PaymentReceiptUploadRow extends PublicRow {
  studentId: string;
  amount: string;
  feeType: string;
  receiptUrl: string;
  fileType: string;
  status: string;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  rejectionReason?: string | null;
}

export interface TransactionLedgerRow extends PublicRow {
  schoolId: string;
  studentId?: string | null;
  userId?: string | null;
  type: string;
  direction: string;
  amount: string;
  currency: string;
  reference: string;
  gateway: string;
  status: string;
  description?: string | null;
  confirmationMethod?: string | null;
  metadata?: Json | null;
}

export interface ConversationRow extends PublicRow {
  schoolId?: string | null;
  type: string;
  name?: string | null;
}

export interface ConversationParticipantRow extends PublicRow {
  conversationId: string;
  userId: string;
}

export interface MessageRow extends PublicRow {
  conversationId: string;
  senderId: string;
  schoolId?: string | null;
  content: string;
  attachments?: Json | null;
}

export interface NotificationRow extends PublicRow {
  userId: string;
  schoolId?: string | null;
  title: string;
  message: string;
  type: string;
  isRead?: boolean;
}

export interface SupportTicketRow extends PublicRow {
  userId: string;
  schoolId?: string | null;
  ticketNumber?: string | null;
  title: string;
  description: string;
  category?: string | null;
  status: string;
}

export interface SupportTicketReplyRow extends PublicRow {
  ticketId: string;
  userId: string;
  message: string;
}

export interface DisputeRow extends PublicRow {
  userId: string;
  schoolId?: string | null;
  title: string;
  description: string;
  category?: string | null;
  status: string;
  resolution?: string | null;
}

export interface DisputeMessageRow extends PublicRow {
  disputeId: string;
  senderId: string;
  message: string;
}

export interface ReportCardRow extends PublicRow {
  schoolId?: string | null;
  studentId: string;
  studentName: string;
  className: string;
  marks: Json;
  teacherRemarks?: string | null;
  status?: string;
  adminFeedback?: string | null;
  term?: string | null;
  session?: string | null;
  endorsedAt?: string | null;
}

export interface StudentGiftRow extends PublicRow {
  schoolId: string;
  studentId: string;
  title: string;
  reason?: string | null;
  amount: string;
  giftType: string;
  status: string;
  expiresAt?: string | null;
  redeemedAt?: string | null;
}

export interface WalletAccountRow extends PublicRow {
  accountType: WalletType;
  userId?: string | null;
  schoolId?: string | null;
  balance: string;
  heldBalance: string;
  currency: string;
}

export interface WalletTransactionRow extends PublicRow {
  reference: string;
  walletId: string;
  schoolId?: string | null;
  userId?: string | null;
  type: WalletTransactionType;
  status: WalletTransactionStatus;
  amount: string;
  platformFee?: string;
  payoutAmount?: string;
  counterpartyUserId?: string | null;
  beneficiaryStudentId?: string | null;
  metadata?: Json | null;
}

export interface WalletSecurityRow extends PublicRow {
  userId: string;
  pinHash?: string | null;
  pinAttempts?: number;
  pinLockedUntil?: string | null;
  isWalletLocked?: boolean;
  emailAlerts?: boolean;
}

export interface WalletBankAccountRow extends PublicRow {
  userId: string;
  bankCode: string;
  bankName: string;
  encryptedAccountNumber: string;
  accountNumberLast4: string;
  accountName: string;
  recipientCode: string | null;
  isActive?: boolean;
}

export interface TeacherWalletRow extends PublicRow {
  teacherId: string;
  balance: string;
  heldBalance: string;
  currency: string;
}

export interface TeacherRequestRow extends PublicRow {
  teacherId: string;
  type: string;
  amount?: string;
  status: string;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
}

export interface SchoolRegistrationApplicationRow extends PublicRow {
  schoolId: string;
  applicantEmail: string;
  applicantPhone: string;
  applicantName: string;
  applicantGender?: string | null;
  adminLevel?: string | null;
  schoolName: string;
  schoolAddress: string;
  registeredClasses?: Json | null;
  allowParents?: boolean;
  logoUrl?: string | null;
  logoPath?: string | null;
  proofOfAddressType?: string | null;
  proofOfAddressFileUrl?: string | null;
  proofOfAddressFilePath?: string | null;
  additionalDocuments?: Json | null;
  documentVerificationStatus?: string;
  paymentStatus?: string;
  paymentOtpSentAt?: string | null;
  paymentOtpVerifiedAt?: string | null;
  paymentReference?: string | null;
  approvalStatus?: string;
  approvalEmailSentAt?: string | null;
  rejectionReason?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
}

export interface SchoolPaymentConfigRow extends PublicRow {
  schoolId: string;
  usePaystack?: boolean;
  bankName?: string | null;
  accountNumber?: string | null;
  accountName?: string | null;
}

export interface InstitutionTransferRequestRow extends PublicRow {
  userId: string;
  role: string;
  oldSchoolId?: string | null;
  newSchoolId: string;
  wardStudentId?: string | null;
  status: string;
  approvedAt?: string | null;
  cleanupAfter?: string | null;
  cleanedAt?: string | null;
  reviewedBy?: string | null;
}

export interface OTPRecordRow extends PublicRow {
  email: string;
  purpose: string;
  codeHash: string;
  expiresAt: string;
  verifiedAt?: string | null;
  attempts?: number;
}

export interface PasswordResetGrantRow extends PublicRow {
  userId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt?: string | null;
}

export interface WalletResetGrantRow extends PublicRow {
  userId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt?: string | null;
}

export interface WalletLockTokenRow extends PublicRow {
  userId: string;
  tokenHash: string;
  expiresAt: string;
  usedAt?: string | null;
}

export interface SchoolCalendarEventRow extends PublicRow {
  schoolId: string;
  termId?: string | null;
  sessionId?: string | null;
  title: string;
  description?: string | null;
  category?: string | null;
  eventDate: string;
  startTime?: string | null;
  endTime?: string | null;
  location?: string | null;
  createdBy: string;
}

export interface TimetableRow extends PublicRow {
  schoolId?: string | null;
  classId?: string | null;
  className: string;
  dayOfWeek: string;
  periodNumber: number;
  startTime: string;
  endTime: string;
  subjectName: string;
  teacherName?: string | null;
  room?: string | null;
}

export interface StudyVideoRow extends PublicRow {
  title: string;
  description?: string | null;
  videoUrl: string;
  schoolId?: string | null;
  classId?: string | null;
  subjectId?: string | null;
  teacherId?: string | null;
  isActive?: boolean;
}

export interface LibraryBookRow extends PublicRow {
  title: string;
  author?: string | null;
  isbn?: string | null;
  category?: string | null;
  schoolId?: string | null;
  isAvailable?: boolean;
}

export interface BookBorrowingRow extends PublicRow {
  bookId: string;
  userId: string;
  borrowedAt: string;
  dueDate: string;
  returnedAt?: string | null;
  status: string;
}

export interface TeacherAttendanceRow extends PublicRow {
  schoolid: string;
  teacherid: string;
  work_date: string;
  clock_in_at?: string | null;
  clock_out_at?: string | null;
  status: string;
}

export interface LeaveTypeRow extends PublicRow {
  schoolid?: string | null;
  name: string;
  code: string;
  defaultDaysPerYear: number;
  isPaid: boolean;
  requiresAttachment: boolean;
  isActive: boolean;
}

export interface TeacherLeaveRequestRow extends PublicRow {
  schoolid: string;
  teacherid: string;
  leaveTypeId: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  reason: string;
  status: string;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
}

export interface TeacherLeaveBalanceRow extends PublicRow {
  schoolid: string;
  teacherid: string;
  leaveTypeId: string;
  academicYear: string;
  allocatedDays: number;
  usedDays: number;
  pendingDays: number;
  remainingDays: number;
}

export interface TeacherSalaryDeductionRow extends PublicRow {
  schoolid: string;
  teacherid: string;
  month: string;
  deductionType: string;
  amount: number;
  reason?: string | null;
  appliedBy?: string | null;
  appliedAt: string;
  reversed?: boolean;
  reversedBy?: string | null;
  reversedAt?: string | null;
}

export interface SchoolAttendanceConfigRow extends PublicRow {
  schoolid: string;
  workStartTime: string;
  workEndTime: string;
  lateThresholdMinutes: number;
  earlyExitThresholdMinutes: number;
  halfDayMinutes: number;
}

export interface SchoolAdminRoleRow extends PublicRow {
  schoolid: string;
  userid: string;
  level: string;
  department?: string | null;
  isActive?: boolean;
}

export interface NigerianBankRow extends PublicRow {
  name: string;
  code: string;
  isActive?: boolean;
}

export interface FaqArticleRow extends PublicRow {
  title: string;
  content: string;
  category?: string | null;
  schoolId?: string | null;
  isPublished?: boolean;
}

export interface SystemSettingRow extends PublicRow {
  key: string;
  value: Json;
  schoolId?: string | null;
  description?: string | null;
}

export interface AuditLogRow extends PublicRow {
  actorId?: string | null;
  action: string;
  targetType?: string | null;
  targetId?: string | null;
  metadata?: Json | null;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface DisciplinaryRecordRow extends PublicRow {
  studentId: string;
  reportedById: string;
  incidentDate: string;
  incidentType: string;
  description: string;
  status: string;
}

export interface SystemFeatureFlagRow extends PublicRow {
  name: string;
  enabled: boolean;
  schoolId?: string | null;
  description?: string | null;
}

export interface SystemIncidentRow extends PublicRow {
  service: string;
  severity: string;
  status: string;
  title: string;
  description?: string | null;
  resolvedAt?: string | null;
}

export interface JobRow extends PublicRow {
  type: string;
  status: string;
  payload?: Json | null;
  availableAt?: string | null;
  lockedAt?: string | null;
  runAt?: string | null;
  lockedUntil?: string | null;
  priority?: number;
  attempts?: number;
  maxAttempts?: number;
  lastError?: string | null;
}

export interface IdempotencyKeyRow extends PublicRow {
  key: string;
  operation: string;
  status: string;
  payload?: Json | null;
  result?: Json | null;
  expiresAt: string;
}

export interface OutboxEventRow extends PublicRow {
  aggregateType: string;
  aggregateId: string;
  type: string;
  payload?: Json | null;
  status: string;
  publishedAt?: string | null;
}

export interface SchoolResourceLimitRow extends PublicRow {
  schoolId: string;
  resourceType: string;
  limitValue: number;
  currentValue?: number;
}

export interface LearnAiPackageRow extends PublicRow {
  name: string;
  tokens: number;
  priceNgn: number;
  validDays: number;
  isActive?: boolean;
}

export interface LearnAiAccountRow extends PublicRow {
  userId: string;
  dailyRemaining?: number;
  paidRemaining?: number;
  resetAt?: string | null;
}

export interface LearnAiSchoolSettingsRow extends PublicRow {
  schoolId: string;
  instructions?: string | null;
}

export interface LearnAiPurchaseRow extends PublicRow {
  userId: string;
  schoolId?: string | null;
  packageId: string;
  tokens: number;
  amountKobo: number;
  reference: string;
  status: string;
}

export interface LearnAiTokenLotRow extends PublicRow {
  userId: string;
  totalTokens: number;
  remainingTokens: number;
  expiresAt: string;
}

export interface LearnAiUsageRow extends PublicRow {
  userId: string;
  schoolId?: string | null;
  role: string;
  tokensConsumed: number;
  allowed: boolean;
  usageId?: string | null;
}

export interface FeeReminderClaimRow extends PublicRow {
  studentId: string;
  schoolId: string;
  termId?: string | null;
  claimedAt: string;
}

export interface PlatformBillPurchaseRow extends PublicRow {
  userId: string;
  billType: string;
  amount: number;
  reference: string;
  status: string;
}

export interface CBTSessionRow extends PublicRow {
  assessmentId: string;
  studentId: string;
  accessCode: string;
  status: string;
  startedAt: string;
  endedAt?: string | null;
  warningCount?: number;
}

export interface CBTAttemptRow extends PublicRow {
  sessionId: string;
  studentId: string;
  answers?: Json | null;
  score?: number;
  completedAt?: string | null;
}

export interface OnlinePrepSubscriptionRow extends PublicRow {
  userId: string;
  plan: string;
  status: string;
  expiresAt: string;
}

export interface OnlinePrepQuestionRow extends PublicRow {
  subject: string;
  question: string;
  options: Json;
  correctAnswer: string;
  schoolId?: string | null;
}

export interface OnlinePrepLessonRow extends PublicRow {
  title: string;
  videoUrl: string;
  subject: string;
  classLevel: string;
  schoolId?: string | null;
}

export interface ClassCommentRow extends PublicRow {
  classId: string;
  authorId: string;
  content: string;
}

export interface StudentBadgeRow extends PublicRow {
  studentId: string;
  badgeType: string;
  title: string;
  description?: string | null;
  earnedAt: string;
}

export interface AssessmentScheduleRow extends PublicRow {
  assessmentId: string;
  title: string;
  scheduledDate: string;
  scheduledTime: string;
  schoolId?: string | null;
}

export interface PaymentWebhookEventRow extends PublicRow {
  reference: string;
  event: string;
  provider: string;
  status: string;
}

export interface LessonNoteRow extends PublicRow {
  title: string;
  content?: string | null;
  subjectId: string;
  classId: string;
  teacherId: string;
  schoolId?: string | null;
  isPublished?: boolean;
}

export interface InvitationRow extends PublicRow {
  email: string;
  role: string;
  schoolId?: string | null;
  token: string;
  status: string;
  expiresAt: string;
  acceptedAt?: string | null;
}

// ===== BACKWARD-COMPATIBLE ALIASES (non-Row suffix) =====
export type TeacherAttendance = TeacherAttendanceRow;
export type TeacherLeaveRequest = TeacherLeaveRequestRow;
export type TeacherLeaveBalance = TeacherLeaveBalanceRow;
export type LeaveType = LeaveTypeRow;
export type TeacherSalaryDeduction = TeacherSalaryDeductionRow;
export type SchoolAttendanceConfig = SchoolAttendanceConfigRow;

// ===== TABLE TYPE MAP =====

type Tables = {
  user: { Row: UserRow; Insert: Partial<UserRow> & { id?: string }; Update: Partial<UserRow>; Relationships: [] };
  user_role: { Row: UserRoleRow; Insert: Partial<UserRoleRow> & { id?: string }; Update: Partial<UserRoleRow>; Relationships: [] };
  school: { Row: SchoolRow; Insert: Partial<SchoolRow> & { id?: string }; Update: Partial<SchoolRow>; Relationships: [] };
  student: { Row: StudentRow; Insert: Partial<StudentRow> & { id?: string }; Update: Partial<StudentRow>; Relationships: [] };
  teacher: { Row: TeacherRow; Insert: Partial<TeacherRow> & { id?: string }; Update: Partial<TeacherRow>; Relationships: [] };
  parent: { Row: ParentRow; Insert: Partial<ParentRow> & { id?: string }; Update: Partial<ParentRow>; Relationships: [] };
  academic_session: { Row: AcademicSessionRow; Insert: Partial<AcademicSessionRow> & { id?: string }; Update: Partial<AcademicSessionRow>; Relationships: [] };
  term: { Row: TermRow; Insert: Partial<TermRow> & { id?: string }; Update: Partial<TermRow>; Relationships: [] };
  class: { Row: ClassRow; Insert: Partial<ClassRow> & { id?: string }; Update: Partial<ClassRow>; Relationships: [] };
  subject: { Row: SubjectRow; Insert: Partial<SubjectRow> & { id?: string }; Update: Partial<SubjectRow>; Relationships: [] };
  assessment: { Row: AssessmentRow; Insert: Partial<AssessmentRow> & { id?: string }; Update: Partial<AssessmentRow>; Relationships: [] };
  assessment_result: { Row: AssessmentResultRow; Insert: Partial<AssessmentResultRow> & { id?: string }; Update: Partial<AssessmentResultRow>; Relationships: [] };
  attendance: { Row: AttendanceRow; Insert: Partial<AttendanceRow> & { id?: string }; Update: Partial<AttendanceRow>; Relationships: [] };
  fee_structure: { Row: FeeStructureRow; Insert: Partial<FeeStructureRow> & { id?: string }; Update: Partial<FeeStructureRow>; Relationships: [] };
  payment: { Row: PaymentRow; Insert: Partial<PaymentRow> & { id?: string }; Update: Partial<PaymentRow>; Relationships: [] };
  payment_installment: { Row: PaymentInstallmentRow; Insert: Partial<PaymentInstallmentRow> & { id?: string }; Update: Partial<PaymentInstallmentRow>; Relationships: [] };
  payment_receipt_uploads: { Row: PaymentReceiptUploadRow; Insert: Partial<PaymentReceiptUploadRow> & { id?: string }; Update: Partial<PaymentReceiptUploadRow>; Relationships: [] };
  transaction_ledger: { Row: TransactionLedgerRow; Insert: Partial<TransactionLedgerRow> & { id?: string }; Update: Partial<TransactionLedgerRow>; Relationships: [] };
  conversation: { Row: ConversationRow; Insert: Partial<ConversationRow> & { id?: string }; Update: Partial<ConversationRow>; Relationships: [] };
  conversation_participant: { Row: ConversationParticipantRow; Insert: Partial<ConversationParticipantRow> & { id?: string }; Update: Partial<ConversationParticipantRow>; Relationships: [] };
  message: { Row: MessageRow; Insert: Partial<MessageRow> & { id?: string }; Update: Partial<MessageRow>; Relationships: [] };
  notification: { Row: NotificationRow; Insert: Partial<NotificationRow> & { id?: string }; Update: Partial<NotificationRow>; Relationships: [] };
  support_ticket: { Row: SupportTicketRow; Insert: Partial<SupportTicketRow> & { id?: string }; Update: Partial<SupportTicketRow>; Relationships: [] };
  support_ticket_replies: { Row: SupportTicketReplyRow; Insert: Partial<SupportTicketReplyRow> & { id?: string }; Update: Partial<SupportTicketReplyRow>; Relationships: [] };
  dispute: { Row: DisputeRow; Insert: Partial<DisputeRow> & { id?: string }; Update: Partial<DisputeRow>; Relationships: [] };
  dispute_message: { Row: DisputeMessageRow; Insert: Partial<DisputeMessageRow> & { id?: string }; Update: Partial<DisputeMessageRow>; Relationships: [] };
  report_card: { Row: ReportCardRow; Insert: Partial<ReportCardRow> & { id?: string }; Update: Partial<ReportCardRow>; Relationships: [] };
  student_gifts: { Row: StudentGiftRow; Insert: Partial<StudentGiftRow> & { id?: string }; Update: Partial<StudentGiftRow>; Relationships: [] };
  wallet_account: { Row: WalletAccountRow; Insert: Partial<WalletAccountRow> & { id?: string }; Update: Partial<WalletAccountRow>; Relationships: [] };
  wallet_transaction: { Row: WalletTransactionRow; Insert: Partial<WalletTransactionRow> & { id?: string }; Update: Partial<WalletTransactionRow>; Relationships: [] };
  wallet_security: { Row: WalletSecurityRow; Insert: Partial<WalletSecurityRow> & { id?: string }; Update: Partial<WalletSecurityRow>; Relationships: [] };
  wallet_bank_account: { Row: WalletBankAccountRow; Insert: Partial<WalletBankAccountRow> & { id?: string }; Update: Partial<WalletBankAccountRow>; Relationships: [] };
  teacher_wallet: { Row: TeacherWalletRow; Insert: Partial<TeacherWalletRow> & { id?: string }; Update: Partial<TeacherWalletRow>; Relationships: [] };
  teacher_request: { Row: TeacherRequestRow; Insert: Partial<TeacherRequestRow> & { id?: string }; Update: Partial<TeacherRequestRow>; Relationships: [] };
  school_registration_application: { Row: SchoolRegistrationApplicationRow; Insert: Partial<SchoolRegistrationApplicationRow> & { id?: string }; Update: Partial<SchoolRegistrationApplicationRow>; Relationships: [] };
  school_payment_config: { Row: SchoolPaymentConfigRow; Insert: Partial<SchoolPaymentConfigRow> & { id?: string }; Update: Partial<SchoolPaymentConfigRow>; Relationships: [] };
  institution_transfer_request: { Row: InstitutionTransferRequestRow; Insert: Partial<InstitutionTransferRequestRow> & { id?: string }; Update: Partial<InstitutionTransferRequestRow>; Relationships: [] };
  otp_records: { Row: OTPRecordRow; Insert: Partial<OTPRecordRow> & { id?: string }; Update: Partial<OTPRecordRow>; Relationships: [] };
  password_reset_grants: { Row: PasswordResetGrantRow; Insert: Partial<PasswordResetGrantRow> & { id?: string }; Update: Partial<PasswordResetGrantRow>; Relationships: [] };
  wallet_reset_grant: { Row: WalletResetGrantRow; Insert: Partial<WalletResetGrantRow> & { id?: string }; Update: Partial<WalletResetGrantRow>; Relationships: [] };
  wallet_lock_token: { Row: WalletLockTokenRow; Insert: Partial<WalletLockTokenRow> & { id?: string }; Update: Partial<WalletLockTokenRow>; Relationships: [] };
  school_calendar_event: { Row: SchoolCalendarEventRow; Insert: Partial<SchoolCalendarEventRow> & { id?: string }; Update: Partial<SchoolCalendarEventRow>; Relationships: [] };
  timetables: { Row: TimetableRow; Insert: Partial<TimetableRow> & { id?: string }; Update: Partial<TimetableRow>; Relationships: [] };
  study_video: { Row: StudyVideoRow; Insert: Partial<StudyVideoRow> & { id?: string }; Update: Partial<StudyVideoRow>; Relationships: [] };
  library_books: { Row: LibraryBookRow; Insert: Partial<LibraryBookRow> & { id?: string }; Update: Partial<LibraryBookRow>; Relationships: [] };
  book_borrowing: { Row: BookBorrowingRow; Insert: Partial<BookBorrowingRow> & { id?: string }; Update: Partial<BookBorrowingRow>; Relationships: [] };
  teacher_attendance: { Row: TeacherAttendanceRow; Insert: Partial<TeacherAttendanceRow> & { id?: string }; Update: Partial<TeacherAttendanceRow>; Relationships: [] };
  leave_types: { Row: LeaveTypeRow; Insert: Partial<LeaveTypeRow> & { id?: string }; Update: Partial<LeaveTypeRow>; Relationships: [] };
  teacher_leave_requests: { Row: TeacherLeaveRequestRow; Insert: Partial<TeacherLeaveRequestRow> & { id?: string }; Update: Partial<TeacherLeaveRequestRow>; Relationships: [] };
  teacher_leave_balance: { Row: TeacherLeaveBalanceRow; Insert: Partial<TeacherLeaveBalanceRow> & { id?: string }; Update: Partial<TeacherLeaveBalanceRow>; Relationships: [] };
  teacher_salary_deductions: { Row: TeacherSalaryDeductionRow; Insert: Partial<TeacherSalaryDeductionRow> & { id?: string }; Update: Partial<TeacherSalaryDeductionRow>; Relationships: [] };
  school_attendance_config: { Row: SchoolAttendanceConfigRow; Insert: Partial<SchoolAttendanceConfigRow> & { id?: string }; Update: Partial<SchoolAttendanceConfigRow>; Relationships: [] };
  school_admin_roles: { Row: SchoolAdminRoleRow; Insert: Partial<SchoolAdminRoleRow> & { id?: string }; Update: Partial<SchoolAdminRoleRow>; Relationships: [] };
  nigerian_banks: { Row: NigerianBankRow; Insert: Partial<NigerianBankRow> & { id?: string }; Update: Partial<NigerianBankRow>; Relationships: [] };
  faq_articles: { Row: FaqArticleRow; Insert: Partial<FaqArticleRow> & { id?: string }; Update: Partial<FaqArticleRow>; Relationships: [] };
  system_settings: { Row: SystemSettingRow; Insert: Partial<SystemSettingRow> & { id?: string }; Update: Partial<SystemSettingRow>; Relationships: [] };
  audit_log: { Row: AuditLogRow; Insert: Partial<AuditLogRow> & { id?: string }; Update: Partial<AuditLogRow>; Relationships: [] };
  disciplinary_records: { Row: DisciplinaryRecordRow; Insert: Partial<DisciplinaryRecordRow> & { id?: string }; Update: Partial<DisciplinaryRecordRow>; Relationships: [] };
  system_feature_flags: { Row: SystemFeatureFlagRow; Insert: Partial<SystemFeatureFlagRow> & { id?: string }; Update: Partial<SystemFeatureFlagRow>; Relationships: [] };
  system_incidents: { Row: SystemIncidentRow; Insert: Partial<SystemIncidentRow> & { id?: string }; Update: Partial<SystemIncidentRow>; Relationships: [] };
  jobs: { Row: JobRow; Insert: Partial<JobRow> & { id?: string }; Update: Partial<JobRow>; Relationships: [] };
  idempotency_keys: { Row: IdempotencyKeyRow; Insert: Partial<IdempotencyKeyRow> & { id?: string }; Update: Partial<IdempotencyKeyRow>; Relationships: [] };
  outbox_events: { Row: OutboxEventRow; Insert: Partial<OutboxEventRow> & { id?: string }; Update: Partial<OutboxEventRow>; Relationships: [] };
  school_resource_limits: { Row: SchoolResourceLimitRow; Insert: Partial<SchoolResourceLimitRow> & { id?: string }; Update: Partial<SchoolResourceLimitRow>; Relationships: [] };
  learn_ai_packages: { Row: LearnAiPackageRow; Insert: Partial<LearnAiPackageRow> & { id?: string }; Update: Partial<LearnAiPackageRow>; Relationships: [] };
  learn_ai_accounts: { Row: LearnAiAccountRow; Insert: Partial<LearnAiAccountRow> & { id?: string }; Update: Partial<LearnAiAccountRow>; Relationships: [] };
  learn_ai_school_settings: { Row: LearnAiSchoolSettingsRow; Insert: Partial<LearnAiSchoolSettingsRow> & { id?: string }; Update: Partial<LearnAiSchoolSettingsRow>; Relationships: [] };
  learn_ai_purchases: { Row: LearnAiPurchaseRow; Insert: Partial<LearnAiPurchaseRow> & { id?: string }; Update: Partial<LearnAiPurchaseRow>; Relationships: [] };
  learn_ai_token_lots: { Row: LearnAiTokenLotRow; Insert: Partial<LearnAiTokenLotRow> & { id?: string }; Update: Partial<LearnAiTokenLotRow>; Relationships: [] };
  learn_ai_usage: { Row: LearnAiUsageRow; Insert: Partial<LearnAiUsageRow> & { id?: string }; Update: Partial<LearnAiUsageRow>; Relationships: [] };
  fee_reminder_claim: { Row: FeeReminderClaimRow; Insert: Partial<FeeReminderClaimRow> & { id?: string }; Update: Partial<FeeReminderClaimRow>; Relationships: [] };
  platform_bill_purchase: { Row: PlatformBillPurchaseRow; Insert: Partial<PlatformBillPurchaseRow> & { id?: string }; Update: Partial<PlatformBillPurchaseRow>; Relationships: [] };
  cbt_sessions: { Row: CBTSessionRow; Insert: Partial<CBTSessionRow> & { id?: string }; Update: Partial<CBTSessionRow>; Relationships: [] };
  cbt_attempts: { Row: CBTAttemptRow; Insert: Partial<CBTAttemptRow> & { id?: string }; Update: Partial<CBTAttemptRow>; Relationships: [] };
  online_prep_subscriptions: { Row: OnlinePrepSubscriptionRow; Insert: Partial<OnlinePrepSubscriptionRow> & { id?: string }; Update: Partial<OnlinePrepSubscriptionRow>; Relationships: [] };
  online_prep_questions: { Row: OnlinePrepQuestionRow; Insert: Partial<OnlinePrepQuestionRow> & { id?: string }; Update: Partial<OnlinePrepQuestionRow>; Relationships: [] };
  online_prep_lessons: { Row: OnlinePrepLessonRow; Insert: Partial<OnlinePrepLessonRow> & { id?: string }; Update: Partial<OnlinePrepLessonRow>; Relationships: [] };
  class_comments: { Row: ClassCommentRow; Insert: Partial<ClassCommentRow> & { id?: string }; Update: Partial<ClassCommentRow>; Relationships: [] };
  student_badges: { Row: StudentBadgeRow; Insert: Partial<StudentBadgeRow> & { id?: string }; Update: Partial<StudentBadgeRow>; Relationships: [] };
  assessment_schedule: { Row: AssessmentScheduleRow; Insert: Partial<AssessmentScheduleRow> & { id?: string }; Update: Partial<AssessmentScheduleRow>; Relationships: [] };
  payment_webhook_events: { Row: PaymentWebhookEventRow; Insert: Partial<PaymentWebhookEventRow> & { id?: string }; Update: Partial<PaymentWebhookEventRow>; Relationships: [] };
  lesson_notes: { Row: LessonNoteRow; Insert: Partial<LessonNoteRow> & { id?: string }; Update: Partial<LessonNoteRow>; Relationships: [] };
  invitations: { Row: InvitationRow; Insert: Partial<InvitationRow> & { id?: string }; Update: Partial<InvitationRow>; Relationships: [] };
} & Record<string, { Row: PublicRow; Insert: Partial<PublicRow> & { id?: string }; Update: Partial<PublicRow>; Relationships: [] }>;

export type RealtimeTable = keyof Tables;

export interface Database {
  public: {
    Tables: Tables;
    Views: Record<string, { Row: PublicRow; Relationships: [] }>;
    Functions: Record<string, never>;
    Enums: {
      user_role: UserRole;
      term_type: TermType;
      assessment_type: AssessmentType;
    };
    CompositeTypes: Record<string, never>;
  };
}

export type TableRow<T extends RealtimeTable> = Database["public"]["Tables"][T]["Row"];
export type TableInsert<T extends RealtimeTable> = Database["public"]["Tables"][T]["Insert"];
export type TableUpdate<T extends RealtimeTable> = Database["public"]["Tables"][T]["Update"];
