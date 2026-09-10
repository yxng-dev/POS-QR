"use client";

import { useState } from "react";
import { Languages, LoaderCircle } from "lucide-react";
import { useI18n, type Locale } from "@/lib/i18n";
import styles from "./language-plugin.module.css";

const RELOAD_DELAY_MS = 320;

export function LanguagePlugin() {
  const { locale, setLocale } = useI18n();
  const [pendingLocale, setPendingLocale] = useState<Locale | null>(null);

  function changeLanguage(nextLocale: Locale) {
    if (pendingLocale) return;
    setPendingLocale(nextLocale);
    setLocale(nextLocale);
    window.setTimeout(() => window.location.reload(), RELOAD_DELAY_MS);
  }

  const pendingLabel = pendingLocale === "de"
    ? "Sprache wird auf Deutsch umgestellt…"
    : "Đang chuyển sang tiếng Việt…";

  return <>
    <div
      className={styles.plugin}
      role="group"
      aria-label={locale === "vi" ? "Chọn ngôn ngữ" : "Sprache wählen"}
      aria-busy={pendingLocale !== null}
    >
      <Languages className={styles.icon} size={14} aria-hidden="true" />
      <button
        type="button"
        className={styles.option}
        data-active={locale === "vi"}
        aria-pressed={locale === "vi"}
        aria-label={locale === "vi" ? "Tiếng Việt đang được chọn" : "Auf Vietnamesisch wechseln"}
        disabled={pendingLocale !== null}
        onClick={() => changeLanguage("vi")}
      >VI</button>
      <button
        type="button"
        className={styles.option}
        data-active={locale === "de"}
        aria-pressed={locale === "de"}
        aria-label={locale === "de" ? "Deutsch ist ausgewählt" : "Chuyển sang tiếng Đức"}
        disabled={pendingLocale !== null}
        onClick={() => changeLanguage("de")}
      >DE</button>
    </div>
    {pendingLocale && <div className={styles.transition} role="status" aria-live="polite">
      <div><LoaderCircle size={20} aria-hidden="true" /><span>{pendingLabel}</span></div>
    </div>}
  </>;
}
