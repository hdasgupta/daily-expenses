/**
 * @file frontend/src/hooks/usePagination.js
 * @description Custom React hook for Use Pagination.
 * @exports usePagination
 */

import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
import { ALL_ITEMS_PAGE_SIZE, usePaginationEnabled } from "./usePaginationPreference";

const defaultState = { pageSize: 10, search: "", sortColumn: null, sortDirection: "asc" };

function readLocalPagination(module) {
  try {
    const raw = localStorage.getItem(`pagination_prefs:${module}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function writeLocalPagination(module, state) {
  try {
    localStorage.setItem(`pagination_prefs:${module}`, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function usePagination(module, defaultSort = null, defaultDirection = "asc") {
  const [state, setState] = useState(() => {
    const cached = readLocalPagination(module);
    if (cached) {
      return {
        pageSize: [5, 10, 20, 50, 100].includes(Number(cached.pageSize))
          ? Number(cached.pageSize)
          : 10,
        search: typeof cached.search === "string" ? cached.search : "",
        sortColumn: cached.sortColumn !== undefined ? cached.sortColumn : defaultSort,
        sortDirection:
          cached.sortDirection === "asc" || cached.sortDirection === "desc"
            ? cached.sortDirection
            : defaultDirection,
      };
    }
    return {
      ...defaultState,
      sortColumn: defaultSort,
      sortDirection: defaultDirection,
    };
  });
  const [ready, setReady] = useState(false);
  const paginationEnabled = usePaginationEnabled();

  useEffect(() => {
    let active = true;
    api(`/pagination/${encodeURIComponent(module)}`, {
      silent: true,
    })
      .then((saved) => {
        if (!active || !saved) return;
        const cached = readLocalPagination(module);
        const next = {
          pageSize: [5, 10, 20, 50, 100].includes(Number(saved.page_size))
            ? Number(saved.page_size)
            : cached?.pageSize || 20,
          search: saved.search_text || "",
          sortColumn:
            saved.sort_column !== undefined && saved.sort_column !== null
              ? saved.sort_column
              : cached?.sortColumn !== undefined
                ? cached.sortColumn
                : defaultSort,
          sortDirection: saved.sort_column
            ? saved.sort_direction || defaultDirection
            : cached?.sortDirection || defaultDirection,
        };
        setState(next);
        writeLocalPagination(module, next);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, [module, defaultSort, defaultDirection]);

  const setPageSize = useCallback(
    (pageSize) => {
      setState((current) => {
        const next = { ...current, pageSize: Number(pageSize) };
        writeLocalPagination(module, next);
        return next;
      });
    },
    [module],
  );
  const setSearch = useCallback(
    (search) => {
      setState((current) => {
        const next = { ...current, search };
        writeLocalPagination(module, next);
        return next;
      });
    },
    [module],
  );
  const setSort = useCallback(
    (column, direction) => {
      setState((current) => {
        const next = {
          ...current,
          sortColumn: column,
          sortDirection:
            direction === "asc" || direction === "desc"
              ? direction
              : current.sortColumn === column && current.sortDirection === "asc"
                ? "desc"
                : "asc",
        };
        writeLocalPagination(module, next);
        return next;
      });
    },
    [module],
  );

  useEffect(() => {
    if (!ready) return undefined;
    writeLocalPagination(module, state);
    const timer = setTimeout(() => {
      api(`/pagination/${encodeURIComponent(module)}`, {
        method: "PUT",
        body: JSON.stringify(state),
        loadingMessage: "Saving pagination setting…",
        silent: true,
      }).catch(() => {});
    }, 500);
    return () => clearTimeout(timer);
  }, [module, ready, state]);

  const effectivePageSize = paginationEnabled ? state.pageSize : ALL_ITEMS_PAGE_SIZE;
  return { ...state, pageSize: effectivePageSize, savedPageSize: state.pageSize, paginationEnabled, setPageSize, setSearch, setSort, ready };
}
