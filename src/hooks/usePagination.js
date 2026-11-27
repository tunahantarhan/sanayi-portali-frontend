import { useState } from 'react';
import { tenantConfig } from '../config';

// Listeyi sayfalara böler (sayfa boyu: tenantConfig.pageSize).
// resetKey (filtre, sıralama...) değişince ilk sayfaya dönülür.
export default function usePagination(items, resetKey = '') {
  const pageSize = tenantConfig.pageSize || 10;
  const [state, setState] = useState({ page: 1, key: resetKey });
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const page = Math.min(state.key === resetKey ? state.page : 1, pageCount);
  const start = (page - 1) * pageSize;

  return {
    page,
    pageCount,
    total: items.length,
    start,
    pageItems: items.slice(start, start + pageSize),
    setPage: (next) => setState({ page: next, key: resetKey }),
  };
}
