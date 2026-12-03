/**
 * Package image uploader.
 *
 * Uploads straight from the browser to Cloudinary with an unsigned
 * upload preset (no Firebase Storage), shows a preview and progress,
 * and exposes the returned secure_url.
 *
 * Usage:
 *   const uploader = createImageUploader(containerEl, { idPrefix: 'create' });
 *   await uploader.whenIdle();
 *   uploader.getUrl();
 */
import { CLOUDINARY } from './config.js';
import { icon } from './icons.js';
import { cloudinaryUrl } from './utils.js';

const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

/** Upload a file to Cloudinary, reporting progress (0-100). */
function uploadToCloudinary(file, onProgress) {
  const xhr = new XMLHttpRequest();
  const promise = new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('file', file);
    form.append('upload_preset', CLOUDINARY.uploadPreset);

    xhr.open('POST', `https://api.cloudinary.com/v1_1/${CLOUDINARY.cloudName}/image/upload`);
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(Math.round((event.loaded / event.total) * 100));
    });
    xhr.addEventListener('load', () => {
      let body = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && body?.secure_url) {
        resolve(body.secure_url);
      } else {
        reject(new Error(body?.error?.message || 'Upload failed'));
      }
    });
    xhr.addEventListener('error', () => reject(new Error('network')));
    xhr.addEventListener('abort', () => reject(new Error('aborted')));
    xhr.send(form);
  });
  return { promise, abort: () => xhr.abort() };
}

export function createImageUploader(container, { idPrefix = 'image' } = {}) {
  const inputId = `${idPrefix}-image-input`;
  container.innerHTML = `
    <div class="uploader">
      <input type="file" id="${inputId}" class="visually-hidden" accept="image/*">
      <label for="${inputId}" class="uploader-drop">
        <span class="uploader-drop-text">
          <strong>Add a package photo</strong>
          <span>Drag and drop, or click to choose. JPG, PNG or WebP up to ${CLOUDINARY.maxFileSizeMb} MB.</span>
        </span>
      </label>
      <div class="uploader-preview" hidden>
        <img alt="Package photo preview">
        <div class="uploader-info">
          <span class="uploader-status"></span>
          <div class="progress" aria-hidden="true"><span class="progress-bar"></span></div>
          <div class="uploader-actions">
            <label for="${inputId}" class="btn btn-secondary btn-sm">Replace</label>
            <button type="button" class="btn btn-ghost btn-sm" data-remove>Remove</button>
          </div>
        </div>
      </div>
      <p class="field-error" role="alert"></p>
    </div>`;

  const input = container.querySelector('input[type="file"]');
  const drop = container.querySelector('.uploader-drop');
  const preview = container.querySelector('.uploader-preview');
  const img = preview.querySelector('img');
  const statusEl = preview.querySelector('.uploader-status');
  const progressBar = preview.querySelector('.progress-bar');
  const progress = preview.querySelector('.progress');
  const errorEl = container.querySelector('.field-error');

  let url = '';
  let current = null; // { abort, promise } for the upload in flight
  let objectUrl = null;

  const setError = (message) => {
    errorEl.textContent = message || '';
  };

  const setStatus = (text, tone = '') => {
    statusEl.textContent = text;
    statusEl.className = `uploader-status${tone ? ` is-${tone}` : ''}`;
  };

  const showPreview = (src) => {
    img.src = src;
    preview.hidden = false;
    drop.hidden = true;
  };

  const releaseObjectUrl = () => {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
  };

  function reset() {
    if (current) current.abort();
    current = null;
    url = '';
    releaseObjectUrl();
    img.removeAttribute('src');
    preview.hidden = true;
    drop.hidden = false;
    input.value = '';
    setError('');
  }

  function setUrl(existingUrl) {
    reset();
    if (!existingUrl) return;
    url = existingUrl;
    showPreview(cloudinaryUrl(existingUrl, 'f_auto,q_auto,w_400'));
    progress.hidden = true;
    setStatus('Current photo');
  }

  async function handleFile(file) {
    setError('');
    if (!file) return;
    if (!file.type.startsWith('image/') && !ACCEPTED_TYPES.includes(file.type)) {
      setError('Choose an image file (JPG, PNG or WebP).');
      return;
    }
    if (file.size > CLOUDINARY.maxFileSizeMb * 1024 * 1024) {
      setError(`That image is larger than ${CLOUDINARY.maxFileSizeMb} MB. Choose a smaller one.`);
      return;
    }

    if (current) current.abort();
    const previousUrl = url;
    url = '';
    releaseObjectUrl();
    objectUrl = URL.createObjectURL(file);
    showPreview(objectUrl);
    progress.hidden = false;
    progressBar.style.width = '0%';
    setStatus('Uploading 0%');

    const upload = uploadToCloudinary(file, (pct) => {
      progressBar.style.width = `${pct}%`;
      setStatus(pct < 100 ? `Uploading ${pct}%` : 'Processing');
    });
    current = upload;

    try {
      const secureUrl = await upload.promise;
      if (current !== upload) return; // replaced by a newer upload
      url = secureUrl;
      progressBar.style.width = '100%';
      setStatus('Uploaded', 'done');
      setTimeout(() => {
        if (current === null) progress.hidden = true;
      }, 600);
    } catch (error) {
      if (current !== upload || error.message === 'aborted') return;
      url = previousUrl;
      setStatus('Upload failed', 'error');
      setError(
        error.message === 'network'
          ? 'Upload failed. Check your connection and try again.'
          : `Upload failed: ${error.message}. Try another image.`
      );
    } finally {
      if (current === upload) current = null;
    }
  }

  input.addEventListener('change', () => handleFile(input.files[0]));

  // Drag and drop onto the drop zone
  ['dragenter', 'dragover'].forEach((type) =>
    drop.addEventListener(type, (event) => {
      event.preventDefault();
      drop.classList.add('is-dragging');
    })
  );
  ['dragleave', 'drop'].forEach((type) =>
    drop.addEventListener(type, () => drop.classList.remove('is-dragging'))
  );
  drop.addEventListener('drop', (event) => {
    event.preventDefault();
    handleFile(event.dataTransfer.files[0]);
  });

  preview.querySelector('[data-remove]').addEventListener('click', reset);

  return {
    getUrl: () => url,
    isUploading: () => current !== null,
    /** Resolves when any upload in progress has finished (or failed). */
    whenIdle: async () => {
      while (current) {
        try {
          await current.promise;
        } catch {
          // handled in handleFile
        }
        await new Promise((r) => setTimeout(r, 0));
      }
    },
    setUrl,
    reset,
  };
}
