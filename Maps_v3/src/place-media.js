import { GOOGLE_G_LOGO_SVG } from "./icons.js";
import { photoTagLabel } from "./photo-tags.js";

const GALLERY_SCROLL_RATIO = 0.82;
const GALLERY_EDGE_TOLERANCE_PX = 2;
const VIEWER_SWIPE_THRESHOLD_PX = 48;
const VIEWER_MAX_SCALE = 5;
const VIEWER_ZOOM_STEP = 0.5;
const VIEWER_DOUBLE_CLICK_SCALE = 2.5;
const VIEWER_WHEEL_SENSITIVITY = 0.002;
const VIEWER_PUSH_FALLBACK_MS = 400;
const VIEWER_ZOOM_ANIMATION_MS = 180;

const _fullManifestPromises = new Map();
const _communityManifestPromises = new Map();
const _googlePreviewPromises = new Map();
let _staticMapsLinks;

let _viewer = null;
let _viewerImage = null;
let _viewerStandbyImage = null;
let _viewerViewport = null;
let _viewerActiveSlide = null;
let _viewerStandbySlide = null;
let _viewerCount = null;
let _viewerCaption = null;
let _viewerPrevious = null;
let _viewerNext = null;
let _viewerClose = null;
let _viewerPhotos = [];
let _viewerIndex = 0;
let _viewerPlaceName = "";
let _viewerReturnFocus = null;
let _viewerTouchStartX = 0;
let _viewerTouchStartY = 0;
let _viewerScale = 1;
let _viewerTranslateX = 0;
let _viewerTranslateY = 0;
let _viewerPinchStartDistance = 0;
let _viewerPinchStartScale = 1;
let _viewerPanStart = null;
let _viewerSwitchTimer = null;
let _viewerIsSwitching = false;

function _clampViewerPan() {
  if (!_viewerViewport) return;
  if (_viewerScale <= 1) {
    _viewerTranslateX = 0;
    _viewerTranslateY = 0;
    return;
  }
  const maxX = (_viewerViewport.clientWidth * (_viewerScale - 1)) / (2 * _viewerScale);
  const maxY = (_viewerViewport.clientHeight * (_viewerScale - 1)) / (2 * _viewerScale);
  _viewerTranslateX = Math.max(-maxX, Math.min(maxX, _viewerTranslateX));
  _viewerTranslateY = Math.max(-maxY, Math.min(maxY, _viewerTranslateY));
}

function _applyViewerTransform({ animate = false } = {}) {
  if (!_viewerImage || !_viewerViewport) return;
  _clampViewerPan();
  _viewerImage.classList.toggle("is-zoomed", _viewerScale > 1);
  _viewerImage.classList.toggle("is-zoom-animating", animate);
  _viewerImage.style.transform = `scale(${_viewerScale}) translate(${_viewerTranslateX}px, ${_viewerTranslateY}px)`;
  _viewerViewport.setAttribute("aria-label", _viewerScale > 1 ? `Zoomed to ${Math.round(_viewerScale * 100)} percent` : "Photo, scroll or pinch to zoom");
  if (animate) window.setTimeout(() => _viewerImage?.classList.remove("is-zoom-animating"), VIEWER_ZOOM_ANIMATION_MS);
}

function _resetViewerZoom() {
  _viewerScale = 1;
  _viewerTranslateX = 0;
  _viewerTranslateY = 0;
  _applyViewerTransform();
}

function _setViewerScale(nextScale, clientX, clientY, animate = false) {
  if (!_viewerViewport) return;
  const previousScale = _viewerScale;
  const rect = _viewerViewport.getBoundingClientRect();
  const next = Math.max(1, Math.min(VIEWER_MAX_SCALE, nextScale));
  if (clientX != null && clientY != null && next !== previousScale) {
    const offsetX = clientX - rect.left - rect.width / 2;
    const offsetY = clientY - rect.top - rect.height / 2;
    _viewerTranslateX -= offsetX * (1 / previousScale - 1 / next);
    _viewerTranslateY -= offsetY * (1 / previousScale - 1 / next);
  }
  _viewerScale = next;
  _applyViewerTransform({ animate });
}

function _safeMediaUrl(value) {
  try {
    const url = new URL(value, window.location.origin);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch { return ""; }
}

async function _getMapsUrl(place) {
  if (place.mapsUrl) return place.mapsUrl;
  _staticMapsLinks ||= fetch("/data/places.json")
    .then((response) => response.ok ? response.json() : [])
    .then((places) => new Map((Array.isArray(places) ? places : []).map((item) => [String(item.id), item.mapsUrl || ""])))
    .catch(() => new Map());
  return (await _staticMapsLinks).get(String(place.id)) || "";
}

async function _loadStoredGallery(place) {
  const placeId = String(place?.id || "");
  if (!/^[a-z0-9]{6}$/i.test(placeId)) return [];
  try {
    const response = await fetch(`/api/place-gallery?id=${encodeURIComponent(placeId)}`, {
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) return [];
    const { photos = [] } = await response.json();
    return photos
      .map((photo) => {
        const src = _safeMediaUrl(photo.src);
        return src ? { src, source: "google", sourceUrl: photo.sourceUrl || "" } : null;
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

async function _loadGoogleLinkPreview(place, mapsUrl) {
  try {
    if (!mapsUrl && !/^[a-z0-9]{6}$/i.test(String(place.id || ""))) return null;
    const response = await fetch("/api/places?action=previews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ links: [{ id: String(place.id), url: mapsUrl }] }),
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) return null;
    const { previews = {} } = await response.json();
    const src = _safeMediaUrl(previews[String(place.id)]);
    const image = src ? new URL(src, window.location.origin) : null;
    const host = image?.hostname.toLowerCase() || "";
    const sameOriginPreview = image?.origin === window.location.origin && (
      image.pathname === "/api/place-preview"
      || (image.pathname === "/api/place-gallery" && image.searchParams.get("id") === String(place.id))
    );
    return sameOriginPreview || ["dimg-pa.googleapis.com", "lh3.googleusercontent.com"].includes(host)
      ? { src, source: "google", sourceUrl: mapsUrl }
      : null;
  } catch {
    return null;
  }
}

function _photoCard(photo, placeName, index, openViewer) {
  const item = document.createElement("figure");
  item.className = `pp-media-item pp-media-item--${photo.source} skel-bone`;
  const link = document.createElement("button");
  link.type = "button";
  link.className = "pp-media-link";
  const tagLabel = photoTagLabel(photo.photoTag);
  link.setAttribute("aria-label", `View ${photo.source === "google" ? "Google Maps " : tagLabel ? `${tagLabel.toLowerCase()} ` : ""}photo ${index + 1}`);
  const image = document.createElement("img");
  image.src = _safeMediaUrl(photo.src || photo.url);
  image.alt = `${placeName} photo`;
  image.loading = "lazy";
  image.decoding = "async";
  image.fetchPriority = "low";
  image.referrerPolicy = "no-referrer";
  const settleImage = () => item.classList.remove("skel-bone");
  image.addEventListener("load", settleImage, { once: true });
  image.addEventListener("error", settleImage, { once: true });
  link.appendChild(image);
  if (image.complete) settleImage();
  link.addEventListener("click", () => openViewer(index, link));
  item.appendChild(link);

  if ((photo.source !== "google" && tagLabel) || photo.author?.name) {
    const credit = document.createElement(photo.author?.url ? "a" : "span");
    credit.className = "pp-media-credit";
    credit.textContent = photo.source === "google" ? photo.author.name : tagLabel;
    if (photo.author?.url) {
      credit.href = _safeMediaUrl(photo.author.url);
      credit.target = "_blank";
      credit.rel = "noopener noreferrer";
    }
    item.appendChild(credit);
  }
  if (photo.source === "google") {
    const sourceUrl = _safeMediaUrl(photo.sourceUrl);
    const provider = document.createElement(sourceUrl ? "a" : "span");
    provider.className = "pp-media-provider";
    if (sourceUrl) {
      provider.href = sourceUrl;
      provider.target = "_blank";
      provider.rel = "noopener noreferrer";
    }
    provider.translate = false;
    provider.setAttribute("aria-label", "Google Maps photo");
    provider.title = "Google Maps";
    provider.innerHTML = GOOGLE_G_LOGO_SVG;
    item.appendChild(provider);
  }
  return item;
}

function _viewerPhotoLabel(photo) {
  if (photo.source === "google" && photo.author?.name) return `Photo by ${photo.author.name}`;
  return photo.source === "google" ? "Google Maps photo" : photoTagLabel(photo.photoTag);
}

function _setViewerMetadata(index) {
  const photo = _viewerPhotos[index];
  if (!photo) return;
  _viewerCount.textContent = `${index + 1} / ${_viewerPhotos.length}`;
  _viewerCaption.textContent = _viewerPhotoLabel(photo);
  const hasMultiple = _viewerPhotos.length > 1;
  _viewerPrevious.hidden = !hasMultiple;
  _viewerNext.hidden = !hasMultiple;
  const provider = _viewer?.querySelector(".photo-viewer__provider");
  if (!provider) return;
  const sourceUrl = photo.source === "google" ? _safeMediaUrl(photo.sourceUrl) : "";
  provider.hidden = photo.source !== "google";
  if (sourceUrl) {
    provider.href = sourceUrl;
    provider.removeAttribute("aria-disabled");
  } else {
    provider.removeAttribute("href");
    provider.setAttribute("aria-disabled", "true");
  }
}

async function _prepareViewerImage(image, index) {
  const photo = _viewerPhotos[index];
  if (!photo || !image) return false;
  const src = _safeMediaUrl(photo.src || photo.url);
  if (!src) return false;
  image.classList.add("is-loading");
  image.alt = `${_viewerPlaceName} photo ${index + 1} of ${_viewerPhotos.length}`;
  if (image.getAttribute("src") !== src || !image.complete) {
    const loaded = await new Promise((resolve) => {
      const finish = (isLoaded) => {
        image.removeEventListener("load", handleLoad);
        image.removeEventListener("error", handleError);
        resolve(isLoaded);
      };
      const handleLoad = () => finish(true);
      const handleError = () => finish(false);
      image.addEventListener("load", handleLoad);
      image.addEventListener("error", handleError);
      image.src = src;
    });
    if (!loaded) {
      image.classList.remove("is-loading");
      return false;
    }
  }
  try {
    await image.decode();
  } catch {
    // A completed image can still reject decode in some browsers; naturalWidth is authoritative.
  }
  const isReady = image.complete && image.naturalWidth > 0;
  image.classList.remove("is-loading");
  return isReady;
}

function _renderViewerPhoto() {
  if (!_viewerPhotos[_viewerIndex] || !_viewerImage) return;
  _viewerImage.closest(".photo-viewer__stage")?.classList.add("skel-bone");
  _prepareViewerImage(_viewerImage, _viewerIndex);
  _setViewerMetadata(_viewerIndex);
}

async function _stepViewer(direction) {
  if (_viewerPhotos.length < 2) return;
  if (_viewerIsSwitching) return;
  const reduceMotion = document.documentElement.classList.contains("reduce-motion");
  const nextIndex = (_viewerIndex + direction + _viewerPhotos.length) % _viewerPhotos.length;
  _resetViewerZoom();
  if (!_viewerActiveSlide || !_viewerStandbySlide) {
    _viewerIndex = nextIndex;
    _renderViewerPhoto();
    return;
  }
  _viewerIsSwitching = true;
  const isReady = await _prepareViewerImage(_viewerStandbyImage, nextIndex);
  if (!isReady) {
    _viewerIsSwitching = false;
    return;
  }
  const outgoingSlide = _viewerActiveSlide;
  const incomingSlide = _viewerStandbySlide;
  incomingSlide.hidden = false;
  incomingSlide.classList.remove("is-pushing");
  if (reduceMotion) {
    outgoingSlide.hidden = true;
    outgoingSlide.style.transform = "translateX(0)";
    incomingSlide.style.transform = "translateX(0)";
    _viewerIndex = nextIndex;
    _viewerActiveSlide = incomingSlide;
    _viewerStandbySlide = outgoingSlide;
    _viewerImage = _viewerStandbyImage;
    _viewerStandbyImage = outgoingSlide.querySelector(".photo-viewer__image");
    _viewerIsSwitching = false;
    _setViewerMetadata(_viewerIndex);
    return;
  }
  incomingSlide.style.transform = `translateX(${direction * 100}%)`;
  outgoingSlide.classList.remove("is-pushing");
  outgoingSlide.style.transform = "translateX(0)";
  void incomingSlide.offsetWidth;
  incomingSlide.classList.add("is-pushing");
  outgoingSlide.classList.add("is-pushing");

  const finish = () => {
    if (!_viewerIsSwitching) return;
    window.clearTimeout(_viewerSwitchTimer);
    _viewerSwitchTimer = null;
    _viewerIndex = nextIndex;
    outgoingSlide.hidden = true;
    outgoingSlide.classList.remove("is-pushing");
    incomingSlide.classList.remove("is-pushing");
    incomingSlide.style.transform = "translateX(0)";
    _viewerActiveSlide = incomingSlide;
    _viewerStandbySlide = outgoingSlide;
    _viewerImage = _viewerStandbyImage;
    _viewerStandbyImage = outgoingSlide.querySelector(".photo-viewer__image");
    _viewerIsSwitching = false;
    _setViewerMetadata(_viewerIndex);
  };
  incomingSlide.addEventListener("transitionend", finish, { once: true });
  requestAnimationFrame(() => {
    outgoingSlide.style.transform = `translateX(${-direction * 100}%)`;
    incomingSlide.style.transform = "translateX(0)";
  });
  _viewerSwitchTimer = window.setTimeout(finish, VIEWER_PUSH_FALLBACK_MS);
}

function _finishViewerClose() {
  if (!_viewer || _viewer.classList.contains("is-visible")) return;
  _viewer.hidden = true;
  _viewer.setAttribute("aria-hidden", "true");
  _viewerReturnFocus?.focus();
  _viewerReturnFocus = null;
}

function _closeViewer() {
  if (!_viewer || _viewer.hidden || !_viewer.classList.contains("is-visible")) return;
  _viewer.classList.remove("is-visible");
  document.removeEventListener("keydown", _handleViewerKeydown);
}

function _handleViewerKeydown(event) {
  if (event.key === "Escape") _closeViewer();
  if (event.key === "ArrowLeft") _stepViewer(-1);
  if (event.key === "ArrowRight") _stepViewer(1);
  if (event.key === "+" || event.key === "=") _setViewerScale(_viewerScale + VIEWER_ZOOM_STEP, null, null, true);
  if (event.key === "-") _setViewerScale(_viewerScale - VIEWER_ZOOM_STEP, null, null, true);
  if (event.key === "0") _setViewerScale(1, null, null, true);
  if (event.key === "Tab" && _viewer) {
    const controls = [..._viewer.querySelectorAll("button:not([hidden])")];
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
}

function _ensureViewer() {
  if (_viewer) return;
  _viewer = document.createElement("div");
  _viewer.className = "photo-viewer";
  _viewer.hidden = true;
  _viewer.setAttribute("role", "dialog");
  _viewer.setAttribute("aria-modal", "true");
  _viewer.setAttribute("aria-label", "Place photos");
  _viewer.innerHTML = `
    <div class="photo-viewer__stage">
      <button class="photo-viewer__close btn-roundel" type="button" aria-label="Close photo viewer">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
      <button class="photo-viewer__nav photo-viewer__nav--previous btn-roundel" type="button" aria-label="Previous photo">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
      </button>
      <div class="photo-viewer__viewport" tabindex="0" aria-label="Photo, scroll or pinch to zoom">
        <div class="photo-viewer__slide">
          <img class="photo-viewer__image" alt="" draggable="false">
        </div>
        <div class="photo-viewer__slide" hidden>
          <img class="photo-viewer__image" alt="" draggable="false">
        </div>
      </div>
      <button class="photo-viewer__nav photo-viewer__nav--next btn-roundel" type="button" aria-label="Next photo">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
      </button>
      <div class="photo-viewer__meta">
        <span class="photo-viewer__caption"></span>
        <span class="photo-viewer__count" aria-live="polite"></span>
      </div>
      <a class="photo-viewer__provider pp-media-provider" hidden translate="no" target="_blank" rel="noopener noreferrer" aria-label="View on Google Maps" title="Google Maps">${GOOGLE_G_LOGO_SVG}</a>
    </div>`;
  _viewerViewport = _viewer.querySelector(".photo-viewer__viewport");
  [_viewerActiveSlide, _viewerStandbySlide] = _viewer.querySelectorAll(".photo-viewer__slide");
  _viewerImage = _viewerActiveSlide.querySelector(".photo-viewer__image");
  _viewerStandbyImage = _viewerStandbySlide.querySelector(".photo-viewer__image");
  _viewerCount = _viewer.querySelector(".photo-viewer__count");
  _viewerCaption = _viewer.querySelector(".photo-viewer__caption");
  _viewerPrevious = _viewer.querySelector(".photo-viewer__nav--previous");
  _viewerNext = _viewer.querySelector(".photo-viewer__nav--next");
  _viewerClose = _viewer.querySelector(".photo-viewer__close");
  const settleViewerImage = (event) => {
    const image = event.currentTarget;
    image.closest(".photo-viewer__stage")?.classList.remove("skel-bone");
    image.classList.remove("is-loading");
  };
  _viewer.querySelectorAll(".photo-viewer__image").forEach((image) => {
    image.addEventListener("load", settleViewerImage);
    image.addEventListener("error", settleViewerImage);
  });
  _viewerClose.addEventListener("click", _closeViewer);
  _viewerPrevious.addEventListener("click", () => _stepViewer(-1));
  _viewerNext.addEventListener("click", () => _stepViewer(1));
  _viewer.addEventListener("click", (event) => {
    if (event.target === _viewer) _closeViewer();
  });
  _viewer.addEventListener("transitionend", (event) => {
    if (event.target === _viewer && event.propertyName === "opacity") _finishViewerClose();
  });
  const stage = _viewer.querySelector(".photo-viewer__stage");
  stage.addEventListener("touchstart", (event) => {
    if (event.touches.length === 2) {
      event.preventDefault();
      _viewerPinchStartDistance = Math.hypot(
        event.touches[0].clientX - event.touches[1].clientX,
        event.touches[0].clientY - event.touches[1].clientY,
      );
      _viewerPinchStartScale = _viewerScale;
      _viewerPanStart = null;
      return;
    }
    _viewerTouchStartX = event.touches[0]?.clientX || 0;
    _viewerTouchStartY = event.touches[0]?.clientY || 0;
    _viewerPanStart = _viewerScale > 1 ? {
      x: _viewerTouchStartX,
      y: _viewerTouchStartY,
      translateX: _viewerTranslateX,
      translateY: _viewerTranslateY,
    } : null;
  }, { passive: false });
  stage.addEventListener("touchmove", (event) => {
    if (event.touches.length === 2 && _viewerPinchStartDistance) {
      event.preventDefault();
      const distance = Math.hypot(
        event.touches[0].clientX - event.touches[1].clientX,
        event.touches[0].clientY - event.touches[1].clientY,
      );
      const midpointX = (event.touches[0].clientX + event.touches[1].clientX) / 2;
      const midpointY = (event.touches[0].clientY + event.touches[1].clientY) / 2;
      _setViewerScale(_viewerPinchStartScale * (distance / _viewerPinchStartDistance), midpointX, midpointY);
    } else if (event.touches.length === 1 && _viewerPanStart && _viewerScale > 1) {
      event.preventDefault();
      _viewerTranslateX = _viewerPanStart.translateX + (event.touches[0].clientX - _viewerPanStart.x) / _viewerScale;
      _viewerTranslateY = _viewerPanStart.translateY + (event.touches[0].clientY - _viewerPanStart.y) / _viewerScale;
      _applyViewerTransform();
    }
  }, { passive: false });
  stage.addEventListener("touchend", (event) => {
    if (_viewerScale > 1 || _viewerPinchStartDistance) {
      if (event.touches.length < 2) _viewerPinchStartDistance = 0;
      if (!event.touches.length) _viewerPanStart = null;
      return;
    }
    const touch = event.changedTouches[0];
    if (!touch) return;
    const deltaX = touch.clientX - _viewerTouchStartX;
    const deltaY = touch.clientY - _viewerTouchStartY;
    if (Math.abs(deltaX) < VIEWER_SWIPE_THRESHOLD_PX || Math.abs(deltaX) <= Math.abs(deltaY)) return;
    _stepViewer(deltaX < 0 ? 1 : -1);
  }, { passive: true });
  _viewerViewport.addEventListener("wheel", (event) => {
    event.preventDefault();
    const factor = Math.exp(-event.deltaY * VIEWER_WHEEL_SENSITIVITY);
    _setViewerScale(_viewerScale * factor, event.clientX, event.clientY);
  }, { passive: false });
  _viewerViewport.addEventListener("dblclick", (event) => {
    event.preventDefault();
    _setViewerScale(_viewerScale > 1 ? 1 : VIEWER_DOUBLE_CLICK_SCALE, event.clientX, event.clientY, true);
  });
  document.getElementById("app")?.appendChild(_viewer);
}

/**
 * Open the shared in-app photo viewer.
 * @param {Array<object>} photos - Ordered photo descriptors.
 * @param {string} placeName - Place name used in accessible image labels.
 * @param {number} index - Zero-based photo to show first.
 * @param {HTMLElement?} returnFocus - Control that should regain focus on close.
 * @param {{variant?: "place"|"review"}} [options={}] - Accessible viewer context.
 * @returns {void}
 */
export function openPhotoViewer(photos, placeName, index, returnFocus = null, { variant = "place" } = {}) {
  _ensureViewer();
  _viewer.dataset.variant = variant;
  _viewer.setAttribute("aria-label", variant === "review" ? "Review photos" : "Place photos");
  _viewerPhotos = photos;
  _viewerPlaceName = placeName;
  _viewerIndex = index;
  _viewerReturnFocus = returnFocus;
  _resetViewerZoom();
  _renderViewerPhoto();
  _viewer.hidden = false;
  _viewer.removeAttribute("aria-hidden");
  void _viewer.offsetHeight;
  _viewer.classList.add("is-visible");
  document.addEventListener("keydown", _handleViewerKeydown);
  _viewerClose.focus();
}

/**
 * Fetch and session-cache the lazy media manifest for one place.
 * @param {string} placeId - Stable six-character app place ID.
 * @param {{communityOnly?: boolean}} [options={}] - Skip Google media for review-only callers.
 * @returns {Promise<{communityPhotos: Array<object>, googlePhotos: Array<object>, mapsUrl?: string}>}
 */
export function loadPlaceMediaManifest(placeId, { communityOnly = false } = {}) {
  if (communityOnly && _fullManifestPromises.has(placeId)) return _fullManifestPromises.get(placeId);
  const cache = communityOnly ? _communityManifestPromises : _fullManifestPromises;
  if (cache.has(placeId)) return cache.get(placeId);
  const query = new URLSearchParams({ placeId });
  if (communityOnly) query.set("communityOnly", "1");
  const promise = fetch(`/api/place-media?${query}`, { cache: "no-store" })
    .then((response) => response.ok ? response.json() : { communityPhotos: [], googlePhotos: [] })
    .catch(() => ({ communityPhotos: [], googlePhotos: [] }));
  cache.set(placeId, promise);
  return promise;
}

export function loadGooglePlacePreview(place) {
  const placeId = String(place?.id || "");
  if (!placeId) return Promise.resolve(null);
  if (!_googlePreviewPromises.has(placeId)) {
    const promise = _getMapsUrl(place)
      .then((mapsUrl) => _loadGoogleLinkPreview(place, mapsUrl))
      .then((preview) => {
        if (!preview) _googlePreviewPromises.delete(placeId);
        return preview;
      });
    _googlePreviewPromises.set(placeId, promise);
  }
  return _googlePreviewPromises.get(placeId);
}

export async function openPlacePhotoFromBanner(place, src, returnFocus = null) {
  const placeId = String(place?.id || "");
  const bannerSrc = _safeMediaUrl(src);
  if (!placeId || !bannerSrc) return false;
  const [manifest, gallery] = await Promise.all([
    loadPlaceMediaManifest(placeId, { communityOnly: true }),
    _loadStoredGallery(place),
  ]);
  const photos = [
    ...(manifest.communityPhotos || []).map((photo) => ({ ...photo, source: "community" })),
    ...gallery,
  ];
  const index = photos.findIndex((photo) => _safeMediaUrl(photo.src || photo.url) === bannerSrc);
  if (index < 0) return false;
  openPhotoViewer(photos, place.name || "Place", index, returnFocus);
  return true;
}

/**
 * Clear cached media metadata after an upload or review-state change.
 * @param {string} placeId - Stable app place ID.
 * @returns {void}
 */
export function invalidatePlaceMediaManifest(placeId) {
  _fullManifestPromises.delete(placeId);
  _communityManifestPromises.delete(placeId);
  _googlePreviewPromises.delete(String(placeId));
}

function _updateRailControls(rail, previous, next, controls) {
  const hasPhotos = Boolean(rail.querySelector(".pp-media-item"));
  const overflows = hasPhotos && rail.scrollWidth > rail.clientWidth + GALLERY_EDGE_TOLERANCE_PX;
  controls.hidden = !overflows;
  previous.disabled = !overflows || rail.scrollLeft <= GALLERY_EDGE_TOLERANCE_PX;
  next.disabled = !overflows || rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - GALLERY_EDGE_TOLERANCE_PX;
}

/**
 * Mount a lazy mixed-source place gallery.
 * @param {HTMLElement} host - Container inside the active place sheet.
 * @param {object} place - Place record containing id, name, and optional Maps URL.
 * @param {{onLayoutChange?: function(): void, onAddPhotos?: function(HTMLElement, function(): void, function(): void): void}} [options={}] - Sheet remeasurement and upload hooks.
 * @returns {{refresh: function(): Promise<void>}} Gallery update handle.
 */
export function mountPlaceMedia(host, place, { onLayoutChange = () => {}, onAddPhotos = () => {} } = {}) {
  const section = document.createElement("section");
  section.className = "pp-media";
  section.setAttribute("aria-label", `Photos of ${place.name}`);
  const header = document.createElement("div");
  header.className = "pp-section-hdr pp-media-header";
  header.innerHTML = `<span>Photos <span class="pp-media-count count-badge" aria-live="polite"></span></span>`;
  const addPhotos = document.createElement("button");
  addPhotos.type = "button";
  addPhotos.className = "pp-timeline-btn pp-timeline-pill pp-section-action";
  addPhotos.textContent = "Add photos";
  addPhotos.setAttribute("aria-label", `Add photos of ${place.name}`);
  const uploadHost = document.createElement("div");
  uploadHost.className = "pp-media-upload is-closed";
  const uploadBody = document.createElement("div");
  uploadBody.className = "pp-media-upload-inner";
  uploadHost.appendChild(uploadBody);
  addPhotos.addEventListener("click", () => {
    addPhotos.classList.add("hide");
    const closeUpload = () => {
      uploadHost.classList.add("is-closed");
      addPhotos.classList.remove("hide");
      onLayoutChange();
    };
    const openUpload = () => {
      addPhotos.classList.add("hide");
      onLayoutChange();
    };
    onAddPhotos(uploadHost, closeUpload, openUpload);
  });
  header.appendChild(addPhotos);
  const controls = document.createElement("div");
  controls.className = "pp-media-controls";
  controls.hidden = true;
  controls.innerHTML = `
    <button class="pp-media-nav pp-media-nav--previous" type="button" aria-label="Scroll photos left">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
    </button>
    <button class="pp-media-nav pp-media-nav--next" type="button" aria-label="Scroll photos right">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
    </button>`;
  header.appendChild(controls);
  const rail = document.createElement("div");
  rail.className = "pp-media-rail";
  rail.setAttribute("aria-busy", "true");
  rail.replaceChildren(...Array.from({ length: 3 }, () => {
    const item = document.createElement("figure");
    item.className = "pp-media-item pp-media-skeleton skel-bone";
    item.setAttribute("aria-hidden", "true");
    return item;
  }));
  section.append(header, uploadHost, rail);
  section.classList.add("pp-media--entering");
  host.appendChild(section);
  requestAnimationFrame(() => {
    if (!section.isConnected) return;
    section.classList.add("pp-media--visible");
    onLayoutChange();
  });

  const previous = controls.querySelector(".pp-media-nav--previous");
  const next = controls.querySelector(".pp-media-nav--next");
  const updateControls = () => _updateRailControls(rail, previous, next, controls);
  const scrollRail = (direction) => {
    rail.scrollBy({
      left: direction * rail.clientWidth * GALLERY_SCROLL_RATIO,
      behavior: document.documentElement.classList.contains("reduce-motion") ? "auto" : "smooth",
    });
  };
  previous.addEventListener("click", () => scrollRail(-1));
  next.addEventListener("click", () => scrollRail(1));
  rail.addEventListener("scroll", updateControls, { passive: true });

  let community = [];
  let google = [];
  // The summary flag is only an optimization hint and may be stale in local
  // development. An opened place always gets one lightweight manifest check.
  const shouldLoad = true;

  const render = () => {
    const photos = [...community, ...google];
    rail.replaceChildren();
    rail.removeAttribute("aria-busy");
    photos.forEach((photo, index) => {
      rail.appendChild(_photoCard(photo, place.name, index, (photoIndex, returnFocus) => {
        openPhotoViewer(photos, place.name, photoIndex, returnFocus);
      }));
    });
    section.querySelector(".pp-media-count").textContent = photos.length ? String(photos.length) : "";
    requestAnimationFrame(updateControls);
  };

  const load = async (force = false) => {
    if (force) invalidatePlaceMediaManifest(place.id);
    const [data, gallery] = await Promise.all([
      loadPlaceMediaManifest(place.id, { communityOnly: true }),
      _loadStoredGallery(place),
    ]);
    community = (data.communityPhotos || []).map((photo) => ({ ...photo, source: "community" }));
    google = gallery;
    render();
  };

  if (shouldLoad) {
    load();
  }

  return {
    refresh() { return load(true); },
  };
}
