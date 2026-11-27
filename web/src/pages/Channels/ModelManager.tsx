import { useEffect, useState } from 'react';
import { Alert, App as AntApp, Button, Drawer, Space, Tabs } from 'antd';
import { SaveOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type Channel, channelApi } from '@/api/channels';
import { useUserStore } from '@/store/user';
import ModelEditor, { type ModelRow, newRow, toModelInputs } from './ModelEditor';
import ModelPanel from './ModelPanel';

interface Props { channel: Channel | null; onClose: () => void; }

/** 渠道模型管理：编辑模型（增删、倍率、映射）与测试结果，单独入口，不必进入渠道编辑 */
export default function ModelManager({ channel, onClose }: Props) {
  const { message } = AntApp.useApp();
  const qc = useQueryClient();
  const canWrite = useUserStore((s) => s.hasPerm)('ai_channel.sensitive_write');
  const [tab, setTab] = useState('edit');
  const [rows, setRows] = useState<ModelRow[]>([]);
  const [dirty, setDirty] = useState(false);
  const id = channel?.id || 0;
  const models = useQuery({ queryKey: ['channel-models', id], queryFn: () => channelApi.models(id), enabled: id > 0 });

  useEffect(() => {
    if (!channel) return;
    setTab(canWrite ? 'edit' : 'test');
    setDirty(false);
  }, [channel, canWrite]);
  useEffect(() => {
    if (models.data && !dirty) {
      setRows(models.data.map((m) => newRow(m.model_name, {
        upstream_model: m.upstream_model || '', model_ratio: m.model_ratio,
        completion_ratio: m.completion_ratio, status: m.status, remark: m.remark,
      })));
    }
  }, [models.data, dirty]);

  const save = useMutation({
    mutationFn: () => {
      const names = rows.map((r) => r.model_name.trim());
      if (names.some((n) => !n)) throw new Error('存在未填写名称的模型行，请填写或删除');
      if (new Set(names).size !== names.length) throw new Error('存在重复的模型名');
      return channelApi.saveModels(id, toModelInputs(rows));
    },
    onSuccess: () => {
      message.success('模型已保存');
      setDirty(false);
      ['channel-models', 'channels', 'supplier', 'suppliers', 'channel-maint-logs'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    },
    onError: (e: Error) => { if (!('response' in e)) message.warning(e.message); },
  });

  const close = () => {
    if (dirty) {
      if (!window.confirm('模型修改尚未保存，确定关闭？')) return;
    }
    onClose();
  };

  return (
    <Drawer title={`模型配置 · ${channel?.name || ''}`} width={980} open={Boolean(channel)} onClose={close} destroyOnClose
      extra={canWrite && tab === 'edit' && <Space>
        {dirty && <span className="subtle-text">有未保存的修改</span>}
        <Button type="primary" icon={<SaveOutlined />} loading={save.isPending} disabled={!dirty} onClick={() => save.mutate()}>保存模型</Button>
      </Space>}>
      {channel && <Tabs activeKey={tab} onChange={setTab} items={[
        ...(canWrite ? [{ key: 'edit', label: `编辑模型（${rows.length}）`, children: <>
          <Alert type="info" showIcon style={{ marginBottom: 12 }} message={<>
            三种添加方式：<b>从上游获取</b>（自动读取该渠道支持的模型，勾选即可）、<b>批量添加</b>（粘贴模型名）、<b>添加一行</b>。
            渠道倍率 {channel.rate_multiplier}×，实际倍率 = 渠道倍率 × 模型倍率。改完点右上角“保存模型”。
          </>} />
          <ModelEditor value={rows} onChange={(r) => { setRows(r); setDirty(true); }}
            channelRate={channel.rate_multiplier} canFetch fetchParams={() => ({ channel_id: channel.id })} />
        </> }] : []),
        { key: 'test', label: '测试结果', children: dirty
          ? <Alert type="warning" showIcon message="请先保存模型修改，再进行测试" />
          : <ModelPanel channel={channel} /> },
      ]} />}
    </Drawer>
  );
}
