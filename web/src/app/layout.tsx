import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Selka — K-pop Browser TCG",
  description:
    "Collectionne des photocards K-pop par comeback, décore tes binders 3×3 et échange avec la communauté.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fr">
      <body className="antialiased selection:bg-pink-500/30 selection:text-pink-100">
        {children}
      </body>
    </html>
  );
}
