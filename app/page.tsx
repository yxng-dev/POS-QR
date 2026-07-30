"use client";

import Link from "next/link";
import { ArrowRight, ChefHat, LayoutDashboard, QrCode } from "lucide-react";
import { LanguageSwitcher, useI18n } from "@/lib/i18n";

export default function Home() {
  const { locale, t } = useI18n();
  const portals = [
    { href: "/order/demo-table-01", icon: QrCode, eyebrow: t("guestArea"), title: t("orderAtTable"), copy: t("orderCopy"), cta: t("openMenu"), tone: "coral" },
    { href: "/kitchen", icon: ChefHat, eyebrow: t("kitchenArea"), title: t("kitchenScreen"), copy: t("kitchenCopy"), cta: t("openKitchen"), tone: "sage" },
    { href: "/admin", icon: LayoutDashboard, eyebrow: t("managerArea"), title: t("restaurantAdmin"), copy: t("adminCopy"), cta: t("openAdmin"), tone: "cream" },
  ];

  return (
    <main className="landing-shell">
      <nav className="landing-nav">
        <Link href="/" className="brand" aria-label="Humami Sushi Bar">HUMAMI<span>●</span></Link>
        <div className="nav-actions"><LanguageSwitcher /><Link className="ghost-btn" href="/login">{t("login")}</Link><div className="live-pill"><span /> {t("systemOnline")}</div></div>
      </nav>

      <section className="landing-hero">
        <p className="kicker">SUSHI BAR · VIỆT NAM × DEUTSCHLAND</p>
        <h1>{locale === "vi" ? <>Sushi thủ công,<br />trọn vị umami.</> : <>Handgemachtes Sushi,<br />voller Umami.</>}</h1>
        <p className="hero-copy">{locale === "vi"
          ? "Từ quầy sushi mở đến bàn ăn — Humami kết hợp nguyên liệu tươi, kỹ thuật Nhật Bản và trải nghiệm gọi món hiện đại."
          : "Von der offenen Sushi-Bar bis an Ihren Tisch – frische Zutaten, japanisches Handwerk und modernes Bestellen."}</p>
      </section>

      <section className="portal-grid" aria-label="Portale">
        {portals.map(({ href, icon: Icon, eyebrow, title, copy, cta, tone }) => (
          <Link href={href} key={href} className={`portal-card ${tone}`}>
            <div className="portal-icon"><Icon size={24} strokeWidth={1.8} /></div>
            <div><p className="portal-eyebrow">{eyebrow}</p><h2>{title}</h2><p>{copy}</p></div>
            <span className="portal-cta">{cta}<ArrowRight size={18} /></span>
          </Link>
        ))}
      </section>

      <footer className="landing-footer"><span>HUMAMI SUSHI BAR · 2026</span><span>SAIGON · JAPANISCHE HANDWERKSKUNST</span></footer>
    </main>
  );
}
