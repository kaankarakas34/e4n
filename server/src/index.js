import { membershipPilotEnabled, membershipPaymentsPaused } from './membership-pilot.js';
import {retiredGuildRequest} from './retired-guilds.js';
import {installGroupApplications} from './group-applications.js';
import {installGroupPresidency,clearGroupPresident,handoffGroupApplications,setGroupPresident} from './group-presidency.js';
import {membershipPrices} from '../../shared/membership-pricing.js';
import {installNormalRegistration} from './normal-registration.js';
import {installMembershipReferrals} from './membership-referrals.js';
import {companyIdentity,companyWriteError} from './company-registration.js';
import {setMembershipOperationContext} from './membership-operation-context.js';
import { installNotifications } from './notifications.js';
import {installSelfProfile} from './self-profile.js';
import {installPowerTeamSettings} from './power-team-settings.js';
import {installGroupMeetingAttendance} from './group-meeting-attendance.js';
import {installEventAttendance} from './event-attendance.js';
import {installMembershipHistory} from './membership-history.js';
import {installMembershipRecords} from './membership-records.js';
import {recordShuffleExecution,installShuffleHistory,readShuffleHistorySnapshot,readShuffleReceipt,validShuffleSubmission,shuffleFingerprint} from './shuffle-history.js';
import { evaluateEventTicketEntitlement, eventMembershipPilot, hasEventGroupAccess, matchesEventCheckoutTotal,
  readEventGroupMembership, readEventPricingAccount } from './event-pricing.js';
// CRITICAL DEBUGGING: Catch process crashes
process.on('uncaughtException', (err) => {
  console.error('CRITICAL PROCESS CRASH:', err);
});
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

import 'dotenv/config';
import {readUserDetailSnapshot} from './user-detail.js';
import {beginGroupMutation,enforceGroupCapacity,requireCurrentAdmin,requireGroupManager,requirePowerTeamManager,isUuid,groupError,sendGroupMutationError,validShuffleAssignments} from './group-capacity.js';
import express from 'express';
import cors from 'cors';
import pkg from 'pg';
import { installPasswordReset } from './password-reset.js';
import nodemailer from 'nodemailer';
import cron from 'node-cron';
import {installWebJobOperations,runAuditedWebJob} from './web-job-operations.js';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import os from 'os';
import multer from 'multer';
import adminRoutes from './routes/admin.js';
import { installSupportProcessing } from './support-processing.js';
import { installPersonalReports } from './personal-reports.js';
import { installInvoices } from './invoices.js';
import { installWebCalendar } from './web-calendar.js';
import { installAdminGroupCatalog } from './admin-group-catalog.js';
import { installAdminBlogs } from './admin-blogs.js';
import { installShuffleWorkspace, readShuffleWorkspace } from './shuffle-workspace.js';
import { installAdminMemberDirectory } from './admin-member-directory.js';
import { installAdminVisitorQueue } from './admin-visitor-queue.js';
import { installAdminGroupDetail } from './admin-group-detail.js';
import { groupResponsibilitySql, groupSettingsAccessSql, groupSettingsResponse, installWebGroups, hasPilotGroupAccess } from './web-groups.js';
import { installMeetingCalendar } from './meeting-calendar.js';
import { installWebActivities } from './web-activities.js';
import { installGroupSettings } from './group-settings.js';
import { installDocuments } from './documents.js';
import { installMessages } from './messages.js';
import { installConnections } from './connections.js';
import { installAdminReports } from './admin-reports.js';
import { installBusinessProfile } from './business-profile.js';
import { installPaymentProcessing, validRequestKey, paymentFingerprint, paymentReceipt } from './payment-processing.js';
import { claimOfferPayment, ensureOfferForActivatedMember, installMembershipOffers } from './membership-offers.js';
import { installKabumiBookingAdmin, installKabumiWebhook } from './kabumi-webhook.js';
import { installKapsoWebhook } from './kapso.js';
import { installMetaLeads } from './meta-leads.js';
import { installSheetLeads } from './sheet-leads.js';
import { installIntroBookings } from './intro-bookings.js';
import { installIntroHosts } from './intro-hosts.js';
import { installCrmAdmin } from './crm-admin.js';
import { installMemberForms } from './member-forms.js';
import { installMembershipIntroTasks } from './membership-intro-tasks.js';
import { installMembershipOrientation } from './membership-orientation.js';
import { installMembershipDegreeReview } from './membership-degree-review.js';
import { installHeadlessLmsCourse } from './headless-lms-course.js';
import { installHeadlessLmsAssignments } from './headless-lms-assignments.js';
import { installHeadlessLmsLessons } from './headless-lms-lessons.js';
import { installHeadlessLmsAuthoring } from './headless-lms-authoring.js';
import { installHeadlessLmsCourseRevisions } from './headless-lms-course-revisions.js';
import { installHeadlessLmsLegacyMigration } from './headless-lms-legacy-migration.js';
import { installHeadlessLmsExams } from './headless-lms-exams.js';
import { gradeLmsExam } from './lms-exam-grading.js';
import { grantLegacyExamCredit } from './lms-exam-credit.js';
import { installHeadlessCeuReview } from './headless-ceu-review.js';
import { installMembershipLearningHistory } from './membership-learning-history.js';
import { calculateMemberScore, getScoreLedger, reconcileUserScore, finalizePeriod, applyScoreAdjustment, getMonthlyScores, getMemberScorecard, evaluateLowScoreRemovals, applyLowScoreRemovals } from './utils/scoring.js';
import { getJwtSecret, validateSecurityConfig, verifyJwt, signJwt } from './config/security.js';
import { createRateLimiter } from './middleware/rate-limiter.js';
// import paymentRoutes from './routes/payment.js';
const { Pool } = pkg;
const app = express();
// Global Security Headers Middleware (OWASP Security Standards)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
// Validate environment security settings
validateSecurityConfig();
// Serverless instances cannot own a reliable scheduler. Audited jobs run via the API;
// production scheduling is activated separately when its provider/policy gate is ready.
const scheduleCron = process.env.NODE_ENV === 'test' || process.env.VERCEL ? () => undefined : cron.schedule.bind(cron);
const PORT = process.env.PORT || 4000;
const SECRET_KEY = getJwtSecret();

// Static uploads path serving & multer setup (Uses OS tmp directory on Vercel)
const uploadDir = process.env.VERCEL 
  ? path.join(os.tmpdir(), 'uploads') 
  : path.resolve('uploads');

try {
  if (!fs.existsSync(uploadDir)) {
    fs.mkdirSync(uploadDir, { recursive: true });
  }
} catch (err) {
  console.error('Failed to create upload directory:', err);
}
app.use('/uploads', express.static(uploadDir));

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, file.fieldname + '-' + uniqueSuffix + path.extname(file.originalname));
  }
});
const upload = multer({ storage: storage });

// Connection Configuration for Database (Local Docker or Supabase)
import pool from './config/db.js';

// Debug Logging for Connection (Safe)
try {
  const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (connectionString) {
    // Basic parse to log HOST and PORT only
    const match = connectionString.match(/@([^:]+):(\d+)\//);
    if (match) {
      console.log(`🔌 Attempting DB Connection to HOST: ${match[1]}, PORT: ${match[2]}`);
    } else {
      console.log('🔌 DATABASE_URL format not recognized (standard logging).');
    }
  } else {
    console.error('❌ DATABASE_URL environment variable is MISSING!');
  }
} catch (e) { console.error('Error logging config:', e); }

// --- SIMPLE HEALTH CHECK ---
app.get('/api/health-check', async (req, res) => {
  const result = {
    status: 'checking',
    env: {
      NODE_ENV: process.env.NODE_ENV,
      VERCEL: process.env.VERCEL ? 'true' : 'false',
    }
  };

  try {
    const client = await pool.connect();
    try {
      const resQuery = await client.query('SELECT NOW() as time');
      result.status = 'ok';
      result.dbAttempt = 'success';
      result.time = resQuery.rows[0].time;
    } finally {
      client.release();
    }
  } catch (e) {
    result.status = 'error';
    result.dbAttempt = 'failed';
    result.error = e.message;
  }

  res.status(200).json(result);
});

// Helper to get active transporter dynamically
// Helper to get active transporter dynamically
const sendEmail = async (to, subject, html, attachments = [], { messageId } = {}) => {
  let transporter;
  let sender;

  try {
    const { rows } = await pool.query("SELECT * FROM email_configurations WHERE is_active = TRUE LIMIT 1");

    if (rows.length > 0) {
      const config = rows[0];
      console.log(`[Email] Using DB Config: Host=${config.smtp_host} Port=${config.smtp_port} User=${config.smtp_user}`);
      transporter = nodemailer.createTransport({
        host: config.smtp_host,
        port: config.smtp_port,
        secure: config.smtp_port === 465,
        auth: {
          user: config.smtp_user,
          pass: config.smtp_pass
        },
        tls: {
          rejectUnauthorized: false
        }
      });
      sender = `"${config.sender_name || 'Event4Network'}" <${config.sender_email}>`;
    } else {
      // Fallback to Env Vars
      transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST || 'smtp.gmail.com',
        port: parseInt(process.env.SMTP_PORT || '587'),
        secure: false,
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
        tls: {
          rejectUnauthorized: false
        }
      });
      sender = `"Event4Network System" <${process.env.SMTP_USER || 'no-reply@event4network.com'}>`;
    }

    await transporter.sendMail({
      from: sender,
      to,
      subject,
      html,
      attachments,
      ...(messageId ? { messageId } : {}),
    });
    console.log(`📧 Email sent to ${to}`);
    return { success: true };
  } catch (e) {
    console.error('Email Send Error:', e);
    return {
      success: false, error: e.message || e,
      retryable: ['CONN', 'AUTH', 'MAIL FROM', 'RCPT TO'].includes(e.command),
    };
  }
};

const authLimiter = createRateLimiter({ windowMs: 60 * 1000, max: 20 });

app.use(cors());
installKabumiWebhook(app, { pool });
installKapsoWebhook(app, { pool });
installMetaLeads(app, { pool });
installSheetLeads(app, { pool });
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(retiredGuildRequest);
app.use('/api/admin', authenticateToken, requireActiveAdmin);
installMeetingCalendar(app, { pool });
app.use('/api/admin', adminRoutes);
// app.use('/api/payment', paymentRoutes);

// --- CHAMPION CALCULATION LOGIC ---
const calculateChampions = async (periodType, startDate, endDate) => {
  try { return await runAuditedWebJob(pool,{job:'champion-calculation',championOptions:{periodType,startDate,endDate}}); }
  catch { return undefined; } // The runner records/logs a redacted outcome; cron remains alive.
};

// --- CRON JOBS ---
// Auto-complete past events every 10 minutes
scheduleCron('*/10 * * * *',async()=>{try{return await runAuditedWebJob(pool,{job:'event-completion'});}catch{return undefined;}});



// Weekly: Sunday 23:59
scheduleCron('59 23 * * 0', async () => {
  const end = new Date();
  const start = new Date();
  start.setDate(start.getDate() - 7);
  await calculateChampions('WEEK', start.toISOString(), end.toISOString());
});

// Monthly: Last day of month 23:59
scheduleCron('59 23 28-31 * *', async () => {
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  // Determine if tomorrow is 1st of next month
  if (tomorrow.getDate() === 1) {
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    await calculateChampions('MONTH', start.toISOString(), today.toISOString());
  }
});

// Term: End of April, August, December
scheduleCron('59 23 30 4,8 *', async () => { // Apr 30, Aug 30 (Use 30 for safety)
  const today = new Date();
  const start = new Date(today);
  start.setMonth(start.getMonth() - 3);
  start.setDate(1);
  await calculateChampions('TERM', start.toISOString(), today.toISOString());
});
scheduleCron('59 23 31 8,12 *', async () => {
  const today = new Date();
  const start = new Date(today);
  start.setMonth(start.getMonth() - 3);
  start.setDate(1);
  await calculateChampions('TERM', start.toISOString(), today.toISOString());
});
// Yearly: Dec 31
scheduleCron('59 23 31 12 *', async () => {
  const today = new Date();
  const start = new Date(today.getFullYear(), 0, 1);
  await calculateChampions('YEAR', start.toISOString(), today.toISOString());
});


/* --- HELPER: SCORING ENGINE --- */
// calculateMemberScore is imported from ./utils/scoring.js


/* --- NEW ENDPOINTS: NOTIFICATIONS --- */
installNotifications(app,{pool,authenticateToken});

/* --- BUSINESS PROFILE (İŞ DNA'SI) --- */
installBusinessProfile(app,{pool,authenticateToken});

/* --- NEW ENDPOINTS: REPORTS --- */
app.get('/api/reports/score-ledger', authenticateToken, async (req, res) => {
  try {
    const targetUserId = req.query.userId || req.user.id;
    if (targetUserId !== req.user.id && !await isCurrentAdmin(req.user)) {
      return res.status(403).json({ error: 'Bu üyenin puan defterini görüntüleme yetkiniz yok' });
    }
    const ledger = await getScoreLedger(targetUserId, {
      period: req.query.period,
      sourceKind: req.query.sourceKind,
      lookbackMonths: req.query.lookbackMonths ? parseInt(req.query.lookbackMonths, 10) : undefined,
    });
    res.json(ledger);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/reports/score-reconciliation', authenticateToken, async (req, res) => {
  try {
    const targetUserId = req.query.userId || req.user.id;
    if (targetUserId !== req.user.id && !await isCurrentAdmin(req.user)) {
      return res.status(403).json({ error: 'Bu üyenin puan uzlaşmasını görüntüleme yetkiniz yok' });
    }
    const report = await reconcileUserScore(targetUserId);
    res.json(report);
  } catch (e) {
    if (e.message === 'User not found') return res.status(404).json({ error: 'Kullanıcı bulunamadı' });
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/reports/monthly-scores', authenticateToken, async (req, res) => {
  try {
    const report = await getMonthlyScores({
      periodKey: req.query.period,
      groupId: req.query.groupId,
    });
    res.json(report);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/reports/finalize-period', authenticateToken, requireActiveAdmin, async (req, res) => {
  try {
    if (req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Dönem kesinleştirme işlemi için yönetici yetkisi gereklidir' });
    }
    const { period } = req.body || {};
    if (!period) {
      return res.status(400).json({ error: 'Dönem belirtilmelidir (YYYY-MM)' });
    }
    const result = await finalizePeriod(period, req.user.id);
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post('/api/reports/score-adjustment', authenticateToken, requireActiveAdmin, async (req, res) => {
  try {
    if (req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Puan düzeltme işlemi için yönetici yetkisi gereklidir' });
    }
    const { userId, period, points, reason } = req.body || {};
    if (!userId || !period || points === undefined || !reason) {
      return res.status(400).json({ error: 'Eksik parametre: userId, period, points ve reason zorunludur' });
    }
    const result = await applyScoreAdjustment({
      userId,
      periodKey: period,
      points,
      reason,
      adminUserId: req.user.id,
    });
    res.json(result);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get('/api/reports/scorecard/:userId', authenticateToken, async (req, res) => {
  try {
    const targetUserId = req.params.userId === 'me' ? req.user.id : req.params.userId;
    if (targetUserId !== req.user.id && !await isCurrentAdmin(req.user)) {
      return res.status(403).json({ error: 'Bu üyenin karnesini görüntüleme yetkiniz yok' });
    }
    const scorecard = await getMemberScorecard(targetUserId);
    res.json(scorecard);
  } catch (e) {
    if (e.message === 'Üye bulunamadı') return res.status(404).json({ error: e.message });
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/reports/low-score-evaluations', authenticateToken, requireActiveAdmin, async (req, res) => {
  try {
    if (req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Yalnızca yöneticiler çıkarma önizlemesi yapabilir' });
    }
    const { periodKey, threshold, groupId } = req.query;
    if (!periodKey) {
      return res.status(400).json({ error: 'Dönem anahtarı (periodKey) zorunludur' });
    }
    const result = await evaluateLowScoreRemovals({
      periodKey,
      threshold: threshold ? parseInt(threshold, 10) : 50,
      groupId: groupId || null,
    });
    res.json(result);
  } catch (e) {
    const status = e.status || (e.code === 'PERIOD_NOT_FINALIZED' ? 400 : 500);
    res.status(status).json({ error: e.message, code: e.code });
  }
});

app.post('/api/reports/apply-low-score-removals', authenticateToken, requireActiveAdmin, async (req, res) => {
  try {
    if (req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Yalnızca yöneticiler puana bağlı çıkarma işlemini çalıştırabilir' });
    }
    const { periodKey, threshold, groupId, exemptUserIds, reasonNote } = req.body || {};
    if (!periodKey) {
      return res.status(400).json({ error: 'Dönem anahtarı (periodKey) zorunludur' });
    }
    const result = await applyLowScoreRemovals({
      periodKey,
      threshold: threshold ? parseInt(threshold, 10) : 50,
      groupId: groupId || null,
      exemptUserIds: Array.isArray(exemptUserIds) ? exemptUserIds : [],
      reasonNote: reasonNote || '',
      adminUserId: req.user.id,
    });
    res.json(result);
  } catch (e) {
    const status = e.status || (e.code === 'PERIOD_NOT_FINALIZED' ? 400 : 500);
    res.status(status).json({ error: e.message, code: e.code });
  }
});

app.get('/api/reports/traffic-lights', authenticateToken, async (req, res) => {
  // Return performance metrics for all members in user's chapter (or all if Admin)
  try {
    let query = `SELECT id, name, profession, performance_score as score, performance_color as color FROM users WHERE 1=1`;
    let params = [];

    // If not admin, restrict to own group members? 
    // Usually reports are visible to leadership or chapter members.
    // Let's restrict to 'active' users for now.
    // TODO: Filter by group if needed.
    query += ` ORDER BY performance_score DESC`;

    const { rows } = await pool.query(query, params);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/reports/attendance-stats', authenticateToken, async (req, res) => {
  try {
    // Aggregate P A L M S counts per user
    const { rows } = await pool.query(`
            SELECT 
                u.id, u.name,
                COUNT(CASE WHEN a.status = 'PRESENT' THEN 1 END) as present,
                COUNT(CASE WHEN a.status = 'ABSENT' THEN 1 END) as absent,
                COUNT(CASE WHEN a.status = 'LATE' THEN 1 END) as late,
                COUNT(CASE WHEN a.status = 'MEDICAL' THEN 1 END) as medical,
                COUNT(CASE WHEN a.status = 'SUBSTITUTE' THEN 1 END) as substitute
            FROM users u
            LEFT JOIN attendance a ON u.id = a.user_id
            GROUP BY u.id, u.name
            ORDER BY u.name
        `);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/reports/stats', authenticateToken, async (req, res) => {
  try {
    // Existing table counts; metrics without a defined source remain unavailable.
    const memberCount = (await pool.query('SELECT count(*) FROM users')).rows[0].count;
    const groupCount = (await pool.query('SELECT count(*) FROM groups')).rows[0].count;
    const ptCount = (await pool.query('SELECT count(*) FROM power_teams')).rows[0].count;
    const eventCount = (await pool.query('SELECT count(*) FROM events')).rows[0].count;
    const visitorCount = (await pool.query('SELECT count(*) FROM visitors')).rows[0].count;
    const oneToOneCount = (await pool.query('SELECT count(*) FROM one_to_ones')).rows[0].count;

    let totalRevenue = null;
    try {
      const revRes = await pool.query('SELECT SUM(amount) as total FROM revenue_entries');
      totalRevenue = parseFloat(revRes.rows[0].total || 0);
    } catch (error) {
      // An absent legacy source is unavailable; other query failures are errors.
      if (error.code !== '42P01') throw error;
    }

    res.json({
      totalRevenue,
      internalRevenue: null,
      externalRevenue: null,
      totalMembers: parseInt(memberCount),
      lostMembers: null,
      totalGroups: parseInt(groupCount),
      totalPowerTeams: parseInt(ptCount),
      totalEvents: parseInt(eventCount),
      totalVisitors: parseInt(visitorCount),
      totalOneToOnes: parseInt(oneToOneCount),
      visitorConversionRate: null,
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/reports/charts', authenticateToken, async (req, res) => {
  // Monthly aggregation has no implemented source yet. Do not report demo series.
  res.json({
    revenue: [],
    growth: [],
    availability: { revenue: false, growth: false },
  });
});

// Middleware for Auth
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (token == null) return res.sendStatus(401);

  try {
    const user = verifyJwt(token);
    req.user = user;
    next();
  } catch {
    return res.sendStatus(403);
  }
}

async function isCurrentAdmin(user, client = pool) {
  if (user?.role !== 'ADMIN' || !isUuid(user.id)) return false;
  const { rowCount } = await client.query("SELECT 1 FROM users WHERE id=$1 AND role='ADMIN' AND account_status='ACTIVE'", [user.id]);
  return rowCount > 0;
}

async function requireActiveAdmin(req, res, next) {
  res.set('Cache-Control', 'private, no-store');
  try {
    if (!await isCurrentAdmin(req.user)) return res.status(403).json({ error: 'Aktif yönetici hesabı gerekli.' });
  } catch {
    return res.sendStatus(503);
  }
  next();
}

/* --- AUTH ENDPOINTS --- */

installNormalRegistration(app,{pool,authLimiter});
installMembershipReferrals(app,{pool});

/* --- PUBLIC ENDPOINTS --- */
app.get('/api/public/members/search', async (req, res) => {
  try {
    const { q } = req.query;
    if (!q || q.length < 2) return res.json([]);
    
    const { rows } = await pool.query(
      `SELECT id, name, company 
       FROM users 
       WHERE account_status = 'ACTIVE' 
       AND (name ILIKE $1 OR company ILIKE $1)
       LIMIT 10`,
      [`%${q}%`]
    );
    res.json(rows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/public/members/:id', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, company 
       FROM users 
       WHERE id = $1 AND account_status = 'ACTIVE'`,
      [req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'User not found' });
    res.json(rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

installPasswordReset(app, { pool, authLimiter, sendEmail });

// Update User (Admin) - Triggers Welcome Email if activating
// Update Own Profile (User)
installSelfProfile(app,{pool,authenticateToken});

// Update User (Admin)
app.put('/api/users/:id', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.sendStatus(403);

  const { id } = req.params;
  const { status, role, email, name, phone, city, profession, company, tax_number, tax_office, billing_address } = req.body;

  try {
    const client = await pool.connect();
    try {
      await beginGroupMutation(client);
      await requireCurrentAdmin(client,req.user.id);

      const currentRes = await client.query('SELECT * FROM users WHERE id = $1', [id]);
      if (currentRes.rows.length === 0) throw new Error('User not found');
      const currentUser = currentRes.rows[0];
      if (role && role !== currentUser.role && (role === 'PRESIDENT' || (await client.query(
        "SELECT 1 FROM group_members WHERE user_id=$1 AND status='ACTIVE' AND role='PRESIDENT'", [id])).rowCount)) {
        throw groupError('GROUP_REQUIRED','Başkan rolünü ilgili grubun yönetim ekranından değiştirin.',400);
      }

      const updates = [];
      const values = [];
      let idx = 1;

      // Map request body fields to flexible variables
      const bodyStatus = status || req.body.account_status;

      if (bodyStatus) { updates.push(`account_status = $${idx++}`); values.push(bodyStatus); }
      if (role) { updates.push(`role = $${idx++}`); values.push(role); }
      if (email !== undefined) { updates.push(`email = $${idx++}`); values.push(email); }
      if (name !== undefined) { updates.push(`name = $${idx++}`); values.push(name); }
      if (phone !== undefined) { updates.push(`phone = $${idx++}`); values.push(phone); }
      if (city !== undefined) { updates.push(`city = $${idx++}`); values.push(city); }
      if (profession !== undefined) { updates.push(`profession = $${idx++}`); values.push(profession); }
      if (company !== undefined) { updates.push(`company = $${idx++}`); values.push(company); }
      if (tax_number !== undefined) { updates.push(`tax_number = $${idx++}`); values.push(tax_number); }
      if (tax_office !== undefined) { updates.push(`tax_office = $${idx++}`); values.push(tax_office); }
      if (billing_address !== undefined) { updates.push(`billing_address = $${idx++}`); values.push(billing_address); }

      if (updates.length > 0) {
        await client.query(`UPDATE users SET ${updates.join(', ')} WHERE id = $${idx}`, [...values, id]);
      }

      if(role){const ids=(await client.query('SELECT group_id FROM group_members WHERE user_id=$1',[id])).rows.map(r=>r.group_id);if(ids.length)await enforceGroupCapacity(client,ids);}

      // Check if activating and sending welcome email
      // Condition: Status becoming ACTIVE, and user might not have password or we just always send welcome on first activation?
      // Let's assume if they don't have a password set (password_hash is null) OR we explicitly want to send invite.
      // For now: If status changed to ACTIVE and password_hash is NULL.
      console.log(`[USER UPDATE] ID: ${id} | NewStatus: ${status} | CurrentStatus: ${currentUser.account_status} | HasHash: ${!!currentUser.password_hash}`);

      // Relaxed condition: If status is being set to ACTIVE (explicitly) and user has no password.
      // This allows re-triggering the email if the first attempt failed (and DB was updated) 
      // by sending the status update again.
      // Logic Split:
      // 1. If user HAS password (new flow) -> Send simple Welcome Email
      // 2. If user NO password (legacy) -> Send Create Password Email

      if (status === 'ACTIVE' && currentUser.account_status !== 'ACTIVE') {
        if (currentUser.password_hash) {
          // User has password -> Send simple Welcome
          const emailResult = await sendEmail(
            currentUser.email,
            'Üyeliğiniz Onaylandı - Aramıza Hoş Geldiniz',
            `
                      <h2>Aramıza Hoş Geldiniz!</h2>
                      <p>Sayın ${currentUser.name},</p>
                      <p>Event 4 Network ailesine yaptığınız üyelik başvurusu onaylanmıştır.</p>
                      <p>Sistemimize giriş yaparak profilinizi oluşturabilir ve etkinliklere katılabilirsiniz.</p>
                      <br>
                      <a href="${req.headers.origin || 'https://event4network.com'}/auth/login" style="padding: 10px 20px; background-color: #4F46E5; color: white; text-decoration: none; border-radius: 5px;">Giriş Yap</a>
                      <br><br>
                      <p>Saygılarımızla,<br>Event 4 Network Ekibi</p>
                    `
          );
          console.log(`Simple Welcome email sent to ${currentUser.email}: ${emailResult?.success ? 'SUCCESS' : 'FAILED'}`);

        } else {
          // User NO password -> Send Create Password Link
          const token = crypto.randomBytes(32).toString('hex');
          const expires = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours

          console.log('Generating Welcome Token for:', currentUser.email);

          await client.query('UPDATE users SET reset_password_token = $1, reset_password_expires = $2 WHERE id = $3', [token, expires, id]);

          // Send Email
          const resetLink = `${req.headers.origin || 'http://localhost:5173'}/create-password?token=${token}`;

          const emailResult = await sendEmail(
            currentUser.email,
            'Üyeliğiniz Onaylandı - Şifrenizi Oluşturun',
            `
                      <h2>Aramıza Hoş Geldiniz!</h2>
                      <p>Sayın ${currentUser.name},</p>
                      <p>Event 4 Network ailesine katılımınız onaylanmıştır.</p>
                      <p>Hesabınıza erişmek ve şifrenizi oluşturmak için lütfen aşağıdaki bağlantıya tıklayın:</p>
                      <a href="${resetLink}" style="padding: 10px 20px; background-color: #4F46E5; color: white; text-decoration: none; border-radius: 5px;">Şifremi Oluştur</a>
                      <p>Bu bağlantı 24 saat geçerlidir.</p>
                      <br>
                      <p>Saygılarımızla,<br>Event 4 Network Ekibi</p>
                    `
          );

          if (emailResult && emailResult.success) {
            console.log(`Create Password email sent to ${currentUser.email}`);
          } else {
            console.error(`Failed to send create password email to ${currentUser.email}:`, emailResult?.error);
          }
        }
      }
      // Allow re-sending create password if active but no password (manual retry)
      else if (status === 'ACTIVE' && !currentUser.password_hash) {
        // ... (Reuse existing logic or copy block if needed, but for now simple structure is safer)
        // To avoid code duplication, I will keep the re-try logic separate or merged above.
        // Merging above:
      }

      await client.query('COMMIT');

      const finalRes = await pool.query('SELECT * FROM users WHERE id = $1', [id]);
      res.json(finalRes.rows[0]);
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  } catch (e) {
    console.error(e);
    sendGroupMutationError(res,e);
  }
});

// ...

// Professions
// Professions
app.get('/api/professions', (req, res, next) => {
  if (req.headers.authorization) return authenticateToken(req, res, next);
  next();
}, async (req, res) => {
  const { q } = req.query;
  const isAdmin = req.user?.role === 'ADMIN';
  try {
    let query = `SELECT id, name, category${isAdmin ? ', status, created_at' : ''} FROM professions`;
    let params = [];
    if (q) {
      query += ' WHERE name ILIKE $1';
      params.push(`%${q}%`);
    }
    query += ` ORDER BY name ASC${isAdmin ? '' : ' LIMIT 50'}`;
    const { rows } = await pool.query(query, params);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/professions', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.sendStatus(403);
  const { name, category, status } = req.body;
  if (status != null && (typeof status !== 'string' || !status.trim() || status.length > 20)) {
    return res.status(400).json({ error: 'Geçersiz meslek durumu.' });
  }
  try {
    const { rows } = await pool.query(
      "INSERT INTO professions (name, category, status) VALUES ($1, $2, COALESCE($3, 'ACTIVE')) RETURNING *",
      [name, category, status]
    );
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/professions/:id', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.sendStatus(403);
  const { name, category, status } = req.body;
  if (status != null && (typeof status !== 'string' || !status.trim() || status.length > 20)) {
    return res.status(400).json({ error: 'Geçersiz meslek durumu.' });
  }
  try {
    const { rows } = await pool.query(
      "UPDATE professions SET name = $1, category = $2, status = COALESCE($3, status) WHERE id = $4 RETURNING *",
      [name, category, status, req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Meslek bulunamadı.' });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/professions/:id', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.sendStatus(403);
  try {
    const { rowCount } = await pool.query("DELETE FROM professions WHERE id = $1", [req.params.id]);
    if (rowCount === 0) return res.status(404).json({ error: 'Meslek bulunamadı.' });
    res.sendStatus(204);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/auth/login', authLimiter, async (req, res) => {
  const { email, password } = req.body;
  console.log('Login attempt for:', email);
  try {
    const { rows } = await pool.query('SELECT * FROM users WHERE LOWER(email) = LOWER($1)', [email]);
    console.log('User found:', rows.length > 0 ? 'Yes' : 'No');
    if (rows.length === 0) return res.status(400).json({ error: 'User not found' });

    const user = rows[0];
    if (!user.password_hash) {
      return res.status(400).json({ error: 'Bu hesap için henüz şifre oluşturulmamış. Lütfen şifremi unuttum bağlantısını kullanınız.' });
    }
    const validPassword = await bcrypt.compare(password, user.password_hash);
    if (!validPassword) return res.status(401).json({ error: 'Invalid password' });

    // Check for active group
    const { rows: groups } = await pool.query(
      `SELECT group_id FROM group_members WHERE user_id = $1 AND status = 'ACTIVE' LIMIT 1`,
      [user.id]
    );
    const chapterId = groups.length > 0 ? groups[0].group_id : null;

    // Check Subscription Status
    let accountStatus = user.account_status || 'ACTIVE';
    if (user.subscription_end_date && new Date(user.subscription_end_date) < new Date()) {
      accountStatus = 'PASSIVE';
    }

    const token = signJwt({ id: user.id, email: user.email, role: user.role, status: accountStatus }, { expiresIn: '24h' });
    res.json({ token, user: { id: user.id, name: user.name, role: user.role, email: user.email, status: accountStatus }, chapterId });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/* --- CORE ENDPOINTS --- */

app.get('/api/users/me', authenticateToken, async (req, res) => {
  try {
    try {
      const { rows } = await pool.query('SELECT id, name, email, role, profession, performance_score, performance_color, account_status, subscription_end_date, subscription_plan, company, tax_number, tax_office, billing_address, phone, city, explicit_consent, kvkk_consent, marketing_consent, consent_date, business_profile FROM users WHERE id = $1', [req.user.id]);
      return res.json(rows[0]);
    } catch (colErr) {
      if (colErr.message.includes('business_profile')) {
        await pool.query('ALTER TABLE users ADD COLUMN IF NOT EXISTS business_profile JSONB DEFAULT NULL').catch(() => {});
        const { rows } = await pool.query('SELECT id, name, email, role, profession, performance_score, performance_color, account_status, subscription_end_date, subscription_plan, company, tax_number, tax_office, billing_address, phone, city, explicit_consent, kvkk_consent, marketing_consent, consent_date FROM users WHERE id = $1', [req.user.id]);
        return res.json({ ...rows[0], business_profile: null });
      }
      throw colErr;
    }
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/users/:id', authenticateToken, async (req, res) => {
  res.set('Cache-Control','private, no-store');
  try { res.json(await readUserDetailSnapshot(pool,req.user.id,req.params.id,req.query)); }
  catch(e) {
    if(!e.status)console.error('User detail snapshot failed:',e.code||'UNKNOWN');
    res.status(e.status||500).json({error:e.status?e.message:'Üye profili yüklenemedi. Tekrar deneyin.'});
  }
});

/* --- TRAFFIC LIGHT DATA ENDPOINTS --- */

async function requireMemberActivity(req, res, next) {
  if (!membershipPilotEnabled()) return next();
  res.set('Cache-Control', 'private, no-store');
  try {
    if (await hasPilotGroupAccess(pool, req.user.id)) return next();
    return res.status(403).json({
      code: 'MEMBER_ACTIVITY_REQUIRED',
      error: 'Üye araçları grup üyeliğiniz başladıktan sonra açılır.',
    });
  } catch {
    return res.status(503).json({ error: 'Üyelik yetkisi doğrulanamadı.' });
  }
}

// 1. One-to-Ones
const meetingUuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
app.get('/api/one-to-ones', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT o.*, u.name AS partner_name, u2.name AS requester_name,
        CASE WHEN o.requester_id = $1 THEN 'OUTGOING' ELSE 'INCOMING' END AS direction
      FROM (
        SELECT id, requester_id, partner_id, meeting_date, notes, status, created_at, updated_at, 'ACTIVITY' AS record_kind FROM one_to_ones
        UNION ALL
        SELECT id, requester_id, partner_id, meeting_date, notes, status, created_at, updated_at, 'REQUEST' AS record_kind FROM one_to_one_requests
      ) o LEFT JOIN users u ON o.partner_id=u.id LEFT JOIN users u2 ON o.requester_id=u2.id
      WHERE o.requester_id=$1 OR o.partner_id=$1 ORDER BY o.meeting_date DESC`, [req.user.id]);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/one-to-ones/request', authenticateToken, requireMemberActivity, async (req, res) => {
  const { requestId, receiverId, topic, proposedTime } = req.body;
  if (!meetingUuid(requestId) || !meetingUuid(receiverId) || receiverId === req.user.id
      || typeof topic !== 'string' || !topic.trim() || typeof proposedTime !== 'string' || !Number.isFinite(Date.parse(proposedTime))) {
    return res.status(400).json({ error: 'Invalid meeting request' });
  }
  try {
    if (!(await pool.query('SELECT id FROM users WHERE id=$1', [receiverId])).rowCount) return res.status(404).json({ error: 'Recipient not found' });
    const inserted = await pool.query(`INSERT INTO one_to_one_requests (id,requester_id,partner_id,meeting_date,notes)
      VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING RETURNING *`, [requestId,req.user.id,receiverId,proposedTime,topic.trim()]);
    const row = inserted.rows[0] || (await pool.query('SELECT * FROM one_to_one_requests WHERE id=$1', [requestId])).rows[0];
    if (!row || row.requester_id !== req.user.id || row.partner_id !== receiverId || row.notes !== topic.trim()
        || new Date(row.meeting_date).getTime() !== Date.parse(proposedTime)) return res.status(409).json({ error: 'Request key already used' });
    res.status(inserted.rowCount ? 201 : 200).json(row);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/one-to-ones', authenticateToken, requireMemberActivity, async (req, res) => {
  const { partnerId, meetingDate, notes = '', requestId } = req.body;
  const day=typeof meetingDate==='string'?meetingDate.split('T')[0]:'';
  const calendarDay=/^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(`${day}T00:00:00Z`))
      && new Date(`${day}T00:00:00Z`).toISOString().slice(0,10)===day;
  if (!meetingUuid(partnerId) || partnerId===req.user.id || typeof meetingDate!=='string' || !Number.isFinite(Date.parse(meetingDate))
      || !calendarDay || typeof notes!=='string' || notes.length>10000 || (requestId!==undefined && !meetingUuid(requestId))) return res.status(400).json({error:'Invalid completed meeting'});
  const id=requestId || crypto.randomUUID(), client=await pool.connect();
  try {
    await client.query('BEGIN');
    // Serialize this requester's activity+score snapshots without blocking partner foreign-key checks.
    if (!(await client.query('SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE',[req.user.id])).rowCount) {
      await client.query('ROLLBACK');return res.status(404).json({error:'Member not found'});
    }
    if (!(await client.query('SELECT id FROM users WHERE id=$1',[partnerId])).rowCount) {
      await client.query('ROLLBACK');return res.status(404).json({error:'Partner not found'});
    }
    if ((await client.query('SELECT id FROM one_to_one_requests WHERE id=$1',[id])).rowCount) {
      await client.query('ROLLBACK');return res.status(409).json({error:'Record key already used by a request'});
    }
    const inserted=await client.query("INSERT INTO one_to_ones(id,requester_id,partner_id,meeting_date,notes,status) VALUES($1,$2,$3,$4,$5,'COMPLETED') ON CONFLICT(id) DO NOTHING RETURNING *",[id,req.user.id,partnerId,meetingDate,notes.trim()]);
    const row=inserted.rows[0] || (await client.query('SELECT * FROM one_to_ones WHERE id=$1',[id])).rows[0];
    if (!row || row.requester_id!==req.user.id || row.partner_id!==partnerId || row.notes!==notes.trim() || row.status!=='COMPLETED'
        || new Date(row.meeting_date).getTime()!==Date.parse(meetingDate)) {
      await client.query('ROLLBACK');return res.status(409).json({error:'Record key already used'});
    }
    if(inserted.rowCount)await calculateMemberScore(req.user.id,client);
    await client.query('COMMIT');res.status(inserted.rowCount?201:200).json(row);
  } catch (e) { await client.query('ROLLBACK');res.status(500).json({ error: e.message }); }
  finally {client.release();}
});

app.put('/api/one-to-ones/:id/status', authenticateToken, requireMemberActivity, async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;
  if (!meetingUuid(id) || !['ACCEPTED','REJECTED'].includes(status)) return res.status(400).json({ error: 'Invalid meeting status' });
  try {
    // Resolve only a record belonging to the authenticated recipient. Requests do not change activity scores.
    const requestRow = (await pool.query('SELECT * FROM one_to_one_requests WHERE id=$1 AND partner_id=$2', [id,req.user.id])).rows[0];
    const legacyRow = requestRow ? null : (await pool.query('SELECT * FROM one_to_ones WHERE id=$1 AND partner_id=$2', [id,req.user.id])).rows[0];
    const row = requestRow || legacyRow;
    if (!row) return res.status(404).json({ error: 'Meeting not found' });
    if (row.status === status) return res.json(row);
    if (row.status !== 'PENDING') return res.status(409).json({ error: 'Meeting already decided' });
    const sql = requestRow
      ? "UPDATE one_to_one_requests SET status=$1,updated_at=NOW() WHERE id=$2 AND partner_id=$3 AND status='PENDING' RETURNING *"
      : "UPDATE one_to_ones SET status=$1,updated_at=NOW() WHERE id=$2 AND partner_id=$3 AND status='PENDING' RETURNING *";
    const changed = (await pool.query(sql,[status,id,req.user.id])).rows[0];
    if (changed) return res.json(changed);
    const current = requestRow
      ? (await pool.query('SELECT * FROM one_to_one_requests WHERE id=$1 AND partner_id=$2',[id,req.user.id])).rows[0]
      : (await pool.query('SELECT * FROM one_to_ones WHERE id=$1 AND partner_id=$2',[id,req.user.id])).rows[0];
    if (current?.status === status) return res.json(current);
    return res.status(409).json({ error: 'Meeting already decided' });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// 2. Visitors
app.get('/api/visitors', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM visitors WHERE inviter_id = $1 ORDER BY visited_at DESC', [req.user.id]);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Convert Visitor to Member
app.post('/api/visitors/:id/convert',authenticateToken, requireActiveAdmin, async(req,res)=>{
 res.set('Cache-Control','private, no-store');let client;
 try{
  if(!isUuid(req.params.id)||Object.keys(req.query).length||Object.keys(req.body||{}).some(k=>!['company','tax_number','tax_office','billing_address'].includes(k)))throw groupError('INVALID_INPUT','Geçersiz şirket bilgileri.',400);
  client=await pool.connect();await beginGroupMutation(client);await requireCurrentAdmin(client,req.user.id);
  const v=(await client.query('SELECT * FROM visitors WHERE id=$1 FOR UPDATE',[req.params.id])).rows[0];if(!v)throw groupError('NOT_FOUND','Ziyaretçi bulunamadı.',404);
  if(v.membership_visit_right_id)throw groupError('MEMBERSHIP_JOURNEY_REQUIRED','Bu ziyaretin üyelik işlemleri Üyelik Süreci ekranından yürütülür.');
  const identity=companyIdentity(req.body.company??v.company,req.body.tax_number,req.body.tax_office,req.body.billing_address);
  const existing=(await client.query('SELECT id,tax_number FROM users WHERE lower(email)=lower($1) FOR UPDATE',[v.email])).rows[0];
  if(existing){if(existing.tax_number!==identity.tax_number)throw groupError('IDENTITY_CONFLICT','Kayıtlı hesabın şirket bilgileriyle eşleşmiyor.',409);}
  else await client.query("INSERT INTO users(name,email,phone,company,profession,tax_number,tax_office,billing_address,account_status,role,company_registration,password_hash) VALUES($1,lower($2),$3,$4,$5,$6,$7,$8,'UNSUBSCRIBED','MEMBER',true,NULL)",[v.name,v.email,v.phone,identity.company,v.profession??'',identity.tax_number,identity.tax_office,identity.billing_address]);
  await client.query("UPDATE visitors SET status='JOINED' WHERE id=$1",[req.params.id]);await client.query('COMMIT');res.json({success:true});
 }catch(e){if(client)await client.query('ROLLBACK').catch(()=>{});const mapped=companyWriteError(e);if(mapped)res.status(mapped.status).json(mapped);else sendGroupMutationError(res,e);}finally{client?.release();}
});

app.post('/api/visitors', authenticateToken, async (req, res) => {
  const { id, name, profession, phone, email, visitedAt, status } = req.body;
  try {
    let resultRow;
    let inserted = false;
    if (id) {
      const insertRes = await pool.query(
        `INSERT INTO visitors(id, inviter_id, name, profession, phone, email, visited_at, status) 
         VALUES($1, $2, $3, $4, $5, $6, $7, $8) 
         ON CONFLICT (id) DO NOTHING RETURNING *`,
        [id, req.user.id, name, profession, phone, email, visitedAt, status || 'ATTENDED']
      );
      if (insertRes.rowCount > 0) {
        resultRow = insertRes.rows[0];
        inserted = true;
      } else {
        const existing = await pool.query('SELECT * FROM visitors WHERE id = $1', [id]);
        resultRow = existing.rows[0];
      }
    } else {
      const insertRes = await pool.query(
        `INSERT INTO visitors(inviter_id, name, profession, phone, email, visited_at, status) 
         VALUES($1, $2, $3, $4, $5, $6, $7) RETURNING * `,
        [req.user.id, name, profession, phone, email, visitedAt, status || 'ATTENDED']
      );
      resultRow = insertRes.rows[0];
      inserted = true;
    }
    // Recalculate Score only if newly inserted
    if (inserted) {
      await calculateMemberScore(req.user.id);
    }

    res.status(inserted ? 201 : 200).json(resultRow);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// 3. Education / CEU
app.get('/api/education', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM education WHERE user_id = $1 ORDER BY completed_date DESC', [req.user.id]);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/education', authenticateToken, async (req, res) => {
  const { title, hours, completedDate, type, notes } = req.body;
  try {
    const { rows } = await pool.query(
      `INSERT INTO education(user_id, title, hours, completed_date, type, notes) 
       VALUES($1, $2, $3, $4, $5, $6) RETURNING * `,
      [req.user.id, title, hours, completedDate, type, notes]
    );
    // Recalculate Score
    await calculateMemberScore(req.user.id);

    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Calendar endpoint - returns all scheduled items (meetings, visitors, education)
app.get('/api/calendar', authenticateToken, async (req, res) => {
  try {
    const userId=req.user.id;
    if(req.query.userId && req.query.userId!=='mock-user-id' && req.query.userId!==userId) return res.status(403).json({error:'Calendar owner mismatch'});

    console.log('GET /api/calendar for userId:', userId);

    // Validate UUID to prevent 500 error if mock ID is still passed and not resolved
    const uuidRegex = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;
    if (!uuidRegex.test(userId)) {
      console.log('Invalid UUID for calendar:', userId);
      return res.json([]);
    }

    // Get one-to-ones (both requester and partner)
    const oneToOnes = await pool.query(
      `SELECT o.id, meeting_date as start_at, 'one_to_one' as type,
      CONCAT('Birebir: ', CASE WHEN o.requester_id = $1 THEN u.name ELSE u2.name END) as title,
      'Confirmed' as location, o.status
       FROM one_to_ones o
       LEFT JOIN users u ON o.partner_id = u.id
       LEFT JOIN users u2 ON o.requester_id = u2.id
       WHERE (o.requester_id = $1 OR o.partner_id = $1) AND o.status IN ('ACCEPTED', 'COMPLETED')`,
      [userId]
    );

    // Get visitors
    const visitors = await pool.query(
      `SELECT id, visited_at as start_at, 'visitor' as type,
      CONCAT('Ziyaretçi: ', name) as title, profession as location
       FROM visitors
       WHERE inviter_id = $1`,
      [userId]
    );

    // Get education
    const education = await pool.query(
      `SELECT id, completed_date as start_at, 'education' as type,
      title, type as location
       FROM education
       WHERE user_id = $1`,
      [userId]
    );

    // Get General Events (Public or User's Group Events)
    const events = await pool.query(
      `SELECT e.id, e.start_at, 'meeting' as type, e.title, e.location 
       FROM events e
       LEFT JOIN group_members gm ON e.group_id = gm.group_id AND gm.user_id = $1
       WHERE e.status IN ('PUBLISHED', 'COMPLETED') 
       AND (e.is_public = true OR gm.user_id IS NOT NULL)`,
      [userId]
    );

    // Combine all calendar items
    const calendar = [
      ...oneToOnes.rows,
      ...visitors.rows,
      ...education.rows,
      ...events.rows
    ].sort((a, b) => new Date(b.start_at).getTime() - new Date(a.start_at).getTime());

    res.json(calendar);
  } catch (e) {
    console.error('Calendar error:', e);
    res.status(500).json({ error: e.message });
  }
});

// 4. Attendance
app.get('/api/attendance', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT a.*, e.title as event_title, e.start_at 
       FROM attendance a JOIN events e ON a.event_id = e.id 
       WHERE a.user_id = $1 ORDER BY e.start_at DESC`,
      [req.user.id]
    );
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/users/:id/attendance', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT a.*, e.title as event_title, e.start_at 
       FROM attendance a JOIN events e ON a.event_id = e.id 
       WHERE a.user_id = $1 ORDER BY e.start_at DESC`,
      [req.params.id]
    );
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Group meeting attendance is installed by installGroupMeetingAttendance.

// Event Registration with Equal Opportunity Check (FE Badge)
app.post('/api/events/:id/register', authenticateToken, async (req, res) => {
  const eventId = req.params.id;
  const eventUuid = value => typeof value === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
  if (!eventUuid(eventId) || !eventUuid(req.user.id)) return res.status(400).json({ error: 'Invalid registration identity' });
  if (Object.keys(req.query).length || !req.body || Array.isArray(req.body) || Object.keys(req.body).length) return res.status(400).json({ error: 'Registration accepts no payment or owner fields' });
  res.set('Cache-Control', 'private, no-store');
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const account = await readEventPricingAccount(client, req.user.id, true);
      if (!account) { await client.query('ROLLBACK'); return res.sendStatus(401); }
      // Serializes same-owner registration and existing FE checks with verified payment action.
      // 1. Get Event Details
      const eventRes = await client.query('SELECT * FROM events WHERE id = $1 FOR UPDATE', [eventId]);
      if (eventRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Event not found' });
      }
      const event = eventRes.rows[0];
      if (event.price == null || !Number.isFinite(Number(event.price)) || Number(event.price) < 0) {
        await client.query('ROLLBACK'); return res.status(409).json({ error: 'Event price unavailable' });
      }

      // Check group membership for closed group access control (R02 / R12)
      const groupMembership = await readEventGroupMembership(client, event.group_id, account.id);

      // Evaluate ticket entitlement and member pricing
      const entitlement = evaluateEventTicketEntitlement({ user: account, event, groupMembership });
      if (!entitlement.canAccess) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: entitlement.accessError, code: entitlement.accessCode });
      }

      const savedRegistration = async replayed => {
        const ticketRows = (await client.query('SELECT payment_status FROM event_tickets WHERE event_id=$1 AND user_id=$2', [eventId,req.user.id])).rows;
        return {
          version: 1,
          success: true,
          eventId,
          ownerId: req.user.id,
          replayed,
          ticket_needed: event.generate_tickets === true,
          price: event.price,
          effective_price: entitlement.effectivePrice,
          member_price: entitlement.memberPrice,
          discount_applied: entitlement.discountAmount > 0,
          has_member_privilege: entitlement.hasMemberPrivilege,
          ticket_payment_status: ticketRows.length === 1 ? ticketRows[0].payment_status : null
        };
      };

      // 2. Check if already registered
      const attCheck = await client.query('SELECT * FROM attendance WHERE event_id = $1 AND user_id = $2', [eventId, req.user.id]);
      if (attCheck.rows.length > 0) {
        const saved = await savedRegistration(true);
        await client.query('COMMIT');
        return res.json(saved);
      }

      // 3. Equal Opportunity Check
      if (event.has_equal_opportunity_badge) {
        // Get user's profession
        const userRes = await client.query('SELECT profession FROM users WHERE id = $1', [req.user.id]);
        const userProfession = userRes.rows[0].profession;

        if (userProfession) {
          // Check if any other attendee has the same profession
          const conflictCheck = await client.query(`
                    SELECT 1 
                    FROM attendance a
                    JOIN users u ON a.user_id = u.id
                    WHERE a.event_id = $1 AND u.profession = $2
      `, [eventId, userProfession]);

          if (conflictCheck.rows.length > 0) {
            await client.query('ROLLBACK');
            return res.status(403).json({
              error: 'Equal Opportunity Restriction: Another member with your profession is already registered for this event.',
              code: 'FE_RESTRICTION'
            });
          }
        }
      }

      // 4. Register (Insert Attendance)
      await client.query(`
            INSERT INTO attendance(event_id, user_id, status)
            VALUES($1, $2, 'REGISTERED') -- Booking only; never proof of physical attendance.
      `, [eventId, req.user.id]);

      // 5. Generate Ticket if enabled
      if (event.generate_tickets) {
        const ticketNumber = `E4N-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
        const paymentStatus = entitlement.ticketPaymentStatus;

        await client.query(`
            INSERT INTO event_tickets(event_id, user_id, ticket_number, payment_status)
            VALUES($1, $2, $3, $4)
        `, [eventId, req.user.id, ticketNumber, paymentStatus]);

        console.log(`🎫 Ticket Generated: ${ticketNumber} for User ${req.user.id} - Event ${eventId} (Status: ${paymentStatus}, EffectivePrice: ${entitlement.effectivePrice})`);
      }

      const saved = await savedRegistration(false);
      await client.query('COMMIT');

      // Send immediate registration confirmation email to attendee
      try {
        const userRes = await pool.query('SELECT name, email FROM users WHERE id = $1', [req.user.id]);
        if (userRes.rows.length > 0) {
          const userInfo = userRes.rows[0];
          const formattedDate = new Date(event.start_at).toLocaleDateString('tr-TR', {
            weekday: 'long',
            year: 'numeric',
            month: 'long',
            day: 'numeric'
          });
          const formattedTime = new Date(event.start_at).toLocaleTimeString('tr-TR', {
            hour: '2-digit',
            minute: '2-digit'
          });

          let locationHtml = `<strong>Konum:</strong> ${event.location || ''}`;
          if (event.is_online) {
            locationHtml = `<strong>Konum:</strong> Online Toplantı<br/><strong>Toplantı Bağlantısı:</strong> <a href="${event.online_link || ''}" style="color: #ef4444; font-weight: bold;">${event.online_link || 'Toplantı linki katılım mailinde iletilecektir.'}</a>`;
          }

          const htmlContent = `
            <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e5e7eb; border-radius: 12px; background-color: #ffffff;">
              <h2 style="color: #ef4444; font-size: 20px; margin-bottom: 20px; border-bottom: 2px solid #f3f4f6; padding-bottom: 10px;">Etkinlik Kaydınız Onaylandı!</h2>
              <p>Merhaba <strong>${userInfo.name}</strong>,</p>
              <p><strong>"${event.title}"</strong> etkinliğine kaydınız başarıyla tamamlanmıştır. Etkinlik detayları aşağıda yer almaktadır:</p>
              
              <div style="background-color: #f9fafb; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #ef4444;">
                <p style="margin: 5px 0;">📅 <strong>Tarih:</strong> ${formattedDate}</p>
                <p style="margin: 5px 0;">🕒 <strong>Saat:</strong> ${formattedTime}</p>
                <p style="margin: 5px 0;">📍 ${locationHtml}</p>
              </div>
              
              <p>Etkinlik saatinde görüşmek üzere.</p>
              <hr style="border: 0; border-top: 1px solid #f3f4f6; margin: 20px 0;" />
              <p style="font-size: 12px; color: #9ca3af; text-align: center;">Event4Network tarafından otomatik olarak gönderilmiştir.</p>
            </div>
          `;

          sendEmail(userInfo.email, `Etkinlik Kaydınız Onaylandı: ${event.title}`, htmlContent).catch(console.error);
        }
      } catch (mailErr) {
        console.error('Error sending registration confirmation email:', mailErr);
      }

      // Booking is not attendance evidence and must not recalculate performance.

      res.json(saved);

    } catch (e) {
      if (client) await client.query('ROLLBACK');
      throw e;
    } finally {
      if (client) client.release();
    }
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// 5. Referrals (Updated)
const referralUuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const referralAmount = value => (typeof value === 'number' || typeof value === 'string' && /^\d+(?:\.\d{1,2})?$/.test(value))
  && Number.isFinite(Number(value)) && Number(value)>=0 && Number(value)<=99999999.99 && Math.abs(Number(value)*100-Math.round(Number(value)*100))<0.00001;
app.get('/api/referrals', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT r.*, receiver.name as receiver_name, receiver.profession, giver.name as giver_name
       FROM referrals r JOIN users receiver ON r.receiver_id=receiver.id JOIN users giver ON r.giver_id=giver.id
       WHERE r.giver_id=$1 OR r.receiver_id=$1 ORDER BY r.created_at DESC`, [req.user.id]);
    res.json(rows);
  } catch (e) { res.status(500).json({ error:e.message }); }
});

app.post('/api/referrals', authenticateToken, requireMemberActivity, async (req, res) => {
  const {receiverId:webId,receiver_id:mobileId,type,temperature,description,amount,requestId}=req.body || {};
  const receiverId=typeof (webId ?? mobileId)==='string'?(webId ?? mobileId).toLowerCase():webId ?? mobileId;
  if (webId!==undefined && mobileId!==undefined && webId!==mobileId || !referralUuid(receiverId) || receiverId===req.user.id
      || requestId!==undefined && !referralUuid(requestId) || !['INTERNAL','EXTERNAL'].includes(type)
      || !['HOT','WARM','COLD'].includes(temperature) || typeof description!=='string' || !description.trim() || description.length>10000
      || amount!=null && !referralAmount(amount)) return res.status(400).json({error:'Referans bilgilerini kontrol edin.'});
  const initialAmount=amount==null?null:Number(amount), content=description.trim();
  try {
    const client=await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE',[req.user.id]);
      if (!(await client.query('SELECT id FROM users WHERE id=$1',[receiverId])).rowCount) {
        await client.query('ROLLBACK');return res.status(404).json({error:'Alıcı bulunamadı.'});
      }
      const inserted=await client.query(`INSERT INTO referrals(id,giver_id,receiver_id,type,temperature,status,description,amount)
        VALUES(COALESCE($1::uuid,gen_random_uuid()),$2,$3,$4,$5,'PENDING',$6,$7) ON CONFLICT(id) DO NOTHING RETURNING *`,
        [requestId??null,req.user.id,receiverId,type,temperature,content,initialAmount]);
      let row=inserted.rows[0];
      if (!row) {
        row=(await client.query('SELECT * FROM referrals WHERE id=$1',[requestId])).rows[0];
        if (!row || row.giver_id!==req.user.id || row.receiver_id!==receiverId || row.type!==type || row.temperature!==temperature
          || row.description!==content || (row.amount==null?null:Number(row.amount))!==initialAmount) {
          await client.query('ROLLBACK');return res.status(409).json({error:'Bu işlem anahtarı farklı bir kayıt veya sonuç için kullanılmış.'});
        }
      } else await calculateMemberScore(req.user.id,client);
      await client.query('COMMIT');res.status(inserted.rowCount?201:200).json(row);
    } catch(e) {await client.query('ROLLBACK');throw e;} finally {client.release();}
  } catch(e) {res.status(500).json({error:e.message});}
});

app.put('/api/referrals/:id', authenticateToken, requireMemberActivity, async (req,res)=>{
  const {status,amount}=req.body || {}, {id}=req.params;
  if(!referralUuid(id) || !['SUCCESSFUL','UNSUCCESSFUL'].includes(status) || amount!==undefined && !referralAmount(amount))
    return res.status(400).json({error:'Referans sonucunu kontrol edin.'});
  try {
    const client=await pool.connect();
    try {
      await client.query('BEGIN');
      const giver=(await client.query('SELECT giver_id FROM referrals WHERE id=$1 AND receiver_id=$2',[id,req.user.id])).rows[0];
      if(giver)await client.query('SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE',[giver.giver_id]);
      const row=(await client.query('SELECT * FROM referrals WHERE id=$1 AND receiver_id=$2 FOR UPDATE',[id,req.user.id])).rows[0];
      if(!row){await client.query('ROLLBACK');return res.status(404).json({error:'Referans bulunamadı.'});}
      const newAmount=amount===undefined?(row.amount==null?null:Number(row.amount)):Number(amount);
      if(status==='SUCCESSFUL' && !(newAmount>0)){await client.query('ROLLBACK');return res.status(400).json({error:'Başarılı sonuç için pozitif ciro girin.'});}
      if(row.status!=='PENDING') {
        if(row.status!==status || (row.amount==null?null:Number(row.amount))!==newAmount){await client.query('ROLLBACK');return res.status(409).json({error:'Bu referans zaten sonuçlandırılmış.'});}
        await client.query('COMMIT');return res.json(row);
      }
      const result=await client.query('UPDATE referrals SET status=$1,amount=$2,updated_at=NOW() WHERE id=$3 RETURNING *',[status,newAmount,id]);
      await calculateMemberScore(row.giver_id,client);
      await client.query('COMMIT');res.json(result.rows[0]);
    } catch(e){await client.query('ROLLBACK');throw e;} finally{client.release();}
  } catch(e){res.status(500).json({error:e.message});}
});

// Health & General
app.get('/api/health', async (req, res) => {
  try {
    const result = await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// ----------------------------------------------------------------------
// NEW ENDPOINTS TO FIX 404 ERRORS
// ----------------------------------------------------------------------

// 1. Education by User ID
app.get('/api/users/:id/education', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM education WHERE user_id = $1 ORDER BY completed_date DESC', [req.params.id]);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// 2. Visitors by User ID (Query Param or Route)
app.get('/api/user/visitors', authenticateToken, async (req, res) => {
  try {
    const targetUserId = req.query.userId || req.user.id;
    const { rows } = await pool.query('SELECT * FROM visitors WHERE inviter_id = $1 ORDER BY visited_at DESC', [targetUserId]);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Free Visitor Quota & Status for authenticated user (Max 2 free visits for unsubscribed members)
app.get('/api/user/free-visits', authenticateToken, async (req, res) => {
  if (membershipPilotEnabled()) {
    return res.json({ byAssignment: true, isSubscribed: false, visitsUsed: 0, remainingVisits: 0, maxVisits: 0, canRequestVisitor: false, requests: [] });
  }
  try {
    const userId = req.user.id;
    const userRes = await pool.query(
      'SELECT id, name, email, phone, company, profession, role, account_status, subscription_plan, subscription_end_date FROM users WHERE id = $1',
      [userId]
    );
    if (!userRes.rowCount) return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
    const u = userRes.rows[0];

    const isSubscribed = Boolean(
      u.subscription_plan &&
      u.subscription_end_date &&
      new Date(u.subscription_end_date) > new Date() &&
      u.account_status === 'ACTIVE'
    );

    // Count free visitor requests made by this user from visitors table
    const requestsRes = await pool.query(
      `SELECT v.id, v.group_id, v.status, v.created_at, g.name as group_name
       FROM visitors v
       LEFT JOIN groups g ON v.group_id = g.id
       WHERE (v.inviter_id = $1 OR LOWER(v.email) = LOWER($2))
         AND v.status != 'REJECTED'
       ORDER BY v.created_at DESC`,
      [userId, u.email]
    );

    const visitsUsed = requestsRes.rowCount;
    const maxVisits = 2;
    const remainingVisits = Math.max(0, maxVisits - visitsUsed);
    const canRequestVisitor = !isSubscribed && remainingVisits > 0;

    res.json({
      isSubscribed,
      userProfession: u.profession || '',
      visitsUsed,
      maxVisits,
      remainingVisits,
      canRequestVisitor,
      requests: requestsRes.rows
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Request to become a visitor for a group (Free, max 2 for unsubscribed members)
app.post('/api/user/request-visitor', authenticateToken, async (req, res) => {
  if (membershipPilotEnabled()) {
    return res.status(403).json({ code: 'VISIT_RIGHT_REQUIRED', error: 'Atanan ziyaret hakkıyla tarih seçmek için Üyelik ekranını açın.' });
  }
  const { groupId, notes } = req.body;
  if (!groupId) return res.status(400).json({ error: 'Grup seçimi zorunludur.' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const userId = req.user.id;
    const userRes = await client.query(
      'SELECT id, name, email, phone, company, profession, role, account_status, subscription_plan, subscription_end_date FROM users WHERE id = $1',
      [userId]
    );
    if (!userRes.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
    }
    const u = userRes.rows[0];

    const isSubscribed = Boolean(
      u.subscription_plan &&
      u.subscription_end_date &&
      new Date(u.subscription_end_date) > new Date() &&
      u.account_status === 'ACTIVE'
    );

    if (isSubscribed) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Aktif aboneliğiniz bulunmaktadır. Tam üye olarak kapalı gruplara doğrudan başvurabilirsiniz.',
        code: 'ALREADY_SUBSCRIBED'
      });
    }

    const userProfession = (u.profession || '').trim();
    if (!userProfession) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Profilinizde meslek bilginiz tanımlı değildir. Ziyaretçi talebinde bulunabilmek için lütfen önce profilinizden mesleğinizi belirtiniz.',
        code: 'MISSING_PROFESSION'
      });
    }

    // Check group exists
    const groupRes = await client.query('SELECT id, name FROM groups WHERE id = $1', [groupId]);
    if (!groupRes.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Grup bulunamadı.' });
    }
    const group = groupRes.rows[0];

    // MESLEK DENETİMİ: Grupta kullanıcının mesleğinden aktif bir üye OLMAMASI GEREKİR!
    const conflictRes = await client.query(
      `SELECT u2.name, u2.profession, u2.company 
       FROM group_members gm
       JOIN users u2 ON gm.user_id = u2.id
       WHERE gm.group_id = $1 
         AND gm.status = 'ACTIVE'
         AND LOWER(TRIM(u2.profession)) = LOWER(TRIM($2))`,
      [groupId, userProfession]
    );

    if (conflictRes.rowCount > 0) {
      const conflictMember = conflictRes.rows[0];
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: `"${group.name}" grubunda sizin mesleğinizden (${userProfession}) aktif bir üye bulunmaktadır (${conflictMember.name}${conflictMember.company ? ' - ' + conflictMember.company : ''}). E4N ilkeleri gereği her meslek dalından yalnızca tek bir temsilci kabul edilmektedir. Lütfen mesleğinizin boş olduğu başka bir grubu seçiniz.`,
        code: 'PROFESSION_CONFLICT',
        conflictMember: {
          name: conflictMember.name,
          profession: conflictMember.profession,
          company: conflictMember.company
        }
      });
    }

    // Check total quota (max 2) from visitors table
    const countRes = await client.query(
      `SELECT count(*)::int AS count FROM visitors
       WHERE (inviter_id = $1 OR LOWER(email) = LOWER($2))
         AND status != 'REJECTED'`,
      [userId, u.email]
    );

    const visitsUsed = countRes.rows[0]?.count || 0;
    if (visitsUsed >= 2) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Ücretsiz ziyaretçi hakkınız (maksimum 2 toplantı) dolmuştur. Toplantılara katılmaya devam etmek için lütfen üyelik paketi satın alın.',
        code: 'QUOTA_EXHAUSTED'
      });
    }

    // Check if already requested for this specific group
    const existingRes = await client.query(
      `SELECT 1 FROM visitors
       WHERE (inviter_id = $1 OR LOWER(email) = LOWER($2))
         AND group_id = $3
         AND status != 'REJECTED'`,
      [userId, u.email, groupId]
    );
    if (existingRes.rowCount > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: `"${group.name}" grubu için zaten devam eden bir ziyaretçi talebiniz bulunmaktadır.`,
        code: 'DUPLICATE_GROUP_REQUEST'
      });
    }

    const formData = {
      user_id: u.id,
      group_id: groupId,
      group_name: group.name,
      notes: typeof notes === 'string' ? notes.trim() : '',
      type: 'free_member_visitor',
      requested_at: new Date().toISOString()
    };

    // Insert into public_visitors without relying on group_id column
    await client.query(
      `INSERT INTO public_visitors (
        name, email, phone, company, profession, source, kvkk_accepted, status, form_data
      ) VALUES ($1, $2, $3, $4, $5, 'free_member_visitor', true, 'PENDING', $6)`,
      [u.name, u.email, u.phone || '', u.company || '', u.profession || '', JSON.stringify(formData)]
    );

    // Ensure visitors status constraint allows modern statuses (INVITED, PENDING, etc.)
    await client.query("ALTER TABLE visitors DROP CONSTRAINT IF EXISTS visitors_status_check");
    await client.query(`
      DO $$ 
      BEGIN 
        BEGIN
          ALTER TABLE visitors ADD CONSTRAINT visitors_status_check 
          CHECK (status IN ('INVITED', 'PENDING', 'ATTENDED', 'JOINED', 'CONVERTED', 'NO_SHOW', 'REJECTED', 'CANCELLED'));
        EXCEPTION
          WHEN OTHERS THEN NULL;
        END;
      END $$;
    `).catch(() => {});

    // Also record in visitors table (which has group_id)
    const visitorInsertRes = await client.query(
      `INSERT INTO visitors (inviter_id, name, email, phone, company, profession, visited_at, group_id, status)
       VALUES ($1, $2, $3, $4, $5, $6, NOW(), $7, 'PENDING')
       RETURNING *`,
      [u.id, u.name, u.email, u.phone || '', u.company || '', u.profession || '', groupId]
    );

    await client.query('COMMIT');

    const newVisitsUsed = visitsUsed + 1;
    res.status(201).json({
      success: true,
      message: `"${group.name}" grubuna ziyaretçi talebiniz alındı. Yönetim talebinizi inceleyerek sizinle iletişime geçecektir.`,
      remainingVisits: Math.max(0, 2 - newVisitsUsed),
      visitsUsed: newVisitsUsed,
      maxVisits: 2,
      request: visitorInsertRes.rows[0]
    });
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    res.status(500).json({ error: e.message });
  } finally {
    client.release();
  }
});

// Group Aggregate Stats (Turnover, Referrals, Visitors, Members)
app.get('/api/groups/:id/stats', authenticateToken, async (req, res) => {
  try {
    const groupId = req.params.id;
    if (!isUuid(groupId)) return res.status(400).json({ error: 'Geçersiz grup kimliği.' });

    const groupRes = await pool.query('SELECT id, name, meeting_day, meeting_time, current_month FROM groups WHERE id = $1', [groupId]);
    if (!groupRes.rowCount) return res.status(404).json({ error: 'Grup bulunamadı.' });
    const group = groupRes.rows[0];

    const refStatsRes = await pool.query(
      `SELECT 
         count(*)::int as referral_count,
         COALESCE(sum(amount), 0)::float as total_turnover
       FROM referrals r
       JOIN users g ON r.giver_id = g.id
       JOIN group_members gm ON g.id = gm.user_id
       WHERE gm.group_id = $1 AND gm.status = 'ACTIVE'`,
      [groupId]
    );

    const memberCountRes = await pool.query(
      `SELECT count(*)::int as member_count FROM group_members WHERE group_id = $1 AND status = 'ACTIVE'`,
      [groupId]
    );

    const visitorCountRes = await pool.query(
      `SELECT count(*)::int as visitor_count FROM visitors WHERE group_id = $1`,
      [groupId]
    );

    const refStats = refStatsRes.rows[0] || { referral_count: 0, total_turnover: 0 };
    const memberCount = memberCountRes.rows[0]?.member_count || 0;
    const visitorCount = visitorCountRes.rows[0]?.visitor_count || 0;

    res.json({
      groupId,
      groupName: group.name,
      meetingDay: group.meeting_day || 'Haftalık Toplantı',
      meetingTime: group.meeting_time || '07:00',
      currentMonth: group.current_month || 1,
      totalTurnover: Number(refStats.total_turnover || 0),
      totalReferrals: Number(refStats.referral_count || 0),
      visitorCount: Number(visitorCount || 0),
      activeMembers: Number(memberCount || 0),
      availableSeats: Math.max(0, 35 - Number(memberCount || 0))
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/events/:id/attendance', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT a.*, u.name, u.name as user_name, u.email, u.phone, u.avatar, u.profession, u.name as member_name
      FROM attendance a
      JOIN users u ON a.user_id = u.id
      WHERE a.event_id = $1
      ORDER BY u.name ASC
    `, [req.params.id]);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/admin/events/:eventId/attendance/:userId', authenticateToken, async (req, res) => {
  const { eventId, userId } = req.params;
  
  if (req.user.role !== 'ADMIN') {
    return res.status(403).json({ error: 'Bu işlem için yetkiniz yok.' });
  }

  try {
    await pool.query(
      'DELETE FROM attendance WHERE event_id = $1 AND user_id = $2',
      [eventId, userId]
    );
    res.json({ success: true, message: 'Katılımcı etkinlikten başarıyla çıkarıldı.' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Connection routes are installed below by installConnections.

app.get('/api/users', authenticateToken, requireMemberActivity, async (req, res) => {
  const { name, profession, city } = req.query;
  try {
    const adminFields = req.user.role === 'ADMIN' ? ', account_status' : '';
    let query = `SELECT id, name, profession, city, email, phone${adminFields} FROM users WHERE 1=1`;
    const params = [];
    let paramCount = 1;

    if (name) {
      query += ` AND name ILIKE $${paramCount} `;
      params.push(`%${name}%`);
      paramCount++;
    }
    if (profession) {
      query += ` AND profession ILIKE $${paramCount} `;
      params.push(`%${profession}%`);
      paramCount++;
    }
    if (city) {
      query += ` AND city ILIKE $${paramCount} `;
      params.push(`%${city}%`);
      paramCount++;
    }

    query += ' ORDER BY name ASC';
    // Admin application screens filter this collection by account status.
    if (req.user.role !== 'ADMIN') query += ' LIMIT 50';
    const { rows } = await pool.query(query, params);

    // Add full_name alias for frontend compatibility if needed, though frontend uses 'name' mostly
    res.json(rows.map(r => ({ ...r, full_name: r.name })));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// User Lookup
app.get('/api/users/by-email', async (req, res) => {
  const { email } = req.query;
  try {
    const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [email]);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/user/friends', authenticateToken, requireMemberActivity, async (req, res) => {
  try {
    // Logic: Users who are in the same groups as the current user
    const { rows } = await pool.query(`
      SELECT DISTINCT u.id, u.name, u.profession, u.city, u.email, u.phone, u.performance_score, u.performance_color
      FROM users u
      JOIN group_members gm_target ON u.id = gm_target.user_id
      JOIN group_members gm_me ON gm_target.group_id = gm_me.group_id
      WHERE gm_me.user_id = $1 AND u.id != $1 AND gm_target.status = 'ACTIVE' AND gm_me.status = 'ACTIVE'
      `, [req.user.id]);

    res.json(rows.map(r => ({ ...r, full_name: r.name })));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// User's Groups & Power Teams
app.get('/api/user/groups', authenticateToken, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  const ownerId = req.user.id;
  const { userId } = req.query;
  if (!isUuid(ownerId)) return res.sendStatus(401);
  if (userId !== undefined && !isUuid(userId)) return res.status(400).json({ error: 'Geçersiz üye kimliği.' });
  if (userId && userId.toLowerCase() !== ownerId.toLowerCase()) {
    return res.status(403).json({ error: 'Yalnızca kendi grup üyeliklerinizi görüntüleyebilirsiniz.' });
  }
  try {
    const { rows } = await pool.query(`
        SELECT g.*, ${groupSettingsAccessSql()} AS settings_allowed
      FROM groups g
        JOIN group_members gm ON g.id = gm.group_id
        WHERE gm.user_id = $1 AND gm.status = 'ACTIVE'
      `, [ownerId]);
    res.json(rows.map(groupSettingsResponse));
  } catch (error) {
    console.error('User groups read failed:', error.code || 'UNKNOWN');
    res.status(500).json({ error: 'Grup üyelikleri yüklenemedi.' });
  }
});

app.get('/api/user/power-teams', authenticateToken, async (req, res) => {
  const { userId } = req.query;
  try {
    if (!userId || userId.length < 30) return res.json([]);

    const { rows } = await pool.query(`
        SELECT pt.*
      FROM power_teams pt
        JOIN power_team_members ptm ON pt.id = ptm.power_team_id
        WHERE ptm.user_id = $1 AND ptm.status = 'ACTIVE'
      `, [userId]);
    res.json(rows);
  } catch (e) {
    if (e.code === '22P02') return res.json([]);
    res.status(500).json({ error: e.message });
  }
});

// Groups & Members
app.get('/api/groups', authenticateToken, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const { rows } = await pool.query(`
        SELECT g.*, ${groupSettingsAccessSql()} AS settings_allowed,
          (SELECT count(*)::int FROM group_members gm WHERE gm.group_id = g.id) as member_count
        FROM groups g
        ORDER BY g.name ASC
      `, [req.user.id]);
    // Ensure meeting_dates is an array if it comes as a string or is null
    const processedRows = rows.map(row => ({
      ...groupSettingsResponse(row),
      meeting_dates: Array.isArray(row.meeting_dates) ? row.meeting_dates :
        (typeof row.meeting_dates === 'string' ? JSON.parse(row.meeting_dates) : [])
    }));
    res.json(processedRows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Get Single Group by ID
app.get('/api/groups/:id', authenticateToken, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    const { rows } = await pool.query(
      `SELECT g.*, ${groupSettingsAccessSql()} AS settings_allowed,
             (SELECT count(*)::int FROM group_members gm WHERE gm.group_id = g.id) as member_count
             FROM groups g
             WHERE g.id = $2`,
      [req.user.id, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Grup bulunamadı' });
    const group = groupSettingsResponse(rows[0]);
    group.meeting_dates = Array.isArray(group.meeting_dates) ? group.meeting_dates :
      (typeof group.meeting_dates === 'string' ? JSON.parse(group.meeting_dates) : []);
    res.json(group);
  } catch (e) { res.status(500).json({ error: e.message }); }
});


app.get('/api/groups/:id/members', authenticateToken, async (req, res) => {
  try {
    if(!isUuid(req.params.id))return res.status(400).json({error:'Geçersiz grup.'});
    const allowed = membershipPilotEnabled()
      ? await hasPilotGroupAccess(pool, req.user.id, req.params.id)
      : (await pool.query("SELECT u.id FROM users u WHERE u.id=$1 AND (u.role='ADMIN' OR EXISTS(SELECT 1 FROM group_members gm WHERE gm.group_id=$2 AND gm.user_id=u.id AND gm.status='ACTIVE'))",[req.user.id,req.params.id])).rowCount > 0;
    if(!allowed)return res.status(403).json({error:'Grup üyelerini görüntüleme yetkiniz yok. Grup inceleme alanını kullanın.'});
    // Return all users that are members of this group
    const { rows } = await pool.query(
      `SELECT u.id, u.name as full_name, u.profession, u.email, CASE WHEN gm.role='PRESIDENT' THEN 'PRESIDENT' ELSE u.role END AS role, to_jsonb(u)->>'group_title' AS group_title, ${groupResponsibilitySql} AS responsibility, u.performance_score, u.performance_color, gm.status, gm.joined_at as created_at,
       (SELECT count(*)::int 
        FROM attendance a 
        JOIN events e ON a.event_id = e.id 
        WHERE a.user_id = u.id AND e.group_id = $1 AND a.status = 'ABSENT') as absence_count
       FROM group_members gm 
       JOIN users u ON gm.user_id = u.id 
       WHERE gm.group_id = $1`,
      [req.params.id]
    );
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/groups/:id/referrals', authenticateToken, async (req, res) => {
  try {
    if (membershipPilotEnabled()) {
      res.set('Cache-Control', 'private, no-store');
      if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Geçersiz grup.' });
      if (!await hasPilotGroupAccess(pool, req.user.id, req.params.id)) {
        return res.status(403).json({ error: 'Grup yönlendirmelerini görüntüleme yetkiniz yok.' });
      }
    }
    const { rows } = await pool.query(
      `SELECT r.*, g.name as from_member_name, r2.name as to_member_name
       FROM referrals r
       JOIN users g ON r.giver_id = g.id
       JOIN users r2 ON r.receiver_id = r2.id
       JOIN group_members gm ON g.id = gm.user_id
       WHERE gm.group_id = $1 AND gm.status = 'ACTIVE'
       ORDER BY r.created_at DESC`,
      [req.params.id]
    );
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});



app.get('/api/groups/:id/events', authenticateToken, async (req, res) => {
  try {
    const actor = eventReadUser(req);
    if (!actor) return res.sendStatus(403);
    const permission = await pool.query(`SELECT u.role,
      EXISTS(SELECT 1 FROM group_members gm WHERE gm.user_id=u.id AND gm.group_id=$2 AND gm.status='ACTIVE') AS active_member
      FROM users u WHERE u.id=$1`, [actor.id, req.params.id]);
    if (!permission.rowCount) return res.sendStatus(403);
    const privileged = membershipPilotEnabled()
      ? isUuid(req.params.id) && await hasPilotGroupAccess(pool, actor.id, req.params.id)
      : permission.rows[0].role === 'ADMIN' || permission.rows[0].active_member;
    res.set('Cache-Control', 'private, no-store');
    const { rows } = await pool.query(`
        SELECT e.*,
      (SELECT count(*)::int FROM attendance a WHERE a.event_id = e.id AND a.status = 'PRESENT') as attendees_count,
  (SELECT count(*)::int FROM group_members gm WHERE gm.group_id = e.group_id AND gm.status = 'ACTIVE') as total_members
        FROM events e 
        WHERE e.group_id = $1 AND ($2::boolean OR (e.is_public = TRUE AND e.status IN ('PUBLISHED','COMPLETED','CANCELLED')))
        ORDER BY e.start_at DESC
    `, [req.params.id, privileged]);
    res.json(privileged ? rows : rows.map(({ online_link, ...event }) => event));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Events: public list shows published events that have not ended.
// Optional public reads disclose registration only for the signed, still-existing owner.
const eventReadUser = req => {
  try {
    const claims = jwt.verify(req.headers.authorization?.split(' ')[1], SECRET_KEY);
    return typeof claims.id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(claims.id) ? claims : null;
  } catch { return null; }
};
const eventAdmin = req => isCurrentAdmin(eventReadUser(req));
app.get('/api/events', async (req, res) => {
  const { type, group_id, limit, mode } = req.query;
  try {
    const reqUser = eventReadUser(req);
    const isAdmin = await eventAdmin(req);
    if (mode === 'admin' && !isAdmin) return res.sendStatus(reqUser ? 403 : 401);
    res.set('Cache-Control', 'private, no-store');
    let query = `
      SELECT e.*, g.name as group_name,
        (SELECT COUNT(*)::int FROM attendance a JOIN users u ON u.id = a.user_id WHERE a.event_id = e.id) AS attendees_count,
        CASE WHEN EXISTS (SELECT 1 FROM users owner WHERE owner.id = $1::uuid)
          THEN EXISTS (SELECT 1 FROM attendance own WHERE own.event_id = e.id AND own.user_id = $1::uuid)
          ELSE NULL END AS is_registered
      FROM events e 
      LEFT JOIN groups g ON e.group_id = g.id 
      WHERE 1=1 
    `;
    const params = [reqUser?.id ?? null];
    let paramCount = 2;

    if (type) {
      query += ` AND e.type = $${paramCount} `;
      params.push(type);
      paramCount++;
    }
    if (group_id) {
      query += ` AND e.group_id = $${paramCount} `;
      params.push(group_id);
      paramCount++;
    }

    if (mode === 'admin') {
      // Admin sees everything
      query += ' ORDER BY e.start_at DESC';
    } else {
      // Public view
      query += " AND e.status = 'PUBLISHED' AND e.is_public = TRUE AND COALESCE(e.end_at, e.start_at) >= NOW()";
      query += ' ORDER BY e.pinned DESC NULLS LAST, e.start_at ASC';
    }

    if (limit) {
      query += ` LIMIT $${paramCount}`;
      params.push(limit);
    }

    const { rows } = await pool.query(query, params);
    
    // Auth check for online_link visibility and member entitlement enrichment
    const userRecord = reqUser ? await readEventPricingAccount(pool, reqUser.id) : null;

    const sanitizedRows = rows.map(r => {
      const copy = { ...r };
      if (!isAdmin) {
        delete copy.online_link;
      }
      if (userRecord) {
        const entitlement = evaluateEventTicketEntitlement({ user: userRecord, event: copy });
        copy.has_member_ticket_privilege = entitlement.hasMemberPrivilege;
        copy.member_price = entitlement.memberPrice;
        copy.effective_price = entitlement.effectivePrice;
        copy.is_free_for_member = entitlement.isFreeForMember;
      } else {
        copy.has_member_ticket_privilege = false;
        copy.member_price = null;
        copy.effective_price = Number(copy.price) || 0;
        copy.is_free_for_member = Number(copy.price) === 0;
      }
      return copy;
    });

    res.json(sanitizedRows);
  } catch (e) {
    console.error('SERVER ERROR in GET /api/events:', e);
    res.status(500).json({ error: e.message || String(e) });
  }
});

// Get Single Event (Fix 404)
app.get('/api/events/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const reqUser = eventReadUser(req);
    const isAdmin = await eventAdmin(req);
    res.set('Cache-Control', 'private, no-store');
    const { rows } = await pool.query(`
      SELECT e.*, g.name as group_name,
        (SELECT COUNT(*)::int FROM attendance a JOIN users u ON u.id = a.user_id WHERE a.event_id = e.id) AS attendees_count,
        CASE WHEN EXISTS (SELECT 1 FROM users owner WHERE owner.id = $2::uuid)
          THEN EXISTS (SELECT 1 FROM attendance own WHERE own.event_id = e.id AND own.user_id = $2::uuid)
          ELSE NULL END AS is_registered,
        CASE WHEN EXISTS (SELECT 1 FROM users owner WHERE owner.id=$2::uuid)
          THEN (SELECT CASE
            WHEN count(*)=0 THEN NULL
            WHEN bool_or(t.payment_status='PENDING') THEN 'PENDING'
            WHEN bool_and(t.payment_status='PAID') THEN 'PAID'
            WHEN bool_and(t.payment_status='FREE') THEN 'FREE'
            ELSE min(t.payment_status) END
            FROM event_tickets t WHERE t.event_id=e.id AND t.user_id=$2::uuid)
          ELSE NULL END AS ticket_payment_status,
        CASE WHEN EXISTS (SELECT 1 FROM users owner WHERE owner.id=$2::uuid)
          THEN (SELECT count(*)::int FROM event_tickets t WHERE t.event_id=e.id AND t.user_id=$2::uuid)
          ELSE 0 END AS my_tickets_count
      FROM events e 
      LEFT JOIN groups g ON e.group_id = g.id 
      WHERE e.id = $1
    `, [id, reqUser?.id ?? null]);

    if (rows.length === 0) return res.status(404).json({ error: 'Event not found' });
    const event = rows[0];
    const user = reqUser ? await readEventPricingAccount(pool, reqUser.id) : null;
    const groupMembership = await readEventGroupMembership(pool, event.group_id, user?.id);

    // Auth check for online_link visibility
    if (!isAdmin) {
      if (!['PUBLISHED', 'COMPLETED', 'CANCELLED'].includes(event.status)) return res.sendStatus(404);
      if (event.is_public !== true) {
        if (!user) return res.sendStatus(404);
        const access = await pool.query(`
          SELECT $1::uuid=$2::uuid OR EXISTS(
            SELECT 1 FROM attendance a WHERE a.event_id=$3 AND a.user_id=$1
          ) AS allowed
        `, [user.id, event.created_by, id]);
        if (!access.rows[0]?.allowed && !hasEventGroupAccess(user, groupMembership)) return res.sendStatus(404);
      }
    }

    if (!isAdmin) {
      delete event.online_link;
    }

    // Attach entitlement and member pricing if authenticated (R02 / R12)
    if (reqUser) {
      if (user) {
        const entitlement = evaluateEventTicketEntitlement({ user, event, groupMembership });
        event.has_member_ticket_privilege = entitlement.hasMemberPrivilege;
        event.member_price = entitlement.memberPrice;
        event.effective_price = entitlement.effectivePrice;
        event.is_free_for_member = entitlement.isFreeForMember;
        event.entitlement_reason = entitlement.entitlementReason;
        event.discount_amount = entitlement.discountAmount;
      }
    } else {
      event.has_member_ticket_privilege = false;
      event.member_price = null;
      event.effective_price = Number(event.price) || 0;
      event.is_free_for_member = Number(event.price) === 0;
      event.entitlement_reason = 'ANONYMOUS';
      event.discount_amount = 0;
    }

    // User's tickets list if authenticated
    if (reqUser) {
      const ticketsRes = await pool.query(
        'SELECT id, ticket_number, payment_status, created_at FROM event_tickets WHERE event_id=$1 AND user_id=$2 ORDER BY created_at ASC',
        [id, reqUser.id]
      );
      event.my_tickets = ticketsRes.rows;
    } else {
      event.my_tickets = [];
    }

    // Participants list
    const attRes = isAdmin ? await pool.query(`
      SELECT u.id, u.name, u.avatar, u.profession, a.status 
      FROM attendance a
      JOIN users u ON a.user_id = u.id 
      WHERE a.event_id = $1
    `, [id]) : { rows: [] };

    event.attendees = attRes.rows;
    res.json(event);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Create Event
app.post('/api/events', authenticateToken, async (req, res) => {
  const { title, description, location, start_at, end_at, is_public, type, group_id, has_equal_opportunity_badge, city, is_online, status, pinned, max_attendees, generate_tickets, price, currency, online_link } = req.body;
  try {
    if (!(await eventAdmin(req))) return res.sendStatus(403);
    if (typeof title !== 'string' || !title.trim() || title.length > 255
      || !Number.isFinite(Date.parse(start_at)) || (end_at != null && (!Number.isFinite(Date.parse(end_at)) || Date.parse(end_at) < Date.parse(start_at)))
      || !['education', 'meeting', 'one_to_one', 'visitor', 'social'].includes(type)
      || (status != null && !['DRAFT', 'PUBLISHED', 'CANCELLED', 'COMPLETED'].includes(status))
      || (max_attendees != null && (!Number.isSafeInteger(Number(max_attendees)) || Number(max_attendees) < 1))
      || (price != null && (!Number.isFinite(Number(price)) || Number(price) < 0))) return res.status(400).json({ error: 'Invalid event fields' });
    const { rows } = await pool.query(
      `INSERT INTO events(title, description, location, start_at, end_at, created_by, is_public, type, group_id, has_equal_opportunity_badge, city, is_online, status, pinned, max_attendees, generate_tickets, price, currency, online_link)
       VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19) RETURNING *, 0::int AS attendees_count`,
      [title, description, location, start_at, end_at, req.user.id, is_public, type, group_id, has_equal_opportunity_badge, city, is_online, status || 'PUBLISHED', pinned || false, max_attendees || 50, generate_tickets || false, price || 0, currency || 'TRY', online_link || null]
    );
    res.status(201).json(rows[0]);
  } catch (e) { res.status(e.code === '23503' || e.code === '23514' ? 400 : 500).json({ error: e.code === '23503' || e.code === '23514' ? 'Invalid event relation' : 'Event creation failed' }); }
});

// Update Event
app.put('/api/events/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  const { title, description, location, start_at, end_at, is_public, type, group_id, has_equal_opportunity_badge, status, city, is_online, pinned, max_attendees, generate_tickets, price, currency, online_link } = req.body;

  try {
    if (!(await eventAdmin(req))) return res.sendStatus(403);
    if (title !== undefined && (typeof title !== 'string' || !title.trim() || title.length > 255)) return res.status(400).json({ error: 'Invalid title' });
    if (start_at !== undefined && !Number.isFinite(Date.parse(start_at))) return res.status(400).json({ error: 'Invalid start date' });
    if (end_at !== undefined && end_at !== null && !Number.isFinite(Date.parse(end_at))) return res.status(400).json({ error: 'Invalid end date' });
    if (type !== undefined && !['education', 'meeting', 'one_to_one', 'visitor', 'social'].includes(type)) return res.status(400).json({ error: 'Invalid type' });
    if (status !== undefined && !['DRAFT', 'PUBLISHED', 'CANCELLED', 'COMPLETED'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
    if (max_attendees !== undefined && (!Number.isSafeInteger(Number(max_attendees)) || Number(max_attendees) < 1)) return res.status(400).json({ error: 'Invalid capacity' });
    if (price !== undefined && (!Number.isFinite(Number(price)) || Number(price) < 0)) return res.status(400).json({ error: 'Invalid price' });
    const current = await pool.query('SELECT start_at, end_at FROM events WHERE id = $1', [id]);
    if (!current.rowCount) return res.sendStatus(404);
    const effectiveStart = start_at ?? current.rows[0].start_at;
    const effectiveEnd = end_at === undefined ? current.rows[0].end_at : end_at;
    if (effectiveEnd != null && Date.parse(effectiveEnd) < Date.parse(effectiveStart)) return res.status(400).json({ error: 'End date precedes start date' });
    const fields = [];
    const values = [];
    let idx = 1;

    if (title !== undefined) { fields.push(`title = $${idx++} `); values.push(title); }
    if (description !== undefined) { fields.push(`description = $${idx++} `); values.push(description); }
    if (location !== undefined) { fields.push(`location = $${idx++} `); values.push(location); }
    if (start_at !== undefined) { fields.push(`start_at = $${idx++} `); values.push(start_at); }
    if (end_at !== undefined) { fields.push(`end_at = $${idx++} `); values.push(end_at); }
    if (is_public !== undefined) { fields.push(`is_public = $${idx++} `); values.push(is_public); }
    if (type !== undefined) { fields.push(`type = $${idx++} `); values.push(type); }
    if (group_id !== undefined) { fields.push(`group_id = $${idx++} `); values.push(group_id || null); }
    if (has_equal_opportunity_badge !== undefined) { fields.push(`has_equal_opportunity_badge = $${idx++} `); values.push(has_equal_opportunity_badge); }
    if (city !== undefined) { fields.push(`city = $${idx++} `); values.push(city); }
    if (is_online !== undefined) { fields.push(`is_online = $${idx++} `); values.push(is_online); }
    if (status !== undefined) { fields.push(`status = $${idx++} `); values.push(status); }
    if (pinned !== undefined) { fields.push(`pinned = $${idx++} `); values.push(pinned); }
    if (max_attendees !== undefined) { fields.push(`max_attendees = $${idx++} `); values.push(max_attendees); }
    if (generate_tickets !== undefined) { fields.push(`generate_tickets = $${idx++} `); values.push(generate_tickets); }
    if (price !== undefined) { fields.push(`price = $${idx++} `); values.push(price); }
    if (currency !== undefined) { fields.push(`currency = $${idx++} `); values.push(currency); }
    if (online_link !== undefined) { fields.push(`online_link = $${idx++} `); values.push(online_link); }

    if (fields.length === 0) return res.status(400).json({ error: 'No changes' });

    values.push(id);
    const { rows } = await pool.query(
      `UPDATE events SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *,
        (SELECT COUNT(*)::int FROM attendance a JOIN users u ON u.id = a.user_id WHERE a.event_id = events.id) AS attendees_count`,
      values
    );
    if (!rows.length) return res.sendStatus(404);
    res.json(rows[0]);
  } catch (e) { res.status(e.code === '23503' || e.code === '23514' ? 400 : 500).json({ error: e.code === '23503' || e.code === '23514' ? 'Invalid event relation' : 'Event update failed' }); }
});

// Delete Event
app.delete('/api/events/:id', authenticateToken, async (req, res) => {
  let client;
  try {
    if (!(await eventAdmin(req))) return res.sendStatus(403);
    client = await pool.connect();
    await client.query('BEGIN');
    const event = await client.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (!event.rowCount) { await client.query('ROLLBACK'); return res.sendStatus(404); }
    const linked = await client.query('SELECT EXISTS(SELECT 1 FROM attendance WHERE event_id=$1) OR EXISTS(SELECT 1 FROM event_tickets WHERE event_id=$1) AS used', [req.params.id]);
    if (linked.rows[0].used) { await client.query('ROLLBACK'); return res.status(409).json({ error: 'Katılımcısı veya bileti olan etkinliği silmek yerine iptal edin.' }); }
    await client.query('DELETE FROM events WHERE id = $1', [req.params.id]);
    await client.query('COMMIT');
    res.json({ success: true });
  } catch (e) { if (client) await client.query('ROLLBACK').catch(() => {}); res.status(500).json({ error: 'Event deletion failed' }); }
  finally { client?.release(); }
});

app.delete('/api/admin/members/:id', authenticateToken, async (req, res) => {
  console.log(`[DELETE MEMBER REQUEST] ID: ${req.params.id} | Initiated by: ${req.user?.email} (${req.user?.role})`);

  if (req.user.role !== 'ADMIN') {
    console.log('[DELETE MEMBER] Access Denied: User is not ADMIN');
    return res.sendStatus(403);
  }

  const { id } = req.params;

  // Protect key users CHECK
  try {
    const checkRes = await pool.query('SELECT email FROM users WHERE id = $1', [id]);
    if (checkRes.rows.length === 0) {
      console.log(`[DELETE MEMBER] User ${id} not found in DB`);
      return res.status(404).json({ error: 'User not found' });
    }
  } catch (e) {
    console.error('[DELETE MEMBER] DB Error during check:', e);
    return res.status(500).json({ error: e.message });
  }

  // Safe delete helper logic inline
  const safeDelete = async (client, table, query, params) => {
    try {
      await client.query('SAVEPOINT sp_' + table);
      await client.query(query, params);
      await client.query('RELEASE SAVEPOINT sp_' + table);
    } catch (e) {
      await client.query('ROLLBACK TO SAVEPOINT sp_' + table);
      // ignore table missing or other non-critical errors if intended
      console.warn(`SafeDelete Warning for ${table}:`, e.message);
    }
  };

  const client = await pool.connect();
  try {
    await beginGroupMutation(client);await requireCurrentAdmin(client,req.user.id);
    await setMembershipOperationContext(client,req.user.id,'USER_DELETION');

    // 1. Delete Dependencies (Most critical ones first)
    await safeDelete(client, 'group_members', 'DELETE FROM group_members WHERE user_id = $1', [id]);
    await safeDelete(client, 'generated_leads', 'DELETE FROM generated_leads WHERE user_id = $1', [id]);

    // Power Teams
    await safeDelete(client, 'power_team_members', 'DELETE FROM power_team_members WHERE user_id = $1', [id]);

    // Attendance
    await safeDelete(client, 'attendance', 'DELETE FROM attendance WHERE user_id = $1', [id]);

    // Visitors (invited by user)
    await safeDelete(client, 'visitors', 'DELETE FROM visitors WHERE inviter_id = $1', [id]);

    // Education
    await safeDelete(client, 'education', 'DELETE FROM education WHERE user_id = $1', [id]);

    // Champions
    await safeDelete(client, 'champions', 'DELETE FROM champions WHERE user_id = $1', [id]);

    // Notifications
    await safeDelete(client, 'notifications', 'DELETE FROM notifications WHERE user_id = $1', [id]);

    // Support & Messages
    await safeDelete(client, 'ticket_messages', 'DELETE FROM ticket_messages WHERE sender_id = $1', [id]);
    await safeDelete(client, 'tickets', 'DELETE FROM tickets WHERE user_id = $1', [id]);
    await safeDelete(client, 'messages', 'DELETE FROM messages WHERE sender_id = $1 OR receiver_id = $1', [id]);

    // Scoring & Revenue
    await safeDelete(client, 'user_score_history', 'DELETE FROM user_score_history WHERE user_id = $1', [id]);
    await safeDelete(client, 'revenue_entries', 'DELETE FROM revenue_entries WHERE user_id = $1', [id]);

    // Referrals (Giver or Receiver)
    await safeDelete(client, 'referrals', 'DELETE FROM referrals WHERE giver_id = $1 OR receiver_id = $1', [id]);

    // One-to-Ones
    await safeDelete(client, 'one_to_ones', 'DELETE FROM one_to_ones WHERE requester_id = $1 OR partner_id = $1', [id]);

    // Friend Requests
    await safeDelete(client, 'friend_requests', 'DELETE FROM friend_requests WHERE sender_id = $1 OR receiver_id = $1', [id]);

    // Update Events created by user to NULL
    await safeDelete(client, 'events', 'UPDATE events SET created_by = NULL WHERE created_by = $1', [id]);

    // 2. Finally Delete User
    await client.query('DELETE FROM users WHERE id = $1', [id]);

    await client.query('COMMIT');
    console.log(`[DELETE MEMBER SUCCESS] User ${id} deleted successfully.`);
    res.json({ success: true, message: 'Üye başarıyla silindi.' });
  } catch (e) {
    await client.query('ROLLBACK');
    console.error(`[DELETE MEMBER ERROR] Failed to delete user ${id}:`, e);
    sendGroupMutationError(res,e);
  } finally {
    client.release();
  }
});

/* --- SIPAY PAYMENT ENDPOINT --- */

function generateSipayHash(parts, appSecret) {
  // Generate IV using SHA1 hash of random value
  const iv = crypto.createHash('sha1').update(String(Math.random())).digest('hex').slice(0, 16);
  // Generate password using SHA1 hash of app secret
  const password = crypto.createHash('sha1').update(appSecret).digest('hex');
  // Generate salt using SHA1 hash of random value
  const salt = crypto.createHash('sha1').update(String(Math.random())).digest('hex').slice(0, 4);
  // Create encryption key using SHA256 hash of password and salt
  const saltWithPassword = crypto.createHash('sha256')
      .update(password + salt)
      .digest('hex')
      .slice(0, 32);
  // Encrypt data using AES-256-CBC
  const cipher = crypto.createCipheriv('aes-256-cbc', saltWithPassword, iv);
  let encrypted = cipher.update(parts.join('|'), 'binary', 'base64');
  encrypted += cipher.final('base64');
  // Bundle components and replace forward slashes with double underscores
  let msgEncryptedBundle = `${iv}:${salt}:${encrypted}`;
  msgEncryptedBundle = msgEncryptedBundle.replace(/\//g, '__');
  return msgEncryptedBundle;
}

app.post('/api/payment/pay', async (req, res) => {
  const action = req.body.action;
  const amount = Number(req.body.total);
  const requestKey = req.body.requestKey;
  if (!action || !['membership','event_registration','visitor_registration'].includes(action.type)
    || !action.data || typeof action.data !== 'object' || Array.isArray(action.data)
    || !validRequestKey(requestKey) || !Number.isFinite(amount) || amount <= 0 || amount > 99999999.99 || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) {
    return res.status(400).json({error:'Geçersiz ödeme işlemi.'});
  }
  if (action.type === 'membership' && membershipPaymentsPaused()) {
    return res.status(503).json({ code: 'MEMBERSHIP_PAYMENTS_PAUSED', error: 'Yeni üyelik ödemelerine geçici olarak ara verildi.' });
  }
  const offerId = action.type === 'membership' ? action.data.offer_id : undefined;
  const offerCheckout = action.type === 'membership' && membershipPilotEnabled();
  if (offerCheckout && !isUuid(offerId)) return res.status(403).json({code:'MEMBERSHIP_APPROVAL_REQUIRED',error:'Ödeme için onaylı üyelik teklifi gerekli.'});
  if (!offerCheckout && offerId !== undefined) return res.status(403).json({error:'Teklif üzerinden ödeme açık değil.'});
  if (req.headers.authorization) {
    try { req.user = jwt.verify(req.headers.authorization.split(' ')[1], SECRET_KEY); }
    catch { return res.sendStatus(403); }
  }
  if (action.type !== 'visitor_registration') {
    if (!req.user?.id) return res.sendStatus(401);
    if (action.data.user_id && action.data.user_id !== req.user.id) return res.sendStatus(403);
    try {
      if (!(await pool.query('SELECT id FROM users WHERE id=$1',[req.user.id])).rowCount) return res.sendStatus(403);
      if (action.type === 'event_registration') {
        if (!meetingUuid(action.data.event_id)) return res.status(404).json({error:'Etkinlik bulunamadı.'});
        const eventRes = await pool.query('SELECT * FROM events WHERE id=$1',[action.data.event_id]);
        if (!eventRes.rowCount) return res.status(404).json({error:'Etkinlik bulunamadı.'});
        const event = eventRes.rows[0];
        const quantity = Math.max(1, Math.min(20, Number(action.data.quantity) || 1));
        action.data.quantity = quantity;
        if (eventMembershipPilot()) {
          const account = await readEventPricingAccount(pool, req.user.id);
          const groupMembership = await readEventGroupMembership(pool, event.group_id, account?.id);
          if (!account) return res.sendStatus(403);
          const entitlement = evaluateEventTicketEntitlement({ user: account, event, groupMembership });
          if (!entitlement.canAccess) return res.status(403).json({error:entitlement.accessError,code:entitlement.accessCode});
          if (!matchesEventCheckoutTotal(event.price, entitlement.effectivePrice, quantity, amount)) {
            return res.status(400).json({code:'EVENT_PRICE_CHANGED',error:'Ödeme tutarı güncel bilet fiyatıyla eşleşmiyor. Etkinlik sayfasını yenileyin.'});
          }
        }

        // Kontenjan kontrolü
        if (event.max_attendees) {
          const currentCount = (await pool.query('SELECT count(*)::int AS count FROM attendance WHERE event_id=$1',[event.id])).rows[0]?.count || 0;
          if (currentCount + quantity > event.max_attendees) {
            return res.status(409).json({ error: 'Etkinlik kontenjanı dolu.', code: 'CAPACITY_EXCEEDED' });
          }
        }
      }
    } catch { return res.status(500).json({error:'Ödeme hesabı doğrulanamadı.'}); }
    action.data = {...action.data,user_id:req.user.id,amount};
    if (action.type === 'membership') {
      const expected = typeof action.data.plan === 'string' && Object.hasOwn(membershipPrices,action.data.plan) ? membershipPrices[action.data.plan] : null;
      if ((!offerCheckout && (!expected || amount !== expected)) || req.body.promoCode || action.data.promoCode) return res.status(400).json({error:'Paket veya ödeme tutarı güncel fiyatla eşleşmiyor. Paket seçimini yenileyin.'});
      let account;
      try { account = (await pool.query('SELECT account_status FROM users WHERE id=$1',[req.user.id])).rows[0]; }
      catch { return res.status(503).json({error:'Ödeme hesabı doğrulanamadı.'}); }
      if (!account || !['ACTIVE','UNSUBSCRIBED','PENDING','RESTRICTED'].includes(account.account_status)) return res.status(403).json({error:'Kısıtlı hesap için ödeme başlatılamaz.'});
    }
  } else {
    if (typeof action.data.email !== 'string' || !action.data.email.trim() || typeof action.data.name !== 'string' || !action.data.name.trim()) {
      return res.status(400).json({error:'Ziyaretçi bilgileri eksik.'});
    }
    if (action.data.event_id) {
      if (!meetingUuid(action.data.event_id)) return res.status(404).json({error:'Etkinlik bulunamadı.'});
      const eventRes = await pool.query('SELECT * FROM events WHERE id=$1',[action.data.event_id]);
      if (!eventRes.rowCount) return res.status(404).json({error:'Etkinlik bulunamadı.'});
      const event = eventRes.rows[0];
      if (event.is_public !== true && event.group_id) {
        return res.status(403).json({error:'Bu etkinlik harici misafir katılımına kapalıdır.', code:'CLOSED_GROUP_EVENT'});
      }
      const quantity = Math.max(1, Math.min(20, Number(action.data.quantity) || 1));
      action.data.quantity = quantity;
      if (eventMembershipPilot() && !matchesEventCheckoutTotal(event.price, event.price, quantity, amount)) {
        return res.status(400).json({code:'EVENT_PRICE_CHANGED',error:'Ödeme tutarı güncel bilet fiyatıyla eşleşmiyor. Etkinlik sayfasını yenileyin.'});
      }

      if (event.max_attendees) {
        const currentCount = (await pool.query('SELECT count(*)::int AS count FROM attendance WHERE event_id=$1',[event.id])).rows[0]?.count || 0;
        if (currentCount + quantity > event.max_attendees) {
          return res.status(409).json({ error: 'Etkinlik kontenjanı dolu.', code: 'CAPACITY_EXCEEDED' });
        }
      }
    }
  }
  if (!process.env.SIPAY_API_URL || !process.env.SIPAY_APP_ID || !process.env.SIPAY_APP_SECRET || !process.env.SIPAY_MERCHANT_KEY) {
    return res.status(503).json({error:'Ödeme yapılandırması eksik.'});
  }
  const { 
    cardNumber, 
    cardHolderName, 
    expiryMonth, 
    expiryYear, 
    cvv, 
    total,
    email,
    phone,
    company,
    address,
    tax_number,
    tax_office
  } = req.body;
  
  if (!cardNumber || !cardHolderName || !expiryMonth || !expiryYear || !cvv || !total) {
    return res.status(400).json({ error: 'Eksik kart veya ödeme bilgileri.' });
  }

  // Payment credentials must be explicitly configured for this environment.
  const sipayApiUrl = process.env.SIPAY_API_URL;
  const sipayAppId = process.env.SIPAY_APP_ID;
  const sipayAppSecret = process.env.SIPAY_APP_SECRET;
  const sipayMerchantKey = process.env.SIPAY_MERCHANT_KEY;
  let invoice_id;
  let dispatched = false;
  try {
    const userId = req.user?.id || null;
    const planId = action.type === 'membership' ? action.data.plan : null;
    const fingerprint = paymentFingerprint(userId,amount,action);
    if (offerCheckout) {
      let claim;
      try {
        claim = await claimOfferPayment(pool, { offerId, userId, plan: planId, amount, requestKey, fingerprint });
      } catch (error) {
        return sendGroupMutationError(res, error);
      }
      invoice_id = claim.transaction.merchant_oid;
      if (!claim.shouldDispatch) return res.json(paymentReceipt(invoice_id,SECRET_KEY));
    } else {
      const reserved = await pool.query(`INSERT INTO payment_transactions
      (merchant_oid,user_id,plan_id,amount,status,action_type,action_data,request_key,request_fingerprint,initiation_state)
      VALUES($1,$2,$3,$4,'PENDING',$5,$6,$7,$8,'RESERVED') ON CONFLICT(request_key) DO NOTHING RETURNING *`,
      ['INV-'+crypto.randomUUID(),userId,planId,amount,action.type,JSON.stringify(action.data),requestKey,fingerprint]);
      const existing = reserved.rows[0] || (await pool.query('SELECT * FROM payment_transactions WHERE request_key=$1',[requestKey])).rows[0];
      if (!existing || existing.request_fingerprint !== fingerprint || existing.user_id !== userId) return res.status(409).json({error:'Bu ödeme anahtarı başka bir işlemde kullanılmış.'});
      invoice_id = existing.merchant_oid;
      if (!reserved.rowCount) {
        const claimed = await pool.query("UPDATE payment_transactions SET initiation_state='RESERVED' WHERE request_key=$1 AND initiation_state='NOT_SENT' AND status='PENDING' RETURNING merchant_oid",[requestKey]);
        if (!claimed.rowCount) return res.json(paymentReceipt(invoice_id,SECRET_KEY));
      }
    }
    // 1. Generate token
    const tokenResponse = await fetch(`${sipayApiUrl}/api/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        app_id: sipayAppId,
        app_secret: sipayAppSecret,
        app_lang: "tr"
      })
    });
    
    const tokenData = await tokenResponse.json();
    if (!tokenResponse.ok || Number(tokenData.status_code) !== 100 || typeof tokenData.data?.token !== 'string' || !tokenData.data.token) {
      await pool.query("UPDATE payment_transactions SET initiation_state='NOT_SENT' WHERE merchant_oid=$1 AND initiation_state='RESERVED'",[invoice_id]);
      return res.status(400).json({ 
        error: 'sipay_auth_failed', 
        message: 'Sipay kimlik doğrulama başarısız oldu: ' + tokenData.status_description 
      });
    }

    const sipayToken = tokenData.data.token;

    // 2. Generate Hash Signature
    
    // Sipay amount format is strictly string float with 2 decimal places in hash (e.g. "1000.00")
    const formattedTotal = parseFloat(total).toFixed(2);
    const hashParts = [
      formattedTotal,
      "1", // installment
      "TRY", // currency_code
      sipayMerchantKey,
      invoice_id
    ];
    
    const hash_key = generateSipayHash(hashParts, sipayAppSecret);

    // Get client IP
    const clientIp = req.headers['x-forwarded-for']?.split(',')[0].trim() || req.socket.remoteAddress || '127.0.0.1';

    // Normalize billing info
    const finalEmail = email || 'info@event4network.com';
    const finalPhone = phone ? phone.replace(/\D/g, '').slice(-10) : '5555555555';
    const finalAddress = address || 'Istanbul, Turkiye';
    const finalCompany = company || 'Bireysel';

    // Split name and surname for paySmart3D parameters
    const nameParts = cardHolderName.trim().split(/\s+/);
    const surname = nameParts.length > 1 ? nameParts.pop() : 'User';
    const name = nameParts.join(' ') || 'Sipay';

    // Setup return URLs
    const clientOrigin = req.headers.origin || 'https://www.event4network.com';
    const protocol = req.headers['x-forwarded-proto'] || (req.get('host').includes('localhost') || req.get('host').includes('127.0.0.1') ? req.protocol : 'https');
    const returnUrl = `${protocol}://${req.get('host')}/api/payment/sipay-callback/success?frontend_url=${encodeURIComponent(clientOrigin)}`;
    const cancelUrl = `${protocol}://${req.get('host')}/api/payment/sipay-callback/fail?frontend_url=${encodeURIComponent(clientOrigin)}`;

    // 3. Make 3D POS Payment Request
    const cleanCardNumber = cardNumber.replace(/\s+/g, '');
    const dispatch = await pool.query("UPDATE payment_transactions SET initiation_state='DISPATCHED' WHERE merchant_oid=$1 AND initiation_state='RESERVED' RETURNING merchant_oid",[invoice_id]);
    if (!dispatch.rowCount) return res.json(paymentReceipt(invoice_id,SECRET_KEY));
    dispatched = true; // No retry can dispatch a second charge after this durable boundary.
    const payResponse = await fetch(`${sipayApiUrl}/api/paySmart3D`, {
      method: 'POST',
      signal: AbortSignal.timeout(10_000),
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${sipayToken}`
      },
      body: JSON.stringify({
        cc_holder_name: cardHolderName,
        cc_no: cleanCardNumber,
        expiry_month: expiryMonth,
        expiry_year: expiryYear,
        cvv: cvv,
        currency_code: 'TRY',
        installments_number: 1,
        invoice_id: invoice_id,
        invoice_description: action?.type ? `E4N ${action.type}` : 'E4N Odeme',
        name: name,
        surname: surname,
        total: parseFloat(total),
        merchant_key: sipayMerchantKey,
        items: JSON.stringify([
          {
            name: action?.type ? `E4N ${action.type}` : "E4N Odeme",
            price: formattedTotal,
            quantity: 1,
            description: action?.type ? `E4N ${action.type}` : "E4N Odeme"
          }
        ]),
        cancel_url: cancelUrl,
        return_url: returnUrl,
        hash_key: hash_key,
        bill_address1: finalAddress,
        bill_phone: finalPhone,
        bill_email: finalEmail,
        ip: clientIp,
        response_method: 'POST',
        app_lang: 'tr',
        // Optional parameters required by schema (we pass empty strings to be safe)
        recurring_payment_interval: '',
        recurring_web_hook_key: '',
        maturity_period: '',
        payment_frequency: ''
      })
    });

    const contentType = payResponse.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const payData = await payResponse.json();
      return res.status(400).json({ 
        success: false, 
        error: payData.status_code, 
        message: payData.status_description || 'Ödeme başlatılamadı.' 
      });
    } else {
      const payDataHTML = await payResponse.text();
      // Sipay paySmart3D returns an HTML self-submitting form page
      if (!payResponse.ok || !payDataHTML.trim()) return res.status(502).json({error:'Ödeme doğrulaması başlatılamadı.'});
      const receiptToken = jwt.sign({invoice:invoice_id}, `${SECRET_KEY}:payment-receipt`, {audience:'e4n-payment-receipt',expiresIn:'24h'});
      return res.json({ success: true, is3D: true, html: payDataHTML, invoiceId: invoice_id, receiptToken });
    }
  } catch (err) {
    if (invoice_id && !dispatched) {
      try { await pool.query("UPDATE payment_transactions SET initiation_state='NOT_SENT' WHERE merchant_oid=$1 AND initiation_state='RESERVED'",[invoice_id]); } catch { /* Unknown state remains blocked from a new charge. */ }
    }
    console.error('Sipay 3D POS Error:', err);
    res.status(500).json({ error: 'system_error', message: err.message });
  }
});

installMembershipOffers(app, { pool, authenticateToken, membershipPrices, sendEmail });
installKabumiBookingAdmin(app, { pool, authenticateToken });
installIntroBookings(app, { pool, authenticateToken, sendEmail, limiter: createRateLimiter({ windowMs: 60 * 1000, max: 40 }) });
installIntroHosts(app, { pool, authenticateToken, limiter: createRateLimiter({ windowMs: 60 * 1000, max: 30 }) });
installCrmAdmin(app, { pool, authenticateToken });
installMemberForms(app, { pool, authenticateToken, requireActiveAdmin });
installMembershipIntroTasks(app, { pool, authenticateToken });
installMembershipOrientation(app, { pool, authenticateToken });
installMembershipDegreeReview(app, { pool, authenticateToken });
installHeadlessLmsCourse(app, { pool, authenticateToken });
installHeadlessLmsAssignments(app, { pool, authenticateToken });
installHeadlessLmsLessons(app, { pool, authenticateToken });
installHeadlessLmsAuthoring(app, { pool, authenticateToken });
installHeadlessLmsCourseRevisions(app, { pool, authenticateToken });
installHeadlessLmsLegacyMigration(app, { pool, authenticateToken });
installHeadlessLmsExams(app, { pool, authenticateToken });
installHeadlessCeuReview(app, { pool, authenticateToken });
installMembershipLearningHistory(app, { pool, authenticateToken });
installPaymentProcessing(app, {
  pool, secret: SECRET_KEY, generateHash: generateSipayHash,
  onEventPaid: async tx => {
    if (process.env.NODE_ENV === 'test') return;
    const { user_id, event_id } = tx.action_data;
    const event = (await pool.query('SELECT * FROM events WHERE id=$1',[event_id])).rows[0];
    if (!event) return;
    const client = pool;
            const userRes = await client.query('SELECT name, email FROM users WHERE id = $1', [user_id]);
            if (userRes.rows.length > 0) {
              const userInfo = userRes.rows[0];
              const formattedDate = new Date(event.start_at).toLocaleDateString('tr-TR', {
                weekday: 'long',
                year: 'numeric',
                month: 'long',
                day: 'numeric'
              });
              const formattedTime = new Date(event.start_at).toLocaleTimeString('tr-TR', {
                hour: '2-digit',
                minute: '2-digit'
              });

              let locationHtml = `<strong>Konum:</strong> ${event.location || ''}`;
              if (event.is_online) {
                locationHtml = `<strong>Konum:</strong> Online Toplantı<br/><strong>Toplantı Bağlantısı:</strong> <a href="${event.online_link || ''}" style="color: #ef4444; font-weight: bold;">${event.online_link || 'Toplantı linki katılım mailinde iletilecektir.'}</a>`;
              }

              const htmlContent = `
                <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e5e7eb; border-radius: 12px; background-color: #ffffff;">
                  <h2 style="color: #ef4444; font-size: 20px; margin-bottom: 20px; border-bottom: 2px solid #f3f4f6; padding-bottom: 10px;">Etkinlik Kaydınız Onaylandı!</h2>
                  <p>Merhaba <strong>${userInfo.name}</strong>,</p>
                  <p><strong>"${event.title}"</strong> etkinliğine kaydınız başarıyla tamamlanmıştır. Etkinlik detayları aşağıda yer almaktadır:</p>
                  
                  <div style="background-color: #f9fafb; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #ef4444;">
                    <p style="margin: 5px 0;">📅 <strong>Tarih:</strong> ${formattedDate}</p>
                    <p style="margin: 5px 0;">🕒 <strong>Saat:</strong> ${formattedTime}</p>
                    <p style="margin: 5px 0;">📍 ${locationHtml}</p>
                  </div>
                  
                  <p>Etkinlik saatinde görüşmek üzere.</p>
                  <hr style="border: 0; border-top: 1px solid #f3f4f6; margin: 20px 0;" />
                  <p style="font-size: 12px; color: #9ca3af; text-align: center;">Event4Network tarafından otomatik olarak gönderilmiştir.</p>
                </div>
              `;

              await sendEmail(userInfo.email, `Etkinlik Kaydınız Onaylandı: ${event.title}`, htmlContent);
            }
  }
});
/* --- VISITOR INVITATION ENDPOINTS --- */

// Send Visitor Invite (Auth required)
app.post('/api/visitor-invite', authenticateToken, async (req, res) => {
  const { email, origin } = req.body;
  if (!email) {
    return res.status(400).json({ error: 'E-posta adresi gereklidir.' });
  }
  
  try {
    // Generate token valid for 7 days
    const token = jwt.sign(
      { email: email.trim().toLowerCase(), inviter_id: req.user.id, type: 'visitor_invite' },
      SECRET_KEY,
      { expiresIn: '7d' }
    );
    
    // Construct invitation link
    const inviteLink = `${origin || 'http://localhost:5173'}/ziyaretci?token=${token}`;
    
    // Send email
    const subject = 'Ziyaretçi Daveti - Event4Network';
    const html = `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 25px; border: 1px solid #e2e8f0; border-radius: 16px; background-color: #ffffff; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1);">
        <div style="text-align: center; margin-bottom: 25px;">
          <h2 style="color: #ef4444; margin: 0; font-size: 28px; font-weight: 800; tracking-tight">Event4Network</h2>
          <p style="color: #64748b; margin: 5px 0 0 0; font-size: 14px; font-weight: 500;">Seçici Networking Platformu</p>
        </div>
        <div style="border-top: 1px solid #e2e8f0; padding-top: 25px;">
          <p style="font-size: 16px; color: #1e293b; line-height: 1.6;">Merhaba,</p>
          <p style="font-size: 16px; color: #1e293b; line-height: 1.6;">E4N (Event4Network) üyelerimizden biri tarafından platformumuzdaki toplantımıza ziyaretçi olarak katılmanız için davet edildiniz.</p>
          <p style="font-size: 16px; color: #1e293b; line-height: 1.6;">Aşağıdaki bağlantıya tıklayarak <strong>ücretsiz</strong> ziyaretçi kaydınızı oluşturabilirsiniz:</p>
          <div style="text-align: center; margin: 35px 0;">
            <a href="${inviteLink}" style="background-color: #ef4444; color: white; padding: 14px 30px; text-decoration: none; border-radius: 12px; font-weight: bold; font-size: 16px; display: inline-block; box-shadow: 0 4px 6px -1px rgba(239, 68, 68, 0.2);">Daveti Kabul Et ve Kaydol</a>
          </div>
          <p style="font-size: 16px; color: #1e293b; line-height: 1.6;">Toplantımızda sizi de aramızda görmekten memnuniyet duyacağız.</p>
        </div>
        <div style="border-top: 1px solid #e2e8f0; text-align: center; font-size: 12px; color: #94a3b8; margin-top: 30px; padding-top: 20px; line-height: 1.5;">
          Bu e-posta, talep üzerine Event4Network sistemi tarafından gönderilmiştir.<br />
          © 2026 Event4Network. Tüm Hakları Saklıdır.
        </div>
      </div>
    `;
    
    await sendEmail(email.trim().toLowerCase(), subject, html);
    res.json({ success: true });
  } catch (error) {
    console.error('Visitor invite error:', error);
    res.status(500).json({ error: error.message });
  }
});

// Verify Visitor Invite Token (Public)
app.get('/api/visitor-invite/verify', async (req, res) => {
  const { token } = req.query;
  if (typeof token !== 'string' || !token) {
    return res.status(400).json({ valid: false, code: 'INVALID_INVITE', error: 'Token gereklidir.' });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, SECRET_KEY);
    if (!decoded || typeof decoded !== 'object' || decoded.type !== 'visitor_invite' ||
        typeof decoded.email !== 'string' || !decoded.email.trim() ||
        typeof decoded.inviter_id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(decoded.inviter_id)) {
      return res.status(400).json({ valid: false, code: 'INVALID_INVITE', error: 'Geçersiz davetiye tipi veya içeriği.' });
    }
  } catch {
    return res.status(400).json({ valid: false, code: 'INVALID_INVITE', error: 'Davetiyenin süresi dolmuş veya geçersiz.' });
  }

  try {
    // Get inviter details
    const { rows } = await pool.query('SELECT name FROM users WHERE id = $1', [decoded.inviter_id]);
    const inviterName = rows.length > 0 ? rows[0].name : 'E4N Üyesi';
    
    res.json({
      valid: true,
      email: decoded.email,
      inviter_id: decoded.inviter_id,
      inviter_name: inviterName
    });
  } catch (err) {
    console.error('Invite lookup failed:', err);
    res.status(500).json({ code: 'INVITE_CHECK_FAILED', error: 'Davetiye kontrol edilemedi.' });
  }
});

// Public Visitors API
app.post('/api/visitors/apply', async (req, res) => {
  const { name, email, phone, company, profession, source, kvkk_accepted, inviter_id, title, web_linkedin, activity_area, duration, target_customer, why_join, value_add, previous_groups, form_data, token, event_id } = req.body;
  if (source === 'free_member_visitor') return res.status(400).json({ error: 'Grup ziyaret talebinizi üye panelinden gönderiniz.' });
  if (source === 'on_degerlendirme') return res.status(410).json({
    code: 'LEGACY_MEMBERSHIP_ENTRY_RETIRED',
    error: 'Tanışma isteği göndermek için üyelik hesabınızdan devam edin.',
  });
  try {
    let finalInviterId = inviter_id;
    let finalSource = source || 'web';
    let finalEmail = email;
    let paymentInfo = {};

    if (token) {
      try {
        const decoded = jwt.verify(token, SECRET_KEY);
        if (decoded.type === 'visitor_invite') {
          finalInviterId = decoded.inviter_id;
          finalSource = 'visitor_invite';
          finalEmail = decoded.email;
          paymentInfo = { payment_status: 'FREE', payment_amount: 0, invited: true };
        }
      } catch (err) {
        return res.status(400).json({ error: 'invalid_token', message: 'Davet linkinin süresi dolmuş veya geçersiz.' });
      }
    } else {
      paymentInfo = { payment_status: 'FREE', payment_amount: 0 };
    }

    const normalizedPhone = phone ? phone.replace(/\D/g, '').slice(-10) : '____NON_EXISTENT____';
    const normalizedEmail = finalEmail ? finalEmail.trim().toLowerCase() : '____NON_EXISTENT____';

    const checkDup = await pool.query(
      `SELECT id FROM public_visitors 
       WHERE status = 'REJECTED' 
       AND (form_data->>'rejection_type' = 'permanent')
       AND (
         (email IS NOT NULL AND email != '' AND LOWER(email) = $1)
         OR
         (phone IS NOT NULL AND phone != '' AND (phone = $2 OR REPLACE(REPLACE(REPLACE(REPLACE(phone, ' ', ''), '-', ''), '(', ''), ')', '') LIKE $3))
       )`,
      [normalizedEmail, phone, `%${normalizedPhone}`]
    );

    if (checkDup.rows.length > 0) {
      return res.status(400).json({ 
        error: 'blocked_rejection',
        message: `Başvurunuz Daha Önce Değerlendirilmiştir\n\nBu kişi veya şirket adına daha önce yapılan başvuru, E4N üyelik kriterleri kapsamında değerlendirilmiş ve uygun bulunmamıştır.\n\nAynı kişi veya şirket adına yeniden yapılacak başvurular değerlendirmeye alınmayacaktır.\n\nAnlayışınız için teşekkür ederiz.` 
      });
    }

    if (event_id) {
      const checkExist = await pool.query(
        `SELECT * FROM public_visitors WHERE LOWER(email) = $1 AND event_id = $2`,
        [normalizedEmail, event_id]
      );
      if (checkExist.rows.length > 0) {
        return res.status(201).json(checkExist.rows[0]);
      }
    }
    const finalFormData = {
      ...(form_data || {}),
      ...paymentInfo
    };

    const { rows } = await pool.query(
      'INSERT INTO public_visitors (name, email, phone, company, profession, source, kvkk_accepted, inviter_id, title, web_linkedin, activity_area, duration, target_customer, why_join, value_add, previous_groups, form_data, event_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18) RETURNING *',
      [name, finalEmail, phone, company, profession || 'Ziyaretçi', finalSource, kvkk_accepted || false, finalInviterId || null, title || null, web_linkedin || null, activity_area || null, duration || null, target_customer || null, why_join || null, value_add || null, previous_groups || null, finalFormData, event_id || null]
    );
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get(['/api/admin/public-visitors', '/api/public-visitors'], authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.status(403).json({ error: 'Access denied' });
  try {
    const { rows } = await pool.query(`
      SELECT pv.*, u.name as inviter_name, e.title as event_title, e.start_at as event_start_at 
      FROM public_visitors pv
      LEFT JOIN users u ON pv.inviter_id = u.id
      LEFT JOIN events e ON pv.event_id = e.id
      ORDER BY pv.created_at DESC
    `);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/admin/public-visitors/:id/status', authenticateToken, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.status(403).json({ error: 'Access denied' });
  const { status, group_id, form_data } = req.body;
  if (status === 'CONVERTED' && group_id && membershipPilotEnabled()) {
    return res.status(409).json({ code: 'MEMBERSHIP_JOURNEY_REQUIRED', error: 'Ziyaret hakkını Üyelik Süreci ekranından açın.' });
  }
  const { id } = req.params;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Update public_visitors status
    if (form_data) {
      await client.query('UPDATE public_visitors SET status = $1, form_data = COALESCE(form_data, \'{}\'::jsonb) || $3 WHERE id = $2', [status, id, JSON.stringify(form_data)]);
    } else {
      await client.query('UPDATE public_visitors SET status = $1 WHERE id = $2', [status, id]);
    }

    // 2. If it's a conversion to a group, create a record in the visitors table
    if (status === 'CONVERTED' && group_id) {
      // Get visitor details first
      const { rows } = await client.query('SELECT * FROM public_visitors WHERE id = $1', [id]);
      if (rows.length > 0) {
        const v = rows[0];
        try {
          // ensure uuid formatting or null
          let finalInviterId = v.inviter_id;
          if (!finalInviterId || finalInviterId === 'null' || finalInviterId === '') {
             finalInviterId = null;
          }
          await client.query(
            `INSERT INTO visitors (name, email, phone, company, profession, group_id, inviter_id, status, visited_at) 
             VALUES ($1, $2, $3, $4, $5, $6, $7, 'ATTENDED', NOW())`,
            [v.name, v.email, v.phone, v.company, v.profession, group_id, finalInviterId]
          );

          // 3. Send Email to Visitor
          const gRes = await client.query('SELECT * FROM groups WHERE id = $1', [group_id]);
          if (gRes.rows.length > 0) {
            const group = gRes.rows[0];
            const subject = group.visitor_email_subject || `${group.name} Ziyaretçi Davetiyesi`;
            
            // Calculate Next Meeting Date
            let nextDateStr = '-';
            const today = new Date();
            today.setHours(0,0,0,0);

            if (group.meeting_dates && Array.isArray(group.meeting_dates) && group.meeting_dates.length > 0) {
              const futureDates = group.meeting_dates
                .map(d => new Date(d))
                .filter(d => d >= today)
                .sort((a, b) => a.getTime() - b.getTime());
              
              if (futureDates.length > 0) {
                nextDateStr = futureDates[0].toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' });
              }
            } else if (group.meeting_day) {
              // Fallback to day of week calculation
              const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
              const targetDay = days.indexOf(group.meeting_day);
              if (targetDay !== -1) {
                let d = new Date();
                let diff = targetDay - d.getDay();
                if (diff <= 0) diff += 7;
                d.setDate(d.getDate() + diff);
                nextDateStr = d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' });
              }
            }

            let template = group.visitor_email_template || `
              <div style="font-family: sans-serif; line-height: 1.6; color: #333;">
                <p>Sayın <strong>{name}</strong>,</p>
                <p><strong>Event4Network (E4N)</strong>, iş insanlarının bir araya gelerek güvene dayalı, sürdürülebilir iş ilişkileri kurduğu seçici bir networking platformudur.</p>
                <p>Klasik networking anlayışının aksine, yüzeysel tanışmalar yerine güçlü bağlar ve nitelikli iş yönlendirmeleri oluşturmayı hedeflemektedir.</p>
                <p>Sizleri de bu yapıyı yakından tanıyabileceğiniz online toplantımıza davet etmek isteriz.</p>
                <div style="background: #f9f9f9; padding: 15px; border-radius: 8px; margin: 20px 0; border-left: 4px solid #4f46e5;">
                  <p style="margin: 5px 0;">📅 <strong>Tarih:</strong> {meeting_date}</p>
                  <p style="margin: 5px 0;">🕢 <strong>Saat:</strong> {meeting_time}</p>
                  <p style="margin: 5px 0;">🔗 <strong>Katılım Linki:</strong> <a href="{meeting_link}" style="color: #4f46e5;">{meeting_link}</a></p>
                </div>
                <p>Toplantımızda hem sistemi daha detaylı aktaracak hem de katılımcılarla birebir tanışma fırsatı bulabileceksiniz.</p>
                <p>Ayrıca öncesinde incelemek isterseniz:<br/>
                📱 <strong>Instagram:</strong> <a href="https://www.instagram.com/event4network/" style="color: #4f46e5;">https://www.instagram.com/event4network/</a></p>
                <p>Katılımınızı bekliyoruz.<br/>Görüşmek üzere.</p>
                <p>İyi günler dileriz.</p>
              </div>
            `;

            // Replace placeholders
            const html = template
              .replace(/{name}/g, v.name)
              .replace(/{group_name}/g, group.name)
              .replace(/{meeting_day}/g, group.meeting_day || '-')
              .replace(/{meeting_time}/g, group.meeting_time || '-')
              .replace(/{meeting_link}/g, group.meeting_link || '-')
              .replace(/{meeting_date}/g, nextDateStr);

            await sendEmail(v.email, subject, html);
          }
        } catch (insertError) {
          console.error('[VISITOR CONVERSION ERROR]:', insertError);
          throw new Error('Ziyaretçi işlemleri sırasında hata: ' + insertError.message);
        }
      }
    }

    await client.query('COMMIT');
    res.json({ success: true });
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('[PUBLIC VISITOR STATUS UPDATE ERROR]:', e);
    res.status(500).json({ error: e.message });
  } finally {
    client.release();
  }
});




// --- NOTIFICATIONS ---


// --- LMS (E-Akademi & Sınavlar) ---

// Kurslar Listesi (Kullanıcı / Genel görünüm)
app.get('/api/courses', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT c.*, 
             (SELECT count(*)::int FROM lessons l WHERE l.course_id = c.id) as lesson_count,
             (SELECT count(*)::int FROM enrollments e WHERE e.course_id = c.id AND e.user_id = $1) as is_enrolled
      FROM courses c
      WHERE c.status = 'ACTIVE'
      ORDER BY c.created_at DESC
    `, [req.user.id]);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Kurs Detayı (Dersler ile birlikte)
app.get('/api/courses/:id', authenticateToken, async (req, res) => {
  try {
    const courseRes = await pool.query('SELECT * FROM courses WHERE id = $1', [req.params.id]);
    if (courseRes.rows.length === 0) return res.status(404).json({ error: 'Course not found' });
    if (courseRes.rows[0].status !== 'ACTIVE' && !await isCurrentAdmin(req.user)) return res.sendStatus(403);
    
    const lessonsRes = await pool.query('SELECT * FROM lessons WHERE course_id = $1 ORDER BY order_index ASC, created_at ASC', [req.params.id]);
    
    res.json({
      ...courseRes.rows[0],
      lessons: lessonsRes.rows
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// LMS Kurs Listesi (Admin tümünü, Üye aktifleri görür)
// Members must never receive answer keys; grading happens only in POST /api/lms/exams/:id/attempts.
const lmsQuestionForMember = ({ correct_answers, correct, ...question }) => question;
const lmsExamsForViewer = (rows, isAdmin) => isAdmin
  ? rows
  : rows.map(exam => ({ ...exam, questions: (exam.questions || []).map(lmsQuestionForMember) }));

app.get('/api/lms/courses', authenticateToken, async (req, res) => {
  try {
    const isAdmin = await isCurrentAdmin(req.user);
    const query = isAdmin
      ? `SELECT c.*, 
                (SELECT count(*)::int FROM lessons l WHERE l.course_id = c.id) as lesson_count,
                (SELECT count(*)::int FROM enrollments e WHERE e.course_id = c.id AND e.user_id = $1) as is_enrolled
         FROM courses c
         ORDER BY c.created_at DESC`
      : `SELECT c.*, 
                (SELECT count(*)::int FROM lessons l WHERE l.course_id = c.id) as lesson_count,
                (SELECT count(*)::int FROM enrollments e WHERE e.course_id = c.id AND e.user_id = $1) as is_enrolled
         FROM courses c
         WHERE c.status = 'ACTIVE'
         ORDER BY c.created_at DESC`;
    const { rows } = await pool.query(query, [req.user.id]);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// LMS Kurs Detayı
app.get('/api/lms/courses/:id', authenticateToken, async (req, res) => {
  try {
    const courseRes = await pool.query('SELECT * FROM courses WHERE id = $1', [req.params.id]);
    if (courseRes.rows.length === 0) return res.status(404).json({ error: 'Course not found' });
    if (courseRes.rows[0].status !== 'ACTIVE' && !await isCurrentAdmin(req.user)) return res.sendStatus(403);
    
    const lessonsRes = await pool.query('SELECT * FROM lessons WHERE course_id = $1 ORDER BY order_index ASC, created_at ASC', [req.params.id]);
    const examsRes = await pool.query('SELECT * FROM exams WHERE course_id = $1 ORDER BY created_at DESC', [req.params.id]);
    
    res.json({
      ...courseRes.rows[0],
      lessons: lessonsRes.rows,
      exams: examsRes.rows
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// LMS Yeni Kurs Oluşturma (Admin)
app.post('/api/lms/courses', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.status(403).json({ error: 'Admin access required' });
  const { title, description, status = 'ACTIVE', group_id } = req.body;
  if (!title || !title.trim()) return res.status(400).json({ error: 'Kurs başlığı zorunludur' });
  try {
    const validStatus = status === 'DRAFT' ? 'DRAFT' : 'ACTIVE';
    const { rows } = await pool.query(
      `INSERT INTO courses (title, description, status, created_by, group_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [title.trim(), description || '', validStatus, req.user.id, group_id || null]
    );
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// LMS Kurs Güncelleme (Admin)
app.put('/api/lms/courses/:id', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.status(403).json({ error: 'Admin access required' });
  const { title, description, status, group_id } = req.body;
  try {
    const existing = await pool.query('SELECT * FROM courses WHERE id = $1', [req.params.id]);
    if (existing.rows.length === 0) return res.status(404).json({ error: 'Course not found' });
    const current = existing.rows[0];
    const newStatus = status ? (status === 'DRAFT' ? 'DRAFT' : 'ACTIVE') : current.status;
    const { rows } = await pool.query(
      `UPDATE courses
       SET title = COALESCE($1, title),
           description = COALESCE($2, description),
           status = $3,
           group_id = COALESCE($4, group_id)
       WHERE id = $5 RETURNING *`,
      [title ? title.trim() : null, description !== undefined ? description : null, newStatus, group_id !== undefined ? group_id : null, req.params.id]
    );
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// LMS Kurs Silme (Admin)
app.delete('/api/lms/courses/:id', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.status(403).json({ error: 'Admin access required' });
  try {
    const result = await pool.query('DELETE FROM courses WHERE id = $1 RETURNING id', [req.params.id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Course not found' });
    res.json({ success: true, id: req.params.id });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// LMS Kursa Ait Dersleri Listeleme
app.get('/api/lms/courses/:id/lessons', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT l.*,
             COALESCE(
               (SELECT json_agg(m ORDER BY m.created_at ASC)
                FROM materials m WHERE m.lesson_id = l.id),
               '[]'::json
             ) as materials
      FROM lessons l
      JOIN courses c ON c.id = l.course_id
      WHERE l.course_id = $1 AND ($2::boolean OR c.status = 'ACTIVE')
      ORDER BY l.order_index ASC, l.created_at ASC
    `, [req.params.id, await isCurrentAdmin(req.user)]);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// LMS Kursa Ders Ekleme (Admin)
app.post('/api/lms/courses/:id/lessons', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.status(403).json({ error: 'Admin access required' });
  const { title, order_index = 0 } = req.body;
  if (!title || !title.trim()) return res.status(400).json({ error: 'Ders başlığı zorunludur' });
  try {
    const { rows } = await pool.query(
      `INSERT INTO lessons (course_id, title, order_index)
       VALUES ($1, $2, $3) RETURNING *`,
      [req.params.id, title.trim(), Number(order_index) || 0]
    );
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// LMS Ders Güncelleme (Admin)
app.put('/api/lms/lessons/:id', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.status(403).json({ error: 'Admin access required' });
  const { title, order_index } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE lessons
       SET title = COALESCE($1, title),
           order_index = COALESCE($2, order_index)
       WHERE id = $3 RETURNING *`,
      [title ? title.trim() : null, order_index !== undefined ? Number(order_index) : null, req.params.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Lesson not found' });
    res.json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// LMS Ders Silme (Admin)
app.delete('/api/lms/lessons/:id', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.status(403).json({ error: 'Admin access required' });
  try {
    const result = await pool.query('DELETE FROM lessons WHERE id = $1 RETURNING id', [req.params.id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Lesson not found' });
    res.json({ success: true, id: req.params.id });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// LMS Derse Ait Materyalleri Listeleme
app.get('/api/lms/lessons/:id/materials', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT m.* FROM materials m JOIN lessons l ON l.id=m.lesson_id
      JOIN courses c ON c.id=l.course_id WHERE m.lesson_id=$1 AND ($2::boolean OR c.status='ACTIVE')
      ORDER BY m.created_at ASC`, [req.params.id, await isCurrentAdmin(req.user)]);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// LMS Derse Materyal Ekleme (Admin)
app.post('/api/lms/lessons/:id/materials', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.status(403).json({ error: 'Admin access required' });
  const { type = 'doc', title, url } = req.body;
  if (!title || !title.trim()) return res.status(400).json({ error: 'Materyal başlığı zorunludur' });
  if (!url || !url.trim()) return res.status(400).json({ error: 'Materyal URL zorunludur' });
  const validType = type === 'video' ? 'video' : 'doc';
  try {
    const { rows } = await pool.query(
      `INSERT INTO materials (lesson_id, type, title, url)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [req.params.id, validType, title.trim(), url.trim()]
    );
    res.status(201).json(rows[0]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// LMS Materyal Silme (Admin)
app.delete('/api/lms/materials/:id', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.status(403).json({ error: 'Admin access required' });
  try {
    const result = await pool.query('DELETE FROM materials WHERE id = $1 RETURNING id', [req.params.id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Material not found' });
    res.json({ success: true, id: req.params.id });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// LMS Kursa Kaydolma (Enrollment)
app.post('/api/lms/courses/:id/enroll', authenticateToken, async (req, res) => {
  try {
    const isAdmin = await isCurrentAdmin(req.user);
    const { rows } = await pool.query(
      `INSERT INTO enrollments (course_id, user_id)
       SELECT id, $2 FROM courses WHERE id=$1 AND ($3::boolean OR status='ACTIVE')
       ON CONFLICT (course_id, user_id) DO NOTHING
       RETURNING *`,
      [req.params.id, req.user.id, isAdmin]
    );
    if (!rows.length) {
      const { rowCount } = await pool.query("SELECT 1 FROM courses WHERE id=$1 AND ($2::boolean OR status='ACTIVE')", [req.params.id, isAdmin]);
      if (!rowCount) return res.status(isAdmin ? 404 : 403).json({ error: 'Bu kurs üyeye açık değil.' });
    }
    res.json({
      enrolled: true,
      course_id: req.params.id,
      user_id: req.user.id,
      created: rows.length > 0
    });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// LMS Sınavları Listeleme
app.get('/api/lms/exams', authenticateToken, async (req, res) => {
  try {
    const isAdmin = await isCurrentAdmin(req.user);
    const { rows } = await pool.query(`
      SELECT e.*,
             COALESCE(
               (SELECT json_agg(
                  json_build_object(
                    'id', q.id,
                    'exam_id', q.exam_id,
                    'type', q.type,
                    'question_text', q.question_text,
                    'text', q.question_text,
                    'options', q.options,
                    'correct_answers', q.correct_answers,
                    'correct', q.correct_answers->>0,
                    'score', q.score
                  ) ORDER BY q.id
                ) FROM questions q WHERE q.exam_id = e.id),
               '[]'::json
             ) as questions,
             (SELECT count(*)::int FROM exam_attempts ea WHERE ea.exam_id = e.id AND ea.user_id = $1) as my_attempts,
             (SELECT MAX(score)::int FROM exam_attempts ea WHERE ea.exam_id = e.id AND ea.user_id = $1) as my_best_score,
             (SELECT bool_or(passed) FROM exam_attempts ea WHERE ea.exam_id = e.id AND ea.user_id = $1) as my_passed
      FROM exams e
      LEFT JOIN courses c ON c.id=e.course_id
      WHERE $2::boolean OR e.course_id IS NULL OR c.status='ACTIVE'
      ORDER BY e.created_at DESC
    `, [req.user.id, isAdmin]);
    res.json(lmsExamsForViewer(rows, isAdmin));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// LMS Kursa Bağlı Sınavları Listeleme
app.get('/api/lms/courses/:id/exams', authenticateToken, async (req, res) => {
  try {
    const isAdmin = await isCurrentAdmin(req.user);
    const { rows } = await pool.query(`
      SELECT e.*,
             COALESCE(
               (SELECT json_agg(
                  json_build_object(
                    'id', q.id,
                    'exam_id', q.exam_id,
                    'type', q.type,
                    'question_text', q.question_text,
                    'text', q.question_text,
                    'options', q.options,
                    'correct_answers', q.correct_answers,
                    'correct', q.correct_answers->>0,
                    'score', q.score
                  ) ORDER BY q.id
                ) FROM questions q WHERE q.exam_id = e.id),
               '[]'::json
             ) as questions
      FROM exams e
      JOIN courses c ON c.id=e.course_id
      WHERE e.course_id = $1 AND ($2::boolean OR c.status='ACTIVE')
      ORDER BY e.created_at DESC
    `, [req.params.id, isAdmin]);
    res.json(lmsExamsForViewer(rows, isAdmin));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// LMS Sınav Sorularını Getirme
app.get('/api/lms/exams/:id/questions', authenticateToken, async (req, res) => {
  try {
    const isAdmin = await isCurrentAdmin(req.user);
    const { rows } = await pool.query(`
      SELECT q.id, q.exam_id, q.type, q.question_text, q.question_text as text,
             q.options, q.correct_answers, q.correct_answers->>0 as correct, q.score
      FROM questions q JOIN exams e ON e.id=q.exam_id LEFT JOIN courses c ON c.id=e.course_id
      WHERE q.exam_id = $1 AND ($2::boolean OR e.course_id IS NULL OR c.status='ACTIVE')
      ORDER BY q.id ASC
    `, [req.params.id, isAdmin]);
    res.json(isAdmin ? rows : rows.map(lmsQuestionForMember));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// LMS Sınav Oluşturma veya Güncelleme (Admin)
app.post('/api/lms/exams', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.status(403).json({ error: 'Admin access required' });
  const { id, title, duration, duration_minutes, passingScore, pass_score, course_id, questions = [] } = req.body;
  if (!title || !title.trim()) return res.status(400).json({ error: 'Sınav başlığı zorunludur' });
  const durationVal = Number(duration || duration_minutes) || 30;
  const passScoreVal = Number(passingScore || pass_score) || 60;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let examId = id;
    let examRow;

    if (examId) {
      const updateRes = await client.query(
        `UPDATE exams
         SET title = $1, duration_minutes = $2, pass_score = $3
         WHERE id = $4 RETURNING *`,
        [title.trim(), durationVal, passScoreVal, examId]
      );
      if (updateRes.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Exam not found' });
      }
      examRow = updateRes.rows[0];
      await client.query('DELETE FROM questions WHERE exam_id = $1', [examId]);
    } else {
      let targetCourseId = course_id;
      if (!targetCourseId) {
        const firstCourse = await client.query('SELECT id FROM courses LIMIT 1');
        if (firstCourse.rows.length > 0) {
          targetCourseId = firstCourse.rows[0].id;
        } else {
          const defaultCourse = await client.query(
            "INSERT INTO courses (title, description, status) VALUES ('Genel Akademi Eğitimi', 'Temel Sistem Eğitimi', 'ACTIVE') RETURNING id"
          );
          targetCourseId = defaultCourse.rows[0].id;
        }
      }
      const insertRes = await client.query(
        `INSERT INTO exams (course_id, title, duration_minutes, pass_score)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [targetCourseId, title.trim(), durationVal, passScoreVal]
      );
      examRow = insertRes.rows[0];
      examId = examRow.id;
    }

    if (Array.isArray(questions) && questions.length > 0) {
      for (const q of questions) {
        const qText = q.text || q.question_text || '';
        const qOptions = Array.isArray(q.options) ? q.options : [];
        const qCorrect = q.correct_answers ? (Array.isArray(q.correct_answers) ? q.correct_answers : [q.correct_answers]) : (q.correct ? [q.correct] : []);
        const qScore = Number(q.score || q.points) || 10;
        const qType = q.type === 'multi' ? 'multi' : 'single';

        await client.query(
          `INSERT INTO questions (exam_id, type, question_text, options, correct_answers, score)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [examId, qType, qText, JSON.stringify(qOptions), JSON.stringify(qCorrect), qScore]
        );
      }
    }

    await client.query('COMMIT');

    const questionsRes = await pool.query(
      `SELECT id, exam_id, type, question_text, question_text as text,
              options, correct_answers, correct_answers->>0 as correct, score
       FROM questions WHERE exam_id = $1 ORDER BY id ASC`,
      [examId]
    );

    res.json({
      ...examRow,
      questions: questionsRes.rows
    });
  } catch (e) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: e.message });
  } finally {
    client.release();
  }
});

// LMS Sınav Silme (Admin)
app.delete('/api/lms/exams/:id', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.status(403).json({ error: 'Admin access required' });
  try {
    const result = await pool.query('DELETE FROM exams WHERE id = $1 RETURNING id', [req.params.id]);
    if (result.rows.length === 0) return res.status(404).json({ error: 'Exam not found' });
    res.json({ success: true, id: req.params.id });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// LMS Sınav Çözümü Gönderme (Attempt Submission & Otomatik Puanlama & Başarı Ödülü)
app.post('/api/lms/exams/:id/attempts', authenticateToken, async (req, res) => {
  const { answers = {}, started_at } = req.body || {};
  const examId = req.params.id;
  const userId = req.user.id;
  if (!answers || typeof answers !== 'object' || Array.isArray(answers)) {
    return res.status(400).json({ error: 'answers must be an object keyed by question id' });
  }

  const client = await pool.connect();
  let committed = false;
  try {
    await client.query('BEGIN');
    const examRes = await client.query(`SELECT e.* FROM exams e LEFT JOIN courses c ON c.id=e.course_id
      WHERE e.id=$1 AND ($2::boolean OR e.course_id IS NULL OR c.status='ACTIVE')`, [examId, await isCurrentAdmin(req.user, client)]);
    if (examRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Exam not found' });
    }
    const exam = examRes.rows[0];

    const { rows: questions } = await client.query('SELECT * FROM questions WHERE exam_id = $1', [examId]);
    if (questions.length === 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Bu sınavda soru bulunmuyor' });
    }

    const { score: calculatedScore, passed: isPassed } = gradeLmsExam(questions, answers, exam.pass_score);

    const attemptRes = await client.query(
      `INSERT INTO exam_attempts (exam_id, user_id, started_at, completed_at, score, passed, answers)
       VALUES ($1, $2, COALESCE($3::timestamptz, NOW()), NOW(), $4, $5, $6) RETURNING *`,
      [examId, userId, started_at || null, calculatedScore, isPassed, JSON.stringify(answers)]
    );

    const firstPass = isPassed && await grantLegacyExamCredit(client, userId, exam, attemptRes.rows[0].id);

    await client.query('COMMIT');
    committed = true;

    if (firstPass) {
      try { await calculateMemberScore(userId); }
      catch (scoringErr) { console.error('Member score recalculation error:', scoringErr); }
    }

    res.status(201).json({
      attempt: attemptRes.rows[0],
      score: calculatedScore,
      passed: isPassed,
      pass_score: exam.pass_score,
      first_pass: firstPass
    });
  } catch (e) {
    if (!committed) await client.query('ROLLBACK').catch(() => {});
    res.status(500).json({ error: e.message });
  } finally {
    client.release();
  }
});

// LMS Sınav Çözüm Geçmişi
app.get('/api/lms/exams/:id/attempts', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT * FROM exam_attempts WHERE exam_id = $1 AND user_id = $2 ORDER BY started_at DESC',
      [req.params.id, req.user.id]
    );
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});


// --- SYSTEM SETTINGS (Email Templates etc) ---
app.get('/api/admin/system-settings', authenticateToken, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.sendStatus(403);
  try {
    const { rows } = await pool.query('SELECT * FROM system_settings');
    const settings = rows.reduce((acc, curr) => ({ ...acc, [curr.key]: curr.value }), {});
    res.json(settings);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/admin/system-settings', authenticateToken, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.sendStatus(403);
  const { key, value } = req.body;
  try {
    await pool.query(
      'INSERT INTO system_settings (key, value, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (key) DO UPDATE SET value = $2, updated_at = NOW()',
      [key, value]
    );
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Send Membership Invite to Visitor
app.post('/api/admin/visitors/:id/send-membership-invite', authenticateToken, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.status(403).json({ error: 'Access denied' });
  if (membershipPilotEnabled()) {
    return res.status(409).json({ code: 'MEMBERSHIP_JOURNEY_REQUIRED', error: 'Üyelik teklifi, doğrulanmış ziyaret üzerinden grup başkanı tarafından gönderilir.' });
  }
  const { id } = req.params;
  try {
    // 1. Get visitor and group info
    const { rows } = await pool.query(`
      SELECT v.*, g.name as group_name 
      FROM visitors v 
      JOIN groups g ON v.group_id = g.id 
      WHERE v.id = $1
    `, [id]);
    
    if (rows.length === 0) return res.status(404).json({ error: 'Visitor not found' });
    const v = rows[0];

    // 2. Get Template (Global fallback)
    const setRes = await pool.query("SELECT value FROM system_settings WHERE key = 'membership_invite_template'");
    let template = setRes.rows[0]?.value || `
      <h2>Üyelik Daveti</h2>
      <p>Sayın {name},</p>
      <p>{group_name} grubumuzdaki toplantımıza katılımınız için teşekkür ederiz.</p>
      <p>Sizi de E4N ailesinin bir parçası olarak görmekten mutluluk duyarız.</p>
    `;

    const html = template
      .replace(/{name}/g, v.name)
      .replace(/{group_name}/g, v.group_name);

    await sendEmail(v.email, 'Üyelik Daveti - Event4Network', html);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Delete Visitor from Group
app.delete('/api/admin/visitors/:id', authenticateToken, async (req, res) => {
  const { id } = req.params;
  try {
    const removed = await pool.query(`DELETE FROM visitors v WHERE v.id=$1
      AND to_jsonb(v)->>'membership_visit_right_id' IS NULL`, [id]);
    if (!removed.rowCount) {
      const existing = await pool.query('SELECT 1 FROM visitors WHERE id=$1', [id]);
      if (!existing.rowCount) return res.status(404).json({ error: 'Visitor not found' });
      return res.status(409).json({ code: 'MEMBERSHIP_VISIT_HISTORY', error: 'Üyelik sürecine bağlı ziyaret geçmişi saklanır.' });
    }
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// --- GROUP MANAGEMENT ENDPOINTS (ADDED) ---

// Delete Group
app.delete('/api/groups/:id', authenticateToken, requireActiveAdmin, async (req,res)=>{
  res.set('Cache-Control','private, no-store');
  if(!isUuid(req.user.id)||!isUuid(req.params.id)||Object.keys(req.query).length||Object.keys(req.body||{}).length)return res.status(400).json({error:'Geçersiz grup silme işlemi.'});
  let client;
  try{client=await pool.connect();await beginGroupMutation(client);await requireCurrentAdmin(client,req.user.id);
    await setMembershipOperationContext(client,req.user.id,'GROUP_DELETION');
    if(!(await client.query('DELETE FROM groups WHERE id=$1 RETURNING id',[req.params.id])).rowCount)throw groupError('GROUP_NOT_FOUND','Grup bulunamadı.',404);
    await client.query('COMMIT');res.json({success:true});
  }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});sendGroupMutationError(res,error);}finally{client?.release();}
});

// Group Activities (One-to-Ones for Group Manager)
app.get('/api/groups/:id/activities', authenticateToken, async (req, res) => {
  try {
    if (membershipPilotEnabled()) {
      if (!isUuid(req.params.id)) return res.status(400).json({error:'Geçersiz grup.'});
      if (!await hasPilotGroupAccess(pool, req.user.id, req.params.id)) {
        return res.status(403).json({error:'Grup etkinliklerini görüntüleme yetkiniz yok.'});
      }
    }
    const { rows } = await pool.query(
      `SELECT o.*, u1.name as requester_name, u2.name as partner_name, u1.profession as requester_profession
       FROM one_to_ones o
       JOIN users u1 ON o.requester_id = u1.id
       JOIN users u2 ON o.partner_id = u2.id
       JOIN group_members gm ON u1.id = gm.user_id
       WHERE gm.group_id = $1 AND gm.status = 'ACTIVE'
       ORDER BY o.meeting_date DESC LIMIT 20`,
      [req.params.id]
    );
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Power Teams
app.get('/api/power-teams', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM power_teams ORDER BY name ASC');
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/power-teams/:id', authenticateToken, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.sendStatus(403);
  try {
    await pool.query('DELETE FROM power_teams WHERE id = $1', [req.params.id]);
    res.json({ success: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/power-teams/:id/members', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT u.id, u.name as full_name, u.profession, u.email, u.role, u.performance_score, u.performance_color, 
       ptm.status, ptm.joined_at as created_at, ptm.role as group_title
       FROM power_team_members ptm 
       JOIN users u ON ptm.user_id = u.id 
       WHERE ptm.power_team_id = $1`,
      [req.params.id]
    );
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/power-teams/:id/referrals', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT r.*, g.name as from_member_name
       FROM referrals r
       JOIN users g ON r.giver_id = g.id
       JOIN power_team_members ptm ON g.id = ptm.user_id
       WHERE ptm.power_team_id = $1 AND ptm.status = 'ACTIVE'
       ORDER BY r.created_at DESC`,
      [req.params.id]
    );
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.get('/api/power-teams/:id/synergy', authenticateToken, async (req, res) => {
  try {
    // Synergy requires receiver_id which is missing in current DB schema.
    // Returning empty array or dummy data until schema is fixed.
    /*
    const { rows } = await pool.query(`...`);
    res.json(rows);
    */
    res.json([]);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Ziyaretçi listesini yalnız grubun üyeleri görür; iletişim ve fatura bilgileri yönetim ve ziyaret sorumlularına açıktır.
app.get('/api/groups/:id/visitors', authenticateToken, async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    if (!isUuid(req.params.id)) return res.status(400).json({ error: 'Geçersiz grup.' });
    const { rows: [access] } = await pool.query(`SELECT u.role='ADMIN' AS admin,
        gm.user_id IS NOT NULL AS member,
        (gm.role='PRESIDENT' OR to_jsonb(u)->>'group_title' IN ('PRESIDENT','VISITOR_PRESIDENT','MEMBERSHIP_PRESIDENT')) AS manages
      FROM users u LEFT JOIN group_members gm ON gm.user_id=u.id AND gm.group_id=$2 AND gm.status='ACTIVE'
      WHERE u.id=$1 AND u.account_status='ACTIVE'`, [req.user.id, req.params.id]);
    const allowed = access && (access.admin || (access.member &&
      (!membershipPilotEnabled() || await hasPilotGroupAccess(pool, req.user.id, req.params.id))));
    if (!allowed) return res.status(403).json({ error: 'Grup ziyaretçilerini görüntüleme yetkiniz yok.' });
    const fullDetail = access.admin || access.manages;
    const { rows } = await pool.query(
      `SELECT v.*, u.name as inviter_name 
       FROM visitors v 
       LEFT JOIN users u ON v.inviter_id = u.id 
       WHERE v.group_id = $1 
       ORDER BY v.visited_at DESC`,
      [req.params.id]
    );
    res.json(fullDetail ? rows : rows.map(({ id, group_id, inviter_id, inviter_name, name, profession, company, status, visited_at }) =>
      ({ id, group_id, inviter_id, inviter_name, name, profession, company, status, visited_at })));
  } catch (error) {
    console.error('Group visitors read failed:', error.code || 'UNKNOWN');
    res.status(500).json({ error: 'Grup ziyaretçileri yüklenemedi.' });
  }
});

installGroupApplications(app,{pool,authenticateToken});

// Get User's Pending Group Requests
app.get('/api/user/group-requests', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT g.id FROM groups g
      JOIN group_members gm ON g.id = gm.group_id
      WHERE gm.user_id = $1 AND gm.status = 'REQUESTED'
  `, [req.user.id]);
    res.json(rows.map(r => r.id));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Update Group Member Status (Approve/Reject)
app.put('/api/groups/:id/members/:userId', authenticateToken, async (req, res) => {
  res.set('Cache-Control','private, no-store');
  const {status}=req.body||{};
  if(!isUuid(req.user.id)||!isUuid(req.params.id)||!isUuid(req.params.userId)||!['ACTIVE','INACTIVE','REQUESTED'].includes(status)
      ||Object.keys(req.query).length||Object.keys(req.body||{}).some(key=>key!=='status'))return res.status(400).json({error:'Geçersiz grup üye işlemi.'});
  let client;
  try {
    client=await pool.connect();await beginGroupMutation(client);
    await requireGroupManager(client,req.user.id,req.params.id);
    await setMembershipOperationContext(client,req.user.id,'MEMBER_STATUS');
    if((await client.query("SELECT id FROM group_applications WHERE group_id=$1 AND user_id=$2 AND state IN ('AWAITING_CALL','INTERVIEWED')",[req.params.id,req.params.userId])).rowCount)throw groupError('APPLICATION_WORKFLOW_REQUIRED','Başvuruyu görüşme kuyruğundan sonuçlandırın.');
    const {rows}=await client.query('UPDATE group_members SET status=$1 WHERE group_id=$2 AND user_id=$3 RETURNING *',[status,req.params.id,req.params.userId]);
    if(!rows.length)throw groupError('MEMBERSHIP_NOT_FOUND','Grup üyelik kaydı bulunamadı.',404);
    if(status==='ACTIVE'){await enforceGroupCapacity(client,[req.params.id]);await ensureOfferForActivatedMember(client,req.params.userId,req.params.id,req.user.id);}
    await client.query('COMMIT');res.json(rows[0]);
  }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});sendGroupMutationError(res,error);}
  finally{client?.release();}
});

// Join Power Team Request: replay preserves an already active membership.
app.post('/api/power-teams/:id/join', authenticateToken, async (req,res)=>{
  res.set('Cache-Control','private, no-store');
  if(!isUuid(req.user.id)||!isUuid(req.params.id)||Object.keys(req.query).length||Object.keys(req.body||{}).length)return res.status(400).json({error:'Geçersiz lonca başvurusu.'});
  let client;
  try{
    client=await pool.connect();await beginGroupMutation(client);
    const actor=(await client.query('SELECT account_status FROM users WHERE id=$1 FOR UPDATE',[req.user.id])).rows[0];
    if(!actor)throw groupError('UNAUTHENTICATED','Oturum bulunamadı.',401);
    if(actor.account_status!=='ACTIVE')throw groupError('PAYMENT_REQUIRED','Üyelik ödemesi tamamlanmadığı için loncaya katılım sağlayamazsınız.',403);
    if(!(await client.query('SELECT id FROM power_teams WHERE id=$1 FOR UPDATE',[req.params.id])).rowCount)throw groupError('POWER_TEAM_NOT_FOUND','Lonca bulunamadı.',404);
    const {rows}=await client.query(`INSERT INTO power_team_members(power_team_id,user_id,status) VALUES($1,$2,'REQUESTED') ON CONFLICT(power_team_id,user_id) DO UPDATE SET status=CASE WHEN power_team_members.status='ACTIVE' THEN 'ACTIVE' ELSE 'REQUESTED' END RETURNING *`,[req.params.id,req.user.id]);
    await client.query('COMMIT');res.json(rows[0]);
  }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});sendGroupMutationError(res,error);}finally{client?.release();}
});

// Get User's Pending Power Team Requests
app.get('/api/user/power-team-requests', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT pt.id FROM power_teams pt
      JOIN power_team_members ptm ON pt.id = ptm.power_team_id
      WHERE ptm.user_id = $1 AND ptm.status = 'REQUESTED'
  `, [req.user.id]);
    res.json(rows.map(r => r.id));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Update Power Team Member Status using the current database authority.
app.put('/api/power-teams/:id/members/:userId',authenticateToken,async(req,res)=>{
  res.set('Cache-Control','private, no-store');const {status}=req.body||{};
  if(!isUuid(req.user.id)||!isUuid(req.params.id)||!isUuid(req.params.userId)||!['ACTIVE','INACTIVE','REQUESTED'].includes(status)||Object.keys(req.query).length||Object.keys(req.body||{}).some(key=>key!=='status'))return res.status(400).json({error:'Geçersiz lonca üye işlemi.'});
  let client;
  try{client=await pool.connect();await beginGroupMutation(client);await requirePowerTeamManager(client,req.user.id,req.params.id);
    const {rows}=await client.query('UPDATE power_team_members SET status=$1 WHERE power_team_id=$2 AND user_id=$3 RETURNING *',[status,req.params.id,req.params.userId]);
    if(!rows.length)throw groupError('MEMBERSHIP_NOT_FOUND','Lonca üyelik kaydı bulunamadı.',404);
    await client.query('COMMIT');res.json(rows[0]);
  }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});sendGroupMutationError(res,error);}finally{client?.release();}
});

// Remove Group Member (Reject/Kick)
app.delete('/api/groups/:id/members/:userId', authenticateToken, async (req, res) => {
  res.set('Cache-Control','private, no-store');
  if(!isUuid(req.user.id)||!isUuid(req.params.id)||!isUuid(req.params.userId)||Object.keys(req.query).length)return res.status(400).json({error:'Geçersiz grup üye işlemi.'});
  const b=req.body||{};
  if(Object.keys(b).some(k=>!['reason_category','reason_note'].includes(k)))return res.status(400).json({error:'Geçersiz grup üye işlemi alanı.'});
  const VALID_REASONS={LOW_SCORE:'Puan Düşüklüğü',ATTENDANCE:'Devamsızlık',VOLUNTARY:'Kendi İsteğiyle Ayrılma',ADMIN_DISCIPLINARY:'Disiplin / İdari Karar'};
  const category=b.reason_category?String(b.reason_category).trim().toUpperCase():'ADMIN_DISCIPLINARY';
  if(!VALID_REASONS[category])return res.status(400).json({error:'Geçersiz çıkarılma gerekçesi.'});
  const note=typeof b.reason_note==='string'?b.reason_note.trim().slice(0,500):'';
  let client;
  try {
    client=await pool.connect();await beginGroupMutation(client);
    await requireGroupManager(client,req.user.id,req.params.id);
    await setMembershipOperationContext(client,req.user.id,'MEMBER_REMOVAL');
    if((await client.query("SELECT id FROM group_applications WHERE group_id=$1 AND user_id=$2 AND state IN ('AWAITING_CALL','INTERVIEWED')",[req.params.id,req.params.userId])).rowCount)throw groupError('APPLICATION_WORKFLOW_REQUIRED','Başvuruyu görüşme kuyruğundan sonuçlandırın.');
    const result=await client.query('DELETE FROM group_members WHERE group_id=$1 AND user_id=$2 RETURNING user_id',[req.params.id,req.params.userId]);
    if(!result.rowCount)throw groupError('MEMBERSHIP_NOT_FOUND','Grup üyelik kaydı bulunamadı.',404);
    const formerRole=(await client.query('SELECT role,group_title FROM users WHERE id=$1',[req.params.userId])).rows[0];
    if(formerRole?.role==='PRESIDENT'||formerRole?.group_title==='PRESIDENT')await clearGroupPresident(client,req.params.id,req.params.userId,true);
    await handoffGroupApplications(client,req.params.id,req.params.userId);
    const groupName=(await client.query('SELECT name FROM groups WHERE id=$1',[req.params.id])).rows[0]?.name||'Grup';
    const payload=JSON.stringify({category,categoryLabel:VALID_REASONS[category],note,groupId:req.params.id,groupName});
    await client.query("INSERT INTO notifications(user_id,type,title,message,action_url) VALUES($1,'GROUP_UPDATE','Gruptan Çıkarılma',$2,'/membership-history')",[req.params.userId,`${groupName} grubundan çıkarıldınız. Neden: ${VALID_REASONS[category]}.${note?' Açıklama: '+note:''} ::: ${payload}`]);
    await client.query('COMMIT');
    res.json({success:true,groupId:req.params.id,userId:req.params.userId,removed:true,reasonCategory:category,reasonNote:note});
  }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});sendGroupMutationError(res,error);}
  finally{client?.release();}
});

// Remove Power Team Member (Reject/Kick)
app.delete('/api/power-teams/:id/members/:userId',authenticateToken,async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  if(!isUuid(req.user.id)||!isUuid(req.params.id)||!isUuid(req.params.userId)||Object.keys(req.query).length||Object.keys(req.body||{}).length)return res.status(400).json({error:'Geçersiz lonca üye işlemi.'});
  let client;
  try{client=await pool.connect();await beginGroupMutation(client);await requirePowerTeamManager(client,req.user.id,req.params.id);
    if(!(await client.query('DELETE FROM power_team_members WHERE power_team_id=$1 AND user_id=$2 RETURNING user_id',[req.params.id,req.params.userId])).rowCount)throw groupError('MEMBERSHIP_NOT_FOUND','Lonca üyelik kaydı bulunamadı.',404);
    await client.query('COMMIT');res.json({success:true,removed:true,powerTeamId:req.params.id,userId:req.params.userId});
  }catch(error){if(client)await client.query('ROLLBACK').catch(()=>{});sendGroupMutationError(res,error);}finally{client?.release();}
});

// --- SHUFFLE & ROLE MANAGEMENT ---

// Save Shuffle Distribution
app.post('/api/shuffle/save', authenticateToken, requireActiveAdmin, async (req, res) => {
  res.set('Cache-Control','private, no-store');
  if (req.user.role !== 'ADMIN') return res.sendStatus(403);
  if(Object.keys(req.query).length)return res.sendStatus(400);
  const keyed=Object.prototype.hasOwnProperty.call(req.body,'requestId');
  if(keyed&&!validShuffleSubmission(req.body))return res.status(400).json({error:'Geçersiz dağıtım işlem kimliği veya içeriği.'});
  const { assignments } = req.body; // { groupId: [memberId1, memberId2...], ... }
  if(!validShuffleAssignments(assignments))return res.status(400).json({error:'Geçersiz shuffle dağıtımı.'});
  if(req.body.expectedRevision!==undefined&&(typeof req.body.expectedRevision!=='string'||!/^[a-f0-9]{64}$/.test(req.body.expectedRevision)))return res.status(400).json({error:'Geçersiz dağılım sürümü.'});
  let client;

  try {
        client=await pool.connect();
    await beginGroupMutation(client);
    await requireCurrentAdmin(client,req.user.id);
    await setMembershipOperationContext(client,req.user.id,'SHUFFLE');
    if(keyed){
      const receipt=await readShuffleReceipt(client,req.body.requestId,req.user.id);
      if(receipt){
        if(receipt.fingerprint!==shuffleFingerprint(req.body))throw groupError('SHUFFLE_INTENT_CONFLICT','İşlem kimliği farklı bir dağıtım için kullanılmış.');
        await client.query('COMMIT');return res.json({...receipt,replayed:true});
      }
      if((await client.query('SELECT id FROM shuffle_execution_history WHERE id=$1',[req.body.requestId])).rowCount)throw groupError('SHUFFLE_INTENT_CONFLICT','İşlem kimliği zaten kullanılmış.');
    }

    // Capture and check the locked source state before any distribution changes.
    const beforeShuffle=await readShuffleWorkspace(client,{lock:true});
    if(req.body.expectedRevision!==undefined){
      const current=beforeShuffle;
      if(current.revision!==req.body.expectedRevision)throw Object.assign(Error('Grup veya üye kayıtları değişti. Güncel verileri yükleyip dağılımı tekrar hazırlayın.'),{status:409,code:'SHUFFLE_STALE'});
    }
    const beforeHistory=await readShuffleHistorySnapshot(client,beforeShuffle,{lock:true});
    // Archive memberships before resetting leaders: a full 35+president group
    // must never transiently become 36 ordinary members under the DB invariant.
    await client.query("UPDATE group_members SET status='INACTIVE' WHERE status='ACTIVE'");
    await client.query("UPDATE users SET role='MEMBER' WHERE role IN('PRESIDENT','VICE_PRESIDENT','SECRETARY_TREASURER','EDUCATION_COORDINATOR','VISITOR_HOST')");

    // 3. Insert new group assignments
    const insertQuery = `
      INSERT INTO group_members(group_id, user_id, status, joined_at)
VALUES($1, $2, 'ACTIVE', NOW()) ON CONFLICT(group_id,user_id) DO UPDATE SET status='ACTIVE',joined_at=NOW()
  `;

    for (const [groupId, memberIds] of Object.entries(assignments)) {
      if (!Array.isArray(memberIds)) continue;
      for (const memberId of memberIds) {
        await client.query(insertQuery, [groupId, memberId]);
      }
    }

    await enforceGroupCapacity(client, null);
    const afterShuffle=await readShuffleWorkspace(client);
    const afterHistory=await readShuffleHistorySnapshot(client,afterShuffle);
    const executionId=await recordShuffleExecution(client,{actorId:req.user.id,expectedRevision:req.body.expectedRevision,before:beforeHistory,after:afterHistory,submission:keyed?req.body:undefined});
    const receipt=keyed?await readShuffleReceipt(client,executionId,req.user.id):null;
    await client.query('COMMIT');
    res.json(receipt?{...receipt,replayed:false}:{ success: true, executionId, message: 'Shuffle applied successfully.' });
  } catch (e) {
    if(client)await client.query('ROLLBACK').catch(()=>{});
    console.error('Shuffle save error:', e);
    sendGroupMutationError(res,e);
  } finally {
    client?.release();
  }
});

// Daily membership reminder: DB claim + in-app notification are atomic;
// mail is attempted once after commit and its uncertain outcome is persisted.
scheduleCron('0 9 * * *',async()=>{try{return await runAuditedWebJob(pool,{job:'subscription-reminders',sendMail:sendEmail});}catch{return undefined;}});



// Get Champions
app.get('/api/champions', authenticateToken, async (req, res) => {
  try {
    // Return the latest entry for each (Period x Metric) tuple
    const { rows } = await pool.query(`
      SELECT DISTINCT ON (c.period_type, c.metric_type) 
        c.*, u.name as user_name, u.profession, COALESCE(u.company, 'Şirket Belirtilmemiş') as company_name 
      FROM champions c
      JOIN users u ON c.user_id = u.id
      ORDER BY c.period_type, c.metric_type, c.period_date DESC
    `);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Assign Role
app.post('/api/admin/assign-role', authenticateToken, async (req, res) => {
  const { userId, role, groupTitle, contextId, type } = req.body;
  if(!isUuid(userId)||(contextId&&!isUuid(contextId)))return res.status(400).json({error:'Geçersiz rol isteği.'});
  
  let client;
  try {
    client=await pool.connect();await beginGroupMutation(client);
    if(!(await client.query('SELECT id FROM users WHERE id=$1',[userId])).rows.length)throw groupError('USER_NOT_FOUND','Üye bulunamadı.',404);
    await requireCurrentAdmin(client,req.user.id);
    if (type !== 'POWER_TEAM' && (role === 'PRESIDENT' || groupTitle === 'PRESIDENT')) {
      if (type !== 'GROUP' || !contextId) {
        throw groupError('GROUP_REQUIRED','Başkan atamasını ilgili grubun yönetim ekranından yapın.',400);
      }
      await setGroupPresident(client,req.user.id,contextId,userId);
      await client.query('COMMIT');
      return res.json({success:true});
    }
    if (type !== 'POWER_TEAM' && (await client.query(
      "SELECT 1 FROM group_members WHERE user_id=$1 AND status='ACTIVE' AND role='PRESIDENT'",[userId])).rowCount) {
      throw groupError('PRESIDENCY_EXISTS','Önce ilgili gruptaki başkan atamasını kaldırın.');
    }
    await setMembershipOperationContext(client,req.user.id,'ROLE_ASSIGNMENT');
    if (type === 'POWER_TEAM' && contextId) {
      // 1. Check if member
      const check = await client.query('SELECT * FROM power_team_members WHERE user_id = $1 AND power_team_id = $2', [userId, contextId]);

      if (check.rows.length === 0) {
        // Add member with role
        await client.query(
          'INSERT INTO power_team_members (user_id, power_team_id, status, role) VALUES ($1, $2, \'ACTIVE\', $3)',
          [userId, contextId, groupTitle]
        );
      } else {
        // Update existing
        await client.query(
          'UPDATE power_team_members SET role = $1 WHERE user_id = $2 AND power_team_id = $3',
          [groupTitle, userId, contextId]
        );
      }
    } else {
      // Legacy behavior for Groups
      console.log(`[ASSIGN-ROLE] Group Context. User: ${userId}, Role: ${role}, Title: ${groupTitle}, Ctx: ${contextId}`);

      // If we are in a specific Group context (contextId is provided and type is GROUP), 
      // ensure the user is a member of that group.
      if (type === 'GROUP' && contextId) {
        // Check membership
        const checkMember = await client.query('SELECT * FROM group_members WHERE group_id = $1 AND user_id = $2', [contextId, userId]);
        if (checkMember.rows.length === 0) {
          console.log(`[ASSIGN-ROLE] Adding user ${userId} to group ${contextId}`);
          await client.query(
            "INSERT INTO group_members (group_id, user_id, status, joined_at) VALUES ($1, $2, 'ACTIVE', NOW())",
            [contextId, userId]
          );
        } else {
          // If member exists but inactive, reactivate?
          if (checkMember.rows[0].status !== 'ACTIVE') {
            console.log(`[ASSIGN-ROLE] Reactivating user ${userId} in group ${contextId}`);
            await client.query("UPDATE group_members SET status = 'ACTIVE' WHERE group_id = $1 AND user_id = $2", [contextId, userId]);
          }
        }
      }

      if (groupTitle !== undefined) {
        console.log(`[ASSIGN-ROLE] Updating User Table: Role=${role}, Title=${groupTitle}`);
        await client.query('UPDATE users SET role = $1, group_title = $2 WHERE id = $3', [role, groupTitle, userId]);
      } else {
        console.log(`[ASSIGN-ROLE] Updating User Table: Role=${role}`);
        await client.query('UPDATE users SET role = $1 WHERE id = $2', [role, userId]);
      }
    }

    if(type!=='POWER_TEAM'){const ids=(await client.query('SELECT group_id FROM group_members WHERE user_id=$1',[userId])).rows.map(r=>r.group_id);if(ids.length)await enforceGroupCapacity(client,ids);}
    await client.query('COMMIT');
    res.json({ success: true });
  } catch (e) {
    console.error('[ASSIGN-ROLE] Error:', e);
    if(client)await client.query('ROLLBACK').catch(()=>{});
    sendGroupMutationError(res,e);
  }finally{client?.release();}
});

/* --- MEMBERSHIP / SUBSCRIPTION ENDPOINTS --- */

// Get Memberships
app.get('/api/memberships', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.sendStatus(403);
  try {
    const { rows } = await pool.query(`
      SELECT id, name, email, role, phone, profession,
  subscription_end_date, subscription_plan, account_status as status
      FROM users 
      ORDER BY subscription_end_date ASC NULLS LAST
    `);

    // Auto-update status if expired (computed on read, or we could update DB)
    // For now, let's return what's in DB, but frontend can show "EXPIRED".
    // Or we can be proactive:
    const now = new Date();
    const validatedRows = rows.map(r => {
      let status = r.status;
      if (r.subscription_end_date && new Date(r.subscription_end_date) < now) {
        status = 'AD_EXPIRED'; // virtual status, or we can say 'PASSIVE'
      }
      return {
        ...r,
        user_id: r.id, // CRITICAL FIX: Frontend store relies on user_id to find the membership
        status: status || 'ACTIVE',
        end_date: r.subscription_end_date,
        plan: r.subscription_plan
      };
    });

    res.json(validatedRows);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Create Membership (Start Subscription)
app.post('/api/memberships', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.sendStatus(403);
  const { user_id, plan, start_date, payment_amount } = req.body;

  // Calculate end date based on plan
  const start = start_date ? new Date(start_date) : new Date();
  const end = new Date(start);

  if (plan === '12_MONTHS') end.setMonth(end.getMonth() + 12);
  else if (plan === '8_MONTHS') end.setMonth(end.getMonth() + 8);
  else if (plan === '1_MONTH') end.setMonth(end.getMonth() + 1);
  else end.setMonth(end.getMonth() + 4); // Default 4

  try {
    const { rows } = await pool.query(`
      UPDATE users 
      SET subscription_plan = $1, 
          subscription_end_date = $2, 
          account_status = 'ACTIVE',
          last_reminder_trigger = NULL,
          last_membership_payment_amount = COALESCE($4, last_membership_payment_amount)
      WHERE id = $3
      RETURNING id, name, email, subscription_plan, subscription_end_date, account_status
    `, [plan, end.toISOString(), user_id, payment_amount]);

    if (rows.length === 0) return res.status(404).json({ error: 'User not found' });

    const user = rows[0];

    // Return a "Membership" object format expected by frontend
    const membership = {
      id: user.id, // Using user_id as membership_id for 1-to-1 mapping simplicity
      user_id: user.id,
      plan: user.subscription_plan,
      status: user.account_status,
      start_date: start.toISOString(), // We don't store start_date explicitly in users table, but frontend needs it
      end_date: user.subscription_end_date,
      last_renewal_date: new Date().toISOString()
    };

    res.status(201).json(membership);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Update Membership (Renew/Edit)
app.put('/api/memberships/:id', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.sendStatus(403);
  // :id is the membership_id, which we mapped to user_id
  const userId = req.params.id;
  const { plan, end_date, status, payment_amount } = req.body;

  try {
    const fields = [];
    const values = [];
    let idx = 1;

    if (plan) { fields.push(`subscription_plan = $${idx++}`); values.push(plan); }
    if (end_date) { fields.push(`subscription_end_date = $${idx++}`); values.push(end_date); }
    if (status) { fields.push(`account_status = $${idx++}`); values.push(status); }
    if (payment_amount !== undefined) { fields.push(`last_membership_payment_amount = $${idx++}`); values.push(payment_amount); }

    if (fields.length > 0) {
      values.push(userId);
      await pool.query(
        `UPDATE users SET ${fields.join(', ')} WHERE id = $${idx}`,
        values
      );
    }

    // Return the updated "virtual" membership
    const { rows } = await pool.query('SELECT subscription_plan, subscription_end_date, account_status FROM users WHERE id = $1', [userId]);
    if (rows.length === 0) return res.status(404).json({ error: 'User not found' });
    const user = rows[0];

    const membership = {
      id: userId,
      user_id: userId,
      plan: user.subscription_plan,
      status: user.account_status,
      start_date: new Date().toISOString(), // Mock
      end_date: user.subscription_end_date
    };

    res.json(membership);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Extend/Update Membership (Admin Specific Tool)
app.post('/api/memberships/extend', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.sendStatus(403);
  const { userId, months, endDate, planName } = req.body;

  try {
    const { rows } = await pool.query('SELECT subscription_end_date FROM users WHERE id = $1', [userId]);
    if (rows.length === 0) return res.status(404).json({ error: 'User not found' });

    let newEnd;
    let newPlan = planName;

    if (endDate) {
      newEnd = new Date(endDate);
      if (!newPlan) newPlan = 'MANUAL';
    } else if (months && [1, 4, 6, 8, 12].includes(months)) {
      const currentEnd = rows[0].subscription_end_date ? new Date(rows[0].subscription_end_date) : new Date();
      const now = new Date();
      const effectiveStart = (currentEnd > now) ? currentEnd : now;
      newEnd = new Date(effectiveStart);
      newEnd.setMonth(newEnd.getMonth() + months);
      if (!newPlan) {
        newPlan = months === 12 ? '12_MONTHS' : months === 8 ? '8_MONTHS' : months === 6 ? '6_MONTHS' : months === 4 ? '4_MONTHS' : '1_MONTH';
      }
    } else {
      return res.status(400).json({ error: 'Invalid duration or missing endDate' });
    }

    await pool.query(`
      UPDATE users 
      SET subscription_end_date = $1,
      subscription_plan = $2,
      account_status = 'ACTIVE',
      last_reminder_trigger = NULL
      WHERE id = $3
    `, [newEnd, newPlan, userId]);

    res.json({ success: true, new_end_date: newEnd, plan: newPlan });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Manual Membership Reminder
app.post('/api/memberships/:id/remind', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.sendStatus(403);
  const userId = req.params.id;
  try {
    const { rows } = await pool.query('SELECT name, email, subscription_end_date FROM users WHERE id = $1', [userId]);
    if (rows.length === 0) return res.status(404).json({ error: 'User not found' });
    
    const user = rows[0];
    const endDate = user.subscription_end_date ? new Date(user.subscription_end_date) : null;
    let message = '';
    let title = 'Üyelik Ödeme Hatırlatması';
    
    if (endDate) {
      const now = new Date();
      const endMidnight = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate());
      const nowMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const daysLeft = Math.round((endMidnight - nowMidnight) / (1000 * 60 * 60 * 24));
      
      if (daysLeft > 0) {
        message = `Sayın ${user.name}, üyeliğinizin bitmesine ${daysLeft} gün kaldı. Hesabınızın kısıtlanmaması için lütfen en kısa sürede dashboard üzerindeki Üyelik İşlemleri sayfasından ödemenizi gerçekleştiriniz.`;
      } else {
        const overdue = Math.abs(daysLeft);
        title = 'Gecikmiş Üyelik Ödemesi Uyarısı';
        message = `Sayın ${user.name}, üyeliğinizin süresi dolalı ${overdue} gün olmuştur. Hizmetlerinizin kesilmemesi için lütfen acilen dashboard üzerindeki Üyelik İşlemleri sayfasından ödemenizi tamamlayınız.`;
      }
    } else {
      message = `Sayın ${user.name}, üyeliğinizin ödeme dönemi yaklaşmaktadır. Lütfen dashboard üzerindeki Üyelik İşlemleri sayfasından ödemenizi gerçekleştiriniz.`;
    }
    
    await sendNotification(userId, title, message);
    res.json({ success: true, message: 'Hatırlatma başarıyla gönderildi.' });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/* --- MEMBERSHIP ACTIVATION & LEGAL ONBOARDING --- */

// Get current membership activation & consent status
app.get('/api/membership/activation-status', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, email, role, profession, company, account_status,
              subscription_plan, subscription_end_date,
              explicit_consent, kvkk_consent, marketing_consent, consent_date
       FROM users WHERE id = $1`,
      [req.user.id]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
    const user = rows[0];
    const isSubscribed = Boolean(
      user.role === 'ADMIN' ||
      (user.subscription_plan && user.subscription_end_date && new Date(user.subscription_end_date) > new Date())
    );
    res.json({
      userId: user.id,
      name: user.name,
      email: user.email,
      company: user.company,
      accountStatus: user.account_status,
      isSubscribed,
      subscriptionPlan: user.subscription_plan,
      subscriptionEndDate: user.subscription_end_date,
      explicitConsent: Boolean(user.explicit_consent),
      kvkkConsent: Boolean(user.kvkk_consent),
      marketingConsent: Boolean(user.marketing_consent),
      consentDate: user.consent_date,
      isActivated: Boolean(user.explicit_consent && user.kvkk_consent)
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Submit membership activation & legal agreements acceptance
app.post('/api/membership/activate', authenticateToken, async (req, res) => {
  try {
    const {
      acceptedDocumentIds = [],
      acknowledgedNoticeId,
      consumerFlow = false,
      marketingConsent = false,
      mediaConsent = false
    } = req.body || {};

    const requiredDocs = ['01', '02', '03', '04', '06'];
    if (consumerFlow) requiredDocs.push('07');

    const missingDocs = requiredDocs.filter(id => !acceptedDocumentIds.includes(id));
    if (missingDocs.length > 0) {
      return res.status(400).json({
        error: 'Zorunlu üyelik belgeleri eksiksiz onaylanmalıdır.',
        missingDocuments: missingDocs
      });
    }

    if (acknowledgedNoticeId !== '05' && !acceptedDocumentIds.includes('05')) {
      return res.status(400).json({
        error: 'KVKK Aydınlatma Metni (05) bilgilendirmesi onaylanmalıdır.'
      });
    }

    const { rows } = await pool.query(
      `UPDATE users
       SET explicit_consent = true,
           kvkk_consent = true,
           marketing_consent = $1,
           consent_date = NOW(),
           account_status = CASE WHEN account_status = 'PENDING' THEN 'ACTIVE' ELSE account_status END
       WHERE id = $2
       RETURNING id, name, email, role, profession, company, account_status, subscription_plan, subscription_end_date, explicit_consent, kvkk_consent, marketing_consent, consent_date`,
      [Boolean(marketingConsent), req.user.id]
    );

    if (rows.length === 0) return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });

    res.json({
      success: true,
      message: 'Üyelik aktivasyonunuz ve yasal sözleşmeleriniz başarıyla kaydedildi.',
      user: rows[0]
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Idempotent legal acceptance / read receipt event log
app.post('/api/legal/acceptances', authenticateToken, async (req, res) => {
  try {
    const { documentId, version = '0.9', action = 'accept' } = req.body || {};
    if (!documentId) return res.status(400).json({ error: 'documentId parametresi zorunludur.' });

    res.json({
      success: true,
      documentId,
      version,
      action,
      userId: req.user.id,
      timestamp: new Date().toISOString()
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Read recorded transactions without deriving ownership or membership rights.
app.get('/api/payments/history', authenticateToken, requireActiveAdmin, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.sendStatus(403);
  try {
    const { rows } = await pool.query(`
      SELECT pt.merchant_oid AS id, pt.merchant_oid, pt.user_id, pt.plan_id,
        pt.amount::float8 AS amount, pt.status, pt.created_at, pt.updated_at,
        pt.action_type,
        CASE WHEN u.id IS NULL THEN NULL
          ELSE json_build_object('id', u.id, 'full_name', u.name) END AS member
      FROM payment_transactions pt
      LEFT JOIN users u ON u.id = pt.user_id
      ORDER BY pt.created_at DESC, pt.merchant_oid ASC
    `);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// Accounting: Get Payments (Visitors & Members)
app.get('/api/admin/accounting/payments', authenticateToken, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.sendStatus(403);
  res.set('Cache-Control','private, no-store');
  try {
    const currentAdmin=(await pool.query('SELECT role FROM users WHERE id=$1',[req.user.id])).rows[0];
    if(currentAdmin?.role!=='ADMIN')return res.sendStatus(403);
    const visitorsQuery = `
      SELECT 
        pv.id, 
        pv.name, 
        pv.email, 
        pv.phone, 
        pv.company, 
        pv.profession, 
        pv.created_at, 
        'VISITOR' as type, 
        (pv.form_data->>'payment_amount')::float as amount,
        pv.invoice_url, 
        pv.invoice_issued, 
        pv.form_data->>'tax_number' as tax_number, 
        pv.form_data->>'address' as billing_address,
        e.title as event_title
      FROM public_visitors pv
      LEFT JOIN events e ON pv.event_id = e.id
      WHERE pv.kvkk_accepted = true 
        AND (pv.source = 'visitor_payment' AND pv.form_data->>'payment_status' = 'PAID')
    `;

    const membersQuery = `
      SELECT 
        u.id, 
        u.name, 
        u.email, 
        u.phone, 
        u.company, 
        u.profession, 
        u.created_at, 
        'MEMBER' as type, 
        u.subscription_plan as plan, 
        u.subscription_invoice_url as invoice_url, 
        u.subscription_invoice_issued as invoice_issued, 
        u.tax_number, 
        u.tax_office, 
        u.billing_address,
        u.last_membership_payment_amount as last_amount
      FROM users u
      WHERE u.subscription_plan IS NOT NULL 
        AND u.subscription_end_date IS NOT NULL
    `;

    const visitors = await pool.query(visitorsQuery);
    const members = await pool.query(membersQuery);

    const mappedMembers = members.rows.map(m => {
      const amount = m.last_amount == null ? null : parseFloat(m.last_amount);
      return { ...m, amount };
    });

    const allPayments = [...visitors.rows, ...mappedMembers].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    res.json(allPayments);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

// Accounting: Delete Payment Record (Admin)
app.delete('/api/admin/accounting/payments/:type/:id', authenticateToken, async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.sendStatus(403);
  const { type, id } = req.params;

  try {
    if((await pool.query('SELECT role FROM users WHERE id=$1',[req.user.id])).rows[0]?.role!=='ADMIN')return res.sendStatus(403);
    if (type === 'VISITOR') {
      await pool.query('DELETE FROM public_visitors WHERE id = $1', [id]);
      res.json({ success: true, message: 'Ziyaretçi ödeme kaydı başarıyla silindi.' });
    } else if (type === 'MEMBER') {
      await pool.query(`
        UPDATE users 
        SET subscription_plan = NULL, 
            subscription_end_date = NULL, 
            account_status = 'PENDING',
            last_membership_payment_amount = NULL,
            subscription_invoice_url = NULL,
            subscription_invoice_issued = false
        WHERE id = $1
      `, [id]);
      res.json({ success: true, message: 'Üye ödeme kaydı başarıyla silindi.' });
    } else {
      res.status(400).json({ error: 'Geçersiz ödeme türü.' });
    }
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});


// Substitutes Endpoint
app.get('/api/groups/:id/substitutes', authenticateToken, async (req, res) => {
  try {
    const { rows } = await pool.query(`
SELECT
a.id,
  a.created_at,
  a.substitute_name,
  e.start_at as meeting_date,
  u.name as user_name
            FROM attendance a
            JOIN events e ON a.event_id = e.id
            JOIN users u ON a.user_id = u.id
            WHERE e.group_id = $1 AND a.status = 'SUBSTITUTE'
            ORDER BY e.start_at DESC
  `, [req.params.id]);
    res.json(rows);
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// --- SUBSCRIPTION & PAYMENT HELPERS ---

// Helper to calculate end date based on fixed 4-month periods
const calculateFixedTermEndDate = (startDate, monthsToAdd) => {
  const currentYear = startDate.getFullYear();
  // Fixed Periods:
  // P1: Jan(0) - Apr(3) -> Ends Apr 30
  // P2: May(4) - Aug(7) -> Ends Aug 31
  // P3: Sep(8) - Dec(11) -> Ends Dec 31

  // Find current period end
  let currentMonth = startDate.getMonth();
  let termEndYear = currentYear;
  let termEndMonth;

  if (currentMonth <= 3) { termEndMonth = 3; } // Ends April
  else if (currentMonth <= 7) { termEndMonth = 7; } // Ends August
  else { termEndMonth = 11; } // Ends December

  // Calculate how many terms correspond to the plan
  // 4 Months = 1 Term
  // 8 Months = 2 Terms
  // 12 Months = 3 Terms

  // Logic: Base End Date is the End of the Current Term.
  // Then add (termsToAdd - 1) * 4 months?
  // Let's iterate terms.

  let targetDate = new Date(termEndYear, termEndMonth + 1, 0); // Last day of term month

  // For additional terms (if plan > 4 months)
  // 8 Months means "Current Term + 1 more"
  // 12 Months means "Current Term + 2 more"
  const extraTerms = Math.max(0, (monthsToAdd / 4) - 1);

  if (extraTerms > 0) {
    // Add extra terms (4 months each)
    // Since we aligned to end of a month, adding months is safe usually for day 0? 
    // Better to add to the first day of next month then go to end?
    // Simple loop:
    for (let i = 0; i < extraTerms; i++) {
      // Move to next period
      // Current is Apr 30. Next period ends Aug 31.
      // Month 3 -> 7 -> 11 -> 3 (next year)
      if (termEndMonth === 3) { termEndMonth = 7; }
      else if (termEndMonth === 7) { termEndMonth = 11; }
      else {
        termEndMonth = 3;
        termEndYear++;
      }
    }
    targetDate = new Date(termEndYear, termEndMonth + 1, 0);
  }

  // Set time to end of day to be generous/safe
  targetDate.setHours(23, 59, 59, 999);
  return targetDate;
};


/* --- PAYMENT ENDPOINTS (REMOVED) --- */

// --- SUPPORT TICKET SYSTEM ---

// Get Tickets
// User: Gets only their tickets
installSupportProcessing(app, { pool, authenticateToken });
installPersonalReports(app, { pool, authenticateToken });
installAdminReports(app, { pool, authenticateToken });
installConnections(app, { pool, authenticateToken });
installMessages(app, { pool, authenticateToken });
installDocuments(app, { pool, authenticateToken });
installInvoices(app, { pool, authenticateToken, sendEmail });
installWebCalendar(app, { pool, authenticateToken });
installWebGroups(app, { pool, authenticateToken });
installAdminGroupDetail(app, { pool, authenticateToken });
installAdminVisitorQueue(app, { pool, authenticateToken });
installAdminMemberDirectory(app, { pool, authenticateToken });
installAdminGroupCatalog(app, { pool, authenticateToken });
installAdminBlogs(app, { pool, authenticateToken });
installShuffleWorkspace(app, { pool, authenticateToken });
installShuffleHistory(app,{pool,authenticateToken});
installMembershipHistory(app,{pool,authenticateToken});
installEventAttendance(app,{pool,authenticateToken});
installGroupMeetingAttendance(app,{pool,authenticateToken});
installMembershipRecords(app,{pool,authenticateToken});
installWebJobOperations(app,{pool,authenticateToken,sendMail:sendEmail});
installWebActivities(app, { pool, authenticateToken });
installGroupSettings(app, { pool, authenticateToken });
installGroupPresidency(app, { pool, authenticateToken });
installPowerTeamSettings(app,{pool,authenticateToken});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Export for Vercel
export default app;

// Serve Frontend in Production or specific dev setup
// Serve Frontend in Production (BUT NOT ON VERCEL)
// Vercel handles static serving and rewrites via vercel.json
if ((process.env.NODE_ENV === 'production' || process.env.SERVE_FRONTEND === 'true') && !process.env.VERCEL) {
  const distPath = path.join(__dirname, '../../dist');
  app.use(express.static(distPath));

  app.get('*', (req, res) => {
    // Exclude API routes just in case, though they are defined above
    if (!req.path.startsWith('/api')) {
      res.sendFile(path.join(distPath, 'index.html'));
    } else {
      res.status(404).json({ error: 'API endpoint not found' });
    }
  });
}

// Conditional Listen
(async () => {
  if (!process.env.VERCEL) {
    try {
      const { applyVersionedSchema } = await import('./config/versioned-schema.js');
      await applyVersionedSchema();
      console.log('✅ Versioned migrations completed.');
    } catch (e) {
      console.error('❌ Versioned migration failed; API will not start:', e.message);
      process.exitCode = 1;
      return;
    }
  }

  if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Server running on port ${PORT}`);
    });
  }
})();
