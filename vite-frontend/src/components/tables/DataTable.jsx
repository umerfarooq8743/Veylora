import { useMemo } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Columns3, Download, Search, X } from 'lucide-react';
import { Button } from '../ui/Button';
import { Checkbox, Input } from '../ui/Field';
import { EmptyState, ErrorState, Menu, Pagination, Skeleton } from '../ui/Display';
import { useLocalStorage } from '../../hooks';
import { cx } from '../../utils/format';

/**
 * Server-driven data table.
 *
 * columns: [{ key, header, render?(row), sortable?, align?: 'right', hideable?, defaultHidden?, mobile?: 'title'|'hidden'|true }]
 * Search/sort/pagination are controlled by the parent (usually synced to the URL) so the
 * server does the work; nothing here filters only the visible page.
 */
export function DataTable({
  id,
  columns,
  rows = [],
  rowKey = (row) => row._id,
  loading,
  error,
  onRetry,
  meta,
  onPage,
  search,
  onSearch,
  searchPlaceholder = 'Search…',
  sort,
  onSort,
  filters,
  actions,
  onExport,
  selectable = false,
  selected = [],
  onSelect,
  bulkActions,
  onRowClick,
  empty,
  mobileCard
}) {
  const [hidden, setHidden] = useLocalStorage(`veylora.table.${id}.hidden`, columns.filter((column) => column.defaultHidden).map((column) => column.key));
  const visible = useMemo(() => columns.filter((column) => !hidden.includes(column.key)), [columns, hidden]);
  const selectedSet = new Set(selected);
  const pageKeys = rows.map(rowKey);
  const allSelected = pageKeys.length > 0 && pageKeys.every((key) => selectedSet.has(key));
  const someSelected = pageKeys.some((key) => selectedSet.has(key));

  const toggleAll = () => onSelect?.(allSelected ? selected.filter((key) => !pageKeys.includes(key)) : [...new Set([...selected, ...pageKeys])]);
  const toggleRow = (key) => onSelect?.(selectedSet.has(key) ? selected.filter((item) => item !== key) : [...selected, key]);

  const sortField = sort?.replace(/^-/, '');
  const sortDir = sort?.startsWith('-') ? 'desc' : 'asc';
  const cycleSort = (key) => onSort?.(sortField !== key ? key : sortDir === 'asc' ? `-${key}` : '');

  const titleColumn = columns.find((column) => column.mobile === 'title') || columns[0];
  const detailColumns = visible.filter((column) => column !== titleColumn && column.mobile !== 'hidden' && column.key !== 'actions');
  const actionColumn = columns.find((column) => column.key === 'actions');

  return (
    <div className="card data-table data-table--responsive">
      {(onSearch || filters || actions || onExport) && (
        <div className="toolbar">
          {onSearch && (
            <div className="toolbar__search">
              <Input
                icon={Search}
                type="search"
                value={search || ''}
                onChange={(event) => onSearch(event.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                suffix={search ? <button className="btn btn--ghost btn--icon btn--sm" type="button" onClick={() => onSearch('')} aria-label="Clear search"><X /></button> : null}
              />
            </div>
          )}
          {filters}
          <div className="toolbar__spacer" />
          {actions}
          {onExport && <Button size="sm" icon={Download} onClick={onExport}>Export</Button>}
          <Menu
            label="Visible columns"
            trigger={({ toggle, props }) => <Button size="sm" iconOnly icon={Columns3} onClick={toggle} aria-label="Choose columns" className="desktop-only" {...props} />}
          >
            <div className="menu__label">Columns</div>
            {columns.filter((column) => column.hideable !== false && column.header).map((column) => (
              <div key={column.key} className="menu__item" onClick={(event) => event.stopPropagation()}>
                <Checkbox
                  checked={!hidden.includes(column.key)}
                  onChange={(checked) => setHidden(checked ? hidden.filter((key) => key !== column.key) : [...hidden, column.key])}
                  label={column.header}
                />
              </div>
            ))}
          </Menu>
        </div>
      )}

      {selectable && selected.length > 0 && (
        <div className="bulkbar" role="region" aria-label="Bulk actions">
          <strong>{selected.length} selected</strong>
          {bulkActions}
          <Button size="sm" variant="ghost" onClick={() => onSelect?.([])}>Clear</Button>
        </div>
      )}

      {error ? (
        <ErrorState error={error} onRetry={onRetry} />
      ) : !loading && rows.length === 0 ? (
        empty || <EmptyState title="Nothing here yet" description={search ? 'No results match your search.' : undefined} />
      ) : (
        <>
          <div className="table-wrap">
            <table className="table" aria-busy={loading || undefined}>
              <thead>
                <tr>
                  {selectable && (
                    <th className="col-check">
                      <Checkbox checked={allSelected} indeterminate={!allSelected && someSelected} onChange={toggleAll} aria-label="Select all rows on this page" />
                    </th>
                  )}
                  {visible.map((column) => (
                    <th
                      key={column.key}
                      className={cx(column.align === 'right' && 'col-num', column.key === 'actions' && 'col-actions')}
                      aria-sort={sortField === column.key ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                      style={column.width ? { width: column.width } : undefined}
                    >
                      {column.sortable && onSort ? (
                        <button type="button" onClick={() => cycleSort(column.key)}>
                          {column.header}
                          {sortField === column.key ? sortDir === 'asc' ? <ArrowUp aria-hidden="true" /> : <ArrowDown aria-hidden="true" /> : <ArrowUpDown aria-hidden="true" style={{ opacity: 0.4 }} />}
                        </button>
                      ) : (
                        column.header
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {loading && rows.length === 0
                  ? Array.from({ length: 6 }).map((_, index) => (
                      <tr key={index}>
                        {selectable && <td />}
                        {visible.map((column) => (
                          <td key={column.key}><Skeleton height={14} width={`${50 + ((index * 13 + column.key.length * 7) % 40)}%`} /></td>
                        ))}
                      </tr>
                    ))
                  : rows.map((row) => {
                      const key = rowKey(row);
                      return (
                        <tr
                          key={key}
                          aria-selected={selectedSet.has(key) || undefined}
                          data-clickable={onRowClick ? 'true' : undefined}
                          onClick={onRowClick ? (event) => !event.target.closest('button, a, input, label') && onRowClick(row) : undefined}
                          tabIndex={onRowClick ? 0 : undefined}
                          onKeyDown={onRowClick ? (event) => event.key === 'Enter' && event.target === event.currentTarget && onRowClick(row) : undefined}
                        >
                          {selectable && (
                            <td className="col-check">
                              <Checkbox checked={selectedSet.has(key)} onChange={() => toggleRow(key)} aria-label="Select row" />
                            </td>
                          )}
                          {visible.map((column) => (
                            <td key={column.key} className={cx(column.align === 'right' && 'col-num', column.key === 'actions' && 'col-actions')}>
                              {column.render ? column.render(row) : row[column.key] ?? '—'}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
              </tbody>
            </table>
          </div>

          <div className="data-cards">
            {loading && rows.length === 0
              ? Array.from({ length: 4 }).map((_, index) => (
                  <div key={index} className="data-card"><div className="data-card__body"><Skeleton width="60%" /><Skeleton width="40%" /></div></div>
                ))
              : rows.map((row) => {
                  const key = rowKey(row);
                  if (mobileCard) return <div key={key} className="data-card">{mobileCard(row)}</div>;
                  return (
                    <div
                      key={key}
                      className="data-card"
                      onClick={onRowClick ? (event) => !event.target.closest('button, a, input, label') && onRowClick(row) : undefined}
                      role={onRowClick ? 'button' : undefined}
                      tabIndex={onRowClick ? 0 : undefined}
                      onKeyDown={onRowClick ? (event) => event.key === 'Enter' && onRowClick(row) : undefined}
                    >
                      {selectable && <Checkbox checked={selectedSet.has(key)} onChange={() => toggleRow(key)} aria-label="Select row" />}
                      <div className="data-card__body">
                        <div className={cx('data-card__title', actionColumn && 'data-card__title--actions')}>
                          <span className="truncate">{titleColumn.render ? titleColumn.render(row) : row[titleColumn.key]}</span>
                          {actionColumn?.render(row)}
                        </div>
                        {detailColumns.slice(0, 4).map((column) => (
                          <div key={column.key} className="data-card__row">
                            <span>{column.header}</span>
                            <span>{column.render ? column.render(row) : row[column.key] ?? '—'}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
          </div>
        </>
      )}
      {onPage && <Pagination meta={meta} onPage={onPage} />}
    </div>
  );
}
