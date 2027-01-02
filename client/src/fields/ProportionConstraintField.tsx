import { useEffect, useRef, type FocusEvent, type FormEvent, type ReactNode } from 'react';
import { useField } from '@silverstripe/admin';
import './ProportionConstraintField.css';

/** The two form keys that the container holds (specs/fields.md) */
type Side = 'Width' | 'Height';

type Props = {
  data: { ratio?: number; defaultWidth?: number };
  children: ReactNode;
};

const isGood = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 1;

const toSide = (target: EventTarget): [Side, HTMLInputElement] | null => {
  if (!(target instanceof HTMLInputElement)) {
    return null;
  }
  const { name } = target;
  return name === 'Width' || name === 'Height' ? [name, target] : null;
};

const scale = (value: number, factor: number) => Math.max(1, Math.round(value * factor));

/** Keeps the proportions of a picture while the user types its width or height */
const ProportionConstraintField = ({ data, children }: Props) => {
  const width = useField('Width');
  const height = useField('Height');
  const fields = { Width: width, Height: height };
  const lastGood = useRef<Partial<Record<Side, number>>>({});
  const isTyped = useRef<Partial<Record<Side, boolean>>>({});
  const isReadOnly = Boolean(width.schema?.readOnly || height.schema?.readOnly);
  const { ratio, defaultWidth } = data;

  // A bad value that is not dirty and not typed comes from a reset, which drops what came before it
  const remember = (side: Side, value: unknown, isDirty: boolean) => {
    if (isGood(value)) {
      lastGood.current[side] = value;
    } else if (!isDirty && !isTyped.current[side]) {
      delete lastGood.current[side];
    }
    isTyped.current[side] = false;
  };
  useEffect(() => remember('Width', width.value, width.isDirty), [width.value, width.isDirty]);
  useEffect(() => remember('Height', height.value, height.isDirty), [height.value, height.isDirty]);

  // The events bubble from the inputs, so a value that the form sets does not come here
  const handleChange = (event: FormEvent) => {
    const typed = toSide(event.target);
    if (!typed) {
      return;
    }
    const [side, input] = typed;
    // Only a change of the value runs the effect that clears the mark, so no other key may set it
    isTyped.current[side] = !Object.is(
      input.value === '' ? null : Number(input.value),
      fields[side].value,
    );
    if (isReadOnly || !ratio) {
      return;
    }
    const value = Number(input.value);
    if (!isGood(value)) {
      return;
    }
    if (side === 'Width') {
      height.onChange(scale(value, 1 / ratio));
    } else {
      width.onChange(scale(value, ratio));
    }
  };

  const handleBlur = (event: FocusEvent) => {
    const left = toSide(event.target);
    if (!left || isReadOnly || isGood(Number(left[1].value))) {
      return;
    }
    if (ratio && defaultWidth) {
      width.onChange(defaultWidth);
      height.onChange(scale(defaultWidth, 1 / ratio));
      return;
    }
    const field = fields[left[0]];
    const previous = lastGood.current[left[0]] ?? null;
    // An empty field with nothing to go back to stays as it is, so the form stays clean
    if (previous !== null || (field.value !== null && field.value !== '')) {
      field.onChange(previous);
    }
  };

  return (
    <div className="proportion-constraint-field" onChange={handleChange} onBlur={handleBlur}>
      {children}
    </div>
  );
};

export default ProportionConstraintField;
