import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'WRMS — Warehouse Return Management System',
  description: 'Enterprise Reverse Logistics Platform for 1P, 3P, and FBB Returns',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="id" className="h-full antialiased">
      <body className="min-h-full bg-[#F8FAFC] text-slate-900 font-sans selection:bg-[#0A66C2] selection:text-white">
        {children}
      </body>
    </html>
  );
}
