import { useEffect, useId, useRef, useState } from 'react';
import {
  _t,
  ApiTreePicker,
  DialogBody,
  DialogFooter,
  getApiUrl,
  inject,
  sendBatch,
  sprintf,
  toast,
  useList,
  useQueryClient,
} from '@silverstripe/admin';
import type { BatchAnswer } from '@silverstripe/admin';
import { canMove } from '../../lib/canMove';
import { getFileQuery, useFile } from '../../lib/useFile';
import { FOLDER_CLASS } from '../FileBrowser/types';

type MoveDialogProps = {
  /** The checked rows, of which the dialog moves those that may be edited */
  rows: readonly NonNullable<ReturnType<typeof useList>['data']>['items'][number][];
  /** The folder that the choice starts at, 0 for the top level */
  folder: { ID: number; Title: string };
  onMoved: (answer: BatchAnswer) => void;
  onClose: () => void;
};

/** Chooses the folder that the checked rows move to, and moves them */
const MoveDialog = ({ rows, folder, onMoved, onClose }: MoveDialogProps) => {
  const [target, setTarget] = useState(folder.ID);
  const [error, setError] = useState<string | null>(null);
  const [isMoving, setIsMoving] = useState(false);
  const isSending = useRef(false);
  const isMounted = useRef(true);
  const queryClient = useQueryClient();
  const pickerId = useId();
  const { data: targetFolder } = useFile(target === 0 ? null : target);
  const listUrl = `${getApiUrl()}/assets/files`;
  const movable = rows.filter(canMove);
  const leftOut = rows.length - movable.length;
  const topLevelTitle = _t('AssetAdmin.FILES', 'Files');
  const folderTitle = target === folder.ID && folder.Title !== '' ? folder.Title : undefined;
  const knownTitle = targetFolder?.meta.title ?? folderTitle;

  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
    };
  }, []);

  const move = async () => {
    if (isSending.current) {
      return;
    }
    isSending.current = true;
    setIsMoving(true);
    setError(null);
    try {
      const title =
        target === 0
          ? topLevelTitle
          : (knownTitle ?? (await queryClient.fetchQuery(getFileQuery(target)))?.meta.title ?? '');
      const answer = await sendBatch({
        listUrl,
        name: 'move',
        rows: movable,
        body: { ParentID: target },
        // `sendBatch()` fills in the number
        result: sprintf(_t('AssetAdmin.MOVED_ITEMS_TO', 'Moved %s item(s) to %s'), '{num}', title),
      });
      onMoved(answer);
      if (isMounted.current) {
        onClose();
      }
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : String(failure);
      // A dialog that the user closed cannot show it
      if (isMounted.current) {
        setError(message);
      } else {
        toast(message);
      }
    } finally {
      isSending.current = false;
      if (isMounted.current) {
        setIsMoving(false);
      }
    }
  };

  const pickerLabel = _t('AssetAdmin.CHOOSE_FOLDER', 'Choose a folder');

  return (
    <>
      <DialogBody>
        {error !== null && (
          <p className="alert alert-danger" role="alert">
            {error}
          </p>
        )}
        <label htmlFor={pickerId}>{pickerLabel}</label>
        <ApiTreePicker
          id={pickerId}
          name="ParentID"
          title={pickerLabel}
          type="custom"
          schemaType="Custom"
          component={null}
          fieldClass="ApiTreePicker"
          holderId={`${pickerId}-holder`}
          description={null}
          rightTitle={null}
          leftTitle={null}
          extraClass=""
          autoFocus={false}
          attributes={{}}
          data={{
            picker: {
              kind: 'tree',
              list: listUrl,
              filter: { ClassName: FOLDER_CLASS },
              multiple: false,
              selected:
                target !== 0 && knownTitle !== undefined ? [{ ID: target, Title: knownTitle }] : [],
            },
          }}
          value={target}
          onChange={(value) => setTarget(Number(value))}
          onBlur={() => undefined}
          message={null}
          readOnly={false}
          disabled={false}
          describedBy={undefined}
        />
        {leftOut > 0 && (
          <p>
            {inject(
              _t(
                'AssetAdmin.BULK_ACTIONS_LEFT_OUT',
                '{count} of them do not allow this action and are left out.',
              ),
              { count: String(leftOut) },
            )}
          </p>
        )}
      </DialogBody>
      <DialogFooter>
        {/* Not `disabled`, so the button keeps the focus while the move runs */}
        <button
          type="button"
          className="btn btn-primary"
          aria-disabled={isMoving ? true : undefined}
          aria-busy={isMoving ? true : undefined}
          onClick={() => void move()}
        >
          {_t('AssetAdmin.BULK_ACTIONS_MOVE', 'Move')}
        </button>
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          {_t('Admin.CANCEL', 'Cancel')}
        </button>
      </DialogFooter>
    </>
  );
};

export default MoveDialog;
