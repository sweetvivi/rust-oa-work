import { Link } from 'react-router-dom';

interface AppLogoProps {
  collapsed?: boolean;
  onClick?: () => void;
}

export default function AppLogo({ collapsed = false, onClick }: AppLogoProps) {
  return (
    <Link to="/dashboard" className="oa-logo" onClick={onClick} aria-label="rust_oa 首页">
      <span className="oa-logo-badge">R</span>
      {!collapsed && (
        <span className="oa-logo-copy">
          <strong>rust_oa</strong>
          <small>协同工作台</small>
        </span>
      )}
    </Link>
  );
}
