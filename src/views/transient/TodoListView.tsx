import { observer } from 'mobx-react-lite';
import type { TodoListStore } from './TodoListStore';
import { TodoItemView } from './TodoItemView';

export const TodoListView = observer(function TodoListView({ list }: { list: TodoListStore }) {
  return (
    <section className="flex flex-1 flex-col">
      <header className="flex items-baseline justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
        <h2 className="text-xl font-semibold">{list.name}</h2>
        <span className="text-sm text-slate-500">{list.remaining} remaining</span>
      </header>

      <ul className="flex-1 divide-y divide-slate-100 py-2 dark:divide-slate-800">
        {list.items.map((item) => (
          <TodoItemView key={item.id} item={item} onRemove={list.removeItem} />
        ))}
      </ul>

      <form
        className="mt-3 flex flex-col gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          void list.submitDraft();
        }}
      >
        <div className="flex gap-2">
          <input
            value={list.draft}
            onChange={(e) => list.setDraft(e.target.value)}
            placeholder="Add an item…"
            aria-invalid={list.fieldError !== undefined}
            className={`flex-1 rounded border px-3 py-1.5 text-sm dark:bg-slate-800 ${
              list.fieldError
                ? 'border-rose-400 dark:border-rose-500'
                : 'border-slate-300 dark:border-slate-700'
            }`}
          />
          <button
            type="submit"
            className="rounded bg-slate-900 px-3 py-1.5 text-sm text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
          >
            Add
          </button>
        </div>
        {list.fieldError && (
          <p className="text-xs text-rose-600 dark:text-rose-400">{list.fieldError}</p>
        )}
      </form>
    </section>
  );
});
