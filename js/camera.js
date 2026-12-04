// In-app camera. Opening Android's camera app through a file input sends
// Chrome to the background, where Android often kills it to free memory, so
// the app restarts and the photo is lost. Taking the picture here keeps the
// app in front and grabs an already-small frame (no 50-megapixel decode).

import { icon } from './ui.js';

const MAX = 1600;

/** Opens the camera. Resolves with a JPEG Blob, 'gallery' if the person tapped
 *  Gallery, null if they closed it, or 'unsupported' if there is no camera access. */
export async function takePhoto() {
  if (!navigator.mediaDevices?.getUserMedia) return 'unsupported';
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
    });
  } catch (e) {
    console.warn('Camera unavailable', e);
    return e?.name === 'NotAllowedError' ? 'denied' : 'unsupported';
  }

  const wrap = document.createElement('div');
  wrap.className = 'cam';
  wrap.innerHTML = `
    <video playsinline muted autoplay></video>
    <div class="cam-top"><button class="icon-btn glass" data-x aria-label="Close">${icon('x', 24)}</button></div>
    <div class="cam-bar">
      <button class="cam-side" data-gallery aria-label="Pick from gallery">${icon('image', 26)}<span>Gallery</span></button>
      <button class="cam-shutter" data-shoot aria-label="Take photo"><i></i></button>
      <span class="cam-side"></span>
    </div>`;
  document.body.appendChild(wrap);
  document.body.classList.add('noscroll');
  const video = wrap.querySelector('video');
  video.srcObject = stream;
  video.play().catch(() => {});

  return await new Promise((resolve) => {
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      stream.getTracks().forEach((t) => t.stop());
      removeEventListener('popstate', onPop);
      document.removeEventListener('visibilitychange', onHide);
      wrap.remove();
      if (!document.querySelector('.sheet-wrap')) document.body.classList.remove('noscroll');
      if (!history.state?.cam) { resolve(value); return; }
      // Undo our history step and wait for it, so the next sheet's step isn't popped instead.
      let settled = false;
      const go = () => { if (settled) return; settled = true; removeEventListener('popstate', go); resolve(value); };
      addEventListener('popstate', go);
      setTimeout(go, 400);
      history.back();
    };
    const onPop = () => finish(null);
    const onHide = () => { if (document.hidden) finish(null); };
    history.pushState({ cam: true }, '');
    addEventListener('popstate', onPop);
    document.addEventListener('visibilitychange', onHide);

    wrap.querySelector('[data-x]').addEventListener('click', () => finish(null));
    wrap.querySelector('[data-gallery]').addEventListener('click', () => finish('gallery'));
    wrap.querySelector('[data-shoot]').addEventListener('click', async () => {
      const w = video.videoWidth, h = video.videoHeight;
      if (!w || !h) return;
      wrap.classList.add('flash');
      const k = Math.min(1, MAX / Math.max(w, h));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(w * k);
      canvas.height = Math.round(h * k);
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.82));
      canvas.width = canvas.height = 0;
      finish(blob);
    });
  });
}
