import { observer } from 'mobx-react-lite';
import { useResolve } from '@/infrastructure/useResolve';
import { TOKEN_AuditLogStore } from './AuditLogStore';

const fmt = (at: number) => new Date(at).toLocaleTimeString();

export const AuditLogView = observer(function AuditLogView() {
  const store = useResolve(TOKEN_AuditLogStore);
  return (
    <section className="border-t border-slate-200 p-3 text-xs dark:border-slate-800">
      <header className="mb-1 flex items-center justify-between">
        <button
          type="button"
          onClick={store.toggleExpanded}
          className="font-semibold uppercase tracking-wide text-slate-500 hover:text-slate-700 dark:hover:text-slate-300"
        >
          {store.expanded ? '▾' : '▸'} Audit log ({store.entries.length})
        </button>
        {store.entries.length > 0 && (
          <button
            type="button"
            onClick={store.clear}
            className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-300"
          >
            clear
          </button>
        )}
      </header>
      {store.expanded && (
        <ul className="max-h-32 space-y-0.5 overflow-y-auto font-mono text-slate-600 dark:text-slate-400">
          {store.entries.length === 0 && <li className="text-slate-400">No entries yet.</li>}
          {store.entries.map((e, idx) => (
            <li key={idx}>
              <span className="text-slate-400">{fmt(e.at)}</span> {e.message}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
});
