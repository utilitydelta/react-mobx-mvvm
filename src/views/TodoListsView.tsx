import { observer } from 'mobx-react-lite';
import { useResolve } from '@/infrastructure/useResolve';
import { TOKEN_TodoListsStore } from './TodoListsStore';
import { TodoListView } from './transient/TodoListView';

export const TodoListsView = observer(function TodoListsView() {
  const store = useResolve(TOKEN_TodoListsStore);
  const current = store.currentList;

  return (
    <div className="flex min-h-0 flex-1">
      <aside className="w-56 shrink-0 border-r border-slate-200 p-3 dark:border-slate-800">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Lists</h3>
          <kbd className="rounded bg-slate-200 px-1 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            n
          </kbd>
        </div>
        <ul className="space-y-1">
          {store.lists.map((list) => {
            const selected = list.id === store.currentListId;
            return (
              <li key={list.id}>
                <button
                  type="button"
                  onClick={() => store.selectList(list.id)}
                  className={`w-full rounded px-2 py-1 text-left text-sm ${
                    selected
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {list.name}
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col p-4">
        {store.loadState === 'hydrating' ? (
          <p className="m-auto text-sm text-slate-500">Loading…</p>
        ) : store.loadState === 'failed' ? (
          <p className="m-auto text-sm text-rose-600 dark:text-rose-400">
            Could not load your lists. Reload to try again.
          </p>
        ) : current ? (
          <TodoListView list={current} />
        ) : (
          <p className="m-auto text-sm text-slate-500">Pick a list, or press n to create one.</p>
        )}
      </main>
    </div>
  );
});
