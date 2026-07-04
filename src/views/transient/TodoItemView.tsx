import { observer } from 'mobx-react-lite';
import { useState } from 'react';
import type { TodoItemStore } from './TodoItemStore';

export const TodoItemView = observer(function TodoItemView({ item }: { item: TodoItemStore }) {
  const [draft, setDraft] = useState(item.label);

  return (
    <li className="flex items-center gap-3 py-1.5">
      <input
        type="checkbox"
        checked={item.done}
        onChange={item.toggleDone}
        disabled={item.saving}
        className="h-4 w-4"
      />
      {item.editing ? (
        <input
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            void item.commitEdit(draft);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void item.commitEdit(draft);
            if (e.key === 'Escape') {
              setDraft(item.label);
              item.cancelEdit();
            }
          }}
          className="flex-1 rounded border border-slate-300 px-2 py-0.5 text-sm dark:border-slate-600 dark:bg-slate-800"
        />
      ) : (
        <button
          type="button"
          onDoubleClick={() => {
            setDraft(item.label);
            item.beginEdit();
          }}
          className={`flex-1 text-left ${item.done ? 'text-slate-400 line-through' : ''}`}
        >
          {item.label}
        </button>
      )}
      {item.saving && <span className="text-xs text-slate-400">saving…</span>}
    </li>
  );
});
