import { TechBlogThumbnail } from '@/components/TechBlogThumbnail';
import { formatElapsed, type TechBlogArticle } from '@/lib/techBlogFeed';
import { ExternalLink } from 'lucide-react';

interface TechBlogCardProps {
  article: TechBlogArticle;
  now: number;
}

export function TechBlogCard({ article, now }: TechBlogCardProps) {
  return (
    <a
      href={article.url}
      target="_blank"
      rel="noopener noreferrer"
      className="group block min-w-0"
    >
      <div className="relative aspect-[1.91/1] overflow-hidden bg-brand-blue-wash">
        {/* 画像がない・読み込めないときは、下に敷いたブログ名が見える */}
        <span
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center p-3 text-center text-xs font-bold text-ink-muted"
        >
          <span className="line-clamp-2">{article.blogTitle}</span>
        </span>
        {article.imageUrl && <TechBlogThumbnail src={article.imageUrl} />}
      </div>
      <h3 className="mt-2 line-clamp-3 text-sm font-bold leading-snug text-ink [overflow-wrap:anywhere] group-hover:text-brand-blue group-hover:underline">
        {article.title}
        <span className="sr-only">（新しいタブで開く）</span>
      </h3>
      <p className="mt-1 flex items-center gap-1 text-xs text-ink-muted">
        <span className="truncate">{article.blogTitle}</span>
        <ExternalLink className="size-3 shrink-0" aria-hidden="true" />
      </p>
      <p className="text-xs text-ink-muted">
        <time dateTime={article.publishedAt}>{formatElapsed(article.publishedAt, now)}</time>
      </p>
    </a>
  );
}
