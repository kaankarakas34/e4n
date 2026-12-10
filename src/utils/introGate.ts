import type { MembershipOfferState } from '../api/api';

/** Aday henüz tanışma aşamasında: yönetim ziyaret hakkı açmadı ve teklif ya da ödeme kaydı yok. */
export const introPending = (state: Extract<MembershipOfferState, { mode: 'offer' }>) =>
  !state.visitRight && !state.offer && !state.offerClosed && !state.pendingPayment && !state.blockedPayment;
