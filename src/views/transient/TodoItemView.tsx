import { observer } from 'mobx-react-lite';
import type { TodoItemStore } from './TodoItemStore';

export const TodoItemView = observer(function TodoItemView({
  item,
  onRemove,
}: {
  item: TodoItemStore;
  onRemove: (itemId: string) => Promise<void>;
}) {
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
          value={item.draft}
          onChange={(e) => item.setDraft(e.target.value)}
          onBlur={item.commitEdit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void item.commitEdit();
            if (e.key === 'Escape') item.cancelEdit();
          }}
          className="flex-1 rounded border border-slate-300 px-2 py-0.5 text-sm dark:border-slate-600 dark:bg-slate-800"
        />
      ) : (
        <button
          type="button"
          onDoubleClick={item.beginEdit}
          className={`flex-1 text-left ${item.done ? 'text-slate-400 line-through' : ''}`}
        >
          {item.label}
        </button>
      )}
      {item.saving && <span className="text-xs text-slate-400">saving…</span>}
      <button
        type="button"
        aria-label="Delete item"
        disabled={item.saving}
        onClick={() => void onRemove(item.id)}
        className="text-xs text-slate-400 hover:text-rose-600"
      >
        ✕
      </button>
    </li>
  );
});
