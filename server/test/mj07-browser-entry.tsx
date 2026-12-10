import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { MembershipIntroRequestQueue } from '../../src/components/MembershipIntroRequestQueue';
import { MembershipJourneyTracker } from '../../src/components/MembershipJourneyTracker';
import { MembershipApprovals } from '../../src/components/MembershipApprovals';
import { MembershipIntroPanel } from '../../src/components/MembershipIntroTasks';
import { OrientationReviewPanel } from '../../src/components/OrientationReview';
import { MembershipOrientationCard } from '../../src/components/MembershipOrientationCard';
import { Dashboard } from '../../src/pages/Dashboard';
import { MembershipPage } from '../../src/pages/Membership';
import { MembershipRecords } from '../../src/pages/MembershipRecords';
import '../../src/index.css';

const params = new URLSearchParams(location.search);
const groupId = params.get('journey');
const approvalsGroup = params.get('approvals');
const reviewId = params.get('review');
const profileId = params.get('profile');
const view = groupId ? <MembershipJourneyTracker groupId={groupId} />
  : approvalsGroup ? <MembershipApprovals groupId={approvalsGroup} visitId={params.get('visit') ?? undefined} />
  : reviewId ? <OrientationReviewPanel id={reviewId} />
  : profileId ? <MembershipOrientationCard userId={profileId} view="profile" />
  : params.has('accountDirectory') ? <MembershipRecords admin />
  : params.has('introTasks') ? <MembershipIntroPanel />
  : params.has('candidate') ? <Dashboard />
    : params.has('visit') ? <MembershipPage /> : <MembershipIntroRequestQueue />;
createRoot(document.getElementById('root')!).render(
  <React.StrictMode><BrowserRouter>{view}</BrowserRouter></React.StrictMode>,
);
