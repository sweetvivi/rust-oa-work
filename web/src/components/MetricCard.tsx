import type { ReactNode } from 'react';
import { Card, Statistic } from 'antd';

interface MetricCardProps {
  title: string;
  value: number | string;
  icon: ReactNode;
  tone?: 'blue' | 'green' | 'orange' | 'violet';
  note?: string;
  suffix?: string;
}

export default function MetricCard({
  title, value, icon, tone = 'blue', note, suffix,
}: MetricCardProps) {
  return (
    <Card className="metric-card" bordered={false}>
      <div className="metric-card-row">
        <Statistic title={title} value={value} suffix={suffix} />
        <span className={`metric-icon metric-icon-${tone}`}>{icon}</span>
      </div>
      {note && <div className="metric-note">{note}</div>}
    </Card>
  );
}
