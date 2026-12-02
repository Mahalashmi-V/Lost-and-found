import { useState } from "react";
import { Link } from "react-router-dom";
import api, { errMsg } from "../api";
import { useSession } from "../session";
import { useEscape } from "../format";

// Modal where a logged-in student requests an item and proves ownership.
export default function ClaimForm({ item, onClose, reportId }) {
  const { session } = useSession();
  const [proof, setProof] = useState("");
  const [status, setStatus] = useState({ sending: false, error: "", done: "" });
  useEscape(onClose);

  const submit = async (e) => {
    e.preventDefault();
    setStatus({ sending: true, error: "", done: "" });
    try {
      const { data } = await api.post("/claims", { itemId: item._id, proof, reportId });
      setStatus({ sending: false, error: "", done: data.message });
    } catch (err) {
      setStatus({ sending: false, error: errMsg(err, "Could not submit your claim. Please try again."), done: "" });
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="Close">×</button>
        <h2>Claim: {item.title}</h2>

        {status.done ? (
          <>
            <p className="success">{status.done}</p>
            <Link to="/dashboard"><button>Go to my dashboard</button></Link>
            <button className="secondary" onClick={onClose}>Done</button>
          </>
        ) : (
          <form className="form bare" onSubmit={submit}>
            <p className="muted">Claiming as <b>{session?.name}</b> ({session?.memberId})</p>
            <label>
              Proof of ownership
              <textarea
                required autoFocus minLength={10} maxLength={1000} rows={5}
                placeholder="Describe details only the owner would know: contents, marks, stickers, lock screen, serial number..."
                value={proof}
                onChange={(e) => setProof(e.target.value)}
              />
            </label>
            {status.error && <p className="error">{status.error}</p>}
            <button disabled={status.sending}>{status.sending ? "Submitting..." : "Submit claim"}</button>
          </form>
        )}
      </div>
    </div>
  );
}
