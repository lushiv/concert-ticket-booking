import type { TierCode } from '../api/types';
import { formatMoney } from '../lib/format';
import { TIER_NAMES } from '../lib/tiers';
import styles from './OrderSummary.module.css';

type Line = { tier: TierCode; quantity: number; unitPriceCents: number; seats?: string[] };

export function OrderSummary({ lines, totalLabel = 'Total' }: { lines: Line[]; totalLabel?: string }) {
  const totalCents = lines.reduce((sum, line) => sum + line.quantity * line.unitPriceCents, 0);

  return (
    <dl className={styles.summary}>
      {lines.map((line) => (
        <div key={line.tier} className={styles.row}>
          <dt>
            {line.quantity} × {TIER_NAMES[line.tier]}
            {line.seats && <span className={styles.seats}>{line.seats.join(', ')}</span>}
          </dt>
          <dd>{formatMoney(line.quantity * line.unitPriceCents)}</dd>
        </div>
      ))}
      <div className={`${styles.row} ${styles.total}`}>
        <dt>{totalLabel}</dt>
        <dd>{formatMoney(totalCents)}</dd>
      </div>
    </dl>
  );
}
