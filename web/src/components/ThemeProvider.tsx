import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ConfigProvider, theme as antdTheme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { THEME_ACCENTS, useThemeStore } from '@/store/theme';

interface ThemeProviderProps {
  children: ReactNode;
}

// 全局字体：西文 Inter，中文优先思源黑体/苹方/微软雅黑；数字等宽栈单独给代码与数值场景
const OA_FONT_SANS =
  '"Inter", "Source Han Sans SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", ui-sans-serif, system-ui, sans-serif';
const OA_FONT_MONO =
  'ui-monospace, "SF Mono", "Cascadia Mono", "JetBrains Mono", Consolas, "Liberation Mono", monospace';

function systemPrefersDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export default function ThemeProvider(props: ThemeProviderProps) {
  const mode = useThemeStore((state) => state.mode);
  const accent = useThemeStore((state) => state.accent);
  const [systemDark, setSystemDark] = useState(systemPrefersDark);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const update = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  const resolvedMode = mode === 'system' ? (systemDark ? 'dark' : 'light') : mode;
  const isDark = resolvedMode === 'dark';
  const primary = THEME_ACCENTS[accent][resolvedMode];

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedMode;
    document.documentElement.dataset.accent = accent;
    document.documentElement.style.colorScheme = resolvedMode;
    const themeMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    themeMeta?.setAttribute('content', isDark ? '#09090b' : '#eef2f7');
  }, [accent, isDark, resolvedMode]);

  const themeConfig = useMemo(() => ({
    algorithm: isDark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
    token: {
      colorPrimary: primary,
      colorBgLayout: isDark ? '#09090b' : '#eef2f7',
      colorBgContainer: isDark ? '#18181b' : '#ffffff',
      colorBorder: isDark ? '#303036' : '#e5e7eb',
      colorText: isDark ? '#f4f4f5' : '#111827',
      colorTextSecondary: isDark ? '#a1a1aa' : '#667085',
      fontFamily: OA_FONT_SANS,
      fontFamilyCode: OA_FONT_MONO,
      borderRadius: 8,
      controlHeight: 36,
      fontSize: 13,
      // AntD 的小号字是按等比数列派生的（ceil(fontSize × e^-0.2) 再向下取偶），
      // fontSize=13 会派生出 10px，比默认 14→12 缩了 17%，导致 Tag、Badge 等过小。
      // 这里显式钉回 12px，不依赖派生。
      fontSizeSM: 12,
      boxShadowSecondary: isDark
        ? '0 24px 64px rgba(0, 0, 0, 0.42)'
        : '0 8px 24px rgba(16, 24, 40, 0.08)',
    },
    components: {
      Layout: {
        bodyBg: isDark ? '#09090b' : '#eef2f7',
        headerBg: isDark ? '#18181b' : '#ffffff',
        siderBg: isDark ? '#18181b' : '#ffffff',
      },
      Card: { headerHeight: 52 },
      Table: {
        headerBg: isDark ? '#202024' : '#f9fafb',
        headerColor: isDark ? '#d4d4d8' : '#475467',
      },
      Menu: { itemHeight: 40, itemBorderRadius: 7 },
      // 弹窗：只调标题字号与圆角。背景色一律不设，
      // 交给 styles.css 的玻璃拟态统一规则，否则底栏/头部会出现色块断层。
      Modal: {
        titleFontSize: 21,
        borderRadiusLG: 12,
      },
      Drawer: {
        footerPaddingBlock: 12,
        footerPaddingInline: 24,
      },
      Form: {
        labelFontSize: 13,
        verticalLabelPadding: '0 0 6px',
      },
    },
  }), [isDark, primary]);

  return (
    <ConfigProvider locale={zhCN} theme={themeConfig}>
      {props.children}
    </ConfigProvider>
  );
}
