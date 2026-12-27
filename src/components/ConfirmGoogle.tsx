"use client";
/**
 * D277: a remembered sign-in shows the founder's work after a page load, but approving still needs
 * Google in this page (UI-09, GC-A1). This is that click.
 */
export function ConfirmGoogle({ onConfirm, error }: { onConfirm: () => void; error: string | null }) {
  return (
    <div className="notice">
      <p className="wrap">To approve or send, confirm with Google that it is you.</p>
      <button type="button" className="btn btn-primary" data-contract="AUTH.google" onClick={onConfirm}>
        Confirm with Google
      </button>
      {error ? (
        <p role="alert" className="wrap">
          {error}
        </p>
      ) : null}
    </div>
  );
}
