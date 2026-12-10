import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';

// Bağlantı adresi istekten değil sabit ayardan gelir; aksi halde başkasının sitesine yönlendirilebilir.
const SITE = () => (process.env.APP_ORIGIN || 'https://www.event4network.com').replace(/\/+$/, '');
const PREFIX = 'sha256:';
const digest = token => PREFIX + crypto.createHash('sha256').update(token).digest('hex');
const SENT = { success: true };

export function installPasswordReset(app, { pool, authLimiter, sendEmail }) {
  // Hesabın var olup olmadığı belli olmasın diye geçerli her adrese aynı yanıt döner.
  app.post('/api/auth/forgot-password', authLimiter, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    if (email.length > 255 || !/^[^\s@\0]+@[^\s@\0]+\.[^\s@\0]+$/.test(email)) {
      return res.status(400).json({ error: 'Geçerli bir e-posta adresi girin.' });
    }
    try {
      const token = crypto.randomBytes(32).toString('hex');
      const stored = digest(token);
      // Bağlantı 1 saat geçerli. Aynı hesaba 5 dakikada birden fazla e-posta gitmez.
      const { rows } = await pool.query(
        `UPDATE users SET reset_password_token = $1, reset_password_expires = NOW() + INTERVAL '60 minutes'
          WHERE LOWER(email) = LOWER($2)
            AND NOT (COALESCE(reset_password_token, '') LIKE 'sha256:%'
                     AND COALESCE(reset_password_expires, NOW()) > NOW() + INTERVAL '55 minutes')
          RETURNING email`,
        [stored, email]
      );
      if (rows.length) {
        const link = `${SITE()}/create-password?token=${token}`;
        const result = await sendEmail(
          rows[0].email,
          'Event4Network - Şifre Sıfırlama',
          `<p>Merhaba,</p>
           <p>Event4Network hesabınız için şifre sıfırlama isteği aldık. Yeni şifrenizi belirlemek için aşağıdaki bağlantıya tıklayın:</p>
           <p><a href="${link}" style="display:inline-block;padding:12px 22px;background:#D00000;color:#ffffff;text-decoration:none;border-radius:8px">Yeni şifre belirle</a></p>
           <p>Bu bağlantı 1 saat geçerlidir. İsteği siz yapmadıysanız bu e-postayı dikkate almayın; şifreniz değişmez.</p>`
        );
        if (!result?.success) {
          await pool.query('UPDATE users SET reset_password_token = NULL, reset_password_expires = NULL WHERE reset_password_token = $1', [stored]);
          console.error('Password reset email could not be sent');
        }
      }
      res.json(SENT);
    } catch (e) {
      console.error('Password reset request failed:', e.message);
      res.status(500).json({ error: 'İstek alınamadı. Lütfen tekrar deneyin.' });
    }
  });

  app.post('/api/auth/create-password', authLimiter, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const { token, password } = req.body ?? {};
    if (typeof token !== 'string' || !token || token.startsWith(PREFIX)) {
      return res.status(400).json({ error: 'Geçersiz veya süresi dolmuş bağlantı.' });
    }
    if (typeof password !== 'string' || password.length < 8 || Buffer.byteLength(password, 'utf8') > 72) {
      return res.status(400).json({ error: 'Şifre en az 8 karakter olmalı ve 72 baytı aşmamalıdır.' });
    }
    try {
      const hash = await bcrypt.hash(password, 10);
      // Tek kullanımlıktır. Şifre sıfırlamak üyelik durumunu değiştirmez; yalnız ilk şifresini
      // oluşturan, onay bekleyen davetli hesap etkinleşir.
      const { rowCount } = await pool.query(
        `UPDATE users SET password_hash = $1, reset_password_token = NULL, reset_password_expires = NULL,
            account_status = CASE WHEN password_hash IS NULL AND account_status = 'PENDING' THEN 'ACTIVE' ELSE account_status END
          WHERE reset_password_token IN ($2, $3) AND reset_password_expires > NOW()`,
        [hash, token, digest(token)]
      );
      if (!rowCount) return res.status(400).json({ error: 'Geçersiz veya süresi dolmuş bağlantı.' });
      res.json(SENT);
    } catch (e) {
      console.error('Create password failed:', e.message);
      res.status(500).json({ error: 'Şifre kaydedilemedi. Lütfen tekrar deneyin.' });
    }
  });
}
