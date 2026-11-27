import { useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

interface DragState {
  rows: HTMLTableRowElement[];
  from: number;
  to: number;
  startY: number;
  height: number;
  tops: number[];
}

function clearMotion(rows: HTMLTableRowElement[]) {
  rows.forEach((row) => {
    row.style.transform = '';
    row.classList.remove('row-follow');
  });
  document.body.classList.remove('row-follow-active');
}

function targetIndex(tops: number[], from: number, height: number, y: number) {
  let to = from;
  if (y >= tops[from] + height / 2) {
    for (let index = from + 1; index < tops.length; index += 1) {
      if (y > tops[index] + height / 2) to = index;
      else break;
    }
    return to;
  }
  for (let index = from - 1; index >= 0; index -= 1) {
    if (y < tops[index] + height / 2) to = index;
    else break;
  }
  return to;
}

/** 按下后整行跟着指针走，其它行让出最新位置。松开左键后把起止下标交给调用方保存。 */
export function useRowFollowDrag(onDrop: (from: number, to: number) => void) {
  const drag = useRef<DragState | null>(null);
  const dropRef = useRef(onDrop);
  dropRef.current = onDrop;

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0) return;
    const row = event.currentTarget.closest('tr');
    const body = row?.parentElement;
    if (!row || !body) return;
    const rows = [...body.querySelectorAll(':scope > tr[data-row-key]')] as HTMLTableRowElement[];
    const from = rows.indexOf(row);
    if (from < 0) return;
    event.preventDefault();
    event.stopPropagation();
    row.classList.add('row-follow');
    document.body.classList.add('row-follow-active');
    drag.current = {
      rows,
      from,
      to: from,
      startY: event.clientY,
      height: row.getBoundingClientRect().height,
      tops: rows.map((item) => item.getBoundingClientRect().top),
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const state = drag.current;
    if (!state) return;
    const { rows, from, height, tops, startY } = state;
    const to = targetIndex(tops, from, height, event.clientY);
    state.to = to;
    rows.forEach((row, index) => {
      if (index === from) {
        row.style.transform = `translateY(${event.clientY - startY}px)`;
        return;
      }
      let shift = 0;
      if (from < to && index > from && index <= to) shift = -height;
      if (to < from && index >= to && index < from) shift = height;
      row.style.transform = shift ? `translateY(${shift}px)` : '';
    });
  };

  const finish = (event: ReactPointerEvent<HTMLElement>) => {
    const state = drag.current;
    if (!state) return;
    drag.current = null;
    const { rows, from, to } = state;
    clearMotion(rows);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (from !== to) dropRef.current(from, to);
  };

  return { onPointerDown, onPointerMove, onPointerUp: finish, onPointerCancel: finish };
}

export function moveItem<T>(list: T[], from: number, to: number) {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list;
  const next = list.slice();
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}
