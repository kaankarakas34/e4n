import {beginGroupMutation,requireCurrentAdmin,groupError,isUuid,enforceGroupCapacity,sendGroupMutationError} from './group-capacity.js';
import {setMembershipOperationContext} from './membership-operation-context.js';
import {president} from './group-applications.js';

export async function handoffGroupApplications(client,groupId,formerPresidentId){
  const pending=await client.query("SELECT id FROM group_applications WHERE group_id=$1 AND president_id=$2 AND state IN ('AWAITING_CALL','INTERVIEWED') LIMIT 1",[groupId,formerPresidentId]);
  if(!pending.rowCount)return;
  const manager=await president(client,groupId);
  await client.query("UPDATE group_applications SET president_id=$3 WHERE group_id=$1 AND president_id=$2 AND state IN ('AWAITING_CALL','INTERVIEWED')",[groupId,formerPresidentId,manager.id]);
}

export async function clearGroupPresident(client,groupId,userId,preserveOther=false){
  const other=(await client.query("SELECT gm.id FROM group_members gm JOIN users u ON u.id=gm.user_id WHERE gm.user_id=$1 AND gm.group_id<>$2 AND gm.status='ACTIVE' AND (gm.role='PRESIDENT' OR u.role='PRESIDENT' OR to_jsonb(u)->>'group_title'='PRESIDENT')",[userId,groupId])).rows;
  if(other.length){if(preserveOther)return;throw groupError('OTHER_PRESIDENCY','Üyenin başka grupta başkan ataması var; grup rol kayıtları birlikte incelenmelidir.');}
  await client.query("UPDATE group_members SET role='MEMBER' WHERE group_id=$1 AND user_id=$2 AND role='PRESIDENT'",[groupId,userId]);
  await client.query("UPDATE users SET role=CASE WHEN role='PRESIDENT' THEN 'MEMBER' ELSE role END,group_title=CASE WHEN group_title='PRESIDENT' THEN NULL ELSE group_title END WHERE id=$1",[userId]);
}

export async function setGroupPresident(client, actorId, groupId, userId, expectedUserId = null) {
  const {rowCount: admin} = await client.query(
    "SELECT 1 FROM users WHERE id=$1 AND role='ADMIN' AND account_status='ACTIVE' FOR UPDATE", [actorId]);
  if (!admin) throw groupError('FORBIDDEN', 'Aktif admin yetkisi gerekiyor.', 403);
  const {rowCount: group} = await client.query("SELECT 1 FROM groups WHERE id=$1 AND status='ACTIVE' FOR UPDATE", [groupId]);
  if (!group) throw groupError('GROUP_INACTIVE', 'Aktif grup kaydı bulunamadı.', 404);
  const {rows: [target]} = await client.query(`SELECT u.id,u.role,u.group_title,gm.role AS group_role
    FROM group_members gm JOIN users u ON u.id=gm.user_id
    WHERE gm.group_id=$1 AND gm.user_id=$2 AND gm.status='ACTIVE'
      AND u.account_status='ACTIVE' AND u.role<>'ADMIN' FOR UPDATE OF gm,u`, [groupId,userId]);
  if (!target) throw groupError('GROUP_MEMBER_REQUIRED', 'Başkanlık için bu grupta aktif bir üye seçin.', 400);
  const {rowCount: otherGroup} = await client.query(
    "SELECT 1 FROM group_members WHERE user_id=$1 AND group_id<>$2 AND status='ACTIVE'", [userId,groupId]);
  if (otherGroup) throw groupError('OTHER_GROUP_ROLE', 'Üyenin birden fazla aktif grubu var. Önce grup kapsamını netleştirin.');
  const {rows: holders} = await client.query(`SELECT u.id FROM group_members gm JOIN users u ON u.id=gm.user_id
    WHERE gm.group_id=$1 AND gm.status='ACTIVE'
      AND (gm.role='PRESIDENT' OR u.role='PRESIDENT' OR u.group_title='PRESIDENT') FOR UPDATE OF gm,u`, [groupId]);
  if (holders.length > 1) throw groupError('GROUP_ROLE_AMBIGUOUS', 'Birden fazla başkan kaydı var. Grup rollerini kontrol edin.');
  const currentId = holders[0]?.id ?? null;
  if (currentId === target.id && target.group_role === 'PRESIDENT' && target.role === 'PRESIDENT' && target.group_title === 'PRESIDENT') return;
  if (currentId !== target.id && currentId !== expectedUserId) {
    throw groupError('ROLE_CHANGED', 'Başkan ataması değişmiş. Listeyi yenileyin.');
  }
  const formerId = currentId !== target.id ? currentId : null;
  await setMembershipOperationContext(client, actorId, 'ROLE_ASSIGNMENT');
  if (formerId) await clearGroupPresident(client,groupId,formerId);
  await client.query("UPDATE group_members SET role='PRESIDENT' WHERE group_id=$1 AND user_id=$2", [groupId,userId]);
  await client.query("UPDATE users SET role='PRESIDENT',group_title='PRESIDENT' WHERE id=$1", [userId]);
  await enforceGroupCapacity(client,[groupId]);
  if (formerId) await handoffGroupApplications(client,groupId,formerId);
}

export function installGroupPresidency(app,{pool,authenticateToken}){
  app.put('/api/admin/groups/:id/president', authenticateToken, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    const groupId = req.params.id;
    const {userId,expectedUserId} = req.body ?? {};
    if (!isUuid(groupId) || !isUuid(userId) || (expectedUserId !== null && !isUuid(expectedUserId))
      || Object.keys(req.query).length || Object.keys(req.body).some(key => !['userId','expectedUserId'].includes(key))) {
      return res.status(400).json({error:'Geçersiz başkan ataması isteği.'});
    }
    let client;
    try {
      client = await pool.connect();
      await beginGroupMutation(client);
      await setGroupPresident(client,req.user.id,groupId,userId,expectedUserId?.toLowerCase() ?? null);
      await client.query('COMMIT');
      res.json({success:true,groupId,userId});
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      sendGroupMutationError(res,error);
    } finally {
      client?.release();
    }
  });

  app.put('/api/groups/:id/responsibilities', authenticateToken, async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!isUuid(req.user.id)) return res.sendStatus(401);
    const groupId = req.params.id;
    const { userId, groupTitle, expectedUserId } = req.body ?? {};
    const scopedTitles = ['MEMBERSHIP_PRESIDENT', 'VISITOR_PRESIDENT', 'EDUCATION_COORD', 'EVENT_COORDINATOR'];
    if (!isUuid(groupId) || !isUuid(userId) || (expectedUserId !== null && !isUuid(expectedUserId))
      || !scopedTitles.includes(groupTitle) || Object.keys(req.query).length
      || Object.keys(req.body).some(key => !['userId', 'groupTitle', 'expectedUserId'].includes(key))) {
      return res.status(400).json({ error: 'Geçersiz grup görevi ataması.' });
    }
    const targetId = userId.toLowerCase();
    let client;
    try {
      client = await pool.connect();
      await beginGroupMutation(client);
      const chair = await client.query(`SELECT 1 FROM group_members gm
        JOIN users u ON u.id=gm.user_id AND u.account_status='ACTIVE'
        JOIN groups g ON g.id=gm.group_id AND g.status='ACTIVE'
        WHERE gm.group_id=$1 AND gm.user_id=$2 AND gm.role='PRESIDENT' AND gm.status='ACTIVE'
        FOR UPDATE OF gm,u,g`, [groupId, req.user.id]);
      if (!chair.rowCount) throw groupError('FORBIDDEN', 'Bu grubun aktif başkanı görev atayabilir.', 403);
      const { rows: holders } = await client.query(`SELECT u.id FROM group_members gm
        JOIN users u ON u.id=gm.user_id AND u.group_title=$2
        WHERE gm.group_id=$1 AND gm.status='ACTIVE' FOR UPDATE OF gm,u`, [groupId, groupTitle]);
      if (holders.length > 1) throw groupError('GROUP_ROLE_AMBIGUOUS', 'Bu görev için birden fazla kayıt bulunuyor.');
      const currentId = holders[0]?.id ?? null;
      const { rows: [target] } = await client.query(`SELECT u.role,u.group_title,u.account_status,gm.role AS group_role
        FROM group_members gm JOIN users u ON u.id=gm.user_id
        WHERE gm.group_id=$1 AND gm.user_id=$2 AND gm.status='ACTIVE' FOR UPDATE OF gm,u`, [groupId, targetId]);
      if (target?.account_status !== 'ACTIVE' || target.role !== 'MEMBER' || target.group_role !== 'MEMBER'
        || (target.group_title && target.group_title !== groupTitle)) {
        throw groupError('GROUP_MEMBER_REQUIRED', 'Bu grupta farklı görevi bulunmayan aktif bir üye seçin.', 400);
      }
      const otherGroup = await client.query(`SELECT 1 FROM group_members WHERE user_id=ANY($1::uuid[])
        AND group_id<>$2 AND status='ACTIVE' LIMIT 1`, [[targetId, currentId].filter(Boolean), groupId]);
      if (otherGroup.rowCount) throw groupError('OTHER_GROUP_ROLE', 'Birden fazla aktif grubu olan üyelerin görevini admin inceler.');
      if (currentId !== targetId) {
        if (currentId !== (expectedUserId?.toLowerCase() ?? null)) {
          throw groupError('ROLE_CHANGED', 'Görev ataması değişti. Listeyi yenileyin.');
        }
        await setMembershipOperationContext(client, req.user.id, 'ROLE_ASSIGNMENT');
        if (currentId) await client.query('UPDATE users SET group_title=NULL WHERE id=$1 AND group_title=$2', [currentId, groupTitle]);
        await client.query('UPDATE users SET group_title=$2 WHERE id=$1', [targetId, groupTitle]);
      }
      await client.query('COMMIT');
      res.json({ success: true, groupId, userId: targetId, groupTitle });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      sendGroupMutationError(res, error);
    } finally { client?.release(); }
  });

  app.put('/api/admin/groups/:id/one-to-one-coordinator', authenticateToken, async (req, res) => {
    res.set('Cache-Control','private, no-store');
    const groupId = req.params.id;
    const { userId, expectedUserId } = req.body ?? {};
    if (!isUuid(groupId) || !isUuid(userId) || (expectedUserId !== null && !isUuid(expectedUserId))
      || Object.keys(req.body).some(key => !['userId','expectedUserId'].includes(key)) || Object.keys(req.query).length) {
      return res.status(400).json({ error: 'Geçersiz koordinatör ataması.' });
    }
    const targetId = userId.toLowerCase();
    let client;
    try {
      client = await pool.connect();
      await beginGroupMutation(client);
      const admin = await client.query("SELECT 1 FROM users WHERE id=$1 AND role='ADMIN' AND account_status='ACTIVE' FOR UPDATE", [req.user.id]);
      if (!admin.rowCount) throw groupError('FORBIDDEN', 'Aktif admin yetkisi gerekiyor.', 403);
      const group = await client.query("SELECT 1 FROM groups WHERE id=$1 AND status='ACTIVE' FOR UPDATE", [groupId]);
      if (!group.rowCount) throw groupError('GROUP_INACTIVE', 'Aktif grup kaydı bulunamadı.', 404);

      const { rows: holders } = await client.query(`SELECT u.id FROM group_members gm
        JOIN users u ON u.id=gm.user_id AND u.group_title='ONE_TO_ONE_COORD'
        WHERE gm.group_id=$1 AND gm.status='ACTIVE' FOR UPDATE OF gm,u`, [groupId]);
      if (holders.length > 1) throw groupError('COORDINATOR_AMBIGUOUS', 'Grupta birden fazla koordinatör kaydı var.');
      const currentId = holders[0]?.id ?? null;
      const { rows: [target] } = await client.query(`SELECT u.role,u.group_title,u.account_status,gm.role AS group_role
        FROM group_members gm JOIN users u ON u.id=gm.user_id
        WHERE gm.group_id=$1 AND gm.user_id=$2 AND gm.status='ACTIVE' FOR UPDATE OF gm,u`, [groupId, targetId]);
      if (target?.account_status !== 'ACTIVE') {
        throw groupError('COORDINATOR_MEMBER_REQUIRED', 'Grupta aktif kaydı olan bir üye seçin.', 400);
      }
      if (target.role !== 'MEMBER' || target.group_role !== 'MEMBER'
        || (target.group_title && target.group_title !== 'ONE_TO_ONE_COORD')) {
        throw groupError('COORDINATOR_ROLE_CONFLICT', 'Üyenin mevcut görev atamasını kontrol edin.');
      }
      const otherGroup = await client.query(`SELECT 1 FROM group_members WHERE user_id=ANY($1::uuid[])
        AND group_id<>$2 AND status='ACTIVE' LIMIT 1`, [[targetId, currentId].filter(Boolean), groupId]);
      if (otherGroup.rowCount) {
        throw groupError('OTHER_GROUP_ROLE', 'Üyenin birden fazla aktif grup kaydı var. Görev atamasını kontrol edin.');
      }
      if (currentId !== targetId) {
        if (currentId !== (expectedUserId?.toLowerCase() ?? null)) {
          throw groupError('ROLE_CHANGED', 'Koordinatör ataması değişmiş. Listeyi yenileyin.');
        }
        await setMembershipOperationContext(client, req.user.id, 'ROLE_ASSIGNMENT');
        if (currentId) await client.query("UPDATE users SET group_title=NULL WHERE id=$1 AND group_title='ONE_TO_ONE_COORD'", [currentId]);
        await client.query("UPDATE users SET group_title='ONE_TO_ONE_COORD' WHERE id=$1", [targetId]);
      }
      await client.query('COMMIT');
      res.json({ success:true, groupId, userId:targetId });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      sendGroupMutationError(res, error);
    } finally { client?.release(); }
  });
  app.delete('/api/admin/groups/:id/leadership',authenticateToken,async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    const titles=['MEMBERSHIP_PRESIDENT','VISITOR_PRESIDENT','ONE_TO_ONE_COORD','EDUCATION_COORD','EVENT_COORDINATOR'];
    const b=req.body;
    if(!isUuid(req.params.id)||!isUuid(b?.userId)||!titles.includes(b?.groupTitle)||Object.keys(b).some(k=>!['userId','groupTitle'].includes(k))||Object.keys(req.query).length)return res.status(400).json({error:'Geçersiz görevden alma isteği.'});
    let c;
    try{
      c=await pool.connect();await beginGroupMutation(c);await requireCurrentAdmin(c,req.user.id);
      if(!(await c.query('SELECT id FROM group_members WHERE group_id=$1 AND user_id=$2 FOR UPDATE',[req.params.id,b.userId])).rows[0])throw groupError('MEMBERSHIP_NOT_FOUND','Grup üyelik kaydı bulunamadı.',404);
      const u=(await c.query('SELECT role,group_title FROM users WHERE id=$1 FOR UPDATE',[b.userId])).rows[0];
      if(!u)throw groupError('USER_NOT_FOUND','Üye bulunamadı.',404);
      if(u.group_title===null&&['MEMBER','ADMIN','PRESIDENT'].includes(u.role)){await c.query('COMMIT');return res.json({success:true,groupId:req.params.id,userId:b.userId,groupTitle:b.groupTitle,cleared:true});}
      if(u.group_title!==b.groupTitle)throw groupError('ROLE_CHANGED','Görev ataması değişmiş. Listeyi yenileyin.');
      if((await c.query("SELECT id FROM group_members WHERE user_id=$1 AND group_id<>$2 AND status='ACTIVE'",[b.userId,req.params.id])).rows.length)throw groupError('OTHER_GROUP_ROLE','Üyenin başka grupta aktif kaydı var; ortak görev unvanı birlikte incelenmelidir.');
      await setMembershipOperationContext(c,req.user.id,'ROLE_ASSIGNMENT');
      await c.query("UPDATE group_members SET role='MEMBER' WHERE group_id=$1 AND user_id=$2 AND role IN ($3,'VICE_PRESIDENT')",[req.params.id,b.userId,b.groupTitle]);
      await c.query("UPDATE users SET role=CASE WHEN role='VICE_PRESIDENT' THEN 'MEMBER' ELSE role END,group_title=NULL WHERE id=$1 AND group_title=$2",[b.userId,b.groupTitle]);
      await c.query('COMMIT');res.json({success:true,groupId:req.params.id,userId:b.userId,groupTitle:b.groupTitle,cleared:true});
    }catch(error){if(c)await c.query('ROLLBACK').catch(()=>{});sendGroupMutationError(res,error);}finally{c?.release();}
  });
  app.delete('/api/admin/groups/:id/president',authenticateToken,async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    if(!isUuid(req.params.id)||!isUuid(req.body?.userId)||Object.keys(req.body).some(k=>k!=='userId')||Object.keys(req.query).length)return res.status(400).json({error:'Geçersiz başkan ataması isteği.'});
    let c;
    try{
      c=await pool.connect();await beginGroupMutation(c);await requireCurrentAdmin(c,req.user.id);
      const member=(await c.query('SELECT id FROM group_members WHERE group_id=$1 AND user_id=$2 FOR UPDATE',[req.params.id,req.body.userId])).rows[0];
      if(!member)throw groupError('MEMBERSHIP_NOT_FOUND','Grup üyelik kaydı bulunamadı.',404);
      await setMembershipOperationContext(c,req.user.id,'ROLE_ASSIGNMENT');
      await clearGroupPresident(c,req.params.id,req.body.userId);await enforceGroupCapacity(c,[req.params.id]);
      await handoffGroupApplications(c,req.params.id,req.body.userId);
      await c.query('COMMIT');res.json({success:true,groupId:req.params.id,userId:req.body.userId,cleared:true});
    }catch(error){if(c)await c.query('ROLLBACK').catch(()=>{});sendGroupMutationError(res,error);}finally{c?.release();}
  });
}
