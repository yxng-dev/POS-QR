"use client";

import { createContext, useContext, useMemo, useState } from "react";

export type Locale = "vi" | "de";
type Dictionary = Record<string, string>;

const dictionaries: Record<Locale, Dictionary> = {
  vi: {
    home: "Trang chủ",
    login: "Đăng nhập",
    logout: "Đăng xuất",
    backHome: "Về trang chủ",
    staffOnly: "Dành cho nhân viên",
    welcomeBack: "Chào mừng trở lại.",
    password: "Mật khẩu",
    signingIn: "Đang đăng nhập…",
    invalidLogin: "Email hoặc mật khẩu chưa đúng.",
    noPermission: "Tài khoản này chưa được cấp quyền nhân viên.",
    systemOnline: "Hệ thống đang hoạt động",
    guestArea: "Dành cho khách",
    orderAtTable: "Gọi món tại bàn",
    orderCopy: "Khám phá sushi, thêm món và gửi yêu cầu trực tiếp đến sushi bar.",
    openMenu: "Mở menu bàn 01",
    kitchenArea: "Dành cho bếp",
    kitchenScreen: "Màn hình sushi bar",
    kitchenCopy: "Nhận món mới, ưu tiên đơn và cập nhật tiến độ theo thời gian thực.",
    openKitchen: "Vào khu vực bếp",
    managerArea: "Dành cho quản lý",
    restaurantAdmin: "Quản trị nhà hàng",
    adminCopy: "Quản lý menu, nhân sự, bàn QR và tổng quan vận hành.",
    openAdmin: "Mở trang quản trị",
  },
  de: {
    home: "Startseite",
    login: "Anmelden",
    logout: "Abmelden",
    backHome: "Zur Startseite",
    staffOnly: "Für Mitarbeitende",
    welcomeBack: "Willkommen zurück.",
    password: "Passwort",
    signingIn: "Anmeldung läuft…",
    invalidLogin: "E-Mail oder Passwort ist nicht korrekt.",
    noPermission: "Dieses Konto hat noch keine Mitarbeiterberechtigung.",
    systemOnline: "System ist online",
    guestArea: "Für Gäste",
    orderAtTable: "Am Tisch bestellen",
    orderCopy: "Sushi entdecken, auswählen und direkt an die Sushi-Bar senden.",
    openMenu: "Menü für Tisch 01 öffnen",
    kitchenArea: "Für die Küche",
    kitchenScreen: "Sushi-Bar Display",
    kitchenCopy: "Neue Bestellungen empfangen, priorisieren und live aktualisieren.",
    openKitchen: "Küchenansicht öffnen",
    managerArea: "Für Management",
    restaurantAdmin: "Restaurant verwalten",
    adminCopy: "Menü, Team, QR-Tische und Betrieb zentral verwalten.",
    openAdmin: "Verwaltung öffnen",
  },
};

type I18nContextValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string) => string;
};

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(() => {
    if (typeof window === "undefined") return "vi";
    const saved = window.localStorage.getItem("humami-locale");
    return saved === "de" ? "de" : "vi";
  });

  function setLocale(next: Locale) {
    setLocaleState(next);
    window.localStorage.setItem("humami-locale", next);
    document.documentElement.lang = next;
  }

  const value = useMemo(() => ({
    locale,
    setLocale,
    t: (key: string) => dictionaries[locale][key] ?? key,
  }), [locale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const context = useContext(I18nContext);
  if (!context) throw new Error("useI18n must be used inside I18nProvider");
  return context;
}

export function LanguageSwitcher() {
  const { locale, setLocale } = useI18n();
  return (
    <div className="language-switcher" aria-label="Language / Sprache">
      <button className={locale === "vi" ? "active" : ""} onClick={() => setLocale("vi")}>VI</button>
      <button className={locale === "de" ? "active" : ""} onClick={() => setLocale("de")}>DE</button>
    </div>
  );
}
