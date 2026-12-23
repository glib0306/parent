import React, { useMemo, useState } from 'react';
import {
  Box,
  InputAdornment,
  LinearProgress,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
  TextField,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import EmptyState from './EmptyState';
import ErrorAlert from './ErrorAlert';

export interface Column<T> {
  key: string;
  label: string;
  render?: (row: T) => React.ReactNode;
  /** Value used for client-side sort/search. Defaults to row[key]. */
  value?: (row: T) => string | number | null | undefined;
  align?: 'left' | 'right' | 'center';
  sortable?: boolean;
  width?: number | string;
  hideOnMobile?: boolean;
}

interface ServerPagination {
  page: number; // 1-based, as in the API
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: number) => void;
}

interface Props<T> {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string | number;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  /** Server-side pagination; omit for client-side paging of `rows`. */
  pagination?: ServerPagination;
  /** Search box. Controlled (server search) when `onSearchChange` is given, else client-side filter. */
  searchable?: boolean;
  searchPlaceholder?: string;
  searchValue?: string;
  onSearchChange?: (value: string) => void;
  /** Extra filter controls rendered next to the search box. */
  toolbar?: React.ReactNode;
  emptyTitle?: string;
  emptyDescription?: React.ReactNode;
  onRowClick?: (row: T) => void;
  ariaLabel: string;
  dense?: boolean;
  initialPageSize?: number;
}

function defaultValue<T>(row: T, key: string): string | number | null | undefined {
  const v = (row as unknown as Record<string, unknown>)[key];
  return typeof v === 'string' || typeof v === 'number' ? v : null;
}

/** Searchable, sortable, paginated table (UIR-009 / UIR-010). */
export default function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  error,
  onRetry,
  pagination,
  searchable,
  searchPlaceholder = 'Search…',
  searchValue,
  onSearchChange,
  toolbar,
  emptyTitle = 'No records found',
  emptyDescription,
  onRowClick,
  ariaLabel,
  dense,
  initialPageSize = 10,
}: Props<T>) {
  const [localSearch, setLocalSearch] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(initialPageSize);

  const serverSearch = Boolean(onSearchChange);
  const search = serverSearch ? searchValue || '' : localSearch;

  const processed = useMemo(() => {
    let out = rows;
    if (!serverSearch && localSearch.trim()) {
      const q = localSearch.trim().toLowerCase();
      out = out.filter((row) =>
        columns.some((c) => {
          const v = c.value ? c.value(row) : defaultValue(row, c.key);
          return v !== null && v !== undefined && String(v).toLowerCase().indexOf(q) !== -1;
        }),
      );
    }
    if (sortKey) {
      const col = columns.find((c) => c.key === sortKey);
      if (col) {
        const get = (r: T) => (col.value ? col.value(r) : defaultValue(r, col.key));
        out = [...out].sort((a, b) => {
          const va = get(a);
          const vb = get(b);
          if (va === vb) return 0;
          if (va === null || va === undefined) return 1;
          if (vb === null || vb === undefined) return -1;
          const cmp = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb));
          return sortDir === 'asc' ? cmp : -cmp;
        });
      }
    }
    return out;
  }, [rows, columns, serverSearch, localSearch, sortKey, sortDir]);

  const visible = pagination ? processed : processed.slice(page * pageSize, page * pageSize + pageSize);

  const handleSort = (key: string) => {
    if (sortKey === key) setSortDir(sortDir === 'asc' ? 'desc' : 'asc');
    else {
      setSortKey(key);
      setSortDir('asc');
    }
  };

  const showToolbar = searchable || toolbar;

  return (
    <Paper variant="outlined" sx={{ overflow: 'hidden' }}>
      {showToolbar && (
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ p: 2 }} alignItems={{ md: 'center' }}>
          {searchable && (
            <TextField
              value={search}
              onChange={(e) => {
                if (serverSearch && onSearchChange) onSearchChange(e.target.value);
                else {
                  setLocalSearch(e.target.value);
                  setPage(0);
                }
              }}
              placeholder={searchPlaceholder}
              inputProps={{ 'aria-label': searchPlaceholder }}
              sx={{ maxWidth: { md: 320 } }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" />
                  </InputAdornment>
                ),
              }}
            />
          )}
          {toolbar && (
            <Stack direction="row" spacing={1.5} flexWrap="wrap" useFlexGap sx={{ rowGap: 1.5, flexGrow: 1 }}>
              {toolbar}
            </Stack>
          )}
        </Stack>
      )}
      <Box sx={{ height: 4 }}>{loading && <LinearProgress aria-label="Loading table data" />}</Box>
      {error ? (
        <Box sx={{ px: 2 }}>
          <ErrorAlert error={error} onRetry={onRetry} />
        </Box>
      ) : null}
      <TableContainer>
        <Table size={dense ? 'small' : 'medium'} aria-label={ariaLabel}>
          <TableHead>
            <TableRow>
              {columns.map((c) => (
                <TableCell
                  key={c.key}
                  align={c.align}
                  sx={{ width: c.width, display: c.hideOnMobile ? { xs: 'none', md: 'table-cell' } : undefined }}
                  sortDirection={sortKey === c.key ? sortDir : false}
                >
                  {c.sortable ? (
                    <TableSortLabel
                      active={sortKey === c.key}
                      direction={sortKey === c.key ? sortDir : 'asc'}
                      onClick={() => handleSort(c.key)}
                    >
                      {c.label}
                    </TableSortLabel>
                  ) : (
                    c.label
                  )}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {visible.map((row) => (
              <TableRow
                key={rowKey(row)}
                hover={Boolean(onRowClick)}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                sx={onRowClick ? { cursor: 'pointer' } : undefined}
              >
                {columns.map((c) => (
                  <TableCell
                    key={c.key}
                    align={c.align}
                    sx={{ display: c.hideOnMobile ? { xs: 'none', md: 'table-cell' } : undefined }}
                  >
                    {c.render ? c.render(row) : (defaultValue(row, c.key) as React.ReactNode) ?? '—'}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
      {!loading && !error && visible.length === 0 && (
        <EmptyState compact title={emptyTitle} description={emptyDescription} />
      )}
      {pagination ? (
        <TablePagination
          component="div"
          count={pagination.total}
          page={Math.max(0, pagination.page - 1)}
          rowsPerPage={pagination.pageSize}
          rowsPerPageOptions={[10, 20, 50, 100]}
          onPageChange={(_e, p) => pagination.onPageChange(p + 1)}
          onRowsPerPageChange={(e) => pagination.onPageSizeChange(Number(e.target.value))}
        />
      ) : (
        processed.length > pageSize && (
          <TablePagination
            component="div"
            count={processed.length}
            page={Math.min(page, Math.max(0, Math.ceil(processed.length / pageSize) - 1))}
            rowsPerPage={pageSize}
            rowsPerPageOptions={[5, 10, 25, 50]}
            onPageChange={(_e, p) => setPage(p)}
            onRowsPerPageChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(0);
            }}
          />
        )
      )}
    </Paper>
  );
}
