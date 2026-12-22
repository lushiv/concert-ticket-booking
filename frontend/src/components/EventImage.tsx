import styles from './EventImage.module.css';

/** Event photo, or a plain placeholder when the event has none. Decorative: the name is shown as text. */
export function EventImage({ src, className = '' }: { src: string | null; className?: string }) {
  return src ? (
    <img src={src} alt="" loading="lazy" className={`${styles.image} ${className}`} />
  ) : (
    <div className={`${styles.image} ${styles.placeholder} ${className}`} />
  );
}
