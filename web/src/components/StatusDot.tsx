interface StatusDotProps {
  label: string;
  tone?: 'success' | 'warning' | 'danger' | 'info' | 'neutral';
}

export default function StatusDot({ label, tone = 'neutral' }: StatusDotProps) {
  return (
    <span className={`status-dot status-dot-${tone}`}>
      <span aria-hidden="true" />
      {label}
    </span>
  );
}
