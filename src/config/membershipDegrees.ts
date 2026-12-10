export const membershipDegrees = [
  { id: 'I', name: 'Member', label: 'Üye', points: null, months: null },
  { id: 'II', name: 'Contributor', label: 'Katkı Sağlayan Üye', points: 100, months: 4 },
  { id: 'III', name: 'Super Connector (SC)', label: 'Güçlü Bağlantı Kurucu', points: 250, months: 8 },
  { id: 'IV', name: 'Network Fellow (NF)', label: 'Yetkin Networking Uzmanı', points: 500, months: 16 },
  { id: 'V', name: 'Grand Fellow (GF)', label: 'En Üst Liyakat Derecesi', points: 1000, months: 24 },
] as const;

export type MembershipDegreeId = typeof membershipDegrees[number]['id'];
