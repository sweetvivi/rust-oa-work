import { useEffect, useState } from 'react';
import { App as AntApp, Button, Card, Input, InputNumber, Segmented, Select, Slider, Switch, Table } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { settingsApi, type SoundConfig, type SoundItem, type SystemVoice } from '@/api/settings';
import PageHeader from '@/components/PageHeader';
import {
  DEFAULT_SOUNDS, SOUND_LABELS, applySoundSettings, phraseOf, playStoredAudio, previewTone,
} from '@/utils/notifySound';
import { useUserStore } from '@/store/user';

export default function SoundSettingsPage() {
  const { message } = AntApp.useApp();
  const queryClient = useQueryClient();
  const canWrite = useUserStore((state) => state.hasPerm)('role.write');
  const current = useQuery({ queryKey: ['notify-sounds'], queryFn: settingsApi.notifySounds, staleTime: 60_000 });
  const [draft, setDraft] = useState<SoundConfig>(DEFAULT_SOUNDS);
  const [voices, setVoices] = useState<SystemVoice[]>([]);

  useEffect(() => {
    if (!current.data) return;
    setDraft({
      ...current.data,
      mode: current.data.mode === 'voice' ? 'voice' : 'tone',
      rate: current.data.rate || 1,
      voice: current.data.voice || '',
    });
  }, [current.data]);

  useEffect(() => {
    settingsApi.notifyVoices().then((data) => setVoices(data.voices)).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!voices.length) return;
    setDraft((prev) => {
      if (!prev.voice || voices.some((item) => item.name === prev.voice)) return prev;
      return { ...prev, voice: '' };
    });
  }, [voices]);

  const applySaved = (data: SoundConfig) => {
    const next = {
      ...data,
      mode: data.mode === 'voice' ? 'voice' as const : 'tone' as const,
      rate: data.rate || 1,
      voice: data.voice || '',
    };
    applySoundSettings(next);
    queryClient.setQueryData(['notify-sounds'], next);
    setDraft(next);
  };

  const save = useMutation({
    mutationFn: (next: SoundConfig) => settingsApi.updateNotifySounds(next),
    onSuccess: (data) => {
      applySaved(data);
      message.success(data.mode === 'voice' ? '这一条已重新生成并保存' : '提示音已保存');
    },
  });

  const patch = (kind: string, next: Partial<SoundItem>) => {
    setDraft((prev) => ({
      ...prev,
      items: prev.items.map((item) => (item.kind === kind ? { ...item, ...next } : item)),
    }));
  };

  const regenerateOne = async (kind: string) => {
    const text = phraseOf(kind, draft.items.find((item) => item.kind === kind)?.text);
    const voice = draft.voice && voices.some((item) => item.name === draft.voice)
      ? draft.voice
      : 'zh-CN-XiaoxiaoNeural';
    let clip: { audio: string; voice: string };
    try {
      clip = await settingsApi.synthesizeNotify({ text, voice, rate: draft.rate || 1 });
    } catch {
      return;
    }
    const next: SoundConfig = {
      ...draft,
      mode: 'voice',
      rate: draft.rate || 1,
      voice: clip.voice,
      items: draft.items.map((item) => (
        item.kind === kind ? { ...item, text, audio: clip.audio } : item
      )),
    };
    setDraft(next);
    save.mutate(next, {
      onSuccess: (data) => {
        const saved = data.items.find((item) => item.kind === kind)?.audio;
        if (saved) playStoredAudio(saved, data.volume);
      },
    });
  };

  const voiceMode = draft.mode === 'voice';
  const rate = draft.rate || 1;

  return <>
    <PageHeader
      eyebrow="系统管理"
      title="提示音"
      description="音色、语速和音量统一设置。每一条消息单独重新生成并保存。"
    />
    <Card title="播放方式" style={{ maxWidth: 880, marginBottom: 16 }}>
      <Segmented
        value={draft.mode || 'tone'}
        disabled={!canWrite}
        options={[{ label: '频率提示音', value: 'tone' }, { label: '中文语音', value: 'voice' }]}
        onChange={(value) => setDraft((prev) => ({ ...prev, mode: value as 'tone' | 'voice' }))}
      />
    </Card>
    <Card title="生成参数" style={{ maxWidth: 880, marginBottom: 16 }}>
      {voiceMode && (
        <div className="data-scope-editor" style={{ marginBottom: 16 }}>
          <label>音色</label>
          <Select
            showSearch
            optionFilterProp="label"
            value={voices.some((item) => item.name === draft.voice) ? draft.voice : 'zh-CN-XiaoxiaoNeural'}
            disabled={!canWrite}
            options={[
              ...voices.map((voice) => ({
                value: voice.name,
                label: voice.label || voice.name,
              })),
            ]}
            onChange={(value) => setDraft((prev) => ({ ...prev, voice: value }))}
          />
          <label style={{ marginTop: 12 }}>语速 {rate.toFixed(1)} 倍</label>
          <Slider
            min={0.5}
            max={2}
            step={0.1}
            value={rate}
            disabled={!canWrite}
            tooltip={{ formatter: (value) => `${Number(value).toFixed(1)} 倍` }}
            onChange={(value) => setDraft((prev) => ({ ...prev, rate: value }))}
          />
        </div>
      )}
      <div className="data-scope-editor">
        <label>音量 {Math.round(draft.volume * 100)}%</label>
        <Slider
          min={5}
          max={100}
          value={Math.round(draft.volume * 100)}
          disabled={!canWrite}
          tooltip={{ formatter: (value) => `${value}%` }}
          onChange={(value) => setDraft((prev) => ({ ...prev, volume: value / 100 }))}
        />
        <div className="form-tip">
          {voiceMode
            ? '使用微软免费在线语音，不依赖电脑里安装的语音。晓晓、晓伊这些女声可以分别试听。生成后的音频和视频走同一条播放通道。'
            : '频率提示音共用这个音量。'}
        </div>
      </div>
    </Card>
    <Card title="按类型" style={{ maxWidth: 880 }}>
      <Table<SoundItem>
        rowKey="kind"
        pagination={false}
        dataSource={draft.items}
        columns={[
          {
            title: '类型',
            dataIndex: 'kind',
            width: 120,
            render: (kind: string) => SOUND_LABELS[kind] || kind,
          },
          {
            title: '启用',
            dataIndex: 'enabled',
            width: 72,
            render: (enabled: boolean, row) => (
              <Switch checked={enabled} disabled={!canWrite} onChange={(checked) => patch(row.kind, { enabled: checked })} />
            ),
          },
          ...(voiceMode ? [{
            title: '播报',
            dataIndex: 'text',
            render: (text: string, row: SoundItem) => (
              <Input
                value={phraseOf(row.kind, text)}
                maxLength={40}
                disabled={!canWrite}
                onChange={(event) => patch(row.kind, { text: event.target.value })}
              />
            ),
          }] : [
            {
              title: '频率 (Hz)',
              dataIndex: 'frequency',
              width: 150,
              render: (frequency: number, row: SoundItem) => (
                <InputNumber
                  min={200}
                  max={4000}
                  step={10}
                  value={frequency}
                  disabled={!canWrite}
                  onChange={(value) => patch(row.kind, { frequency: Number(value) || frequency })}
                />
              ),
            },
            {
              title: '次数',
              dataIndex: 'repeat',
              width: 110,
              render: (repeat: number, row: SoundItem) => (
                <Select
                  value={repeat}
                  disabled={!canWrite}
                  style={{ width: 88 }}
                  options={[1, 2, 3].map((count) => ({ value: count, label: `${count} 声` }))}
                  onChange={(value) => patch(row.kind, { repeat: value })}
                />
              ),
            },
          ]),
          {
            title: '',
            width: voiceMode ? 150 : 80,
            render: (_: unknown, row: SoundItem) => (voiceMode ? (
              <Button size="small" disabled={!canWrite} loading={save.isPending} onClick={() => regenerateOne(row.kind)}>
                重新生成并保存
              </Button>
            ) : (
              <Button size="small" onClick={() => previewTone(row.frequency, row.repeat, draft.volume)}>试听</Button>
            )),
          },
        ]}
      />
      <div className="form-tip" style={{ marginTop: 12 }}>
        {voiceMode
          ? '点某一条的「重新生成并保存」，会生成这一条的音频并立刻播放。以前保存过的文字要重新生成一次，音量才会变大。'
          : '频率范围 200–4000 Hz。工单内容以「紧急」开头时，使用「紧急工单」这一条。'}
      </div>
      {canWrite && !voiceMode && (
        <Button type="primary" style={{ marginTop: 12 }} loading={save.isPending} onClick={() => save.mutate(draft)}>保存</Button>
      )}
    </Card>
  </>;
}
