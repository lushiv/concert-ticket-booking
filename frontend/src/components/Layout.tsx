import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Outlet } from 'react-router';
import { MOCK_USERS, getCurrentUser, setCurrentUser } from '../lib/current-user';
import styles from './Layout.module.css';

export function Layout() {
  const queryClient = useQueryClient();
  const [user, setUser] = useState(getCurrentUser);

  function switchUser(nextUser: string) {
    setCurrentUser(nextUser);
    setUser(nextUser);
    // Cached data may belong to the previous user.
    queryClient.resetQueries();
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link to="/" className={styles.brand}>
            Concert Tickets
          </Link>
          <label className={styles.user}>
            <span>Booking as</span>
            <select value={user} onChange={(event) => switchUser(event.target.value)}>
              {MOCK_USERS.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </header>
      <main className={styles.main}>
        <Outlet />
      </main>
      <footer className={styles.footer}>All prices in USD.</footer>
    </div>
  );
}
