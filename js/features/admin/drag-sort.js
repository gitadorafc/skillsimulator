// つまみをドラッグして行を並び替える。マウスと指の両方に対応する。
// 動かしている間は一覧を変えず、入る場所に線を出す。離したときに onDrop を呼ぶ。
const EDGE = 64;       // 上下の端からこの距離に入ると、一覧を自動で送る
const MAX_SPEED = 16;  // 1コマで送る最大の量（px）

// container: スクロールする一覧
// getRows(handle): 並び替えの範囲になる行（動かす行も含む）。動かせないときは空の配列
// getLabel(row): 動かしている間に指のそばへ出す名前
// getTopInset(): 一覧の上に固定された見出しの高さ
// onDrop(row, previousRow, nextRow): 入る場所の前後の行。端なら null
export function enableDragSort(container, { getRows, getLabel, getTopInset = () => 0, onDrop }) {
  let drag = null;

  const createMark = className => {
    const element = document.createElement('div');
    element.className = className;
    // 色の変数が使えるよう、同じ画面の中に置く。
    (container.closest('.admin-modal, .admin-form-mask') || document.body).append(element);
    return element;
  };

  function getVisibleArea() {
    const { top, bottom, left } = container.getBoundingClientRect();
    return { top: top + getTopInset(), bottom, left, width: container.clientWidth };
  }

  function update() {
    const { rows, others, row, line, ghost, y } = drag;
    const area = getVisibleArea();
    const pointer = Math.min(Math.max(y, area.top), area.bottom);
    drag.index = others.filter(other => {
      const rect = other.getBoundingClientRect();
      return rect.top + rect.height / 2 < pointer;
    }).length;

    const next = others[drag.index];
    const edge = next ? next.getBoundingClientRect().top : others.at(-1).getBoundingClientRect().bottom;
    const isSamePlace = drag.index === rows.indexOf(row);
    line.hidden = isSamePlace || edge < area.top - 2 || edge > area.bottom + 2;
    line.style.top = `${edge}px`;
    line.style.left = `${area.left}px`;
    line.style.width = `${area.width}px`;
    ghost.style.top = `${y}px`;
    ghost.style.left = `${drag.x}px`;
  }

  function autoScroll() {
    if (!drag) return;
    const area = getVisibleArea();
    const up = area.top + EDGE - drag.y;
    const down = drag.y - (area.bottom - EDGE);
    const distance = up > 0 ? -up : down > 0 ? down : 0;
    if (distance) {
      container.scrollTop += Math.sign(distance) * Math.ceil(Math.min(1, Math.abs(distance) / EDGE) * MAX_SPEED);
      update();
    }
    drag.frame = requestAnimationFrame(autoScroll);
  }

  function stop(isDropped) {
    if (!drag) return;
    const { rows, others, row, index, line, ghost, frame, handle } = drag;
    drag = null;
    cancelAnimationFrame(frame);
    line.remove();
    ghost.remove();
    row.classList.remove('is-dragging');
    handle.removeEventListener('pointermove', onMove);
    handle.removeEventListener('pointerup', onUp);
    handle.removeEventListener('pointercancel', onCancel);
    handle.removeEventListener('lostpointercapture', onCancel);
    document.removeEventListener('keydown', onKeydown, true);
    if (isDropped && index !== rows.indexOf(row)) {
      onDrop(row, others[index - 1] ?? null, others[index] ?? null);
    }
  }

  const onMove = event => {
    if (event.pointerId !== drag?.pointerId) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    update();
  };
  const onUp = event => { if (event.pointerId === drag?.pointerId) stop(true); };
  const onCancel = () => stop(false);
  const onKeydown = event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    stop(false);
  };

  container.addEventListener('pointerdown', event => {
    const handle = event.target.closest('.admin-drag-handle');
    if (!handle || drag || event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    const rows = getRows(handle);
    const row = rows.find(item => item.contains(handle));
    if (!row || rows.length < 2) return;
    drag = {
      handle, row, rows, others: rows.filter(item => item !== row), index: rows.indexOf(row),
      pointerId: event.pointerId, x: event.clientX, y: event.clientY,
      line: createMark('admin-drag-line'), ghost: createMark('admin-drag-ghost')
    };
    drag.ghost.textContent = getLabel(row);
    row.classList.add('is-dragging');
    handle.setPointerCapture(event.pointerId);
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onCancel);
    handle.addEventListener('lostpointercapture', onCancel);
    document.addEventListener('keydown', onKeydown, true);
    update();
    drag.frame = requestAnimationFrame(autoScroll);
  });
}
