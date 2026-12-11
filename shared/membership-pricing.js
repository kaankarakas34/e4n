// Resmi E4N üyelik fiyatları. Aylık 6.000 TL + KDV; 8 aylık pakette %15, 12 aylıkta %25 indirim
// (KDV hariç aylık fiyattan). Küsurlu sonuç tam liraya yukarı yuvarlanır, KDV (%20) sonra eklenir.
const MONTHLY_NET = 6000;
const net = (months, discountPercent) => Math.ceil(MONTHLY_NET * (100 - discountPercent) / 100) * months;
const gross = amount => Math.ceil(amount * 120 / 100);

export const membershipNetPrices = Object.freeze({
  '4_MONTHS': net(4, 0),
  '8_MONTHS': net(8, 15),
  '12_MONTHS': net(12, 25),
  // Geriye dönük uyumluluk (Eski testler ve geçmiş kayıtlar için)
  '1_MONTH': 4000,
  '6_MONTHS': 18000,
});

export const membershipPrices = Object.freeze({
  '4_MONTHS': gross(membershipNetPrices['4_MONTHS']),
  '8_MONTHS': gross(membershipNetPrices['8_MONTHS']),
  '12_MONTHS': gross(membershipNetPrices['12_MONTHS']),
  // Geriye dönük uyumluluk (Eski testler ve geçmiş kayıtlar için)
  '1_MONTH': 4800,
  '6_MONTHS': 21600,
});

export const ACTIVE_MEMBERSHIP_PLANS = Object.freeze(['4_MONTHS', '8_MONTHS', '12_MONTHS']);

export const VAT_RATE = 0.20;
