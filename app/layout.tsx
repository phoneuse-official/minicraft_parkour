import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Brainrot Video Generator",
  description: "Turn dialogue scripts into vertical short-form videos.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="antialiased">{children}</body>
    </html>
  );
}
