import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { RootLayout } from '@/app/layouts/RootLayout'
import { AdminPage } from '@/features/admin'
import {
  AdminRoute,
  OrgRoute,
  LoginPage,
  ProtectedRoute,
  RegistrationCompletePage,
} from '@/features/auth'
import { HomePage } from '@/features/home'
import {
  CreateOrganizationPage,
  EditOrganizationPage,
  OrganizationDashboardPage,
  OrganizationsCatalogPage,
  OrganizationViewPage,
  OrganizationRolesPage,
  ProjectAttendancesPage,
  ProjectJoinRequestsPage,
} from '@/features/organizations'
import {
  CreateProjectPage,
  EditProjectPage,
  MyApplicationsPage,
  ProjectsCatalogPage,
  ProjectViewPage,
} from '@/features/projects'
import { NotificationsPage } from '@/features/notifications'
import { SearchPage } from '@/features/search'
import { StaticPage } from '@/features/static-pages'
import { ProfilePage } from '@/features/users'
import { VolunteerCardPage } from '@/features/volunteers'
import { STATIC_PAGES } from '@/content/staticPages'

/**
 * Старий шлях кабінету /organization?organization_id=… (закладки, колишні посилання зі
 * сповіщень) веде в панель тієї самої організації: параметр зберігаємо (SCRUM-158).
 */
const OrganizationRedirect = () => {
  const { search } = useLocation()
  return <Navigate to={`/organization/dashboard${search}`} replace />
}

/** Усі маршрути застосунку в одному місці. */
export const AppRoutes = () => (
  <Routes>
    {/* Автономні сторінки без подвійних рамок і шапок */}
    <Route path="/login" element={<LoginPage />} />
    <Route
      path="/register/complete"
      element={
        <ProtectedRoute requireProfileComplete={false}>
          <RegistrationCompletePage />
        </ProtectedRoute>
      }
    />

    {/* Внутрішній сайт під спільним RootLayout */}
    <Route element={<RootLayout />}>
      <Route path="/" element={<HomePage />} />
      {/* Кабінет організації (SCRUM-131); старий шлях /organization?… веде сюди */}
      <Route
        path="/organization/dashboard"
        element={
          <OrgRoute>
            <OrganizationDashboardPage />
          </OrgRoute>
        }
      />
      {/* Заявки на проєкт (SCRUM-164); сюди ведуть і сповіщення (notifications/paths.ts) */}
      <Route
        path="/organization/roles"
        element={
          <OrgRoute>
            <OrganizationRolesPage />
          </OrgRoute>
        }
      />
      <Route
        path="/organization/projects/:id/join-requests"
        element={
          <OrgRoute>
            <ProjectJoinRequestsPage />
          </OrgRoute>
        }
      />
      {/* Підтвердження участі й години (SCRUM-162); сюди ведуть і сповіщення */}
      <Route
        path="/organization/projects/:id/attendances"
        element={
          <OrgRoute>
            <ProjectAttendancesPage />
          </OrgRoute>
        }
      />
      <Route path="/organization" element={<OrganizationRedirect />} />
      {/* Редагування організації у вигляді форми створення */}
      <Route
        path="/organization/edit"
        element={
          <ProtectedRoute>
            <EditOrganizationPage />
          </ProtectedRoute>
        }
      />
      {/* Заявка на створення організації за макетом Figma; ?draft=<id> — збережена чернетка */}
      <Route
        path="/organization/create"
        element={
          <ProtectedRoute>
            <CreateOrganizationPage />
          </ProtectedRoute>
        }
      />
      <Route path="/organizations" element={<OrganizationsCatalogPage />} />
      <Route path="/organizations/:id" element={<OrganizationViewPage />} />
      <Route path="/projects" element={<ProjectsCatalogPage />} />
      <Route path="/projects/:id" element={<ProjectViewPage />} />
      <Route path="/search" element={<SearchPage />} />
      <Route
        path="/organization/projects/create"
        element={
          <ProtectedRoute>
            <CreateProjectPage />
          </ProtectedRoute>
        }
      />
      {/* Редагування чернетки з публікацією (SCRUM-160), опублікованого проєкту й його
          скасування (SCRUM-161) */}
      <Route
        path="/organization/projects/:id/edit"
        element={
          <ProtectedRoute>
            <EditProjectPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/profile"
        element={
          <ProtectedRoute>
            <ProfilePage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/admin"
        element={
          <AdminRoute>
            <AdminPage />
          </AdminRoute>
        }
      />
      <Route
        path="/my/applications"
        element={
          <ProtectedRoute>
            <MyApplicationsPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/volunteers/:id"
        element={
          <ProtectedRoute>
            <VolunteerCardPage />
          </ProtectedRoute>
        }
      />
      <Route
        path="/notifications"
        element={
          <ProtectedRoute>
            <NotificationsPage />
          </ProtectedRoute>
        }
      />
      {/* Статичні інформаційні сторінки з футера (публічні) */}
      {STATIC_PAGES.map((page) => (
        <Route
          key={page.path}
          path={page.path}
          element={<StaticPage path={page.path} />}
        />
      ))}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Route>
  </Routes>
)
