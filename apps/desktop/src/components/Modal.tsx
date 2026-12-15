import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Icon } from './Icon';

export function Modal({ title, children, onClose, wide = false, className = '', footer }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean; className?: string; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null); const titleId = useId();
  const origin = useRef<HTMLElement | null>(null);
  const originRecorded = useRef(false);
  useEffect(() => {
    const node = ref.current; if (!node) return;
    if (!originRecorded.current) {
      const active = document.activeElement;
      origin.current = active instanceof HTMLElement && !node.contains(active) ? active : null;
      originRecorded.current = true;
    }
    node.showModal();
    return () => {
      if (node.open) node.close();
      // StrictMode reopens this same node before the microtask. Only restore once
      // the actual dialog has closed/unmounted, after native focus handling ends.
      queueMicrotask(() => {
        if (node.isConnected && node.open) return;
        if (document.querySelector('dialog[open]')) return;
        if (origin.current?.isConnected) origin.current.focus({ preventScroll: true });
      });
    };
  }, []);
  return <dialog ref={ref} className={`modal ${wide ? 'modal-wide' : ''} ${footer ? 'modal-fixed-layout' : ''} ${className}`} aria-labelledby={titleId}
    onKeyDown={event => {
      if (event.key !== 'Tab' || !ref.current) return;
      const focusable = [...ref.current.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), summary, a[href], [tabindex]:not([tabindex="-1"])')]
        .filter(element => element.getClientRects().length > 0);
      const first = focusable[0]; const last = focusable.at(-1);
      if (!first || !last) { event.preventDefault(); ref.current.focus(); return; }
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === ref.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && active === last) { event.preventDefault(); first.focus(); }
    }}
    onCancel={event => { event.preventDefault(); onClose(); }}>
    <header className="modal-header"><h2 id={titleId}>{title}</h2><button className="icon-button" aria-label="닫기" onClick={onClose}><Icon name="close" /></button></header>
    {footer ? <><div className="modal-scroll-content" tabIndex={0} role="region" aria-label={`${title} 내용`}>{children}</div><footer className="modal-fixed-footer">{footer}</footer></> : children}
  </dialog>;
}
