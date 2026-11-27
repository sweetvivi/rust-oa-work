import { useState } from 'react';
import { App as AntApp, Button, Card, Checkbox, Empty, Form, Input, Modal, Popconfirm, Space } from 'antd';
import { EditOutlined, NotificationOutlined, SettingOutlined } from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { announcementApi, type Announcement, type PublisherRole } from '@/api/announcements';
import { useAppTime } from '@/utils/time';

interface Draft {
  id?: number;
  title: string;
  content: string;
}

export default function AnnouncementBoard() {
  const { message } = AntApp.useApp();
  const { format } = useAppTime();
  const qc = useQueryClient();
  const board = useQuery({ queryKey: ['announcements'], queryFn: announcementApi.board });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [reading, setReading] = useState<Announcement | null>(null);
  const [roleOpen, setRoleOpen] = useState(false);

  const refresh = () => qc.invalidateQueries({ queryKey: ['announcements'] });
  const save = useMutation({
    mutationFn: async (body: Draft) => {
      if (body.id) await announcementApi.update(body.id, { title: body.title, content: body.content });
      else await announcementApi.create({ title: body.title, content: body.content });
    },
    onSuccess: () => {
      message.success(draft?.id ? '公告已更新' : '公告已发布');
      setDraft(null);
      refresh();
    },
  });
  const remove = useMutation({
    mutationFn: announcementApi.remove,
    onSuccess: () => {
      message.success('公告已删除');
      refresh();
    },
  });

  const data = board.data;
  return <>
    <Card
      title="最新公告"
      style={{ marginTop: 14 }}
      extra={<Space>
        {data?.can_manage && (
          <Button size="small" icon={<SettingOutlined />} onClick={() => setRoleOpen(true)}>可发角色</Button>
        )}
        {data?.can_publish && (
          <Button size="small" type="primary" icon={<NotificationOutlined />} onClick={() => setDraft({ title: '', content: '' })}>发布公告</Button>
        )}
      </Space>}
    >
      {data?.items.length ? (
        <div className="announcement-list">
          {data.items.map((item) => (
            <article className="announcement-item" key={item.id}>
              <header>
                <button type="button" onClick={() => setReading(item)}>{item.title}</button>
                <span>{item.author_name} · {format(item.updated_at, 'MM-DD HH:mm')}{item.updated_at !== item.created_at ? ' 已编辑' : ''}</span>
                {data.can_manage && (
                  <Space size={0}>
                    <Button type="link" size="small" icon={<EditOutlined />} onClick={() => setDraft({ id: item.id, title: item.title, content: item.content })}>编辑</Button>
                    <Popconfirm title="删除这条公告？" okText="删除" cancelText="取消" onConfirm={() => remove.mutate(item.id)}>
                      <Button type="link" size="small" danger>删除</Button>
                    </Popconfirm>
                  </Space>
                )}
              </header>
              <p>{item.content}</p>
            </article>
          ))}
        </div>
      ) : (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={board.isLoading ? '正在加载公告' : '暂无公告'} />
      )}
    </Card>

    <Modal
      title={draft?.id ? '编辑公告' : '发布公告'}
      open={Boolean(draft)}
      confirmLoading={save.isPending}
      okText={draft?.id ? '保存' : '发布'}
      cancelText="取消"
      destroyOnClose
      onCancel={() => setDraft(null)}
      onOk={() => draft && save.mutate(draft)}
    >
      <Form layout="vertical">
        <Form.Item label="标题" required>
          <Input maxLength={80} value={draft?.title} placeholder="一句话说明" onChange={(event) => setDraft((prev) => prev && ({ ...prev, title: event.target.value }))} />
        </Form.Item>
        <Form.Item label="正文" required>
          <Input.TextArea rows={6} maxLength={2000} showCount value={draft?.content} placeholder="公告内容" onChange={(event) => setDraft((prev) => prev && ({ ...prev, content: event.target.value }))} />
        </Form.Item>
      </Form>
    </Modal>

    <Modal title={reading?.title} open={Boolean(reading)} footer={null} onCancel={() => setReading(null)}>
      <div className="announcement-meta">{reading?.author_name} · {format(reading?.updated_at, 'MM-DD HH:mm')}</div>
      <div className="announcement-full">{reading?.content}</div>
    </Modal>

    {data?.can_manage && <PublisherModal open={roleOpen} onClose={() => setRoleOpen(false)} />}
  </>;
}

function PublisherModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = AntApp.useApp();
  const query = useQuery({ queryKey: ['announcement-publishers'], queryFn: announcementApi.publishers, enabled: open });
  const [picked, setPicked] = useState<number[] | null>(null);
  const roles = query.data?.roles || [];
  const selected = picked ?? [
    ...roles.filter((role) => role.locked).map((role) => role.id),
    ...(query.data?.role_ids || []),
  ];
  const save = useMutation({
    mutationFn: () => announcementApi.updatePublishers(selected.filter((id) => !roles.find((role) => role.id === id)?.locked)),
    onSuccess: () => {
      message.success('可发公告的角色已更新');
      setPicked(null);
      onClose();
    },
  });

  return (
    <Modal
      title="可发公告的角色"
      open={open}
      confirmLoading={save.isPending}
      okButtonProps={{ disabled: query.isLoading || !query.data }}
      okText="保存"
      cancelText="取消"
      onCancel={() => { setPicked(null); onClose(); }}
      onOk={() => save.mutate()}
    >
      <p className="form-tip">超级管理员始终可以发布、编辑和删除。勾选的角色只能发布公告。</p>
      <Checkbox.Group className="announcement-roles" value={selected} onChange={(values) => setPicked(values as number[])}>
        {roles.map((role) => <RoleCheck key={role.id} role={role} />)}
      </Checkbox.Group>
    </Modal>
  );
}

function RoleCheck({ role }: { role: PublisherRole }) {
  return (
    <Checkbox value={role.id} disabled={role.locked}>
      {role.name}
      {role.remark ? <span className="subtle-text"> · {role.remark}</span> : null}
      {role.locked ? <span className="subtle-text"> · 始终可发</span> : null}
    </Checkbox>
  );
}
