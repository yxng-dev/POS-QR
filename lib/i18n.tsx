"use client";

import { createContext, useContext, useEffect, useMemo, useSyncExternalStore } from "react";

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
    username: "Tên đăng nhập",
    showPassword: "Hiện mật khẩu",
    hidePassword: "Ẩn mật khẩu",
    accessByRole: "Quyền truy cập được mở tự động theo vai trò tài khoản.",
    signingIn: "Đang đăng nhập…",
    invalidLogin: "Email hoặc mật khẩu chưa đúng.",
    noPermission: "Tài khoản này chưa được cấp quyền nhân viên.",
    systemOnline: "Hệ thống đang hoạt động",
    guestArea: "Dành cho khách",
    orderAtTable: "Gọi món tại bàn",
    orderCopy: "Khám phá sushi, thêm món và gửi yêu cầu trực tiếp đến sushi bar.",
    openMenu: "Mở menu bàn 01",
    managerArea: "Dành cho quản lý",
    restaurantAdmin: "Quản trị nhà hàng",
    adminCopy: "Quản lý menu, nhân sự, tablet theo bàn và tổng quan vận hành.",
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
    username: "Benutzername",
    showPassword: "Passwort anzeigen",
    hidePassword: "Passwort ausblenden",
    accessByRole: "Der Zugriff wird automatisch anhand Ihrer Kontorolle freigeschaltet.",
    signingIn: "Anmeldung läuft…",
    invalidLogin: "E-Mail oder Passwort ist nicht korrekt.",
    noPermission: "Dieses Konto hat noch keine Mitarbeiterberechtigung.",
    systemOnline: "System ist online",
    guestArea: "Für Gäste",
    orderAtTable: "Am Tisch bestellen",
    orderCopy: "Sushi entdecken, auswählen und direkt an die Sushi-Bar senden.",
    openMenu: "Menü für Tisch 01 öffnen",
    managerArea: "Für Management",
    restaurantAdmin: "Restaurant verwalten",
    adminCopy: "Menü, Team, Tisch-Tablets und Betrieb zentral verwalten.",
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
  const locale = useSyncExternalStore<Locale>(
    (notify) => {
      window.addEventListener("storage", notify);
      window.addEventListener("humami-locale-change", notify);
      return () => {
        window.removeEventListener("storage", notify);
        window.removeEventListener("humami-locale-change", notify);
      };
    },
    () => window.localStorage.getItem("humami-locale") === "de" ? "de" as Locale : "vi" as Locale,
    () => "vi" as Locale,
  );

  function setLocale(next: Locale) {
    window.localStorage.setItem("humami-locale", next);
    document.documentElement.lang = next;
    window.dispatchEvent(new Event("humami-locale-change"));
  }

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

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
