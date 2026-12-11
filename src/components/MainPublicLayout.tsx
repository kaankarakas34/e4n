import React from 'react';
import { Outlet } from 'react-router-dom';
import { PublicHeader } from './PublicHeader';
import { PublicFooter } from './PublicFooter';

export function MainPublicLayout() {
  return (
    <div className="e4n-public flex flex-col min-h-screen">
      <PublicHeader />
      <main className="flex-grow">
        <React.Suspense fallback={<div role="status" aria-label="Yükleniyor" className="min-h-screen" />}>
          <Outlet />
        </React.Suspense>
      </main>
      <PublicFooter />
    </div>
  );
}
