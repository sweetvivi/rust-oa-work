import type { ReactNode } from 'react';
import { Empty } from 'antd';

interface DataEmptyProps {
  title: string;
  description?: string;
  action?: ReactNode;
}

export default function DataEmpty({ title, description, action }: DataEmptyProps) {
  return (
    <Empty
      image={Empty.PRESENTED_IMAGE_SIMPLE}
      description={
        <div className="data-empty-copy">
          <strong>{title}</strong>
          {description && <span>{description}</span>}
        </div>
      }
    >
      {action}
    </Empty>
  );
}
