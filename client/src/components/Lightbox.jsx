import { useEffect, useState } from "react";
import { API } from "../api";

// Full-screen photo viewer with previous / next (buttons, arrow keys, swipe).
export default function Lightbox({ photos, start = 0, title, onClose }) {
  const [i, setI] = useState(start);
  const [touchX, setTouchX] = useState(null);
  const n = photos.length;
  const go = (d) => setI((x) => (x + d + n) % n);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [n]);

  const src = (p) => (p.startsWith("blob:") ? p : API + p);

  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={`Photos of ${title}`} onClick={onClose}
      onTouchStart={(e) => setTouchX(e.touches[0].clientX)}
      onTouchEnd={(e) => {
        if (touchX === null) return;
        const dx = e.changedTouches[0].clientX - touchX;
        if (Math.abs(dx) > 40) go(dx < 0 ? 1 : -1);
        setTouchX(null);
      }}>
      <button className="lb-close" onClick={onClose} aria-label="Close">×</button>
      <img src={src(photos[i])} alt={`${title} — photo ${i + 1} of ${n}`} onClick={(e) => e.stopPropagation()} />
      {n > 1 && (
        <>
          <button className="lb-prev" onClick={(e) => { e.stopPropagation(); go(-1); }} aria-label="Previous photo">‹</button>
          <button className="lb-next" onClick={(e) => { e.stopPropagation(); go(1); }} aria-label="Next photo">›</button>
          <div className="lb-dots" onClick={(e) => e.stopPropagation()}>
            {photos.map((p, k) => (
              <button key={p} className={k === i ? "on" : ""} onClick={() => setI(k)} aria-label={`Photo ${k + 1}`} />
            ))}
          </div>
        </>
      )}
      <p className="lb-caption">{title}{n > 1 && ` · ${i + 1} / ${n}`}</p>
    </div>
  );
}
