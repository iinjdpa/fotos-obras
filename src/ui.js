/**
 * Utilidades de interfaz: constructor de nodos, avisos flotantes y hojas
 * modales reutilizables.
 */

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === false || value === null || value === undefined) continue;
    if (key === 'class') el.className = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (value === true) el.setAttribute(key, '');
    else el.setAttribute(key, value);
  }
  for (const kid of kids.flat(3)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export function toast(message, { kind = '', timeout = 3400, action = null } = {}) {
  const box = document.getElementById('toasts');
  if (!box) return null;
  const el = h(
    'div',
    { class: `toast ${kind}`, role: 'status' },
    h('span', {}, message),
    action
      ? h('button', {
          class: 'toast-action',
          type: 'button',
          onclick: () => {
            action.run();
            el.remove();
          },
        }, action.label)
      : null,
  );
  box.append(el);
  while (box.children.length > 3) box.firstChild.remove();
  const timer = setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 300);
  }, timeout);
  return {
    close() {
      clearTimeout(timer);
      el.remove();
    },
  };
}

/**
 * Crea y abre una hoja modal.
 * Devuelve { dialog, body, close, done }.
 * `done` se resuelve con el valor de cierre.
 */
export function dialog({ title = '', content = null, actions = [], className = '', onClose = null } = {}) {
  const dlg = document.createElement('dialog');
  dlg.className = `sheet ${className}`.trim();

  let closed = false;
  let settle = () => {};

  const close = (value = null) => {
    if (closed) return;
    closed = true;
    try {
      dlg.close();
    } catch {
      /* ya cerrado */
    }
    dlg.remove();
    settle(value);
    try {
      onClose?.(value);
    } catch {
      /* el cierre no debe fallar por un oyente */
    }
  };

  const head = h(
    'header',
    { class: 'sheet-head' },
    h('h2', {}, title),
    h('button', { class: 'icon-btn', type: 'button', onclick: () => close(null), 'aria-label': 'Cerrar', title: 'Cerrar' }, '✕'),
  );

  const body = h('div', { class: 'sheet-body' }, content || '');

  const foot = actions.length
    ? h(
        'footer',
        { class: 'sheet-foot' },
        ...actions.map((action) =>
          h(
            'button',
            {
              class: `btn ${action.kind || ''}`.trim(),
              type: 'button',
              onclick: async () => {
                if (action.busy) return;
                try {
                  const result = await action.onClick?.(dlg);
                  if (result !== false) close(result === undefined ? null : result);
                } catch (error) {
                  toast(error?.message || 'Error inesperado', { kind: 'error' });
                }
              },
            },
            action.label,
          ),
        ),
      )
    : null;

  dlg.append(head, body, foot || '');
  dlg.addEventListener('cancel', (event) => {
    event.preventDefault();
    close(null);
  });

  const done = new Promise((resolve) => {
    settle = resolve;
  });

  document.body.append(dlg);
  dlg.showModal();
  return { dialog: dlg, body, close, done };
}

export function confirmDialog(message, { okLabel = 'Confirmar', cancelLabel = 'Cancelar', danger = true } = {}) {
  return dialog({
    title: 'Confirmar',
    content: h('p', { class: 'confirm-text' }, message),
    actions: [
      { label: cancelLabel, kind: 'ghost' },
      { label: okLabel, kind: danger ? 'danger' : 'primary', onClick: () => true },
    ],
  }).done.then(Boolean);
}
