import { NavLink, Outlet } from 'react-router'
import { useAuth } from '../auth-context'
import { roleLabel } from '../format'

const NAV: { to: string; label: string; end?: boolean }[] = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/locations', label: 'Locations' },
  { to: '/employees', label: 'Employees' },
  { to: '/exemptions', label: 'Exemptions' },
  { to: '/attendance', label: 'Attendance' },
  { to: '/reports', label: 'Reports' },
  { to: '/users', label: 'Admin users' },
  { to: '/audit', label: 'Audit log' },
]

export function Layout() {
  const { user, signOut } = useAuth()
  return (
    <div className="shell">
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-logo" src={`${import.meta.env.BASE_URL}aria-logo-white.png`} alt="Aria Holding" />
          <span className="brand-name">
            Aria Time
            <small>HR portal</small>
          </span>
        </div>
        <nav aria-label="Main">
          <ul>
            {NAV.map((item) => (
              <li key={item.to}>
                <NavLink to={item.to} end={item.end}>
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="user-box">
          {user && (
            <div className="user-name">
              {user.name}
              <small>
                {user.email} · {roleLabel(user.role)}
              </small>
            </div>
          )}
          <button type="button" className="btn btn-secondary btn-small" onClick={signOut}>
            Sign out
          </button>
        </div>
      </aside>
      <main id="main" className="content" tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  )
}
