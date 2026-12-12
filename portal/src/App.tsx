import { BrowserRouter, Link, Route, Routes } from 'react-router'
import { AuthProvider } from './AuthProvider'
import { Layout } from './components/Layout'
import { RequireAuth } from './components/RequireAuth'
import { PageHeader } from './components/ui'
import { AttendancePage } from './pages/AttendancePage'
import { AuditPage } from './pages/AuditPage'
import { DashboardPage } from './pages/DashboardPage'
import { EmployeeEditPage } from './pages/EmployeeEditPage'
import { EmployeesPage } from './pages/EmployeesPage'
import { ExemptionsPage } from './pages/ExemptionsPage'
import { LocationEditPage } from './pages/LocationEditPage'
import { LocationsPage } from './pages/LocationsPage'
import { LoginPage } from './pages/LoginPage'
import { ReportsPage } from './pages/ReportsPage'
import { UsersPage } from './pages/UsersPage'

// Vite's base is '/portal/'; the router works under the same prefix.
const BASENAME = import.meta.env.BASE_URL.replace(/\/$/, '')

function NotFound() {
  return (
    <>
      <PageHeader title="Page not found" />
      <p>
        <Link to="/">Go to the dashboard</Link>
      </p>
    </>
  )
}

export default function App() {
  return (
    <BrowserRouter basename={BASENAME}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            element={
              <RequireAuth>
                <Layout />
              </RequireAuth>
            }
          >
            <Route index element={<DashboardPage />} />
            <Route path="locations" element={<LocationsPage />} />
            <Route path="locations/new" element={<LocationEditPage />} />
            <Route path="locations/:id" element={<LocationEditPage />} />
            <Route path="employees" element={<EmployeesPage />} />
            <Route path="employees/new" element={<EmployeeEditPage />} />
            <Route path="employees/:id" element={<EmployeeEditPage />} />
            <Route path="exemptions" element={<ExemptionsPage />} />
            <Route path="attendance" element={<AttendancePage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="users" element={<UsersPage />} />
            <Route path="audit" element={<AuditPage />} />
            <Route path="*" element={<NotFound />} />
          </Route>
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  )
}
