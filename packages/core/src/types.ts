export type Lang = 'uk' | 'en' | 'ru' | string;

export interface Provider {
  id: string;
  name: string;
  /** Адреса RSS / Atom / RDF стрічки */
  url: string;
  site: string;
  lang: Lang;
  country: string;
  kind: 'rss';
}

export interface Post {
  id: string;
  providerId: string;
  title: string;
  summary: string;
  url: string;
  publishedAt: string; // ISO
  ingestedAt: string; // ISO
  lang: Lang;
  categories: string[];
  locations: string[];
}

export type ReactionType = 'repeat' | 'retell' | 'distortion' | 'refute' | 'reaction' | 'similar';

export interface RelatedPost {
  post: Post;
  score: number;
  delayMinutes: number;
  reaction: ReactionType;
}

export interface Place {
  id: string;
  name: string;
  lat: number;
  lon: number;
  keys: string[];
  exact?: boolean;
}

export interface Dashboard {
  id: string;
  name: string;
  providers: string[];
  isPublic: boolean;
  isPreset: boolean;
  forkedFrom: string | null;
  createdAt: string;
  mine?: boolean;
}
