import { NavLink, Outlet } from "react-router-dom";

export function Layout() {
  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <span className="brand-title">
              {/* <span className="brand-accent"> */}Muisted Headhunting Service
              {/* </span> */}
            </span>
          </div>
          <nav className="topnav">
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                `nav-item${isActive ? " active" : ""}`
              }
            >
              Guilds
            </NavLink>
            <NavLink
              to="/leaderboards"
              className={({ isActive }) =>
                `nav-item${isActive ? " active" : ""}`
              }
            >
              Leaderboards
            </NavLink>
          </nav>
        </div>
      </header>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
