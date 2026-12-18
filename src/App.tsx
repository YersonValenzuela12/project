import { useState, useEffect } from 'react';
import type { Role } from '@/data/mockData';
import { Shell } from '@/components/Shell';
import { Login } from '@/pages/Login';
import { ResetPassword } from '@/pages/ResetPassword';
import { useAuth } from '@/lib/auth';
import { AdminDashboard } from '@/pages/admin/AdminDashboard';
import { UsersPage } from '@/pages/admin/UsersPage';
import { PermissionsPage } from '@/pages/admin/PermissionsPage';
import { ReportsPage } from '@/pages/admin/ReportsPage';
import { AuditPage, SettingsPage } from '@/pages/admin/AuditSettings';
import { SupervisorDashboard } from '@/pages/supervisor/SupervisorDashboard';
import { CalendarPage } from '@/pages/supervisor/CalendarPage';
import { TechnicianDashboard } from '@/pages/technician/TechnicianDashboard';
import { HistoryPage } from '@/pages/technician/FormsHistory';
import { FormsPage } from '@/pages/technician/FormsPage';
import { AdminFormsPage } from '@/pages/admin/AdminFormsPage';
import { WorkspacePage } from '@/pages/common/WorkspacePage';
import { WorkOrdersPage } from '@/pages/WorkOrdersPage';
import { WorkOrderDetail } from '@/pages/WorkOrderDetail';
import { TechniciansPage } from '@/pages/common/TechniciansPage';
import { DocumentsPage, ProfilePage } from '@/pages/common/CommonPages';
import { NotificationsPage, HelpPage } from '@/pages/common/NotificationsHelp';
import { FullPageLoader } from '@/components/ui';
import { CoordinadorDashboard } from '@/pages/coordinadorDeOperaciones/CoordinadorDashboard';
import { AttendancePage, AdminAttendancePage } from '@/pages/common/AttendancePage';
import { PersonnelLocationPage } from '@/pages/admin/PersonnelLocationPage';
import { recordUserLocation } from '@/lib/locationTracking';
import { logActivity } from '@/lib/activityLog';
import { startOtTrackingLoop } from '@/lib/otTracking';
import { TrainingPage } from '@/pages/technician/TrainingPage';
import { TrainingAdminPage } from '@/pages/admin/TrainingAdminPage';
import { BudgetsPlaceholder } from '@/pages/common/BudgetsPlaceholder';
import { CustomerServicePage } from '@/pages/coordinadorDeOperaciones/CustomerServicePage';

const BREADCRUMB_ROLE_LABEL: Record<Role, string> = {
  admin: 'Administrator',
  supervisor: 'Supervisor',
  coordinador: 'Coordinador',
  technician: 'Tecnico',
};

function App() {
  const { session, profile, loading, signOut } = useAuth();
  const [page, setPage] = useState('dashboard');
  const [globalQuery, setGlobalQuery] = useState('');

  useEffect(() => {
    setPage('dashboard');
    if (session?.user?.id) {
      recordUserLocation(session.user.id, 'LOGIN');
    }
  }, [session?.user?.id]);

  useEffect(() => {
    if (!profile || profile.role === 'admin') return;
    const stop = startOtTrackingLoop(profile.id);
    return stop;
  }, [profile?.id]);

  useEffect(() => {
    if (session?.user?.id && profile) {
      logActivity({ actorName: profile.full_name, action: 'LOGIN', target: 'user', detail: 'Inicio de sesión' });
    }
  }, [session?.user?.id, profile?.id]);

  // Clear the top search bar whenever the visible screen changes, so a
  // leftover query from one page doesn't silently filter a different one.
  useEffect(() => {
    setGlobalQuery('');
  }, [page]);

  // Intercept the password-recovery link BEFORE any session/login logic.
  // Supabase creates a temporary session when the user lands here from the
  // reset email, and we don't want that to fall through to the dashboard.
  if (window.location.pathname === '/reset-password') {
    return <ResetPassword />;
  }

  if (loading) return <FullPageLoader label="Loading your workspace…" />;

  if (!session || !profile) {
    return <Login onLogin={() => {}} />;
  }

  const role: Role = profile.role;

  const goPage = (p: string) => {
    setPage(p);
  };

  const renderPage = () => {
    switch (page) {
      case 'dashboard':
        if (role === 'admin') return <AdminDashboard setPage={goPage} onAction={() => goPage('workorders')} />;
        if (role === 'supervisor') return <SupervisorDashboard onSelect={() => setPage('workorders')} setPage={goPage} />;
        if (role === 'coordinador') return <CoordinadorDashboard setPage={goPage} onAction={() => goPage('workorders')} />;
        return <TechnicianDashboard onSelect={() => setPage('workorders')} setPage={goPage} />;
      case 'today':
        return <WorkOrdersPage title="Ordenes de Trabajo" breadcrumbs={['Home', 'Tecnico', "Ordenes de trabajo"]} onSelect={() => setPage('workorders')} showAssign={false} externalQuery={globalQuery} />;
      case 'users':
        return <UsersPage externalQuery={globalQuery} />;
      case 'permissions':
        return <PermissionsPage />;
      case 'supervisors':
        return <TechniciansPage adminView={role === 'admin'} roleFilter="supervisor" role={role} externalQuery={globalQuery} />;
      case 'technicians':
        return <TechniciansPage adminView={role === 'admin'} roleFilter="technician" role={role} externalQuery={globalQuery} />;
      case 'workorders':
        return <WorkOrdersPage breadcrumbs={['Home', BREADCRUMB_ROLE_LABEL[role], 'Work Orders']} onSelect={() => {}} role={role} externalQuery={globalQuery} />;
      case 'calendar':
        return <CalendarPage onSelect={() => setPage('workorders')} role={role} />;
      case 'documents':
        return <DocumentsPage externalQuery={globalQuery} />;
      case 'reports':
        return <ReportsPage />;
      case 'audit':
        return <AuditPage />;
      case 'settings':
        return <SettingsPage />;
      case 'training':
        return <TrainingPage />;
      case 'training_admin':
        return <TrainingAdminPage />;  
      case 'customer_service':
        return <CustomerServicePage externalQuery={globalQuery} />;
      case 'budgets':
        return <BudgetsPlaceholder />;
      case 'forms':
        return <FormsPage />;
        case 'workspace':
        return <WorkspacePage />;
      case 'form_requests':
        return <AdminFormsPage readOnly={role !== 'admin'} />;
      case 'history':
        return <HistoryPage externalQuery={globalQuery}/>;
      case 'profile':
        return <ProfilePage />;
      case 'notifications':
        return <NotificationsPage />;
      case 'attendance':
        return role === 'admin' ? <AdminAttendancePage /> : <AttendancePage />;
      case 'personnel_location':
        return <PersonnelLocationPage />;
        case 'help':
        return <HelpPage />;
      default:
        return <AdminDashboard setPage={goPage} onAction={() => goPage('workorders')} />;
    }
  };

  return (
    <Shell
      role={role}
      page={page}
      setPage={goPage}
      onLogout={() => { void signOut(); }}
      searchQuery={globalQuery}
      onSearchChange={setGlobalQuery}
    >
      {renderPage()}
    </Shell>
  );
}

export default App;
