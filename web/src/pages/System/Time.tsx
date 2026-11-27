import { useEffect, useState } from 'react';
import { App as AntApp, Button, Card, Select } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { settingsApi } from '@/api/settings';
import PageHeader from '@/components/PageHeader';
import { formatInstant, parseOffset, TIMEZONE_OPTIONS, timezoneLabel, useTimeStore } from '@/utils/time';
import { useUserStore } from '@/store/user';

export default function TimeSettingsPage() {
  const { message } = AntApp.useApp();
  const queryClient = useQueryClient();
  const canWrite = useUserStore((state) => state.hasPerm)('role.write');
  const current = useQuery({ queryKey: ['app-timezone'], queryFn: settingsApi.timezone });
  const setTimezone = useTimeStore((state) => state.setTimezone);
  const [value, setValue] = useState('+08:00');

  useEffect(() => {
    if (current.data?.timezone) setValue(current.data.timezone);
  }, [current.data]);

  const save = useMutation({
    mutationFn: () => settingsApi.updateTimezone(value),
    onSuccess: (data) => {
      setTimezone(data.timezone);
      queryClient.setQueryData(['app-timezone'], data);
      message.success('显示时区已保存');
    },
  });

  const preview = formatInstant(new Date().toISOString(), parseOffset(value), 'YYYY-MM-DD HH:mm:ss');

  return <>
    <PageHeader
      eyebrow="系统管理"
      title="时间设置"
      description="数据库仍按 UTC 保存。这里决定工单和全站系统时间的显示时区。"
    />
    {/* 单字段设置页：限宽后居中，避免卡片贴左、右侧留 580px 空白显得像没加载完 */}
    <Card title="显示时区" style={{ maxWidth: 560, margin: '0 auto' }}>
      <div className="data-scope-editor">
        <label>时区</label>
        <Select
          showSearch
          optionFilterProp="label"
          value={value}
          disabled={!canWrite}
          options={TIMEZONE_OPTIONS}
          onChange={setValue}
        />
        <div className="form-tip">
          选中 {timezoneLabel(value)} 时，现在显示为 {preview}。合同日期、跟进时间这类手工填写的日期不换算。
        </div>
        {canWrite && (
          <Button type="primary" loading={save.isPending} onClick={() => save.mutate()}>保存</Button>
        )}
      </div>
    </Card>
  </>;
}
