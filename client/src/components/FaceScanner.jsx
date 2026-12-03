import { useEffect, useRef, useState } from "react";
import { ScanFace, RotateCcw, CameraOff } from "lucide-react";
import { loadFace, scanFrame, eyeOpenness, blinkDetector } from "../face";

// Camera view that recognises one face.
//  mode="verify": after a blink, returns one face descriptor (sign-in)
//  mode="enroll": after a blink, returns several descriptors taken over a few seconds (set-up)
// Nothing leaves the browser except the descriptor numbers; no photo is taken or sent.
const ENROL_SAMPLES = 5;
const TIMEOUT_MS = 40_000;

export default function FaceScanner({ mode = "verify", onResult, busy = false }) {
  const video = useRef(null);
  const [status, setStatus] = useState("Starting the camera…");
  const [phase, setPhase] = useState("loading"); // loading | look | blink | hold | done | error
  const [attempt, setAttempt] = useState(0);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    let stream, stopped = false, timer;
    const stop = () => { stopped = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };

    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error(), { name: "NoCamera" });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
        if (stopped) return stop();
        video.current.srcObject = stream;
        await video.current.play();
        setStatus("Preparing face recognition… (the first time can take a few seconds)");
        const faceapi = await loadFace();
        if (stopped) return;

        const blinked = blinkDetector();
        const started = Date.now();
        let sawBlink = false, samples = [], lastSample = 0;
        setPhase("look");

        const tick = async () => {
          if (stopped) return;
          if (Date.now() - started > TIMEOUT_MS) {
            setPhase("error"); setStatus(sawBlink ? "Couldn't get a clear scan. Try again in better light." : "No blink seen. Try again, and blink normally when asked.");
            return stop();
          }
          const faces = await scanFrame(faceapi, video.current);
          if (stopped) return;
          if (faces.length === 0) { setPhase(sawBlink ? "hold" : "look"); setStatus("Move your face into the circle"); }
          else if (faces.length > 1) { setStatus("Only one face please"); }
          else {
            const f = faces[0];
            const openness = eyeOpenness(f.landmarks);
            const small = f.detection.box.width < video.current.videoWidth * 0.22;
            if (small) setStatus("Come a little closer");
            else if (!sawBlink) {
              setPhase("blink"); setStatus("Now blink");
              if (blinked(openness)) sawBlink = true;
            } else if (Date.now() - lastSample > (mode === "enroll" ? 350 : 0)) {
              setPhase("hold");
              setStatus(mode === "enroll" ? "Hold still… turn your head very slightly" : "Hold still…");
              samples.push(Array.from(f.descriptor));
              lastSample = Date.now();
              const need = mode === "enroll" ? ENROL_SAMPLES : 1;
              setProgress(samples.length / need);
              if (samples.length >= need) {
                setPhase("done"); setStatus(mode === "enroll" ? "Face captured" : "Checking…");
                stop();
                onResult(mode === "enroll" ? samples : samples[0]);
                return;
              }
            }
          }
          timer = setTimeout(tick, 80);
        };
        tick();
      } catch (e) {
        setPhase("error");
        setStatus(
          e.name === "NotAllowedError" ? "Camera access was blocked. Allow the camera for this site and try again."
          : e.name === "NotFoundError" || e.name === "NoCamera" ? "No camera found on this device."
          : e.name === "NotReadableError" ? "The camera is being used by another app."
          : "Face recognition couldn't start. Check your connection and try again.");
        stop();
      }
    })();
    return stop;
  }, [attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className={`face-scanner ${phase}`}>
      <div className="face-frame" style={{ "--p": progress }}>
        <video ref={video} playsInline muted aria-label="Camera preview" />
        {phase === "error" && <div className="face-overlay"><CameraOff size={36} /></div>}
        {phase === "loading" && <div className="face-overlay"><ScanFace size={36} className="pulse" /></div>}
      </div>
      <p className="face-status" role="status" aria-live="polite">{busy ? "Checking…" : status}</p>
      {phase === "error" && (
        <button type="button" className="secondary" onClick={() => { setProgress(0); setStatus("Starting the camera…"); setPhase("loading"); setAttempt((n) => n + 1); }}>
          <RotateCcw size={16} /> Try again
        </button>
      )}
    </div>
  );
}
