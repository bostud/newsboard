'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

export function NavLinks() {
  const path = usePathname();
  const link = (href: string, label: string, active: boolean) => <Link href={href} className={active ? 'active' : ''}>{label}</Link>;
  return (
    <nav>
      {link('/', 'Портал', path === '/' || path.startsWith('/dashboards'))}
      {link('/providers', 'Провайдери', path.startsWith('/providers'))}
      {link('/ratings', 'Рейтинги', path.startsWith('/ratings') || path.startsWith('/authors'))}
    </nav>
  );
}
