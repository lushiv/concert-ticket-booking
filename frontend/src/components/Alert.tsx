import type { ReactNode } from 'react';
import styles from './Alert.module.css';

type Props = { tone: 'error' | 'warning' | 'success' | 'info'; children: ReactNode };

export function Alert({ tone, children }: Props) {
  // Errors interrupt screen readers; other messages are announced politely.
  return (
    <div className={`${styles.alert} ${styles[tone]}`} role={tone === 'error' ? 'alert' : 'status'}>
      {children}
    </div>
  );
}
