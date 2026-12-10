import { membershipActivationReason } from './membership-journey.js';
import { validInvoice } from './payment-processing.js';
import { activePilotMemberships } from './headless-lms-course.js';
import { membershipPilotEnabled } from './membership-pilot.js';

const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);
const fields='id,name,email,role,account_status,subscription_plan,subscription_end_date';
const reviewPageSize = 100;
const directoryPageSize = 100;
const directoryScopes = new Set(['ADMIN', 'PILOT', 'HISTORY', 'NO_RECORD']);
const validReviewCursor = value => typeof value === 'string' && value.length > 0
  && !value.includes('\0') && [...value].length<=255;

async function readAccountDirectory(client, { search, scope, after }) {
  const canClassify = membershipPilotEnabled() && (await client.query(
    "SELECT to_regclass('public.membership_offers') IS NOT NULL AS supported",
  )).rows[0].supported;
  if (scope && !canClassify) return { error: 'Üyelik türü filtresi şu anda kullanılamıyor.' };

  const scopeSql = canClassify ? `CASE
    WHEN directory_user.role='ADMIN' THEN 'ADMIN'
    WHEN directory_user.id IN (SELECT pilot.user_id FROM (${activePilotMemberships}) pilot) THEN 'PILOT'
    WHEN nullif(btrim(directory_user.subscription_plan),'') IS NOT NULL OR directory_user.subscription_end_date IS NOT NULL
      OR directory_user.id IN (SELECT gm.user_id FROM group_members gm) THEN 'HISTORY'
    ELSE 'NO_RECORD'
  END` : 'NULL::text';
  const { rows: [result] } = await client.query(`WITH matched AS (
      SELECT ${fields},lower(directory_user.name) AS sort_name,${scopeSql} AS "membershipScope"
      FROM users directory_user
      WHERE $1='' OR strpos(lower(directory_user.email),lower($1))>0 OR strpos(lower(directory_user.name),lower($1))>0
        OR strpos(lower(translate(directory_user.name,'İI','iı')),lower(translate($1,'İI','iı')))>0
    ), filtered AS (
      SELECT * FROM matched WHERE $2::text IS NULL OR "membershipScope"=$2
    ), anchor AS (
      SELECT sort_name,id FROM filtered WHERE id=$3::uuid
    ), page AS (
      SELECT * FROM filtered WHERE $3::uuid IS NULL OR (sort_name,id)>(SELECT sort_name,id FROM anchor)
      ORDER BY sort_name,id LIMIT $4
    )
    SELECT ($3::uuid IS NULL OR EXISTS(SELECT 1 FROM anchor)) AS "validCursor",
      (SELECT count(*)::int FROM filtered) AS total,
      (SELECT count(*)::int FROM payment_transactions WHERE user_id IS NULL) AS "unownedPayments",
      coalesce((SELECT jsonb_agg(to_jsonb(page)-'sort_name' ORDER BY sort_name,id) FROM page),'[]'::jsonb) AS accounts`,
  [search, scope, after, directoryPageSize + 1]);
  if (!result.validCursor) return { error: 'Hesap listesi değişti. İlk sayfadan başlayın.' };
  const accounts = result.accounts.slice(0, directoryPageSize);
  return {
    accounts, total: result.total, unownedPayments: result.unownedPayments, canClassify,
    next: result.accounts.length > directoryPageSize ? accounts.at(-1).id : null,
  };
}

async function readPaymentReviews(client, { invoiceId, after }) {
  const { rows: [schema] } = await client.query(`SELECT
    EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.membership_offers')
      AND attname='activation_blocked_at' AND NOT attisdropped) AS pilot,
    EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid='payment_transactions'::regclass
      AND attname='membership_review_at' AND NOT attisdropped) AS legacy`);
  const sources = [];
  if (schema.legacy) sources.push(`SELECT pt.merchant_oid AS id,pt.user_id,pt.amount::text AS amount,
    pt.membership_review_at AS review_at,'LEGACY_PAYMENT' AS kind,
    NULL::text AS group_name,NULL::text AS issue,true AS is_open FROM payment_transactions pt
    WHERE pt.action_type='membership' AND pt.status IN ('SUCCESS','PAID')
      AND pt.membership_review_at IS NOT NULL`);
  if (schema.pilot) sources.push(`SELECT pt.merchant_oid AS id,pt.user_id,pt.amount::text AS amount,
    o.activation_blocked_at AS review_at,'ACTIVATION_BLOCKED' AS kind,g.name AS group_name,o.activation_issue AS issue,
    o.activation_status='BLOCKED' AS is_open
    FROM payment_transactions pt JOIN membership_offers o ON o.id=pt.membership_offer_id AND o.user_id=pt.user_id
    JOIN groups g ON g.id=o.group_id
    WHERE pt.action_type='membership' AND pt.status IN ('SUCCESS','PAID')
      AND o.activation_blocked_at IS NOT NULL${schema.legacy ? ' AND pt.membership_review_at IS NULL' : ''}`);
  if (schema.pilot && membershipPilotEnabled()) sources.push(`SELECT pt.merchant_oid AS id,pt.user_id,pt.amount::text AS amount,
    greatest(o.expires_at,pt.created_at) AS review_at,'EXPIRED_OFFER_PAYMENT' AS kind,g.name AS group_name,NULL::text AS issue,
    pt.status='PENDING' AND pt.initiation_state<>'NOT_SENT' AND o.activation_status IS NULL AS is_open
    FROM payment_transactions pt JOIN membership_offers o ON o.id=pt.membership_offer_id AND o.user_id=pt.user_id
    JOIN groups g ON g.id=o.group_id
    WHERE pt.action_type='membership' AND o.expires_at<=now()
      AND NOT (pt.status IN ('SUCCESS','PAID') AND o.activation_blocked_at IS NOT NULL)
      ${schema.legacy ? ' AND pt.membership_review_at IS NULL' : ''}`);
  if (!sources.length) return { reviews: [], next: null, validCursor: after === null };

  const { rows } = await client.query(`WITH reviews AS NOT MATERIALIZED (${sources.join(' UNION ALL ')}),
    anchor AS (SELECT review_at FROM reviews WHERE id=$2),
    page AS (
      SELECT id,user_id,amount,review_at,kind,group_name,issue FROM reviews
      WHERE is_open AND ($1::text IS NULL OR id=$1)
        AND ($2::text IS NULL OR review_at<(SELECT review_at FROM anchor)
          OR (review_at=(SELECT review_at FROM anchor) AND id>$2))
      ORDER BY review_at DESC,id LIMIT $3
    )
    SELECT page.*,u.name AS account_name,($2::text IS NULL OR EXISTS(SELECT 1 FROM anchor)) AS valid_cursor
    FROM (SELECT 1) seed LEFT JOIN page ON true LEFT JOIN users u ON u.id=page.user_id
    ORDER BY page.review_at DESC,page.id`, [invoiceId, after, invoiceId ? 1 : reviewPageSize + 1]);
  const reviews = rows.filter(row => row.id !== null).slice(0, reviewPageSize)
    .map(({ issue, valid_cursor: _validCursor, ...row }) => ({
      ...row, reason: row.kind === 'ACTIVATION_BLOCKED' ? membershipActivationReason(issue)
        : row.kind === 'EXPIRED_OFFER_PAYMENT' ? 'Teklifin süresi doldu. Ödeme sağlayıcısındaki sonuç bekleniyor.' : null,
    }));
  return {
    reviews,
    next: rows.length > reviewPageSize ? reviews.at(-1).id : null,
    validCursor: rows[0].valid_cursor,
  };
}

export function installMembershipRecords(app,{pool,authenticateToken}){
 const route=(admin,list)=>async(req,res)=>{
  res.set('Cache-Control','private, no-store');
  if(!uuid(req.user.id))return res.sendStatus(401);
  const invoiceId=req.query.paymentReview??null;
  const view=req.query.view??null, after=req.query.after??null;
  const directory = view === 'account-directory';
  const search = req.query.search ?? '', scope = req.query.scope ?? null;
  const queryKeys = directory ? ['view', 'after', 'search', 'scope'] : ['paymentReview', 'view', 'after'];
  if(Object.keys(req.query).some(key=>!list||!queryKeys.includes(key))||
    view!==null&&!['accounts','payment-reviews','account-directory'].includes(view)||
    invoiceId!==null&&(!validInvoice(invoiceId)||view==='accounts'||directory)||
    directory&&(typeof search!=='string'||search.length>160||search.includes('\0')||scope!==null&&!directoryScopes.has(scope))||
    after!==null&&(directory?!uuid(after):view!=='payment-reviews'||invoiceId!==null||!validReviewCursor(after))||
    admin&&!list&&!uuid(req.params.id))return res.sendStatus(400);
  let c;try{
   c=await pool.connect();await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');await c.query("SET LOCAL statement_timeout='15s'");
   const actor=(await c.query('SELECT id,role,account_status,now() AS as_of FROM users WHERE id=$1',[req.user.id])).rows[0];
   if(!actor){await c.query('ROLLBACK');return res.sendStatus(401);}if(admin&&(actor.role!=='ADMIN'||actor.account_status!=='ACTIVE')){await c.query('ROLLBACK');return res.sendStatus(403);}
   const envelope={version:1,ownerId:req.user.id,asOf:actor.as_of};
   if(list){
    if (directory) {
      const result = await readAccountDirectory(c, { search: search.trim(), scope, after });
      await c.query('COMMIT');
      if (result.error) return res.status(400).json({ error: result.error });
      return res.json({ ...envelope, ...result });
    }
    const page=view==='accounts'?null:await readPaymentReviews(c,{invoiceId,after});
    if(view==='payment-reviews'){
     await c.query('COMMIT');
     if(!page.validCursor)return res.status(400).json({error:'Ödeme incelemesi listesini baştan açın.'});
     return res.json({...envelope,reviews:page.reviews,next:page.next});
    }
    const paymentReviews=page?.reviews.map(({account_name:_name,...review})=>review)??[];
    const accounts=invoiceId
      ? (await c.query('SELECT '+fields+' FROM users WHERE id=$1',[paymentReviews[0]?.user_id??null])).rows
      : (await c.query('SELECT '+fields+' FROM users ORDER BY lower(name),id LIMIT 5001')).rows;
    if(accounts.length>5000){await c.query('ROLLBACK');return res.status(503).json({error:'Kayıt listesi desteklenen boyutu aşıyor.'});}
    const unownedPayments=(await c.query('SELECT count(*)::int n FROM payment_transactions WHERE user_id IS NULL')).rows[0].n;
    await c.query('COMMIT');return res.json({...envelope,accounts,unownedPayments,paymentReviews});
   }
   const target=admin?req.params.id:req.user.id;
   const account=(await c.query('SELECT '+fields+' FROM users WHERE id=$1',[target])).rows[0];
   if(!account){await c.query('ROLLBACK');return res.sendStatus(404);}
   const definitions=[['payments','payment_transactions','user_id',"merchant_oid AS id,plan_id,amount::text AS amount,status,action_type,created_at,updated_at,to_jsonb(payment_transactions)->>'membership_review_at' AS membership_review_at",'created_at DESC NULLS LAST,merchant_oid'],['invoices','invoice_files','member_id','id,filename,size_bytes,email_state,created_at','created_at DESC,id'],['reminders','subscription_reminder_deliveries','user_id','id,subscription_end_date,trigger_days,delivery_state,claimed_at,completed_at','claimed_at DESC,id']];
   const records={},totals={};
   for(const [name,table,owner,columns,order] of definitions){totals[name]=(await c.query('SELECT count(*)::int n FROM '+table+' WHERE '+owner+'=$1',[target])).rows[0].n;records[name]=(await c.query('SELECT '+columns+' FROM '+table+' WHERE '+owner+'=$1 ORDER BY '+order+' LIMIT 100',[target])).rows;}
   await c.query('COMMIT');res.json({...envelope,targetId:target,account,totals,...records});
  }catch{if(c)await c.query('ROLLBACK').catch(()=>{});res.status(500).json({error:'Üyelik ve ödeme kayıtları yüklenemedi.'});}finally{c?.release();}
 };
 app.get('/api/membership-records',authenticateToken,route(false,false));
 app.get('/api/admin/membership-records',authenticateToken,route(true,true));
 app.get('/api/admin/membership-records/:id',authenticateToken,route(true,false));
}
