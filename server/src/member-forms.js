// Üye formları: yönetici hazırlar; ödemesi tamamlanmış üye açıldıkça, parça parça doldurur.
const TYPES = ['SHORT', 'LONG', 'SINGLE', 'MULTI', 'SCALE'];
const DAY = 86_400_000;
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const fail = (status, error) => Object.assign(new Error(error), { status });
const text = (value, max, label) => {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > max) throw fail(400, `${label} boş olamaz (en fazla ${max} karakter).`);
  return value.trim();
};

function readForm(body) {
  const { title, description = '', questions, openAfterDays = 0, published = false } = body ?? {};
  if (typeof description !== 'string' || description.length > 1000) throw fail(400, 'Açıklama en fazla 1000 karakter olabilir.');
  if (!Number.isInteger(openAfterDays) || openAfterDays < 0 || openAfterDays > 730) throw fail(400, 'Açılma günü 0 ile 730 arasında olmalı.');
  if (typeof published !== 'boolean') throw fail(400, 'Yayın durumu geçersiz.');
  if (!Array.isArray(questions) || !questions.length || questions.length > 40) throw fail(400, '1 ile 40 arasında soru ekleyin.');
  const seen = new Set();
  return {
    title: text(title, 120, 'Form adı'),
    description: description.trim(),
    openAfterDays,
    published,
    questions: questions.map(question => {
      const id = question?.id;
      if (typeof id !== 'string' || !/^[A-Za-z0-9-]{1,40}$/.test(id) || seen.has(id)) throw fail(400, 'Soru kimliği geçersiz.');
      seen.add(id);
      if (!TYPES.includes(question.type)) throw fail(400, 'Soru türü geçersiz.');
      const result = { id, type: question.type, label: text(question.label, 300, 'Soru'), required: question.required === true };
      if (question.type === 'SINGLE' || question.type === 'MULTI') {
        const options = Array.isArray(question.options) ? question.options.map(option => text(option, 120, 'Seçenek')) : [];
        if (options.length < 2 || options.length > 12 || new Set(options).size !== options.length) {
          throw fail(400, 'Seçmeli sorularda 2 ile 12 arasında farklı seçenek gerekir.');
        }
        result.options = options;
      }
      return result;
    }),
  };
}

// Yalnız formdaki sorulara ait, türüne uyan yanıtlar saklanır.
function readAnswers(questions, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail(400, 'Yanıtlar geçersiz.');
  const answers = {};
  for (const question of questions) {
    const value = input[question.id];
    if (value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)) continue;
    const valid = question.type === 'SCALE' ? Number.isInteger(value) && value >= 1 && value <= 5
      : question.type === 'SINGLE' ? question.options.includes(value)
        : question.type === 'MULTI' ? Array.isArray(value) && value.every(item => question.options.includes(item))
          : typeof value === 'string' && value.length <= (question.type === 'SHORT' ? 300 : 4000);
    if (!valid) throw fail(400, `"${question.label}" yanıtı geçersiz.`);
    answers[question.id] = value;
  }
  return answers;
}

const formView = row => ({
  id: row.id, title: row.title, description: row.description, questions: row.questions,
  openAfterDays: row.open_after_days, published: row.published,
});

// Üyelik: hesap aktif ve teklif ödemesi tamamlanmış (NEW_MEMBER).
async function memberSince(pool, userId) {
  if (!uuid(userId)) return null;
  const { rows: [row] } = await pool.query(`SELECT min(o.activated_at) AS since FROM membership_offers o
    JOIN users u ON u.id=o.user_id AND u.account_status='ACTIVE'
    WHERE o.user_id=$1 AND o.activation_status='NEW_MEMBER'`, [userId]);
  return row?.since ?? null;
}

export function installMemberForms(app, { pool, authenticateToken, requireActiveAdmin }) {
  const route = work => async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      res.json(await work(req));
    } catch (error) {
      if (!error.status) console.error('Member forms failed:', error.code || 'UNKNOWN');
      res.status(error.status || 500).json({ error: error.status ? error.message : 'Form işlemi tamamlanamadı. Tekrar deneyin.' });
    }
  };
  const admin = [authenticateToken, requireActiveAdmin];
  const formId = req => {
    if (!uuid(req.params.id)) throw fail(404, 'Form bulunamadı.');
    return req.params.id;
  };

  app.get('/api/admin/member-forms', ...admin, route(async () => {
    const { rows } = await pool.query(`SELECT f.*, count(r.user_id)::int AS started, count(r.completed_at)::int AS completed
      FROM member_forms f LEFT JOIN member_form_responses r ON r.form_id=f.id
      GROUP BY f.id ORDER BY f.open_after_days, f.created_at`);
    return { forms: rows.map(row => ({ ...formView(row), started: row.started, completed: row.completed })) };
  }));

  app.post('/api/admin/member-forms', ...admin, route(async req => {
    const form = readForm(req.body);
    const { rows: [row] } = await pool.query(`INSERT INTO member_forms (title,description,questions,open_after_days,published)
      VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [form.title, form.description, JSON.stringify(form.questions), form.openAfterDays, form.published]);
    return { form: formView(row) };
  }));

  app.put('/api/admin/member-forms/:id', ...admin, route(async req => {
    const id = formId(req);
    const form = readForm(req.body);
    const { rows: [row] } = await pool.query(`UPDATE member_forms
      SET title=$2,description=$3,questions=$4,open_after_days=$5,published=$6,updated_at=now() WHERE id=$1 RETURNING *`,
    [id, form.title, form.description, JSON.stringify(form.questions), form.openAfterDays, form.published]);
    if (!row) throw fail(404, 'Form bulunamadı.');
    return { form: formView(row) };
  }));

  // Yanıtı olan form silinmez; yayından kaldırılır.
  app.delete('/api/admin/member-forms/:id', ...admin, route(async req => {
    try {
      const { rowCount } = await pool.query('DELETE FROM member_forms WHERE id=$1', [formId(req)]);
      if (!rowCount) throw fail(404, 'Form bulunamadı.');
    } catch (error) {
      if (error.code === '23503' || error.code === '23001') throw fail(409, 'Yanıtı olan form silinemez; yayından kaldırın.');
      throw error;
    }
    return { deleted: true };
  }));

  app.get('/api/admin/member-forms/:id/responses', ...admin, route(async req => {
    const { rows } = await pool.query(`SELECT u.id AS "userId", u.name, u.email, r.answers,
        r.completed_at AS "completedAt", r.updated_at AS "updatedAt"
      FROM member_form_responses r JOIN users u ON u.id=r.user_id
      WHERE r.form_id=$1 ORDER BY r.updated_at DESC LIMIT 500`, [formId(req)]);
    return { responses: rows };
  }));

  app.get('/api/member-forms', authenticateToken, route(async req => {
    const since = await memberSince(pool, req.user.id);
    if (!since) return { enabled: false };
    const { rows } = await pool.query(`SELECT f.*, r.answers, r.completed_at FROM member_forms f
      LEFT JOIN member_form_responses r ON r.form_id=f.id AND r.user_id=$1
      WHERE f.published ORDER BY f.open_after_days, f.created_at`, [req.user.id]);
    const elapsed = Math.floor((Date.now() - new Date(since).getTime()) / DAY);
    const open = rows.filter(row => row.open_after_days <= elapsed);
    const later = rows.filter(row => row.open_after_days > elapsed);
    return {
      enabled: true,
      forms: open.map(row => ({ ...formView(row), answers: row.answers ?? {}, completedAt: row.completed_at })),
      later: later.length,
      nextOpensAt: later.length ? new Date(new Date(since).getTime() + later[0].open_after_days * DAY).toISOString() : null,
    };
  }));

  app.put('/api/member-forms/:id/response', authenticateToken, route(async req => {
    const id = formId(req);
    const since = await memberSince(pool, req.user.id);
    if (!since) throw fail(403, 'Formlar üyelik başladıktan sonra açılır.');
    const { rows: [form] } = await pool.query('SELECT * FROM member_forms WHERE id=$1 AND published', [id]);
    if (!form || form.open_after_days > Math.floor((Date.now() - new Date(since).getTime()) / DAY)) throw fail(404, 'Form bulunamadı.');
    const answers = readAnswers(form.questions, req.body?.answers);
    const { rows: [existing] } = await pool.query('SELECT completed_at FROM member_form_responses WHERE form_id=$1 AND user_id=$2', [id, req.user.id]);
    // Tamamlanmış form düzenlenebilir ama zorunlu alanlar boşaltılamaz.
    const complete = req.body?.complete === true || Boolean(existing?.completed_at);
    if (complete) {
      const missing = form.questions.find(question => question.required && answers[question.id] === undefined);
      if (missing) throw fail(400, `"${missing.label}" sorusu zorunlu.`);
    }
    const { rows: [saved] } = await pool.query(`INSERT INTO member_form_responses (form_id,user_id,answers,completed_at)
      VALUES ($1,$2,$3,CASE WHEN $4 THEN now() END)
      ON CONFLICT (form_id,user_id) DO UPDATE SET answers=excluded.answers,
        completed_at=coalesce(member_form_responses.completed_at,excluded.completed_at), updated_at=now()
      RETURNING completed_at`, [id, req.user.id, JSON.stringify(answers), complete]);
    return { completedAt: saved.completed_at };
  }));
}
