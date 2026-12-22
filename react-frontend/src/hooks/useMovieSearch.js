import { useEffect, useRef, useState } from "react";
import { extractApiErrorMessage } from "../services/apiConfig";
import { getMoviePage } from "../services/movieService";

const TYPING_DELAY_MS = 300;

/**
 * One page of the catalog, searched and filtered on the server.
 * Changing any filter goes back to page 1. Nothing is requested while `enabled` is false.
 */
export default function useMovieSearch(filters, { pageSize = 24, enabled = true } = {}) {
  const [result, setResult] = useState({ movies: [], count: 0, loading: true, error: "" });
  const [page, setPage] = useState(1);
  const [reloadKey, setReloadKey] = useState(0);
  const filterKey = JSON.stringify(filters);
  const lastFilterKey = useRef(filterKey);

  useEffect(() => {
    if (!enabled) return undefined;
    const filtersChanged = lastFilterKey.current !== filterKey;
    lastFilterKey.current = filterKey;
    if (filtersChanged && page !== 1) {
      setPage(1); // runs this effect again
      return undefined;
    }

    let current = true;
    setResult((prev) => ({ ...prev, loading: true, error: "" }));
    const timer = setTimeout(
      async () => {
        try {
          const data = await getMoviePage({ ...JSON.parse(filterKey), page, pageSize });
          if (current) setResult({ ...data, loading: false, error: "" });
        } catch (err) {
          if (!current) return;
          if (err?.response?.status === 404 && page > 1) {
            setPage(page - 1); // the last movie on this page was deleted
            return;
          }
          setResult({
            movies: [],
            count: 0,
            loading: false,
            error: extractApiErrorMessage(err, "The movie catalog could not be loaded."),
          });
        }
      },
      filtersChanged ? TYPING_DELAY_MS : 0
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [filterKey, page, pageSize, enabled, reloadKey]);

  return {
    ...result,
    page,
    pageCount: Math.max(1, Math.ceil(result.count / pageSize)),
    setPage,
    reload: () => setReloadKey((key) => key + 1),
  };
}
