import { createPortal } from 'react-dom';
import { useStore } from '../store/store';
import { rs, useT } from './i18n';
import { EstimateBody } from './Screens';

/** Full-screen popup: the estimate, with each item's count and an editable rate on the same row. */
export function EstimateModal({ onClose }: { onClose: () => void }) {
  const t = useT();
  const total = useStore((s) => s.result.finalTotal);
  return createPortal(
    <div className="modal" role="dialog" aria-label={t('estimate')}>
      <header className="modal-head">
        <span />
        <b>{t('estimate')}</b>
        <button type="button" className="modal-x" onClick={onClose} aria-label="close">
          ×
        </button>
      </header>
      <EstimateBody onShowIn3D={onClose} />
      <footer className="modal-foot" dir="ltr">
        {t('finalFigure')}: <b>{rs(total)}</b>
      </footer>
    </div>,
    document.body,
  );
}
