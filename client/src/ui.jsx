import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

// App-wide toasts and confirm dialog, replacing the browser's alert() / confirm().
//   const { toast, confirm } = useUI();
//   toast("Student added")                  // success (default)
//   toast("Couldn't save", "error")
//   if (await confirm({ title, message, confirmText, danger: true })) { ... }

const UIContext = createContext(null);
let nextId = 1;

export function UIProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [dialog, setDialog] = useState(null); // { title, message, confirmText, danger, resolve }

  const dismiss = useCallback((id) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const toast = useCallback((message, type = "success") => {
    const id = nextId++;
    setToasts((t) => [...t.slice(-3), { id, message, type }]); // keep at most 4 on screen
    setTimeout(() => dismiss(id), type === "error" ? 6000 : 3500);
  }, [dismiss]);

  const confirm = useCallback(
    (opts) => new Promise((resolve) => setDialog({ confirmText: "Confirm", ...opts, resolve })),
    []
  );

  const close = (answer) => { dialog?.resolve(answer); setDialog(null); };

  return (
    <UIContext.Provider value={{ toast, confirm }}>
      {children}

      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.type}`}>
            <span>{t.message}</span>
            <button className="x" onClick={() => dismiss(t.id)} aria-label="Dismiss">×</button>
          </div>
        ))}
      </div>

      {dialog && <ConfirmDialog {...dialog} onAnswer={close} />}
    </UIContext.Provider>
  );
}

function ConfirmDialog({ title, message, confirmText, danger, onAnswer }) {
  const okRef = useRef(null);
  useEffect(() => {
    okRef.current?.focus();
    const onKey = (e) => { if (e.key === "Escape") onAnswer(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="modal-backdrop" onClick={() => onAnswer(false)}>
      <div className="modal confirm" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title"
        onClick={(e) => e.stopPropagation()}>
        <h2 id="confirm-title">{title}</h2>
        {message && <p>{message}</p>}
        <div className="buttons">
          <button className="secondary" onClick={() => onAnswer(false)}>Cancel</button>
          <button ref={okRef} className={danger ? "danger" : ""} onClick={() => onAnswer(true)}>{confirmText}</button>
        </div>
      </div>
    </div>
  );
}

export const useUI = () => useContext(UIContext);
