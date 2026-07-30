import type { Metadata } from "next";
import { Be_Vietnam_Pro, Cormorant_Garamond } from "next/font/google";
import "./globals.css";

const sans = Be_Vietnam_Pro({ variable: "--font-sans", subsets: ["vietnamese"], weight: ["400", "500", "600", "700"] });
const serif = Cormorant_Garamond({ variable: "--font-serif", subsets: ["vietnamese"], weight: ["500", "600", "700"] });

export const metadata: Metadata = {
  title: { default: "MỘC — QR Order", template: "%s · MỘC" },
  description: "Hệ thống gọi món bằng QR cho nhà hàng và quán cà phê.",
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  openGraph: {
    title: "MỘC — Gọi món. Thật nhẹ nhàng.",
    description: "Một trải nghiệm gọi món gọn gàng cho cả quán.",
    images: ["/og.png"],
    locale: "vi_VN",
  },
  twitter: { card: "summary_large_image", images: ["/og.png"] },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="vi">
      <body className={`${sans.variable} ${serif.variable}`}>{children}</body>
    </html>
  );
}
