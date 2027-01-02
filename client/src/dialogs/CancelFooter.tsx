import { _t, DialogFooter } from '@silverstripe/admin';

const CancelFooter = ({ onClose }: { onClose: () => void }) => (
  <DialogFooter>
    <button type="button" className="btn btn-secondary" onClick={onClose}>
      {_t('Admin.CANCEL', 'Cancel')}
    </button>
  </DialogFooter>
);

export default CancelFooter;
