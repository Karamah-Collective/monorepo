import { EVT } from "./events.js";
import { PLACE_CONFIG, typeIcon, GOOGLE_G_LOGO_SVG } from "./icons.js";
import { nextOccurrence } from "./event-recurrence.js";
import { HSL_STYLE } from "./map-style.js";
import { getCurrentLocationState, haversineDistance, isReduceMotionActive, reverseGeocodeCity } from "./utils.js";
import { isLocalDemoProfileEnabled, LOCAL_DEMO_ACCOUNT } from "./local-demo.js";

const PAGE_NAMES = new Set(["home", "map", "places", "events", "profile", "menu", "timeline"]);
const PHONE_ROOT_PAGE_ORDER = ["home", "map", "places", "events", "profile"];
const NAV_IDS = {
  home: "home-btn",
  map: "dir-btn",
  places: "places-btn",
  events: "events-nav-btn",
  profile: "menu-pill",
  menu: "menu-pill",
  timeline: "menu-pill",
};
const SURFACES = {
  places: { selector: "#places-sheet", kind: "sheet" },
  events: { selector: "#events-overlay", kind: "overlay" },
  profile: { selector: "#profile-sheet", kind: "sheet" },
  menu: { selector: "#menu-sheet", kind: "overlay" },
  timeline: { selector: "#timeline-overlay", kind: "overlay" },
};
const PHONE_PAGE_ENTRY_TARGETS = {
  map: "#map",
  places: "#places-scroll",
  events: "#events-list",
  profile: "#profile-sheet-body",
  menu: "#menu-sheet-body",
  timeline: "#timeline-body",
};
const PAGE_SCROLL_SELECTORS = {
  home: "#phone-home-page",
  places: "#places-scroll",
  events: "#events-list",
  profile: "#profile-sheet-body",
  menu: "#menu-sheet-body",
  timeline: "#timeline-body",
};
const PHONE_SCROLL_REVEAL_SELECTORS = {
  profile: "#profile-sheet-body > *",
  menu: "#menu-sheet-body > *",
};
const PHONE_PAGE_NAV_MIN_SCALE = 0.84;
// 40% of the 56px phone tab bar: enough intent to settle after a pause.
const PHONE_PAGE_NAV_SNAP_DISTANCE = 22;
// Keep fast finger movement from making the live chrome jump frame-to-frame.
const PHONE_PAGE_SCROLL_RESPONSE = 0.62;
const PHONE_PAGE_SCROLL_MAX_VISUAL_DELTA = 12;
const PHONE_PAGE_ACTIONBAR_SCROLL_RESPONSE = 0.78;
const PHONE_PAGE_ACTIONBAR_MAX_VISUAL_DELTA = 16;
const PHONE_PAGE_ACTIONBAR_SNAP_MS = 300;
const PHONE_PAGE_NAV_SETTLE_DELAY = 160;
const PHONE_PAGE_TRANSITION_MS = 420;
const PHONE_BACK_ICON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>`;
const PHONE_CLOSE_ICON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>`;

let _page = null;
let _initialised = false;
let _prayerSnapshot = null;
let _account = null;
let _prayerTimer = 0;
let _pageScrollCleanup = null;
let _pageScrollRevealCleanup = null;
let _placesActionBarResizeCleanup = null;
let _placesActionBarSnapTimer = 0;
let _pageNavSettleTimer = 0;
let _pageTransitionTimer = 0;
let _pageTransitionFrame = 0;
let _phoneNavPillFrame = 0;
let _phoneTopbarObserver = null;
let _phoneTopbarFrame = 0;
const _phoneTopbarMutations = new Set();
let _homeMode = "suggested";
let _homeIntroPlayed = false;
const _phonePagesEntered = new Set(["home"]);
let _homeCity = "Helsinki";
let _homeLocationKey = "";
let _homeLocationAnchor = null;
let _homeLocationRequest = 0;
let _homePlacesReference = null;
let _homeEventsReference = null;
let _homeSuggestionsCity = null;
let _homeSuggestionIds = [];
let _homeSuggestionsLoading = false;
let _homeSearchQuery = "";
const _homePlacePreviewCache = new Map();
const _homePlacePreviewPending = new Set();
let _homePlaceStaticMapLinks = null;
let _homeMiniMap = null;
// shortcut: the home rail ignores sub-kilometre GPS jitter; lower this if exact live distances matter.
const HOME_LOCATION_REFRESH_DISTANCE_KM = 1;
const HOME_MAP_CENTER = [24.941, 60.173];
const HOME_MAP_CLUSTER_RADIUS_KM = 3.5;

function _setPageNavScale(progress, actionBarProgress = 0, measuredActionBarHeight = null, measuredActionBarTop = null, actionBarElement = null, placesScrollElement = null, cityHeaderElement = null, updateLayout = true) {
  const chrome = document.getElementById("phone-chrome-bottom-zone");
  if (!chrome) return;
  const next = Math.max(0, Math.min(1, progress));
  chrome.style.setProperty("--phone-page-nav-scale", String(1 - ((1 - PHONE_PAGE_NAV_MIN_SCALE) * next)));
  const actionBar = actionBarElement || document.querySelector("#places-sheet #places-filters");
  if (actionBar) {
    const actionNext = Math.max(0, Math.min(1, actionBarProgress));
    const header = actionBarElement ? null : document.querySelector("#places-sheet.phone-page-surface > .sheet-head");
    const actionBarHeight = measuredActionBarHeight ?? actionBar.offsetHeight;
    const actionBarTop = measuredActionBarTop ?? (header?.offsetHeight || 64);
    if (updateLayout) {
      actionBar.style.setProperty("--phone-places-actionbar-top", `${actionBarTop}px`);
      actionBar.style.setProperty("--phone-places-actionbar-height", `${actionBarHeight}px`);
      const placesScroll = placesScrollElement || document.querySelector("#places-sheet #places-scroll");
      placesScroll?.style.setProperty("--phone-places-actionbar-height", `${actionBarHeight}px`);
    }
    actionBar.style.setProperty("--phone-places-actionbar-progress", String(actionNext));
    actionBar.style.setProperty("--phone-places-actionbar-shift", `${actionBarHeight * actionNext}px`);
    cityHeaderElement?.style.setProperty("--phone-places-city-shift", `${-actionBarHeight * actionNext}px`);
    const pointerEvents = actionNext > 0.98 ? "none" : "auto";
    if (actionBar.style.pointerEvents !== pointerEvents) actionBar.style.pointerEvents = pointerEvents;
  }
}

function _detachPageScroll() {
  _pageScrollRevealCleanup?.();
  _pageScrollRevealCleanup = null;
  _pageScrollCleanup?.();
  _pageScrollCleanup = null;
  _placesActionBarResizeCleanup?.();
  _placesActionBarResizeCleanup = null;
  window.clearTimeout(_placesActionBarSnapTimer);
  _placesActionBarSnapTimer = 0;
  document.getElementById("phone-chrome-bottom-zone")?.classList.remove("phone-page-nav-following");
  document.querySelectorAll("#places-list .phone-places-city-active").forEach((element) => {
    element.classList.remove("phone-places-city-active");
    element.style.removeProperty("--phone-places-city-shift");
  });
  document.querySelectorAll("#places-sheet #places-filters, #events-overlay #ev-filter-bar")
    .forEach((element) => element.classList.remove("phone-places-actionbar-snapping"));
  window.clearTimeout(_pageNavSettleTimer);
  _pageNavSettleTimer = 0;
  _setPageNavScale(0);
}

function _attachPhoneScrollReveal(page, scrollElement) {
  const selector = PHONE_SCROLL_REVEAL_SELECTORS[page];
  if (!selector) return null;
  const targets = new Set();
  let observer = null;
  let mutationObserver = null;
  const collectTargets = () => {
    [...scrollElement.querySelectorAll(selector)]
      .filter((element) => !element.hidden)
      .forEach((element) => {
        if (targets.has(element)) return;
        targets.add(element);
        element.classList.add("phone-scroll-reveal");
        element.style.setProperty("--phone-reveal-index", String(Math.min(targets.size - 1, 6)));
        if (observer) observer.observe(element);
        else element.classList.add("is-visible");
      });
  };
  const cleanup = () => [...targets].forEach((element) => {
    element.classList.remove("phone-scroll-reveal", "is-visible");
    element.style.removeProperty("--phone-reveal-index");
  });
  if (isReduceMotionActive() || !window.IntersectionObserver) {
    collectTargets();
    return cleanup;
  }
  observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add("is-visible");
      observer.unobserve(entry.target);
    });
  }, { root: scrollElement, threshold: 0.08, rootMargin: "0px 0px -8%" });
  collectTargets();
  if (page === "events" || page === "timeline") {
    mutationObserver = new MutationObserver(collectTargets);
    mutationObserver.observe(scrollElement, { childList: true, subtree: true });
  }
  return () => {
    observer.disconnect();
    mutationObserver?.disconnect();
    if (page !== "profile" && page !== "menu") cleanup();
  };
}

function _attachPageScroll(page) {
  _detachPageScroll();
  if (page === "map") return;
  const scrollElement = document.querySelector(PAGE_SCROLL_SELECTORS[page] || "");
  if (!scrollElement) return;

  let progress = 0;
  let homePullProgress = 0;
  let homePullFrame = 0;
  let homePullResetTimer = 0;
  let homeTouchStartY = 0;
  let homeTouchTracking = false;
  let actionBarProgress = 0;
  let lastTop = scrollElement.scrollTop;
  let direction = 0;
  let directionDistance = 0;
  let scrollFrame = 0;
  const actionBar = page === "places"
    ? document.querySelector("#places-sheet #places-filters")
    : page === "events"
      ? document.querySelector("#events-overlay #ev-filter-bar")
      : null;
  const placesList = page === "places" ? document.getElementById("places-list") : null;
  const actionBarList = page === "places"
    ? placesList
    : page === "events"
      ? document.getElementById("ev-filtered-list")
      : null;
  let activeCityHeader = null;
  let cityHeaderPositions = [];
  let actionBarHeight = actionBar?.offsetHeight || 0;
  let actionBarTop = 64;
  let actionBarFollowScrollTop = Number.POSITIVE_INFINITY;
  const actionBarSnapDistance = () => Math.max(1, actionBarHeight * 0.4);
  const syncPageScrollVisuals = () => {
    const top = Math.max(0, scrollElement.scrollTop);
    if (page === "home") {
      const heroHeight = Math.max(1, scrollElement.querySelector(".phone-home-header")?.offsetHeight || 1);
      const progress = Math.min(1, top / heroHeight);
      const pull = homePullProgress;
      const prayerCard = scrollElement.querySelector("#phone-prayer-state");
      const prayerHeight = prayerCard?.offsetHeight || 0;
      const initialOverlap = prayerCard
        ? Math.max(0, -(Number.parseFloat(getComputedStyle(prayerCard).marginTop) || 0))
        : 0;
      // Keep the initial overlap, then let the banner lag until the card covers half its height.
      const targetOverlap = prayerHeight * 0.5;
      const parallaxShift = Math.max(0, targetOverlap - initialOverlap) * progress;
      scrollElement.style.setProperty("--phone-home-header-shift", `${parallaxShift + (14 * pull)}px`);
      scrollElement.style.setProperty("--phone-home-header-opacity", String(1 - (0.08 * progress)));
      scrollElement.style.setProperty("--phone-home-scroll-progress", String(progress));
      scrollElement.style.setProperty("--phone-home-banner-size", progress || pull ? `${100 + (12 * progress) + (8 * pull)}% auto` : "cover");
      scrollElement.style.setProperty("--phone-home-banner-position", `center ${50 - (12 * progress) + (4 * pull)}%`);
      scrollElement.style.setProperty("--phone-home-copy-shift", `${-18 * progress}px`);
      scrollElement.style.setProperty("--phone-home-toolbar-shift", `${-10 * progress}px`);
      scrollElement.style.setProperty("--phone-home-toolbar-opacity", String(1 - (0.18 * progress)));
    }
  };
  const scheduleHomePullVisuals = () => {
    if (homePullFrame) return;
    homePullFrame = requestAnimationFrame(() => {
      homePullFrame = 0;
      syncPageScrollVisuals();
    });
  };
  const onHomeTouchStart = (event) => {
    if (
      page !== "home" ||
      event.touches.length !== 1 ||
      scrollElement.scrollTop > 0 ||
      event.target.closest("button, a, input, textarea, select, .phone-edge-carousel")
    ) {
      homeTouchTracking = false;
      return;
    }
    homeTouchStartY = event.touches[0].clientY;
    homeTouchTracking = true;
    window.clearTimeout(homePullResetTimer);
    scrollElement.classList.remove("phone-home-pull-settling");
  };
  const onHomeTouchMove = (event) => {
    if (!homeTouchTracking || event.touches.length !== 1) return;
    const delta = event.touches[0].clientY - homeTouchStartY;
    if (scrollElement.scrollTop > 0 || delta <= 0) {
      homePullProgress = 0;
      homeTouchTracking = scrollElement.scrollTop <= 0 && delta > 0;
      scheduleHomePullVisuals();
      return;
    }
    homePullProgress = Math.min(1, delta / 96);
    scheduleHomePullVisuals();
  };
  const finishHomeTouch = () => {
    if (!homeTouchTracking && !homePullProgress) return;
    homeTouchTracking = false;
    if (!homePullProgress) return;
    scrollElement.classList.add("phone-home-pull-settling");
    homePullProgress = 0;
    scheduleHomePullVisuals();
    window.clearTimeout(homePullResetTimer);
    homePullResetTimer = window.setTimeout(() => {
      scrollElement.classList.remove("phone-home-pull-settling");
      homePullResetTimer = 0;
    }, 380);
  };
  const twoCardsUnderActionBar = () => {
    return Boolean(actionBar && scrollElement.scrollTop >= actionBarFollowScrollTop);
  };
  const documentOffsetTop = (element) => {
    let top = 0;
    let current = element;
    while (current) {
      top += current.offsetTop || 0;
      current = current.offsetParent;
    }
    return top;
  };
  const updateCityHeaderPositions = () => {
    if (!placesList) {
      cityHeaderPositions = [];
      return;
    }
    const scrollTop = documentOffsetTop(scrollElement);
    cityHeaderPositions = [...placesList.querySelectorAll('.pl-city-hdr:not(.pl-saved-section-hdr):not([data-city-group="__recent__"])')]
      .map((element) => ({ element, top: documentOffsetTop(element) - scrollTop }))
      .sort((a, b) => a.top - b.top);
  };
  const syncActiveCityHeader = () => {
    if (!actionBar || !cityHeaderPositions.length) {
      activeCityHeader?.classList.remove("phone-places-city-active");
      activeCityHeader?.style.removeProperty("--phone-places-city-shift");
      activeCityHeader = null;
      return;
    }
    let next = null;
    const stickyLine = scrollElement.scrollTop + (actionBarHeight * (1 - actionBarProgress));
    for (const entry of cityHeaderPositions) {
      if (entry.top > stickyLine) break;
      next = entry.element;
    }
    if (next === activeCityHeader) return;
    activeCityHeader?.classList.remove("phone-places-city-active");
    activeCityHeader?.style.removeProperty("--phone-places-city-shift");
    activeCityHeader = next;
    activeCityHeader?.classList.add("phone-places-city-active");
    activeCityHeader?.style.setProperty("--phone-places-city-shift", `${-actionBarHeight * actionBarProgress}px`);
  };

  _pageScrollRevealCleanup = _attachPhoneScrollReveal(page, scrollElement);

  if (actionBar) {
    const updateActionBarFollowThreshold = () => {
      const cards = actionBarList?.querySelectorAll(page === "places" ? ".pl-card" : ".ev-overlay-card") || [];
      const secondCard = cards[1];
      const surface = document.querySelector(page === "places"
        ? "#places-sheet.phone-page-surface"
        : "#events-overlay.phone-page-surface");
      if (!secondCard || !surface) {
        actionBarFollowScrollTop = actionBarHeight + 72;
        return;
      }
      const surfaceTop = surface.getBoundingClientRect().top;
      actionBarFollowScrollTop = Math.max(
        0,
        scrollElement.scrollTop + secondCard.getBoundingClientRect().top - surfaceTop - actionBarTop - actionBarHeight,
      );
    };
    const syncActionBarLayout = () => {
      actionBarHeight = actionBar.offsetHeight;
      actionBarTop = page === "places"
        ? (document.querySelector("#places-sheet.phone-page-surface > .sheet-head")?.offsetHeight || 64)
        : 0;
      updateActionBarFollowThreshold();
      updateCityHeaderPositions();
      syncActiveCityHeader();
      _setPageNavScale(progress, actionBarProgress, actionBarHeight, actionBarTop, actionBar, scrollElement, activeCityHeader);
    };
    const observers = [];
    if (window.ResizeObserver) {
      const observer = new ResizeObserver(syncActionBarLayout);
      observer.observe(actionBar);
      observers.push(observer);
    }
    if (window.MutationObserver && actionBarList) {
      const observer = new MutationObserver(() => {
        updateActionBarFollowThreshold();
        updateCityHeaderPositions();
        syncActiveCityHeader();
      });
      observer.observe(actionBarList, { childList: true, subtree: true });
      observers.push(observer);
    }
    _placesActionBarResizeCleanup = () => observers.forEach((observer) => observer.disconnect());
    syncActionBarLayout();
  }

  const applyScroll = () => {
    scrollFrame = 0;
    syncPageScrollVisuals();
    const top = scrollElement.scrollTop;
    const delta = top - lastTop;
    lastTop = top;
    if (!delta) return;
    const nextDirection = delta > 0 ? 1 : -1;
    if (nextDirection !== direction) directionDistance = 0;
    direction = nextDirection;
    directionDistance += Math.abs(delta);
    const chrome = document.getElementById("phone-chrome-bottom-zone");
    chrome?.classList.add("phone-page-nav-following");
    if (actionBar?.classList.contains("phone-places-actionbar-snapping")) {
      window.clearTimeout(_placesActionBarSnapTimer);
      _placesActionBarSnapTimer = 0;
      actionBar.classList.remove("phone-places-actionbar-snapping");
    }
    const visualDelta = Math.sign(delta) * Math.min(
      Math.abs(delta) * PHONE_PAGE_SCROLL_RESPONSE,
      PHONE_PAGE_SCROLL_MAX_VISUAL_DELTA,
    );
    progress = Math.max(0, Math.min(1, progress + visualDelta / PHONE_PAGE_NAV_SNAP_DISTANCE));
    if (actionBar) {
      const actionBarVisualDelta = Math.sign(delta) * Math.min(
        Math.abs(delta) * PHONE_PAGE_ACTIONBAR_SCROLL_RESPONSE,
        PHONE_PAGE_ACTIONBAR_MAX_VISUAL_DELTA,
      );
      const actionBarCanFollow = delta < 0 || actionBarProgress > 0 || twoCardsUnderActionBar();
      actionBarProgress = actionBarCanFollow
        ? Math.max(0, Math.min(1, actionBarProgress + actionBarVisualDelta / Math.max(1, actionBarHeight)))
        : 0;
    }
    syncActiveCityHeader();
    _setPageNavScale(progress, actionBarProgress, actionBarHeight, actionBarTop, actionBar, scrollElement, activeCityHeader, false);
    window.clearTimeout(_pageNavSettleTimer);
    _pageNavSettleTimer = window.setTimeout(() => {
      const navCommitted = directionDistance >= PHONE_PAGE_NAV_SNAP_DISTANCE;
      const actionBarStarted = actionBar && (actionBarProgress > 0 || twoCardsUnderActionBar());
      const actionBarCommitted = actionBarStarted && directionDistance >= actionBarSnapDistance();
      const snapTarget = direction > 0 ? 1 : 0;
      if (navCommitted) progress = snapTarget;
      else progress = snapTarget === 1 ? 0 : 1;
      if (actionBar) {
        actionBar.classList.add("phone-places-actionbar-snapping");
        actionBarProgress = actionBarStarted
          ? (actionBarCommitted ? snapTarget : (snapTarget === 1 ? 0 : 1))
          : 0;
      }
      chrome?.classList.remove("phone-page-nav-following");
      syncActiveCityHeader();
      _setPageNavScale(progress, actionBarProgress, actionBarHeight, actionBarTop, actionBar, scrollElement, activeCityHeader);
      if (actionBar) {
        window.clearTimeout(_placesActionBarSnapTimer);
        _placesActionBarSnapTimer = window.setTimeout(() => {
          actionBar.classList.remove("phone-places-actionbar-snapping");
        }, PHONE_PAGE_ACTIONBAR_SNAP_MS);
      }
    }, PHONE_PAGE_NAV_SETTLE_DELAY);
  };
  const onScroll = () => {
    if (!scrollFrame) scrollFrame = requestAnimationFrame(applyScroll);
  };
  syncPageScrollVisuals();
  scrollElement.addEventListener("scroll", onScroll, { passive: true });
  if (page === "home" && !isReduceMotionActive()) {
    scrollElement.addEventListener("touchstart", onHomeTouchStart, { passive: true });
    scrollElement.addEventListener("touchmove", onHomeTouchMove, { passive: true });
    scrollElement.addEventListener("touchend", finishHomeTouch, { passive: true });
    scrollElement.addEventListener("touchcancel", finishHomeTouch, { passive: true });
  }
  _pageScrollCleanup = () => {
    scrollElement.removeEventListener("scroll", onScroll);
    if (page === "home") {
      scrollElement.removeEventListener("touchstart", onHomeTouchStart);
      scrollElement.removeEventListener("touchmove", onHomeTouchMove);
      scrollElement.removeEventListener("touchend", finishHomeTouch);
      scrollElement.removeEventListener("touchcancel", finishHomeTouch);
    }
    if (scrollFrame) cancelAnimationFrame(scrollFrame);
    if (homePullFrame) cancelAnimationFrame(homePullFrame);
    window.clearTimeout(homePullResetTimer);
    scrollFrame = 0;
    homePullFrame = 0;
    homePullResetTimer = 0;
    homePullProgress = 0;
    homeTouchTracking = false;
    scrollElement.classList.remove("phone-home-pull-settling");
    scrollElement.style.removeProperty("--phone-home-header-shift");
    scrollElement.style.removeProperty("--phone-home-header-opacity");
    scrollElement.style.removeProperty("--phone-home-scroll-progress");
    scrollElement.style.removeProperty("--phone-home-banner-size");
    scrollElement.style.removeProperty("--phone-home-banner-position");
    scrollElement.style.removeProperty("--phone-home-copy-shift");
    scrollElement.style.removeProperty("--phone-home-toolbar-shift");
    scrollElement.style.removeProperty("--phone-home-toolbar-opacity");
  };
}

function _renderPhoneBranchHeader(page) {
  const title = document.getElementById("mp-sheet-title");
  const close = document.getElementById("mp-sheet-close");
  if (!title || !close || !isPhone()) return;
  title.textContent = "Settings";
  if (page === "menu") {
    close.innerHTML = PHONE_BACK_ICON;
    close.setAttribute("aria-label", "Back to profile");
    close.classList.add("mp-sheet-close--back");
  } else {
    close.innerHTML = PHONE_CLOSE_ICON;
    close.setAttribute("aria-label", "Close");
    close.classList.remove("mp-sheet-close--back");
  }
}

function _topbarRects(header) {
  return new Map([...header.children].map((element) => [element, element.getBoundingClientRect()]));
}

function _primePhoneTopbars() {
  document.querySelectorAll(
    ".phone-page-surface.phone-page-active > .sheet-head, .phone-page-surface.phone-page-active .suggest-head",
  ).forEach((header) => {
    header._phoneTopbarRects = _topbarRects(header);
  });
}

function _animateTopbarLayout(header) {
  const before = header._phoneTopbarRects;
  const after = _topbarRects(header);
  header._phoneTopbarRects = after;
  if (!before || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  after.forEach((rect, element) => {
    const previous = before.get(element);
    const headerRect = header.getBoundingClientRect();
    const wasVisible = previous && previous.width > 0 && previous.height > 0;
    // Ignore stale hidden coordinates; new controls enter from their visible side.
    const dx = wasVisible
      ? previous.left - rect.left
      : rect.left >= headerRect.left + headerRect.width / 2 ? 18 : -18;
    if (Math.abs(dx) < 1 && previous) return;
    element._phoneTopbarLayoutAnimation?.cancel();
    if (typeof element.animate !== "function") return;
    element._phoneTopbarLayoutAnimation = element.animate(
      [
        { opacity: wasVisible ? 1 : 0, transform: `translate3d(${dx}px, 0, 0)` },
        { opacity: 1, transform: "translate3d(0, 0, 0)" },
      ],
      { duration: 280, easing: "cubic-bezier(.22, .8, .24, 1)" },
    );
  });
}

function _observePhoneTopbars() {
  if (!window.MutationObserver || _phoneTopbarObserver) return;
  _phoneTopbarObserver = new MutationObserver((mutations) => {
    mutations.forEach(({ target, type }) => {
      const element = target.nodeType === Node.ELEMENT_NODE ? target : target.parentElement;
      const header = element?.closest(".phone-page-surface.phone-page-active > .sheet-head, .phone-page-surface.phone-page-active .suggest-head");
      if (!header) return;
      // Only direct header structure/control changes deserve a FLIP pass.
      // Nested text updates (for example the live Events result count) must
      // not animate or shift every existing header item.
      const directChildAttribute = type === "attributes" && element.parentElement === header;
      if (target === header || directChildAttribute) _phoneTopbarMutations.add(header);
    });
    if (!_phoneTopbarMutations.size || _phoneTopbarFrame) return;
    _phoneTopbarFrame = window.requestAnimationFrame(() => {
      _phoneTopbarFrame = 0;
      _phoneTopbarMutations.forEach(_animateTopbarLayout);
      _phoneTopbarMutations.clear();
    });
  });
  _phoneTopbarObserver.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ["class", "hidden"],
  });
}

function _playPageTransition(previousPage, page, transitionMode = _phoneTransitionMode(previousPage, page)) {
  if (!previousPage || previousPage === page || isReduceMotionActive()) return;
  window.clearTimeout(_pageTransitionTimer);
  window.cancelAnimationFrame(_pageTransitionFrame);
  document.body.dataset.phoneTransitionFrom = previousPage;
  document.body.dataset.phoneTransitionTo = page;
  document.body.dataset.phoneTransitionMode = transitionMode;
  document.body.dataset.phoneTransitionDirection = _phoneTransitionDirection(previousPage, page);
  document.body.classList.remove("phone-page-transition");
  _pageTransitionFrame = window.requestAnimationFrame(() => {
    _pageTransitionFrame = 0;
    document.body.classList.add("phone-page-transition");
    _pageTransitionTimer = window.setTimeout(() => {
      document.body.classList.remove("phone-page-transition");
      _finishPhonePageTransition();
      delete document.body.dataset.phoneTransitionFrom;
      delete document.body.dataset.phoneTransitionTo;
      delete document.body.dataset.phoneTransitionMode;
    }, PHONE_PAGE_TRANSITION_MS);
  });
}

function _phonePageElement(page) {
  if (page === "map") return document.getElementById("map");
  if (page === "home") return document.getElementById("phone-home-page");
  const surface = SURFACES[page];
  return surface ? document.querySelector(surface.selector) : null;
}

function _clearPhonePageTransitionClasses() {
  document.querySelectorAll(
    ".phone-page-transition-active, .phone-page-transition-leaving, .phone-page-transition-underlay, .phone-page-transition-stationary",
  ).forEach((element) => element.classList.remove(
    "phone-page-transition-active",
    "phone-page-transition-leaving",
    "phone-page-transition-underlay",
    "phone-page-transition-stationary",
  ));
}

function _finishPhonePageTransition() {
  document.querySelectorAll(".phone-page-transition-leaving, .phone-page-transition-underlay").forEach((element) => {
    if (element.id === "phone-home-page") {
      element.hidden = true;
      return;
    }
    const entry = Object.entries(SURFACES).find(([, surface]) => document.querySelector(surface.selector) === element);
    if (entry) _hideSurface(entry[1], element);
  });
  _clearPhonePageTransitionClasses();
}

function _phoneTransitionMode(previousPage, page) {
  const profileBranch = (value) => value === "menu" || value === "timeline";
  return (previousPage === "profile" && profileBranch(page)) ||
    (page === "profile" && profileBranch(previousPage)) ? "overlay" : "push";
}

export function isPhone() {
  return !!window.matchMedia?.("(max-width: 768px)").matches;
}

export function getPhonePage() {
  return _page;
}

function _hasIncomingSharedState() {
  const params = new URLSearchParams(location.search);
  return params.has("r") || params.has("route") || params.has("p") || params.has("place") ||
    params.has("eid") || (params.has("lat") && params.has("lng")) || location.hash.includes("&p=");
}

function _setNav(page) {
  const activeId = NAV_IDS[page] || null;
  let activeTab = null;
  document.querySelectorAll("#tab-bar .tab").forEach((tab) => {
    const active = tab.id === activeId;
    tab.classList.toggle("active-tab", active);
    if (active) tab.setAttribute("aria-current", "page");
    else tab.removeAttribute("aria-current");
    if (active) activeTab = tab;
  });
  syncPhoneNavPill(activeTab);
}

export function syncPhoneNavPill(tab = null) {
  const bar = document.getElementById("tab-bar");
  const pill = document.getElementById("tab-active-pill");
  if (!bar || !pill || !isPhone() || !document.body.classList.contains("phone-app-pages")) {
    window.cancelAnimationFrame(_phoneNavPillFrame);
    _phoneNavPillFrame = 0;
    if (pill) pill.hidden = true;
    return;
  }
  const active = tab || bar.querySelector(".tab.active-tab");
  if (!active) {
    window.cancelAnimationFrame(_phoneNavPillFrame);
    _phoneNavPillFrame = 0;
    pill.hidden = true;
    return;
  }
  window.cancelAnimationFrame(_phoneNavPillFrame);
  _phoneNavPillFrame = window.requestAnimationFrame(() => {
    _phoneNavPillFrame = 0;
    // Measure inside a frame so navigation does not synchronously reflow first.
    const tabLeft = active.offsetLeft;
    const tabWidth = active.offsetWidth;
    const width = 48;
    pill.style.setProperty("--phone-nav-pill-center", `${tabLeft + tabWidth / 2}px`);
    pill.style.setProperty("--phone-nav-pill-width", `${width}px`);
    pill.style.setProperty("--phone-nav-pill-height", "34px");
    pill.hidden = false;
  });
}

function _hideSurface(surface, element) {
  if (!element) return;
  element.classList.add("phone-page-surface");
  element.classList.remove("phone-page-active");
  if (surface.kind === "sheet") {
    element.classList.add("shut");
    element.hidden = true;
  } else {
    element.classList.add("hide");
    element.setAttribute("aria-hidden", "true");
  }
}

function _showSurface(surface, element) {
  if (!element) return;
  element.classList.add("phone-page-surface", "phone-page-active");
  if (surface.kind === "sheet") {
    element.hidden = false;
    element.classList.remove("shut");
  } else {
    element.hidden = false;
    element.classList.remove("hide", "shut");
    element.setAttribute("aria-hidden", "false");
  }
}

function _renderProfileAccountState() {
  const action = document.getElementById("phone-profile-menu-action");
  const authHost = document.getElementById("phone-profile-auth");
  const accountBody = document.getElementById("menu-account-body");
  const accountSection = document.getElementById("menu-account-section");
  if (!authHost || !accountBody || !accountSection) return;
  const signedIn = !!_account;
  const profileGuest = !signedIn && _page === "profile";
  const signinRow = accountBody.querySelector("#menu-account-signin-row");
  const passwordPanel = accountBody.querySelector("#menu-password-signin-panel");
  if (action) action.hidden = !signedIn;
  if (profileGuest) {
    authHost.hidden = false;
    if (accountBody.parentElement !== authHost) authHost.append(accountBody);
    signinRow?.classList.remove("hide");
    passwordPanel?.classList.remove("hide");
  } else {
    authHost.hidden = true;
    if (accountBody.parentElement !== accountSection) accountSection.append(accountBody);
    passwordPanel?.classList.add("hide");
  }
  document.getElementById("profile-sheet")?.classList.toggle("phone-profile-signed-out", !signedIn);
}

function _escape(value) {
  const div = document.createElement("div");
  div.textContent = String(value ?? "");
  return div.innerHTML;
}

function _homeSearchNormalize(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function _homeSearchResultIcon(place) {
  const iconClass = place.type === "service" || place.type === "shop" ? "shop" : "amenity";
  return typeIcon(place.type, iconClass);
}

function _hideHomeSearchOverlay() {
  const results = document.getElementById("phone-home-search-results");
  if (results) results.hidden = true;
}

function _renderHomeSearch() {
  const input = document.getElementById("phone-home-search-input");
  const results = document.getElementById("phone-home-search-results");
  if (!input || !results) return;
  input.value = _homeSearchQuery;

  const query = _homeSearchNormalize(_homeSearchQuery).trim();
  if (!query) {
    results.hidden = true;
    results.innerHTML = "";
    return;
  }
  const terms = query.split(/\s+/).filter(Boolean);
  const places = Array.isArray(window.HFPhoneData?.getPlaces?.()) ? window.HFPhoneData.getPlaces() : [];
  const matches = places
    .filter((place) => {
      const haystack = _homeSearchNormalize(`${place.name || ""} ${place.address || ""} ${place.city || ""} ${place.type || ""}`);
      return terms.every((term) => haystack.includes(term));
    })
    .slice(0, 6);

  results.hidden = false;
  results.innerHTML = matches.length
    ? matches.map((place) => `
      <button class="home-search-result r-local" type="button" data-phone-place-id="${_escape(place.id)}">
        <span class="r-icon" aria-hidden="true">${_homeSearchResultIcon(place)}</span>
        <span class="r-body"><span class="r-name">${_escape(place.name || "Unnamed place")}</span><span class="r-meta"><span class="r-addr">${_escape(place.address || place.city || place.type || "Directory place")}</span><span class="r-halal-badge" title="Community verified"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12" /></svg></span></span></span>
      </button>`).join("")
    : `<p class="search-empty">No results found.</p>`;
}

function _formatHomeDate(date = new Date()) {
  return new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "long" })
    .format(date)
    .replace(",", "")
    .toUpperCase();
}

function _phoneFirstName(account) {
  const displayName = String(account?.displayName || "").trim();
  return displayName ? displayName.split(/\s+/)[0] : "";
}

function _eventDate(event) {
  if (event?.recurring && event.recurrence) return nextOccurrence(event.recurrence);
  const raw = event?.date || event?.startDate || event?.eventDate;
  if (!raw) return null;
  const value = /^\d{4}-\d{2}-\d{2}$/.test(String(raw)) ? `${raw}T00:00:00` : raw;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function _formatEventDate(event) {
  const date = _eventDate(event);
  return date
    ? new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(date)
    : "Date to be announced";
}

function _formatEventDateParts(event) {
  const date = _eventDate(event);
  return date
    ? {
        day: new Intl.DateTimeFormat("en-GB", { day: "2-digit" }).format(date),
        month: new Intl.DateTimeFormat("en-GB", { month: "short" }).format(date).toUpperCase(),
        label: _formatEventDate(event),
      }
    : { day: "--", month: "TBD", label: "Date to be announced" };
}

function _eventTime(event) {
  return event?.startTime || event?.time || "Time to be announced";
}

function _cityKey(city) {
  return String(city || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function _nearestPlaceCity(places, location) {
  let nearest = "";
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const place of places) {
    if (!place.city || !Number.isFinite(Number(place.lat)) || !Number.isFinite(Number(place.lng))) continue;
    const distance = haversineDistance(location.lat, location.lng, place.lat, place.lng);
    if (distance < nearestDistance) {
      nearest = String(place.city).trim();
      nearestDistance = distance;
    }
  }
  return nearestDistance <= 40 ? nearest : "";
}

function _formatDistance(distance) {
  return distance < 1 ? `${Math.round(distance * 1000)} m` : `${distance.toFixed(1)} km`;
}

function _homePlaces(places) {
  const availablePlaces = places.filter((place) =>
    !place.boycott
    && String(place.type || "").trim().toLowerCase() !== "cemetery"
    && place.tags?.space_type_cemetery !== true
  );
  const location = getCurrentLocationState();
  if (_homeMode === "nearby" && location.active && location.lat !== null && location.lng !== null) {
    return availablePlaces
      .filter((place) => Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lng)))
      .map((place) => ({ place, distance: haversineDistance(location.lat, location.lng, place.lat, place.lng) }))
      .sort((a, b) => a.distance - b.distance)
      .map(({ place }) => place);
  }

  const ranked = _homeSuggestionIds
    .map((id) => availablePlaces.find((place) => String(place.id) === String(id)))
    .filter(Boolean);
  const rankedIds = new Set(ranked.map((place) => String(place.id)));
  const local = _homeCity
    ? availablePlaces.filter((place) => _cityKey(place.city) === _cityKey(_homeCity) && !rankedIds.has(String(place.id)))
    : [];
  return [...ranked, ...local, ...availablePlaces.filter((place) => !rankedIds.has(String(place.id)) && !local.includes(place))];
}

function _applyHomePlacePreview(card, id, imageUrl) {
  if (!imageUrl || card.querySelector(".phone-home-place-image")) return;
  const cards = [...document.querySelectorAll("#phone-suggested-places .phone-home-place")];
  const index = cards.indexOf(card);
  const aboveFold = index >= 0 && index < 2;
  const image = document.createElement("img");
  image.className = "phone-home-place-image";
  image.alt = "";
  image.setAttribute("aria-hidden", "true");
  if (aboveFold) {
    image.loading = "eager";
    image.fetchPriority = "high";
    image.decoding = "sync";
  } else {
    image.loading = "lazy";
    image.decoding = "async";
  }
  image.referrerPolicy = "no-referrer";
  image.addEventListener("load", () => card.classList.remove("phone-home-place--preview-loading"), { once: true });
  image.addEventListener("error", () => {
    _homePlacePreviewCache.set(id, "");
    card.classList.remove("phone-home-place--has-preview", "phone-home-place--preview-loading");
    image.remove();
  }, { once: true });
  card.classList.add("phone-home-place--has-preview");
  const visual = card.querySelector(".phone-home-place-visual") || card;
  visual.append(image);
  if (_homePreviewIsGoogle(imageUrl) && !visual.querySelector(".phone-home-place-google")) {
    const mark = document.createElement("span");
    mark.className = "phone-home-place-google pp-media-provider";
    mark.setAttribute("aria-hidden", "true");
    mark.innerHTML = GOOGLE_G_LOGO_SVG;
    visual.append(mark);
  }
  image.src = imageUrl;
}

function _getHomePlaceStaticMapLinks() {
  if (!_homePlaceStaticMapLinks) {
    _homePlaceStaticMapLinks = fetch("/data/places.json")
      .then(response => response.ok ? response.json() : [])
      .then(places => new Map((Array.isArray(places) ? places : []).map(place => [String(place.id), place.mapsUrl || ""])))
      .catch(() => new Map());
  }
  return _homePlaceStaticMapLinks;
}

function _loadHomePlacePreviews(places) {
  const cards = [...document.querySelectorAll("#phone-suggested-places .phone-home-place")];
  for (const card of cards) {
    const id = card.dataset.phonePlaceId;
    if (_homePlacePreviewCache.has(id)) {
      const imageUrl = _homePlacePreviewCache.get(id);
      if (imageUrl) {
        card.classList.add("phone-home-place--preview-loading");
        _applyHomePlacePreview(card, id, imageUrl);
      } else card.classList.remove("phone-home-place--preview-loading");
    } else card.classList.add("phone-home-place--preview-loading");
  }
  if (_page !== "home") return;
  const candidates = places.map(place => ({ id: String(place.id || ""), url: place.mapsUrl || "" }))
    .filter(link => link.id && !_homePlacePreviewCache.has(link.id) && !_homePlacePreviewPending.has(link.id));
  if (!candidates.length) return;
  candidates.forEach(({ id }) => _homePlacePreviewPending.add(id));
  const load = async () => {
    const staticLinks = candidates.some(link => !link.url) ? await _getHomePlaceStaticMapLinks() : new Map();
    const links = candidates.map(({ id, url }) => ({ id, url: url || staticLinks.get(id) || "" })).filter(link => link.url || /^[a-z0-9]{6}$/i.test(link.id));
    if (!links.length) return;
    const response = await fetch("/api/places?action=previews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ links }),
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw new Error("Place previews could not be loaded.");
    const { previews = {} } = await response.json();
    for (const { id } of links) {
      const imageUrl = _safeHomePlacePreviewUrl(previews[id]);
      _homePlacePreviewCache.set(id, imageUrl);
      document.querySelectorAll("#phone-suggested-places .phone-home-place").forEach(card => {
        if (card.dataset.phonePlaceId === id) {
          if (imageUrl) _applyHomePlacePreview(card, id, imageUrl);
          else card.classList.remove("phone-home-place--preview-loading");
        }
      });
    }
  };
  load().catch(() => {}).finally(() => candidates.forEach(({ id }) => {
    _homePlacePreviewPending.delete(id);
    document.querySelectorAll("#phone-suggested-places .phone-home-place").forEach(card => {
      if (card.dataset.phonePlaceId === id && !card.querySelector(".phone-home-place-image")) card.classList.remove("phone-home-place--preview-loading");
    });
  }));
}

function _homeMiniMapData(places) {
  const features = places
    .filter((place) => Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lng)))
    .map((place) => ({
      type: "Feature",
      properties: { kind: "place" },
      geometry: { type: "Point", coordinates: [Number(place.lng), Number(place.lat)] },
    }));
  const location = getCurrentLocationState();
  if (location.active && Number.isFinite(location.lat) && Number.isFinite(location.lng)) {
    features.push({
      type: "Feature",
      properties: { kind: "location" },
      geometry: { type: "Point", coordinates: [location.lng, location.lat] },
    });
  }
  return { type: "FeatureCollection", features };
}

function _homeMapPlaceCategory(place) {
  const type = String(place.type || "").trim().toLowerCase();
  if (type === "shop" || type === "service") return "service";
  if (type === "space" || type === "mosque" || type === "prayer_room") return "space";
  return type || "other";
}

function _homeMapFocusPlaces(places) {
  const candidates = places.filter((place) => Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lng)));
  if (candidates.length <= 1) return candidates;
  let best = null;
  for (const anchor of candidates) {
    const cluster = candidates.filter((place) => haversineDistance(anchor.lat, anchor.lng, place.lat, place.lng) <= HOME_MAP_CLUSTER_RADIUS_KM);
    const variety = new Set(cluster.map(_homeMapPlaceCategory)).size;
    const score = cluster.length * 3 + variety * 8;
    if (!best || score > best.score || (score === best.score && variety > best.variety) || (score === best.score && variety === best.variety && cluster.length > best.places.length)) {
      best = { places: cluster, score, variety };
    }
  }
  return best?.places || candidates;
}

function _updateHomeMiniMap(places) {
  const host = document.getElementById("phone-home-mini-map");
  if (!host || !window.maplibregl) return;
  const data = _homeMiniMapData(places);
  const focusPlaces = _homeMapFocusPlaces(places);
  const location = getCurrentLocationState();
  const center = location.active && Number.isFinite(location.lat) && Number.isFinite(location.lng)
    ? [location.lng, location.lat]
    : HOME_MAP_CENTER;
  const updateCamera = () => {
    const source = _homeMiniMap.getSource("home-preview-places");
    if (source) source.setData(data);
    const points = focusPlaces.map((place) => [Number(place.lng), Number(place.lat)]);
    if (points.length > 1) {
      const bounds = new window.maplibregl.LngLatBounds();
      points.forEach((point) => bounds.extend(point));
      _homeMiniMap.fitBounds(bounds, { padding: 28, maxZoom: 13.5, duration: 0 });
    } else if (points.length === 1) {
      _homeMiniMap.jumpTo({ center: points[0], zoom: 12.2 });
    } else {
      _homeMiniMap.jumpTo({ center, zoom: 12.2 });
    }
    _homeMiniMap.resize();
  };
  if (!_homeMiniMap) {
    _homeMiniMap = new window.maplibregl.Map({
      container: host,
      style: typeof structuredClone === "function" ? structuredClone(HSL_STYLE) : HSL_STYLE,
      center,
      zoom: 12.2,
      attributionControl: false,
      interactive: false,
    });
    _homeMiniMap.once("load", () => {
      _homeMiniMap.addSource("home-preview-places", { type: "geojson", data });
      _homeMiniMap.addLayer({
        id: "home-preview-place-points",
        type: "circle",
        source: "home-preview-places",
        paint: {
          "circle-color": ["match", ["get", "kind"], "location", "#f59e0b", "#087f69"],
          "circle-radius": ["match", ["get", "kind"], "location", 6, 4],
          "circle-stroke-color": "#f6fbf7",
          "circle-stroke-width": 2,
        },
      });
      updateCamera();
    });
    return;
  }
  if (_homeMiniMap.isStyleLoaded()) updateCamera();
}

function _safeHomePlacePreviewUrl(value) {
  try {
    const url = new URL(value, window.location.origin);
    const host = url.hostname.toLowerCase();
    const sameOriginPreview = url.origin === window.location.origin && (
      url.pathname === "/api/place-preview" || url.pathname === "/api/place-gallery"
    );
    return sameOriginPreview || (url.protocol === "https:" && ["dimg-pa.googleapis.com", "lh3.googleusercontent.com"].includes(host))
      ? url.toString()
      : "";
  } catch {
    return "";
  }
}

function _homePreviewIsGoogle(value) {
  try {
    const url = new URL(value, window.location.origin);
    return url.origin === window.location.origin && url.pathname === "/api/place-preview"
      || ["dimg-pa.googleapis.com", "lh3.googleusercontent.com"].includes(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

async function _loadHomeSuggestions(city) {
  const key = _cityKey(city);
  if (_homeSuggestionsLoading || _homeSuggestionsCity === key) return;
  _homeSuggestionsCity = key;
  _homeSuggestionsLoading = true;
  try {
    const response = await fetch(`/api/places?action=suggestions${city ? `&city=${encodeURIComponent(city)}` : ""}`, { signal: AbortSignal.timeout(2500) });
    const data = response.ok ? await response.json() : null;
    _homeSuggestionIds = Array.isArray(data?.placeIds) ? data.placeIds : [];
  } catch {
    _homeSuggestionIds = [];
  } finally {
    _homeSuggestionsLoading = false;
    _renderHome();
  }
}

async function _syncHomeLocation() {
  const request = ++_homeLocationRequest;
  const location = getCurrentLocationState();
  const places = Array.isArray(window.HFPhoneData?.getPlaces?.()) ? window.HFPhoneData.getPlaces() : [];
  if (location.active && location.lat !== null && location.lng !== null) {
    const key = `${Math.round(location.lat * 100)},${Math.round(location.lng * 100)}`;
    const moved = !_homeLocationAnchor
      ? Number.POSITIVE_INFINITY
      : haversineDistance(location.lat, location.lng, _homeLocationAnchor.lat, _homeLocationAnchor.lng);
    if (_homeMode === "nearby" && _homeLocationKey && moved < HOME_LOCATION_REFRESH_DISTANCE_KM) {
      return;
    }
    _homeMode = "nearby";
    _homeLocationKey = key;
    _homeLocationAnchor = { lat: location.lat, lng: location.lng };
    _homeCity = _nearestPlaceCity(places, location) || _homeCity;
    _renderHome();
    const city = await reverseGeocodeCity(location.lat, location.lng);
    if (request !== _homeLocationRequest || !getCurrentLocationState().active) return;
    if (city && city !== _homeCity) {
      _homeCity = city;
      _renderHome();
    }
    return;
  }

  const wasNearby = _homeMode === "nearby";
  _homeMode = "suggested";
  _homeLocationKey = "";
  _homeLocationAnchor = null;
  if (wasNearby) {
    _homeSuggestionIds = [];
    _homeSuggestionsCity = null;
  }
  if (request !== _homeLocationRequest || getCurrentLocationState().active) return;
  _homeCity = "Helsinki";
  _renderHome();
  void _loadHomeSuggestions("");
}

const HOME_PLACE_SKELETON_COUNT = 4;
const HOME_EVENT_SKELETON_COUNT = 3;

function _homePlaceSkeletonHTML() {
  return Array.from({ length: HOME_PLACE_SKELETON_COUNT }, () =>
    `<div class="phone-home-place phone-home-place--skeleton" aria-hidden="true"><span class="skel-bone"></span><span class="skel-bone"></span></div>`
  ).join("");
}

function _homeEventSkeletonHTML() {
  return Array.from({ length: HOME_EVENT_SKELETON_COUNT }, () =>
    `<div class="phone-home-event phone-home-event--skeleton" aria-hidden="true"><span class="skel-bone"></span><span class="skel-bone"></span><span class="skel-bone"></span></div>`
  ).join("");
}

function _setPrayerSkeleton(loading) {
  const state = document.getElementById("phone-prayer-state");
  if (!state) return;
  state.classList.toggle("phone-prayer-card--loading", loading);
  state.setAttribute("aria-busy", loading ? "true" : "false");
  state.querySelectorAll(".skel-bone, .phone-prayer-card-meta-separator").forEach((element) => {
    if (element.classList.contains("phone-prayer-card-meta-separator")) element.hidden = loading;
    else if (loading) element.setAttribute("aria-hidden", "true");
    else {
      element.classList.remove("skel-bone");
      element.removeAttribute("aria-hidden");
    }
  });
}

function _renderPrayer() {
  const snapshot = _prayerSnapshot;
  const welcome = document.querySelector(".phone-home-welcome");
  if (welcome) welcome.dataset.prayerPeriod = snapshot?.period || "";
  const prayerCard = document.getElementById("phone-prayer-state");
  if (prayerCard) prayerCard.dataset.prayerPeriod = snapshot?.period || "";
  const currentName = document.getElementById("phone-current-prayer-name");
  const currentEndTime = document.getElementById("phone-current-prayer-end-time");
  const currentCountdown = document.getElementById("phone-current-prayer-countdown");
  const nextName = document.getElementById("phone-next-prayer-name");
  const nextTime = document.getElementById("phone-next-prayer-time");
  const countdown = document.getElementById("phone-next-prayer-countdown");
  const state = document.getElementById("phone-prayer-state");
  if (!currentName || !currentEndTime || !currentCountdown || !nextName || !nextTime || !countdown || !state) return;
  if (!snapshot) {
    currentName.textContent = "";
    currentEndTime.textContent = "";
    currentCountdown.textContent = "";
    nextName.textContent = "";
    nextTime.textContent = "";
    countdown.textContent = "";
    _setPrayerSkeleton(true);
    state.setAttribute("aria-label", "Prayer times are loading");
    state.hidden = false;
    return;
  }
  _setPrayerSkeleton(false);
  currentName.textContent = snapshot.currentName || "Between prayers";
  currentEndTime.textContent = snapshot.currentEndTime || "--:--";
  const currentCountdownLabel = snapshot.currentCountdown || "Coming up";
  currentCountdown.textContent = currentCountdownLabel.replace(/^in\s+/i, "");
  nextName.textContent = snapshot.name || "Next prayer";
  nextTime.textContent = snapshot.time || "--:--";
  const nextCountdownLabel = snapshot.countdown || "Coming up";
  countdown.textContent = nextCountdownLabel.replace(/^in\s+/i, "");
  state.setAttribute("aria-label", `Current prayer: ${currentName.textContent} until ${currentEndTime.textContent}, ${currentCountdownLabel}. Next prayer: ${nextName.textContent} at ${nextTime.textContent}, ${nextCountdownLabel}.`);
  state.hidden = false;
}

function _renderHome() {
  if (_page !== "home") return;
  const page = document.getElementById("phone-home-page");
  if (!page) return;
  const date = document.getElementById("phone-home-date");
  if (date) date.classList.remove("skel-bone");
  const city = _homeCity || "Helsinki";
  const cityLabel = document.getElementById("phone-home-city");
  if (cityLabel) cityLabel.textContent = city;
  const exploreCity = document.getElementById("phone-home-explore-city");
  if (exploreCity) exploreCity.textContent = city === "Finland" ? "Helsinki" : city;
  if (date) date.textContent = _formatHomeDate();
  const greeting = document.getElementById("phone-home-greeting");
  if (greeting) {
    greeting.textContent = "Assalamu'Alaikum";
    greeting.dir = "ltr";
    greeting.lang = "en";
  }
  const title = document.getElementById("phone-home-title");
  if (title) {
    const firstName = _phoneFirstName(_account);
    title.textContent = firstName;
    title.hidden = !firstName;
    const nameLength = Array.from(firstName).length;
    title.style.setProperty("--phone-name-steps", String(nameLength || 1));
    title.style.setProperty("--phone-name-duration", `${Math.min(650, Math.max(220, nameLength * 38))}ms`);
    title.dir = "ltr";
    title.lang = "en";
  }
  _renderPrayer();
  _renderHomeSearch();

  const data = window.HFPhoneData;
  const allPlaces = Array.isArray(data?.getPlaces?.()) ? data.getPlaces() : [];
  const places = _homePlaces(allPlaces);
  const discoverCount = document.querySelector(".phone-home-discover-count");
  if (discoverCount) discoverCount.textContent = allPlaces.length ? `${allPlaces.length} places` : "Nearby places";
  const events = (Array.isArray(data?.getEvents?.()) ? [...data.getEvents()] : []).sort((a, b) => {
    const aDate = _eventDate(a)?.getTime() ?? Number.POSITIVE_INFINITY;
    const bDate = _eventDate(b)?.getTime() ?? Number.POSITIVE_INFINITY;
    return aDate - bDate;
  });
  const placeList = document.getElementById("phone-suggested-places");
  const eventList = document.getElementById("phone-week-events");
  const placeState = document.getElementById("phone-places-state");
  const eventState = document.getElementById("phone-events-state");
  const placeHeading = document.getElementById("phone-suggested-title");
  const placeRail = document.getElementById("phone-suggested-places");
  const nearby = _homeMode === "nearby";
  const placesPending = !data;
  const eventsPending = !data;
  const visiblePlaces = places.slice(0, 6);
  const placeRailKey = placesPending
    ? "loading"
    : JSON.stringify([
      nearby,
      nearby ? _homeLocationKey : _homeCity,
      visiblePlaces.map((place) => [place.id, place.name, place.type, place.lat, place.lng]),
    ]);
  if (placeHeading) placeHeading.textContent = "Nearby Places";
  if (placeRail) placeRail.setAttribute("aria-label", nearby ? "Nearby places" : "Suggested places");
  _updateHomeMiniMap(places);

  if (placeState) {
    placeState.hidden = placesPending || places.length > 0;
    placeState.textContent = data?.status === "error"
      ? "Places could not be loaded. Try the map again when you are online."
      : "No places are available yet.";
  }
  if (placeList) {
    placeList.setAttribute("aria-busy", placesPending ? "true" : "false");
    if (placeList.dataset.homeRailKey !== placeRailKey) {
      placeList.innerHTML = placesPending ? _homePlaceSkeletonHTML() : visiblePlaces.map((place) => `
        <button class="phone-home-place ${nearby ? "phone-home-place--nearby" : "phone-home-place--suggested"}" type="button" data-phone-place-id="${_escape(place.id)}" style="--phone-place-color:${_escape((PLACE_CONFIG[place.type] || PLACE_CONFIG.mosque).color)}">
          <span class="phone-home-place-visual" aria-hidden="true"><span class="phone-home-place-type">${_escape(place.type === "restaurant" ? "Food" : PLACE_CONFIG[place.type]?.label || "Place")}</span><span class="phone-home-place-badge">${nearby ? _escape(_formatDistance(haversineDistance(getCurrentLocationState().lat, getCurrentLocationState().lng, place.lat, place.lng))) : "Popular"}</span><svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20h16M6 18v-6l6-5 6 5v6M9 18v-4h6v4M12 7V4m-2 2 2-2 2 2" /></svg></span>
          <span class="phone-home-place-copy"><strong>${_escape(place.name || "Unnamed place")}</strong></span>
          <span class="phone-home-place-arrow" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6" /></svg></span>
        </button>`).join("");
      placeList.dataset.homeRailKey = placeRailKey;
    }
    if (!placesPending) _loadHomePlacePreviews(visiblePlaces);
  }

  if (eventState) {
    eventState.hidden = eventsPending || events.length > 0;
    eventState.textContent = events.length ? "" : "No upcoming events yet.";
  }
  if (eventList) {
    const visibleEvents = events.slice(0, 3);
    const eventRailKey = eventsPending
      ? "loading"
      : JSON.stringify(visibleEvents.map((event) => [
      event.id, event.title, event.name, event.date, event.startDate, event.startTime, event.time,
      event.location, event.placeName, event.locationName, event.recurring, event.recurrence,
    ]));
    eventList.setAttribute("aria-busy", eventsPending ? "true" : "false");
    if (eventList.dataset.homeRailKey !== eventRailKey) {
      eventList.innerHTML = eventsPending ? _homeEventSkeletonHTML() : visibleEvents.map((event) => {
        const dateParts = _formatEventDateParts(event);
        return `
          <button class="phone-home-event" type="button" data-phone-event-id="${_escape(event.id)}">
            <span class="phone-home-event-date" aria-label="${_escape(dateParts.label)}"><span class="phone-home-event-date-visual" aria-hidden="true"><strong>${_escape(dateParts.day)}</strong><small>${_escape(dateParts.month)}</small></span><span class="phone-home-event-date-label">${_escape(dateParts.label)}</span></span>
            <span class="phone-home-event-copy"><strong>${_escape(event.title || event.name || "Community event")}</strong><small>${_escape([_eventTime(event), event.location || event.placeName || event.locationName].filter(Boolean).join(" · "))}</small></span>
            <span class="phone-home-event-arrow" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6" /></svg></span>
          </button>`;
      }).join("");
      eventList.dataset.homeRailKey = eventRailKey;
    }
  }
}

function _finishHomeIntro() {
  const home = document.getElementById("phone-home-page");
  home?.classList.remove("phone-home-entering");
}

function _finishPhonePageEntry(event) {
  const target = event.currentTarget;
  const page = target.dataset.phonePageEntry;
  if (!page || event.animationName !== `phone-${page}-first-entry`) return;
  target.classList.remove("phone-page-first-entry");
  delete target.dataset.phonePageEntry;
  target.removeEventListener("animationend", _finishPhonePageEntry);
  target.removeEventListener("animationcancel", _finishPhonePageEntry);
}

function _playPhonePageEntry(page) {
  const selector = PHONE_PAGE_ENTRY_TARGETS[page];
  if (!selector) return;
  const target = document.querySelector(selector);
  if (!target) return;
  target.dataset.phonePageEntry = page;
  target.classList.add("phone-page-first-entry");
  target.addEventListener("animationend", _finishPhonePageEntry);
  target.addEventListener("animationcancel", _finishPhonePageEntry);
}

function _render(page, previousPage) {
  if (!isPhone()) return;
  const pageChanged = !!previousPage && previousPage !== page;
  const transitionEnabled = pageChanged && !isReduceMotionActive();
  const transitionMode = transitionEnabled ? _phoneTransitionMode(previousPage, page) : null;
  const transitionVisiblePages = new Set();
  if (transitionEnabled) {
    transitionVisiblePages.add(previousPage);
    if (transitionMode === "overlay") transitionVisiblePages.add(page);
  }
  _clearPhonePageTransitionClasses();
  const firstPageEntry = !_phonePagesEntered.has(page);
  _phonePagesEntered.add(page);
  if (page !== "menu") document.body.classList.remove("phone-settings-auth");
  _page = page;
  document.body.dataset.phonePage = page;
  document.body.classList.add("phone-app-pages");
  document.querySelectorAll(".phone-page-surface").forEach((element) => element.classList.remove("phone-page-active"));
  const home = document.getElementById("phone-home-page");
  if (page !== "home") home?.classList.remove("phone-home-entering");
  const playHomeIntro = page === "home" && !_homeIntroPlayed && !isReduceMotionActive();
  if (playHomeIntro) {
    home?.classList.add("phone-home-entering");
    window.setTimeout(_finishHomeIntro, 1200);
  }
  if (page === "home") _homeIntroPlayed = true;
  home?.classList.toggle("phone-page-active", page === "home");
  home?.toggleAttribute("hidden", page !== "home" && !transitionVisiblePages.has("home"));
  for (const [name, surface] of Object.entries(SURFACES)) {
    const element = document.querySelector(surface.selector);
    if (name === page) _showSurface(surface, element);
    else if (transitionVisiblePages.has(name)) {
      _showSurface(surface, element);
      element?.classList.remove("phone-page-active");
    }
    else _hideSurface(surface, element);
  }
  if (transitionEnabled) {
    _phonePageElement(page)?.classList.add("phone-page-transition-active");
    const previousElement = _phonePageElement(previousPage);
    if (transitionMode === "overlay" && page === "profile") {
      previousElement?.classList.add("phone-page-transition-leaving");
      _phonePageElement(page)?.classList.add("phone-page-transition-stationary");
    } else if (transitionMode === "overlay") {
      previousElement?.classList.add("phone-page-transition-underlay");
    } else {
      previousElement?.classList.add("phone-page-transition-leaving");
    }
  }
  _setNav(page);
  _renderPhoneBranchHeader(page);
  _primePhoneTopbars();
  _attachPageScroll(page);
  _renderProfileAccountState();
  if (page === "home") {
    if (previousPage) {
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (_page === "home") _renderHome();
      }));
    } else {
      _renderHome();
    }
  }
  if (firstPageEntry && !isReduceMotionActive()) _playPhonePageEntry(page);
  if (page === "map") window.dispatchEvent(new Event("hf:phone-map-visible"));
  _playPageTransition(previousPage, page, transitionMode);
  window.dispatchEvent(new CustomEvent(EVT.PHONE_PAGE_CHANGED, { detail: { page, previousPage } }));
}

function _phoneTransitionDirection(previousPage, page) {
  const rootPage = (value) => value === "menu" || value === "timeline" ? "profile" : value;
  const from = rootPage(previousPage);
  const to = rootPage(page);
  if (from === "profile" && to === "profile") return page === "profile" ? "back" : "forward";
  const fromIndex = PHONE_ROOT_PAGE_ORDER.indexOf(from);
  const toIndex = PHONE_ROOT_PAGE_ORDER.indexOf(to);
  return toIndex >= fromIndex ? "forward" : "back";
}

export function navigatePhonePage(page, { replace = false, fromPopstate = false } = {}) {
  if (!isPhone() || !PAGE_NAMES.has(page)) return false;
  if (!_initialised) initPhonePages();
  if (!fromPopstate && page === _page) {
    _setNav(page);
    return false;
  }
  if (!fromPopstate && page !== _page) _closeTransientWindow();
  const previousPage = _page;
  const state = { ...(history.state || {}), __hfPhonePage: page };
  delete state.__hfPhoneWindow;
  if (!fromPopstate) {
    if (replace) history.replaceState(state, "", location.href);
    else history.pushState(state, "", location.href);
  }
  _render(page, previousPage);
  return true;
}

export function goBackPhonePage() {
  if (!isPhone()) return false;
  if (history.state?.__hfPhonePage && _page) history.back();
  else navigatePhonePage("home", { replace: true });
  return true;
}

export function pushPhoneWindowState(windowName) {
  if (!isPhone() || !_page) return;
  document.body.classList.add("phone-window-open");
  document.body.dataset.phoneWindow = windowName;
  if (history.state?.__hfPhoneWindow) return;
  history.pushState({ ...(history.state || {}), __hfPhonePage: _page, __hfPhoneWindow: windowName }, "", location.href);
}

export function clearPhoneWindowState() {
  if (!isPhone()) return;
  document.body.classList.remove("phone-window-open");
  delete document.body.dataset.phoneWindow;
  if (!history.state?.__hfPhoneWindow) return;
  const state = { ...(history.state || {}) };
  delete state.__hfPhoneWindow;
  history.replaceState(state, "", location.href);
}

function _closeTransientWindow() {
  const selectors = [
    "#place-sheet:not(.shut)",
    "#event-detail-sheet:not(.shut)",
    "#dir-panel:not(.shut)",
    "#event-overlay:not(.hide)",
    "#suggest-overlay:not(.hide)",
    "#edit-overlay:not(.hide)",
    "#reviews-overlay:not(.hide)",
    "#contact-overlay:not(.hide)",
    "#wish-overlay:not(.hide)",
    "#wish-form-overlay:not(.hide)",
    "#privacy-overlay:not(.hide)",
    "#profile-detail-overlay:not(.hide)",
    "#eid-overlay:not(.hide)",
    "#promos-overlay:not(.hide)",
    "#qibla-overlay:not(.hide)",
  ];
  if (!selectors.some((selector) => document.querySelector(selector))) return false;
  const close = document.querySelector([
    "#wish-form-overlay:not(.hide) #wish-form-close",
    "#event-overlay:not(.hide) #event-close",
    "#suggest-overlay:not(.hide) #suggest-close",
    "#edit-overlay:not(.hide) #edit-close",
    "#reviews-overlay:not(.hide) .rv-overlay-close",
    "#contact-overlay:not(.hide) #contact-close",
    "#wish-overlay:not(.hide) #wish-close",
    "#privacy-overlay:not(.hide) #privacy-close",
    "#profile-detail-overlay:not(.hide) #profile-detail-close",
    "#eid-overlay:not(.hide) #eid-close",
    "#promos-overlay:not(.hide) #promos-close",
    "#qibla-overlay:not(.hide) #qibla-close",
    "#dir-panel:not(.shut) #dir-close",
    "#place-sheet:not(.shut) #place-sheet-close",
    "#event-detail-sheet:not(.shut) #event-detail-close",
  ].join(", "));
  if (close) close.click();
  else window.dispatchEvent(new CustomEvent(EVT.WINDOW_THREAD_CLOSE));
  return true;
}

function _handlePhoneBack() {
  if (!isPhone()) return;
  if (_closeTransientWindow()) {
    if (history.state?.__hfPhoneWindow) history.back();
    return;
  }
  goBackPhonePage();
}

function _applyPhoneMapFilter(filter) {
  const chip = [...document.querySelectorAll("#map-filter-chips .map-filter-pill")].find((button) => filter === "events"
    ? button.dataset.mapEvents === "true"
    : button.dataset.mapType === filter);
  if (!chip && filter === "mosque") {
    window.dispatchEvent(new CustomEvent("hf:phone-map-filter-request", { detail: { type: filter } }));
    return;
  }
  if (chip && !chip.classList.contains("active")) chip.click();
  else if (chip) window.dispatchEvent(new CustomEvent("hf:phone-map-filter-focus"));
}

async function _openHomeQibla() {
  try {
    const { openQibla } = await import("./qibla.js");
    await openQibla();
  } catch (err) {
    console.error("[Phone home] Failed to open Qibla:", err);
  }
}

function _wireHome() {
  document.getElementById("phone-home-page")?.addEventListener("click", (event) => {
    if (event.target.closest("[data-phone-qibla]")) {
      void _openHomeQibla();
      return;
    }
    const eventButton = event.target.closest("button[data-phone-event-id]");
    if (eventButton) {
      window.dispatchEvent(new CustomEvent(EVT.PHONE_EVENT_OPEN, { detail: { id: eventButton.dataset.phoneEventId } }));
      return;
    }
    const pageButton = event.target.closest("button[data-phone-page]");
    if (pageButton) {
      navigatePhonePage(pageButton.dataset.phonePage);
      if (pageButton.dataset.phoneMapFilter) requestAnimationFrame(() => _applyPhoneMapFilter(pageButton.dataset.phoneMapFilter));
      return;
    }
    const placeButton = event.target.closest("[data-phone-place-id]");
    if (placeButton) window.dispatchEvent(new CustomEvent(EVT.PHONE_PLACE_OPEN, { detail: { id: placeButton.dataset.phonePlaceId } }));
  });
  document.getElementById("phone-home-search-input")?.addEventListener("input", (event) => {
    _homeSearchQuery = event.target.value;
    _renderHomeSearch();
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".phone-home-search")) _hideHomeSearchOverlay();
  });
  const openSettings = () => navigatePhonePage("menu");
  document.getElementById("phone-profile-menu-action")?.addEventListener("click", openSettings);
  document.getElementById("phone-profile-settings-btn")?.addEventListener("click", openSettings);
}

export function initPhonePages({ initialPage } = {}) {
  if (_initialised) return;
  _initialised = true;
  _account = isLocalDemoProfileEnabled() ? LOCAL_DEMO_ACCOUNT : null;
  window.addEventListener("popstate", (event) => {
    if (!isPhone()) return;
    if (!event.state?.__hfPhoneWindow) _closeTransientWindow();
    navigatePhonePage(event.state?.__hfPhonePage || "map", { fromPopstate: true });
  });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isPhone()) _handlePhoneBack();
  });
  window.addEventListener(EVT.AUTH_CHANGED, (event) => {
    _account = event.detail?.account || null;
    _renderProfileAccountState();
    _renderHome();
  });
  window.addEventListener("hf:prayer-ready", (event) => {
    _prayerSnapshot = event.detail || null;
    _renderPrayer();
  });
  window.addEventListener("hf:places-data-ready", () => {
    const data = window.HFPhoneData;
    const places = data?.getPlaces?.();
    const events = data?.getEvents?.();
    if (places === _homePlacesReference && events === _homeEventsReference) return;
    _homePlacesReference = places;
    _homeEventsReference = events;
    _homeLocationKey = "";
    void _syncHomeLocation();
  });
  window.addEventListener("hf:current-location-updated", _syncHomeLocation);
  _wireHome();
  window.addEventListener("resize", () => syncPhoneNavPill());
  const mapTab = document.getElementById("dir-btn");
  if (mapTab) {
    mapTab.setAttribute("aria-label", isPhone() ? "Maps" : "Directions");
    const label = mapTab.querySelector(".tab-label");
    if (label) label.textContent = isPhone() ? "Maps" : "Routes";
  }
  if (!isPhone()) return;
  _observePhoneTopbars();
  const page = initialPage || (_hasIncomingSharedState() ? "map" : "home");
  history.replaceState({ ...(history.state || {}), __hfPhonePage: page }, "", location.href);
  _render(page, null);
  void _syncHomeLocation();
  _prayerTimer = window.setInterval(() => _renderPrayer(), 30000);
}
