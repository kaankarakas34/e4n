import { membershipPilotEnabled } from './membership-pilot.js';
import { beginGroupMutation, groupError, isUuid, sendGroupMutationError } from './group-capacity.js';
import { trainingContributionSql } from './membership-training-contribution.js';

const degrees = ['I', 'II', 'III', 'IV', 'V'];

// Elle verilen son derece. Tablo henüz kurulmadıysa sessizce boş döner.
export async function grantedDegrees(pool, userIds) {
  if (!userIds.length) return new Map();
  try {
    const { rows } = await pool.query(`SELECT DISTINCT ON (user_id) user_id,degree FROM membership_degree_grants
      WHERE user_id = ANY($1::uuid[]) ORDER BY user_id,created_at DESC,id DESC`, [userIds]);
    return new Map(rows.map(row => [row.user_id, row.degree]));
  } catch (error) {
    if (error.code === '42P01') return new Map();
    throw error;
  }
}

const pageSize = 25;

export function installMembershipDegreeReview(app, { pool, authenticateToken }) {
  // Admin, giriş adımlarını ve başkan onayını beklemeden üyeyi Derece I'e geçirir.
  app.post('/api/admin/membership/degree-review/:offerId/approve', authenticateToken, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!membershipPilotEnabled()) return res.status(404).json({ enabled: false });
    const client = await pool.connect();
    try {
      const { offerId } = req.params;
      const degree = req.body?.degree ?? 'I';
      if (!isUuid(offerId) || !degrees.includes(degree)) throw groupError('INVALID_OFFER', 'Geçerli bir üye ve derece seçin.', 400);
      await beginGroupMutation(client);
      if (!(await client.query("SELECT 1 FROM users WHERE id=$1 AND role='ADMIN' AND account_status='ACTIVE'", [req.user.id])).rowCount) {
        throw groupError('FORBIDDEN', 'Bu işlem yalnızca aktif adminler içindir.', 403);
      }
      const { rows: [offer] } = await client.query(`SELECT o.user_id FROM membership_offers o
        JOIN users u ON u.id=o.user_id AND u.account_status='ACTIVE' AND u.role<>'ADMIN'
        JOIN groups g ON g.id=o.group_id AND g.status='ACTIVE'
        JOIN group_members gm ON gm.user_id=o.user_id AND gm.group_id=g.id AND gm.status='ACTIVE'
        WHERE o.id=$1 AND o.activation_status='NEW_MEMBER' AND o.superseded_at IS NULL FOR UPDATE OF o,u,gm,g`, [offerId]);
      if (!offer) throw groupError('OFFER_NOT_FOUND', 'Üye kaydı bulunamadı.', 404);
      // Sessiz geçiş: üyeye bildirim gönderilmez.
      await client.query(`INSERT INTO membership_orientation_approvals(offer_id,approved_by,evidence)
        VALUES($1,$2,'{"adminOverride":true}') ON CONFLICT DO NOTHING`, [offerId, req.user.id]);
      try {
        await client.query('SAVEPOINT degree_grant');
        await client.query(`INSERT INTO membership_degree_grants(user_id,degree,granted_by)
          SELECT $1,$2,$3 WHERE $2 IS DISTINCT FROM (SELECT degree FROM membership_degree_grants
            WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1)`, [offer.user_id, degree, req.user.id]);
      } catch (error) {
        await client.query('ROLLBACK TO SAVEPOINT degree_grant');
        if (error.code !== '42P01') throw error;
        if (degree !== 'I') throw groupError('DEGREE_TABLE_MISSING', 'Derece kayıtları henüz kurulmadı. Veritabanı güncellemesi gerekiyor.', 503);
      }
      await client.query('COMMIT');
      return res.json({ approved: true });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      return sendGroupMutationError(res, error);
    } finally {
      client.release();
    }
  });

  app.get('/api/admin/membership/degree-review', authenticateToken, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!membershipPilotEnabled()) return res.json({ enabled: false });

    try {
      const { cursor } = req.query;
      if (cursor !== undefined && !isUuid(cursor)) {
        throw groupError('INVALID_CURSOR', 'Sayfa işaretçisi geçersiz.', 400);
      }
      const { rows: [result] } = await pool.query(`
        WITH permitted AS (
          SELECT 1 FROM users WHERE id=$1 AND role='ADMIN' AND account_status='ACTIVE'
        ), current_members AS (
          SELECT DISTINCT ON (u.id) o.id AS offer_id,o.activated_at,o.terms_version,u.id AS member_id,
            u.name AS member_name,g.name AS group_name,a.approved_at
          FROM permitted
          JOIN membership_offers o ON o.activation_status='NEW_MEMBER' AND o.superseded_at IS NULL
          JOIN users u ON u.id=o.user_id AND u.account_status='ACTIVE' AND u.role IS DISTINCT FROM 'ADMIN'
          JOIN groups g ON g.id=o.group_id AND g.status='ACTIVE'
          JOIN group_members gm ON gm.user_id=u.id AND gm.group_id=g.id AND gm.status='ACTIVE'
          LEFT JOIN membership_orientation_approvals a ON a.offer_id=o.id
          ORDER BY u.id,o.activated_at DESC,o.id DESC
        ), page AS (
          SELECT member.*
          FROM current_members member
          LEFT JOIN current_members anchor ON anchor.offer_id=$2
          WHERE $2::uuid IS NULL OR (member.activated_at,member.offer_id)<(anchor.activated_at,anchor.offer_id)
          ORDER BY member.activated_at DESC,member.offer_id DESC
          LIMIT $3
        )
        SELECT EXISTS(SELECT 1 FROM permitted) AS allowed,
          coalesce(jsonb_agg(jsonb_build_object(
            'offerId',page.offer_id,'name',page.member_name,'groupName',page.group_name,
            'status',CASE WHEN page.approved_at IS NULL THEN 'NEW_MEMBER' ELSE 'MEMBER' END,
            'degree',CASE WHEN page.approved_at IS NOT NULL THEN 'I' END,
            'gift',page.terms_version IN ('admin-hediye','admin-dogrudan'),'memberId',page.member_id,
            'approvedAt',page.approved_at,'trainingContribution',row_to_json(contribution)
          ) ORDER BY page.activated_at DESC,page.offer_id DESC),'[]'::jsonb) AS members
        FROM page CROSS JOIN LATERAL (${trainingContributionSql('page.member_id')}) contribution
      `, [req.user.id, cursor ?? null, pageSize + 1]);
      if (!result.allowed) throw groupError('FORBIDDEN', 'Bu alan yalnızca aktif adminler içindir.', 403);
      const members = result.members.slice(0, pageSize);
      const granted = await grantedDegrees(pool, members.map(member => member.memberId));
      for (const member of members) { const degree = granted.get(member.memberId); if (degree && member.degree) member.degree = degree; delete member.memberId; if (!member.gift) delete member.gift; }
      const nextCursor = result.members.length > pageSize ? members.at(-1).offerId : null;
      return res.json({ enabled: true, members, nextCursor });
    } catch (error) {
      return sendGroupMutationError(res, error);
    }
  });
}
