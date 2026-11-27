import { Button, Popover, Tooltip } from 'antd';
import {
  CheckOutlined, DesktopOutlined, MoonOutlined,
  SkinOutlined, SunOutlined,
} from '@ant-design/icons';
import { THEME_ACCENTS, type ThemeMode, useThemeStore } from '@/store/theme';

const modes: Array<{
  value: ThemeMode;
  label: string;
  icon: React.ReactNode;
}> = [
  { value: 'light', label: '浅色', icon: <SunOutlined /> },
  { value: 'dark', label: '深色', icon: <MoonOutlined /> },
  { value: 'system', label: '跟随系统', icon: <DesktopOutlined /> },
];

export default function ThemeSwitcher() {
  const mode = useThemeStore((state) => state.mode);
  const accent = useThemeStore((state) => state.accent);
  const setMode = useThemeStore((state) => state.setMode);
  const setAccent = useThemeStore((state) => state.setAccent);
  let triggerIcon = <DesktopOutlined />;
  if (mode === 'light') triggerIcon = <SunOutlined />;
  if (mode === 'dark') triggerIcon = <MoonOutlined />;

  const content = (
    <div className="theme-panel">
      <section>
        <span className="theme-panel-label">外观模式</span>
        <div className="theme-mode-grid">
          {modes.map((item) => (
            <button
              key={item.value}
              className={mode === item.value ? 'is-active' : ''}
              aria-pressed={mode === item.value}
              onClick={() => setMode(item.value)}
            >
              {item.icon}<span>{item.label}</span>
            </button>
          ))}
        </div>
      </section>

      <section>
        <span className="theme-panel-label">主题颜色</span>
        <div className="theme-accent-grid">
          {Object.entries(THEME_ACCENTS).map(([key, item]) => (
            <button
              key={key}
              className={accent === key ? 'is-active' : ''}
              aria-label={`使用${item.label}主题`}
              aria-pressed={accent === key}
              onClick={() => setAccent(key as keyof typeof THEME_ACCENTS)}
            >
              <span className="theme-swatch" style={{ backgroundColor: item.light }} />
              <span>{item.label}</span>
              {accent === key && <CheckOutlined />}
            </button>
          ))}
        </div>
      </section>
    </div>
  );

  return (
    <Popover placement="bottomRight" trigger="click" content={content}>
      <Tooltip title="切换外观和主题色">
        <Button
          type="text"
          className="oa-icon-button"
          icon={triggerIcon}
          aria-label="切换主题"
        />
      </Tooltip>
    </Popover>
  );
}
