/**
 * 后端枚举值 → 中文展示的公共映射。
 * 后端 `DataScopeKind` 序列化出来是 snake_case，`SelfOnly` 输出 `self_only`（不是 `self`），
 * 两种都映射到「仅本人」，避免历史数据或旧 token 里出现原始英文。
 */
export const scopeLabels: Record<string, string> = {
  all: '全部数据',
  dept: '本部门及下级',
  dept_own: '本部门',
  self_only: '仅本人',
  self: '仅本人',
  custom: '自定义范围',
};

/** 数据范围兜底为「仅本人」，绝不把原始枚举值渲染给用户 */
export const scopeLabel = (value?: string | null): string =>
  (value && scopeLabels[value]) || '仅本人';
