import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Outlet } from 'react-router';
import { DEMO_USERS, getCurrentUser, setCurrentUser } from '../lib/current-user';
import styles from './Layout.module.css';

export function Layout() {
  const queryClient = useQueryClient();
  const [user, setUser] = useState(getCurrentUser);

  function switchUser(id: string) {
    setCurrentUser(id);
    setUser(getCurrentUser());
    // Cached data may belong to the previous user.
    queryClient.resetQueries();
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link to="/" className={styles.brand}>
            <span className={styles.logo} aria-hidden="true">
              ♪
            </span>
            Concert Tickets
          </Link>
          <div className={styles.user}>
            <span className={styles.avatar} aria-hidden="true">
              {user.name
                .split(' ')
                .map((part) => part[0])
                .join('')}
            </span>
            <label>
              <span className={styles.userLabel}>Demo user</span>
              <select value={user.id} onChange={(event) => switchUser(event.target.value)}>
                {DEMO_USERS.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.flag} {option.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      </header>
      <main className={styles.main}>
        <Outlet />
      </main>
      <footer className={styles.footer}>
        All prices in USD. Demo app: payments are simulated and users are mocked.
      </footer>
    </div>
  );
}
