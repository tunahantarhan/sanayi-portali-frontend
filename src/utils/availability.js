// Gerçek veriyle çalışan sürümde servisi bağlanmamış sayfalar menüden ve aramadan kalkar.
// Kural config.menu içindeki `requires` alanından okunur (bkz. src/config.js).

import { matchPath } from 'react-router-dom';
import { tenantConfig } from '../config';
import { isUnavailable } from '../services/http';

const isItemAvailable = (item) => !item.requires || item.requires.some((e) => !isUnavailable(e));

export const visibleMenu = tenantConfig.menu.filter(isItemAvailable);

// Adres, gizlenmiş bir menü sayfasına mı ait? (ör. /panel/kavaleto doğrudan açıldığında)
export const isPathHidden = (pathname) =>
  tenantConfig.menu.some(
    (item) =>
      item.to && !isItemAvailable(item) && matchPath({ path: item.to, end: false }, pathname)
  );
