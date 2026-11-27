import type { ReactNode } from 'react';

interface TableShellProps {
  toolbar?: ReactNode;
  children: ReactNode;
}

export default function TableShell({ toolbar, children }: TableShellProps) {
  return (
    <section className="table-shell">
      {toolbar && <div className="table-toolbar">{toolbar}</div>}
      <div className="table-content">{children}</div>
    </section>
  );
}
