import { Navigate, Route, Routes } from 'react-router-dom';
import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { navigationItems, moduleDescriptions } from '@/components/layout/navigation';
import { DashboardPage } from '@/pages/DashboardPage';
import { ModulePage } from '@/pages/ModulePage';
import { NotFoundPage } from '@/pages/NotFoundPage';
import { WorkspacesPage } from '@/pages/WorkspacesPage';
import { WorkspaceDetailPage } from '@/pages/WorkspaceDetailPage';
import { TeamMembersPage } from '@/pages/TeamMembersPage';
import { InvitationAcceptancePage } from '@/pages/InvitationAcceptancePage';
import { AuthLayout } from '@/components/auth/AuthLayout';
import { LoginPage } from '@/pages/auth/LoginPage';
import { RegisterPage } from '@/pages/auth/RegisterPage';
import { VerifyEmailPage } from '@/pages/auth/VerifyEmailPage';
import { ProtectedRoute, PublicOnlyRoute } from '@/routes/AuthRouteGuards';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="/invitations/accept" element={<InvitationAcceptancePage />} />
      <Route element={<PublicOnlyRoute />}>
        <Route element={<AuthLayout />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
        </Route>
      </Route>
      <Route element={<ProtectedRoute />}>
        <Route element={<DashboardLayout />}>
          <Route path="/dashboard" element={<DashboardPage />} />
          <Route path="/workspaces" element={<WorkspacesPage />} />
          <Route path="/workspaces/:workspaceId" element={<WorkspaceDetailPage />} />
          <Route path="/team" element={<TeamMembersPage />} />
          {navigationItems
            .filter(
              (item) =>
                item.to !== '/dashboard' && item.to !== '/workspaces' && item.to !== '/team',
            )
            .map((item) => (
              <Route
                key={item.to}
                path={item.to}
                element={
                  <ModulePage
                    title={item.label}
                    description={moduleDescriptions[item.to] ?? 'A shared space for your team.'}
                    icon={item.icon}
                  />
                }
              />
            ))}
        </Route>
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
