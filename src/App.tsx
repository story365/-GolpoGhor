import React from 'react';
import { AppProvider, useApp } from './contexts/AppContext';
import { Header } from './components/layout/Header';
import { MobileNav } from './components/layout/MobileNav';
import { Footer } from './components/layout/Footer';
import { HomeView } from './components/views/HomeView';
import { DiscoverView } from './components/views/DiscoverView';
import { ReaderView } from './components/views/ReaderView';
import { SeriesView } from './components/views/SeriesView';
import { AuthorProfileView } from './components/views/AuthorProfileView';
import { LibraryView } from './components/views/LibraryView';
import { CommunityView } from './components/views/CommunityView';
import { WriterStudioView } from './components/views/WriterStudioView';
import { MembershipView } from './components/views/MembershipView';
import { NotificationsView } from './components/views/NotificationsView';
import { AdminPanelView } from './components/views/AdminPanelView';
import { AuthModal } from './components/modals/AuthModal';
import { StaffAuthModal } from './components/modals/StaffAuthModal';
import { DonateModal, ProfileModal, ReportModal, SupportModal } from './components/modals/UserModals';
import { ToastContainer } from './components/ui/Toast';
import { ConfirmDialog } from './components/ui/Modal';
import { isStaffRole } from './utils/storyUtils';

const AppShell: React.FC = () => {
  const { view, settings, profile, confirmState } = useApp();

  const maintenanceBlocked = settings.maintenanceMode && !isStaffRole(profile?.role);

  const renderView = () => {
    if (maintenanceBlocked) {
      return (
        <section className="max-w-xl mx-auto my-16 rounded-3xl border border-[var(--gg-line)] bg-[var(--gg-surface)] p-10 text-center space-y-3">
          <p className="text-xs font-semibold text-[var(--gg-gold)]">Maintenance Mode</p>
          <h1 className="font-literary text-2xl font-bold">গল্পঘর সাময়িকভাবে মেইনটেন্যান্সে আছে</h1>
          <p className="text-sm text-[var(--gg-muted)]">
            অ্যাপের উন্নয়ন ও রক্ষণাবেক্ষণের কাজ চলছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।
          </p>
        </section>
      );
    }

    switch (view) {
      case 'discover':
        return <DiscoverView />;
      case 'reader':
        return <ReaderView />;
      case 'series':
        return <SeriesView />;
      case 'author':
        return <AuthorProfileView />;
      case 'library':
        return <LibraryView />;
      case 'community':
        return <CommunityView />;
      case 'studio':
        return <WriterStudioView />;
      case 'membership':
        return <MembershipView />;
      case 'notifications':
        return <NotificationsView />;
      case 'admin':
        return <AdminPanelView />;
      case 'home':
      default:
        return <HomeView />;
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--gg-paper)] text-[var(--gg-ink)]">
      <Header />
      <main className="flex-1 w-full max-w-7xl mx-auto px-4 md:px-6 pt-6 md:pt-8">
        {renderView()}
      </main>
      <Footer />
      <MobileNav />

      {/* Global Modals & Feedback */}
      <AuthModal />
      <StaffAuthModal />
      <ProfileModal />
      <SupportModal />
      <ReportModal />
      <DonateModal />
      {confirmState && (
        <ConfirmDialog
          title={confirmState.title}
          message={confirmState.message}
          confirmText={confirmState.confirmText}
          cancelText={confirmState.cancelText}
          destructive={confirmState.destructive}
          inputLabel={confirmState.inputLabel}
          inputPlaceholder={confirmState.inputPlaceholder}
          onResolve={confirmState.resolve}
        />
      )}
      <ToastContainer />
    </div>
  );
};

export default function App() {
  return (
    <AppProvider>
      <AppShell />
    </AppProvider>
  );
}
