"use client";

import { useEffect, useRef, type ReactNode } from "react";
import styles from "./guest-menu.module.css";

/** Native modal semantics keep keyboard focus and screen readers inside the panel. */
export function GuestDialog({ children, titleId, onClose, compact = false }: {
  children: ReactNode; titleId: string; onClose: () => void; compact?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const previousOverflow = document.body.style.overflow;
    dialog?.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      dialog?.close();
      document.body.style.overflow = previousOverflow;
    };
  }, []);
  return <dialog ref={ref} className={`${styles.dialog} ${compact ? styles.compact : ""}`}
    aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onClose(); }}
    onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={styles.dialogInner}>{children}</div>
  </dialog>;
}
