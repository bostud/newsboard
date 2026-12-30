'use client';
// Усі публічні дашборди одного користувача: /authors/<authorId>
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { DashboardsRating } from '@/components/DashboardsRating';

export default function AuthorPage() {
  const { id } = useParams<{ id: string }>();
  return (
    <section>
      <div className="row between wrap">
        <h1>Дашборди користувача <span className="author-id">{id}</span></h1>
        <Link className="btn" href="/ratings">До рейтингів</Link>
      </div>
      <DashboardsRating author={id} />
    </section>
  );
}
