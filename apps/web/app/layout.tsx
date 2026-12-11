import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { DataProvider } from '@/lib/data';
import { NavLinks } from '@/components/NavLinks';
import { SwRegister } from '@/components/SwRegister';
import './globals.css';

export const metadata: Metadata = {
  title: 'Новинні дашборди',
  description: 'Живий потік новин з обраних джерел і спорідненість публікацій',
  icons: { icon: '/icons/icon.svg', apple: '/icons/icon-192.png' },
  appleWebApp: { capable: true, title: 'Дашборди', statusBarStyle: 'default' },
};

export const viewport: Viewport = { themeColor: '#1f3a5f', width: 'device-width', initialScale: 1, viewportFit: 'cover' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="uk">
      <body>
        <DataProvider>
          <header className="top">
            <Link className="brand" href="/">📰 Новинні дашборди</Link>
            <NavLinks />
          </header>
          <main>{children}</main>
        </DataProvider>
        <SwRegister />
      </body>
    </html>
  );
}
