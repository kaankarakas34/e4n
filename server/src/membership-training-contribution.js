export function trainingContributionSql(memberReference) {
  return `SELECT count(*)::int AS count,max(t.completed_at) AS "lastCompletedAt"
    FROM membership_intro_tasks t
    JOIN membership_offers o ON o.id=t.offer_id AND o.activation_status='NEW_MEMBER'
    WHERE t.training_contributor_id=${memberReference}
      AND t.completed_at IS NOT NULL AND t.completed_at>=o.activated_at`;
}
