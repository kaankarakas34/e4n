import { membershipPilotEnabled } from './membership-pilot.js';
import { groupError, isUuid, sendGroupMutationError } from './group-capacity.js';
import { trainingContributionSql } from './membership-training-contribution.js';

const pageSize = 25;

export function installMembershipDegreeReview(app, { pool, authenticateToken }) {
  // Admin, giriş adımlarını ve başkan onayını beklemeden üyeyi Derece I'e geçirir.
  app.post('/api/admin/membership/degree-review/:offerId/approve', authenticateToken, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!membershipPilotEnabled()) return res.status(404).json({ enabled: false });
    const client = await pool.connect();
    try {
      const { offerId } = req.params;
      if (!isUuid(offerId)) throw groupError('INVALID_OFFER', 'Geçerli bir üye seçin.', 400);
      await client.query('BEGIN');
      if (!(await client.query("SELECT 1 FROM users WHERE id=$1 AND role='ADMIN' AND account_status='ACTIVE'", [req.user.id])).rowCount) {
        throw groupError('FORBIDDEN', 'Bu işlem yalnızca aktif adminler içindir.', 403);
      }
      const { rows: [offer] } = await client.query("SELECT user_id FROM membership_offers WHERE id=$1 AND activation_status='NEW_MEMBER' FOR UPDATE", [offerId]);
      if (!offer) throw groupError('OFFER_NOT_FOUND', 'Üye kaydı bulunamadı.', 404);
      const { rows: [done] } = await client.query(`INSERT INTO membership_orientation_approvals(offer_id,approved_by,evidence)
        VALUES($1,$2,'{"adminOverride":true}') ON CONFLICT DO NOTHING RETURNING approved_at`, [offerId, req.user.id]);
      if (done) {
        await client.query(`INSERT INTO notifications(user_id,type,title,message,action_url)
          VALUES($1,'SYSTEM','Derece I üyeliğiniz onaylandı','Üyelik dereceniz yönetim tarafından onaylandı.','/dashboard')`, [offer.user_id]);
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
          SELECT DISTINCT ON (u.id) o.id AS offer_id,o.activated_at,u.id AS member_id,
            u.name AS member_name,g.name AS group_name,a.approved_at
          FROM permitted
          JOIN membership_offers o ON o.activation_status='NEW_MEMBER'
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
            'approvedAt',page.approved_at,'trainingContribution',row_to_json(contribution)
          ) ORDER BY page.activated_at DESC,page.offer_id DESC),'[]'::jsonb) AS members
        FROM page CROSS JOIN LATERAL (${trainingContributionSql('page.member_id')}) contribution
      `, [req.user.id, cursor ?? null, pageSize + 1]);
      if (!result.allowed) throw groupError('FORBIDDEN', 'Bu alan yalnızca aktif adminler içindir.', 403);
      const members = result.members.slice(0, pageSize);
      const nextCursor = result.members.length > pageSize ? members.at(-1).offerId : null;
      return res.json({ enabled: true, members, nextCursor });
    } catch (error) {
      return sendGroupMutationError(res, error);
    }
  });
}
