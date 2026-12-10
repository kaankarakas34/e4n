import { membershipPilotEnabled } from './membership-pilot.js';
/**
 * Event Ticket Entitlement and Member Pricing Engine (E4N-97 / P25)
 *
 * Implements business rules R02, R12, D07:
 * - R02 & R12: An active E4N member (account_status === 'ACTIVE') retains rights
 *   to public/external events and member-discounted/free tickets even if they were
 *   removed from a closed group (group_members.status === 'INACTIVE') or have not yet
 *   been assigned to any group.
 * - Server-side authoritative pricing: Client cannot send ticket price or payment_status.
 * - Meeting/visitor networking events: Free for active members (effectivePrice: 0, payment_status: 'FREE').
 * - Paid social/education events: 50% member discount (effectivePrice: price * 0.5, payment_status: 'PENDING').
 * - Restricted/Suspended/Inactive accounts: No member privilege, standard price applies.
 * - Closed group events (is_public === false and group_id is set): Restricted to active group members.
 */

export const eventMembershipPilot = () => membershipPilotEnabled();

export async function readEventPricingAccount(db, userId, lock = false) {
  const membership = eventMembershipPilot() ? `, EXISTS (
    SELECT 1 FROM membership_offers o
    WHERE o.user_id=u.id AND o.activation_status='NEW_MEMBER'
  ) AS verified_pilot_membership` : '';
  return (await db.query(`SELECT u.id,u.role,u.account_status,u.profession${membership}
    FROM users u WHERE u.id=$1 ${lock ? 'FOR SHARE OF u' : ''}`, [userId])).rows[0] ?? null;
}

export async function readEventGroupMembership(db, groupId, userId) {
  if (!groupId || !userId) return null;
  return (await db.query('SELECT status, role FROM group_members WHERE group_id=$1 AND user_id=$2', [groupId, userId])).rows[0] ?? null;
}

export function isUserActiveMember(user) {
  if (!user || typeof user !== 'object') return false;
  return user.account_status === 'ACTIVE' && user.role !== 'ANON'
    && (!eventMembershipPilot() || user.role === 'ADMIN' || user.verified_pilot_membership === true);
}

export function hasEventGroupAccess(user, groupMembership) {
  return groupMembership?.status === 'ACTIVE' && (!eventMembershipPilot() || isUserActiveMember(user));
}

export function isExternalEvent(event) {
  if (!event || typeof event !== 'object') return false;
  return event.is_public === true || !event.group_id;
}

export function evaluateEventTicketEntitlement({ user, event, groupMembership = null }) {
  if (!event || typeof event !== 'object') {
    throw new Error('Event object is required for entitlement evaluation');
  }

  const standardPrice = Number.isFinite(Number(event.price)) && Number(event.price) >= 0
    ? Number(event.price)
    : 0;

  const external = isExternalEvent(event);
  const activeMember = isUserActiveMember(user);
  const isRestricted = user?.account_status === 'RESTRICTED';
  const isSuspended = user?.account_status === 'SUSPENDED';

  // 1. Access Evaluation
  // Closed group event: only active members of that specific group can access/register
  if (!external) {
    const isGroupActive = hasEventGroupAccess(user, groupMembership);
    const isAdmin = user?.role === 'ADMIN';

    if (!isGroupActive && !isAdmin) {
      return {
        canAccess: false,
        accessCode: 'CLOSED_GROUP_RESTRICTED',
        accessError: 'Bu kapalı grup etkinliğine yalnızca grup üyeleri katılabilir.',
        hasMemberPrivilege: false,
        entitlementReason: 'CLOSED_GROUP_NON_MEMBER',
        standardPrice,
        memberPrice: null,
        effectivePrice: standardPrice,
        discountAmount: 0,
        isFreeForMember: false,
        ticketPaymentStatus: standardPrice > 0 ? 'PENDING' : 'FREE'
      };
    }
  }

  // 2. Member Privilege & Pricing Calculation
  // R02 & R12: For external/public events, an active member retains full privileges
  // regardless of group removal (INACTIVE in group_members) or lack of group assignment.
  if (activeMember) {
    let memberPrice = standardPrice;
    let discountAmount = 0;
    let isFreeForMember = standardPrice === 0;

    if (standardPrice > 0) {
      // Meeting and visitor events are free for active E4N members
      if (event.type === 'meeting' || event.type === 'visitor') {
        memberPrice = 0;
        discountAmount = standardPrice;
        isFreeForMember = true;
      } else {
        // Education, social, and other events have a standard 50% member discount
        discountAmount = Math.round(standardPrice * 0.5);
        memberPrice = Math.max(0, standardPrice - discountAmount);
        isFreeForMember = memberPrice === 0;
      }
    }

    const effectivePrice = memberPrice;
    const ticketPaymentStatus = effectivePrice > 0 ? 'PENDING' : 'FREE';

    return {
      canAccess: true,
      hasMemberPrivilege: true,
      entitlementReason: 'ACTIVE_MEMBERSHIP',
      standardPrice,
      memberPrice,
      effectivePrice,
      discountAmount,
      isFreeForMember,
      ticketPaymentStatus
    };
  }

  // Non-member or restricted account pricing
  const entitlementReason = isRestricted
    ? 'RESTRICTED_ACCOUNT'
    : isSuspended
      ? 'SUSPENDED_ACCOUNT'
      : (user ? 'INACTIVE_ACCOUNT' : 'ANONYMOUS');

  const ticketPaymentStatus = standardPrice > 0 ? 'PENDING' : 'FREE';

  return {
    canAccess: true,
    hasMemberPrivilege: false,
    entitlementReason,
    standardPrice,
    memberPrice: null,
    effectivePrice: standardPrice,
    discountAmount: 0,
    isFreeForMember: standardPrice === 0,
    ticketPaymentStatus
  };
}

export function matchesEventCheckoutTotal(price, firstTicketPrice, quantity, amount) {
  if (price == null || !Number.isFinite(Number(price)) || Number(price) < 0 || !Number.isInteger(quantity)) return false;
  return Math.round(Number(firstTicketPrice) * 100) + (quantity - 1) * Math.round(Number(price) * 100) === Math.round(amount * 100);
}
