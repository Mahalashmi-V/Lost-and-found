// Face recognition helpers (admin face sign-in).
// The library (~1.5 MB) and models (~7 MB) are only downloaded when a face scan starts.

let ready = null;

export function loadFace() {
  if (!ready)
    ready = (async () => {
      const faceapi = await import("@vladmandic/face-api");
      try { await faceapi.tf.setBackend("webgl"); } catch { await faceapi.tf.setBackend("cpu"); }
      await faceapi.tf.ready();
      const url = "/face-models";
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(url),
        faceapi.nets.faceLandmark68Net.loadFromUri(url),
        faceapi.nets.faceRecognitionNet.loadFromUri(url),
      ]);
      // Warm-up: the graphics card compiles its programs on the first run, which can take
      // several seconds on slower laptops. Do it now, not while the admin looks at the camera.
      const blank = document.createElement("canvas");
      blank.width = 160; blank.height = 160;
      blank.getContext("2d").fillRect(0, 0, 160, 160);
      await faceapi.detectAllFaces(blank, new faceapi.TinyFaceDetectorOptions({ inputSize: 160 })).withFaceLandmarks();
      await faceapi.computeFaceDescriptor(blank);
      return faceapi;
    })().catch((e) => { ready = null; throw e; });
  return ready;
}

// All faces in the current video frame, each with landmarks and a 128-number descriptor
export async function scanFrame(faceapi, video) {
  const opts = new faceapi.TinyFaceDetectorOptions({ inputSize: 320, scoreThreshold: 0.5 });
  return faceapi.detectAllFaces(video, opts).withFaceLandmarks().withFaceDescriptors();
}

// Eye aspect ratio: tall when the eye is open, close to zero when it blinks
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const ear = (e) => (dist(e[1], e[5]) + dist(e[2], e[4])) / (2 * dist(e[0], e[3]));
export const eyeOpenness = (landmarks) => (ear(landmarks.getLeftEye()) + ear(landmarks.getRightEye())) / 2;

// Blink detector: learns how open this person's eyes normally are, then waits for
// the eyes to close and open again. A printed photo can't do that.
export function blinkDetector() {
  let open = 0, closed = false;
  return (value) => {
    open = Math.max(open * 0.98, value);           // slowly-adapting "eyes open" level
    if (open < 0.18) return false;                  // not enough to go on yet
    if (!closed && value < open * 0.68) closed = true;
    else if (closed && value > open * 0.85) return true;  // closed, then open again = blink
    return false;
  };
}
