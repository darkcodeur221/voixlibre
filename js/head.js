// Pointage par la tête : caméra frontale + MediaPipe Face Landmarker, tout dans le navigateur.
// Aucune image n'est enregistrée ni envoyée. Le modèle est téléchargé une fois puis mis en cache.

const VERSION = '0.10.14';
const LIB = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/vision_bundle.mjs`;
const WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

export class HeadTracker {
  constructor(onPose) {
    this.onPose = onPose;
    this.video = null;
    this.stream = null;
    this.landmarker = null;
    this.running = false;
    this.lastTime = -1;
  }

  async start() {
    if (this.running) return;
    this.running = true;
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false,
    });
    const video = document.createElement('video');
    video.playsInline = true; video.muted = true; video.autoplay = true;
    video.srcObject = this.stream;
    await video.play();
    this.video = video;

    const { FaceLandmarker, FilesetResolver } = await import(LIB);
    const fileset = await FilesetResolver.forVisionTasks(WASM);
    const options = (delegate) => ({
      baseOptions: { modelAssetPath: MODEL, delegate },
      runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true,
    });
    try {
      this.landmarker = await FaceLandmarker.createFromOptions(fileset, options('GPU'));
    } catch {
      this.landmarker = await FaceLandmarker.createFromOptions(fileset, options('CPU'));
    }
    if (!this.running) { this.stop(); return; }
    this.#loop();
  }

  #loop = () => {
    if (!this.running || !this.landmarker || !this.video) return;
    const t = this.video.currentTime;
    if (t !== this.lastTime && this.video.readyState >= 2) {
      this.lastTime = t;
      const res = this.landmarker.detectForVideo(this.video, performance.now());
      const lm = res.faceLandmarks?.[0];
      if (!lm) this.onPose(null);
      else {
        // Position du nez relative au visage : robuste et sans calcul 3D.
        const nose = lm[1], left = lm[234], right = lm[454], top = lm[10], chin = lm[152];
        const width = Math.abs(right.x - left.x) || 1e-3;
        const height = Math.abs(chin.y - top.y) || 1e-3;
        const dx = (nose.x - (left.x + right.x) / 2) / width;
        const dy = (nose.y - (top.y + chin.y) / 2) / height;
        const cats = res.faceBlendshapes?.[0]?.categories ?? [];
        const score = (n) => cats.find((c) => c.categoryName === n)?.score ?? 0;
        const eyesClosed = score('eyeBlinkLeft') > 0.5 && score('eyeBlinkRight') > 0.5;
        this.onPose({ dx, dy, eyesClosed });
      }
    }
    requestAnimationFrame(this.#loop);
  };

  stop() {
    this.running = false;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.landmarker?.close?.();
    this.landmarker = null;
    this.video = null;
  }
}

/** Souris « tête » : lissage, fixation (dwell) et clignement long. */
export class HeadPointer {
  constructor(onMove) {
    this.onMove = onMove;
    this.pointer = null;
    this.center = null;
    this.dwellEl = null;
    this.dwellStart = 0;
    this.cooldownUntil = 0;
    this.closedSince = 0;
    this.faceVisible = false;
  }

  recalibrate() { this.center = null; }

  update(pose, settings) {
    const W = window.innerWidth, H = window.innerHeight;
    if (!pose) { this.faceVisible = false; this.dwellEl = null; this.onMove(this.pointer, 0, null); return; }
    this.faceVisible = true;
    this.center ??= { dx: pose.dx, dy: pose.dy };
    let x = (pose.dx - this.center.dx) / 0.18;
    if (!settings.headInvertX) x = -x; // l'image de la caméra frontale est en miroir
    const y = (pose.dy - this.center.dy) / 0.12;
    const raw = {
      x: Math.min(W, Math.max(0, W / 2 + x * W / 2 * settings.headGain)),
      y: Math.min(H, Math.max(0, H / 2 + y * H / 2 * settings.headGain)),
    };
    const prev = this.pointer ?? raw;
    this.pointer = { x: prev.x + (raw.x - prev.x) * 0.35, y: prev.y + (raw.y - prev.y) * 0.35 };

    const now = performance.now();
    const hit = document.elementFromPoint(this.pointer.x, this.pointer.y)?.closest('[data-target]') ?? null;
    if (now < this.cooldownUntil) { this.onMove(this.pointer, 0, hit); return; }

    if (settings.blinkSelect && pose.eyesClosed) {
      this.closedSince ||= now;
      if (now - this.closedSince >= 500 && hit) { this.#fire(hit, now); this.closedSince = 0; return; }
    } else this.closedSince = 0;

    if (!hit) { this.dwellEl = null; this.onMove(this.pointer, 0, null); return; }
    if (hit !== this.dwellEl) { this.dwellEl = hit; this.dwellStart = now; this.onMove(this.pointer, 0, hit); return; }
    const progress = Math.min(1, (now - this.dwellStart) / Math.max(300, settings.dwellMs));
    this.onMove(this.pointer, progress, hit);
    if (progress >= 1) this.#fire(hit, now);
  }

  #fire(el, now) {
    el.dispatchEvent(new CustomEvent('vl-select', { bubbles: true }));
    this.cooldownUntil = now + 800;
    this.dwellEl = null;
    this.onMove(this.pointer, 0, null);
  }
}
