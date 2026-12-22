import styles from './QuantityStepper.module.css';

type Props = { label: string; value: number; max: number; onChange: (value: number) => void };

export function QuantityStepper({ label, value, max, onChange }: Props) {
  return (
    <div className={styles.stepper} role="group" aria-label={`${label} quantity`}>
      <button
        type="button"
        aria-label={`Remove one ${label} ticket`}
        disabled={value <= 0}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <output aria-live="polite">{value}</output>
      <button
        type="button"
        aria-label={`Add one ${label} ticket`}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </div>
  );
}
