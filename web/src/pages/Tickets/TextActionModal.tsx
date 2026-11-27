import { useEffect, useState } from 'react';
import { Input, Modal } from 'antd';

export interface TextAction {
  title: string;
  okText: string;
  placeholder: string;
  required?: boolean;
  danger?: boolean;
  run: (content: string) => Promise<unknown>;
}

/** 通用文本操作弹窗：标记完成、确认完成、未解决、补充说明、催办 */
export default function TextActionModal({ action, onClose }: { action: TextAction | null; onClose: () => void }) {
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  useEffect(() => { setText(''); }, [action]);
  const submit = async () => {
    if (!action) return;
    setLoading(true);
    try {
      await action.run(text.trim());
      onClose();
    } finally {
      setLoading(false);
    }
  };
  return (
    <Modal title={action?.title} open={Boolean(action)} onCancel={onClose} onOk={submit} confirmLoading={loading}
      okText={action?.okText} okButtonProps={{ danger: action?.danger, disabled: Boolean(action?.required && !text.trim()) }}>
      <Input.TextArea rows={4} maxLength={2000} showCount value={text} autoFocus
        placeholder={action?.placeholder} onChange={(e) => setText(e.target.value)} />
    </Modal>
  );
}
