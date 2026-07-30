import type { Metadata } from "next";
import { Be_Vietnam_Pro, Cormorant_Garamond } from "next/font/google";
import { I18nProvider } from "@/lib/i18n";
import "./globals.css";

const sans = Be_Vietnam_Pro({ variable: "--font-sans", subsets: ["vietnamese"], weight: ["400", "500", "600", "700"] });
const serif = Cormorant_Garamond({ variable: "--font-serif", subsets: ["vietnamese"], weight: ["500", "600", "700"] });

export const metadata: Metadata = {
  title: { default: "HUMAMI — Sushi Bar", template: "%s · HUMAMI" },
  description: "Trải nghiệm gọi món song ngữ Việt–Đức tại Humami Sushi Bar.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  openGraph: {
    title: "HUMAMI — Sushi Bar",
    description: "Sushi thủ công, gọi món tại bàn bằng QR.",
    images: ["/og.png"],
    locale: "vi_VN",
  },
  twitter: { card: "summary_large_image", images: ["/og.png"] },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi">
      <body className={`${sans.variable} ${serif.variable}`}><I18nProvider>{children}</I18nProvider></body>
    </html>
  );
}
