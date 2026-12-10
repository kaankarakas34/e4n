export const membershipIntroRoleLabels = {
  COORDINATOR: 'Birebir Koordinatörü',
  PRESIDENT: 'Grup Başkanı',
  ADMIN: 'Admin',
} as const;

export type MembershipIntroRole = keyof typeof membershipIntroRoleLabels;
