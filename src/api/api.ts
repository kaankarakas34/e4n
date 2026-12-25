import { emailService } from '../services/emailService';
import {cmsPayload,cmsResult,cmsError} from './blogCms';
import type {CmsBlog,CmsOptions} from './blogCms';
import type {UserDetailSnapshot} from './userDetail';
import type { MembershipDegreeId } from '../config/membershipDegrees';
import type { MembershipIntroRole } from '../config/membershipIntroRoles';
import type { BusinessDnaAnswers, MemberBusinessProfile } from '../data/businessDnaData';
export const profileFields = ['name','profession','phone','city','website','bio','linkedin_profile','company','tax_number','tax_office','billing_address'] as const;
export type ProfilePatch = Partial<Record<typeof profileFields[number],string|null>>;
export type OfferPlan = '4_MONTHS' | '8_MONTHS' | '12_MONTHS';
export type MembershipPaymentSummary = {
  invoiceId: string;
  groupName: string;
  plan: OfferPlan;
  amount: number;
};
export type PendingMembershipPayment = MembershipPaymentSummary & { canCheck: boolean };
export type MembershipOffer = {
  id: string;
  group_name: string;
  prices: Record<OfferPlan, number>;
  terms_version: string;
  terms_text: string;
  expires_at: string;
  accepted_at: string | null;
  activation_status: 'NEW_MEMBER' | 'BLOCKED' | null;
};
export type MembershipVisitRight = {
  id: string;
  group_name: string;
  booked_date: string | null;
  visited_at: string | null;
  visit_status: string | null;
  dates: string[];
  meeting_time: string | null;
  last_closed_visit_id?: string;
  last_closed_visit_status?: 'NO_SHOW' | 'CANCELLED';
};
export type MembershipJourneyStatus = 'BOOKING_REQUIRED' | 'VISIT_SCHEDULED' | 'VISIT_CONFIRMATION'
  | 'VISIT_NO_SHOW' | 'MEMBERSHIP_DECISION' | 'OFFER_PENDING' | 'OFFER_ENDED' | 'PAYMENT_REQUIRED'
  | 'PAYMENT_PENDING' | 'PAYMENT_FAILED' | 'PAYMENT_CONFIRMED' | 'ACTIVATION_BLOCKED' | 'NEW_MEMBER' | 'MEMBER';
export type MembershipJourneyEvent = 'INTRO_REQUESTED' | 'INTRO_APPOINTMENT_SCHEDULED' | 'VISIT_RIGHT_GRANTED' | 'VISIT_SCHEDULED' | 'VISIT_CONFIRMED'
  | 'VISIT_NO_SHOW' | 'VISIT_CANCELLED' | 'OFFER_ISSUED' | 'OFFER_ACCEPTED' | 'OFFER_ENDED' | 'PAYMENT_STARTED'
  | 'PAYMENT_FAILED' | 'PAYMENT_CONFIRMED' | 'ACTIVATION_BLOCKED' | 'NEW_MEMBER'
  | 'FIRST_MEETING_SCHEDULED' | 'FIRST_MEETING_COMPLETED' | 'FOLLOW_UP_SCHEDULED' | 'FOLLOW_UP_COMPLETED'
  | 'ORIENTATION_VIDEOS_DECLARED' | 'RULES_ACCEPTED' | 'CHAIR_REVIEW_NOTIFIED' | 'MEMBER';
export type MembershipFunnel = {
  startsAt: string;
  totals: Record<'granted' | 'booked' | 'visited' | 'offered' | 'accepted' | 'paid' | 'activated' | 'approved', number>;
};
export type MembershipJourneyPage = { enabled: false } | {
  enabled: true;
  rows: Array<{
    id: string;
    name: string;
    status: MembershipJourneyStatus;
    offerId: string | null;
    reviewOfferId?: string;
    visitActionId?: string;
    activationReason: string | null;
    events: Array<{ kind: MembershipJourneyEvent; at: string | null; scheduledFor?: string; scheduledUntil?: string;
      paymentAttempt?: number; followUp?: number; introConfirmed?: boolean; note?: string }>;
    orientationVideos?: { declared: number; required: number };
    openSupport?: { count: number; userId: string };
    adminUserId?: string;
  }>;
  next: string | null;
  funnel?: MembershipFunnel;
};
export type MembershipIntroTask = {
  id: string;
  group_id: string;
  group_name: string;
  assignee_id: string | null;
  assignee_name?: string | null;
  assignee_role?: MembershipIntroRole | null;
  member_name: string;
  scheduled_for: string | null;
  completed_at: string | null;
  training_contributor_id: string | null;
  pending_followups: number;
};
export type MembershipIntroTaskStatus = 'TO_PLAN' | 'SCHEDULED' | 'TO_RECORD' | 'COMPLETED';
export type MembershipIntroSchedule = { hostId: string; startAt: string; phoneConfirmed: true };
export type MembershipIntroMeeting = {
  id: string;
  host_name: string | null;
  scheduled_for: string;
  completed_at: string | null;
  scheduled_by_name: string | null;
  completed_by_name: string | null;
  training_contributor_name: string | null;
};
export type MembershipIntroDetail = {
  task: MembershipIntroTask & {
    member_id: string;
    email: string | null;
    phone: string | null;
    company: string | null;
    city: string | null;
    profession: string;
    business_profile: { status?: string; answers?: Record<string, unknown> } | null;
    orientation_closed: boolean;
  };
  coordinatorId: string | null;
  hosts: Array<{ id: string; name: string }>;
  firstMeeting: MembershipIntroMeeting | null;
  followUps: MembershipIntroMeeting[];
};
export type MembershipTrainingContribution = { count: number; lastCompletedAt: string | null };
export type MembershipBadge = { id: string; title: string; earnedAt: string | null };
export type HeadlessLmsCourse = {
  id?: string;
  title: string;
  description: string;
  modules: { id: string; title: string }[];
};
export type HeadlessLmsLessonLink = { id: string; title: string; completed: boolean };
export type HeadlessLmsLessonDocument = { id: string; title: string; filename: string };
export type HeadlessLmsCourseProgram = {
  title: string;
  description: string;
  resumeLessonId: string | null;
  exams: (HeadlessLmsCourseOption & { lastResult: Pick<HeadlessLmsExamResult, 'score' | 'passed' | 'creditStatus'> | null })[];
  modules: { id: string; title: string; lessons: HeadlessLmsLessonLink[] }[];
};
export type HeadlessLmsLesson = {
  id: string;
  title: string;
  canComplete: boolean;
  blocks: Array<
    { type: 'paragraph' | 'heading' | 'quote' | 'code'; text: string } |
    { type: 'list' | 'ordered-list'; items: string[] }
  >;
  resources: { url: string; label: string }[];
  videos: { url: string; playback: OrientationVideoPlayback }[];
  documents: HeadlessLmsLessonDocument[];
};
export type HeadlessLmsCourseOption = { id: string; title: string };
export type HeadlessLmsExamCreditStatus = 'earned' | 'recorded' | 'review';
export type HeadlessCeuReview = { id: string; memberName: string; title: string; courseTitle: string; score: number; submittedAt: string };
export type HeadlessCeuReviewDetail = HeadlessCeuReview & {
  sourceTitle: string | null;
  attempts: { score: number | null; recordedAt: string | null }[];
  creditCandidates: { title: string; hours: string; recordedAt: string | null }[];
  achievementCandidates: { title: string; recordedAt: string | null }[];
};
export type HeadlessLmsExamResult = { score: number; passed: boolean; pass_score: number; creditStatus?: HeadlessLmsExamCreditStatus };
export type HeadlessLmsExamGrading = 'legacy' | 'all';
export type HeadlessLmsExam = HeadlessLmsCourseOption & {
  pass_score: number;
  durationMinutes: number | null;
  ceuEnabled: boolean;
  attempt: { id: string; remainingMs: number } | null;
  expired: boolean;
  questions: { id: string; question_text: string; options: string[]; multiple?: boolean }[];
};
export type HeadlessLmsLessonFormat = 'text' | 'structured';
export type HeadlessLmsDraftLesson = {
  id: string; title: string; revision: string; content: string | null; format: HeadlessLmsLessonFormat;
  videoUrl: string | null;
  previewable: boolean;
  documents: HeadlessLmsLessonDocument[];
};
export type HeadlessLmsCourseDraft = HeadlessLmsCourseOption & {
  description: string;
  publicationState: 'ready' | 'empty' | 'incomplete_import';
  versionCopy: { sourceId: string; sourceTitle: string; complete: boolean } | null;
  exams: (HeadlessLmsCourseOption & { pass_score: number; durationMinutes: number | null; multiGrading: HeadlessLmsExamGrading | null; ceuEnabled: boolean })[];
  modules: { id: string; title: string; lessons: HeadlessLmsDraftLesson[] }[];
};
export type HeadlessLmsMigrationReport = {
  title: string;
  fingerprint: string;
  exams: number;
  examChoices: (HeadlessLmsCourseOption & { questionCount: number; multiQuestionCount: number; canCopy: boolean })[];
  attempts: number;
  enrollments: number;
  transferableLessons: number;
  lessons: { id: string; title: string; transferable: number; total: number; review: number }[];
};
export type LearningHistoryRecord = { id: string; title: string; occurredAt: string | null } & (
  | { kind: 'enrollment' }
  | { kind: 'exam'; courseTitle: string; completed: boolean; score: number | null; passed: boolean | null }
  | { kind: 'ceu'; hours: string | null }
);
export type LearningHistoryPage = { enabled: false }
  | { enabled: true; records: LearningHistoryRecord[]; nextCursor: string | null };
export type HeadlessLmsAssignmentScope = 'group' | 'member';
export type HeadlessLmsAssignmentTarget = { id: string; name: string; context: string | null };
export type HeadlessLmsAssignment = {
  id: string;
  scope: HeadlessLmsAssignmentScope;
  courseId: string;
  courseTitle: string;
  targetName: string;
};
export type HeadlessLmsCourseSelection = { enabled: false } | {
  enabled: true;
  selectedCourseId: string | null;
  selectedCourseTitle: string | null;
  courses: HeadlessLmsCourseOption[];
  hasNext: boolean;
};
export type HeadlessLmsVersionHistory = { enabled: false } | {
  enabled: true;
  course: HeadlessLmsCourseOption;
  isCommon: boolean;
  source: HeadlessLmsCourseOption | null;
  successors: { id: string; title: string | null; status: 'draft' | 'published' | 'unavailable'; copyComplete: boolean; createdAt: string }[];
  hasNext: boolean;
  progress: { eligibleMembers: number; membersWithLessonProgress: number; membersWithExamResults: number };
};
export type HeadlessLmsVersionField = 'title' | 'content' | 'order' | 'visibility' | 'completion';
export type HeadlessLmsVersionChange = { lessonId: string; title: string; moduleTitle: string } & (
  { status: 'added'; addedDocuments: string[] }
  | { status: 'updated'; fields: HeadlessLmsVersionField[]; previousTitle: string | null; addedDocuments: string[]; removedDocuments: string[] }
  | { status: 'sourceOnly' }
);
export type HeadlessLmsVersionComparison = { enabled: false } | {
  enabled: true;
  source: HeadlessLmsCourseOption;
  target: HeadlessLmsCourseOption;
  counts: { added: number; updated: number; sourceOnly: number; unchanged: number };
  changes: HeadlessLmsVersionChange[];
  hasNext: boolean;
};
export type OrientationVideoPlayback = { type: 'video' | 'youtube'; src: string };
export type MembershipDegreeReviewMember = {
  offerId: string;
  name: string;
  groupName: string;
  gift?: boolean;
  trainingContribution: MembershipTrainingContribution;
} & (
  { status: 'NEW_MEMBER'; degree: null; approvedAt: null } |
  { status: 'MEMBER'; degree: MembershipDegreeId; approvedAt: string }
);
export type MembershipDegreeReviewPage = { enabled: false } | {
  enabled: true;
  members: MembershipDegreeReviewMember[];
  nextCursor: string | null;
};
export type MembershipOrientation = {
  status: 'NEW_MEMBER' | 'MEMBER';
  degree: MembershipDegreeId | null;
  approvedAt: string | null;
  groupName: string;
  assignedName: string | null;
  assignedRole?: MembershipIntroRole | null;
  firstBirebirId?: string | null;
  firstBirebirAt: string | null;
  firstBirebirHostName?: string | null;
  firstBirebirAwaitingRecord?: boolean;
  firstBirebirCompletedAt: string | null;
  nextBirebir?: { id?: string; startsAt: string; hostName: string } | null;
  completedBirebirs: number;
  profileCompleted: boolean;
  profileStatus: MemberBusinessProfile['status'];
  nextGroupDate: string | null;
  nextGroupTime: string | null;
  trainingContribution?: MembershipTrainingContribution;
  badges?: MembershipBadge[];
  program: null | {
    version: string;
    minimumBirebirs: number;
    canStudy: boolean;
    rulesText: string | null;
    rulesAcceptedAt: string | null;
    videos: Array<{ id: string; title: string; courseTitle: string; lessonTitle: string; url: string | null;
      declaredWatchedAt: string | null; playback?: OrientationVideoPlayback }>;
  };
};
export type OrientationReview = { id: string; group_id: string; group_name: string; member_name: string };
export type OrientationReviewPage = { enabled: boolean; reviews: OrientationReview[]; next: string | null };
export type OrientationReviewDetail = {
  memberName: string;
  groupId: string;
  groupName: string;
  approvedAt: string | null;
  reviewRevision: string | null;
  feedbackContacts: Array<{ id: string; email: string | null; phone?: string | null }>;
  evidence: {
    firstBirebirCompletedAt: string | null;
    partners: Array<{ id: string; name: string; completed_at: string }>;
    profileCompleted: boolean;
    profileStatus?: MemberBusinessProfile['status'];
    version: string | null;
    minimumBirebirs: number | null;
    videos: Array<{ id: string; title: string; declaredWatchedAt: string | null }>;
    rulesAcceptedAt: string | null;
    rulesText?: string | null;
    feedbackReviewed?: boolean;
    ready: boolean;
  };
};
export type OrientationProgramAdmin = {
  enabled: false;
} | {
  enabled: true;
  program: {
    version: string; published_at: string; minimum_birebirs: number; rules_text: string;
    videos: Array<{ id: string; title: string }>;
  } | null;
  materials: Array<{ id: string; title: string; course_title: string; lesson_title: string; source?: 'headless' }>;
  headlessUnavailable?: true;
};
export type MembershipOfferState = { mode: 'legacy' } | {
  mode: 'offer'; offer: MembershipOffer | null; visitRight: MembershipVisitRight | null; offerClosed?: true; checkoutPaused?: true;
  introRequest?: { requestedAt: string | null; localAppointment?: IntroAppointmentSlot; kabumiAppointment?: CandidateAppointment };
  blockedPayment?: MembershipPaymentSummary;
  pendingPayment?: PendingMembershipPayment;
  failedInvoiceId?: string;
};
type IntroAppointmentSlot = { startsAt: string; endsAt: string };
export type KabumiIntroAppointment = IntroAppointmentSlot & { status: 'confirmed' | 'cancelled'; meetUrl: string | null };
// Adaya yalnız görüşeceği kişilerin adı gider; yönetim listesinde e-posta da vardır.
type CandidateAppointment = KabumiIntroAppointment & { hosts?: string[] };
export type KabumiBooking = KabumiIntroAppointment & {
  id: string; guestName: string; guestEmail: string; guestPhone: string; guestNote: string;
  meetingType: string; hosts: Array<{ name: string; email: string }>; userId: string | null; crmId: string | null;
};
type KabumiBookingPage = { enabled: false } | { enabled: true; bookings: KabumiBooking[]; next: string | null };
const introEmailStates = ['PENDING', 'SENDING', 'RETRY', 'SENT', 'UNKNOWN'] as const;
export type IntroEmailDelivery = typeof introEmailStates[number];
export type LocalIntroAppointment = IntroAppointmentSlot & {
  id: string; state: 'HELD' | 'SCHEDULED'; emailDelivery?: IntroEmailDelivery;
  hostName?: string | null; creatorName?: string | null; cancellationPending?: boolean; meetUrl?: string | null;
};
export type LocalIntroAppointmentStatus = LocalIntroAppointment['state'] | 'UNPLANNED';
export type IntroAppointmentCancellation = IntroAppointmentSlot & { id: string; emailDelivery: IntroEmailDelivery };
export type VisitOfferStatus = 'OFFERED' | 'TERMS_ACCEPTED' | 'EXPIRED' | 'WITHDRAWN' | 'PAYMENT_REVIEW' | 'ACTIVATION_REVIEW' | 'ACTIVATED';
type MembershipIntroQueueEntry = {
  id: string; userId?: string; name: string; email: string; phone?: string | null; requestedAt: string; localAppointment?: LocalIntroAppointment | null;
  appointmentStatus?: LocalIntroAppointmentStatus; appointmentGroupId?: string | null;
  lastCancellation?: IntroAppointmentCancellation | null;
  kabumiAppointment?: KabumiIntroAppointment | null;
};
export type MembershipIntroQueue = { enabled: false } | {
  enabled: true; requests: MembershipIntroQueueEntry[]; next: string | null;
  localAppointmentPilot?: true; googleAppointments?: true;
};
export type ProfileSettings = Record<typeof profileFields[number],string|null> & {id:string;name:string;profession:string;ownerId:string;profileSettingsVersion:1;revision:string};
export function validProfileSettings(v:any,owner:string):v is ProfileSettings {
  return !!v && uuid(owner) && v.profileSettingsVersion===1 && v.id===owner.toLowerCase() && v.ownerId===v.id
    && typeof v.name==='string' && !!v.name.trim() && typeof v.profession==='string'
    && typeof v.revision==='string' && /^[0-9a-f]{64}$/.test(v.revision)
    && profileFields.every(k=>v[k]===null||typeof v[k]==='string')
    && Object.keys(v).every(k=>[...profileFields,'id','ownerId','profileSettingsVersion','revision'].includes(k));
}
const profileOwner = (owner?:string) => {
  if(owner)return owner;
  try{return JSON.parse(localStorage.getItem('auth-storage')||'{}')?.state?.user?.id as string;}catch{return '';}
};
const profileError = () => new Error('Profil kayıt yanıtı doğrulanamadı. Güncel durumu kontrol edin.');
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const nullableText=(v:unknown)=>v===null||typeof v==='string';
const validTimestamp=(v:unknown):v is string=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const validPaymentReference = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-zA-Z0-9-]{1,255}$/.test(value);
function validMembershipPaymentSummary(value: unknown): value is MembershipPaymentSummary {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const payment = value as Record<string, unknown>;
  return validPaymentReference(payment.invoiceId) && typeof payment.groupName === 'string'
    && typeof payment.plan === 'string' && ['4_MONTHS', '8_MONTHS', '12_MONTHS'].includes(payment.plan)
    && typeof payment.amount === 'number' && Number.isFinite(payment.amount) && payment.amount > 0;
}
function validIntroQueueEntry(value: unknown): value is MembershipIntroQueueEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return uuid(row.id) && typeof row.name === 'string' && typeof row.email === 'string' && validTimestamp(row.requestedAt)
    && (row.phone == null || typeof row.phone === 'string')
    && (row.localAppointment == null || validLocalIntroAppointment(row.localAppointment))
    && (row.kabumiAppointment == null || validKabumiIntroAppointment(row.kabumiAppointment))
    && (row.appointmentGroupId == null || uuid(row.appointmentGroupId))
    && (row.lastCancellation == null || (validIntroAppointmentSlot(row.lastCancellation)
      && 'id' in row.lastCancellation && uuid(row.lastCancellation.id)
      && 'emailDelivery' in row.lastCancellation
      && introEmailStates.some(state => state === (row.lastCancellation as IntroAppointmentCancellation).emailDelivery)))
    && (row.appointmentStatus === undefined || row.appointmentStatus === 'UNPLANNED'
      || row.appointmentStatus === 'HELD' || row.appointmentStatus === 'SCHEDULED');
}
function validKabumiIntroAppointment(value: unknown): value is KabumiIntroAppointment {
  if (!validIntroAppointmentSlot(value)) return false;
  const appointment = value as KabumiIntroAppointment;
  return (appointment.status === 'confirmed' || appointment.status === 'cancelled')
    && (appointment.meetUrl === null ||
      (appointment.status === 'confirmed' && typeof appointment.meetUrl === 'string'
        && /^https:\/\/meet\.google\.com\/[a-z-]+$/i.test(appointment.meetUrl)));
}
function validIntroAppointmentSlot(value: unknown): value is IntroAppointmentSlot {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return validTimestamp(row.startsAt) && validTimestamp(row.endsAt) && Date.parse(row.startsAt) < Date.parse(row.endsAt);
}
function validLocalIntroAppointment(value: unknown): value is LocalIntroAppointment {
  if (!validIntroAppointmentSlot(value)) return false;
  return 'id' in value && uuid(value.id) && 'state' in value && (value.state === 'HELD' || value.state === 'SCHEDULED')
    && (!('meetUrl' in value) || value.meetUrl === null
      || (typeof value.meetUrl === 'string' && /^https:\/\/meet\.google\.com\/[a-z-]+$/i.test(value.meetUrl)))
    && (!('emailDelivery' in value) || introEmailStates.some(state => state === value.emailDelivery));
}
export function validUserDetail(v:any,owner:string,target:string):v is UserDetailSnapshot {
  return !!v&&v.profileVersion===1&&uuid(owner)&&uuid(target)&&v.ownerId===owner.toLowerCase()&&v.id===target.toLowerCase()
    &&['GREEN','YELLOW','RED','GREY'].includes(v.performance_color)&&v.metricScope==='ALL_HISTORY'&&['name','full_name','email','role','performance_color'].every(k=>typeof v[k]==='string')
    &&['profession','phone','city','company','tax_number','tax_office','billing_address','account_status','subscription_plan','group_name'].every(k=>nullableText(v[k]))
    &&(v.subscription_end_date===null||typeof v.subscription_end_date==='string'&&Number.isFinite(Date.parse(v.subscription_end_date)))
    &&['metric_referrals','metric_visitors','metric_one_to_ones'].every(k=>Number.isSafeInteger(v[k])&&v[k]>=0)
    &&['metric_revenue','performance_score'].every(k=>typeof v[k]==='number'&&Number.isFinite(v[k]))
    &&!('password_hash' in v)&&!('token' in v)
    &&Array.isArray(v.groups)&&v.groups.every((g:any)=>uuid(g.id)&&typeof g.name==='string')&&new Set(v.groups.map((g:any)=>g.id)).size===v.groups.length
    &&v.group_name===(v.groups.length===1?v.groups[0].name:null)
    &&Array.isArray(v.last_meetings)&&v.last_meetings.length<=3&&v.last_meetings.length<=v.metric_one_to_ones
    &&v.last_meetings.every((m:any)=>uuid(m.id)&&typeof m.meeting_date==='string'&&Number.isFinite(Date.parse(m.meeting_date))&&typeof m.status==='string'&&nullableText(m.partner_name))
    &&new Set(v.last_meetings.map((m:any)=>m.id)).size===v.last_meetings.length;
}

const validMeetingRow = (row: any) => row && typeof row === 'object' && !Array.isArray(row)
  && ['id','requester_id','partner_id'].every(key => typeof row[key] === 'string' && !!row[key].trim())
  && typeof row.status === 'string' && !!row.status.trim()
  && ['meeting_date','created_at'].every(key => typeof row[key] === 'string' && Number.isFinite(Date.parse(row[key])))
  && ['notes','requester_name','partner_name'].every(key => row[key] == null || typeof row[key] === 'string');

const BASE_URL = import.meta.env.PROD ? '/api' : 'http://localhost:4005/api';


async function request(path: string, options?: RequestInit, binary = false, expectedOwner?:string) {
  // Get token from localStorage (zustand persist stores it there)
  const authStorage = localStorage.getItem('auth-storage');
  let token = null;
  let storedOwner = '';
  if (authStorage) {
    try {
      const parsed = JSON.parse(authStorage);
      token = parsed?.state?.token;
      storedOwner = parsed?.state?.user?.id ?? '';
    } catch (e) {
      // Ignore parsing errors
    }
  }

  if(expectedOwner && (!uuid(storedOwner) || storedOwner.toLowerCase()!==expectedOwner.toLowerCase()))throw profileError();

  const headers: Record<string, string> = {
    ...(options?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
    ...(options?.headers as Record<string, string> || {}),
  };

  // Add Authorization header if token exists
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${BASE_URL}${path}`, {
    cache: 'no-store',
    ...options,
    headers,
  });
  if (!res.ok) {
    const responseBody = await res.text();
    throw Object.assign(new Error(responseBody), { status: res.status, responseBody });
  }
  return binary ? res.blob() : res.json();
}

export const webCalendarTransport = {
  read: (from: string, to: string) => request(`/calendar/web?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`),
};

const headlessAuthoringPath = '/admin/membership/headless-authoring/courses';
const headlessDraftPath = (courseId: string) => headlessAuthoringPath + '/' + encodeURIComponent(courseId);

export const headlessLmsAuthoringApi = {
  list(userId: string, page: number, search: string):
    Promise<{ enabled: false } | { enabled: true; courses: HeadlessLmsCourseOption[]; hasNext: boolean }> {
    return request(headlessAuthoringPath + '?' + new URLSearchParams({ page: String(page), search }), undefined, false, userId);
  },
  read(userId: string, courseId: string): Promise<{ enabled: false } | { enabled: true; course: HeadlessLmsCourseDraft }> {
    return request(headlessDraftPath(courseId), undefined, false, userId);
  },
  readLessonPreview(userId: string, courseId: string, lessonId: string):
    Promise<{ enabled: false } | { enabled: true; lesson: Omit<HeadlessLmsLesson, 'documents'> }> {
    const path = headlessDraftPath(courseId) + '/lessons/' + encodeURIComponent(lessonId) + '/preview';
    return request(path, undefined, false, userId);
  },
  create(userId: string, title: string, description: string): Promise<{ course: HeadlessLmsCourseOption }> {
    return request(headlessAuthoringPath, { method: 'POST', body: JSON.stringify({ title, description }) }, false, userId);
  },
  addModule(userId: string, courseId: string, title: string): Promise<{ saved: true }> {
    return request(headlessDraftPath(courseId) + '/modules', { method: 'POST', body: JSON.stringify({ title }) }, false, userId);
  },
  saveOrder(userId: string, courseId: string, moduleId: string | null, currentIds: string[], orderedIds: string[]):
    Promise<{ saved: true }> {
    return request(headlessDraftPath(courseId) + '/order', {
      method: 'PUT', body: JSON.stringify({ moduleId, currentIds, orderedIds }),
    }, false, userId);
  },
  prepareVersionCopy(userId: string, draftId: string, sourceId: string): Promise<{ complete: boolean }> {
    return request(headlessDraftPath(draftId) + '/version-copy', { method: 'PUT', body: JSON.stringify({ sourceId }) }, false, userId);
  },
  continueVersionCopy(userId: string, draftId: string): Promise<{ complete: boolean }> {
    return request(headlessDraftPath(draftId) + '/version-copy/continue', { method: 'POST' }, false, userId);
  },
  saveLesson(userId: string, courseId: string, moduleId: string, lesson: {
    id?: string; title: string; content: string; revision?: string; format: HeadlessLmsLessonFormat; videoUrl?: string | null;
  }): Promise<{ saved: true }> {
    const lessons = headlessDraftPath(courseId) + '/modules/' + encodeURIComponent(moduleId) + '/lessons';
    const { id, ...body } = lesson;
    return request(id ? lessons + '/' + encodeURIComponent(id) : lessons,
      { method: id ? 'PUT' : 'POST', body: JSON.stringify(body) }, false, userId);
  },
  publish(userId: string, courseId: string): Promise<{ course: HeadlessLmsCourseOption }> {
    return request(headlessDraftPath(courseId) + '/publication', { method: 'PUT' }, false, userId);
  },
  setExamCeu(userId: string, courseId: string, examId: string, enabled: boolean): Promise<{ exam: { id: string; ceuEnabled: boolean } }> {
    return request(headlessDraftPath(courseId) + '/exams/' + encodeURIComponent(examId) + '/ceu', {
      method: 'PUT', body: JSON.stringify({ enabled }),
    }, false, userId);
  },
  setLessonDocument(userId: string, courseId: string, lessonId: string, documentId: string, attached: boolean):
    Promise<{ document: HeadlessLmsLessonDocument | null }> {
    const path = headlessDraftPath(courseId) + '/lessons/' + encodeURIComponent(lessonId) + '/documents/' + encodeURIComponent(documentId);
    return request(path, { method: 'PUT', body: JSON.stringify({ attached }) }, false, userId);
  },
};

function legacyCourseMigrationPath(courseId: string) {
  return '/admin/membership/headless-migration/courses/' + encodeURIComponent(courseId);
}

export const headlessLmsMigrationApi = {
  preview(userId: string, courseId: string):
    Promise<{ enabled: false } | { enabled: true; canCopy: boolean; report: HeadlessLmsMigrationReport }> {
    return request(legacyCourseMigrationPath(courseId), undefined, false, userId);
  },
  copy(userId: string, courseId: string, draftId: string, fingerprint: string):
    Promise<{ draftId: string; copied: number; total: number }> {
    return request(legacyCourseMigrationPath(courseId) + '/draft', {
      method: 'POST', body: JSON.stringify({ draftId, fingerprint }),
    }, false, userId);
  },
  copyExam(userId: string, courseId: string, draftId: string, examId: string, grading: HeadlessLmsExamGrading):
    Promise<{ exam: HeadlessLmsCourseOption }> {
    return request(legacyCourseMigrationPath(courseId) + '/exams', {
      method: 'POST', body: JSON.stringify({ draftId, examId, grading }),
    }, false, userId);
  },
};

const ceuReviewPath = '/admin/membership/headless-ceu-reviews';
export const headlessCeuReviewApi = {
  list(userId: string, cursor?: string): Promise<{ enabled: false } | {
    enabled: true; reviews: HeadlessCeuReview[]; nextCursor: string | null;
  }> {
    return request(ceuReviewPath + (cursor ? '?cursor=' + encodeURIComponent(cursor) : ''), undefined, false, userId);
  },
  detail(userId: string, id: string): Promise<{ enabled: false } | { enabled: true; review: HeadlessCeuReviewDetail }> {
    return request(ceuReviewPath + '/' + encodeURIComponent(id), undefined, false, userId);
  },
};

export function getMembershipLearningHistory(userId: string, cursor?: string): Promise<LearningHistoryPage> {
  const query = cursor ? '?cursor=' + encodeURIComponent(cursor) : '';
  return request('/membership/learning-history' + query, undefined, false, userId);
}

export function headlessLmsWriteError(error: unknown) {
  if (error instanceof Error && 'responseBody' in error && typeof error.responseBody === 'string') {
    try {
      const result = JSON.parse(error.responseBody);
      if (typeof result?.error === 'string' && /^HEADLESS_/.test(result.code)) return result.error as string;
    } catch { /* Use the fallback for non-JSON responses. */ }
  }
  return 'İşlem doğrulanamadı. Tekrar denemeden önce taslağı yenileyin.';
}

export const invoiceTransport = {
 upload:(type:string,id:string,body:FormData)=>request(`/admin/accounting/${type}/${id}/upload-invoice`,{method:'POST',body}),
 download:(id:string):Promise<Blob>=>request(`/invoices/${id}`,undefined,true),
};

export const documentTransport = {
 get: (path:string) => request(path),
 upload: (body:FormData) => request('/documents',{method:'POST',body}),
 archive: (id:string) => request(`/documents/${id}`,{method:'DELETE'}),
 download: (id:string):Promise<Blob> => request(`/documents/${id}/download`,undefined,true),
};

export const referralTransport = {
  get: <T>(path: string): Promise<T> => request(path),
  post: <T>(path: string, body: unknown): Promise<T> => request(path, { method: 'POST', body: JSON.stringify(body) }),
  put: <T>(path: string, body: unknown): Promise<T> => request(path, { method: 'PUT', body: JSON.stringify(body) }),
};

export const notificationTransport = {
 get:(path:string,owner:string)=>request(path,undefined,false,owner),
 put:(path:string,body:unknown,owner:string)=>request(path,{method:'PUT',body:JSON.stringify(body)},false,owner),
};

const savedGroup = (value: any, expectedId?: string) => {
  if (!value || typeof value.id !== 'string' || (expectedId && value.id !== expectedId) || typeof value.name !== 'string'
    || !Array.isArray(value.meeting_dates) || value.meeting_dates.some((d: any) => typeof d !== 'string' || !Number.isFinite(Date.parse(d)))) throw new Error('Grup kayıt yanıtı geçersiz. Sonucu kontrol edip tekrar deneyin.');
  return value;
};

export interface PowerTeamSettings {
  id:string; name:string; description:string|null; status:string|null;
  visitor_email_subject:string|null; visitor_email_template:string|null; created_at:string;
}
const validPowerTeam = (row:any):row is PowerTeamSettings => !!row && !Array.isArray(row) && uuid(row.id)
  && typeof row.name==='string' && !!row.name.trim() && ['description','status','visitor_email_subject','visitor_email_template'].every(k=>nullableText(row[k]))
  && typeof row.created_at==='string' && Number.isFinite(Date.parse(row.created_at));
const savedPowerTeam = (row:any,owner?:string,id?:string) => {
  if (!row || row.settingsVersion!==1 || !uuid(row.ownerId) || owner && row.ownerId!==owner.toLowerCase()
    || !validPowerTeam(row) || id && row.id!==id.toLowerCase()) throw new Error('Lonca kayıt yanıtı doğrulanamadı. Aynı işlemi tekrar kontrol edin.');
  return row as PowerTeamSettings;
};
const confirmedPowerTeam = (row:any,payload:Partial<PowerTeamSettings>,owner?:string,id?:string) => {
  const saved=savedPowerTeam(row,owner,id);
  for(const key of ['name','description','status','visitor_email_subject','visitor_email_template'] as const) {
    if(payload[key]===undefined)continue;
    const expected=typeof payload[key]==='string' ? payload[key]!.trim() || null : payload[key];
    if(saved[key]!==expected)throw new Error('Kaydedilen lonca alanları gönderilen işlemle eşleşmiyor. Sonucu tekrar kontrol edin.');
  }
  return saved;
};

export const api = {
  async getMembershipOrientation(ownerId?: string): Promise<{ enabled: boolean; orientation: MembershipOrientation | null }> {
    return await request('/membership/orientation', undefined, false, ownerId);
  },
  async getHeadlessLmsCourse(ownerId: string): Promise<{ enabled: false } | { enabled: true; course: HeadlessLmsCourse | null }> {
    return await request('/membership/headless-course', undefined, false, ownerId);
  },
  async getHeadlessLmsCourseSelection(ownerId: string, page: number, search: string): Promise<HeadlessLmsCourseSelection> {
    const query = new URLSearchParams({ page: String(page), search });
    return await request('/admin/membership/headless-course?' + query, undefined, false, ownerId);
  },
  getHeadlessLmsVersionHistory(ownerId: string, courseId: string, page: number): Promise<HeadlessLmsVersionHistory> {
    const path = '/admin/membership/headless-course/' + encodeURIComponent(courseId) + '/versions?page=' + page;
    return request(path, undefined, false, ownerId);
  },
  getHeadlessLmsVersionComparison(ownerId: string, courseId: string, page: number): Promise<HeadlessLmsVersionComparison> {
    const path = '/admin/membership/headless-course/' + encodeURIComponent(courseId) + '/version-comparison?page=' + page;
    return request(path, undefined, false, ownerId);
  },
  async selectHeadlessLmsCourse(ownerId: string, courseId: string): Promise<HeadlessLmsCourseOption> {
    return await request('/admin/membership/headless-course', {
      method: 'PUT', body: JSON.stringify({ courseId }),
    }, false, ownerId);
  },
  async getHeadlessAssignmentTargets(ownerId: string, scope: HeadlessLmsAssignmentScope, search: string, page: number):
    Promise<{ enabled: false } | { enabled: true; targets: HeadlessLmsAssignmentTarget[]; hasNext: boolean }> {
    const query = new URLSearchParams({ scope, search, page: String(page) });
    return await request('/admin/membership/headless-assignment-targets?' + query, undefined, false, ownerId);
  },
  async getHeadlessLmsAssignments(ownerId: string, page: number):
    Promise<{ enabled: false } | { enabled: true; assignments: HeadlessLmsAssignment[]; hasNext: boolean }> {
    return await request('/admin/membership/headless-assignments?page=' + page, undefined, false, ownerId);
  },
  async assignHeadlessLmsCourse(ownerId: string, courseId: string, scope: HeadlessLmsAssignmentScope, targetId: string) {
    return await request('/admin/membership/headless-assignments', {
      method: 'POST', body: JSON.stringify({ courseId, scope, targetId }),
    }, false, ownerId);
  },
  async revokeHeadlessLmsAssignment(ownerId: string, assignmentId: string) {
    return await request('/admin/membership/headless-assignments/' + encodeURIComponent(assignmentId), {
      method: 'DELETE',
    }, false, ownerId);
  },
  async getAssignedHeadlessCourses(ownerId: string, page: number):
    Promise<{ enabled: false } | { enabled: true; courses: HeadlessLmsCourseOption[]; hasNext: boolean }> {
    return await request('/membership/headless-assignments?page=' + page, undefined, false, ownerId);
  },
  async getAssignedHeadlessCourse(ownerId: string, courseId: string):
    Promise<{ enabled: false } | { enabled: true; course: HeadlessLmsCourse }> {
    return await request('/membership/headless-assignments/' + encodeURIComponent(courseId), undefined, false, ownerId);
  },
  async getHeadlessLmsCourseProgram(ownerId: string, courseId: string):
    Promise<{ enabled: false } | { enabled: true; course: HeadlessLmsCourseProgram }> {
    return await request('/membership/headless-courses/' + encodeURIComponent(courseId), undefined, false, ownerId);
  },
  async openHeadlessLmsLesson(ownerId: string, courseId: string, lessonId: string):
    Promise<{ enabled: false } | { enabled: true; lesson: HeadlessLmsLesson }> {
    const path = '/membership/headless-courses/' + encodeURIComponent(courseId) + '/lessons/' + encodeURIComponent(lessonId);
    return await request(path + '/open', { method: 'POST' }, false, ownerId);
  },
  async completeHeadlessLmsLesson(ownerId: string, courseId: string, lessonId: string):
    Promise<{ enabled: false } | { enabled: true; completed: true }> {
    const path = '/membership/headless-courses/' + encodeURIComponent(courseId) + '/lessons/' + encodeURIComponent(lessonId);
    return await request(path + '/completion', { method: 'PUT' }, false, ownerId);
  },
  downloadHeadlessLmsLessonDocument(ownerId: string, courseId: string, lessonId: string, documentId: string): Promise<Blob> {
    const path = '/membership/headless-courses/' + encodeURIComponent(courseId) + '/lessons/' + encodeURIComponent(lessonId);
    return request(path + '/documents/' + encodeURIComponent(documentId) + '/download', undefined, true, ownerId);
  },
  async getHeadlessLmsExam(ownerId: string, courseId: string, examId: string):
    Promise<{ enabled: false } | { enabled: true; exam: HeadlessLmsExam }> {
    const path = '/membership/headless-courses/' + encodeURIComponent(courseId) + '/exams/' + encodeURIComponent(examId);
    return request(path, undefined, false, ownerId);
  },
  async startHeadlessLmsExam(ownerId: string, courseId: string, examId: string):
    Promise<{ enabled: false } | { enabled: true; exam: HeadlessLmsExam }> {
    const path = '/membership/headless-courses/' + encodeURIComponent(courseId) + '/exams/' + encodeURIComponent(examId);
    return request(path + '/start', { method: 'POST' }, false, ownerId);
  },
  async submitHeadlessLmsExam(ownerId: string, courseId: string, examId: string, requestId: string, answers: Record<string, string | string[]>):
    Promise<{ enabled: false } | { enabled: true; result: HeadlessLmsExamResult }> {
    const path = '/membership/headless-courses/' + encodeURIComponent(courseId) + '/exams/' + encodeURIComponent(examId) + '/attempts';
    return request(path, { method: 'POST', body: JSON.stringify({ requestId, answers }) }, false, ownerId);
  },
  async approveDegreeAsAdmin(offerId: string, degree = 'I') {
    return await request(`/admin/membership/degree-review/${encodeURIComponent(offerId)}/approve`, { method: 'POST', body: JSON.stringify({ degree }) });
  },
  async getMembershipDegreeReview(cursor: string | null): Promise<MembershipDegreeReviewPage> {
    const query = cursor ? '?cursor=' + encodeURIComponent(cursor) : '';
    return await request('/admin/membership/degree-review' + query);
  },
  async getOrientationReviews(groupId?: string, after: string | null = null): Promise<OrientationReviewPage> {
    const params = new URLSearchParams();
    if (groupId) params.set('groupId', groupId);
    if (after) params.set('after', after);
    const data = await request('/membership/orientation-reviews' + (params.size ? '?' + params : ''));
    return { ...data, next: data.next ?? null };
  },
  async getOrientationReview(id: string): Promise<OrientationReviewDetail> {
    return await request('/membership/orientation-reviews/' + encodeURIComponent(id));
  },
  async approveOrientationReview(id: string, reviewRevision: string): Promise<{ approvedAt: string }> {
    return await request('/membership/orientation-reviews/' + encodeURIComponent(id) + '/approve', {
      method: 'POST', body: JSON.stringify({ feedbackReviewed: true, reviewRevision }),
    });
  },
  async confirmOrientationVideo(videoId: string, version: string) {
    return await request('/membership/orientation/videos/' + encodeURIComponent(videoId) + '/watched', {
      method: 'POST', body: JSON.stringify({ version, watched: true }),
    });
  },
  async acceptOrientationRules(version: string) {
    return await request('/membership/orientation/rules/accept', {
      method: 'POST', body: JSON.stringify({ version, accepted: true }),
    });
  },
  async getOrientationProgram(ownerId: string): Promise<OrientationProgramAdmin> {
    return await request('/admin/membership/orientation-program', undefined, false, ownerId);
  },
  async publishOrientationProgram(ownerId: string, program: {
    version: string; rulesText: string; minimumBirebirs: number; videoIds: string[];
  }) {
    return await request('/admin/membership/orientation-program', { method: 'POST', body: JSON.stringify(program) }, false, ownerId);
  },
  async getMembershipActivityAccess(ownerId: string): Promise<boolean> {
    const data = await request('/membership/offer?view=activity-access', undefined, false, ownerId);
    if (data?.mode === 'legacy') return true;
    if (data?.mode === 'offer' && typeof data.allowed === 'boolean') return data.allowed;
    throw new Error('Üyelik yetkisi doğrulanamadı.');
  },
  async getMembershipOffer(): Promise<MembershipOfferState> {
    const data = await request('/membership/offer');
    if (data?.mode === 'legacy') return { mode: 'legacy' };
    if (data?.mode !== 'offer') throw new Error('Üyelik teklifi doğrulanamadı.');
    const { visitRight, blockedPayment, pendingPayment, failedInvoiceId } = data;
    if (blockedPayment !== undefined && !validMembershipPaymentSummary(blockedPayment)) {
      throw new Error('İncelemedeki üyelik ödemesi doğrulanamadı.');
    }
    if (pendingPayment !== undefined && (!validMembershipPaymentSummary(pendingPayment)
      || typeof (pendingPayment as Partial<PendingMembershipPayment>).canCheck !== 'boolean')) {
      throw new Error('Bekleyen üyelik ödemesi doğrulanamadı.');
    }
    if (failedInvoiceId !== undefined && !validPaymentReference(failedInvoiceId)) {
      throw new Error('Ödeme sonucu doğrulanamadı.');
    }
    const paymentState = blockedPayment ? { blockedPayment }
      : pendingPayment ? { pendingPayment } : failedInvoiceId ? { failedInvoiceId } : {};
    const checkoutState = data.checkoutPaused === true ? { checkoutPaused: true as const } : {};
    if (visitRight !== null && (!uuid(visitRight?.id) || typeof visitRight.group_name !== 'string'
      || !Array.isArray(visitRight.dates) || !visitRight.dates.every((date: unknown) => typeof date === 'string')
      || ![visitRight.booked_date, visitRight.visited_at, visitRight.meeting_time, visitRight.visit_status].every(nullableText)
      || (visitRight.last_closed_visit_id !== undefined && (!uuid(visitRight.last_closed_visit_id)
        || !['NO_SHOW', 'CANCELLED'].includes(visitRight.last_closed_visit_status))))) {
      throw new Error('Ziyaret hakkı doğrulanamadı.');
    }
    if (data.offer === null) {
      const intro = data.introRequest;
      const localAppointment = intro?.localAppointment;
      const kabumiAppointment = intro?.kabumiAppointment;
      if (localAppointment !== undefined && (!validTimestamp(intro.requestedAt) || !validIntroAppointmentSlot(localAppointment))) {
        throw new Error('Tanışma randevusu doğrulanamadı.');
      }
      if (kabumiAppointment !== undefined && (!validTimestamp(intro.requestedAt) || !validKabumiIntroAppointment(kabumiAppointment))) {
        throw new Error('Kabumi randevusu doğrulanamadı.');
      }
      return { mode: 'offer', offer: null, visitRight, ...paymentState, ...checkoutState,
        ...(intro && (intro.requestedAt === null || validTimestamp(intro.requestedAt))
          ? { introRequest: { requestedAt: intro.requestedAt, ...(localAppointment
            ? { localAppointment: { startsAt: localAppointment.startsAt, endsAt: localAppointment.endsAt } } : {}),
            ...(kabumiAppointment ? { kabumiAppointment } : {}) } } : {}),
        ...(data.offerClosed === true ? { offerClosed: true } : {}) };
    }
    const offer = data.offer;
    const prices = ['4_MONTHS', '8_MONTHS', '12_MONTHS'].map(plan => offer?.prices?.[plan]);
    const adminActivation = offer?.activation_status === 'NEW_MEMBER'
      && ['admin-hediye', 'admin-dogrudan', 'admin-uzlastirma'].includes(offer.terms_version);
    const validPrices = prices.every(price => typeof price === 'number' && Number.isFinite(price) && price > 0)
      || (adminActivation && prices.every(price => price === 0));
    if (!uuid(offer?.id) || !['group_name','terms_version','terms_text'].every(key => typeof offer[key] === 'string')
      || !validTimestamp(offer.expires_at)
      || ![null,'NEW_MEMBER','BLOCKED'].includes(offer.activation_status)
      || !(offer.accepted_at === null || validTimestamp(offer.accepted_at))
      || !validPrices) {
      throw new Error('Üyelik teklifi doğrulanamadı.');
    }
    return { mode: 'offer', offer, visitRight, ...paymentState, ...checkoutState };
  },
  async requestMembershipIntroduction(ref?: string): Promise<{ requestedAt: string }> {
    const data = await request('/membership/intro-request', {
      method: 'POST',
      ...(ref ? { body: JSON.stringify({ ref }) } : {}),
    });
    if (!validTimestamp(data?.requestedAt)) throw new Error('Tanışma isteği doğrulanamadı.');
    return { requestedAt: data.requestedAt };
  },
  async getMembershipIntroRequests(after?: string | null, ownerId?: string, requestId: string | null = null,
    appointmentStatus: LocalIntroAppointmentStatus | null = null, groupId: string | null = null): Promise<MembershipIntroQueue> {
    const params = new URLSearchParams();
    if (requestId !== null) params.set('request', requestId);
    if (after) params.set('after', after);
    if (appointmentStatus !== null) params.set('appointmentStatus', appointmentStatus);
    if (groupId) params.set('groupId', groupId);
    const path = (groupId ? '/membership/intro-requests' : '/admin/membership/intro-requests') + (params.size ? '?' + params : '');
    const data = await request(path, undefined, false, ownerId);
    if (data?.enabled === false) return { enabled: false };
    const next = data?.next ?? null;
    const appointmentEnabled = data?.localAppointmentPilot === true || data?.googleAppointments === true;
    if (data?.enabled !== true || !Array.isArray(data.requests) || data.requests.length > 50
      || !data.requests.every(validIntroQueueEntry)
      || ((!appointmentEnabled || requestId === null)
        && data.requests.some((row: MembershipIntroQueueEntry) => row.localAppointment !== undefined))
      || data.requests.some((row: MembershipIntroQueueEntry) => (appointmentEnabled && requestId === null)
        ? row.appointmentStatus === undefined || (appointmentStatus !== null && row.appointmentStatus !== appointmentStatus)
        : row.appointmentStatus !== undefined)
      || (requestId !== null && (data.requests.length > 1 || next !== null
        || (data.requests[0] && data.requests[0].id !== requestId.toLowerCase())))
      || (next !== null && (!uuid(next) || next !== data.requests.at(-1)?.id))) {
      throw new Error('Tanışma istekleri doğrulanamadı.');
    }
    return { enabled: true, requests: data.requests, next,
      ...(data.localAppointmentPilot === true ? { localAppointmentPilot: true } : {}),
      ...(data.googleAppointments === true ? { googleAppointments: true } : {}) };
  },
  async assignIntroAppointmentGroup(requestId: string, groupId: string, ownerId: string) {
    if (![requestId, groupId, ownerId].every(uuid)) throw new Error('Geçerli istek ve grup gerekli.');
    const data = await request('/admin/membership/intro-requests/' + requestId + '/assign-group', {
      method: 'POST', body: JSON.stringify({ groupId }),
    }, false, ownerId);
    if (data?.groupId !== groupId.toLowerCase()) throw new Error('Grup ataması doğrulanamadı.');
  },
  async bookIntroAppointment(requestId: string, start: string, end: string, ownerId: string, google: boolean,
    groupId: string | null): Promise<LocalIntroAppointment> {
    if (!uuid(requestId) || !uuid(ownerId)) throw new Error('Geçerli bir tanışma isteği ve oturum gerekli.');
    const root = groupId ? '/membership/intro-requests/' : '/admin/membership/intro-requests/';
    const data = await request(root + encodeURIComponent(requestId) + '/appointment', {
      method: 'POST', body: JSON.stringify({ start, end, ...(groupId ? { groupId } : {}) }),
    }, false, ownerId);
    const appointment = { id: data?.id, startsAt: data?.startsAt, endsAt: data?.endsAt,
      state: google ? data?.state : 'SCHEDULED', ...(google ? { emailDelivery: data?.emailDelivery } : {}) };
    if ((google ? data?.testOnly === true : data?.testOnly !== true) || !validLocalIntroAppointment(appointment)) {
      throw new Error('Tanışma randevusu doğrulanamadı.');
    }
    return appointment;
  },
  async cancelIntroAppointment(requestId: string, appointmentId: string, ownerId: string, groupId: string | null) {
    if (![requestId, appointmentId, ownerId].every(uuid)) throw new Error('Geçerli bir tanışma randevusu gerekli.');
    const root = groupId ? '/membership/intro-requests/' : '/admin/membership/intro-requests/';
    const data = await request(root + requestId + '/cancel-appointment', {
      method: 'POST', body: JSON.stringify({ appointmentId, ...(groupId ? { groupId } : {}) }),
    }, false, ownerId);
    if (data?.id !== appointmentId || data?.cancelled !== true || !introEmailStates.some(state => state === data.emailDelivery)) {
      throw new Error('Randevu iptali doğrulanamadı.');
    }
    return data.emailDelivery as IntroEmailDelivery;
  },
  async acceptMembershipOffer(offerId: string, termsVersion: string) {
    return await request('/membership/offers/' + encodeURIComponent(offerId) + '/accept', {
      method: 'POST', body: JSON.stringify({ termsVersion }),
    });
  },
  async getMembershipApprovals(groupId: string, visitId?: string): Promise<{ enabled: false } | { enabled: true; admin?: boolean; visits: Array<{
    id: string; name: string; profession: string; visited_at: string; approved: boolean; attendance_verified: boolean;
    verification_available?: boolean;
    offer_status?: VisitOfferStatus | null;
    offer_expires_at?: string | null;
    offer_id?: string | null;
    visit_status?: string;
    visit_close_note?: string | null;
    can_reopen?: boolean | null;
  }> }> {
    return await request('/groups/' + encodeURIComponent(groupId) + '/membership-approvals'
      + (visitId ? '?visit=' + encodeURIComponent(visitId) : ''));
  },
  async getMembershipVisitTasks(ownerId: string, after?: string): Promise<{ enabled: boolean; hasMore: boolean; nextCursor?: string | null; tasks: Array<{
    id: string; name: string; groupId: string; groupName: string; visitedAt: string; attendanceVerified: boolean; offerExpired?: boolean;
  }> }> {
    return await request('/membership/visit-tasks' + (after ? '?after=' + encodeURIComponent(after) : ''), undefined, false, ownerId);
  },
  async getMembershipJourney(groupId: string, after?: string | null): Promise<MembershipJourneyPage> {
    return await request('/groups/' + encodeURIComponent(groupId) + '/membership-journey'
      + (after ? '?after=' + encodeURIComponent(after) : ''));
  },
  async approveMembershipAfterVisit(groupId: string, visitId: string, previousOfferId?: string) {
    return await request('/groups/' + encodeURIComponent(groupId) + '/visitors/' + encodeURIComponent(visitId) + '/membership-approval', {
      method: 'POST', ...(previousOfferId ? { body: JSON.stringify({ previousOfferId }) } : {}),
    });
  },
  async reopenMembershipVisit(groupId: string, visitId: string, outcome: 'NO_SHOW' | 'CANCELLED', note: string) {
    return await request('/groups/' + encodeURIComponent(groupId) + '/visitors/' + encodeURIComponent(visitId) + '/reopen-membership-visit', {
      method: 'POST', body: JSON.stringify({ outcome, note }),
    });
  },
  async verifyMembershipVisit(groupId: string, visitId: string) {
    return await request('/groups/' + encodeURIComponent(groupId) + '/visitors/' + encodeURIComponent(visitId) + '/verify-membership-visit', {
      method: 'POST',
    });
  },
  async getVisitRightPermission(groupId: string, ownerId?: string):
    Promise<{ enabled: false } | { enabled: true; admin: boolean; chair: boolean }> {
    return await request('/groups/' + encodeURIComponent(groupId) + '/visit-rights', undefined, false, ownerId);
  },
  async grantMembershipVisit(groupId: string, email: string) {
    return await request('/groups/' + encodeURIComponent(groupId) + '/visit-rights', {
      method: 'POST', body: JSON.stringify({ email, introConfirmed: true }),
    });
  },
  async bookMembershipVisit(rightId: string, date: string, expectedMeetingTime?: string, expectedLastVisitId?: string) {
    return await request('/membership/visit-rights/' + encodeURIComponent(rightId) + '/book', {
      method: 'POST', body: JSON.stringify({ date, expectedMeetingTime, expectedLastVisitId }),
    });
  },
  async getMembershipIntroTasks(groupId?: string, includeCompleted = false, after?: string | null,
    status?: MembershipIntroTaskStatus): Promise<{
    enabled: boolean;
    tasks: Array<MembershipIntroTask & { remaining_required_birebirs: number; task_status?: MembershipIntroTaskStatus }>;
    hasMemberCards: boolean;
    canCoordinate?: boolean;
    next?: string | null;
  }> {
    const params = new URLSearchParams();
    if (groupId) params.set('groupId', groupId);
    if (includeCompleted) params.set('includeCompleted', 'true');
    if (after) params.set('after', after);
    if (status) params.set('status', status);
    return await request('/membership/intro-tasks' + (params.size ? '?' + params.toString() : ''));
  },
  async getMembershipIntroTask(id: string): Promise<MembershipIntroDetail> {
    return await request('/membership/intro-tasks/' + encodeURIComponent(id));
  },
  async scheduleMembershipIntro(id: string, payload: MembershipIntroSchedule) {
    return await request('/membership/intro-tasks/' + encodeURIComponent(id) + '/schedule', {
      method: 'POST', body: JSON.stringify(payload),
    });
  },
  async completeMembershipIntro(id: string, trainingDelivered: boolean) {
    return await request('/membership/intro-tasks/' + encodeURIComponent(id) + '/complete', {
      method: 'POST', body: JSON.stringify({ trainingDelivered }),
    });
  },
  async scheduleMembershipIntroFollowUp(id: string, payload: MembershipIntroSchedule) {
    return await request('/membership/intro-tasks/' + encodeURIComponent(id) + '/follow-ups', {
      method: 'POST', body: JSON.stringify(payload),
    });
  },
  async completeMembershipIntroFollowUp(id: string, meetingId: string) {
    return await request('/membership/intro-tasks/' + encodeURIComponent(id) + '/follow-ups/' + encodeURIComponent(meetingId) + '/complete', {
      method: 'POST',
    });
  },
  // Auth mocks (extend later)
  // Auth
  async login(email: string, password: string) {
    return await request('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
  },

  /**
   * @deprecated P41/E4N-113: Eski mock token fonksiyonu. Aktif ödeme sözleşmesi payWithSipay, resumePayment ve getPaymentStatus ile yönetilir.
   */
  async getPaymentToken(payload: any) {
    return await request('/payment/get-token', { method: 'POST', body: JSON.stringify(payload) });
  },

  async payWithSipay(payload: any) {
    const result = await request('/payment/pay', { method: 'POST', body: JSON.stringify(payload) });
    if (result?.success !== true || !(result.is3D === true && typeof result.html === 'string' && !!result.html.trim()
        || result.is3D === false && result.recoveryOnly === true)
      || typeof result.invoiceId !== 'string' || !result.invoiceId || typeof result.receiptToken !== 'string' || !result.receiptToken) throw new Error('Ödeme başlatma sonucu doğrulanamadı.');
    return result;
  },
  async resumePayment(requestKey: string) {
    const result = await request('/payment/resume',{method:'POST',body:JSON.stringify({requestKey})});
    if (result?.success !== true || result.recoveryOnly !== true || result.is3D !== false
      || typeof result.invoiceId !== 'string' || !result.invoiceId || typeof result.receiptToken !== 'string' || !result.receiptToken) throw new Error('Ödeme işlem bilgisi doğrulanamadı.');
    return result;
  },
  async getPaymentStatus(invoiceId: string, receiptToken?: string, ownerId?: string) {
    const result = await request('/payment/status', {method:'POST',body:JSON.stringify({invoiceId,receiptToken})},
      false, ownerId);
    if (result?.invoice_id !== invoiceId || !['PENDING','FAILED','SUCCESS','PAID'].includes(result.status)
      || !Number.isFinite(result.amount) || result.amount <= 0
      || (result.membershipReviewRequired !== undefined && (result.membershipReviewRequired !== true || result.paymentVerified !== true
        || result.status !== 'PENDING' || result.action_type !== 'membership'))
      || !['membership','event_registration','visitor_registration'].includes(result.action_type)) throw new Error('Ödeme sonucu doğrulanamadı.');
    return result;
  },

  async requestRegistration(payload: {
    name: string; email: string; password: string; confirmPassword: string; phone: string; profession: string;
    company: string; taxOffice: string; taxNumber: string; billingAddress: string; city: string;
    kvkkConsent: boolean; explicitConsent: boolean; marketingConsent: boolean; token: string | null; ref?: string;
  }): Promise<{ id: string; email: string; nextStep?: 'INTRO_REQUEST' }> {
    return await request('/auth/register', { method: 'POST', body: JSON.stringify(payload) });
  },

  async getReferralPreview(params: { ref?: string; token?: string; referralCode?: string }) {
    const q = new URLSearchParams();
    if (params.ref) q.set('ref', params.ref);
    if (params.token) q.set('token', params.token);
    if (params.referralCode) q.set('referralCode', params.referralCode);
    return await request(`/auth/referral-preview?${q.toString()}`);
  },

  async getMyMembershipReferral() {
    return await request('/user/membership-referral');
  },

  async getAdminMemberReferrals(userId: string) {
    return await request(`/admin/members/${userId}/referrals`);
  },

  async setAdminMemberReferrer(userId: string, referrerId: string | null, reason: string) {
    return await request(`/admin/members/${userId}/set-referrer`, {
      method: 'POST',
      body: JSON.stringify({ referrerId, reason })
    });
  },

  async getMe(token?: string) {
    const headers: any = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return await request('/users/me', { headers });
  },

  async getProfileSettings(owner:string):Promise<ProfileSettings> {
    if(!uuid(owner))throw profileError();
    const saved=await request('/user/profile-settings',undefined,false,owner);
    if(!validProfileSettings(saved,owner))throw profileError();
    return saved;
  },
  async updateMe(data: ProfilePatch, owner?:string, expectedRevision?:string):Promise<ProfileSettings> {
    const actor=profileOwner(owner);
    if(!uuid(actor))throw profileError();
    // Existing screens may hold a full read DTO. Never send role, email or unrelated read fields.
    const body=Object.fromEntries(profileFields.filter(k=>data[k]!==undefined).map(k=>[k,data[k]]));
    const saved=await request('/users/me', {method:'PUT',body:JSON.stringify({...body,...(expectedRevision?{expectedRevision}:{})})},false,actor);
    if(!validProfileSettings(saved,actor)||Object.entries(body).some(([k,v])=>saved[k as keyof ProfileSettings] !== (typeof v==='string'?v.trim()||(k==='profession'?'':null):k==='profession'?'':null)))throw profileError();
    return saved;
  },

  async updateUser(id: string, data: any) {
    const authStorage = localStorage.getItem('auth-storage');
    let token = null;
    if (authStorage) {
      const parsed = JSON.parse(authStorage);
      token = parsed?.state?.token;
    }
    const headers: any = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return await request(`/users/${id}`, { method: 'PUT', headers, body: JSON.stringify(data) });
  },

  // Referrals
  async getReferralsByUser(userId: string) {
    return await request(`/referrals?userId=${encodeURIComponent(userId)}`);
  },
  async _legacy_createReferral(payload: any) {
    return await request('/referrals', { method: 'POST', body: JSON.stringify(payload) });
  },

  // Shuffle & Admin
  async saveShuffle(assignments: Record<string, string[]>, expectedRevision?: string) {
    const result=await request('/shuffle/save', { method: 'POST', body: JSON.stringify({ assignments,expectedRevision }) });
    if(result?.success!==true)throw new Error('Dağıtım kaydı doğrulanamadı. Güncel kayıtları kontrol edin.');
    return result;
  },
  async moveMember(userId: string, groupId: string) {
    const result=await request('/admin/move-member', { method: 'POST', body: JSON.stringify({ userId, groupId }) });
    if(result?.success!==true)throw new Error('Taşıma sonucu doğrulanamadı.');
    return result;
  },
  async assignRole(userId: string, role: string, groupTitle?: string, contextId?: string, type?: 'GROUP' | 'POWER_TEAM') {
    return await request('/admin/assign-role', { method: 'POST', body: JSON.stringify({ userId, role, groupTitle, contextId, type }) });
  },
  async assignGroupPresident(groupId: string, userId: string, expectedUserId: string | null) {
    const result = await request(`/admin/groups/${groupId}/president`, {
      method: 'PUT', body: JSON.stringify({ userId, expectedUserId }),
    });
    if (result?.success !== true || result.groupId !== groupId || result.userId !== userId) {
      throw new Error('Başkan ataması doğrulanamadı. Listeyi yenileyin.');
    }
  },
  async restoreGroupMembership(userId: string, groupId: string, ownerId: string) {
    const result = await request(`/admin/membership/members/${userId}/restore`, {
      method: 'POST', body: JSON.stringify({ groupId }),
    }, false, ownerId);
    if (result?.groupId !== groupId || typeof result.created !== 'boolean') {
      throw new Error('Üyelik kaydı doğrulanamadı. Listeyi yenileyin.');
    }
    return result.created;
  },
  async assignGroupResponsibility(groupId: string, userId: string, groupTitle: string, expectedUserId: string | null) {
    return await request(`/groups/${groupId}/responsibilities`, { method: 'PUT',
      body: JSON.stringify({ userId, groupTitle, expectedUserId }) });
  },
  async assignGroupCoordinator(ownerId: string, groupId: string, userId: string, expectedUserId: string | null) {
    const result = await request('/admin/groups/' + encodeURIComponent(groupId) + '/one-to-one-coordinator', {
      method: 'PUT', body: JSON.stringify({ userId, expectedUserId }),
    }, false, ownerId);
    if (result?.success !== true || result.groupId !== groupId || result.userId !== userId) {
      throw new Error('Koordinatör ataması doğrulanamadı. Listeyi kontrol edin.');
    }
  },
  async clearGroupPresident(groupId:string,userId:string){
    const result=await request(`/admin/groups/${groupId}/president`,{method:'DELETE',body:JSON.stringify({userId})});
    if(result?.success!==true||result?.cleared!==true||result?.groupId!==groupId||result?.userId!==userId)throw new Error('Başkan ataması sonucu doğrulanamadı. Listeyi kontrol edin.');
    return result;
  },
  async clearGroupLeadership(groupId:string,userId:string,groupTitle:string){
    if(groupTitle==='PRESIDENT')return this.clearGroupPresident(groupId,userId);
    const result=await request(`/admin/groups/${groupId}/leadership`,{method:'DELETE',body:JSON.stringify({userId,groupTitle})});
    if(result?.success!==true||result?.cleared!==true||result?.groupId!==groupId||result?.userId!==userId||result?.groupTitle!==groupTitle)throw new Error('Görevden alma sonucu doğrulanamadı. Listeyi kontrol edin.');
    return result;
  },

  // Admin Reports
  async getAdminStats() {
    return await request('/reports/stats');
  },
  async getAdminCharts() {
    return await request('/reports/charts');
  },

  // Professions
  async getProfessions(query?: string) {
    return await request(`/professions?q=${query || ''}`);
  },
  async createProfession(payload: { name: string, category: string, status?: string }) {
    return await request('/professions', { method: 'POST', body: JSON.stringify(payload) });
  },
  async updateProfession(id: string, payload: { name: string, category: string, status?: string }) {
    return await request(`/professions/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },
  async deleteProfession(id: string) {
    return await request(`/professions/${id}`, { method: 'DELETE' });
  },
  async getAdminGroupStats() {
    return await request('/groups');
  },

  /**
   * @deprecated P41/E4N-113: Eski mock bilet istatistikleri fonksiyonu. Aktif bilet sayıları GET /api/events ve GET /api/events/:id (attendee_count, user_tickets) ile sunulur.
   */
  async getTicketStats() {
    return await request('/tickets/stats');
  },

  // Public Endpoints
  async searchPublicMembers(query: string) {
    try {
      return await request(`/public/members/search?q=${encodeURIComponent(query)}`);
    } catch {
      return [];
    }
  },
  async getPublicMember(id: string) {
    try {
      return await request(`/public/members/${id}`);
    } catch {
      return null;
    }
  },

  async getTickets() {
    return await request('/tickets');
  },
  async createTicket(payload: { subject: string, message: string, requestKey?: string }) {
    return await request('/tickets', { method: 'POST', body: JSON.stringify(payload) });
  },
  async getTicketDetails(id: string) {
    return await request(`/tickets/${id}`);
  },
  async replyTicket(id: string, message: string, requestKey?: string) {
    const result = await request(`/tickets/${id}/messages`, { method: 'POST', body: JSON.stringify({ message, requestKey }) });
    if (result?.success !== true || result.ticket_id !== id || typeof result.message_id !== 'string' || !result.message_id
      || !['OPEN','ANSWERED'].includes(result.status)) throw new Error('Destek yanıtı doğrulanamadı.');
    return result;
  },
  async updateTicketStatus(id: string, status: 'OPEN' | 'CLOSED', requestKey?: string) {
    const result = await request(`/tickets/${id}/status`, { method: 'PUT', body: JSON.stringify({ status, requestKey }) });
    if (result?.success !== true || result.ticket_id !== id || result.status !== status) throw new Error('Talep durumu doğrulanamadı.');
    return result;
  },

  async getAdminGeoStats() {
    // Basic aggregation on client side or mock for now as we don't have a dedicated Geo endpoint yet
    // Could use a new endpoint /reports/geo
    return [
      { name: 'İstanbul', value: 45 },
      { name: 'Ankara', value: 25 },
      { name: 'İzmir', value: 15 },
      { name: 'Bursa', value: 10 },
      { name: 'Antalya', value: 5 },
    ];
  },

  async getAdminBlogs(owner:string){return cmsResult(await request('/admin/blogs',undefined,false,owner).catch(e=>{throw cmsError(e);}),owner,true).blogs;},
  async getPublicBlogs(){return await request('/blogs');},
  async getBlogOptions(owner:string):Promise<CmsOptions>{
    const value=await request('/admin/blog-options',undefined,false,owner).catch(e=>{throw cmsError(e);});
    if(value?.version!==1||value.ownerId!==owner||!Array.isArray(value.authors)||!Array.isArray(value.posts)||value.authors.some((a:{id:string;name:string})=>!uuid(a.id)||typeof a.name!=='string')||value.posts.some((p:{id:string;slug:string;title:string})=>!uuid(p.id)||typeof p.slug!=='string'||typeof p.title!=='string'))throw new Error('İçerik seçenekleri doğrulanamadı.');
    return value;
  },
  async uploadBlogImage(file:File,owner:string):Promise<{url:string;width:number;height:number}>{
    const body=new FormData();body.append('image',file);
    const value=await request('/admin/blog-images',{method:'POST',body},false,owner).catch(e=>{throw cmsError(e);});
    if(value?.version!==1||value.ownerId!==owner||typeof value.image?.url!=='string'||!value.image.url.startsWith('https://')||!Number.isInteger(value.image.width)||!Number.isInteger(value.image.height))throw new Error('Kapak yükleme yanıtı doğrulanamadı.');
    return value.image;
  },
  async getPublicBlog(slug:string){return await request('/blogs/'+encodeURIComponent(slug));},
  async getAdminBlog(id:string,owner:string){return cmsResult(await request('/admin/blogs/'+id,undefined,false,owner).catch(e=>{throw cmsError(e);}),owner).blog;},
  async saveAdminBlog(id:string|null,data:Partial<CmsBlog>,owner:string,reviewConfirmed=false){return cmsResult(await request('/admin/blogs'+(id?'/'+id:''),{method:id?'PUT':'POST',body:JSON.stringify(cmsPayload(data,reviewConfirmed))},false,owner).catch(e=>{throw cmsError(e);}),owner).blog;},
  async archiveAdminBlog(blog:CmsBlog,owner:string){return cmsResult(await request('/admin/blogs/'+blog.id+'/archive',{method:'POST',body:JSON.stringify({revision:blog.revision})},false,owner),owner).blog;},
  // Events (admin-only)
  async getMeetingCalendar() {
    return await request('/meeting-calendar');
  },
  async getPublicEvents() {
    return await request('/events');
  },
  async getEvents() {
    return await request('/events?mode=admin');
  },
  async getEvent(id: string) {
    return await request(`/events/${id}`);
  },
  async createEvent(payload: any) {
    return await request('/events', { method: 'POST', body: JSON.stringify(payload) });
  },
  async updateEvent(id: string, payload: any) {
    return await request(`/events/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },
  async deleteEvent(id: string) {
    return await request(`/events/${id}`, { method: 'DELETE' });
  },
  async registerForEvent(eventId: string, payload?: any) {
    const saved = await request(`/events/${eventId}/register`, {
      method: 'POST', body: JSON.stringify(payload ?? {})
    });
    if (!saved || saved.version !== 1 || saved.success !== true || saved.eventId !== eventId
      || typeof saved.ownerId !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(saved.ownerId)
      || typeof saved.replayed !== 'boolean' || typeof saved.ticket_needed !== 'boolean'
      || saved.price == null || !['string','number'].includes(typeof saved.price) || !Number.isFinite(Number(saved.price)) || Number(saved.price) < 0
      || !(saved.ticket_payment_status === null || typeof saved.ticket_payment_status === 'string')) throw new Error('Etkinlik kayıt yanıtı geçersiz. Mevcut kaydınızı kontrol edin.');
    return saved;
  },
  async getGroups() {
    return await request('/groups');
  },
  async getGroup(id: string) {
    return await request(`/groups/${id}`);
  },
  async getPowerTeams() {
    return await request('/power-teams');
  },
  async createGroup(payload: any) {
    return savedGroup(await request('/groups', { method: 'POST', body: JSON.stringify(payload) }), payload.id);
  },
  async deleteGroup(id: string) {
    return await request(`/groups/${id}`, { method: 'DELETE' });
  },
  async updateGroup(id: string, payload: any) {
    return savedGroup(await request(`/groups/${id}`, { method: 'PUT', body: JSON.stringify(payload) }), id);
  },
  async getGroupMembers(groupId: string) {
    return await request(`/groups/${groupId}/members`);
  },
  async getCalendar(userId: string) {
    return await request(`/calendar?userId=${encodeURIComponent(userId)}`);
  },
  async getUserByEmail(email: string) {
    const rows = await request(`/users/by-email?email=${encodeURIComponent(email)}`);
    return Array.isArray(rows) ? rows[0] : null;
  },
  async getUserPowerTeams(userId: string) {
    return await request(`/user/power-teams?userId=${encodeURIComponent(userId)}`);
  },


  async getPowerTeamMembers(powerTeamId: string) {
    return await request(`/power-teams/${powerTeamId}/members`);
  },

  async getNetwork() {
    let token = null;
    const authStorage = localStorage.getItem('auth-storage');
    if (authStorage) {
      const parsed = JSON.parse(authStorage);
      token = parsed?.state?.token;
    }

    const headers: any = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;

    return await request('/user/friends', { headers });
  },




  async getMembers() {
    return await request('/admin/members');
  },
  async sendInviteLink(email: string) {
    return await request('/admin/invite', { method: 'POST', body: JSON.stringify({ email }) });
  },



  async getPayments(year: number) {
    try {
      return this._mockPayments.filter(p => p.year === year);
    } catch { return []; }
  },

  async updatePayment(id: string, payload: any) {
    const existingIndex = this._mockPayments.findIndex(p => p.id === id);
    if (existingIndex >= 0) {
      this._mockPayments[existingIndex] = { ...this._mockPayments[existingIndex], ...payload };
      return this._mockPayments[existingIndex];
    } else {
      const newPayment = { id, ...payload };
      this._mockPayments.push(newPayment);
      return newPayment;
    }
  },

  // Mock Meetings
  _mockMeetings: [
    { id: '1', group_id: '1', date: '2023-11-20', topic: 'Haftalık Toplantı', attendees_count: 18, total_members: 20 },
    { id: '2', group_id: '1', date: '2023-11-13', topic: 'Misafir Günü', attendees_count: 19, total_members: 20 },
    { id: '3', group_id: '1', date: '2023-11-06', topic: 'Networking Eğitimi', attendees_count: 15, total_members: 19 },
    { id: '4', group_id: '1', date: '2023-10-30', topic: 'Haftalık Toplantı', attendees_count: 17, total_members: 19 },
  ] as any[],

  async getGroupMeetings(groupId: string) {
    const events = await request(`/groups/${groupId}/events`);
    if (!Array.isArray(events) || events.some(e => !e || typeof e !== 'object' || Array.isArray(e))) {
      throw new Error('Invalid group meetings response');
    }
    const count = (value: unknown): number | null => {
      if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return null;
      const parsed = Number(value);
      return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
    };
    return events.map((e: any) => ({
      ...e,
      topic: e.title,
      date: e.start_at,
      attendees_count: count(e.attendees_count),
      total_members: count(e.total_members)
    }));
  },

  async getGroupActivities(groupId: string) {
    return await request(`/groups/${groupId}/activities`);
  },

  async getMeetingAttendance(meetingId: string) {
    const rows = await request(`/events/${meetingId}/attendance`);
    if (!Array.isArray(rows) || rows.some(row => !row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id || row.event_id !== meetingId)) {
      throw new Error('Invalid meeting attendance response');
    }
    return rows;
  },

  async removeEventParticipant(eventId: string, userId: string) {
    return await request(`/admin/events/${eventId}/attendance/${userId}`, { method: 'DELETE' });
  },

  async updateMember(id: string, payload: any) {
    return await request(`/users/${id}`, { method: 'PUT', body: JSON.stringify(payload) });
  },

  async forgotPassword(email: string) {
    return await request('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
  },

  async createPassword(payload: any) {
    return await request('/auth/create-password', { method: 'POST', body: JSON.stringify(payload) });
  },

  async searchMembers(filters: { name?: string; profession?: string; city?: string }) {
    const params = new URLSearchParams();
    if (filters.name) params.append('name', filters.name);
    if (filters.profession) params.append('profession', filters.profession);
    if (filters.city) params.append('city', filters.city);

    return await request(`/users?${params.toString()}`);
  },

  async requestJoinGroup(userId: string, groupId: string) {
    return await request(`/groups/${groupId}/join`, { method: 'POST' });
  },

  async requestJoinPowerTeam(userId: string, ptId: string) {
    return await request(`/power-teams/${ptId}/join`, { method: 'POST' });
  },

  async updateGroupMemberStatus(groupId: string, userId: string, status: string) {
    let token = null;
    try {
      const storage = JSON.parse(localStorage.getItem('auth-storage') || '{}');
      token = storage.state?.token;
    } catch (e) { }
    const headers: any = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const result=await request(`/groups/${groupId}/members/${userId}`, { method: 'PUT', body: JSON.stringify({ status }), headers });
    if(result?.group_id!==groupId||result?.user_id!==userId||result?.status!==status)throw new Error('Grup üye sonucu doğrulanamadı.');
    return result;
  },

  async updatePowerTeamMemberStatus(ptId: string, userId: string, status: string) {
    let token = null;
    try {
      const storage = JSON.parse(localStorage.getItem('auth-storage') || '{}');
      token = storage.state?.token;
    } catch (e) { }
    const headers: any = {};
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const result=await request(`/power-teams/${ptId}/members/${userId}`, { method: 'PUT', body: JSON.stringify({ status }), headers });
    if(result?.power_team_id!==ptId||result?.user_id!==userId||result?.status!==status)throw new Error('Lonca üye sonucu doğrulanamadı.');
    return result;
  },

  async deleteMember(id: string) {
    return await request(`/admin/members/${id}`, { method: 'DELETE' });
  },

  async deleteGroupMember(groupId: string, userId: string, reason?: { category?: string; note?: string }) {
    const result=await request(`/groups/${groupId}/members/${userId}`, {
      method: 'DELETE',
      headers: reason ? { 'Content-Type': 'application/json' } : undefined,
      body: reason ? JSON.stringify({
        reason_category: reason.category,
        reason_note: reason.note
      }) : undefined
    });
    if(result?.success!==true||result?.removed!==true||result?.groupId!==groupId||result?.userId!==userId)throw new Error('Grup üye sonucu doğrulanamadı. Listeyi yenileyip sonucu kontrol edin.');
    return result;
  },

  async deletePowerTeamMember(ptId: string, userId: string) {
    const result=await request(`/power-teams/${ptId}/members/${userId}`, { method: 'DELETE' });
    if(result?.success!==true||result?.removed!==true||result?.powerTeamId!==ptId||result?.userId!==userId)throw new Error('Lonca üye sonucu doğrulanamadı.');
    return result;
  },

  async getUserGroups(userId: string) {
    return await request(`/user/groups?userId=${encodeURIComponent(userId)}`);
  },
  async getUserGroupRequests(userId: string) {
    return await request(`/user/group-requests`);
  },
  async getUserPowerTeamRequests(userId: string) {
    return await request(`/user/power-team-requests`);
  },
  async getGroupReferrals(groupId: string) {
    return await request(`/groups/${groupId}/referrals`);
  },
  async getGroupEvents(groupId: string) {
    return await request(`/groups/${groupId}/events`);
  },
  async getPowerTeamReferrals(teamId: string) {
    return await request(`/power-teams/${teamId}/referrals`);
  },
  /**
   * @deprecated P41/E4N-113: Eski mock lonca etkinlik fonksiyonu. Aktif lonca etkinlikleri GET /api/events üzerinden power_team_id filtresi ile listelenir.
   */
  async getPowerTeamEvents(teamId: string) {
    return await request(`/power-teams/${teamId}/events`);
  },
  // LMS APIs
  async lmsCourses() { return await request('/lms/courses'); },
  async lmsGetCourses() { return await request('/lms/courses'); },
  async lmsCourseDetail(courseId: string) { return await request(`/lms/courses/${courseId}`); },
  async lmsCreateCourse(payload: any) { return await request('/lms/courses', { method: 'POST', body: JSON.stringify(payload) }); },
  async lmsUpdateCourse(courseId: string, payload: any) { return await request(`/lms/courses/${courseId}`, { method: 'PUT', body: JSON.stringify(payload) }); },
  async lmsDeleteCourse(courseId: string) { return await request(`/lms/courses/${courseId}`, { method: 'DELETE' }); },
  async lmsEnrollCourse(courseId: string) { return await request(`/lms/courses/${courseId}/enroll`, { method: 'POST' }); },
  async lmsCourseLessons(courseId: string) { return await request(`/lms/courses/${courseId}/lessons`); },
  async lmsCreateLesson(courseId: string, payload: any) { return await request(`/lms/courses/${courseId}/lessons`, { method: 'POST', body: JSON.stringify(payload) }); },
  async lmsUpdateLesson(lessonId: string, payload: any) { return await request(`/lms/lessons/${lessonId}`, { method: 'PUT', body: JSON.stringify(payload) }); },
  async lmsDeleteLesson(lessonId: string) { return await request(`/lms/lessons/${lessonId}`, { method: 'DELETE' }); },
  async lmsLessonMaterials(lessonId: string) { return await request(`/lms/lessons/${lessonId}/materials`); },
  async lmsCreateMaterial(lessonId: string, payload: any) { return await request(`/lms/lessons/${lessonId}/materials`, { method: 'POST', body: JSON.stringify(payload) }); },
  async lmsDeleteMaterial(materialId: string) { return await request(`/lms/materials/${materialId}`, { method: 'DELETE' }); },
  async lmsExams() { return await request('/lms/exams'); },
  async lmsSaveExam(exam: any) { return await request('/lms/exams', { method: 'POST', body: JSON.stringify(exam) }); },
  async lmsDeleteExam(id: string) { return await request(`/lms/exams/${id}`, { method: 'DELETE' }); },
  async lmsCourseExams(courseId: string) { return await request(`/lms/courses/${courseId}/exams`); },
  async lmsExamQuestions(examId: string) { return await request(`/lms/exams/${examId}/questions`); },
  async lmsSubmitAttempt(examId: string, payload: any) { return await request(`/lms/exams/${examId}/attempts`, { method: 'POST', body: JSON.stringify(payload) }); },
  async lmsExamAttempts(examId: string) { return await request(`/lms/exams/${examId}/attempts`); },

  // Memberships
  async getMemberships() { return await request('/memberships'); },
  async extendMembership(userId: string, months?: number, endDate?: string, planName?: string) {
    return await request('/memberships/extend', { method: 'POST', body: JSON.stringify({ userId, months, endDate, planName }) });
  },
  async remindMembership(userId: string) {
    return await request(`/memberships/${userId}/remind`, { method: 'POST' });
  },
  async createMembership(payload: any) { return await request('/memberships', { method: 'POST', body: JSON.stringify(payload) }); },
  async updateMembership(id: string, payload: any) { return await request(`/memberships/${id}`, { method: 'PUT', body: JSON.stringify(payload) }); },

  // Documents
  async getDocuments() {
    return await request('/documents');
  },
  async uploadDocument(payload: any) {
    return await request('/documents', { method: 'POST', body: JSON.stringify(payload) });
  },
  async deleteDocument(id: string) {
    return await request(`/documents/${id}`, { method: 'DELETE' });
  },

  // Visitors
  async getGroupVisitors(groupId: string) {
    return await request(`/groups/${groupId}/visitors`);
  },
  async getGroupStats(groupId: string) {
    return await request(`/groups/${groupId}/stats`);
  },
  async getFreeVisits() {
    return await request('/user/free-visits');
  },
  async requestGroupVisitor(groupId: string, notes?: string) {
    return await request('/user/request-visitor', {
      method: 'POST',
      body: JSON.stringify({ groupId, notes })
    });
  },
  async getChampions() {
    return await request('/champions');
  },
  async getVisitorsByUser(userId: string) {
    return await request(`/user/visitors?userId=${encodeURIComponent(userId)}`);
  },
  async createVisitor(payload: any) {
    return await request('/visitors', { method: 'POST', body: JSON.stringify(payload) });
  },
  async createMember(payload: any) {
    return await request('/admin/members', { method: 'POST', body: JSON.stringify(payload) });
  },
  async convertVisitorToMember(visitorId: string, company: string, tax_number: string, tax_office: string, billing_address: string) {
    return await request(`/visitors/${visitorId}/convert`, { method: 'POST', body: JSON.stringify({company,tax_number,tax_office,billing_address}) });
  },
  async getPowerTeamSynergy(teamId: string) {
    return await request(`/power-teams/${teamId}/synergy`);
  },
  async getUserById(id: string):Promise<UserDetailSnapshot> {
    const owner=JSON.parse(localStorage.getItem('auth-storage')||'null')?.state?.user?.id;
    if(typeof owner!=='string'||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id))throw new Error('Geçersiz profil bağlamı');
    const data=await request(`/users/${id}`);
    if(!validUserDetail(data,owner,id))throw new Error('Profil yanıtı doğrulanamadı. Tekrar deneyin.');
    return data;
  },
  async getOneToOnes(userId: string) {
    if(!userId?.trim()) throw new Error('Missing activity user');
    const rows = await request('/one-to-ones');
    if (!Array.isArray(rows) || rows.some((row: any)=>!validMeetingRow(row) || (row.requester_id!==userId && row.partner_id!==userId))) throw new Error('Invalid activity list');
    // Requests are scheduling intent, not completed performance/report activities.
    return rows.filter((row: any)=>row.record_kind==='ACTIVITY' && row.status==='COMPLETED');
  },
  async logCompletedMeeting(payload: {requestId:string;senderId:string;partnerId:string;meetingDate:string;notes:string}) {
    const {senderId,...body}=payload;
    const row=await request('/one-to-ones',{method:'POST',body:JSON.stringify(body)});
    if(!validMeetingRow(row) || row.id!==payload.requestId || row.requester_id!==senderId || row.partner_id!==payload.partnerId
        || row.status!=='COMPLETED' || row.notes!==payload.notes.trim() || Date.parse(row.meeting_date)!==Date.parse(payload.meetingDate)) throw new Error('Unconfirmed completed activity');
    return row;
  },
  async getEducationByUser(userId: string) {
    return await request(`/users/${userId}/education`);
  },
  async getUserAttendance(userId: string) {
    return await request(`/users/${userId}/attendance`);
  },

  async requestFriendship(requesterId: string, targetId: string, note?: string) {
    return await request('/user/friends/request', { method: 'POST', body: JSON.stringify({ targetId, note }) });
  },
  async acceptFriendship(userId: string, senderId: string) {
    return await request(`/user/friends/request/${senderId}/accept`, { method: 'POST' });
  },
  async rejectFriendship(userId: string, senderId: string) {
    return await request(`/user/friends/request/${senderId}/reject`, { method: 'POST' });
  },
  async getAdminPowerTeamSettings(owner:string):Promise<PowerTeamSettings[]> {
    const row=await request('/admin/power-team-settings');
    if (!row || row.settingsVersion!==1 || row.ownerId!==owner.toLowerCase() || !Array.isArray(row.teams) || row.teams.length>1000
      || !row.teams.every(validPowerTeam) || new Set(row.teams.map((t:PowerTeamSettings)=>t.id)).size!==row.teams.length) throw new Error('Lonca listesi doğrulanamadı.');
    return row.teams;
  },
  async createPowerTeam(payload: { id?:string,name: string, description?: string },owner?:string) {
    return confirmedPowerTeam(await request('/power-teams', { method: 'POST', body: JSON.stringify(payload) }),payload,owner,payload.id);
  },
  async updatePowerTeam(id: string, payload: Partial<PowerTeamSettings>,owner?:string) {
    return confirmedPowerTeam(await request(`/power-teams/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),payload,owner,id);
  },
  async deletePowerTeam(id: string) {
    return await request(`/power-teams/${id}`, { method: 'DELETE' });
  },

  /**
   * @deprecated P41/E4N-113: Eski mock toplantı raporu fonksiyonu. Grup toplantı yoklaması ve katılımı GET/POST /api/group-meetings/:id/attendance ile yönetilir.
   */
  async submitMeetingReport(payload: any) {
    return await request('/events/report', { method: 'POST', body: JSON.stringify(payload) });
  },

  async getNotifications(userId: string) {
    return await request('/notifications');
  },
  async markNotificationRead(id: string) {
    await request(`/notifications/${id}/read`, { method: 'PUT' });
    return { success: true };
  },


  // Email Configuration
  async getEmailConfigs() {
    return await request('/admin/email-config');
  },
  async createEmailConfig(payload: any) {
    return await request('/admin/email-config', { method: 'POST', body: JSON.stringify(payload) });
  },
  async activateEmailConfig(id: string) {
    return await request(`/admin/email-config/${id}/activate`, { method: 'PUT' });
  },
  async deleteEmailConfig(id: string) {
    return await request(`/admin/email-config/${id}`, { method: 'DELETE' });
  },
  async testEmailConfig(email: string) {
    return await request('/admin/email-config/test', { method: 'POST', body: JSON.stringify({ email }) });
  },

  async getTrafficLightReport() {
    return await request('/reports/traffic-lights');
  },
  async getAttendanceReport() {
    return await request('/reports/attendance-stats');
  },
  async getScoreLedger(params?: { userId?: string; period?: string; sourceKind?: string; lookbackMonths?: number }) {
    const search = new URLSearchParams();
    if (params?.userId) search.set('userId', params.userId);
    if (params?.period) search.set('period', params.period);
    if (params?.sourceKind) search.set('sourceKind', params.sourceKind);
    if (params?.lookbackMonths) search.set('lookbackMonths', String(params.lookbackMonths));
    const qs = search.toString();
    return await request(`/reports/score-ledger${qs ? `?${qs}` : ''}`);
  },
  async getScoreReconciliation(userId?: string) {
    const qs = userId ? `?userId=${encodeURIComponent(userId)}` : '';
    return await request(`/reports/score-reconciliation${qs}`);
  },
  async getMonthlyScores(params?: { period?: string; groupId?: string }) {
    const search = new URLSearchParams();
    if (params?.period) search.set('period', params.period);
    if (params?.groupId) search.set('groupId', params.groupId);
    const qs = search.toString();
    return await request(`/reports/monthly-scores${qs ? `?${qs}` : ''}`);
  },
  async finalizePeriod(period: string) {
    return await request('/reports/finalize-period', { method: 'POST', body: JSON.stringify({ period }) });
  },
  async adjustMemberScore(data: { userId: string; period: string; points: number; reason: string }) {
    return await request('/reports/score-adjustment', { method: 'POST', body: JSON.stringify(data) });
  },
  async getScorecard(userId: string = 'me') {
    return await request(`/reports/scorecard/${encodeURIComponent(userId)}`);
  },
  async evaluateLowScoreRemovals(params: { periodKey: string; threshold?: number; groupId?: string }) {
    const search = new URLSearchParams();
    search.set('periodKey', params.periodKey);
    if (params.threshold) search.set('threshold', String(params.threshold));
    if (params.groupId) search.set('groupId', params.groupId);
    return await request(`/reports/low-score-evaluations?${search.toString()}`);
  },
  async applyLowScoreRemovals(data: { periodKey: string; threshold?: number; groupId?: string; exemptUserIds?: string[]; reasonNote?: string }) {
    return await request('/reports/apply-low-score-removals', { method: 'POST', body: JSON.stringify(data) });
  },

  // Meeting Requests (One-to-Ones)
  async getMyMeetingRequests(userId: string) {
    if (!userId?.trim()) throw new Error('Missing meeting user');
    const rows = await request('/one-to-ones');
    if (!Array.isArray(rows) || rows.some((r: any) => !validMeetingRow(r)
        || (r.requester_id !== userId && r.partner_id !== userId))) throw new Error('Invalid meeting list');
    return rows.map((r: any) => ({
      id: r.id, topic: r.notes || 'Birebir Görüşme', proposedTime: r.meeting_date,
      created_at: r.created_at, status: r.status,
      senderName: r.requester_name, receiverName: r.partner_name,
      receiverId: r.partner_id, senderId: r.requester_id,
      recordKind: r.record_kind ?? 'ACTIVITY'
    }));
  },
  async updateMeetingStatus(id: string, status: string) {
    if (!id?.trim() || !['ACCEPTED','REJECTED'].includes(status)) throw new Error('Invalid meeting action');
    const row = await request(`/one-to-ones/${encodeURIComponent(id)}/status`, { method: 'PUT', body: JSON.stringify({ status }) });
    if (!validMeetingRow(row) || row.id !== id || row.status !== status) throw new Error('Unconfirmed meeting status');
    return { success: true, data: row };
  },

  async getMessages(userId: string, friendId: string) {
    return await request(`/messages/${friendId}`);
  },
  async getConversations(userId: string) {
    return await request(`/messages/conversations`);
  },
  async sendMessage(senderId: string, receiverId: string, content: string) {
    return await request(`/messages/${receiverId}`, { method: 'POST', body: JSON.stringify({ content }) });
  },

  async submitPublicVisitorApplication(payload: any) {
    return await request('/visitors/apply', { method: 'POST', body: JSON.stringify(payload) });
  },
  async sendVisitorInvite(payload: { email: string, origin: string }) {
    return await request('/visitor-invite', { method: 'POST', body: JSON.stringify(payload) });
  },
  async verifyVisitorInvite(token: string) {
    try {
      return await request(`/visitor-invite/verify?token=${encodeURIComponent(token)}`);
    } catch (error: any) {
      if (error?.status === 400 && typeof error.responseBody === 'string') {
        let body;
        try { body = JSON.parse(error.responseBody); } catch { /* Reject malformed error responses. */ }
        if (body?.code === 'INVALID_INVITE' && body.valid === false && typeof body.error === 'string') return body;
      }
      throw error;
    }
  },
  async getPublicVisitors() {
    return await request('/admin/public-visitors');
  },
  async getWaitingIntroCandidates(): Promise<{ candidates: { id: string; name: string; email: string; phone?: string | null; createdAt: string }[] }> {
    return await request('/admin/membership/intro-candidates');
  },
  async getUnlinkedMembers(): Promise<{ members: { id: string; name: string; email: string; groupId: string; groupName: string; subscribed: boolean }[] }> {
    return await request('/admin/membership/unlinked-members');
  },
  async openIntroRequestFor(userId: string) {
    return await request(`/admin/membership/intro-candidates/${encodeURIComponent(userId)}/request`, { method: 'POST' });
  },
  async placeCandidateAsMember(userId: string, groupId: string, plan: string) {
    return await request(`/admin/membership/candidates/${encodeURIComponent(userId)}/place-member`, { method: 'POST', body: JSON.stringify({ groupId, plan }) });
  },
  async getKabumiAccount(): Promise<{ enabled: boolean; eligible?: boolean; status?: 'none' | 'account' | 'calendar' | 'unknown'; kabumiUrl?: string }> {
    return await request('/me/kabumi');
  },
  async createKabumiLink(): Promise<{ url: string }> {
    return await request('/me/kabumi/link', { method: 'POST' });
  },
  async getKabumiBookings(before?: string): Promise<KabumiBookingPage> {
    return await request('/admin/kabumi/bookings' + (before ? '?before=' + encodeURIComponent(before) : ''));
  },
  async updatePublicVisitorStatus(id: string, status: string, groupId?: string, formData?: any) {
    return await request(`/admin/public-visitors/${id}/status`, { method: 'PUT', body: JSON.stringify({ status, group_id: groupId, form_data: formData }) });
  },
  async deletePublicVisitor(id: string) {
    return await request(`/admin/public-visitors/${id}`, { method: 'DELETE' });
  },
  async getFriendRequests(userId: string) { // Incoming
    return await request('/user/friends/requests?type=incoming');
  },
  async checkFriendship(userId: string, targetId: string) {
    const res = await request(`/user/friends/check/${targetId}`);
    return res.status; // FRIEND, PENDING_SENT, PENDING_RECEIVED, NONE
  },
  async submitAttendance(payload: any) {
    return await request('/events/attendance', { method: 'POST', body: JSON.stringify(payload) });
  },
  async getAttendanceSubstitutes(groupId: string) {
    return await request(`/groups/${groupId}/substitutes`);
  },
  /**
   * @deprecated P41/E4N-113: Eski ayrı shuffle bildirimi fonksiyonu. Bildirimler E4N-101 (P29) gereği POST /api/shuffle/save yürütüldüğünde atomik olarak iletilir.
   */
  async notifyMembersOfShuffle(items: Record<string, string[]>) {
    return await request('/shuffle/notify', { method: 'POST', body: JSON.stringify({ items }) });
  },
  async requestMeeting(payload: any) {
    const row = await request('/one-to-ones/request', { method: 'POST', body: JSON.stringify(payload) });
    if (!validMeetingRow(row) || !['PENDING', 'ACCEPTED', 'REJECTED'].includes(row.status)
        || row.id !== payload.requestId || row.partner_id !== payload.receiverId
        || row.requester_id !== payload.senderId || row.notes !== payload.topic.trim()
        || Date.parse(row.meeting_date) !== Date.parse(payload.proposedTime)) throw new Error('Unconfirmed meeting request');
    return row;
  },
  async createReferral(payload: any) {
    return await request('/referrals', { method: 'POST', body: JSON.stringify(payload) });
  },
  async updateReferral(id: string, payload: { status?: string; amount?: number }) {
    const row = await request(`/referrals/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(payload) });
    if (!row || row.id !== id || row.status !== payload.status || typeof row.receiver_id !== 'string'
        || payload.amount !== undefined && Number(row.amount) !== payload.amount) throw new Error('Referans sonucu doğrulanamadı.');
    return row;
  },
  // System Settings
  async getSystemSettings() {
    return await request('/admin/system-settings');
  },
  async updateSystemSetting(key: string, value: string) {
    return await request('/admin/system-settings', { method: 'POST', body: JSON.stringify({ key, value }) });
  },
  async sendMembershipInvite(visitorId: string) {
    return await request(`/admin/visitors/${visitorId}/send-membership-invite`, { method: 'POST' });
  },
  async deleteVisitorGroup(id: string) {
    return await request(`/admin/visitors/${id}`, { method: 'DELETE' });
  },
  async getAccountingPayments() {
    return await request('/admin/accounting/payments');
  },
  async deleteAccountingPayment(type: 'VISITOR' | 'MEMBER', id: string) {
    return await request(`/admin/accounting/payments/${type}/${id}`, { method: 'DELETE' });
  },
  async uploadAccountingInvoice(type: 'VISITOR' | 'MEMBER', id: string, file: File) {
    const formData = new FormData();
    formData.append('invoice', file);
    return await request(`/admin/accounting/${type}/${id}/upload-invoice`, {
      method: 'POST',
      body: formData
    });
  },
  async getMembershipActivationStatus() {
    return await request('/membership/activation-status');
  },
  async activateMembership(data: {
    acceptedDocumentIds: string[];
    acknowledgedNoticeId?: string;
    consumerFlow?: boolean;
    marketingConsent?: boolean;
    mediaConsent?: boolean;
  }) {
    return await request('/membership/activate', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  },
  async recordLegalAcceptance(data: {
    documentId: string;
    version?: string;
    action?: 'read' | 'accept';
  }) {
    return await request('/legal/acceptances', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  },
  async getMyBusinessProfile(): Promise<{
    userId: string; name: string; company: string; profession: string; profile: MemberBusinessProfile; membershipPilot?: true;
  }> {
    return await request('/business-profile/me');
  },
  async saveBusinessProfileConsent(consentAccepted: boolean, consentTextVersion = '1.0'): Promise<{ success: boolean; profile: MemberBusinessProfile }> {
    return await request('/business-profile/consent', {
      method: 'POST',
      body: JSON.stringify({ consentAccepted, consentTextVersion })
    });
  },
  async saveBusinessProfileDraft(answers: BusinessDnaAnswers, currentStep = 1): Promise<{ success: boolean; profile: MemberBusinessProfile }> {
    return await request('/business-profile/draft', {
      method: 'PUT',
      body: JSON.stringify({ answers, currentStep })
    });
  },
  async completeBusinessProfile(answers: BusinessDnaAnswers): Promise<{ success: boolean; profile: MemberBusinessProfile }> {
    return await request('/business-profile/complete', {
      method: 'POST',
      body: JSON.stringify({ answers })
    });
  },
  async updateBusinessProfileVisibility(isPublicToGroup: boolean): Promise<{ success: boolean; profile: MemberBusinessProfile }> {
    return await request('/business-profile/visibility', {
      method: 'PUT',
      body: JSON.stringify({ isPublicToGroup })
    });
  },
  async getBusinessProfileById(userId: string) {
    return await request(`/business-profile/${userId}`);
  }
};


export default api;

export const webGroupsTransport = { read: () => request('/me/web-groups') };
export const groupApplicationTransport = {
 get:(path:string,owner:string)=>request(path,undefined,false,owner),
 post:(path:string,body:unknown,owner:string)=>request(path,{method:'POST',body:JSON.stringify(body)},false,owner),
};

export const webActivitiesTransport = { read: () => request('/me/web-activities') };

/* Üye formları */
export type MemberFormQuestion = {
  id: string; type: 'SHORT' | 'LONG' | 'SINGLE' | 'MULTI' | 'SCALE';
  label: string; required: boolean; options?: string[];
};
export type MemberFormDefinition = {
  title: string; description: string; questions: MemberFormQuestion[]; openAfterDays: number; published: boolean;
};
export type MemberFormAnswers = Record<string, string | number | string[]>;
export type AdminMemberForm = MemberFormDefinition & { id: string; started: number; completed: number };
export type MyMemberForm = MemberFormDefinition & { id: string; answers: MemberFormAnswers; completedAt: string | null };
export type MemberFormResponse = {
  userId: string; name: string; email: string; answers: MemberFormAnswers; completedAt: string | null; updatedAt: string;
};

export const memberFormsApi = {
  mine(): Promise<{ enabled: false } | { enabled: true; forms: MyMemberForm[]; later: number; nextOpensAt: string | null }> {
    return request('/member-forms');
  },
  save(id: string, answers: MemberFormAnswers, complete: boolean): Promise<{ completedAt: string | null }> {
    return request(`/member-forms/${encodeURIComponent(id)}/response`, { method: 'PUT', body: JSON.stringify({ answers, complete }) });
  },
  adminList(): Promise<{ forms: AdminMemberForm[] }> {
    return request('/admin/member-forms');
  },
  adminSave(form: MemberFormDefinition, id?: string): Promise<{ form: MemberFormDefinition & { id: string } }> {
    return request(`/admin/member-forms${id ? '/' + encodeURIComponent(id) : ''}`, { method: id ? 'PUT' : 'POST', body: JSON.stringify(form) });
  },
  adminDelete(id: string): Promise<{ deleted: true }> {
    return request(`/admin/member-forms/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  adminResponses(id: string): Promise<{ responses: MemberFormResponse[] }> {
    return request(`/admin/member-forms/${encodeURIComponent(id)}/responses`);
  },
};

export function memberFormError(error: unknown, fallback: string): string {
  try {
    const body = JSON.parse((error as { responseBody?: string }).responseBody ?? '');
    return typeof body.error === 'string' ? body.error : fallback;
  } catch {
    return fallback;
  }
}
