import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "HUMAMI POS",
    short_name: "HUMAMI",
    description: "Quản lý bàn, gọi món và nhận yêu cầu thanh toán.",
    start_url: "/tables",
    scope: "/",
    display: "standalone",
    background_color: "#f7f4ef",
    theme_color: "#1c1917",
    icons: [
      { src: "/humami-app-icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/humami-app-icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/humami-app-icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
