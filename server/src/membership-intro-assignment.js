export function groupCoordinatorScope(actor, membership) {
  return `${membership}.user_id IS NOT NULL AND ${actor}.group_title='ONE_TO_ONE_COORD'
    AND NOT EXISTS (SELECT 1 FROM group_members other WHERE other.user_id=${membership}.user_id
      AND other.group_id<>${membership}.group_id AND other.status='ACTIVE')`;
}

export const introAssigneeRole = `CASE
  WHEN assignee.account_status IS DISTINCT FROM 'ACTIVE' THEN NULL
  WHEN ${groupCoordinatorScope('assignee', 'assignee_membership')} THEN 'COORDINATOR'
  WHEN assignee_membership.role='PRESIDENT' THEN 'PRESIDENT'
  WHEN assignee.role='ADMIN' THEN 'ADMIN'
END`;

export const introAssigneeJoins = `LEFT JOIN users assignee ON assignee.id=t.assignee_id
  LEFT JOIN group_members assignee_membership ON assignee_membership.user_id=assignee.id
    AND assignee_membership.group_id=g.id AND assignee_membership.status='ACTIVE'`;

export async function findIntroAssignee(client, groupId, memberId) {
  const { rows: [assignee] } = await client.query(`SELECT id FROM (
    SELECT assignee.id,${introAssigneeRole} AS assignment_role
    FROM users assignee
    LEFT JOIN group_members assignee_membership ON assignee_membership.user_id=assignee.id
      AND assignee_membership.group_id=$1 AND assignee_membership.status='ACTIVE'
    WHERE assignee.id<>$2 AND assignee.account_status='ACTIVE'
      AND (assignee_membership.user_id IS NOT NULL OR assignee.role='ADMIN')
  ) eligible
  WHERE assignment_role IS NOT NULL
  ORDER BY CASE assignment_role WHEN 'COORDINATOR' THEN 1 WHEN 'PRESIDENT' THEN 2 ELSE 3 END,id
  LIMIT 1`, [groupId, memberId]);
  return assignee?.id ?? null;
}
