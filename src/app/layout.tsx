import type { Metadata, Viewport } from "next";
import "./globals.css";
import "./workspace-simple.css";
import "@/components/driver-workspace.css";
import "leaflet/dist/leaflet.css";
import "@/components/delivery-map.css";
import "@/components/phone-notifications.css";
import '@/components/admin-menu.css';
import '@/components/customer-site.css';

export const metadata: Metadata = {
  title: "Rustic Grill — Order online in Madinah & Makkah",
  description:
    "Order Rustic Grill in Madinah and Makkah. Choose your food, save your delivery address, and follow your order.",
  icons: { icon: "/logo.png", apple: "/app-icon-192.png" },
  appleWebApp: { capable: true, statusBarStyle: "default", title: "Rustic" },
};
export const viewport: Viewport = {
  themeColor: "#a31c20",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
