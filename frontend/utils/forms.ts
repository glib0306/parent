import type { FieldError, FieldValues, Path, RegisterOptions, UseFormRegister } from 'react-hook-form';
import type { ApiError } from '@/services/api';

/** Adapts react-hook-form's register() to MUI TextField (inputRef instead of ref). */
export function muiField<T extends FieldValues>(
  register: UseFormRegister<T>,
  name: Path<T>,
  options?: RegisterOptions<T, Path<T>>,
) {
  const { ref, ...rest } = register(name, options);
  return { ...rest, inputRef: ref, id: `field-${String(name).replace(/\./g, '-')}` };
}

/** error / helperText props for a TextField from a react-hook-form FieldError. */
export function fieldState(err: FieldError | undefined, hint?: string) {
  return { error: Boolean(err), helperText: err ? err.message || 'Invalid value' : hint };
}

/** Pushes API VALIDATION_ERROR details into the form's field errors. Returns true if any matched. */
export function applyApiErrors<T extends FieldValues>(
  err: ApiError,
  setError: (name: Path<T>, error: { type: string; message: string }) => void,
  fields: string[],
): boolean {
  let matched = false;
  err.details.forEach((d) => {
    if (fields.indexOf(d.path) !== -1) {
      setError(d.path as Path<T>, { type: 'server', message: d.message });
      matched = true;
    }
  });
  return matched;
}
