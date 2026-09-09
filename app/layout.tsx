import type { Metadata } from "next";
import { I18nProvider } from "@/lib/i18n";
import { WorkspaceFrame } from "@/components/workspace-frame";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "HUMAMI — Sushi Bar", template: "%s · HUMAMI" },
  description: "Trải nghiệm gọi món song ngữ Việt–Đức tại Humami Sushi Bar.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  openGraph: {
    title: "HUMAMI — Sushi Bar",
    description: "Sushi thủ công, gọi món tại bàn trên tablet.",
    images: ["/og.png"],
    locale: "vi_VN",
  },
  twitter: { card: "summary_large_image", images: ["/og.png"] },
  manifest: "/manifest.webmanifest",
  icons: { icon: "/humami-app-icon.svg", apple: "/apple-touch-icon.png" },
  appleWebApp: { capable: true, title: "HUMAMI POS", statusBarStyle: "black-translucent" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi">
      <body><I18nProvider><WorkspaceFrame>{children}</WorkspaceFrame></I18nProvider></body>
    </html>
  );
}
