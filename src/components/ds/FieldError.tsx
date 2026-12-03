/**
 * A form error linked to its field (UI-78). It renders with a stable id ("{fieldId}-error")
 * and carries aria-invalid + aria-describedby so the field and its error are announced
 * together and the error can be focused.
 */
export function FieldError({ fieldId, message }: { fieldId: string; message: string }) {
  const errorId = `${fieldId}-error`;
  return (
    <p
      id={errorId}
      className="field-error"
      role="alert"
      aria-invalid="true"
      aria-describedby={errorId}
    >
      {message}
    </p>
  );
}
