import { useState } from 'react';
import { App as AntApp, Button, Modal } from 'antd';
import type { GroupContact } from '@/api/suppliers';
import { copyText } from './copyText';

export default function ContactsButton({ contacts, remark }: { contacts: GroupContact[]; remark?: string }) {
  const { message } = AntApp.useApp();
  const [open, setOpen] = useState(false);
  const note = remark?.trim() || '';
  if (!contacts.length && !note) return <span className="subtle-text">—</span>;

  const copy = async (text: string) => {
    if (!text) return;
    try {
      await copyText(text);
      message.success('已复制');
    } catch {
      message.error('复制失败');
    }
  };

  return <>
    <Button type="link" size="small" style={{ padding: 0 }} onClick={() => setOpen(true)}>查看（{contacts.length}）</Button>
    <Modal title="联系方式" open={open} onCancel={() => setOpen(false)} footer={null} destroyOnClose>
      {note && (
        <button type="button" className="copy-hit contact-view-remark" onClick={() => copy(note)}>{note}</button>
      )}
      {contacts.map((contact) => (
        <div key={contact.id} className="contact-view-row">
          <span>{contact.label}</span>
          <button type="button" className="copy-hit" onClick={() => copy(contact.value)}>{contact.value}</button>
          {contact.note
            ? <button type="button" className="copy-hit" onClick={() => copy(contact.note)}>{contact.note}</button>
            : <span className="subtle-text">—</span>}
        </div>
      ))}
    </Modal>
  </>;
}
