import { membershipPilotEnabled } from './membership-pilot.js';
import { createHash } from 'node:crypto';
import { supportedVideo } from '../../shared/headless-video.js';
import { groupError, sendGroupMutationError } from './group-capacity.js';

const unavailable = () => groupError('HEADLESS_LMS_UNAVAILABLE', 'Eğitim programı şu anda yüklenemiyor.', 503);
const forbidden = () => groupError('FORBIDDEN', 'Aktif yönetici yetkisi gerekiyor.', 403);
export const validCourseId = value => typeof value === 'string' && /^[a-z0-9_-]{1,128}$/i.test(value);
export const compareCourseSequence = (left, right) => left.seq - right.seq;
const pageSize = 20;
export const headlessLmsEnabled = () => process.env.HEADLESS_LMS_ENABLED === 'true';
export const headlessCatalogueEnabled = () => membershipPilotEnabled() && headlessLmsEnabled();
export const activePilotMemberships = `SELECT o.user_id,o.group_id FROM membership_offers o
  JOIN users u ON u.id=o.user_id AND u.account_status='ACTIVE' AND u.role IS DISTINCT FROM 'ADMIN'
  JOIN groups g ON g.id=o.group_id AND g.status='ACTIVE'
  JOIN group_members gm ON gm.user_id=u.id AND gm.group_id=g.id AND gm.status='ACTIVE'
  WHERE o.activation_status='NEW_MEMBER' AND o.activated_at IS NOT NULL`;

export async function selectedCourseId(pool) {
  const { rows: [setting] } = await pool.query('SELECT course_id FROM membership_headless_lms_course WHERE singleton');
  const id = setting?.course_id ?? process.env.HEADLESS_LMS_COURSE_ID;
  if (!id) return null;
  if (!validCourseId(id)) throw unavailable();
  return id;
}

function headlessClient(apiKey) {
  try {
    const origin = new URL(process.env.HEADLESS_LMS_API_ORIGIN ?? '');
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname);
    if (!(origin.protocol === 'https:' || (loopback && origin.protocol === 'http:'))
      || origin.username || origin.password || origin.pathname !== '/' || origin.search || origin.hash || !apiKey?.trim()) {
      throw unavailable();
    }
    const signal = AbortSignal.timeout(5000);
    return async (path, options) => {
      let response;
      try {
        response = await fetch(origin.origin + path, {
          ...options,
          headers: { Accept: 'application/json', 'X-API-Key': apiKey,
            ...(options?.body ? { 'Content-Type': 'application/json' } : {}) },
          redirect: 'error',
          signal,
        });
      } catch {
        throw unavailable();
      }
      if (response.status === 404) return null;
      if (options && response.status === 409) {
        throw groupError('HEADLESS_LMS_WRITE_CONFLICT', 'İçerik çakışması oluştu. Taslağın güncel durumunu kontrol edin.', 409);
      }
      if (!response.ok) throw unavailable();
      try {
        return await response.json();
      } catch {
        throw unavailable();
      }
    };
  } catch {
    throw unavailable();
  }
}

export const catalogueReader = () => headlessClient(process.env.HEADLESS_LMS_CATALOG_KEY);

export const authoringEnabled = () => Boolean(process.env.HEADLESS_LMS_AUTHORING_KEY?.trim())
  && process.env.HEADLESS_LMS_AUTHORING_KEY.trim() !== process.env.HEADLESS_LMS_CATALOG_KEY?.trim();

export function courseWriter() {
  const write = headlessClient(process.env.HEADLESS_LMS_AUTHORING_KEY);
  return (path, method, body) => write(path, { method, body: JSON.stringify(body) });
}

export async function publishedCourse(read, courseId) {
  const course = await read('/api/member/courses/' + courseId);
  if (course === null) return null;
  if (course?.id !== courseId || !['draft', 'published'].includes(course.status)
    || typeof course.title !== 'string' || typeof course.description !== 'string') throw unavailable();
  return course.status === 'published' ? course : null;
}

async function loadPublishedCourse(pool, includeActivities) {
  const courseId = await selectedCourseId(pool);
  if (!courseId) return null;
  return readCourseWithModules(catalogueReader(), courseId, includeActivities);
}

export async function readCourseWithModules(read, courseId, includeActivities = false) {
  const course = await publishedCourse(read, courseId);
  if (!course) return null;
  const path = '/api/member/courses/' + courseId;
  const [modules, activities] = await Promise.all([
    read(path + '/modules'),
    includeActivities ? read(path + '/activities') : [],
  ]);
  const validCourseItem = item => item?.courseId === courseId && typeof item.id === 'string';
  if (!Array.isArray(modules) || modules.some(module => !validCourseItem(module) || typeof module.title !== 'string')
    || !Array.isArray(activities) || activities.some(activity => !validCourseItem(activity))) {
    throw unavailable();
  }
  return { course, modules: modules.toSorted(compareCourseSequence), activities: activities.toSorted(compareCourseSequence) };
}

async function requireCatalogueAdmin(pool, id) {
  const { rows } = await pool.query("SELECT id FROM users WHERE id=$1 AND role='ADMIN' AND account_status='ACTIVE'", [id]);
  if (!rows.length) throw forbidden();
}

export { supportedVideo };

export function activityVideos(content) {
  if (content?.type !== 'plate' || content.version !== 1 || !Array.isArray(content.config)) return [];
  const pending = [...content.config];
  const videos = new Map();
  while (pending.length) {
    const node = pending.pop();
    if ((node?.type === 'video' || node?.type === 'media_embed') && !node.assetId) {
      const video = supportedVideo(node.url);
      if (video) videos.set(video.url, video);
    }
    if (Array.isArray(node?.children)) {
      for (const child of node.children) pending.push(child);
    }
  }
  return [...videos.values()].reverse();
}

function orientationVideoId(courseId, activityId, url) {
  // UUIDv8 derived from the source identity and playback URL. An unchanged link
  // keeps its ID across reads, and a replaced source makes an old selection stale.
  const bytes = createHash('sha256').update(JSON.stringify(['e4n-headless-video', courseId, activityId, url])).digest();
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20, 32)].join('-');
}

export async function listHeadlessOrientationVideos(pool) {
  if (!headlessLmsEnabled()) return [];
  const catalogue = await loadPublishedCourse(pool, true);
  if (!catalogue) return [];
  const { course, modules, activities } = catalogue;
  const moduleTitles = new Map(modules.map(module => [module.id, module.title]));
  return activities.flatMap(activity => {
    const title = activity.settings?.title;
    if (activity.settings?.published !== true || typeof title !== 'string' || !title.trim() || !moduleTitles.has(activity.moduleId)) return [];
    const videos = activityVideos(activity.settings.content);
    return videos.map((video, index) => ({
      ...video,
      id: orientationVideoId(course.id, activity.id, video.url),
      title: videos.length === 1 ? title.trim() : `${title.trim()} · Video ${index + 1}`,
      course_title: course.title,
      lesson_title: moduleTitles.get(activity.moduleId),
      source: 'headless',
    }));
  });
}

export function headlessAdminRoute(pool, run, isEnabled = headlessCatalogueEnabled) {
  return async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      await requireCatalogueAdmin(pool, req.user.id);
      if (!isEnabled()) {
        if (req.method === 'GET') return res.json({ enabled: false });
        throw groupError('HEADLESS_LMS_DISABLED', 'Headless LMS bağlantısı kapalı.', 404);
      }
      return res.json(await run(req));
    } catch (error) {
      return sendGroupMutationError(res, error);
    }
  };
}

export function installHeadlessLmsCourse(app, { pool, authenticateToken }) {
  app.get('/api/admin/membership/headless-course', authenticateToken, headlessAdminRoute(pool, async req => {
    const { page = '1', search = '' } = req.query;
    if (typeof page !== 'string' || !/^[1-9]\d{0,5}$/.test(page)
      || typeof search !== 'string' || search.length > 200) {
      throw groupError('HEADLESS_COURSE_FILTER_INVALID', 'Kurs araması geçersiz.', 400);
    }
    const read = catalogueReader();
    const query = new URLSearchParams({ page, pageSize: String(pageSize), status: 'published', search: search.trim() });
    const [results, currentId] = await Promise.all([
      read('/api/courses?' + query),
      selectedCourseId(pool),
    ]);
    if (!Array.isArray(results?.rows) || !Number.isSafeInteger(results.total)
      || results.rows.some(course => !validCourseId(course?.id) || typeof course.title !== 'string' || course.status !== 'published')) {
      throw unavailable();
    }
    const current = results.rows.find(course => course.id === currentId)
      ?? (currentId ? await publishedCourse(read, currentId) : null);
    return {
      enabled: true,
      selectedCourseId: currentId,
      selectedCourseTitle: current?.title ?? null,
      courses: results.rows.map(({ id, title }) => ({ id, title })),
      hasNext: Number(page) * pageSize < results.total,
    };
  }));

  app.put('/api/admin/membership/headless-course', authenticateToken, headlessAdminRoute(pool, async req => {
    const courseId = req.body?.courseId;
    if (!validCourseId(courseId)) throw groupError('HEADLESS_COURSE_INVALID', 'Kurs seçimi geçersiz.', 400);
    const course = await publishedCourse(catalogueReader(), courseId);
    if (!course) throw groupError('HEADLESS_COURSE_NOT_AVAILABLE', 'Yayındaki bir kurs seçin.', 404);

    const { rows } = await pool.query(`INSERT INTO membership_headless_lms_course(singleton,course_id,selected_by)
      SELECT true,$1,id FROM users WHERE id=$2 AND role='ADMIN' AND account_status='ACTIVE'
      ON CONFLICT(singleton) DO UPDATE SET course_id=excluded.course_id,selected_by=excluded.selected_by,selected_at=now()
      RETURNING course_id`, [courseId, req.user.id]);
    if (!rows.length) throw forbidden();
    return { id: course.id, title: course.title };
  }));

  app.get('/api/membership/headless-course', authenticateToken, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!headlessCatalogueEnabled()) {
      return res.json({ enabled: false });
    }

    try {
      const { rows: [{ eligible }] } = await pool.query(
        `SELECT EXISTS(${activePilotMemberships} AND o.user_id=$1) AS eligible`, [req.user.id],
      );
      if (!eligible) return res.json({ enabled: false });
    } catch (error) {
      return sendGroupMutationError(res, error);
    }

    try {
      const catalogue = await loadPublishedCourse(pool, false);
      if (!catalogue) return res.json({ enabled: true, course: null });
      const { course, modules } = catalogue;
      return res.json({ enabled: true, course: {
        id: course.id,
        title: course.title,
        description: course.description,
        modules: modules.map(({ id, title }) => ({ id, title })),
      } });
    } catch (error) {
      return sendGroupMutationError(res, error);
    }
  });
}
