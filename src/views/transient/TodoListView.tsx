import { observer } from 'mobx-react-lite';
import { useState } from 'react';
import type { TodoListStore } from './TodoListStore';
import { TodoItemView } from './TodoItemView';
import { ValidationError } from '@/domain/errors';

export const TodoListView = observer(function TodoListView({ list }: { list: TodoListStore }) {
  const [draft, setDraft] = useState('');
  const [fieldError, setFieldError] = useState<string | null>(null);

  const submit = async () => {
    setFieldError(null);
    try {
      await list.addItem(draft);
      setDraft('');
    } catch (cause) {
      if (cause instanceof ValidationError) {
        setFieldError(cause.message);
        return;
      }
      throw cause;
    }
  };

  return (
    <section className="flex flex-1 flex-col">
      <header className="flex items-baseline justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
        <h2 className="text-xl font-semibold">{list.name}</h2>
        <span className="text-sm text-slate-500">{list.remaining} remaining</span>
      </header>

      <ul className="flex-1 divide-y divide-slate-100 py-2 dark:divide-slate-800">
        {list.items.map((item) => (
          <TodoItemView key={item.id} item={item} />
        ))}
      </ul>

      <form
        className="mt-3 flex flex-col gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div className="flex gap-2">
          <input
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              if (fieldError) setFieldError(null);
            }}
            placeholder="Add an item…"
            aria-invalid={fieldError !== null}
            className={`flex-1 rounded border px-3 py-1.5 text-sm dark:bg-slate-800 ${
              fieldError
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
        {fieldError && <p className="text-xs text-rose-600 dark:text-rose-400">{fieldError}</p>}
      </form>
    </section>
  );
});
