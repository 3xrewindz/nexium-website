export interface ToastMessage {
  tone: "success" | "error" | "info";
  text: string;
}

export function Toast({
  message,
  onClose,
}: {
  message: ToastMessage | null;
  onClose: () => void;
}) {
  if (!message) return null;
  return (
    <div className={`toast toast-${message.tone}`} role="status">
      <span>{message.text}</span>
      <button type="button" onClick={onClose} aria-label="Dismiss">
        ×
      </button>
    </div>
  );
}
