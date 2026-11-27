import { ChevronLeft, ChevronRight } from 'lucide-react';

// Gösterilecek sayfa numaraları: ilk, son ve geçerli sayfanın komşuları; aralar "…".
const pageNumbers = (page, pageCount) => {
  if (pageCount <= 7) return Array.from({ length: pageCount }, (_, i) => i + 1);
  const pages = [1];
  const from = Math.max(2, page - 1);
  const to = Math.min(pageCount - 1, page + 1);
  if (from > 2) pages.push('…');
  for (let p = from; p <= to; p++) pages.push(p);
  if (to < pageCount - 1) pages.push('…');
  pages.push(pageCount);
  return pages;
};

const navButton =
  'inline-flex h-8 min-w-[2rem] items-center justify-center rounded-lg px-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40';

// usePagination sonucunu alır; tek sayfalık listelerde hiçbir şey göstermez.
export default function Pagination({ pagination, className = '' }) {
  const { page, pageCount, total, start, pageItems, setPage } = pagination;
  if (pageCount <= 1) return null;

  return (
    <nav
      aria-label='Sayfalama'
      className={`flex flex-col items-center justify-between gap-3 border-t border-gray-100 px-4 py-3 sm:flex-row sm:px-6 ${className}`}
    >
      <p className='text-xs text-gray-500'>
        {total} kayıttan {start + 1}–{start + pageItems.length} arası
      </p>
      <div className='flex items-center gap-1'>
        <button
          type='button'
          onClick={() => setPage(page - 1)}
          disabled={page === 1}
          aria-label='Önceki sayfa'
          className={`${navButton} text-gray-600 hover:bg-gray-100`}
        >
          <ChevronLeft className='h-4 w-4' />
        </button>
        {pageNumbers(page, pageCount).map((p, i) =>
          p === '…' ? (
            <span key={`gap-${i}`} className='px-1 text-sm text-gray-400'>
              …
            </span>
          ) : (
            <button
              key={p}
              type='button'
              onClick={() => setPage(p)}
              aria-current={p === page ? 'page' : undefined}
              className={`${navButton} ${
                p === page ? 'bg-brand text-white' : 'text-gray-600 hover:bg-gray-100'
              }`}
            >
              {p}
            </button>
          )
        )}
        <button
          type='button'
          onClick={() => setPage(page + 1)}
          disabled={page === pageCount}
          aria-label='Sonraki sayfa'
          className={`${navButton} text-gray-600 hover:bg-gray-100`}
        >
          <ChevronRight className='h-4 w-4' />
        </button>
      </div>
    </nav>
  );
}
