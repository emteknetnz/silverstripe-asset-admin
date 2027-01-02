import { useEffect, useRef, useState } from 'react';
import { _t, DialogBody, RecordlessForm } from '@silverstripe/admin';
import type { InsertMediaDialogProps } from './InsertMediaDialog';
import './InsertEmbedDialog.css';

const ADDRESS_FORM = 'editor-embed-url';
const PLACEMENT_FORM = 'editor-embed';

/** The facts of the media as a form context, which takes no empty text */
const toContext = (facts: Record<string, unknown>): Record<string, string> =>
  Object.fromEntries(
    Object.entries(facts)
      .filter(
        ([, value]) => typeof value === 'number' || (typeof value === 'string' && value !== ''),
      )
      .map(([key, value]) => [key, String(value)]),
  );

/** Puts media of another site into the content (specs/editor.md, "The dialog for an embed") */
const InsertEmbedDialog = ({ values, onInsert, onClose }: InsertMediaDialogProps) => {
  // null is the step of the address
  const [context, setContext] = useState(() =>
    values
      ? toContext({
          url: values.Url,
          thumbnail: values.PreviewUrl,
          width: values.Width,
          height: values.Height,
        })
      : null,
  );
  const stepRef = useRef<HTMLDivElement>(null);
  const shownRef = useRef(context);

  // The button that had the focus goes away with its step. A control outside the dialog keeps it
  useEffect(() => {
    if (shownRef.current === context) {
      return;
    }
    shownRef.current = context;
    const focused = document.activeElement;
    if (focused === document.body || stepRef.current?.contains(focused)) {
      stepRef.current?.focus();
    }
  }, [context]);

  const handlePlace = (
    formValues: Record<string, unknown>,
    attributes: Record<string, string | number>,
  ) => {
    onInsert(
      { ...formValues, Url: context?.url, PreviewUrl: context?.thumbnail ?? '' },
      attributes,
    );
    onClose();
  };

  return (
    <div ref={stepRef} tabIndex={-1}>
      {context === null ? (
        <RecordlessForm
          name={ADDRESS_FORM}
          submitLabel={_t('AssetAdmin.ADD_MEDIA', 'Add media')}
          onSubmit={(_formValues, attributes) => setContext(toContext(attributes))}
          onCancel={onClose}
        />
      ) : (
        <>
          {context.thumbnail && (
            <DialogBody>
              <img className="insert-embed__preview" src={context.thumbnail} alt={''} />
            </DialogBody>
          )}
          <RecordlessForm
            name={PLACEMENT_FORM}
            context={context}
            values={
              values
                ? {
                    CaptionText: values.CaptionText,
                    Placement: values.Placement,
                    Width: values.Width,
                    Height: values.Height,
                  }
                : undefined
            }
            submitLabel={_t('AssetAdmin.INSERT_MEDIA', 'Insert media')}
            onSubmit={handlePlace}
            onCancel={onClose}
          />
        </>
      )}
    </div>
  );
};

export default InsertEmbedDialog;
