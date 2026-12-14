import { cn } from "@/lib/utils";
import styles from "./hero-backdrop.module.css";

type HeroBackdropProps = {
  className?: string;
  fieldClassName?: string;
  children: React.ReactNode;
};

export function HeroBackdrop({
  className,
  fieldClassName,
  children,
}: HeroBackdropProps) {
  return (
    <div
      className={cn(
        styles.backdrop,
        "relative overflow-x-clip bg-[var(--bd-green-darker)] text-[var(--text-on-dark)]",
        className,
      )}
    >
      <div
        aria-hidden="true"
        className={cn(styles.ambientGlow, "pointer-events-none absolute inset-0")}
      />
      <div
        aria-hidden="true"
        className="pitch-grid pointer-events-none absolute inset-0 opacity-35"
      />
      <div
        aria-hidden="true"
        className={cn(styles.fieldStage, fieldClassName)}
      >
        <span className={`${styles.fieldRing} ${styles.outerRing}`} />
        <span className={styles.fieldDashRing} />
        <span className={`${styles.fieldRing} ${styles.innerRing}`} />
        <span className={styles.pitch}>
          <span className={styles.pitchLengthLine} />
          <span className={styles.pitchCreaseTop} />
          <span className={styles.pitchCreaseBottom} />
          <span className={styles.pitchCenterDot} />
        </span>
      </div>

      <div className="relative z-10">{children}</div>
    </div>
  );
}
