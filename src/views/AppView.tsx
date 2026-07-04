import { TodoListsView } from './TodoListsView';
import { AuditLogView } from './AuditLogView';
import { ToastView } from './ToastView';
import { ThemeToggleView } from './ThemeToggleView';

export function AppView() {
  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center justify-between border-b border-slate-200 px-4 py-2 dark:border-slate-800">
        <h1 className="text-sm font-semibold tracking-wide">react-mobx-mvvm</h1>
        <div className="flex items-center gap-3 text-xs text-slate-500">
          <span>
            press <kbd className="rounded bg-slate-200 px-1 dark:bg-slate-800">d</kbd> for theme,{' '}
            <kbd className="rounded bg-slate-200 px-1 dark:bg-slate-800">n</kbd> for new list
          </span>
          <ThemeToggleView />
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col">
        <TodoListsView />
        <AuditLogView />
      </div>

      <ToastView />
    </div>
  );
}
