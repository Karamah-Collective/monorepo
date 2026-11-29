import { isNative } from "./capacitor-bridge.js";
import { focusMapPoint, map, scheduleMapViewportSync } from "./map-init.js";
import { appSettingsReady, getAppSettings, getExpandedSearchTerms } from "./app-settings.js";
import { PLACE_CONFIG, iconContent, makePlaceMarkerHTML, getThemeRailShopPurple, typeIcon, GOOGLE_G_LOGO_SVG } from "./icons.js";
import { esc, escA, copyToClipboard, showToast, showActionToast, hideLoadingToast, buildShareUrl, shareUrl, encryptToken, decryptToken, _decodeLegacyToken, decodeCompactRoute, decodeCompactPin, initSheetDrag, animateSheetHeight, animateElementHeight, getSavedPins, removeSavedPin, haversineDistance, getTurnstileToken, requestLocation, getHomeLocation, getCurrentLocationState, showConfirmDialog, hasGeolocation, getCurrentPosition, isReduceMotionActive } from "./utils.js";
import { TURNSTILE_SITE_KEY, isInsideFinland } from "./config.js";
import { setActiveTab, refreshHeatmapSource, isHeatmapActive, syncHomeMarker, showCurrentLocation } from "./map-controls.js";
import { dir, placeDestMarker, updateGoButton, openDirPanel, stopPick, loadSharedRoute, setFromPlacesContext, searchDirLocations, resetDirectionsForNewRequest } from "./directions.js";
import { track } from "./analytics.js";
import { DAY_NAMES, DAY_NAMES_SHORT, FREQUENCY_OPTIONS, ORDINAL_OPTIONS, buildPattern, parsePattern, formatRecurrence, resolveOccurrences, nextOccurrence } from "./event-recurrence.js";
import { getPlaceRating, buildStarDisplay, renderPlaceReviews, openPlaceReviewForm, openReviewsOverlay, loadReviews, hydrateReviews, registerPlaceMediaAvailability } from "./reviews.js";
import { openPlacePhotoUpload } from "./place-photos.js";
import { EVT } from "./events.js";
import { addVerifiedEventVisit, addVerifiedVisit, eventHasEnded, eventHasOccurred, getTimelineCooldown, peekEventTimelineEligibility, peekTimelineEligibility } from "./timeline.js";
import { clearPhoneWindowState, getPhonePage, goBackPhonePage, isPhone, navigatePhonePage, pushPhoneWindowState } from "./phone-pages.js";
import { HSL_STYLE } from "./map-style.js";

export let placesData = [];
export let tagsData = {};
export let eventsData = [];
export let placesLoaded = false;
let eventsLoaded = false;

function _initStickyFormFooters() {
  document.querySelectorAll("#suggest-form, #event-form, #edit-form, #wish-form, #contact-form").forEach((form) => {
    const submit = form.querySelector("button[type=submit]");
    if (!submit || form.querySelector(":scope > .form-scroll-body")) return;
    const body = document.createElement("div");
    body.className = "form-scroll-body";
    const footer = document.createElement("div");
    footer.className = "form-submit-footer";
    [...form.children].forEach((child) => {
      if (child !== submit && !child.classList.contains("form-legal")) body.append(child);
    });
    footer.append(submit);
    const legal = form.querySelector(".form-legal");
    if (legal) footer.append(legal);
    form.replaceChildren(body, footer);
  });
}

_initStickyFormFooters();

function publishPhoneData(status = "ready") {
  eventsLoaded = status === "ready" || status === "error";
  window.HFPhoneData = {
    getPlaces: () => placesData,
    getEvents: () => eventsData,
    status,
  };
  window.dispatchEvent(new Event("hf:places-data-ready"));
}

const _localPreviewHosts = new Set(["localhost", "127.0.0.1", "::1"]);

function _isLocalPreview() {
  return _localPreviewHosts.has(location.hostname);
}

function _localDemoEvents() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dateAfter = (days) => {
    const date = new Date(today);
    date.setDate(date.getDate() + days);
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  };
  return [
    { id: "local-test-past-1", title: "Past community breakfast", date: "2026-10-18", time: "10:00", endTime: "12:00", locationName: "Helsinki City Hall", city: "Helsinki", address: "Pohjoisesplanadi 11-13, Helsinki", lat: 60.1688, lng: 24.9521, description: "Past event fixture for testing the Past filter and attendance." },
    { id: "local-test-past-2", title: "Past sisters gathering", date: "2026-10-20", time: "17:30", endTime: "19:00", placeId: "pa61kp", locationName: "Espoo Muslim Center", city: "Espoo", address: "Kuunkehä 2A, Espoo", lat: 60.1709733, lng: 24.7268367, description: "Past event fixture for testing attendance." },
    { id: "local-test-past-3", title: "Past charity packing", date: "2026-10-21", time: "14:00", endTime: "16:00", locationName: "Vantaa City Hall", city: "Vantaa", address: "Asematie 7, Vantaa", lat: 60.2938, lng: 25.0373, description: "Past event fixture for testing attendance." },
    { id: "local-test-today-10", title: "Morning coffee circle", date: "2026-10-22", time: "10:00", endTime: "11:00", locationName: "Oodi Helsinki Central Library", city: "Helsinki", address: "Töölönlahdenkatu 4, Helsinki", lat: 60.1731, lng: 24.9382, description: "Today-only fixture: 10:00–11:00 Finland time." },
    { id: "local-test-today-12", title: "Lunch and learn", date: "2026-10-22", time: "12:00", endTime: "13:30", locationName: "Arabia Campus", city: "Helsinki", address: "Hämeentie 135, Helsinki", lat: 60.207, lng: 24.979, description: "Today-only fixture: 12:00–13:30 Finland time." },
    { id: "local-test-today-14", title: "Community workshop", date: "2026-10-22", time: "14:00", endTime: "15:30", locationName: "Leppävaara Library", city: "Espoo", address: "Leppävaarankatu 9, Espoo", lat: 60.219, lng: 24.813, description: "Today-only fixture: 14:00–15:30 Finland time." },
    { id: "local-test-today-16", title: "Family activity hour", date: "2026-10-22", time: "16:00", endTime: "18:00", locationName: "Tikkurila Library", city: "Vantaa", address: "Lummetie 4, Vantaa", lat: 60.294, lng: 25.038, description: "Today-only fixture: 16:00–18:00 Finland time." },
    { id: "local-test-today-19", title: "Evening study circle", date: "2026-10-22", time: "19:00", endTime: "20:30", placeId: "tsatr6", locationName: "Masjid Al-Huda (Helsinki Islamic Center)", city: "Helsinki", address: "Veturitori 2, Helsinki", lat: 60.1997356, lng: 24.9375732, description: "Today-only fixture: 19:00-20:30 Finland time." },
    { id: "local-test-today-21", title: "Late community talk", date: "2026-10-22", time: "21:00", endTime: "22:00", locationName: "Tampere Hall", city: "Tampere", address: "Yliopistonkatu 55, Tampere", lat: 61.494, lng: 23.775, description: "Today-only fixture: 21:00–22:00 Finland time." },
    { id: "local-test-recurring", title: "Recurring Thursday circle", date: "2026-10-01", time: "18:00", endTime: "19:30", recurring: true, recurrence: "weekly:4", placeId: "cxjnht", locationName: "Suomen Islamilainen Yhdyskunta", city: "Helsinki", address: "Lönnrotinkatu 22, Helsinki", lat: 60.1646603, lng: 24.9342426, description: "Recurring fixture for testing attendance and one timeline entry per occurrence." },
    { id: "local-demo-friday", title: "Friday gathering", date: dateAfter(1), time: "18:30", endTime: "20:00", placeId: "cxjnht", locationName: "Suomen Islamilainen Yhdyskunta", city: "Helsinki", address: "Lönnrotinkatu 22, Helsinki", lat: 60.1646603, lng: 24.9342426, description: "A weekly community gathering." },
    { id: "local-demo-dinner", title: "Community dinner", date: dateAfter(4), time: "17:00", endTime: "20:30", locationName: "Teurastamo", city: "Helsinki", address: "Työpajankatu 2, Helsinki", lat: 60.188, lng: 24.977, description: "Food, conversation, and new connections." },
    { id: "local-demo-women", title: "Women in the city", date: dateAfter(8), time: "12:00", endTime: "14:00", locationName: "Arabia Campus", city: "Helsinki", address: "Hämeentie 135, Helsinki", lat: 60.207, lng: 24.979, description: "A relaxed community conversation." },
    { id: "local-demo-quran", title: "Quran study circle", date: dateAfter(2), time: "19:00", endTime: "20:30", placeId: "pa61kp", locationName: "Espoo Muslim Center", city: "Espoo", address: "Kuunkehä 2A, Espoo", lat: 60.1709733, lng: 24.7268367, description: "An open weekly study circle for all levels." },
    { id: "local-demo-youth", title: "Youth workshop", date: dateAfter(6), time: "15:00", endTime: "17:00", locationName: "Leppävaara Library", city: "Espoo", address: "Leppävaarankatu 9, Espoo", lat: 60.219, lng: 24.813, description: "Creative activities, conversation, and community." },
    { id: "local-demo-families", title: "Family afternoon", date: dateAfter(10), time: "13:00", endTime: "16:00", locationName: "Tikkurila Library", city: "Vantaa", address: "Lummetie 4, Vantaa", lat: 60.294, lng: 25.038, description: "An easygoing afternoon for families and neighbours." },
    { id: "local-demo-charity", title: "Charity packing day", date: dateAfter(12), time: "10:00", endTime: "14:00", locationName: "Vantaa City Hall", city: "Vantaa", address: "Asematie 7, Vantaa", lat: 60.2938, lng: 25.0373, description: "Help prepare food parcels for local families." },
    { id: "local-demo-bookclub", title: "Muslim authors book club", date: dateAfter(15), time: "18:00", endTime: "19:30", locationName: "Turku Main Library", city: "Turku", address: "Linnankatu 2, Turku", lat: 60.451, lng: 22.266, description: "A monthly discussion of Muslim writers and stories." },
    { id: "local-demo-foodwalk", title: "Halal food walk", date: dateAfter(18), time: "16:00", endTime: "19:00", locationName: "Turku Market Square", city: "Turku", address: "Eerikinkatu 10, Turku", lat: 60.451, lng: 22.267, description: "Discover local halal food spots together." },
    { id: "local-demo-newcomers", title: "Newcomers coffee", date: dateAfter(20), time: "11:00", endTime: "13:00", locationName: "Tampere Hall", city: "Tampere", address: "Yliopistonkatu 55, Tampere", lat: 61.494, lng: 23.775, description: "Meet people and find your footing in a new city." },
    { id: "local-demo-art", title: "Community art evening", date: dateAfter(23), time: "18:30", endTime: "21:00", locationName: "Tampere Art Museum", city: "Tampere", address: "Puutarhakatu 34, Tampere", lat: 61.498, lng: 23.751, description: "An evening of art, tea, and conversation." },
    { id: "local-demo-sisters", title: "Sisters circle", date: dateAfter(26), time: "17:30", endTime: "19:00", placeId: "tsatr6", locationName: "Masjid Al-Huda (Helsinki Islamic Center)", city: "Helsinki", address: "Veturitori 2, Helsinki", lat: 60.1997356, lng: 24.9375732, description: "A welcoming space for reflection and community." },
  ];
}

function _eventsForEnvironment(events) {
  if (Array.isArray(events) && events.length) return events;
  return _isLocalPreview() ? _localDemoEvents() : (Array.isArray(events) ? events : []);
}

const METRES_PER_KILOMETRE = 1000;

const CORE_TAG_DEFAULTS = {
  restaurant: [
    { id: "restaurant_type", label: "Food Type" },
    { id: "no_alcohol", label: "No Alcohol" },
    { id: "halal_status", label: "Halal Status" },
    { id: "cuisine", label: "Cuisine" },
  ],
  restaurant_restaurant_type: [
    { id: "restaurant_type_restaurant", label: "Restaurant" },
    { id: "restaurant_type_cafe", label: "Cafe" },
    { id: "restaurant_type_bakery", label: "Bakery" },
    { id: "restaurant_type_dessert", label: "Dessert" },
    { id: "restaurant_type_food_truck", label: "Food Truck" },
    { id: "restaurant_type_catering", label: "Catering" },
    { id: "restaurant_type_takeaway", label: "Takeaway" },
    { id: "restaurant_type_buffet", label: "Buffet" },
  ],
  service: [
    { id: "service_type", label: "Service Type" },
    { id: "halal_meat", label: "Halal Meat" },
    { id: "halal_butchery", label: "Butchery" },
    { id: "halal_groceries", label: "Groceries" },
    { id: "asian_products", label: "Asian" },
    { id: "african_products", label: "African" },
    { id: "arab_products", label: "Arab" },
    { id: "halal_certified", label: "Certified" },
    { id: "muslim_owned", label: "Muslim-owned" },
  ],
  service_service_type: [
    { id: "service_type_grocery", label: "Grocery" },
    { id: "service_type_butchery", label: "Butchery" },
    { id: "service_type_bookshop", label: "Bookshop" },
    { id: "service_type_salon", label: "Salon" },
    { id: "service_type_clothing", label: "Clothing" },
    { id: "service_type_islamic_goods", label: "Islamic Goods" },
    { id: "service_type_education", label: "Education" },
    { id: "service_type_community_service", label: "Community Service" },
    { id: "service_type_charity", label: "Charity" },
  ],
  space: [
    { id: "space_type", label: "Space Type" },
    { id: "daily_prayers", label: "Daily Prayers" },
    { id: "jummah", label: "Jummah" },
    { id: "taraweeh", label: "Taraweeh" },
    { id: "eid_prayer", label: "Eid Prayer" },
    { id: "janaza", label: "Janaza" },
    { id: "quran_classes", label: "Quran Classes" },
    { id: "wudu", label: "Wudu" },
    { id: "female_prayer", label: "Sisters Section" },
    { id: "female_wudu", label: "Sisters Wudu" },
    { id: "quran_available", label: "Quran Available" },
  ],
  space_space_type: [
    { id: "space_type_mosque", label: "Mosque" },
    { id: "space_type_prayer_place", label: "Prayer Place" },
    { id: "space_type_eid_prayer_place", label: "Eid Prayer Place" },
    { id: "space_type_cemetery", label: "Cemetery" },
    { id: "space_type_community_hall", label: "Community Hall" },
    { id: "space_type_event_space", label: "Event Space" },
    { id: "space_type_classroom", label: "Classroom" },
    { id: "space_type_wudu_facility", label: "Wudu Facility" },
    { id: "space_type_sisters_space", label: "Sisters Space" },
  ],
};

function _ensureCoreTagDefaults() {
  for (const [key, defaults] of Object.entries(CORE_TAG_DEFAULTS)) {
    const existing = Array.isArray(tagsData[key]) ? tagsData[key] : [];
    const seen = new Set(existing.map((tag) => tag.id));
    tagsData[key] = [
      ...existing,
      ...defaults.filter((tag) => !seen.has(tag.id)),
    ];
  }
}

function _hasTagPrefix(tags, prefix) {
  return Object.keys(tags || {}).some((id) => id.startsWith(prefix) && tags[id] === true);
}

function _normalizePlaceCategoryTags() {
  placesData.forEach((place) => {
    place.tags = place.tags && typeof place.tags === "object" && !Array.isArray(place.tags) ? place.tags : {};
    if (SERVICE_TYPES.has(place.type) && !_hasTagPrefix(place.tags, "service_type_")) {
      place.tags.service_type_grocery = true;
    }
    if (place.type === "restaurant" && !_hasTagPrefix(place.tags, "restaurant_type_")) {
      place.tags.restaurant_type_restaurant = true;
    }
    if (SPACE_TYPES.has(place.type) && !_hasTagPrefix(place.tags, "space_type_")) {
      if (place.type === "mosque") place.tags.space_type_mosque = true;
      else if (place.type === "cemetery") place.tags.space_type_cemetery = true;
      else place.tags.space_type_prayer_place = true;
    }
  });
}

/** Returns place.sponsor if sponsorship is active today, otherwise null. */
export function activeSponsor(place) {
  if (!place.sponsor || place.boycott) return null;
  const today = new Date().toISOString().slice(0, 10);
  if (place.sponsor.startDate && today < place.sponsor.startDate) return null;
  if (place.sponsor.endDate && today > place.sponsor.endDate) return null;
  return place.sponsor;
}

function activePromos(place) {
  if (place.boycott || !getAppSettings().promosEnabled) return [];
  const today = new Date().toISOString().slice(0, 10);
  const rawPromos = Array.isArray(place.promos)
    ? place.promos
    : (place.sponsor?.cta || place.sponsor?.text ? [{ code: place.sponsor.cta || "", description: place.sponsor.text || "" }] : []);
  return rawPromos
    .map((promo) => ({
      code: (promo.code || promo.cta || "").toString().trim(),
      description: (promo.description || promo.text || "").toString().trim(),
      startDate: (promo.startDate || "").toString().trim(),
      endDate: (promo.endDate || "").toString().trim(),
    }))
    .filter((promo) => {
      if (!promo.code && !promo.description) return false;
      if (promo.startDate && today < promo.startDate) return false;
      if (promo.endDate && today > promo.endDate) return false;
      return true;
    });
}
let placeMarkers = [];
let savedPinMarkers = [];
let eventOnlyMarkers = [];
let _renderedSavedMarkerStateKey = null;
let _activeEventDetailId = null;
let _activeEventPlaceId = null;

// Sort subtag arrays (e.g. cuisine) alphabetically by label.
// Called after every tagsData assignment so all consumers get sorted data.
function sortSubtags() {
  _ensureCoreTagDefaults();
  for (const key in tagsData) {
    if (key.indexOf("_") !== -1 && Array.isArray(tagsData[key])) {
      tagsData[key].sort((a, b) => a.label.localeCompare(b.label));
    }
  }
}
let _activePlaceSheetId = null;
let _mapFocusPlaceId = null;
let _mapFocusEventId = null;
let _mapFocusToken = 0;
let _activePlaceSheetReviewsListener = null;
let _activePlaceSheetMediaListener = null;
const _detailLocationMaps = { place: null, event: null };
const _detailLocationObservers = { place: null, event: null };
const DETAIL_MAP_VISIBILITY_THRESHOLD = 0.85;
const DETAIL_MAP_INITIAL_ZOOM = 2;
const DETAIL_MAP_MIN_ZOOM = 11;
const DETAIL_MAP_MAX_ZOOM = 19;
const DETAIL_MAP_TARGET_ZOOM = 13;
const DETAIL_MAP_CAMERA_DURATION = 900;
const DETAIL_MAP_MARKER_INSET = 20;
const PLACE_REVIEW_RETURN_KEY = "hf:place-review-return";

window.addEventListener(EVT.AUTH_CHANGED, (event) => {
  if (!isPhone()) return;
  if (!event.detail?.account) return;
  let intent;
  try { intent = JSON.parse(sessionStorage.getItem(PLACE_REVIEW_RETURN_KEY) || "null"); } catch { /* stale session value */ }
  if (!intent?.placeId) return;
  try { sessionStorage.removeItem(PLACE_REVIEW_RETURN_KEY); } catch { /* session storage may be unavailable */ }
  const resume = () => {
    const place = placesData.find((item) => String(item.id) === String(intent.placeId));
    if (!place) return;
    openPlaceSheet(place);
    const section = placeSheetBody.querySelector(`.pp-reviews-detail[data-place-id="${CSS.escape(String(place.id))}"]`);
    if (section) _scrollPlaceReviewsIntoView(section);
    if (section) openPlaceReviewForm(section, place.id, place.name);
  };
  if (placesLoaded) resume();
  else window.addEventListener("hf:places-data-ready", resume, { once: true });
});
window.addEventListener(EVT.PHONE_PAGE_CHANGED, (event) => {
  if (event.detail?.previousPage !== "profile" || event.detail?.page === "profile") return;
  try { sessionStorage.removeItem(PLACE_REVIEW_RETURN_KEY); } catch { /* session storage may be unavailable */ }
});
export let activeTypeFilter = "all";
export let activeTagFilters = new Set();

const _BACK_ICON_SVG = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/></svg>`;
// Contact action-row button icon (phone) — reuses the exact path from the existing
// .pp-contact row's tel: link icon.
const _CONTACT_PHONE_ICON_SVG = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>`;

/** Backward-compatible type groups while live data migrates to service/space. */
const SERVICE_TYPES = new Set(["service", "shop"]);
const SPACE_TYPES = new Set(["space", "mosque", "prayer_room", "cemetery"]);
const LIST_FOCUS_TYPE_OPTIONS = [
  { id: "all", label: "All" },
  { id: "space", label: () => getAppSettings().spaceLabel },
  { id: "restaurant", label: () => getAppSettings().foodLabel },
  { id: "service", label: () => getAppSettings().serviceLabel },
  { id: "saved", label: "Saved" },
];
let activeSortField = getAppSettings().defaultSort; // "default" | "name" | "distance" | "date" | "rating"
let activeSortDir = "asc";       // "asc" | "desc"
let userSortLat = null;
let userSortLng = null;
let _listFocusTypeFilters = new Set();

/** Animate open overlay windows whose natural height changes. */
function _animateWindowCardHeight(sourceEl, changeFn) {
  const card = sourceEl?.closest?.("#event-card, #eid-card");
  const overlay = card?.parentElement;
  animateElementHeight(card, changeFn, { skip: overlay?.classList.contains("hide") });
}
let placeSearchQuery = "";       // inline places-panel search text

function _matchesSearchText(text, termGroups) {
  const hay = String(text || "").toLowerCase();
  return termGroups.every((group) => group.some((term) => hay.includes(term)));
}
const collapsedCityGroups = new Set();
let _lastGroupedData = new Map();
let _editOriginalPlace = null;

const SAVED_BOOKMARKED_GROUP = "__saved_bookmarked__";
const SAVED_VISITED_GROUP = "__saved_visited__";
const RECENT_GROUP = "__recent__";
const GROUP_KEY_SEPARATOR = "::";

function _canonicalPlaceType(type) {
  if (SERVICE_TYPES.has(type)) return "service";
  if (SPACE_TYPES.has(type)) return "space";
  return type;
}

function _formPlaceType(type) {
  return _canonicalPlaceType(type || "");
}

function _placeCssColor(type, fallback) {
  return {
    mosque: "var(--success)",
    prayer_room: "var(--hsl-ferry)",
    space: "var(--hsl-ferry)",
    restaurant: "var(--hsl-trunk)",
    shop: "var(--hsl-rail)",
    service: "var(--hsl-rail)",
    cemetery: "var(--cemetery)",
  }[type] || fallback;
}


const placeSheetEl = document.getElementById("place-sheet");
const placeSheetTitle = document.getElementById("place-sheet-title");
const placeSheetToolbarEl = document.getElementById("place-sheet-toolbar");
const placeSheetBody = document.getElementById("place-sheet-body");
// Pinned action row (Directions/Call/Share/Edit) — a sibling of the scrollable
// #place-sheet-body, not a child of it, so it never scrolls out of reach when
// the body's content (e.g. an expanded Hours section) grows tall.
const placeSheetActionsEl = document.getElementById("place-sheet-actions");
const placeSheetCloseBtn = document.getElementById("place-sheet-close");
const placeSheetScrim = document.getElementById("scrim");
let _placeSheetFromListScrollTop = null;

function _scrollPlaceReviewsIntoView(section) {
  const bodyRect = placeSheetBody.getBoundingClientRect();
  placeSheetBody.scrollTo({
    top: placeSheetBody.scrollTop + section.getBoundingClientRect().top - bodyRect.top,
    behavior: document.documentElement.classList.contains("reduce-motion") ? "auto" : "smooth",
  });
}

function _markGoogleBanner(banner, mapsUrl) {
  if (!banner || banner.querySelector(".detail-banner-provider")) return;
  const provider = document.createElement("a");
  provider.className = "detail-banner-provider pp-media-provider";
  provider.href = mapsUrl || "https://maps.google.com";
  provider.target = "_blank";
  provider.rel = "noopener noreferrer";
  provider.translate = false;
  provider.setAttribute("aria-label", "View on Google Maps");
  provider.title = "Google Maps";
  provider.innerHTML = GOOGLE_G_LOGO_SVG;
  provider.addEventListener("click", (event) => event.stopPropagation());
  banner.append(provider);
}

function _loadDetailBanner(banner, place, placeholderCategory) {
  if (!banner) return;
  banner.disabled = true;
  banner.classList.add("detail-banner--loading");
  banner.setAttribute("aria-busy", "true");
  const category = placeholderCategory || (place?.type === "restaurant" ? "Food" : SERVICE_TYPES.has(place?.type) ? "Services" : "Spaces");
  const placeholders = ["Light", "Dark"].map((theme) => {
    const filename = `Manarah_${category}_${theme}_21x9`;
    const picture = document.createElement("picture");
    picture.className = `detail-banner-placeholder detail-banner-placeholder--${theme.toLowerCase()}`;
    const source = document.createElement("source");
    source.type = "image/webp";
    source.srcset = `/assets/placeholders/WEBP/${filename}.webp`;
    const image = document.createElement("img");
    image.className = "detail-banner-image detail-banner-image--placeholder";
    image.src = `/assets/placeholders/PNG/${filename}.png`;
    image.alt = "";
    image.setAttribute("aria-hidden", "true");
    image.decoding = "sync";
    image.loading = "eager";
    image.fetchPriority = "high";
    picture.append(source, image);
    return picture;
  });
  banner.replaceChildren(...placeholders);
  if (!place) {
    banner.classList.remove("detail-banner--loading");
    banner.classList.add("detail-banner--placeholder");
    banner.removeAttribute("aria-busy");
    banner.setAttribute("aria-label", "No photo available");
    return;
  }
  banner.setAttribute("aria-label", "Loading place photo");

  import("./place-media.js")
    .then(async ({ loadGooglePlacePreview, openPlacePhotoFromBanner }) => {
      const preview = await loadGooglePlacePreview(place);
      if (!banner.isConnected) return;
      if (!preview?.src) {
        banner.classList.remove("detail-banner--loading");
        banner.classList.add("detail-banner--placeholder");
        banner.removeAttribute("aria-busy");
        banner.setAttribute("aria-label", "No photo available");
        return;
      }
      const image = new Image();
      image.className = "detail-banner-image detail-banner-image--photo";
      image.alt = "";
      image.setAttribute("aria-hidden", "true");
      image.decoding = "async";
      image.loading = "eager";
      image.fetchPriority = "high";
      image.referrerPolicy = "no-referrer";
      image.addEventListener("error", () => {
        if (!banner.isConnected) return;
        banner.classList.remove("detail-banner--loading");
        banner.classList.add("detail-banner--placeholder");
        banner.removeAttribute("aria-busy");
        banner.setAttribute("aria-label", "No photo available");
      }, { once: true });
      image.addEventListener("load", () => {
        if (!banner.isConnected) return;
        banner.append(image);
        const reveal = () => {
          if (!banner.isConnected) return;
          banner.classList.add("detail-banner--photo");
          banner.classList.remove("detail-banner--loading", "detail-banner--placeholder");
          banner.removeAttribute("aria-busy");
          banner.disabled = false;
          banner.setAttribute("aria-label", category === "Events" ? "View event venue photo" : `View photos of ${place.name}`);
        };
        _markGoogleBanner(banner, preview.sourceUrl);
        if (isReduceMotionActive()) reveal();
        else requestAnimationFrame(reveal);
        banner.addEventListener("click", (event) => {
          event.stopPropagation();
          void openPlacePhotoFromBanner(place, preview.src, banner).catch(() => {});
        });
      }, { once: true });
      image.src = preview.src;
    })
    .catch(() => {
      if (!banner.isConnected) return;
      banner.classList.remove("detail-banner--loading");
      banner.classList.add("detail-banner--placeholder");
      banner.removeAttribute("aria-busy");
      banner.setAttribute("aria-label", "No photo available");
    });
}

function _buildDetailContactPills({ phone, website, mapsUrl, eventUrl } = {}) {
  const row = document.createElement("div");
  row.className = "pp-contact";
  const add = (href, label, external = false, title = label) => {
    const link = document.createElement("a");
    link.className = "pp-contact-link";
    link.href = href;
    link.title = title;
    link.setAttribute("aria-label", label);
    if (external) {
      link.target = "_blank";
      link.rel = "noopener noreferrer";
    }
    const text = document.createElement("span");
    text.className = "pp-contact-label";
    text.textContent = label;
    link.append(text);
    row.append(link);
  };
  if (phone) add(`tel:${phone}`, "Call", false, `Call ${phone}`);
  if (website) add(website, "Website", true);
  if (mapsUrl) add(mapsUrl, "Google Maps", true);
  if (eventUrl) add(eventUrl, "Event page", true);
  return row.childElementCount ? row : null;
}

function _createDetailLocationSection(name, latValue, lngValue, focus = {}) {
  if (!window.maplibregl || latValue == null || lngValue == null) return null;
  const lat = Number(latValue);
  const lng = Number(lngValue);
  if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) return null;

  const section = document.createElement("section");
  section.className = "timeline-section";
  const label = document.createElement("div");
  label.className = "menu-section-label";
  label.textContent = "Location";
  const frame = document.createElement("div");
  frame.className = "detail-location-frame";
  const map = document.createElement("div");
  map.className = "pf-timeline-map detail-location-map";
  map.setAttribute("role", "region");
  map.setAttribute("aria-label", `Map showing ${name}`);
  const expand = document.createElement("button");
  expand.type = "button";
  expand.className = "detail-map-expand";
  expand.setAttribute("aria-label", `Open ${name} on the map`);
  expand.innerHTML = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>`;
  expand.addEventListener("click", (event) => {
    event.stopPropagation();
    window.dispatchEvent(new CustomEvent(EVT.PHONE_MAP_FOCUS, {
      detail: { lat, lng, name, placeId: focus.placeId || "", eventId: focus.eventId || "" },
    }));
  });
  frame.append(map, expand);
  section.append(label, frame);
  return { section, map, lat, lng, name };
}

function _getDetailMapBounds(map, lng, lat) {
  const container = map.getContainer();
  const width = container.clientWidth;
  const height = container.clientHeight;
  if (width <= DETAIL_MAP_MARKER_INSET * 2 || height <= DETAIL_MAP_MARKER_INSET * 2) return null;

  const centerX = width / 2;
  const centerY = height / 2;
  const markerPoint = map.project([lng, lat]);
  const markerMinX = DETAIL_MAP_MARKER_INSET;
  const markerMaxX = width - DETAIL_MAP_MARKER_INSET;
  const markerMinY = DETAIL_MAP_MARKER_INSET;
  const markerMaxY = height - DETAIL_MAP_MARKER_INSET;
  const centerAtMarkerLeft = [
    centerX + markerPoint.x - markerMinX,
    centerY + markerPoint.y - centerY,
  ];
  const centerAtMarkerRight = [
    centerX + markerPoint.x - markerMaxX,
    centerY + markerPoint.y - centerY,
  ];
  const centerAtMarkerTop = [
    centerX + markerPoint.x - centerX,
    centerY + markerPoint.y - markerMinY,
  ];
  const centerAtMarkerBottom = [
    centerX + markerPoint.x - centerX,
    centerY + markerPoint.y - markerMaxY,
  ];
  const west = map.unproject([centerAtMarkerRight[0] - width / 2, centerAtMarkerRight[1]]).lng;
  const east = map.unproject([centerAtMarkerLeft[0] + width / 2, centerAtMarkerLeft[1]]).lng;
  const north = map.unproject([centerAtMarkerBottom[0], centerAtMarkerBottom[1] - height / 2]).lat;
  const south = map.unproject([centerAtMarkerTop[0], centerAtMarkerTop[1] + height / 2]).lat;
  return [[Math.min(west, east), Math.min(south, north)], [Math.max(west, east), Math.max(south, north)]];
}

function _mountDetailLocationMap(kind, preview) {
  if (!preview) return;
  const sheet = kind === "place" ? placeSheetEl : _eventDetailEl;
  requestAnimationFrame(() => {
    if (!preview.map.isConnected || sheet.hidden || sheet.classList.contains("shut") || !window.maplibregl) return;
    _clearDetailLocationMap(kind);
    const scrollRoot = preview.section.closest("#place-sheet-body, #event-detail-body");
    const canObserve = Boolean(scrollRoot && typeof window.IntersectionObserver === "function");
    let fullyVisible = false;
    let mapLoaded = false;
    let hasAnimated = false;
    const map = new window.maplibregl.Map({
      container: preview.map,
      style: HSL_STYLE,
      center: [preview.lng, preview.lat],
      zoom: canObserve ? DETAIL_MAP_INITIAL_ZOOM : DETAIL_MAP_TARGET_ZOOM,
      minZoom: canObserve ? 0 : DETAIL_MAP_MIN_ZOOM,
      maxZoom: DETAIL_MAP_MAX_ZOOM,
      touchPitch: false,
      attributionControl: false,
    });
    _detailLocationMaps[kind] = map;
    const updateMapBoundary = () => {
      if (_detailLocationMaps[kind] !== map) return;
      const bounds = _getDetailMapBounds(map, preview.lng, preview.lat);
      if (bounds) map.setMaxBounds(bounds);
    };
    // Native maxBounds keeps the marker in view without fighting the active touch gesture.
    map.on("zoom", updateMapBoundary);
    map.on("resize", updateMapBoundary);
    updateMapBoundary();
    let observer = null;
    const animateWhenVisible = () => {
      if (!canObserve || !fullyVisible || !mapLoaded || hasAnimated || _detailLocationMaps[kind] !== map) return;
      hasAnimated = true;
      observer?.disconnect();
      if (_detailLocationObservers[kind] === observer) _detailLocationObservers[kind] = null;
      map.easeTo({ zoom: DETAIL_MAP_TARGET_ZOOM, duration: isReduceMotionActive() ? 0 : DETAIL_MAP_CAMERA_DURATION });
      map.once("moveend", () => {
        if (_detailLocationMaps[kind] !== map) return;
        map.setMinZoom(DETAIL_MAP_MIN_ZOOM);
        updateMapBoundary();
      });
    };
    if (canObserve) {
      observer = new window.IntersectionObserver(([entry]) => {
        fullyVisible = entry.isIntersecting && entry.intersectionRatio >= DETAIL_MAP_VISIBILITY_THRESHOLD;
        animateWhenVisible();
      }, { root: scrollRoot, threshold: DETAIL_MAP_VISIBILITY_THRESHOLD });
      _detailLocationObservers[kind] = observer;
      observer.observe(preview.map);
    }
    const markerEl = document.createElement("span");
    markerEl.className = "pf-timeline-map-marker";
    markerEl.setAttribute("aria-label", preview.name);
    markerEl.title = preview.name;
    new window.maplibregl.Marker({ element: markerEl, anchor: "center" })
      .setLngLat([preview.lng, preview.lat])
      .addTo(map);
    map.once("load", () => {
      if (_detailLocationMaps[kind] !== map) return;
      map.resize();
      mapLoaded = true;
      updateMapBoundary();
      animateWhenVisible();
    });
  });
}

function _clearDetailLocationMap(kind) {
  _detailLocationObservers[kind]?.disconnect();
  _detailLocationObservers[kind] = null;
  _detailLocationMaps[kind]?.remove();
  _detailLocationMaps[kind] = null;
}

function _restorePlacesAfterPlaceClose(scrollTop) {
  if (scrollTop === null) return;
  openPlacesSheet();
  requestAnimationFrame(() => {
    const scrollEl = document.getElementById("places-scroll");
    if (scrollEl) scrollEl.scrollTop = scrollTop;
  });
}

/**
 * Highlight the marker for the given place id as "selected" (mk-selected)
 * and clear that state off every other marker — so it's visually obvious
 * on the map which place the open sheet belongs to. Pass null to just clear
 * the highlight. Re-applied after addPlaceMarkers() rebuilds markers (e.g.
 * on a filter change) so the highlight survives while the sheet stays open.
 * @param {string|number|null} placeId
 * @returns {void}
 */
function _setActiveMarker(placeId) {
  document.querySelectorAll(".place-mk-wrap.mk-selected").forEach((el) => el.classList.remove("mk-selected"));
  if (placeId == null) return;
  const el = document.querySelector(`.place-mk-wrap[data-place-id="${CSS.escape(String(placeId))}"]`);
  if (el) el.classList.add("mk-selected");
}

function _focusedMarkerId() {
  return _activePlaceSheetId || _mapFocusPlaceId || (_activeEventDetailId ? _activeEventPlaceId : null);
}

function _setActiveEventMarker(eventId) {
  document.querySelectorAll(".event-mk-wrap.event-mk-selected").forEach((el) => el.classList.remove("event-mk-selected"));
  if (eventId == null) return;
  const el = document.querySelector(`.event-mk-wrap[data-event-id="${CSS.escape(String(eventId))}"]`);
  if (el) el.classList.add("event-mk-selected");
}

/** Close the place-detail sheet and clear its active-marker tracking state. */
export function closePlaceSheet() {
  _clearDetailLocationMap("place");
  const placesScrollTop = _placeSheetFromListScrollTop;
  if (placeSheetEl._animCleanup) { clearTimeout(placeSheetEl._animCleanup); placeSheetEl._animCleanup = null; }
  if (placeSheetEl._hideTimeout) { clearTimeout(placeSheetEl._hideTimeout); placeSheetEl._hideTimeout = null; }
  if (_activePlaceSheetReviewsListener) {
    window.removeEventListener("hf:reviews-loaded", _activePlaceSheetReviewsListener);
    _activePlaceSheetReviewsListener = null;
  }
  if (_activePlaceSheetMediaListener) {
    window.removeEventListener(EVT.PLACE_MEDIA_CHANGED, _activePlaceSheetMediaListener);
    _activePlaceSheetMediaListener = null;
  }
  _activePlaceSheetId = null;
  clearPhoneWindowState();
  _placeSheetFromListScrollTop = null;
  _setActiveMarker(_mapFocusPlaceId);
  placeSheetSnap.close();
  placeSheetScrim.classList.add("hide");
  _restorePlacesAfterPlaceClose(placesScrollTop);
  placeSheetEl._hideTimeout = setTimeout(() => {
    placeSheetEl.hidden = true;
    placeSheetSnap.cleanup();
    placeSheetEl._hideTimeout = null;
  }, 400);
}

function _setPlaceSheetCloseAsBack(label = "Back") {
  placeSheetCloseBtn.setAttribute("aria-label", label);
  placeSheetCloseBtn.innerHTML = _BACK_ICON_SVG;
  placeSheetCloseBtn.classList.add("place-sheet-close--back");
}

placeSheetCloseBtn.addEventListener("click", closePlaceSheet);

// When a tag's name is phrased as an absence ("No Alcohol"), the false-state chip
// would read "✗ No Alcohol" — a confusing double negative. Map tag IDs to the label
// that should be shown when the value is false so the chip always states a fact.
const TAG_NEG_LABELS = {
  no_alcohol: "Serves alcohol",
};
// Also remap display labels for the true-state where the stored label is negative-phrased.
const TAG_POS_LABELS = {
  no_alcohol: "Alcohol-free",
};

// Tags whose true-state should use an amber/warn chip instead of green.
const WARN_TAGS = new Set(["partially_halal"]);

// Price level as returned by Google (0-4) → display label.
const PRICE_LEVEL_LABELS = ["Free", "€", "€€", "€€€", "€€€€"];

// Builds neutral info chips (price level, accessibility, service options) sourced from
// Google Place Details enrichment — absence of a flag means "unknown", never "no", so
// these only ever appear when Google explicitly confirmed them.
function _buildPlaceInfoChipsHTML(place) {
  const chips = [];
  if (place.priceLevel != null && PRICE_LEVEL_LABELS[place.priceLevel]) {
    chips.push(`<span class="pp-chip pp-info-chip">${PRICE_LEVEL_LABELS[place.priceLevel]}</span>`);
  }
  if (place.wheelchairAccessible) chips.push(`<span class="pp-chip pp-info-chip">Wheelchair accessible</span>`);
  if (place.dineIn) chips.push(`<span class="pp-chip pp-info-chip">Dine-in</span>`);
  if (place.takeout) chips.push(`<span class="pp-chip pp-info-chip">Takeout</span>`);
  if (place.delivery) chips.push(`<span class="pp-chip pp-info-chip">Delivery</span>`);
  if (place.reservable) chips.push(`<span class="pp-chip pp-info-chip">Reservations</span>`);
  if (place.curbsidePickup) chips.push(`<span class="pp-chip pp-info-chip">Curbside pickup</span>`);
  if (place.servesVegetarian) chips.push(`<span class="pp-chip pp-info-chip">Vegetarian options</span>`);
  return chips.join("");
}

// Expandable tag groups where only one child may be selected at a time (radio behaviour).
const EXCLUSIVE_GROUPS = new Set(["halal_status"]);
const REQUIRED_TYPE_GROUPS = { restaurant: "restaurant_type", service: "service_type", space: "space_type" };
const CUSTOM_TAG_GROUP_PREFIX = { cuisine: "cuisine", restaurant_type: "restaurant_type", service_type: "service_type", space_type: "space_type" };
function _typeGroupLabel(groupId) {
  return ({
    restaurant_type: getAppSettings().foodLabel,
    service_type: getAppSettings().serviceLabel,
    space_type: getAppSettings().spaceLabel,
  })[groupId] || "";
}
const EID_SPACE_TYPE_TAG = "space_type_eid_prayer_place";
const FOOD_OPTIONAL_TAGS = ["no_alcohol", "halal_status", "cuisine"];
const OPTIONAL_TAGS_BY_TYPE_TAG = {
  restaurant_type_restaurant: FOOD_OPTIONAL_TAGS,
  restaurant_type_cafe: FOOD_OPTIONAL_TAGS,
  restaurant_type_bakery: FOOD_OPTIONAL_TAGS,
  restaurant_type_dessert: FOOD_OPTIONAL_TAGS,
  restaurant_type_food_truck: FOOD_OPTIONAL_TAGS,
  restaurant_type_catering: FOOD_OPTIONAL_TAGS,
  restaurant_type_takeaway: FOOD_OPTIONAL_TAGS,
  restaurant_type_buffet: FOOD_OPTIONAL_TAGS,
  service_type_grocery: ["halal_meat", "halal_groceries", "asian_products", "african_products", "arab_products", "halal_certified", "muslim_owned"],
  service_type_butchery: ["halal_meat", "halal_butchery", "halal_certified", "muslim_owned"],
  service_type_bookshop: ["muslim_owned", "halal_certified"],
  service_type_salon: ["muslim_owned"],
  service_type_clothing: ["muslim_owned"],
  service_type_islamic_goods: ["muslim_owned", "halal_certified"],
  service_type_education: ["muslim_owned"],
  service_type_community_service: ["muslim_owned"],
  service_type_charity: ["muslim_owned"],
  space_type_mosque: ["daily_prayers", "jummah", "taraweeh", "eid_prayer", "janaza", "quran_classes", "wudu", "female_prayer", "female_wudu", "quran_available"],
  space_type_prayer_place: ["daily_prayers", "jummah", "taraweeh", "wudu", "female_prayer", "female_wudu", "quran_available"],
  space_type_eid_prayer_place: [],
  space_type_cemetery: ["janaza"],
  space_type_community_hall: ["quran_classes", "wudu", "female_prayer", "female_wudu", "quran_available"],
  space_type_event_space: ["quran_classes", "wudu", "female_prayer", "female_wudu"],
  space_type_classroom: ["quran_classes", "female_prayer", "quran_available"],
  space_type_wudu_facility: ["wudu", "female_wudu"],
  space_type_sisters_space: ["female_prayer", "female_wudu", "quran_available"],
};

// Returns all displayable tags for a type, replacing expandable parent tags with their subtags.
// Convention: if tagsData[type + "_" + tag.id] exists, tag is expandable.
function getDisplayTags(type) {
  const tagType = _canonicalPlaceType(type);
  const base = tagsData[tagType] || [];
  const result = [];
  for (const tag of base) {
    const subKey = `${tagType}_${tag.id}`;
    if (tagsData[subKey]) {
      result.push(...(tagsData[subKey] || []));
    } else {
      result.push(tag);
    }
  }
  return result;
}

function _getTypeGroupKey(type) {
  const tagType = _canonicalPlaceType(type);
  const groupId = REQUIRED_TYPE_GROUPS[tagType];
  return groupId ? `${tagType}_${groupId}` : "";
}

function _getTypeTag(place) {
  const groupKey = _getTypeGroupKey(place.type);
  if (!groupKey) return null;
  return (tagsData[groupKey] || []).find((tag) => place.tags?.[tag.id] === true) || null;
}

function _isTypeTagForPlace(tagId, type) {
  const groupKey = _getTypeGroupKey(type);
  return Boolean(groupKey && (tagsData[groupKey] || []).some((tag) => tag.id === tagId));
}

function _placeSpecificTypeLabel(place) {
  const typeTag = _getTypeTag(place);
  if (typeTag?.label) return typeTag.label;
  const cfg = PLACE_CONFIG[place.type] || PLACE_CONFIG[_canonicalPlaceType(place.type)] || PLACE_CONFIG.mosque;
  return cfg.label || place.type;
}

function _typeTagFallbackIcon(tagId, type) {
  return ({
    restaurant_type_restaurant: "restaurant",
    restaurant_type_cafe: "cafe",
    restaurant_type_bakery: "bakery",
    restaurant_type_dessert: "dessert",
    restaurant_type_food_truck: "truck",
    restaurant_type_catering: "restaurant",
    restaurant_type_takeaway: "restaurant",
    restaurant_type_buffet: "restaurant",
    service_type_grocery: "grocery",
    service_type_butchery: "butchery",
    service_type_bookshop: "book",
    service_type_salon: "salon",
    service_type_clothing: "clothing",
    service_type_islamic_goods: "bag",
    service_type_education: "education",
    service_type_community_service: "hall",
    service_type_charity: "charity",
    space_type_mosque: "mosque",
    space_type_prayer_place: "prayer",
    space_type_eid_prayer_place: "moon",
    space_type_cemetery: "cemetery",
    space_type_community_hall: "hall",
    space_type_event_space: "building",
    space_type_classroom: "classroom",
    space_type_wudu_facility: "wudu",
    space_type_sisters_space: "sisters",
  })[tagId] || (_canonicalPlaceType(type) === "space" ? "prayer" : _canonicalPlaceType(type) === "service" ? "bag" : "restaurant");
}

function _typeTagFallbackColor(tagId, type) {
  return ({
    space_type_mosque: "var(--success)",
    space_type_cemetery: "var(--cemetery)",
    space_type_eid_prayer_place: "var(--gold)",
  })[tagId] || _placeCssColor(type, PLACE_CONFIG[_canonicalPlaceType(type)]?.color || "var(--accent)");
}

function _placeVisual(place) {
  const cfg = PLACE_CONFIG[place.type] || PLACE_CONFIG[_canonicalPlaceType(place.type)] || PLACE_CONFIG.mosque;
  const typeTag = _getTypeTag(place);
  const fallbackIcon = typeTag ? _typeTagFallbackIcon(typeTag.id, place.type) : _typeTagFallbackIcon("", place.type);
  return {
    color: typeTag?.color || _typeTagFallbackColor(typeTag?.id || "", place.type) || _placeCssColor(place.type, cfg.color),
    icon: typeTag?.icon || fallbackIcon,
    fallbackIcon,
    legacyIcon: cfg.icon,
  };
}

function _placeVisualIconHTML(visual) {
  return iconContent(visual.icon, visual.fallbackIcon || "pin");
}

function _isMosquePlace(place) {
  return place?.type === "mosque" || place?.tags?.space_type_mosque === true;
}


// Returns structured tags for the filter bar — expandable parents stay as groups.
function getFilterBarTags(type) {
  const tagType = _canonicalPlaceType(type);
  const base = tagsData[tagType] || [];
  const items = [];
  for (const tag of base) {
    const subKey = `${tagType}_${tag.id}`;
    if (tagsData[subKey]) {
      items.push({ group: true, parent: tag, children: tagsData[subKey] || [] });
    } else {
      items.push({ group: false, tag });
    }
  }
  return items;
}

const SORT_FIELD_LABELS = { default: "Most Relevant", name: "Name", distance: "Distance", date: "Date", rating: "Rating" };
const PLACES_REFINE_SCROLL_DELTA = 6;

function extractCityFromAddress(address) {
  const raw = String(address || "").trim();
  if (!raw) return "";

  const parts = raw.split(/[,،，]/).map((part) => part.trim()).filter(Boolean);
  if (!parts.length) return "";

  let tail = parts[parts.length - 1];
  if (/^finland$/i.test(tail) && parts.length > 1) tail = parts[parts.length - 2];
  return tail.replace(/^\d{5}\s+/, "").trim();
}

function getPlaceCity(place) {
  return String(place.city || extractCityFromAddress(place.address) || "Other places").trim();
}

function _matchesTypeScope(place, type) {
  if (type === "all") return true;
  if (type === "saved") return _isSavedDirectoryPlace(place);
  if (type === "mosque") return _isMosquePlace(place);
  if (type === "service") return SERVICE_TYPES.has(place.type);
  if (type === "space") return SPACE_TYPES.has(place.type);
  return place.type === type;
}

function _isPlacesListFocusActive() {
  return placesSheet?.classList.contains("places-list-focus");
}

function _filterPlacesForCurrentType({ markers = false } = {}) {
  if (_isPlacesListFocusActive() && activeTypeFilter !== "saved" && _listFocusTypeFilters.size) {
    return placesData.filter((place) => [..._listFocusTypeFilters].some((type) => _matchesTypeScope(place, type)));
  }
  if (activeTypeFilter === "all") return placesData;
  if (activeTypeFilter === "saved") return placesData.filter(markers ? _isSavedDirectoryPlace : (p) => isFavourite(p.id));
  if (activeTypeFilter === "mosque") return placesData.filter(_isMosquePlace);
  if (activeTypeFilter === "service") return placesData.filter((p) => SERVICE_TYPES.has(p.type));
  if (activeTypeFilter === "space") return placesData.filter((p) => SPACE_TYPES.has(p.type));
  return placesData.filter((p) => p.type === activeTypeFilter);
}

// Fixed priority so cities always appear in a sensible geographic order
// when there's no home/current-location anchor.
// Lower number = higher priority. Unlisted cities get 99.
const CITY_PRIORITY = new Map([
  ["Helsinki", 1],
  ["Espoo", 2],
  ["Vantaa", 3],
  ["Kauniainen", 4],
  ["Turku", 10],
  ["Tampere", 11],
  ["Oulu", 12],
  ["Jyväskylä", 13],
  ["Kuopio", 14],
  ["Lahti", 15],
  ["Pori", 16],
  ["Joensuu", 17],
  ["Vaasa", 18],
  ["Rovaniemi", 19],
]);
function _cityPriority(city) { return CITY_PRIORITY.get(city) ?? 99; }

function normalizePlacesData(places) {
  return (places || []).map((place) => ({ ...place, city: getPlaceCity(place) }));
}

function getViewportCityCounts(places) {
  if (!map?.getBounds) return new Map();
  const bounds = map.getBounds();
  if (!bounds) return new Map();

  const counts = new Map();
  places.forEach((place) => {
    if (!bounds.contains([place.lng, place.lat])) return;
    const city = getPlaceCity(place);
    counts.set(city, (counts.get(city) || 0) + 1);
  });
  return counts;
}

function getMostRelevantAnchor() {
  const current = getCurrentLocationState();
  if (current.active && current.lat !== null && current.lng !== null) return current;

  const home = getHomeLocation();
  if (home && home.lat !== null && home.lng !== null) return home;

  return null;
}

function getCityMinDistances(places, anchor) {
  const distances = new Map();
  if (!anchor) return distances;

  places.forEach((place) => {
    const city = getPlaceCity(place);
    const dist = haversineDistance(anchor.lat, anchor.lng, place.lat, place.lng);
    const current = distances.get(city);
    if (current === undefined || dist < current) distances.set(city, dist);
  });
  return distances;
}

function compareMostRelevantPlaces(a, b, anchor, viewportCounts, cityDistances) {
  // Featured places get a slight boost within the same city
  const aFeatured = activeSponsor(a) ? 1 : 0;
  const bFeatured = activeSponsor(b) ? 1 : 0;

  const aCity = getPlaceCity(a);
  const bCity = getPlaceCity(b);

  if (anchor) {
    const aDist = cityDistances.get(aCity) ?? Number.POSITIVE_INFINITY;
    const bDist = cityDistances.get(bCity) ?? Number.POSITIVE_INFINITY;
    if (aDist !== bDist) return aDist - bDist;
  }

  const aVisible = viewportCounts.get(aCity) || 0;
  const bVisible = viewportCounts.get(bCity) || 0;
  if (aVisible !== bVisible) return bVisible - aVisible;

  const cityCmp = _cityPriority(aCity) - _cityPriority(bCity);
  if (cityCmp) return cityCmp;
  if (_cityPriority(aCity) === 99 && _cityPriority(bCity) === 99) {
    const alpha = aCity.localeCompare(bCity);
    if (alpha) return alpha;
  }

  // Featured boost: within same city group, featured places float to top
  if (aFeatured !== bFeatured) return bFeatured - aFeatured;

  // Per-item distance within the same city (non-featured tiebreak)
  if (anchor) {
    const itemDistA = haversineDistance(anchor.lat, anchor.lng, a.lat, a.lng);
    const itemDistB = haversineDistance(anchor.lat, anchor.lng, b.lat, b.lng);
    if (itemDistA !== itemDistB) return itemDistA - itemDistB;
  }
  return a.name.localeCompare(b.name);
}

function applySort(arr) {
  const a = [...arr];
  if (activeSortField === "default") {
    const anchor = getMostRelevantAnchor();
    const viewportCounts = getViewportCityCounts(a);
    const cityDistances = getCityMinDistances(a, anchor);
    return a.sort((x, y) => compareMostRelevantPlaces(x, y, anchor, viewportCounts, cityDistances));
  }
  switch (activeSortField) {
    case "name":
      return a.sort((x, y) => activeSortDir === "asc"
        ? x.name.localeCompare(y.name)
        : y.name.localeCompare(x.name));
    case "distance":
      if (userSortLat === null) return a;
      return a.sort((x, y) => {
        const da = haversineDistance(userSortLat, userSortLng, x.lat, x.lng);
        const db = haversineDistance(userSortLat, userSortLng, y.lat, y.lng);
        return activeSortDir === "asc" ? da - db : db - da;
      });
    case "date":
      return a.sort((x, y) => {
        const ax = String(x.addedAt || "");
        const ay = String(y.addedAt || "");
        // Older/imported places may not have an approval timestamp. Keep
        // them together at the end instead of pretending their random ID is
        // a date.
        if (!ax || !ay) {
          if (!ax && !ay) return String(x.name).localeCompare(String(y.name));
          return ax ? -1 : 1;
        }
        const compared = ax.localeCompare(ay);
        if (compared) return activeSortDir === "asc" ? compared : -compared;
        return String(x.name).localeCompare(String(y.name));
      });
    case "rating": {
      return a.sort((x, y) => {
        const rx = getPlaceRating(x.id);
        const ry = getPlaceRating(y.id);
        const ax = rx ? rx.avg : 0;
        const ay = ry ? ry.avg : 0;
        return activeSortDir === "asc" ? ax - ay : ay - ax;
      });
    }
    default: return a;
  }
}

// Favourites — account-scoping model (see src/account-sync.js's module header
// for the full writeup). Signed out: hf_favs in localStorage is the single
// source of truth, as before. Signed in: src/account-sync.js puts this module
// into "cloud mode" via enterCloudFavourites()/exitCloudFavourites() below —
// the in-memory `favourites` Set becomes the account's cloud copy, and
// saveFavourites() stops touching localStorage entirely, so hf_favs reappears
// untouched the moment exitCloudFavourites() runs on sign-out.
let favourites = new Set(JSON.parse(localStorage.getItem("hf_favs") || "[]"));
let _favouritesCloudScoped = false;
// True only for the (usually brief, but real — a GAS cold-start round-trip
// can be hundreds of ms) window between EVT.AUTH_CHANGED firing and
// enterCloudFavourites() actually landing. Without this gate, a favourite
// tapped in that window would write straight into hf_favs (still in local
// mode at that point) and then get silently discarded when the cloud Set
// replaces `favourites` moments later — but the localStorage write already
// happened, reintroducing the exact cross-account local-cache bleed this
// whole account-scoping model exists to prevent. See src/account-sync.js
// and docs/PREFERENCE_LOG.md's adversarial-review follow-up.
let _favouritesSyncPending = false;
function saveFavourites() {
  if (_favouritesCloudScoped) return; // cloud-scoped: local device cache stays untouched while signed in
  localStorage.setItem("hf_favs", JSON.stringify([...favourites]));
}
export function isFavourite(id) { return favourites.has(id); }
/** All currently-favourited place IDs (local or cloud, whichever is active). */
export function getFavouriteIds() { return [...favourites]; }
/**
 * Set (not toggle) a place's favourite state directly, without firing
 * EVT.FAVOURITE_TOGGLED — used by src/account-sync.js only, to roll a
 * favourite's optimistic state back if its background cloud save/unsave
 * request actually fails server-side (the toggle that got rolled back
 * already fired the event once; re-firing it here would re-trigger another
 * sync attempt).
 * @param {string} id
 * @param {boolean} saved
 */
export function setFavouriteState(id, saved) {
  const has = favourites.has(id);
  if (saved === has) return;
  if (saved) favourites.add(id); else favourites.delete(id);
  saveFavourites();
}
export function toggleFavourite(id) {
  if (_favouritesSyncPending) {
    showToast("Still signing in…", "clock", "Try again in a moment");
    return;
  }
  if (favourites.has(id)) favourites.delete(id); else favourites.add(id);
  saveFavourites();
  const saved = favourites.has(id);
  if (saved) track("place_saved", { place_id: id });
  window.dispatchEvent(new CustomEvent(EVT.FAVOURITE_TOGGLED, { detail: { placeId: id, saved } }));
}
/**
 * Block/unblock favourite mutations while a sign-in's cloud-state resolution
 * is still in flight — called by src/account-sync.js only. See
 * `_favouritesSyncPending`'s own comment above for the exact race this closes.
 * @param {boolean} pending
 * @returns {void}
 */
export function setFavouritesSyncPending(pending) {
  _favouritesSyncPending = pending;
}
/**
 * Enter cloud-scoped favourites mode — called once by src/account-sync.js
 * after a sign-in resolves to a cloud state. Local device storage (hf_favs)
 * is never read or written again until exitCloudFavourites() runs.
 * @param {string[]} ids
 * @returns {void}
 */
export function enterCloudFavourites(ids) {
  _favouritesCloudScoped = true;
  favourites = new Set(ids || []);
}
/**
 * Exit cloud-scoped favourites mode (sign-out) — reverts to whatever is in
 * localStorage, untouched throughout the whole cloud session.
 * @returns {void}
 */
export function exitCloudFavourites() {
  _favouritesCloudScoped = false;
  favourites = new Set(JSON.parse(localStorage.getItem("hf_favs") || "[]"));
}

// Visited places — a manual, unverified "I've been here" mark (no GPS check,
// no confirmed date), purely a badge-eligibility signal for the Explorer
// category (see account-profile.js) — NOT the future location-verified
// visitor-timeline feature. Architecturally an exact clone of the favourites
// block above: same account-scoping model (signed out = hf_visited in
// localStorage is truth; signed in = src/account-sync.js's
// enterCloudVisited()/exitCloudVisited() below puts this into cloud-scoped
// mode), own Set, own storage key, own sync-pending guard — deliberately not
// sharing state with favourites even though the mechanics are identical.
let visitedPlaces = new Set(JSON.parse(localStorage.getItem("hf_visited") || "[]"));
let _visitedCloudScoped = false;
let _visitedSyncPending = false;
function saveVisitedPlaces() {
  if (_visitedCloudScoped) return;
  localStorage.setItem("hf_visited", JSON.stringify([...visitedPlaces]));
}
export function isVisited(id) { return visitedPlaces.has(id); }
/** All currently-visited place IDs (local or cloud, whichever is active). */
export function getVisitedIds() { return [...visitedPlaces]; }

function _isSavedDirectoryPlace(place) {
  return isFavourite(place.id) || isVisited(place.id);
}
/**
 * Set (not toggle) a place's visited state directly, without firing
 * EVT.VISITED_TOGGLED — used by src/account-sync.js only, to roll a visit's
 * optimistic state back if its background cloud save/unsave request
 * actually fails server-side. Mirrors setFavouriteState() exactly.
 * @param {string} id
 * @param {boolean} visited
 * @returns {void}
 */
export function setVisitedState(id, visited) {
  const has = visitedPlaces.has(id);
  if (visited === has) return;
  if (visited) visitedPlaces.add(id); else visitedPlaces.delete(id);
  saveVisitedPlaces();
}
export function toggleVisited(id) {
  if (_visitedSyncPending) {
    showToast("Still signing in…", "clock", "Try again in a moment");
    return;
  }
  if (visitedPlaces.has(id)) visitedPlaces.delete(id); else visitedPlaces.add(id);
  saveVisitedPlaces();
  const visited = visitedPlaces.has(id);
  window.dispatchEvent(new CustomEvent(EVT.VISITED_TOGGLED, { detail: { placeId: id, visited } }));
}
/**
 * Block/unblock visited mutations while a sign-in's cloud-state resolution
 * is still in flight — called by src/account-sync.js only. Mirrors
 * setFavouritesSyncPending() exactly.
 * @param {boolean} pending
 * @returns {void}
 */
export function setVisitedSyncPending(pending) {
  _visitedSyncPending = pending;
}
/**
 * Enter cloud-scoped visited mode — called once by src/account-sync.js
 * after a sign-in resolves to a cloud state. Mirrors enterCloudFavourites().
 * @param {string[]} ids
 * @returns {void}
 */
export function enterCloudVisited(ids) {
  _visitedCloudScoped = true;
  visitedPlaces = new Set(ids || []);
}
/**
 * Exit cloud-scoped visited mode (sign-out) — reverts to whatever is in
 * localStorage, untouched throughout the whole cloud session. Mirrors
 * exitCloudFavourites().
 * @returns {void}
 */
export function exitCloudVisited() {
  _visitedCloudScoped = false;
  visitedPlaces = new Set(JSON.parse(localStorage.getItem("hf_visited") || "[]"));
}

// Recently viewed
const RECENT_KEY = "hf_recent";
let recentIds = JSON.parse(localStorage.getItem(RECENT_KEY) || "[]");
function trackRecentlyViewed(id) {
  const nextIds = [id, ...recentIds.filter((x) => x !== id)].slice(0, 5);
  const changed = nextIds.length !== recentIds.length
    || nextIds.some((value, index) => value !== recentIds[index]);
  recentIds = nextIds;
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(recentIds)); } catch (_) {}
  if (changed) {
    window.dispatchEvent(new CustomEvent(EVT.RECENTLY_VIEWED_CHANGED, {
      detail: { kind: "place", id },
    }));
  }
}

// User location for distance badges
let userLocLat = null, userLocLng = null;

// Resolve the best available location: live GPS (priority) → home (fallback).
// Sets userLocLat/Lng so distance badges and sort work.
function _resolveUserLocation() {
  const live = getCurrentLocationState();
  if (live.active && live.lat !== null) {
    userLocLat = live.lat;
    userLocLng = live.lng;
    return;
  }
  // Fall back to home when live location is inactive
  const home = getHomeLocation();
  if (home && home.lat !== null) {
    userLocLat = home.lat;
    userLocLng = home.lng;
  }
}

async function tryGetUserLocation() {
  // Always refresh from live/home first
  _resolveUserLocation();
  if (userLocLat !== null || !hasGeolocation()) return;
  // Only silently grab location if already granted — don't trigger a prompt
  // just for distance badges. The prompt should appear on explicit user actions.
  try {
    const perm = await navigator.permissions.query({ name: "geolocation" });
    if (perm.state !== "granted") return;
  } catch (_) { /* permissions API not supported — skip silent grab */ return; }
  getCurrentPosition(
    (pos) => {
      userLocLat = pos.coords.latitude;
      userLocLng = pos.coords.longitude;
      const list = document.getElementById("places-list");
      if (list && list.children.length) renderPlacesList();
    },
    () => {},
    { enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 },
  );
}
function formatDist(km) {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`;
}

const _starPath = `<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>`;

function _highlightMatch(escaped, q) {
  if (!q) return escaped;
  const safe = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return escaped.replace(new RegExp(`(${safe})`, "gi"), "<mark>$1</mark>");
}

// ── Opening hours helpers ────────────────────────────────────────────────────
const _DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const _DAY_LABELS = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };
const _DAY_LABELS_FULL = { mon: "Monday", tue: "Tuesday", wed: "Wednesday", thu: "Thursday", fri: "Friday", sat: "Saturday", sun: "Sunday" };
// "Opening soon" / "closing soon" badge threshold, in minutes.
const HOURS_SOON_THRESHOLD_MIN = 30;

/**
 * Parse a single day's hours string (e.g. "09:00-17:00,18:00-21:00") into
 * minute-of-day open/close ranges. Shared by isPlaceOpenNow() and getHoursStatus()
 * so the range-parsing logic lives in exactly one place.
 * @param {string|null|undefined} dayStr - Raw hours string for one day, or falsy if closed
 * @returns {{openMin: number, closeMin: number}[]} Parsed ranges, empty if closed/malformed
 */
function _parseDayRanges(dayStr) {
  if (!dayStr) return [];
  return dayStr
    .split(",")
    .map((range) => {
      const [open, close] = range.trim().split("-");
      if (!open || !close) return null;
      const [oh, om] = open.split(":").map(Number);
      const [ch, cm] = close.split(":").map(Number);
      return { openMin: oh * 60 + om, closeMin: ch * 60 + cm };
    })
    .filter(Boolean);
}

/**
 * Check if a place is currently open based on its hours data.
 * @param {{ [day: string]: string | null }} hours - Opening hours object
 * @returns {boolean | null} true=open, false=closed, null=unknown
 */
function isPlaceOpenNow(hours) {
  if (!hours || typeof hours !== "object") return null;
  const now = new Date();
  const dayKey = _DAY_KEYS[(now.getDay() + 6) % 7]; // JS getDay: 0=Sun → shift to mon=0
  const ranges = _parseDayRanges(hours[dayKey]);
  if (!ranges.length) return false;
  const nowMin = now.getHours() * 60 + now.getMinutes();
  return ranges.some((r) => nowMin >= r.openMin && nowMin < r.closeMin);
}

/**
 * Get a richer 4-state open/closed status for badge display — same underlying
 * data as isPlaceOpenNow(), but additionally distinguishes "closing soon" and
 * "opening soon" within a HOURS_SOON_THRESHOLD_MIN-minute window, so the badge
 * can warn a visitor before they arrive at an about-to-close place. Kept as a
 * separate function (rather than changing isPlaceOpenNow()'s return shape) so
 * the two existing true/false/null filter call sites are unaffected.
 * @param {{ [day: string]: string | null }} hours - Opening hours object
 * @returns {"open"|"closing-soon"|"closed"|"opening-soon"|null} Status, or null if no hours data
 */
function getHoursStatus(hours) {
  if (!hours || typeof hours !== "object") return null;
  const now = new Date();
  const dayIdx = (now.getDay() + 6) % 7; // JS getDay: 0=Sun → shift to mon=0
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const todayRanges = _parseDayRanges(hours[_DAY_KEYS[dayIdx]]);

  const openRange = todayRanges.find((r) => nowMin >= r.openMin && nowMin < r.closeMin);
  if (openRange) {
    return (openRange.closeMin - nowMin) <= HOURS_SOON_THRESHOLD_MIN ? "closing-soon" : "open";
  }

  // Closed right now — opening later today (either the next range, or today's
  // hours simply haven't started yet)?
  const nextToday = todayRanges.find((r) => r.openMin > nowMin);
  if (nextToday && (nextToday.openMin - nowMin) <= HOURS_SOON_THRESHOLD_MIN) return "opening-soon";

  // Only worth checking tomorrow's opening when we're already within the
  // threshold of midnight — otherwise "opens tomorrow at 08:00" would wrongly
  // flag as "soon" every night. This mainly catches places open past midnight.
  const minutesUntilMidnight = 24 * 60 - nowMin;
  if (minutesUntilMidnight <= HOURS_SOON_THRESHOLD_MIN) {
    const tomorrowRanges = _parseDayRanges(hours[_DAY_KEYS[(dayIdx + 1) % 7]]);
    const firstTomorrow = tomorrowRanges[0];
    if (firstTomorrow && (minutesUntilMidnight + firstTomorrow.openMin) <= HOURS_SOON_THRESHOLD_MIN) {
      return "opening-soon";
    }
  }

  return "closed";
}

/**
 * Format opening hours for popup display — groups consecutive days with same hours.
 * e.g. "Mon–Fri 10:00–22:00" instead of 7 separate rows.
 * @param {{ [day: string]: string | null }} hours
 * @returns {string} HTML for grouped hours display
 */
function _formatHoursForPopup(hours) {
  if (!hours || typeof hours !== "object") return "";
  const now = new Date();
  const todayKey = _DAY_KEYS[(now.getDay() + 6) % 7];

  // Build groups of consecutive days with same hours value
  const groups = [];
  let i = 0;
  while (i < _DAY_KEYS.length) {
    const startDay = _DAY_KEYS[i];
    const val = hours[startDay] ?? null;
    let endIdx = i;
    while (endIdx + 1 < _DAY_KEYS.length && (hours[_DAY_KEYS[endIdx + 1]] ?? null) === val) {
      endIdx++;
    }
    groups.push({ startIdx: i, endIdx, val });
    i = endIdx + 1;
  }

  return groups.map((g) => {
    const startDay = _DAY_KEYS[g.startIdx];
    const endDay = _DAY_KEYS[g.endIdx];
    const span = g.endIdx - g.startIdx;
    const label = span === 0
      ? _DAY_LABELS[startDay]
      : span === 6
        ? "Every day"
        : `${_DAY_LABELS[startDay]}–${_DAY_LABELS[endDay]}`;
    const containsToday = _DAY_KEYS.indexOf(todayKey) >= g.startIdx && _DAY_KEYS.indexOf(todayKey) <= g.endIdx;
    const cls = containsToday ? " pp-hours-today" : "";
    const timeStr = g.val ? g.val.replace(/,/g, ", ").replace(/-/g, "–") : "Closed";
    const timeCls = g.val ? "" : " pp-hours-closed";
    return `<div class="pp-hours-row${cls}"><span class="pp-hours-day">${label}</span><span class="pp-hours-time${timeCls}">${esc(timeStr)}</span></div>`;
  }).join("");
}

/**
 * Render the opening hours form into a container element.
 * Uses the same circular day-ring buttons as the event form.
 * @param {HTMLElement} container
 * @param {string} prefix - "sg" or "ed"
 * @param {{ [day: string]: string | null } | null} existingHours
 */
function _renderHoursForm(container, prefix, existingHours) {
  const hasHours = existingHours && typeof existingHours === "object" && Object.keys(existingHours).length > 0;

  // Parse existing hours into schedule entries: [{ days: [...], open, close }]
  let entries = [];
  if (hasHours) {
    const groups = [];
    let i = 0;
    while (i < _DAY_KEYS.length) {
      const val = existingHours[_DAY_KEYS[i]] ?? null;
      const days = [_DAY_KEYS[i]];
      let j = i + 1;
      while (j < _DAY_KEYS.length && (existingHours[_DAY_KEYS[j]] ?? null) === val) {
        days.push(_DAY_KEYS[j]);
        j++;
      }
      groups.push({ days, val });
      i = j;
    }
    entries = groups.map((g) => {
      if (!g.val) return { days: g.days, open: "", close: "", closed: true };
      const parts = g.val.split("-");
      return { days: g.days, open: parts[0] || "", close: parts[1] || "", closed: false };
    });
  } else {
    entries = [{ days: [..._DAY_KEYS], open: "", close: "", closed: false }];
  }

  let html = `<button type="button" class="sg-hours-disclosure" id="${prefix}-hours-toggle" aria-expanded="${hasHours}"><svg class="sg-hours-chevron${hasHours ? " expanded" : ""}" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 6 15 12 9 18"/></svg><span>Set opening hours</span></button>`;
  html += `<div id="${prefix}-hours-body" class="sg-hours-body${hasHours ? "" : " hide"}">`;
  html += `<div id="${prefix}-hours-entries" class="sg-hours-entries">`;
  html += entries.map((entry, idx) => _renderHoursEntry(prefix, idx, entry)).join("");
  html += `</div>`;
  html += `<button type="button" id="${prefix}-hours-add" class="sg-hours-add-btn">+ Add different hours</button>`;
  html += `</div>`;
  container.innerHTML = html;

  // Wire up disclosure toggle
  const toggleBtn = container.querySelector(`#${prefix}-hours-toggle`);
  const body = container.querySelector(`#${prefix}-hours-body`);
  toggleBtn.addEventListener("click", () => {
    const isOpen = body.classList.toggle("hide");
    toggleBtn.setAttribute("aria-expanded", !isOpen);
    toggleBtn.querySelector(".sg-hours-chevron").classList.toggle("expanded", !isOpen);
  });

  // Wire up add button
  const addBtn = container.querySelector(`#${prefix}-hours-add`);
  addBtn.addEventListener("click", () => {
    const entriesEl = container.querySelector(`#${prefix}-hours-entries`);
    const idx = entriesEl.children.length;
    const assigned = new Set();
    entriesEl.querySelectorAll(".ev-day-btn.active").forEach((btn) => assigned.add(btn.dataset.day));
    const available = _DAY_KEYS.filter((d) => !assigned.has(d));
    if (!available.length) return;
    const newEntry = document.createElement("div");
    newEntry.innerHTML = _renderHoursEntry(prefix, idx, { days: available, open: "", close: "", closed: false });
    const entryEl = newEntry.firstElementChild;
    entriesEl.appendChild(entryEl);
    _wireHoursEntry(entryEl, container);
    _syncHoursDays(container);
  });

  // Wire existing entries
  container.querySelectorAll(".sg-hours-entry").forEach((el) => _wireHoursEntry(el, container));
  _syncHoursDays(container);
}

/** @private */
function _renderHoursEntry(prefix, idx, entry) {
  // Use single-letter initials and day-ring pattern matching the event form
  const dayBtns = _DAY_KEYS.map((day) => {
    const active = entry.days.includes(day) ? " active" : "";
    return `<button type="button" class="ev-day-btn${active}" data-day="${day}">${_DAY_LABELS[day].charAt(0)}</button>`;
  }).join("");

  return `<div class="sg-hours-entry" data-idx="${idx}">
    ${idx > 0 ? `<button type="button" class="sg-hours-remove-btn" aria-label="Remove">&times;</button>` : ""}
    <div class="ev-day-ring">${dayBtns}</div>
    <div class="sg-hours-time-row">
      <input type="time" class="sg-hours-input sg-hours-entry-open" value="${entry.closed ? "" : entry.open}" ${entry.closed ? "disabled" : ""}>
      <span class="sg-hours-sep">–</span>
      <input type="time" class="sg-hours-input sg-hours-entry-close" value="${entry.closed ? "" : entry.close}" ${entry.closed ? "disabled" : ""}>
      <label class="sg-hours-closed-toggle"><input type="checkbox" class="sg-hours-entry-closed" ${entry.closed ? "checked" : ""}><span>Closed</span></label>
    </div>
  </div>`;
}

/** @private */
function _wireHoursEntry(entryEl, container) {
  // Day ring buttons toggle
  entryEl.querySelectorAll(".ev-day-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.disabled) return;
      btn.classList.toggle("active");
      _syncHoursDays(container);
    });
  });
  // Closed toggle
  const closedCb = entryEl.querySelector(".sg-hours-entry-closed");
  closedCb?.addEventListener("change", () => {
    entryEl.querySelectorAll("input[type=time]").forEach((inp) => {
      inp.disabled = closedCb.checked;
      if (closedCb.checked) inp.value = "";
    });
  });
  // Remove button
  const removeBtn = entryEl.querySelector(".sg-hours-remove-btn");
  removeBtn?.addEventListener("click", () => {
    entryEl.remove();
    _syncHoursDays(container);
  });
}

/**
 * Sync day button states across all hours entries — disable days
 * that are active in other entries, and update the add-button state.
 * @param {HTMLElement} container
 */
function _syncHoursDays(container) {
  const entries = container.querySelectorAll(".sg-hours-entry");
  // Collect all active days per entry
  const entryDays = [...entries].map((el) => {
    const active = new Set();
    el.querySelectorAll(".ev-day-btn.active").forEach((b) => active.add(b.dataset.day));
    return active;
  });

  // For each entry, disable day buttons that are active in OTHER entries
  entries.forEach((el, i) => {
    const otherActive = new Set();
    entryDays.forEach((set, j) => { if (j !== i) set.forEach((d) => otherActive.add(d)); });
    el.querySelectorAll(".ev-day-btn").forEach((btn) => {
      const taken = otherActive.has(btn.dataset.day);
      btn.disabled = taken;
      btn.classList.toggle("taken", taken);
      // If taken and was active here, deactivate
      if (taken && btn.classList.contains("active")) btn.classList.remove("active");
    });
  });

  // Update add button — disabled if all 7 days are assigned
  const allAssigned = new Set();
  entryDays.forEach((set) => set.forEach((d) => allAssigned.add(d)));
  const addBtn = container.querySelector(".sg-hours-add-btn");
  if (addBtn) addBtn.disabled = allAssigned.size >= 7;
}

/**
 * Collect opening hours from the entry-based form.
 * @param {HTMLElement} container
 * @param {string} prefix - "sg" or "ed"
 * @returns {string} JSON string of hours, or empty string
 */
function _collectHoursFromForm(container, prefix) {
  const body = container.querySelector(`#${prefix}-hours-body`);
  if (!body || body.classList.contains("hide")) return "";

  const hours = {};
  // Initialise all days as null (unset)
  for (const day of _DAY_KEYS) hours[day] = null;

  const entries = container.querySelectorAll(".sg-hours-entry");
  entries.forEach((entry) => {
    const isClosed = entry.querySelector(".sg-hours-entry-closed")?.checked;
    const open = entry.querySelector(".sg-hours-entry-open")?.value || "";
    const close = entry.querySelector(".sg-hours-entry-close")?.value || "";
    const activeDays = [...entry.querySelectorAll(".ev-day-btn.active")].map((p) => p.dataset.day);

    for (const day of activeDays) {
      if (isClosed) {
        hours[day] = null;
      } else if (open && close) {
        hours[day] = `${open}-${close}`;
      }
    }
  });

  const hasAnyHours = Object.values(hours).some((v) => v !== null);
  return hasAnyHours ? JSON.stringify(hours) : "";
}

let _openNowFilter = false;
let _ratedFilter = false;

/**
 * Build a compact rating chip for place cards. Returns empty string if no reviews.
 * @param {string} placeId
 * @returns {string} HTML
 */
function _buildRatingChip(placeId) {
  const data = getPlaceRating(placeId);
  if (!data) return "";
  return `<span class="pl-rating-chip"><svg width="11" height="11" viewBox="0 0 24 24" stroke-width="1.5"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg> ${data.avg.toFixed(1)}</span>`;
}

function _buildCard(p, i) {
  const visual = _placeVisual(p);
  const cssColor = visual.color;
  const specificTypeLabel = _placeSpecificTypeLabel(p);
  const typeTags = getDisplayTags(p.type);
  const posTags = typeTags.filter((t) => p.tags?.[t.id] === true && !_isTypeTagForPlace(t.id, p.type));
  const posCount = posTags.length;
  const tagSummary = posCount ? `${posCount} tag${posCount > 1 ? "s" : ""}` : "0 tags";
  const tagNames = posTags.map((t) => t.label);
  const faved = isFavourite(p.id);
  const distBadge = userLocLat !== null
    ? `<span class="pl-dist">${formatDist(haversineDistance(userLocLat, userLocLng, p.lat, p.lng))}</span>`
    : "";
  const sponsorBadge = activeSponsor(p)
    ? `<span class="pl-sponsor-chip">Featured</span>`
    : "";
  const openStatus = p.hours ? isPlaceOpenNow(p.hours) : null;
  const openBadge = openStatus === true
    ? `<span class="pl-open-chip">Open</span>`
    : openStatus === false
      ? `<span class="pl-closed-chip">Closed</span>`
      : "";
  const ratingChip = _buildRatingChip(p.id);
  const tagBadge = `<span class="pl-tags-summary" style="--type-c:${cssColor}" data-type="${esc(specificTypeLabel)}" data-tags='${JSON.stringify(tagNames).replace(/'/g, "&#39;")}'>${tagSummary}</span>`;
  const desktopMetaHTML = `${openBadge}${ratingChip}${tagBadge}${distBadge}${sponsorBadge}`;
  const placeEvents = eventsData.filter((ev) => ev.placeId === p.id);
  const evCount = placeEvents.length;
  const isFeatured = !!activeSponsor(p);

  // Build expandable events drawer for places with events
  let evDrawerBody = "";
  if (evCount) {
    const evCards = placeEvents.map((ev) => {
      const dateStr = _formatEventDate(ev);
      const timeStr = ev.time ? ev.time + (ev.endTime ? `–${ev.endTime}` : "") : "";
      const linkBtn = ev.url
        ? `<a href="${escA(ev.url)}" target="_blank" rel="noopener noreferrer" class="pp-ev-link" title="Event page"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></a>`
        : "";
      const recurIcon = ev.recurring
        ? `<svg class="pp-ev-recur-icon" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>`
        : "";
      return `<div class="pp-ev-card" data-ev-id="${escA(ev.id)}" data-ev-url="${escA(ev.url || '')}" role="button" tabindex="0"><div class="pp-ev-info"><span class="pp-ev-title">${esc(ev.title)}</span><span class="pp-ev-meta">${recurIcon}${esc(dateStr)}${timeStr ? ` · ${esc(timeStr)}` : ""}${ev.organizerName ? ` · ${esc(ev.organizerName)}` : ""}</span></div>${linkBtn}</div>`;
    }).join("");
    evDrawerBody = `<div class="pl-ev-drawer" data-place-id="${p.id}"><div class="pl-ev-body"><div class="pl-ev-body-inner">${evCards}</div></div></div>`;
  }

  // Dot gets data-ev-count for event badge rendering via CSS ::after
  const dotAttrs = evCount ? ` data-ev-count="${evCount}" role="button" tabindex="0" aria-label="${evCount} event${evCount > 1 ? "s" : ""}, tap to expand" aria-expanded="false"` : "";

  return `<li class="pl-card${isFeatured ? ' pl-card--featured' : ''}${p.boycott ? ' pl-card--boycott' : ''}${evCount ? ' pl-card--has-events' : ''}" data-idx="${i}" data-place-id="${p.id}" style="--place-c:${cssColor};--i:${i}">
    <span class="pl-dot"${dotAttrs} style="background:${cssColor}"><svg viewBox="0 0 24 24" fill="#fff">${_placeVisualIconHTML(visual)}</svg></span>
    <span class="pl-name"><span class="pl-title">${_highlightMatch(esc(p.name), placeSearchQuery.trim())}</span></span>
    <span class="pl-addr"><span class="pl-addr-text">${_highlightMatch(esc(p.address), placeSearchQuery.trim())}</span></span>
    <div class="pl-meta">
      ${desktopMetaHTML}
    </div>
    <div class="pl-acts">
      <button class="pl-dir-btn" data-lat="${p.lat}" data-lng="${p.lng}" data-name="${escA(p.name)}" aria-label="Directions to ${escA(p.name)}" title="Directions">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4l6 6-6 6"/><path d="M4 20v-6a4 4 0 0 1 4-4h12"/></svg>
      </button>
      <span class="pl-card-status">${openBadge}</span>
      <button class="pl-fav-btn${faved ? " active" : ""}" data-fav-id="${p.id}" aria-label="${faved ? "Remove from saved" : "Save place"}">
        <svg width="14" height="14" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="${faved ? "currentColor" : "none"}">${_starPath}</svg>
      </button>
      <span class="pl-open-arrow" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6" /></svg></span>
    </div>
    ${evDrawerBody}
  </li>`;
}

// Saved-pin card — same .pl-card grid as _buildCard()'s real-place cards, but
// simpler (no type/tags/rating/hours, just the coordinate-derived id as the
// "address" line). Its dir/unsave buttons live inside .pl-meta (next to the
// "Dropped Pin" chip) rather than in the shared grid's "acts" column, so they
// sit in the same row as that chip instead of vertically centered against the
// whole card — reuses .pl-acts verbatim for button styling (its `grid-area`
// rule is a no-op here since this usage isn't a direct grid child).
function _buildPinCardHTML(pin, i) {
  return `<li class="pl-card" data-custom-pin-id="${escA(pin.id)}" style="--place-c:var(--accent);--i:${i}">
    <span class="pl-dot" style="background:var(--accent)"><svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="7" stroke="#fff" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="#fff"/></svg></span>
    <span class="pl-name">${esc(pin.name)}</span>
    <span class="pl-addr">${esc(pin.id)}</span>
    <div class="pl-meta">
      <span class="pl-tags-summary" style="--type-c:var(--accent)" data-type="Dropped Pin" data-tags="[]">0 tags</span>
      <div class="pl-acts">
        <button class="pl-dir-btn" data-lat="${pin.lat}" data-lng="${pin.lng}" data-name="${escA(pin.name)}" aria-label="Directions to ${escA(pin.name)}" title="Directions">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4l6 6-6 6"/><path d="M4 20v-6a4 4 0 0 1 4-4h12"/></svg>
        </button>
        <button class="pl-fav-btn active pl-unsave-pin-btn" data-pin-id="${escA(pin.id)}" aria-label="Remove from saved">
          <svg width="14" height="14" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="currentColor">${_starPath}</svg>
        </button>
        <span class="pl-open-arrow" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6" /></svg></span>
      </div>
    </div>
  </li>`;
}

const CACHE_KEY = 'hf_places_v1';

function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw);
    if (c.places?.length) return c;
  } catch { /* corrupted */ }
  return null;
}

function writeCache(places, tags) {
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ places, tags })); }
  catch { /* quota exceeded — ignore */ }
}

/** Strip sponsor fields so stale cache/static data never shows outdated sponsors.
 *  Live API (Cloudflare D1) is the only source of truth for sponsor status. */
function stripSponsorFields(places) {
  for (const p of places) delete p.sponsor;
  return places;
}

async function fetchFresh() {
  try {
    const url = '/api/places?action=all';
    const res = await fetch(url);
    if (res.ok) {
      const data = await res.json();
      if (data.places?.length) {
        return data;
      }
    }
  } catch (err) {
    console.warn("[Places] Fetch from /api/places failed:", err.message);
  }
  return null;
}

let _freshStartupData = null;
let _staticStartupData = null;
let _cachedStartupData = null;
let _initialStartupData = null;

function _usableStartupData(data, live) {
  if (!Array.isArray(data?.places)) throw new Error("Startup data unavailable");
  return { ...data, live };
}

/** Start and reuse startup requests before the map is ready to render markers.
 * @returns {void}
 */
export function preloadPlacesData() {
  if (_freshStartupData) return;
  _freshStartupData = fetchFresh();
  _cachedStartupData = readCache();
  if (!_cachedStartupData) {
    _staticStartupData = Promise.all([fetch("data/places.json"), fetch("data/tags.json")])
      .then(async ([places, tags]) => places.ok && tags.ok
        ? { places: await places.json(), tags: await tags.json() }
        : null)
      .catch(() => null);
    // A slow static download must not hold up an already-ready live response.
    _initialStartupData = Promise.any([
      _staticStartupData.then((data) => _usableStartupData(data, false)),
      _freshStartupData.then((data) => _usableStartupData(data, true)),
    ]).catch(() => null);
  }
}

/** Render startup places from the local cache or prefetched data, then refresh.
 * @returns {Promise<void>}
 */
export async function loadPlacesData() {
  preloadPlacesData();
  try {
    placesLoaded = false;

    // 1. Instant load from localStorage cache (returning visitors)
    const cached = _cachedStartupData;
    if (cached) {
      placesData = stripSponsorFields(normalizePlacesData(cached.places));
      eventsData = _eventsForEnvironment(cached.events);
      tagsData = cached.tags || {};
      _normalizePlaceCategoryTags();
      sortSubtags();
      placesLoaded = true;
      hideLoadingToast();
      addPlaceMarkers();
      renderPlacesList();
      updatePlacesBadge();
      checkShareUrl();
      if (_pendingNativeDeepLink) { _pendingNativeDeepLink = false; checkShareUrl(); }
      renderEventsPill();
      renderPromosPill();
      publishPhoneData();

      // 2. Background refresh — update only if data changed
      _freshStartupData.then(data => {
        if (!data) return;
        const oldCount = placesData.length;
        const newCount = data.places.length;
        const countChanged = newCount !== oldCount;
        const dataChanged = JSON.stringify(data.places) !== JSON.stringify(placesData);
        
        if (countChanged || dataChanged) {
          placesData = normalizePlacesData(data.places);
          tagsData = data.tags || {};
          _normalizePlaceCategoryTags();
          sortSubtags();
          addPlaceMarkers();
          renderPlacesList();
          updatePlacesBadge();
          renderPromosPill();
        }
        if (Array.isArray(data.events) || _isLocalPreview()) { eventsData = _eventsForEnvironment(data.events); renderEventsPill(); if (_mapEventsFilter) addPlaceMarkers(); else addEventOnlyMarkers(); }
        publishPhoneData();
        if (data.reviews) hydrateReviews(data.reviews);
        writeCache(normalizePlacesData(data.places), data.tags || {});
      });
      return;
    }

    // 3. First visit: use whichever valid prefetched source arrives first.
    let initial = null;
    try {
      initial = await _initialStartupData;
      if (initial) {
        placesData = normalizePlacesData(initial.places);
        if (!initial.live) stripSponsorFields(placesData);
        tagsData = initial.tags;
        _normalizePlaceCategoryTags();
        sortSubtags();
      }
    } catch { /* static files missing — fall through */ }

    eventsData = _eventsForEnvironment(initial?.events);

    placesLoaded = true;
    hideLoadingToast();
    addPlaceMarkers();
    renderPlacesList();
    updatePlacesBadge();
    checkShareUrl();
    if (_pendingNativeDeepLink) { _pendingNativeDeepLink = false; checkShareUrl(); }
    renderPromosPill();
    renderEventsPill();
    publishPhoneData();


    // 4. Background refresh from API — update cache + UI if data changed
    _freshStartupData.then(data => {
      if (!data) return;
      const oldCount = placesData.length;
      const newCount = data.places.length;
      const countChanged = newCount !== oldCount;
      const dataChanged = JSON.stringify(data.places) !== JSON.stringify(placesData);
      
      if (countChanged || dataChanged) {
        placesData = normalizePlacesData(data.places);
        tagsData = data.tags || {};
        _normalizePlaceCategoryTags();
        sortSubtags();
        addPlaceMarkers();  // Full refresh removes old + adds new
        renderPlacesList();
        updatePlacesBadge();
        renderPromosPill();
      }
      if (Array.isArray(data.events) || _isLocalPreview()) { eventsData = _eventsForEnvironment(data.events); renderEventsPill(); if (_mapEventsFilter) addPlaceMarkers(); else addEventOnlyMarkers(); }
      publishPhoneData();
      if (data.reviews) hydrateReviews(data.reviews);
      writeCache(normalizePlacesData(data.places), data.tags || {});
    });
  } catch (err) {
    console.warn("[Places] Failed to load:", err.message);
    placesLoaded = true;
    eventsData = _eventsForEnvironment([]);
    renderEventsPill();
    addEventOnlyMarkers();
    publishPhoneData("error");
    hideLoadingToast();
  }

  // Load reviews in background (non-blocking) — re-render cards when data arrives
  loadReviews();
  window.addEventListener("hf:reviews-loaded", () => renderPlacesList(), { once: true });
}

// ── Marker clustering ──────────────────────────────────────────────────────────
// Zoom < CLUSTER_ZOOM: GeoJSON cluster circles rendered by MapLibre.
// Zoom ≥ CLUSTER_ZOOM: individual HTML pin markers (existing behaviour).
const CLUSTER_ZOOM = 10;
// Zoom-in floor on a regular place-marker click — same Math.max(currentZoom,
// floor) pattern already used everywhere else in this app for "click to
// focus a point" (dropped/searched pins, home, search results, all floor at
// 15 in src/search.js/map-controls.js). An earlier version added a relative
// "+1 every click" bump instead of a fixed floor, which compounded on every
// single place clicked in a row (click place 1 → zoom in, click place 2 →
// zoom in further on top of that, etc.) — a floor means once the map is
// already at or past this zoom, clicking just pans/recenters, it never
// zooms in further.
const PLACE_CLICK_ZOOM = 14;
let _clusterLayersReady = false;

function _buildPlacesGeoJSON(places) {
  return {
    type: "FeatureCollection",
    features: places.map((p) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [p.lng, p.lat] },
      properties: { id: p.id, type: p.type },
    })),
  };
}

const CLUSTER_LAYER_IDS = ["places-cluster-circle", "places-cluster-inner", "places-cluster-count", "places-unclustered"];

const HEATMAP_PIN_ZOOM = 14.5;

export function updateMarkerVisibility() {
  const isHeatmap = isHeatmapActive;
  const isRoutePreview = document.body.classList.contains("route-preview-active");
  const zoom = map.getZoom();
  const shouldHide = isRoutePreview || (isHeatmap ? zoom < HEATMAP_PIN_ZOOM : zoom < CLUSTER_ZOOM);
  placeMarkers.forEach((marker) => {
    const el = marker.getElement();
    if (el) el.classList.toggle("mk-hidden", shouldHide);
  });
  const clusterVis = isHeatmap && zoom < HEATMAP_PIN_ZOOM ? "none" : "visible";
  CLUSTER_LAYER_IDS.forEach((id) => {
    if (!map.getLayer(id)) return;
    const isCount = id === "places-cluster-count";
    const opacityProp = isCount ? "text-opacity" : "circle-opacity";
    const normalOpacity = id === "places-cluster-circle" ? 0.18 : id === "places-cluster-inner" ? 0.92 : 1;
    map.setPaintProperty(id, `${opacityProp}-transition`, { duration: 220 });
    map.setPaintProperty(id, opacityProp, isRoutePreview ? 0 : normalOpacity);
    map.setLayoutProperty(id, "visibility", clusterVis);
  });
}

window.addEventListener("hf:route-preview-changed", updateMarkerVisibility);

function _setupClusterLayers(geojson) {
  map.addSource("places-cluster", {
    type: "geojson",
    data: geojson,
    cluster: true,
    clusterMaxZoom: CLUSTER_ZOOM - 1,
    clusterRadius: 40,
  });

  /* ── Cluster donut: outer ring (accent glow) ── */
  map.addLayer({
    id: "places-cluster-circle",
    type: "circle",
    source: "places-cluster",
    filter: ["has", "point_count"],
    maxzoom: CLUSTER_ZOOM,
    paint: {
      "circle-color": "#08705B",
      "circle-opacity": 0.18,
      "circle-radius": ["step", ["get", "point_count"], 26, 10, 32, 30, 38],
      "circle-stroke-width": 0,
    },
  });

  /* ── Cluster donut: inner filled disc ── */
  map.addLayer({
    id: "places-cluster-inner",
    type: "circle",
    source: "places-cluster",
    filter: ["has", "point_count"],
    maxzoom: CLUSTER_ZOOM,
    paint: {
      "circle-color": "#08705B",
      "circle-opacity": 0.92,
      "circle-radius": ["step", ["get", "point_count"], 16, 10, 20, 30, 24],
      "circle-stroke-width": 2.5,
      "circle-stroke-color": "rgba(255,255,255,0.85)",
    },
  });

  map.addLayer({
    id: "places-cluster-count",
    type: "symbol",
    source: "places-cluster",
    filter: ["has", "point_count"],
    maxzoom: CLUSTER_ZOOM,
    layout: {
      "text-field": ["get", "point_count_abbreviated"],
      "text-font": ["Noto Sans Bold"],
      "text-size": ["step", ["get", "point_count"], 12, 10, 13, 30, 14],
    },
    paint: { "text-color": "#fff" },
  });

  // Isolated dot for a place that isn't grouped with any neighbours at the current zoom
  map.addLayer({
    id: "places-unclustered",
    type: "circle",
    source: "places-cluster",
    filter: ["!", ["has", "point_count"]],
    maxzoom: CLUSTER_ZOOM,
    paint: {
      "circle-color": ["match", ["get", "type"],
        "mosque",      "#1FA86A",
        "prayer_room", "#00B9E4",
        "space",       "#00B9E4",
        "restaurant",  "#FF6319",
        "shop",        getThemeRailShopPurple(),
        "service",     getThemeRailShopPurple(),
        "#08705B",
      ],
      "circle-radius": 7,
      "circle-stroke-width": 2,
      "circle-stroke-color": "#fff",
    },
  });

  // Cluster click → zoom in to expand
  const _clusterClickHandler = (e) => {
    const features = map.queryRenderedFeatures(e.point, { layers: ["places-cluster-circle", "places-cluster-inner"] });
    if (!features.length) return;
    const clusterId = features[0].properties.cluster_id;
    map.getSource("places-cluster").getClusterExpansionZoom(clusterId, (err, zoom) => {
      if (err) return;
      focusMapPoint(features[0].geometry.coordinates, { method: "flyTo", zoom: Math.max(zoom + 0.5, CLUSTER_ZOOM), duration: 500 });
    });
  };
  map.on("click", "places-cluster-circle", _clusterClickHandler);
  map.on("click", "places-cluster-inner", _clusterClickHandler);

  // Unclustered dot click → open place popup (or close if already open)
  map.on("click", (event) => {
    const marker = event.originalEvent?.target?.closest?.(".place-mk-wrap, .event-mk-wrap, .maplibregl-marker");
    if (marker) return;
    _mapFocusPlaceId = null;
    _mapFocusEventId = null;
    if (!_activePlaceSheetId && !_activeEventDetailId) {
      _setActiveMarker(null);
      _setActiveEventMarker(null);
    }
  });
  map.on("click", "places-unclustered", (e) => {
    const feature = e.features?.[0];
    if (!feature) return;
    const place = placesData.find((p) => p.id === feature.properties.id);
    if (!place) return;
    if (_activePlaceSheetId === place.id) {
      closePlaceSheet();
    } else {
      openPlaceSheet(place);
    }
  });

  ["places-cluster-circle", "places-cluster-inner", "places-unclustered"].forEach((layer) => {
    map.on("mouseenter", layer, () => { map.getCanvas().style.cursor = "pointer"; });
    map.on("mouseleave", layer, () => { map.getCanvas().style.cursor = ""; });
  });

  map.on("zoom", updateMarkerVisibility);
  _clusterLayersReady = true;
}

export function addPlaceMarkers() {
  const nearbyLocation = getCurrentLocationState();
  if (_mapNearbyFilter && nearbyLocation.active && nearbyLocation.lat !== null && nearbyLocation.lng !== null) {
    _lastMapNearbyLocation = { lat: nearbyLocation.lat, lng: nearbyLocation.lng };
  } else if (!_mapNearbyFilter) {
    _lastMapNearbyLocation = null;
  }

  placeMarkers.forEach((m) => m.remove());
  placeMarkers = [];
  savedPinMarkers.forEach((m) => m.remove());
  savedPinMarkers = [];

  let filtered = _mapEventsFilter
    ? placesData.filter(_placeHasUpcomingEvent)
    : _filterPlacesForCurrentType({ markers: true });

  if (!_mapEventsFilter && activeTagFilters.size) {
    filtered = filtered.filter((p) =>
      [...activeTagFilters].every((tagId) => p.tags?.[tagId] === true),
    );
  }

  if (!_mapEventsFilter && _openNowFilter) {
    filtered = filtered.filter((p) => isPlaceOpenNow(p.hours) === true);
  }

  if (!_mapEventsFilter && _ratedFilter) {
    filtered = filtered.filter((p) => getPlaceRating(p.id) !== null);
  }

  const markerSearch = placeSearchQuery.trim().toLowerCase();
  if (!_mapEventsFilter && markerSearch) {
    const termGroups = getExpandedSearchTerms(markerSearch);
    filtered = filtered.filter((p) =>
      _matchesSearchText(`${p.name || ""} ${p.address || ""} ${p.type || ""}`, termGroups),
    );
  }

  if (!_mapEventsFilter && _mapNearbyFilter) {
    const location = getCurrentLocationState();
    if (location.active && location.lat !== null && location.lng !== null) {
      filtered = filtered.filter((p) =>
        haversineDistance(location.lat, location.lng, p.lat, p.lng) <= MAP_NEARBY_RADIUS_KM,
      );
    }
  }

  // Update or create the GeoJSON cluster source
  const clusterGeoJSON = _buildPlacesGeoJSON(filtered);
  if (map.getSource("places-cluster")) {
    map.getSource("places-cluster").setData(clusterGeoJSON);
  } else {
    _setupClusterLayers(clusterGeoJSON);
  }

  filtered.forEach((place) => {
    const el = document.createElement("div");
    el.className = "place-mk-wrap mk-hidden";
    el.dataset.placeId = place.id;
    el.innerHTML = makePlaceMarkerHTML(place.type, _placeVisual(place));
    // Sponsor glow on the puck — basic gets gold border, featured gets glow, spotlight gets pulse
    // Higher z-index so sponsored pins render on top when overlapping
    const sp = activeSponsor(place);
    if (sp) {
      const puck = el.querySelector(".place-mk");
      if (puck) {
        if (sp.tier === "spotlight") { puck.classList.add("place-mk--sponsored", "place-mk--spotlight"); el.style.zIndex = "4"; }
        else if (sp.tier === "featured") { puck.classList.add("place-mk--sponsored"); el.style.zIndex = "3"; }
        else { puck.classList.add("place-mk--sponsor-basic"); el.style.zIndex = "2"; }
      }
    }
    const marker = new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([place.lng, place.lat]).addTo(map);
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      if (_activePlaceSheetId === place.id) {
        closePlaceSheet();
      } else {
        openPlaceSheet(place);
      }
    });
    placeMarkers.push(marker);
  });

  if (!_mapEventsFilter) {
    // Always show saved custom pins (dropped pins) that don't overlap with a place
    const placeCoords = new Set(placesData.map(p => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`));
    getSavedPins().filter(pin => isInsideFinland(pin.lat, pin.lng)).forEach((pin) => {
      if (placeCoords.has(`${pin.lat.toFixed(5)},${pin.lng.toFixed(5)}`)) return;
      const el = document.createElement("div");
      el.className = "place-mk-wrap mk-hidden";
      el.innerHTML = `<div class="custom-mk"><svg width="14" height="14" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="7" stroke="#fff" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="#fff"/></svg></div>`;
      el.dataset.pinId = pin.id;
      const marker = new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([pin.lng, pin.lat]).addTo(map);
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        window.dispatchEvent(new CustomEvent("hf:show-search-marker", { detail: { lng: pin.lng, lat: pin.lat } }));
      });
      savedPinMarkers.push(marker);
    });
  }

  // Fade markers in after DOM commits the initial hidden state
  requestAnimationFrame(() => {
    requestAnimationFrame(() => updateMarkerVisibility());
  });
  refreshHeatmapSource();
  syncHomeMarker();
  // Markers were just rebuilt from scratch — re-apply the selected highlight
  // if a place sheet is currently open, since its old marker element is gone.
  _setActiveMarker(_focusedMarkerId());
  if (_mapFocusEventId) _setActiveEventMarker(_mapFocusEventId);
  addEventOnlyMarkers();
  _renderedSavedMarkerStateKey = _savedMarkerStateKey();
}

/**
 * Show a marker for any event whose location has no matching directory
 * place — e.g. a rented hall for a one-off event. Filtered to only events
 * that are still upcoming/active via _nextEventDate() (handles both
 * one-time and recurring events), so a past one-time event's marker just
 * stops appearing the next time this runs (page load, or any eventsData
 * refresh) — no separate live/midnight timer needed.
 * @returns {void}
 */
function addEventOnlyMarkers(selectedEventId = _activeEventDetailId) {
  eventOnlyMarkers.forEach((m) => m.remove());
  eventOnlyMarkers = [];

  const placeFilterActive = !_mapEventsFilter && (
    activeTypeFilter !== "all" || activeTagFilters.size || placeSearchQuery.trim() ||
    _openNowFilter || _ratedFilter || _mapNearbyFilter
  );
  if (selectedEventId == null && placeFilterActive) return;

  const directoryIds = new Set(placesData.map((p) => p.id));
  eventsData
    .filter((ev) => (!ev.placeId || !directoryIds.has(ev.placeId)) && ev.lat != null && ev.lng != null)
    .filter((ev) => (selectedEventId != null && String(ev.id) === String(selectedEventId)) || _nextEventDate(ev) !== null)
    .forEach((ev) => {
      const el = document.createElement("div");
      el.className = "event-mk-wrap";
      el.dataset.eventId = String(ev.id);
      el.innerHTML = `<div class="event-mk"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg><div class="event-mk-tip"></div></div>`;
      const marker = new maplibregl.Marker({ element: el, anchor: "bottom" }).setLngLat([ev.lng, ev.lat]).addTo(map);
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        _openEventsOverlayToEvent(ev.id);
      });
      eventOnlyMarkers.push(marker);
    });
  _setActiveEventMarker(selectedEventId);
}

// Remove a single savedPinMarker from the map when user dismisses the popup
// (also removes from hf_saved_pins so pin doesn't reappear on refresh)
window.addEventListener("hf:remove-saved-pin-marker", (e) => {
  const { id } = e.detail;
  const idx = savedPinMarkers.findIndex(m => m.getElement()?.dataset?.pinId === id);
  if (idx !== -1) {
    savedPinMarkers[idx].remove();
    savedPinMarkers.splice(idx, 1);
  }
  // Refresh list if user is on the saved tab so the entry disappears
  if (activeTypeFilter === "saved") renderPlacesList();
});

/** Formats an event date for display. Uses structured recurrence when available. */
function _formatEventDate(ev) {
  if (ev.recurring && ev.recurrence) {
    const label = formatRecurrence(ev.recurrence);
    if (label !== ev.recurrence) return label; // structured pattern resolved
    return ev.recurrence; // legacy free-text fallback
  }
  if (!ev.date) return "";
  const d = new Date(ev.date + "T00:00:00");
  const opts = { month: "short", day: "numeric" };
  const today = new Date();
  if (d.getFullYear() !== today.getFullYear()) opts.year = "numeric";
  return d.toLocaleDateString("en-GB", opts);
}

/**
 * Compute the next upcoming date for any event (one-time or recurring).
 * Returns a Date or null if no upcoming occurrence.
 */
function _nextEventDate(ev) {
  if (ev.recurring && ev.recurrence) {
    return nextOccurrence(ev.recurrence) || null;
  }
  if (ev.date) {
    const d = new Date(ev.date + "T00:00:00");
    return d >= _todayMidnight() ? d : null;
  }
  return null;
}

/** Midnight today (cached per call stack). */
function _todayMidnight() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Builds a compact event card HTML string for popup/list use. */
function _buildEventCard(ev) {
  const dateStr = _formatEventDate(ev);
  const timeStr = ev.time ? ev.time + (ev.endTime ? `–${ev.endTime}` : "") : "";
  const recurIcon = ev.recurring
    ? `<svg class="pp-ev-recur-icon" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>`
    : "";
  const linkBtn = ev.url
    ? `<a href="${escA(ev.url)}" target="_blank" rel="noopener noreferrer" class="pp-ev-link" title="Open registration / event page"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></a>`
    : "";
  return `<div class="pp-ev-card" data-ev-id="${escA(ev.id)}" data-ev-url="${escA(ev.url || '')}" role="button" tabindex="0">
    <div class="pp-ev-info">
      <span class="pp-ev-title">${esc(ev.title)}</span>
      <span class="pp-ev-meta">${recurIcon}${dateStr ? `<span class="pp-ev-date">${esc(dateStr)}</span>` : ""}${timeStr ? `<span class="pp-ev-time">${esc(timeStr)}</span>` : ""}</span>
      ${ev.organizerName ? `<span class="pp-ev-organizer">Organized by ${esc(ev.organizerName)}</span>` : ""}
    </div>
    ${linkBtn ? `<div class="pp-ev-actions">${linkBtn}</div>` : ""}
  </div>`;
}

/**
 * Render the rating element inside a place sheet's reviews section.
 * @param {HTMLElement} container - the .pp-reviews element
 * @param {string} placeId
 * @param {string} placeName
 * @param {{avg: number, count: number} | null} ratingData
 * @param {HTMLElement} reviewsTarget
 */
function _renderPopupRating(container, placeId, placeName, ratingData, reviewsTarget) {
  const ratingEl = document.createElement("div");
  // The chevron marks this summary as a link to the full reviews below.
  const _chevronSVG = `<svg class="pp-rating-chevron" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>`;
  if (ratingData) {
    ratingEl.className = "pp-rating";
    ratingEl.innerHTML = `<span class="pp-rating-avg">${ratingData.avg.toFixed(1)}</span><span class="pp-rating-stars">${buildStarDisplay(ratingData.avg, "14")}</span><span class="pp-rating-count count-badge" aria-label="${ratingData.count} review${ratingData.count !== 1 ? "s" : ""}">${ratingData.count}</span>${_chevronSVG}`;
    ratingEl.title = "View reviews";
  } else {
    ratingEl.className = "pp-rating pp-rating--empty";
    ratingEl.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--review)" stroke-width="1.5"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/></svg><span class="pp-rating-empty-text">No reviews yet</span>${_chevronSVG}`;
  }
  ratingEl.setAttribute("role", "button");
  ratingEl.setAttribute("tabindex", "0");
  const openReviews = () => {
    if (isPhone()) _scrollPlaceReviewsIntoView(reviewsTarget);
    else openReviewsOverlay(placeId, placeName);
  };
  ratingEl.addEventListener("click", (event) => { event.stopPropagation(); openReviews(); });
  ratingEl.addEventListener("keydown", (event) => {
    if (!isPhone()) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    openReviews();
  });
  container.appendChild(ratingEl);
}

/**
 * Render the compact rating chip and keep the full review list at the bottom
 * of the place sheet so the summary can scroll to it without opening a window.
 */
function _renderPlaceSheetReviews(reviewsSection, reviewsTarget, placeId, placeName, ratingData) {
  reviewsSection.innerHTML = "";
  _renderPopupRating(reviewsSection, placeId, placeName, ratingData, reviewsTarget);
}

/**
 * Build and open the place-detail bottom sheet for a place.
 * @param {object} place - Place data object with id, coordinates, type, and display fields.
 * @param {{ fromListScrollTop?: number|null }} [options={}] - Pass the places-list scrollTop
 *   when opened from a list card so the close button becomes a back arrow that restores it.
 * @returns {void}
 */
export function openPlaceSheet(place, { fromListScrollTop = null } = {}) {
  _clearDetailLocationMap("place");
  if (isPhone() && placeSheetEl.classList.contains("shut")) pushPhoneWindowState("place");
  track("place_opened", { place_id: place.id, place_name: String(place.name || ""), place_lat: Math.round(Number(place.lat) * 100) / 100, place_lng: Math.round(Number(place.lng) * 100) / 100, category: String(place.type || ""), source: "map_marker", mode: "map" });
  if (_activePlaceSheetReviewsListener) {
    window.removeEventListener("hf:reviews-loaded", _activePlaceSheetReviewsListener);
    _activePlaceSheetReviewsListener = null;
  }
  if (_activePlaceSheetMediaListener) {
    window.removeEventListener(EVT.PLACE_MEDIA_CHANGED, _activePlaceSheetMediaListener);
    _activePlaceSheetMediaListener = null;
  }
  trackRecentlyViewed(place.id);
  registerPlaceMediaAvailability(place.id, place.hasImages, place);
  const visual = _placeVisual(place);
  const cssColor = visual.color;
  const specificTypeLabel = _placeSpecificTypeLabel(place);
  const typeTags = getDisplayTags(place.type);

  const root = document.createElement("div");
  root.className = "pp";

  const inner = document.createElement("div");
  inner.className = "pp-inner";
  const locationPreview = isPhone()
    ? _createDetailLocationSection(place.name || "this place", place.lat, place.lng, { placeId: place.id })
    : null;

  const banner = document.createElement("button");
  banner.type = "button";
  banner.className = "detail-banner detail-banner--loading";
  banner.disabled = true;
  banner.setAttribute("aria-busy", "true");
  banner.setAttribute("aria-label", "Loading place photo");
  inner.appendChild(banner);
  _loadDetailBanner(banner, place);

  const titleRow = document.createElement("div");
  titleRow.className = "pp-title-row";
  const titleActions = document.createElement("div");
  titleActions.className = "pp-title-actions";
  titleRow.append(placeSheetTitle, titleActions);
  inner.appendChild(titleRow);
  const syncTitleActionAlignment = () => {
    const lineHeight = parseFloat(getComputedStyle(placeSheetTitle).lineHeight) || 0;
    titleRow.classList.toggle(
      "pp-title-row--wrapped",
      placeSheetTitle.getBoundingClientRect().height > lineHeight + 1,
    );
  };

  // Header: icon + type badge. The toolbar receives this after its action row
  // is built so the sheet header reads type → visited → saved.
  const popupSponsor = activeSponsor(place);
  const hdr = document.createElement("div");
  hdr.className = "pp-hdr";
  hdr.innerHTML =
    `<span class="pp-icon" style="color:${cssColor}"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">${_placeVisualIconHTML(visual)}</svg></span>` +
    `<span class="pp-badge" style="background:color-mix(in srgb, ${cssColor} 12%, transparent);color:${cssColor}">${esc(specificTypeLabel)}</span>` +
    (popupSponsor ? `<span class="pp-sponsor-badge" title="This place is featured by us. All listings are community-sourced — being featured does not affect halal verification.">Featured</span>` : ``);
  // Tap-to-show tooltip on mobile for the Featured badge
  const featBadge = hdr.querySelector(".pp-sponsor-badge");
  if (featBadge) {
    featBadge.addEventListener("click", (e) => {
      e.stopPropagation();
      showToast("Featured place", "info", "All listings are community-sourced");
    });
  }

  // Business status banner (per Google) — only shown when non-operational
  if (place.businessStatus === "CLOSED_TEMPORARILY" || place.businessStatus === "CLOSED_PERMANENTLY") {
    const isPermanent = place.businessStatus === "CLOSED_PERMANENTLY";
    const statusBanner = document.createElement("div");
    statusBanner.className = `pp-status-banner${isPermanent ? " pp-status-banner--danger" : " pp-status-banner--warn"}`;
    statusBanner.innerHTML =
      `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>` +
      `<span>${isPermanent ? "Permanently closed" : "Temporarily closed"} (per Google)</span>`;
    inner.appendChild(statusBanner);
  }

  // Address
  const addr = document.createElement("div");
  addr.className = "pp-addr";
  addr.textContent = place.address;
  inner.appendChild(addr);

  const metaRow = document.createElement("div");
  metaRow.className = "pp-meta-row";

  // Contact row — phone / website / Google Maps link (Google-enriched or user-submitted)
  const contact = _buildDetailContactPills(place);
  if (contact) {
    contact.querySelectorAll('a[href^="tel:"]').forEach((link) => link.addEventListener("click", () => track("phone_clicked", { place_id: place.id, category: String(place.type || "") })));
    contact.querySelectorAll('a[target="_blank"]').forEach((link) => link.addEventListener("click", () => track("website_clicked", { place_id: place.id, category: String(place.type || "") })));
    metaRow.appendChild(contact);
  }

  // Keep this row out of the initial DOM. A granted permission can still need
  // an asynchronous fix; rendering first and removing later made the sheet
  // visibly flash when the current place was out of range.
  let timelineBtn = null;
  let timelineCheckInFlight = false;
  const mountTimelineAction = () => {
    if (timelineBtn || !inner.isConnected) return;

    timelineBtn = document.createElement("button");
    timelineBtn.type = "button";
    timelineBtn.className = "pp-timeline-btn pp-timeline-pill";
    timelineBtn.setAttribute("aria-label", "Add to timeline");
    timelineBtn.title = "Add to timeline";
    titleActions.prepend(timelineBtn);

    const renderTimelineState = (state) => {
      const labels = {
        pending: "Checking location…",
        success: "Added",
        cooldown: "Added to timeline",
        idle: "Add to timeline",
      };
      const label = labels[state] || labels.idle;
      timelineBtn.setAttribute("aria-label", label);
      timelineBtn.title = label;
      const currentWidth = timelineBtn.getBoundingClientRect().width;
      timelineBtn.style.width = "auto";
      timelineBtn.textContent = label;
      if (currentWidth > 0) {
        const nextWidth = timelineBtn.getBoundingClientRect().width;
        timelineBtn.style.width = `${currentWidth}px`;
        requestAnimationFrame(() => { timelineBtn.style.width = `${nextWidth}px`; });
      }
      timelineBtn.disabled = state === "pending";
      timelineBtn.setAttribute("aria-busy", state === "pending" ? "true" : "false");
      timelineBtn.dataset.state = state;
    };

    const removeTimelineAction = () => {
      if (!timelineBtn || timelineBtn.dataset.removing === "true") return;
      timelineBtn.dataset.removing = "true";
      timelineBtn.disabled = true;
      timelineBtn.classList.add("pp-timeline-btn--removing");
      setTimeout(() => {
        timelineBtn?.remove();
        timelineBtn = null;
      }, 220);
    };

    const runTimelineCheck = async () => {
      if (timelineCheckInFlight || !timelineBtn?.isConnected) return;
      timelineCheckInFlight = true;
      renderTimelineState("pending");
      try {
        const result = await addVerifiedVisit(place, { allowLocationRequest: false });
        if (result.success) {
          renderTimelineState("cooldown");
          showToast("Added to your timeline", "check", place.name);
          return;
        }
        if (result.status === "signed-out") {
          renderTimelineState("idle");
          showToast("Sign in to add visits", "info", "Open Menu to continue");
          closePlaceSheet();
          closePlacesSheet();
          requestAnimationFrame(() => import("./menu.js").then(({ openMenuSheet }) => openMenuSheet()).catch(() => {}));
          return;
        }
        if (result.status === "cooldown") {
          renderTimelineState("cooldown");
          showToast("Already added to timeline", "info", "You can add it again in an hour");
          return;
        }
        if (result.status === "too-far") {
          const distance = result.distanceMetres >= METRES_PER_KILOMETRE
            ? `${(result.distanceMetres / METRES_PER_KILOMETRE).toFixed(1)} km`
            : `${Math.round(result.distanceMetres)} m`;
          removeTimelineAction();
          showToast(`You’re about ${distance} away`, "info", "Move closer and try again");
          return;
        }
        if (result.status === "accuracy-too-low") {
          renderTimelineState("idle");
          showToast("Location is not precise enough", "info", "Try again in a moment or move outdoors");
          return;
        }
        if (result.status === "location-denied" || result.status === "location-off") {
          renderTimelineState("idle");
          showActionToast("Location is off", "loc", "Tap to turn on GPS", () => showCurrentLocation({
            onFirstFix: () => { void runTimelineCheck(); },
          }));
          return;
        }
        renderTimelineState("idle");
        showToast(result.status === "server-error" ? "Couldn’t add this visit" : "Couldn’t get your location", "error", "Please try again");
      } finally {
        timelineCheckInFlight = false;
      }
    };

    timelineBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      void runTimelineCheck();
    });
    renderTimelineState(getTimelineCooldown(place.id) ? "cooldown" : "idle");
  };

  // Only an active app location is used here. Opening a place must never
  // trigger a location prompt or read location for a guest.
  void peekTimelineEligibility(place).then((result) => {
    if (result.status !== "too-far") mountTimelineAction();
  }).catch(() => mountTimelineAction());

  // Community Rating
  const ratingData = getPlaceRating(place.id);
  const reviewsSection = document.createElement("div");
  reviewsSection.className = "pp-reviews";
  reviewsSection.dataset.placeId = place.id;
  const reviewsDetailSection = isPhone() ? document.createElement("section") : null;
  if (reviewsDetailSection) {
    reviewsDetailSection.className = "pp-reviews-detail";
    reviewsDetailSection.dataset.placeId = place.id;
  }

  _renderPlaceSheetReviews(reviewsSection, reviewsDetailSection, place.id, place.name, ratingData);

  // Re-render reviews section when data arrives after the sheet is already open
  const _onReviewsLoaded = () => {
    _renderPlaceSheetReviews(reviewsSection, reviewsDetailSection, place.id, place.name, getPlaceRating(place.id));
    if (reviewsDetailSection && !reviewsDetailSection.querySelector(".rv-form, .rv-verify-form")) {
      renderPlaceReviews(reviewsDetailSection, place.id, place.name);
    }
  };
  window.addEventListener("hf:reviews-loaded", _onReviewsLoaded);
  _activePlaceSheetReviewsListener = _onReviewsLoaded;

  metaRow.appendChild(reviewsSection);
  inner.appendChild(metaRow);

  // Tags (plain text labels, no icons) + Google-sourced info chips (price, accessibility, service options)
  const tagChips = typeTags
    .filter((tag) => place.tags?.[tag.id] !== undefined && !_isTypeTagForPlace(tag.id, place.type))
    .map((tag) => {
      const val = place.tags[tag.id];
      const cls = val === true
        ? (WARN_TAGS.has(tag.id) ? "pp-chip-warn" : "pp-chip-yes")
        : "pp-chip-no";
      const label = val === true
        ? (TAG_POS_LABELS[tag.id] || tag.label)
        : (TAG_NEG_LABELS[tag.id] || tag.negLabel || tag.label);
      return `<span class="pp-chip ${cls}">${esc(label)}</span>`;
    })
    .join("");
  const allChips = tagChips + _buildPlaceInfoChipsHTML(place);
  if (allChips) {
    const tagsEl = document.createElement("div");
    tagsEl.className = "pp-tags";
    tagsEl.innerHTML = allChips;
    inner.appendChild(tagsEl);
  }

  // Photos sit directly after the tags and before the hours/details below.
  // Media is non-critical and only requested after the user opens a place.
  const mediaHost = document.createElement("div");
  mediaHost.className = "pp-media-host";
  inner.appendChild(mediaHost);
  let mediaController = null;
  import("./place-media.js").then(({ mountPlaceMedia }) => {
    if (!mediaHost.isConnected) return;
    mediaController = mountPlaceMedia(mediaHost, place, {
      onLayoutChange: () => {
        placeSheetSnap.remeasure({ preserveExpansion: true });
      },
      onAddPhotos: (target, onClose, onOpen) => openPlacePhotoUpload(place.id, place.name, target, onClose, onOpen),
    });
  }).catch(() => { /* Photos are optional; place details remain complete. */ });
  const _onPlaceMediaChanged = (event) => {
    if (String(event.detail?.placeId || "") !== String(place.id)) return;
    place.hasImages = true;
    mediaController?.refresh();
  };
  window.addEventListener(EVT.PLACE_MEDIA_CHANGED, _onPlaceMediaChanged);
  _activePlaceSheetMediaListener = _onPlaceMediaChanged;

  if (place.boycott) {
    const callout = document.createElement("div");
    callout.className = "pp-boycott-callout";
    callout.innerHTML =
      `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>` +
      `<span>Boycott: Supports genocide in Gaza</span>`;
    inner.appendChild(callout);
  }

  if (place.notes) {
    const notes = document.createElement("div");
    notes.className = "pp-notes";
    notes.textContent = place.notes;
    inner.appendChild(notes);
  }

  // Google's editorial summary — distinguished from the community note above
  // purely by accent color (same approach as the tag chips), no text label
  if (place.about) {
    const about = document.createElement("div");
    about.className = "pp-about";
    about.textContent = place.about;
    inner.appendChild(about);
  }

  // Opening hours
  if (place.hours) {
    const _HOURS_BADGE_HTML = {
      open: `<span class="pp-hours-badge pp-hours-open">Open</span>`,
      "closing-soon": `<span class="pp-hours-badge pp-hours-soon">Closing soon</span>`,
      closed: `<span class="pp-hours-badge pp-hours-shut">Closed</span>`,
      "opening-soon": `<span class="pp-hours-badge pp-hours-soon">Opening soon</span>`,
    };
    const statusBadge = _HOURS_BADGE_HTML[getHoursStatus(place.hours)] || "";
    const hoursEl = document.createElement("div");
    hoursEl.className = "pp-hours";
    hoursEl.innerHTML = `<div class="pp-hours-hdr"><span class="pp-hours-label">Hours</span><span class="pp-hours-right">${statusBadge}<button class="pp-hours-expand-btn" type="button" aria-label="Toggle hours" aria-expanded="false"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></button></span></div><div class="pp-hours-body pp-hours-collapsed"><div class="pp-hours-body-inner"><div class="pp-hours-body-content">${_formatHoursForPopup(place.hours)}</div></div></div>`;
    const hoursHdr = hoursEl.querySelector(".pp-hours-hdr");
    const expandBtn = hoursEl.querySelector(".pp-hours-expand-btn");
    const hoursBody = hoursEl.querySelector(".pp-hours-body");
    // Single listener on the whole row (not just the button) — clicking anywhere
    // in the header toggles expand/collapse. The button stays a real <button>
    // for keyboard/a11y; its own click bubbles up into this same listener rather
    // than needing a second handler.
    hoursHdr.addEventListener("click", (e) => {
      e.stopPropagation();
      const isNowCollapsed = hoursBody.classList.toggle("pp-hours-collapsed");
      expandBtn.setAttribute("aria-expanded", !isNowCollapsed);
      hoursHdr.classList.toggle("expanded", !isNowCollapsed);
    });
    inner.appendChild(hoursEl);
  }

  // Events section — always shown, for every place type (not just mosques —
  // events can be hosted anywhere, same "always visible even at zero" rule
  // the top-level #events-pill already follows so users can discover and
  // submit the first one at any place).
  const placeEvents = eventsData.filter((ev) => ev.placeId === place.id);
  {
    const eventsSection = document.createElement("div");
    eventsSection.className = "pp-events";
    const hdrHTML = isPhone()
      ? `<div class="pp-section-hdr"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg><span>Events</span><button class="pp-timeline-btn pp-timeline-pill pp-section-action" type="button" aria-label="Add event">Add event</button></div>`
      : `<div class="pp-events-hdr"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg><span>Events</span><button class="pp-ev-add-btn" type="button" title="Add an event" aria-label="Add event"><svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button></div>`;
    const listHTML = placeEvents.length
      ? `<div class="pp-events-list">${placeEvents.map((ev) => _buildEventCard(ev)).join("")}</div>`
      : `<p class="pp-ev-empty">No events yet</p>`;
    eventsSection.innerHTML = hdrHTML + listHTML;
    // Attach add-event handler
    eventsSection.querySelector(isPhone() ? ".pp-section-action" : ".pp-ev-add-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      openEventOverlay(place.id);
    });
    // Event card clicks — open URL or highlight in events overlay
    eventsSection.querySelectorAll(".pp-ev-card").forEach((card) => {
      card.addEventListener("click", (e) => {
        if (e.target.closest("a")) return; // let link clicks through
        e.stopPropagation();
        _openEventsOverlayToEvent(card.dataset.evId);
      });
    });
    inner.appendChild(eventsSection);
  }
  if (locationPreview) inner.appendChild(locationPreview.section);
  if (reviewsDetailSection) {
    inner.appendChild(reviewsDetailSection);
    renderPlaceReviews(reviewsDetailSection, place.id, place.name);
  }

  // Pinned action row lives outside the scrollable body (see placeSheetActionsEl
  // above) — reuse the persistent element and clear it rather than creating a
  // new one, since it's a fixed slot in #place-sheet, not sheet-body content.
  const actions = placeSheetActionsEl;
  actions.innerHTML = "";

  const dirBtn = document.createElement("button");
  dirBtn.className = "pp-dir-btn";
  dirBtn.title = "Get directions";
  dirBtn.setAttribute("aria-label", "Get directions");
  dirBtn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4l6 6-6 6"/><path d="M4 20v-6a4 4 0 0 1 4-4h12"/></svg>`;
  dirBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    track("directions_clicked", { place_id: place.id, category: String(place.type || ""), source: "map_marker" });
    resetDirectionsForNewRequest();
    dir.dest = { lat: place.lat, lng: place.lng, name: place.name };
    document.getElementById("dir-to").value = place.name;
    placeDestMarker(place.lng, place.lat);
    updateGoButton();
    // Directions replaces the place, including one opened from the Places page.
    // Clearing the list return keeps closePlaceSheet from reopening that page.
    _placeSheetFromListScrollTop = null;
    closePlaceSheet();
    closePlacesSheet({ keepPage: true });
    openDirPanel();
  });

  // Contact button — quick-access Call affordance, positioned between
  // Directions and Share. Uses place.phone only: Phase 3's Google-enriched place
  // data model has exactly two contact-adjacent fields (phone, website) and no
  // place-level email field at all, so "call vs. email" collapses to phone-only
  // for now — website deliberately stays out of this button (it already has its
  // own link in the .pp-contact row above the tags). Absent means "unknown," same
  // convention as every other Google-sourced field on this sheet, so the button
  // doesn't render at all when there's no phone number. If a place-level email
  // field is ever added, this is the button to extend into a call/email chooser.
  let contactBtn = null;
  if (place.phone) {
    contactBtn = document.createElement("button");
    contactBtn.className = "pp-contact-btn";
    contactBtn.type = "button";
    contactBtn.title = "Call";
    contactBtn.setAttribute("aria-label", "Call");
    contactBtn.innerHTML = _CONTACT_PHONE_ICON_SVG;
    contactBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      track("phone_clicked", { place_id: place.id, category: String(place.type || "") });
      window.location.href = `tel:${place.phone}`;
    });
  }

  const shareBtn = document.createElement("button");
  shareBtn.className = "pp-share-btn";
  shareBtn.title = "Share this place";
  shareBtn.setAttribute("aria-label", "Share this place");
  shareBtn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>`;

  function doShare(e) {
    e.preventDefault();
    e.stopPropagation();
    track("place_shared", { place_id: place.id, category: String(place.type || "") });
    shareUrl(buildShareUrl(place), place.name, `${place.name} – Manarah`);
  }
  shareBtn.addEventListener("click", doShare);

  const editBtn = document.createElement("button");
  editBtn.className = "pp-edit-btn";
  editBtn.title = "Edit place";
  editBtn.setAttribute("aria-label", "Edit place");
  editBtn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`;
  editBtn.addEventListener("click", (e) => { e.stopPropagation(); openEditOverlay(place); });

  actions.appendChild(dirBtn);
  if (contactBtn) actions.appendChild(contactBtn);
  actions.appendChild(shareBtn);
  actions.appendChild(editBtn);
  const content = document.createElement("div");
  content.className = "detail-content";
  for (const child of [...inner.children]) {
    if (child !== banner) content.appendChild(child);
  }
  inner.appendChild(content);
  root.appendChild(inner);

  // Topbar icon/chip row: "Mark as visited" chip, fav star (to its right),
  // and the optional promo-copy button.
  const iconRow = document.createElement("div");
  iconRow.className = "pp-icon-row";

  // "Mark as visited" — same tri-state tag-chip design language as the
  // suggest/edit-place form's feature tags (.tag-chip/.sg-tag in
  // design-tokens.css), aliased as .pp-visit-chip — only ever the "yes"
  // state (binary, no "no" state), with its label TEXT also swapping
  // ("Mark as visited" → "Visited"), unlike a fixed-label tag chip. Manual,
  // unverified "I've been here" mark — see EVT.VISITED_TOGGLED's doc
  // comment in events.js for why this is separate from the future
  // location-verified visitor-timeline feature.
  const _VISIT_CHECK_ICON = `<svg class="pp-visit-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;
  const visitBtn = document.createElement("button");
  visitBtn.type = "button";
  visitBtn.className = "pp-visit-chip pp-icon-action";
  const _renderVisitChip = (visited) => {
    visitBtn.dataset.state = visited ? "yes" : "";
    const label = visited ? "Visited" : "Mark as visited";
    visitBtn.setAttribute("aria-label", label);
    visitBtn.title = label;
    visitBtn.innerHTML = _VISIT_CHECK_ICON;
  };
  _renderVisitChip(isVisited(place.id));
  visitBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleVisited(place.id);
    _renderVisitChip(isVisited(place.id));
  });
  iconRow.appendChild(visitBtn);

  const _isFav = isFavourite(place.id);
  const _starSVG = (filled) =>
    `<svg width="15" height="15" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="${filled ? "currentColor" : "none"}"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`;
  const favBtn = document.createElement("button");
  favBtn.className = `pp-fav-btn pp-icon-action${_isFav ? " active" : ""}`;
  favBtn.setAttribute("aria-label", _isFav ? "Remove from saved" : "Save place");
  favBtn.innerHTML = _starSVG(_isFav);
  favBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    toggleFavourite(place.id);
    const saved = isFavourite(place.id);
    favBtn.classList.toggle("active", saved);
    favBtn.setAttribute("aria-label", saved ? "Remove from saved" : "Save place");
    favBtn.innerHTML = _starSVG(saved);
    const listBtn = document.querySelector(`.pl-fav-btn[data-fav-id="${place.id}"]`);
    if (listBtn) {
      listBtn.classList.toggle("active", saved);
      listBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="${saved ? "currentColor" : "none"}"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`;
    }
    if (activeTypeFilter === "saved" && !saved) { addPlaceMarkers(); renderPlacesList(); }
  });
  iconRow.appendChild(favBtn);

  // Promo copy button — shown when this place has at least one copyable code,
  // independent of whether the place is sponsored.
  const copyablePromo = activePromos(place).find((promo) => promo.code);
  if (copyablePromo) {
    const promoBtn = document.createElement("button");
    promoBtn.className = "pp-promo-btn";
    promoBtn.title = "Copy promo";
    promoBtn.setAttribute("aria-label", "Copy promo code");
    promoBtn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>`;
    promoBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      copyToClipboard(copyablePromo.code);
      showToast(copyablePromo.code, "check", copyablePromo.description || null);
    });
    iconRow.appendChild(promoBtn);
  }

  placeSheetToolbarEl.replaceChildren(hdr, iconRow);
  placeSheetTitle.textContent = place.name;
  const staggerContainers = [placeSheetEl.querySelector(".sheet-head"), inner, iconRow, actions].filter(Boolean);
  staggerContainers.forEach((container) => {
    container.classList.remove("stagger-in");
    Array.from(container.children).forEach((child, index) => {
      child.style.setProperty("--i", String(index));
    });
  });

  // Track the open sheet's place id for toggle-close, and the back-vs-close context
  _activePlaceSheetId = place.id;
  _setActiveMarker(place.id);
  _placeSheetFromListScrollTop = fromListScrollTop;
  const placeBackLabel = fromListScrollTop !== null || (isPhone() && getPhonePage() === "places")
    ? "Back to places"
    : "Back to map";
  _setPlaceSheetCloseAsBack(placeBackLabel);

  placeSheetBody.innerHTML = "";
  if (isPhone()) placeSheetBody.scrollTop = 0;
  placeSheetBody.appendChild(root);

  placeSheetEl.hidden = false;
  placeSheetScrim.classList.remove("hide");
  placeSheetSnap.open();
  _mountDetailLocationMap("place", locationPreview);

  requestAnimationFrame(() => {
    syncTitleActionAlignment();
    staggerContainers.forEach((container) => container.classList.add("stagger-in"));
  });
}

export function checkShareUrl() {
  const hash = location.hash.slice(1);
  let mapView = null, placeToken = null;

  if (hash) {
    const ampIdx = hash.indexOf("&");
    const viewStr = ampIdx >= 0 ? hash.slice(0, ampIdx) : hash;
    const rest = ampIdx >= 0 ? hash.slice(ampIdx + 1) : "";
    const parts = viewStr.split("/");
    if (parts.length === 3) {
      const [z, la, lo] = parts.map(Number);
      if (!isNaN(z) && !isNaN(la) && !isNaN(lo)) mapView = { zoom: z, lat: la, lng: lo };
    }
    for (const seg of rest.split("&")) {
      if (seg.startsWith("p=")) placeToken = seg.slice(2);
    }
  }

  // Always check query params (they work alongside hash-based links)
  const params = new URLSearchParams(location.search);

  // ?r=<token> — route link (compact binary or legacy base64-JSON)
  const routeToken = params.get("r");
  if (routeToken) {
    // Try compact binary first (byte 0 != '{'), then legacy JSON
    const cr = decodeCompactRoute(routeToken);
    if (cr) {
      history.replaceState(history.state, "", location.pathname);
      loadSharedRoute({
        olat: cr.olat, olng: cr.olng, oname: cr.oname || null,
        dlat: cr.dlat, dlng: cr.dlng, dname: cr.dname || null,
        mode: cr.mode, tmode: cr.tmode || null,
        tdate: cr.tdate || null, ttime: cr.ttime || null,
        waypoints: cr.waypoints?.length ? cr.waypoints : null,
        itinIdx: cr.itinIdx,
        _compressedItinerary: cr._compressedItinerary || null,
      });
      return;
    }
    try {
      const padded = routeToken.replace(/-/g, "+").replace(/_/g, "/");
      const payload = JSON.parse(atob(padded));
      const [olat, olng] = (payload.o || []).map(parseFloat);
      const [dlat, dlng] = (payload.d || []).map(parseFloat);
      if (!isNaN(olat) && !isNaN(olng) && !isNaN(dlat) && !isNaN(dlng)) {
        history.replaceState(history.state, "", location.pathname);
        loadSharedRoute({
          olat, olng, oname: payload.on || null,
          dlat, dlng, dname: payload.dn || null,
          mode: payload.m || "transit",
          tmode: payload.tm || null,
          tdate: payload.td || null,
          ttime: payload.tt || null,
        });
        return;
      }
    } catch { /* malformed token — fall through */ }
  }

  // ?route=1 — legacy plain-text shared route link (keep for backwards compat)
  if (params.get("route") === "1") {
    const olat = parseFloat(params.get("olat"));
    const olng = parseFloat(params.get("olng"));
    const dlat = parseFloat(params.get("dlat"));
    const dlng = parseFloat(params.get("dlng"));
    if (!isNaN(olat) && !isNaN(olng) && !isNaN(dlat) && !isNaN(dlng)) {
      history.replaceState(history.state, "", location.pathname);
      loadSharedRoute({
        olat, olng, oname: params.get("on") || null,
        dlat, dlng, dname: params.get("dn") || null,
        mode: params.get("mode") || "transit",
        tmode: params.get("tmode") || null,
        tdate: params.get("tdate") || null,
        ttime: params.get("ttime") || null,
      });
      return;
    }
  }

  // ?p=<token> — compact pin/stop link
  const pinToken = params.get("p");
  if (pinToken) {
    const cp = decodeCompactPin(pinToken);
    if (cp && !isNaN(cp.lat) && !isNaN(cp.lng) && isInsideFinland(cp.lat, cp.lng)) {
      focusMapPoint([cp.lng, cp.lat], { method: "flyTo", zoom: cp.zoom, speed: 1.4 });
      map.once("moveend", () => {
        const eventName = cp.isStop ? "hf:open-stop" : "hf:show-search-marker";
        window.dispatchEvent(new CustomEvent(eventName, { detail: { lng: cp.lng, lat: cp.lat, openPopup: true } }));
      });
      history.replaceState(history.state, "", location.pathname);
      return;
    }
  }

  // ?place=<id> — shared place link (new format)
  const qEventId = params.get("event");
  if (qEventId) {
    const event = eventsData.find((item) => String(item.id) === qEventId);
    if (event) {
      const { lat, lng } = _eventPlaceAndCoords(event);
      if (lat !== null && lng !== null) {
        focusMapPoint([lng, lat], { method: "flyTo", zoom: Math.max(map.getZoom(), PLACE_CLICK_ZOOM), speed: 1.4 });
        map.once("moveend", () => openEventDetail(event));
      } else {
        openEventDetail(event);
      }
    }
    history.replaceState(history.state, "", location.pathname);
    return;
  }

  const qPlaceId = params.get("place");
  if (qPlaceId) {
    const place = placesData.find((p) => String(p.id) === qPlaceId);
    if (place) {
      if (mapView) { map.jumpTo({ center: [mapView.lng, mapView.lat], zoom: mapView.zoom }); openPlaceSheet(place); }
      else { focusMapPoint([place.lng, place.lat], { method: "flyTo", zoom: 16, speed: 1.4 }); map.once("moveend", () => openPlaceSheet(place)); }
    }
    history.replaceState(history.state, "", location.pathname);
    return;
  }

  // ?lat=X&lng=Y&z=Z — shared pin/stop location (new format)
  const qLat = params.get("lat");
  const qLng = params.get("lng");
  if (qLat && qLng) {
    const la = parseFloat(qLat), lo = parseFloat(qLng);
    const z = parseFloat(params.get("z")) || 16;
    const isStop = params.get("type") === "stop";
    if (!isNaN(la) && !isNaN(lo) && isInsideFinland(la, lo)) {
      focusMapPoint([lo, la], { method: "flyTo", zoom: z, speed: 1.4 });
      map.once("moveend", () => {
        const eventName = isStop ? "hf:open-stop" : "hf:show-search-marker";
        window.dispatchEvent(new CustomEvent(eventName, { detail: { lng: lo, lat: la, openPopup: true } }));
      });
    }
    history.replaceState(history.state, "", location.pathname);
    return;
  }

  // Legacy: ?p=<token> (encrypted share link)
  if (!placeToken && !mapView) {
    placeToken = params.get("p") || null;
  }

  if (placeToken) {
    const data = decryptToken(placeToken) || _decodeLegacyToken(placeToken);
    if (!data) return;
    let place = data.id != null
      ? placesData.find((p) => p.id === data.id)
      : placesData.find((p) => p.name === data.n && p.type === data.t);
    if (!place && placesData.length) {
      place = placesData.reduce((best, p) => {
        const d = (p.lat - data.a) ** 2 + (p.lng - data.o) ** 2;
        const bd = (best.lat - data.a) ** 2 + (best.lng - data.o) ** 2;
        return d < bd ? p : best;
      });
    }
    if (!place) return;
    if (mapView) { map.jumpTo({ center: [mapView.lng, mapView.lat], zoom: mapView.zoom }); openPlaceSheet(place); }
    else { focusMapPoint([place.lng, place.lat], { method: "flyTo", zoom: 16, speed: 1.4 }); map.once("moveend", () => openPlaceSheet(place)); }
    // Clear hash so the popup isn't re-opened on refresh
    history.replaceState(history.state, "", location.pathname + location.search);
  }
}

// ─── Native deep-link handling (Capacitor) ─────────────────────────────────
// When the shell opens the app via a custom URL scheme (manarah://…) or a
// universal link, feed the URL's query through the SAME parser as a cold start
// (?r=/?p=/?place=…). history.replaceState swaps location.search without any
// navigation, so checkShareUrl() below reads the deep-link params exactly as it
// would on the web. Inert in the browser (isNative() false → no listener).
let _pendingNativeDeepLink = false;
function _routeNativeDeepLink(url) {
  if (!url || typeof url !== "string") return;
  const qIdx = url.indexOf("?");
  if (qIdx < 0) return; // nothing to route
  const query = url.slice(qIdx); // e.g. "?r=<token>"
  // Only touch history when there are params the web app already understands.
  if (!/[?&](r|p|place|event|route|lat|lng|eid)=/.test(query)) return;
  history.replaceState(history.state, "", location.pathname + query);
  if (isPhone()) navigatePhonePage("map", { replace: true });
  // Cold start: the URL may arrive before places data is ready. The web calls
  // checkShareUrl() after loadPlacesData() resolves, so defer to that same
  // point instead of running the parser against an empty dataset.
  if (placesLoaded) checkShareUrl();
  else _pendingNativeDeepLink = true;
}
if (isNative() && window.Capacitor?.Plugins?.App?.addListener) {
  // App opened/resumed while running.
  window.Capacitor.Plugins.App.addListener("appUrlOpen", (data) => {
    _routeNativeDeepLink(data?.url);
  });
  // Cold launch with a custom scheme / universal link — the listener above
  // does not fire for the URL that started the process, so read it explicitly.
  window.Capacitor.Plugins.App.getLaunchUrl?.().then((launch) => {
    if (launch?.url) _routeNativeDeepLink(launch.url);
  }).catch(() => {});
}

export function updatePlacesBadge() {
  const b = document.getElementById("places-badge");
  if (placesData.length) { b.textContent = placesData.length; b.classList.remove("hide"); }
  else { b.classList.add("hide"); }
}

const placesSheet = document.getElementById("places-sheet");
const scrim = document.getElementById("scrim");
const mapFilterCarousel = document.getElementById("map-filter-carousel");
const mapFilterChips = document.getElementById("map-filter-chips");
// shortcut: Nearby uses a fixed 10 km radius, add a user-facing radius control if product needs one.
const MAP_NEARBY_RADIUS_KM = 10;
// shortcut: nearby results refresh after 1 km of movement; lower this if boundary precision matters.
const MAP_NEARBY_REFRESH_DISTANCE_KM = 1;
let _mapNearbyFilter = false;
let _lastMapNearbyLocation = null;
let _mapNearbyPill = null;
let _mapEventsFilter = false;
let _mapEventsPill = null;
let _temporaryMapFilterType = null;
const TEMPORARY_MAP_FILTER_TYPES = new Set(["mosque"]);

function _savedMarkerStateKey() {
  const pins = getSavedPins()
    .map((pin) => `${pin.id}:${pin.lat}:${pin.lng}:${pin.name || ""}`)
    .sort()
    .join("|");
  const savedPlaces = activeTypeFilter === "saved"
    ? `${[...favourites].sort().join(",")}/${[...visitedPlaces].sort().join(",")}`
    : "";
  return `${pins}::${savedPlaces}`;
}

function _placeHasUpcomingEvent(place) {
  const placeLat = Number(place.lat);
  const placeLng = Number(place.lng);
  return eventsData.some((event) => {
    const sameId = event.placeId != null && String(event.placeId) === String(place.id);
    const eventLat = Number(event.lat);
    const eventLng = Number(event.lng);
    const sameCoords = Number.isFinite(placeLat) && Number.isFinite(placeLng)
      && Number.isFinite(eventLat) && Number.isFinite(eventLng)
      && Math.abs(eventLat - placeLat) < 0.0003
      && Math.abs(eventLng - placeLng) < 0.0003;
    return (sameId || sameCoords) && _nextEventDate(event) !== null;
  });
}

function _syncMapFilterChips() {
  if (!mapFilterChips) return;
  const source = document.getElementById("places-type-chips");
  if (!source) return;

  if (!_mapNearbyPill) {
    _mapNearbyPill = document.createElement("button");
    _mapNearbyPill.type = "button";
    _mapNearbyPill.className = "map-filter-pill map-filter-pill--nearby";
    _mapNearbyPill.dataset.mapNearby = "true";
    _mapNearbyPill.setAttribute("aria-label", "Show places near me");
    _mapNearbyPill.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4 4 16 8-16 8 4-8-4-8Z"/><path d="M8 12h4"/></svg><span>Nearby</span>`;
    mapFilterChips.appendChild(_mapNearbyPill);
  }

  const location = getCurrentLocationState();
  const hasLocation = location.active && location.lat !== null && location.lng !== null;
  _mapNearbyPill.classList.toggle("is-hidden", !hasLocation);
  _mapNearbyPill.classList.toggle("active", _mapNearbyFilter && hasLocation);
  _mapNearbyPill.setAttribute("aria-hidden", hasLocation ? "false" : "true");
  _mapNearbyPill.setAttribute("aria-pressed", _mapNearbyFilter && hasLocation ? "true" : "false");

  const typeButtons = [...source.children];
  if (!_temporaryMapFilterType) {
    mapFilterChips.querySelectorAll("[data-map-temporary]").forEach((button) => button.remove());
  }
  const currentTypes = [...mapFilterChips.querySelectorAll("[data-map-type]:not([data-map-temporary])")];
  if (currentTypes.length !== typeButtons.length) {
    currentTypes.forEach((button) => button.remove());
    typeButtons.forEach((chip) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "map-filter-pill";
      button.dataset.mapType = chip.dataset.type || "all";
      const icon = chip.querySelector(".pf-icon svg")?.cloneNode(true);
      if (icon) {
        icon.setAttribute("aria-hidden", "true");
        button.appendChild(icon);
      }
      const label = document.createElement("span");
      label.textContent = chip.querySelector(".pf-label")?.textContent?.trim() || chip.textContent.trim();
      button.appendChild(label);
      mapFilterChips.appendChild(button);
    });
  }
  if (_temporaryMapFilterType === "mosque" && !mapFilterChips.querySelector('[data-map-type="mosque"][data-map-temporary]')) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "map-filter-pill";
    button.dataset.mapType = "mosque";
    button.dataset.mapTemporary = "true";
    button.setAttribute("aria-label", "Show mosques");
    button.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 19h18M5 17v-5l7-5 7 5v5M8 17v-4h8v4M12 7V4m-2 2 2-2 2 2" /></svg><span>Mosques</span>';
    const savedPill = mapFilterChips.querySelector('[data-map-type="saved"]');
    mapFilterChips.insertBefore(button, savedPill || null);
  }
  if (!_mapEventsPill) {
    _mapEventsPill = document.createElement("button");
    _mapEventsPill.type = "button";
    _mapEventsPill.className = "map-filter-pill map-filter-pill--events";
    _mapEventsPill.dataset.mapEvents = "true";
    _mapEventsPill.setAttribute("aria-label", "Show event locations");
    _mapEventsPill.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg><span>Events</span>`;
  }
  const savedPill = mapFilterChips.querySelector('[data-map-type="saved"]');
  mapFilterChips.insertBefore(_mapEventsPill, savedPill || null);
  _mapEventsPill.classList.toggle("active", _mapEventsFilter);
  _mapEventsPill.setAttribute("aria-pressed", String(_mapEventsFilter));

  [...mapFilterChips.querySelectorAll("[data-map-type]")].forEach((button) => {
    button.classList.toggle("active", !_mapNearbyFilter && !_mapEventsFilter && button.dataset.mapType === activeTypeFilter);
  });
}

function _scrollActiveMapFilterIntoView() {
  if (!mapFilterChips || getPhonePage() !== "map") return;
  const active = mapFilterChips.querySelector(".map-filter-pill.active:not(.is-hidden)");
  if (!active) return;
  requestAnimationFrame(() => {
    const current = mapFilterChips.querySelector(".map-filter-pill.active:not(.is-hidden)");
    if (!current) return;
    const target = current.offsetLeft - (mapFilterChips.clientWidth - current.offsetWidth) / 2;
    const maxScroll = Math.max(0, mapFilterChips.scrollWidth - mapFilterChips.clientWidth);
    mapFilterChips.scrollTo({
      left: Math.min(maxScroll, Math.max(0, target)),
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });
  });
}

window.addEventListener(EVT.PHONE_PAGE_CHANGED, (event) => {
  if (event.detail?.page !== "map" && _temporaryMapFilterType) {
    const shouldReset = activeTypeFilter === _temporaryMapFilterType;
    _temporaryMapFilterType = null;
    if (shouldReset) setActivePlaceTypeFilter("all");
  }
  _syncMapFilterChips();
  mapFilterCarousel?.setAttribute("aria-hidden", event.detail?.page !== "map" ? "true" : "false");
});

window.addEventListener("hf:phone-map-filter-request", (event) => {
  const type = event.detail?.type;
  if (!TEMPORARY_MAP_FILTER_TYPES.has(type)) return;
  _temporaryMapFilterType = type;
  _syncMapFilterChips();
  mapFilterChips.querySelector(`[data-map-type="${type}"][data-map-temporary]`)?.click();
});

window.addEventListener("hf:phone-map-filter-focus", _scrollActiveMapFilterIntoView);

mapFilterChips?.addEventListener("click", (event) => {
  const nearby = event.target.closest("[data-map-nearby]");
  if (nearby) {
    const location = getCurrentLocationState();
    if (!location.active || location.lat === null || location.lng === null) return;
    _mapNearbyFilter = !_mapNearbyFilter;
    if (!_mapNearbyFilter) _lastMapNearbyLocation = null;
    _syncMapFilterChips();
    _scrollActiveMapFilterIntoView();
    addPlaceMarkers();
    return;
  }
  const events = event.target.closest("[data-map-events]");
  if (events) {
    _mapNearbyFilter = false;
    _mapEventsFilter = !_mapEventsFilter;
    _syncMapFilterChips();
    _scrollActiveMapFilterIntoView();
    addPlaceMarkers();
    return;
  }
  const chip = event.target.closest(".map-filter-pill[data-map-type]");
  if (!chip) return;
  _mapNearbyFilter = false;
  _mapEventsFilter = false;
  setActivePlaceTypeFilter(chip.dataset.mapType || chip.dataset.type);
});

_syncMapFilterChips();
window.addEventListener("hf:current-location-updated", () => {
  const location = getCurrentLocationState();
  if (!location.active || location.lat === null || location.lng === null) {
    _mapNearbyFilter = false;
    _lastMapNearbyLocation = null;
  }
  _syncMapFilterChips();
  // Regular GPS fixes only move the user marker. Rebuild place markers when
  // the location-dependent nearby filter is actually active and the user has
  // moved enough to change the nearby result set materially.
  if (getPhonePage() === "map" && _mapNearbyFilter && location.active && location.lat !== null && location.lng !== null) {
    const moved = !_lastMapNearbyLocation
      || haversineDistance(location.lat, location.lng, _lastMapNearbyLocation.lat, _lastMapNearbyLocation.lng) >= MAP_NEARBY_REFRESH_DISTANCE_KM;
    if (moved) addPlaceMarkers();
  }
});

export function openPlacesSheet() {
  _syncDesktopPlacesHeaderOffset();
  if (placesSheet._hideTimeout) { clearTimeout(placesSheet._hideTimeout); placesSheet._hideTimeout = null; }
  _setPlacesListFocus(false, { snap: false });
  const dirPanel = document.getElementById("dir-panel");
  if (dirPanel._animCleanup) { clearTimeout(dirPanel._animCleanup); dirPanel._animCleanup = null; }
  dirPanel.classList.add("shut");
  dirPanel.removeAttribute("style");
  if (isPhone()) {
    clearPhoneWindowState();
    navigatePhonePage("places");
    placesSheet.classList.remove("shut");
  }
  placesSheet.hidden = false;
  stopPick();
  scrim.classList.toggle("hide", isPhone());
  setActiveTab("places-btn");
  tryGetUserLocation();
  renderTagFilterBar();
  const placesList = document.getElementById("places-list");
  const shouldRenderPlaces = !isPhone() || _placesDirty || placesList?.dataset.placesRendered !== "true";
  if (isPhone()) {
    if (shouldRenderPlaces) {
      _showPlacesListSkeleton();
      _schedulePhonePlacesRender();
    }
    return;
  }
  _placesDirty = false;
  renderPlacesList();
  placesSnap.open();                           // measure content → set initial snap height → reveal
  scheduleMapViewportSync();
}

function _setPlacesTypeFilter(type) {
  activeTypeFilter = type;
  _listFocusTypeFilters = new Set();
  document.querySelectorAll("#places-type-chips .pf-chip").forEach((chip) =>
    chip.classList.toggle("active", chip.dataset.type === type),
  );
  activeTagFilters.clear();
  placeSearchQuery = "";
  _plSearchInput.value = "";
  _openNowFilter = false;
  _ratedFilter = false;
  _closePlaceSearch();
  renderTagFilterBar();
  updateClearButton();
}

export function setActivePlaceTypeFilter(type) {
  if (!LIST_FOCUS_TYPE_OPTIONS.some((option) => option.id === type) && !TEMPORARY_MAP_FILTER_TYPES.has(type)) return false;
  _mapEventsFilter = false;
  _setPlacesTypeFilter(type);
  if (isPhone() && placesSheet.classList.contains("shut")) _placesDirty = true;
  renderTagFilterBar();
  addPlaceMarkers();
  if (!placesSheet.classList.contains("shut")) renderPlacesList();
  updateClearButton();
  _syncMapFilterChips();
  _scrollActiveMapFilterIntoView();
  return true;
}

function _scrollPlacesListToElement(targetEl) {
  const scrollEl = document.getElementById("places-scroll");
  if (!scrollEl || !targetEl) return false;
  const scrollRect = scrollEl.getBoundingClientRect();
  const targetRect = targetEl.getBoundingClientRect();
  const top = scrollEl.scrollTop + targetRect.top - scrollRect.top - 12;
  scrollEl.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  return true;
}

export function openSavedPlacesAtSection(section) {
  const target = section === "visited" ? "visited" : "pins";
  if (target === "visited") {
    collapsedCityGroups.delete(SAVED_VISITED_GROUP);
  } else {
    collapsedCityGroups.delete(SAVED_BOOKMARKED_GROUP);
  }
  _setPlacesTypeFilter("saved");
  openPlacesSheet();
  const scrollEl = document.getElementById("places-scroll");
  if (scrollEl) scrollEl.scrollTop = 0;
  requestAnimationFrame(() => {
    placesSnap.softRemeasure();
    requestAnimationFrame(() => {
      const selector = target === "visited"
        ? `[data-city-group="${SAVED_VISITED_GROUP}"]`
        : "[data-custom-pin-id]";
      _scrollPlacesListToElement(document.querySelector(selector));
    });
  });
}

export function closePlacesSheet({ keepPage = false } = {}) {
  if (isPhone()) {
    if (getPhonePage() === "places" && !keepPage) goBackPhonePage();
    else {
      placesSheet.classList.add("shut");
      placesSheet.hidden = true;
    }
    scrim.classList.add("hide");
    if (!keepPage) setActiveTab(null);
    return;
  }
  // Cancel any pending animateSheetHeight cleanup that could corrupt a future open
  if (placesSheet._animCleanup) { clearTimeout(placesSheet._animCleanup); placesSheet._animCleanup = null; }
  if (placesSheet._hideTimeout) { clearTimeout(placesSheet._hideTimeout); placesSheet._hideTimeout = null; }
  placesSnap.close();                            // cleanup → reflow → adds .shut with real transition
  scrim.classList.add("hide");
  setActiveTab(null);
  scheduleMapViewportSync();
  placesSheet._hideTimeout = setTimeout(() => { placesSheet.hidden = true; placesSnap.cleanup(); placesSheet._hideTimeout = null; }, 400);
}

document.getElementById("places-btn").addEventListener("click", () => {
  if (isPhone()) {
    openPlacesSheet();
    return;
  }
  placesSheet.classList.contains("shut") ? openPlacesSheet() : closePlacesSheet();
});
document.getElementById("places-close").addEventListener("click", closePlacesSheet);

window.addEventListener(EVT.PHONE_PLACE_OPEN, (event) => {
  const place = placesData.find((item) => String(item.id) === String(event.detail?.id));
  if (place) openPlaceSheet(place);
});

window.addEventListener(EVT.PHONE_EVENT_OPEN, (event) => {
  const item = eventsData.find((entry) => String(entry.id) === String(event.detail?.id));
  if (item) openEventDetail(item);
});

const placesSnap = initSheetDrag(placesSheet, closePlacesSheet);
const placeSheetSnap = initSheetDrag(placeSheetEl, closePlaceSheet, { fixedFullScreen: true });

window.addEventListener(EVT.WINDOW_THREAD_CLOSE, () => {
  if (_eventDetailEl && !_eventDetailEl.classList.contains("shut")) closeEventDetail();
  const placeWasOpen = !placeSheetEl.classList.contains("shut");
  const placesWasOpen = !placesSheet.classList.contains("shut");
  if (placeWasOpen) closePlaceSheet();
  if (placesWasOpen) closePlacesSheet();
});

let _placesDirty = false;
let _phonePlacesRenderFrame = 0;
let _phonePlacesRenderTimer = 0;
const PHONE_PLACES_RENDER_SETTLE_MS = 460;

function _recentPlacesForRenderedList() {
  if (!placesLoaded || activeTypeFilter === "saved" || placeSearchQuery.trim()) return [];

  let filtered = _filterPlacesForCurrentType();
  if (activeTagFilters.size) {
    filtered = filtered.filter((place) =>
      [...activeTagFilters].every((tagId) => place.tags?.[tagId] === true),
    );
  }
  if (_openNowFilter) filtered = filtered.filter((place) => isPlaceOpenNow(place.hours) === true);
  if (_ratedFilter) filtered = filtered.filter((place) => getPlaceRating(place.id) !== null);

  return recentIds
    .map((id) => filtered.find((place) => place.id === id))
    .filter(Boolean);
}

function _buildRecentPlaceNodes(recentPlaces) {
  const collapsed = collapsedCityGroups.has(RECENT_GROUP);
  const header = document.createElement("li");
  header.className = `pl-section-hdr pl-city-hdr${collapsed ? " is-collapsed" : ""}`;
  header.dataset.cityGroup = RECENT_GROUP;
  header.innerHTML = `<button class="pl-city-toggle" type="button"><svg class="pl-city-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg><span class="pl-city-name">Recently viewed</span></button><span class="pl-city-count">${recentPlaces.length}</span>`;

  const body = document.createElement("li");
  body.className = `pl-city-group-body${collapsed ? " shut" : ""}`;
  body.dataset.cityGroupBody = RECENT_GROUP;
  const inner = document.createElement("div");
  inner.className = "pl-city-group-inner";
  const list = document.createElement("ul");
  list.className = "pl-city-group-list";
  const cards = document.createElement("template");
  cards.innerHTML = recentPlaces.map((place, index) => _buildCard(place, index)).join("");
  list.append(...cards.content.children);
  inner.append(list);
  body.append(inner);
  return { header, body };
}

function _refreshRecentlyViewedPlacesSection() {
  const list = document.getElementById("places-list");
  if (!list || list.dataset.placesRendered !== "true" || !placesLoaded) {
    _placesDirty = true;
    return;
  }

  const recentHeader = [...list.children].find((child) => child.dataset.cityGroup === RECENT_GROUP);
  const recentBody = [...list.children].find((child) => child.dataset.cityGroupBody === RECENT_GROUP);
  const recentPlaces = _recentPlacesForRenderedList();

  if (!recentPlaces.length) {
    if (!recentHeader && !recentBody) return;
    recentHeader?.remove();
    recentBody?.remove();
    list.querySelector(":scope > .pl-section-hdr--main")?.remove();
    placesSnap.softRemeasure();
    return;
  }

  if (recentHeader && recentBody) {
    recentHeader.querySelector(".pl-city-count").textContent = String(recentPlaces.length);
    const recentList = recentBody.querySelector(":scope > .pl-city-group-inner > .pl-city-group-list");
    if (recentList) {
      const cards = document.createElement("template");
      cards.innerHTML = recentPlaces.map((place, index) => _buildCard(place, index)).join("");
      recentList.replaceChildren(...cards.content.children);
    }
    placesSnap.softRemeasure();
    return;
  }

  const { header, body } = _buildRecentPlaceNodes(recentPlaces);
  const fragment = document.createDocumentFragment();
  fragment.append(header, body);
  if (list.children.length) {
    const divider = document.createElement("li");
    divider.className = "pl-section-hdr pl-section-hdr--main";
    divider.textContent = "All places";
    fragment.append(divider);
  }
  list.prepend(fragment);
  placesSnap.softRemeasure();
}

function _schedulePhonePlacesRender() {
  window.cancelAnimationFrame(_phonePlacesRenderFrame);
  window.clearTimeout(_phonePlacesRenderTimer);
  _phonePlacesRenderFrame = window.requestAnimationFrame(() => {
    _phonePlacesRenderFrame = 0;
    // Let the heavy page handoff settle before rebuilding the list. The
    // skeleton is already visible, so this keeps the innerHTML/layout work out
    // of the same frame budget as the full-screen transition.
    _phonePlacesRenderTimer = window.setTimeout(() => {
      _phonePlacesRenderTimer = 0;
      if (getPhonePage() !== "places" || placesSheet.classList.contains("shut")) return;
      _placesDirty = false;
      renderPlacesList();
    }, isReduceMotionActive() ? 0 : PHONE_PLACES_RENDER_SETTLE_MS);
  });
}

// Re-sync userSortLat/Lng from the best location source (live > home > null).
function _resolveSortLocation() {
  const live = getCurrentLocationState();
  if (live.active && live.lat !== null) {
    userSortLat = live.lat;
    userSortLng = live.lng;
  } else {
    const home = getHomeLocation();
    if (home && home.lat !== null) {
      userSortLat = home.lat;
      userSortLng = home.lng;
    } else {
      userSortLat = null;
      userSortLng = null;
    }
  }
}

function refreshPlacesSort() {
  if (activeSortField !== "default" && activeSortField !== "distance") return;

  // If distance sort is active but no location source remains, fall back
  if (activeSortField === "distance" && userSortLat === null) {
    activeSortField = "default";
    updateSortButton();
    showToast("Location unavailable", "loc", "Switched to Most Relevant");
  }

  if (!placesSheet.classList.contains("shut")) {
    if (activeSortField === "distance" || activeSortField === "default") {
      renderPlacesList();
    }
    return;
  }
  _placesDirty = true;
}

window.addEventListener("hf:home-updated", () => {
  _resolveUserLocation();
  _resolveSortLocation();
  refreshPlacesSort();
});
window.addEventListener("hf:current-location-updated", () => {
  _resolveUserLocation();
  _resolveSortLocation();
  refreshPlacesSort();
});
// Fired by src/account-sync.js whenever it enters/exits cloud-scoped mode
// (sign-in resolving to a cloud state, or sign-out reverting to the local
// device cache — both swap out `favourites`/saved-pins wholesale rather than
// going through toggleFavourite()/toggleSavedPin()), AND — since 2026-08-03 —
// after every individual background save/unsave request resolves too (see
// events.js's own doc comment). Either way this list's own optimistic state
// is already correct by the time this fires, so re-rendering here is just a
// cheap, harmless no-visible-change pass for the toggle case; it only
// actually matters for the wholesale sign-in/out swap.
window.addEventListener(EVT.SAVED_SYNCED, () => {
  if (_renderedSavedMarkerStateKey !== _savedMarkerStateKey()) addPlaceMarkers();
  if (activeTypeFilter === "saved") renderPlacesList();
});

function _placesTypeMotionDirection(from, to) {
  const types = [...document.querySelectorAll("#places-type-chips .pf-chip")].map((chip) => chip.dataset.type);
  const fromIndex = types.indexOf(from);
  const toIndex = types.indexOf(to);
  return toIndex >= fromIndex ? "forward" : "back";
}

document.getElementById("places-type-chips").addEventListener("click", (e) => {
  const chip = e.target.closest(".pf-chip");
  if (!chip) return;
  const previousType = activeTypeFilter;
  document.querySelectorAll(".pf-chip").forEach((c) => c.classList.remove("active"));
  chip.classList.add("active");
  activeTypeFilter = chip.dataset.type;
  _listFocusTypeFilters = new Set();
  activeTagFilters.clear();
  // Update search placeholder if search is open, re-run filter with same query
  if (_tfRow.classList.contains("pl-searching")) {
    _plSearchInput.placeholder = _SEARCH_PLACEHOLDERS[activeTypeFilter] || _SEARCH_PLACEHOLDERS.all;
  }
  renderTagFilterBar();
  _syncMapFilterChips();
  document.getElementById("places-scroll").scrollTop = 0;
  _crossFadePlacesList(_placesTypeMotionDirection(previousType, activeTypeFilter));
  placesSnap.softRemeasure();
  requestAnimationFrame(() => addPlaceMarkers());
});

const tfToggle = document.getElementById("tf-toggle");
const tfChips = document.getElementById("tag-filter-chips");
const tfCount = document.getElementById("tf-count");
const sortToggle = document.getElementById("sort-toggle");
const sortDropdown = document.getElementById("sort-dropdown");
const sortLabel = document.getElementById("sort-label");
const placesClearBtn = document.getElementById("places-clear-filters");
const placesMapViewBtn = document.getElementById("places-map-view");
const placesListFocusBtn = document.getElementById("places-list-focus");

// ── Inline places search ─────────────────────────────────────────────────────
const _tfRow = document.getElementById("tf-row");
const _plSearchWrap = document.getElementById("pl-search-wrap");
const _plSearchInput = document.getElementById("pl-search-input");
const _plSearchIcnBtn = document.getElementById("pl-search-icn-btn");
let _plSearchDebounce = 0;
let _placesRefineLastScrollTop = 0;
let _placesRefineScrollFrame = 0;

const _SEARCH_PLACEHOLDERS = {
  all: "Search places\u2026",
  mosque: "Search mosques\u2026",
  space: "Search spaces\u2026",
  restaurant: "Search food\u2026",
  service: "Search services\u2026",
  saved: "Search saved\u2026",
};

function _isPhonePlacesViewport() {
  return window.matchMedia?.("(max-width: 768px)")?.matches || window.innerWidth <= 768;
}

function _syncDesktopPlacesHeaderOffset() {
  const filters = document.getElementById("places-filters");
  const scroll = document.getElementById("places-scroll");
  if (!filters || !scroll || _isPhonePlacesViewport()) return;
  scroll.style.setProperty("--places-actionbar-height", `${filters.offsetHeight}px`);
}

function _setPlacesListFocus(active, { snap = true } = {}) {
  const next = Boolean(active && _isPhonePlacesViewport());
  if (next && activeTypeFilter !== "all" && activeTypeFilter !== "saved" && !_listFocusTypeFilters.size) {
    _listFocusTypeFilters.add(activeTypeFilter);
  }
  placesSheet.classList.toggle("places-list-focus", next);
  _setPlacesRefineCollapsed(false);
  _placesRefineLastScrollTop = document.getElementById("places-scroll")?.scrollTop || 0;
  placesListFocusBtn?.classList.toggle("active", next);
  placesListFocusBtn?.setAttribute("aria-pressed", next ? "true" : "false");
  placesListFocusBtn?.setAttribute("aria-label", next ? "Show filters" : "Focus list");
  placesListFocusBtn?.setAttribute("title", next ? "Show filters" : "Focus list");
  renderTagFilterBar();
  updateClearButton();
  if (next) {
    closeSortDropdown();
    _plSearchInput.blur();
    if (!placesSheet.classList.contains("shut")) {
      placesSheet.classList.add("full");
      placesSheet.style.height = "";
      placesSnap.softRemeasure();
      scheduleMapViewportSync();
    }
    return;
  }
  placesSheet.classList.remove("full");
  if (snap && !placesSheet.classList.contains("shut")) {
    placesSnap.remeasure();
    scheduleMapViewportSync();
  }
}

function _setPlacesRefineCollapsed(collapsed) {
  if (!placesSheet?.classList.contains("places-list-focus")) collapsed = false;
  const next = Boolean(collapsed);
  const changed = placesSheet && placesSheet.classList.contains("places-refine-collapsed") !== next;
  placesSheet?.classList.toggle("places-refine-collapsed", next);
  if (changed) requestAnimationFrame(() => placesSnap.softRemeasure());
}

function _isPlacesRefineInteractionOpen() {
  return _plSearchWrap.classList.contains("open") || !sortDropdown.classList.contains("shut");
}

function _syncPlacesRefineForScrollNow() {
  const scrollEl = document.getElementById("places-scroll");
  if (!scrollEl) return;
  hideTagTip();
  if (!placesSheet.classList.contains("places-list-focus")) {
    _placesRefineLastScrollTop = scrollEl.scrollTop;
    _setPlacesRefineCollapsed(false);
    return;
  }
  const currentTop = scrollEl.scrollTop;
  const delta = currentTop - _placesRefineLastScrollTop;
  if (delta > PLACES_REFINE_SCROLL_DELTA && currentTop > PLACES_REFINE_SCROLL_DELTA && !_isPlacesRefineInteractionOpen()) {
    _setPlacesRefineCollapsed(true);
  } else if (delta < -PLACES_REFINE_SCROLL_DELTA) {
    _setPlacesRefineCollapsed(false);
  }
  _placesRefineLastScrollTop = currentTop;
}

function _syncPlacesRefineForScroll() {
  if (!_isPhonePlacesViewport()) {
    _syncPlacesRefineForScrollNow();
    return;
  }
  if (_placesRefineScrollFrame) return;
  _placesRefineScrollFrame = requestAnimationFrame(() => {
    _placesRefineScrollFrame = 0;
    _syncPlacesRefineForScrollNow();
  });
}

function _openPlaceSearch() {
  _setPlacesRefineCollapsed(false);
  _tfRow.classList.add("pl-searching");
  _plSearchWrap.classList.add("open");
  _plSearchInput.placeholder = _SEARCH_PLACEHOLDERS[activeTypeFilter] || _SEARCH_PLACEHOLDERS.all;
  setTimeout(() => _plSearchInput.focus(), 60);
}

function _closePlaceSearch() {
  _tfRow.classList.remove("pl-searching");
  _plSearchWrap.classList.remove("open");
  if (placeSearchQuery) {
    placeSearchQuery = "";
    _plSearchInput.value = "";
    renderPlacesList();
    updateClearButton();
  }
  _plSearchInput.value = "";
}

/**
 * Dismiss the inline places search if active. Returns true if search was open.
 * Used by the scrim handler to avoid closing the entire sheet on accidental taps.
 * @returns {boolean}
 */
export function dismissPlacesSearch() {
  if (!_plSearchWrap.classList.contains("open")) return false;
  _closePlaceSearch();
  _plSearchInput.blur();
  return true;
}

// Icon toggles open/close
_plSearchIcnBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  if (_plSearchWrap.classList.contains("open")) {
    _closePlaceSearch();
    _plSearchInput.blur();
  } else {
    _openPlaceSearch();
  }
});

// Click outside closes search
document.addEventListener("click", (e) => {
  if (_plSearchWrap.classList.contains("open") && !e.target.closest("#pl-search-wrap")) {
    _closePlaceSearch();
  }
});

_plSearchInput.addEventListener("input", () => {
  clearTimeout(_plSearchDebounce);
  _plSearchDebounce = setTimeout(() => {
    placeSearchQuery = _plSearchInput.value;
    renderPlacesList();
    updateClearButton();
  }, 120);
});

_plSearchInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    _closePlaceSearch();
    _plSearchInput.blur();
  }
});

function updateClearButton() {
  const dirty = activeTypeFilter !== "all" || _listFocusTypeFilters.size > 0 || activeTagFilters.size > 0 || activeSortField !== "default" || placeSearchQuery || _openNowFilter || _ratedFilter;
  placesClearBtn.classList.toggle("hide", !dirty);
  placesMapViewBtn?.classList.toggle("hide", !dirty);
}

placesClearBtn.addEventListener("click", () => {
  activeTypeFilter = "all";
  _mapEventsFilter = false;
  _listFocusTypeFilters = new Set();
  document.querySelectorAll(".pf-chip").forEach((c) => c.classList.toggle("active", c.dataset.type === "all"));
  activeTagFilters.clear();
  activeSortField = "default";
  activeSortDir = "asc";
  placeSearchQuery = "";
  _plSearchInput.value = "";
  _openNowFilter = false;
  _ratedFilter = false;
  _closePlaceSearch();
  updateSortButton();
  renderTagFilterBar();
  _syncMapFilterChips();
  addPlaceMarkers();
  document.getElementById("places-scroll").scrollTop = 0;
  _crossFadePlacesList();
  placesSnap.softRemeasure();
  updateClearButton();
});

placesMapViewBtn?.addEventListener("click", () => {
  _mapNearbyFilter = false;
  addPlaceMarkers();
  if (isPhone()) navigatePhonePage("map");
});

placesListFocusBtn?.addEventListener("click", (e) => {
  e.stopPropagation();
  _setPlacesListFocus(!placesSheet.classList.contains("places-list-focus"));
});

window.addEventListener("resize", () => {
  if (_isPhonePlacesViewport()) return;
  _syncDesktopPlacesHeaderOffset();
  if (placesSheet.classList.contains("places-list-focus")) {
    _setPlacesListFocus(false);
  }
});

function updateSortButton() {
  const isActive = activeSortField !== "default";
  const arrowChar = activeSortDir === "asc" ? "\u2191" : "\u2193";
  sortLabel.textContent = isActive ? `${SORT_FIELD_LABELS[activeSortField]} ${arrowChar}` : SORT_FIELD_LABELS.default;
  sortToggle.classList.toggle("has-active", isActive);
  sortDropdown.querySelectorAll("[data-sort-field]").forEach((btn) =>
    btn.classList.toggle("active", btn.dataset.sortField === activeSortField),
  );
  sortDropdown.querySelectorAll("[data-sort-dir]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.sortDir === activeSortDir);
    btn.disabled = activeSortField === "default";
  });
  updateClearButton();
}

function closeSortDropdown() {
  sortDropdown.classList.add("shut");
  sortToggle.classList.remove("open");
}

sortToggle.addEventListener("click", (e) => {
  e.stopPropagation();
  _setPlacesRefineCollapsed(false);
  if (_plSearchWrap.classList.contains("open")) {
    _closePlaceSearch();
    _plSearchInput.blur();
    setTimeout(() => sortToggle.click(), 350);
    return;
  }
  const isOpen = !sortDropdown.classList.contains("shut");
  sortDropdown.classList.toggle("shut", isOpen);
  sortToggle.classList.toggle("open", !isOpen);
});

sortDropdown.addEventListener("click", (e) => {
  const opt = e.target.closest(".sort-opt");
  if (!opt || opt.disabled) return;

  if (opt.dataset.sortField !== undefined) {
    const field = opt.dataset.sortField;
    if (field === "distance") {
      if (userSortLat === null) {
        // Try live GPS first
        requestLocation().then((pos) => {
          userSortLat = pos.coords.latitude;
          userSortLng = pos.coords.longitude;
          userLocLat = pos.coords.latitude;
          userLocLng = pos.coords.longitude;
          activeSortField = "distance";
          updateSortButton();
          animateSheetHeight(placesSheet, () => renderPlacesList());
        }).catch(() => {
          // Fall back to home location
          const home = getHomeLocation();
          if (home && home.lat !== null) {
            userSortLat = home.lat;
            userSortLng = home.lng;
            userLocLat = home.lat;
            userLocLng = home.lng;
            activeSortField = "distance";
            updateSortButton();
            animateSheetHeight(placesSheet, () => renderPlacesList());
          } else {
            showToast("Enable location or set a home address", "loc", "Needed to sort by distance");
          }
        });
        return;
      }
    }
    activeSortField = field;
    if (field === "rating" && activeSortDir === "asc") activeSortDir = "desc";
    updateSortButton();
    animateSheetHeight(placesSheet, () => renderPlacesList());
    if (field === "default") closeSortDropdown();
  } else if (opt.dataset.sortDir !== undefined) {
    activeSortDir = opt.dataset.sortDir;
    updateSortButton();
    animateSheetHeight(placesSheet, () => renderPlacesList());
    closeSortDropdown();
  }
});

document.addEventListener("click", (e) => {
  if (!e.target.closest("#sort-wrap")) closeSortDropdown();
  if (!e.target.closest(".pl-tags-summary") && !e.target.closest(".pl-tag-tip")) hideTagTip();
});

function _buildListFocusTypeFiltersHTML() {
  if (!_isPlacesListFocusActive()) return "";
  const selected = _listFocusTypeFilters;
  const allActive = activeTypeFilter !== "saved" && selected.size === 0;
  const buttons = LIST_FOCUS_TYPE_OPTIONS.map((type) => {
    const active = type.id === "all"
      ? allActive
      : type.id === "saved"
        ? activeTypeFilter === "saved"
        : activeTypeFilter !== "saved" && selected.has(type.id);
    const label = typeof type.label === "function" ? type.label() : type.label;
    return `<button class="tf-chip tf-type-chip${active ? " active" : ""}" data-list-type="${escA(type.id)}">${esc(label)}</button>`;
  }).join("");
  return `<div class="tf-type-panel"><div class="tf-panel-label">Show</div><div class="tf-type-row">${buttons}</div></div>`;
}

function _getListFocusTagTypes() {
  if (!_isPlacesListFocusActive() || activeTypeFilter === "saved") return [activeTypeFilter];
  const selected = _listFocusTypeFilters.size
    ? [..._listFocusTypeFilters]
    : ["space", "restaurant", "service"];
  return selected.flatMap((type) => {
    if (type === "space") return ["space", "mosque", "prayer_room", "cemetery"];
    if (type === "service") return ["service", "shop"];
    return [type];
  });
}

function _getFilterItemsForCurrentType() {
  if (!_isPlacesListFocusActive()) {
    if (activeTypeFilter === "all" || activeTypeFilter === "saved") return [];
    return activeTypeFilter === "space"
      ? getFilterBarTags("space")
      : getFilterBarTags(activeTypeFilter);
  }
  if (activeTypeFilter === "saved") return [];
  const seen = new Set();
  const items = [];
  _getListFocusTagTypes().forEach((type) => {
    getFilterBarTags(type).forEach((item) => {
      const id = item.group ? `group:${item.parent.id}` : `tag:${item.tag.id}`;
      if (seen.has(id)) return;
      seen.add(id);
      items.push(item);
    });
  });
  return items;
}

function renderTagFilterBar() {
  const typePlaces = _filterPlacesForCurrentType({ markers: activeTypeFilter === "saved" });
  const count = typePlaces.length;
  const items = _getFilterItemsForCurrentType();
  const optionalItems = items.filter((it) => !(it.group && Object.values(REQUIRED_TYPE_GROUPS).includes(it.parent.id)));
  const typeGroupItems = items.filter((it) => it.group && Object.values(REQUIRED_TYPE_GROUPS).includes(it.parent.id));
  const orderedItems = [...optionalItems, ...typeGroupItems];
  const totalTags = items.reduce((n, it) => n + (it.group ? it.children.length : 1), 0);

  // Filter: show when tags exist OR places have hours data (Open Now chip) OR ratings exist
  const hasHoursData = typePlaces.some((p) => p.hours);
  const hasRatingData = typePlaces.some((p) => getPlaceRating(p.id) !== null);
  const showFilter = _isPlacesListFocusActive() || ((totalTags > 0 || hasHoursData || hasRatingData) && count > 0);
  tfToggle.classList.toggle("hide", !showFilter);
  if (!showFilter) {
    tfToggle.classList.remove("open");
    tfChips.classList.add("shut");
  } else {
    updateTagCount();
    let html = "<div class=\"tf-chips-inner\">" + _buildListFocusTypeFiltersHTML();
    // Open Now chip — always first in the filter panel
    html += `<button class="tf-chip tf-open-now-chip${_openNowFilter ? " active" : ""}" data-action="open-now">Open Now</button>`;
    html += `<button class="tf-chip tf-rated-chip${_ratedFilter ? " active" : ""}" data-action="rated">Rated</button>`;
    for (const it of orderedItems) {
      if (it.group) {
        const activeCount = it.children.filter(c => activeTagFilters.has(c.id)).length;
        const isExclusive = EXCLUSIVE_GROUPS.has(it.parent.id);
        const activeLabel = isExclusive
          ? it.children.find(c => activeTagFilters.has(c.id))?.label || ""
          : "";
        const groupLabel = activeLabel ? `${it.parent.label}: ${activeLabel}` : it.parent.label;
        html += `<button class="tf-chip tf-group-toggle${activeCount ? " has-active" : ""}" data-group="${it.parent.id}">${esc(groupLabel)}<span class="tf-group-count${activeCount && !isExclusive ? "" : " hide"}">${activeCount}</span><svg class="tf-group-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></button>`;
        html += `<div class="tf-group-chips shut" data-group-for="${it.parent.id}"${EXCLUSIVE_GROUPS.has(it.parent.id) ? " data-exclusive" : ""}><div class="tf-group-inner">`;
        html += it.children.map(c => `<button class="tf-chip${activeTagFilters.has(c.id) ? " active" : ""}" data-tag="${c.id}">${esc(c.label)}</button>`).join("");
        html += `</div>`;
        html += `</div>`;
      } else {
        html += `<button class="tf-chip${activeTagFilters.has(it.tag.id) ? " active" : ""}" data-tag="${it.tag.id}">${esc(it.tag.label)}</button>`;
      }
    }
    html += `</div>`;
    tfChips.innerHTML = html;
  }

  // Sort: show only when 2+ places
  sortToggle.classList.toggle("hide", count < 2);
  if (count < 2) closeSortDropdown();
  updateClearButton();
}

function updateTagCount() {
  const listTypeCount = _isPlacesListFocusActive()
    ? (activeTypeFilter === "saved" ? 1 : _listFocusTypeFilters.size)
    : 0;
  const totalActive = activeTagFilters.size + (_openNowFilter ? 1 : 0) + (_ratedFilter ? 1 : 0) + listTypeCount;
  if (totalActive) {
    const countText = String(totalActive);
    tfCount.textContent = countText;
    tfCount.classList.toggle("one-digit", countText.length === 1);
    tfCount.classList.remove("hide");
    tfToggle.classList.add("has-active");
  } else {
    tfCount.classList.add("hide");
    tfCount.classList.remove("one-digit");
    tfToggle.classList.remove("has-active");
  }
}

// Smooth slide helper: animates element height from current to target
function slideHeight(el, to, onDone) {
  const from = el.offsetHeight;
  // Collapse uses ease-in so the last few % don't creep; expand keeps the spring settle
  if (to === 0) el.style.transition = "height 0.25s cubic-bezier(0.4, 0, 1, 1)";
  el.style.height = from + "px";
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      el.style.height = to + "px";
      if (onDone) {
        const done = (e) => {
          if (e.propertyName !== "height" || e.target !== el) return;
          el.removeEventListener("transitionend", done);
          el.style.transition = "";
          onDone();
        };
        el.addEventListener("transitionend", done);
      }
    });
  });
}

function syncPlacesSnap() {
  requestAnimationFrame(() => placesSnap.softRemeasure());
}

tfToggle.addEventListener("click", () => {
  if (_plSearchWrap.classList.contains("open")) {
    _closePlaceSearch();
    _plSearchInput.blur();
    setTimeout(() => tfToggle.click(), 350);
    return;
  }
  const isOpen = !tfChips.classList.contains("shut");
  if (isOpen) {
    // Closing: animate height to 0, then add .shut
    slideHeight(tfChips, 0, () => {
      tfChips.classList.add("shut");
      tfChips.style.height = "";
      syncPlacesSnap();
    });
  } else {
    // Opening: remove .shut, measure natural height, animate from 0
    tfChips.classList.remove("shut");
    const inner = tfChips.querySelector(".tf-chips-inner");
    const h = inner ? inner.offsetHeight : 0;
    tfChips.style.height = "0px";
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        tfChips.style.height = h + "px";
        const done = (e) => {
          if (e.propertyName !== "height" || e.target !== tfChips) return;
          tfChips.style.height = "";
          tfChips.removeEventListener("transitionend", done);
          syncPlacesSnap();
        };
        tfChips.addEventListener("transitionend", done);
      });
    });
  }
  tfToggle.classList.toggle("open", !isOpen);
});

document.getElementById("tag-filter-chips").addEventListener("click", (e) => {
  const typeChip = e.target.closest("[data-list-type]");
  if (typeChip) {
    const type = typeChip.dataset.listType;
    activeTagFilters.clear();
    if (type === "all") {
      activeTypeFilter = "all";
      _listFocusTypeFilters = new Set();
    } else if (type === "saved") {
      activeTypeFilter = "saved";
      _listFocusTypeFilters = new Set();
    } else {
      if (activeTypeFilter === "saved") _listFocusTypeFilters = new Set();
      activeTypeFilter = "all";
      if (_listFocusTypeFilters.has(type)) _listFocusTypeFilters.delete(type);
      else _listFocusTypeFilters.add(type);
    }
    document.querySelectorAll("#places-type-chips .pf-chip").forEach((chip) =>
      chip.classList.toggle("active", chip.dataset.type === activeTypeFilter),
    );
    renderTagFilterBar();
    addPlaceMarkers();
    document.getElementById("places-scroll").scrollTop = 0;
    _crossFadePlacesList();
    placesSnap.softRemeasure();
    updateClearButton();
    return;
  }
  // Open Now chip
  const openNowChip = e.target.closest(".tf-open-now-chip");
  if (openNowChip) {
    _openNowFilter = !_openNowFilter;
    openNowChip.classList.toggle("active", _openNowFilter);
    addPlaceMarkers();
    _crossFadePlacesList();
    updateClearButton();
    return;
  }
  // Rated chip
  const ratedChip = e.target.closest(".tf-rated-chip");
  if (ratedChip) {
    _ratedFilter = !_ratedFilter;
    ratedChip.classList.toggle("active", _ratedFilter);
    addPlaceMarkers();
    _crossFadePlacesList();
    updateClearButton();
    return;
  }
  // Expand/collapse a subtag group
  const groupBtn = e.target.closest(".tf-group-toggle");
  if (groupBtn) {
    _setPlacesRefineCollapsed(false);
    const gid = groupBtn.dataset.group;
    const panel = tfChips.querySelector(`.tf-group-chips[data-group-for="${gid}"]`);
    if (panel) {
      const isOpen = !panel.classList.contains("shut");
      // Accordion: collapse any other open group first
      if (!isOpen) {
        tfChips.querySelectorAll(".tf-group-chips:not(.shut)").forEach(other => {
          if (other === panel) return;
          other.scrollTop = 0;
          const otherGid = other.dataset.groupFor;
          slideHeight(other, 0, () => { other.classList.add("shut"); other.style.height = ""; syncPlacesSnap(); });
          const otherToggle = tfChips.querySelector(`.tf-group-toggle[data-group="${otherGid}"]`);
          if (otherToggle) otherToggle.classList.remove("open");
        });
      }
      if (isOpen) {
        panel.scrollTop = 0;
        slideHeight(panel, 0, () => { panel.classList.add("shut"); panel.style.height = ""; syncPlacesSnap(); });
      } else {
        panel.classList.remove("shut");
        const inner = panel.querySelector(".tf-group-inner");
        const firstChip = panel.querySelector(".tf-chip");
        const chipH = firstChip ? firstChip.offsetHeight : 30;
        const gap = inner ? (parseFloat(getComputedStyle(inner).rowGap) || 5) : 5;
        const threeRowH = chipH * 3 + gap * 2;
        const fullH = inner ? inner.offsetHeight : panel.scrollHeight;
        const targetH = Math.min(fullH, threeRowH);
        panel.style.height = "0px";
        requestAnimationFrame(() => { requestAnimationFrame(() => {
          panel.style.height = targetH + "px";
          const clear = (ev) => {
            if (ev.propertyName !== "height" || ev.target !== panel) return;
            panel.removeEventListener("transitionend", clear);
            syncPlacesSnap();
            // Scroll-bounce hint (phone only — on desktop the scrollbar is always visible)
            if (fullH > threeRowH && window.matchMedia("(max-width: 768px)").matches) {
              panel.scrollTo({ top: 24, behavior: "smooth" });
              setTimeout(() => panel.scrollTo({ top: 0, behavior: "smooth" }), 300);
            }
          };
          panel.addEventListener("transitionend", clear);
        }); });
      }
      groupBtn.classList.toggle("open", !isOpen);
    }
    return;
  }
  const chip = e.target.closest(".tf-chip");
  if (!chip) return;
  const tagId = chip.dataset.tag;
  const groupPanel = chip.closest(".tf-group-chips");
  const isExclusiveGroup = groupPanel?.hasAttribute("data-exclusive");
  const wasActive = activeTagFilters.has(tagId);
  if (isExclusiveGroup) {
    groupPanel.querySelectorAll(".tf-chip.active").forEach(c => {
      activeTagFilters.delete(c.dataset.tag);
      c.classList.remove("active");
    });
    if (!wasActive) {
      activeTagFilters.add(tagId);
      chip.classList.add("active");
    }
  } else if (activeTagFilters.has(tagId)) {
    activeTagFilters.delete(tagId);
    chip.classList.remove("active");
  } else {
    activeTagFilters.add(tagId);
    chip.classList.add("active");
  }
  // Update group count badge
  if (groupPanel) {
    const gid = groupPanel.dataset.groupFor;
    const toggle = tfChips.querySelector(`.tf-group-toggle[data-group="${gid}"]`);
    if (toggle) {
      const cnt = groupPanel.querySelectorAll(".tf-chip.active").length;
      const badge = toggle.querySelector(".tf-group-count");
      if (badge) { badge.textContent = cnt; badge.classList.toggle("hide", !cnt); }
      toggle.classList.toggle("has-active", cnt > 0);
    }
  }
  if (isExclusiveGroup) renderTagFilterBar();
  updateTagCount();
  addPlaceMarkers();
  document.getElementById("places-scroll").scrollTop = 0;
  _crossFadePlacesList();
  placesSnap.softRemeasure();                    // update drag cap for filtered content
  updateClearButton();
});

function _placeSkeletonHTML(count = 6) {
  return Array.from({ length: count }, (_, i) =>
    `<li class="pl-skeleton" style="--i:${i}"><div class="skel-bone skel-icon"></div><div class="skel-body"><div class="skel-bone skel-line skel-line-long"></div><div class="skel-bone skel-line skel-line-short"></div></div><div class="skel-bone skel-badge"></div></li>`
  ).join("");
}

function _showPlacesListSkeleton() {
  const list = document.getElementById("places-list");
  if (!list) return;
  document.getElementById("places-empty")?.classList.add("hide");
  const count = document.getElementById("places-ct");
  if (count) count.textContent = "";
  if (!list.querySelector(".pl-skeleton")) list.innerHTML = _placeSkeletonHTML();
}

const CROSSFADE_MS = 150;
let _crossFadeTimer = 0;

/**
 * Cross-fade the places list: fade out → swap content → fade in with stagger.
 * Falls back to instant swap on mobile or when the sheet is closed.
 */
function _crossFadePlacesList(direction = "forward") {
  const scroll = document.getElementById("places-scroll");
  if (window.innerWidth <= 768) {
    clearTimeout(_crossFadeTimer);
    scroll.dataset.phoneFilterDirection = direction;
    scroll.classList.remove("places-filter-slide-forward", "places-filter-slide-back");
    void scroll.offsetWidth;
    scroll.classList.add(`places-filter-slide-${direction}`);
    renderPlacesList();
    _crossFadeTimer = setTimeout(() => {
      scroll.classList.remove("places-filter-slide-forward", "places-filter-slide-back");
    }, 320);
    return;
  }
  if (window.innerWidth <= 768 || placesSheet.classList.contains("shut")) {
    if (_isPlacesListFocusActive()) {
      renderPlacesList();
      return;
    }
    animateSheetHeight(placesSheet, () => renderPlacesList());
    return;
  }
  clearTimeout(_crossFadeTimer);
  scroll.classList.add("pl-fading");
  _crossFadeTimer = setTimeout(() => {
    animateSheetHeight(placesSheet, () => renderPlacesList());
    requestAnimationFrame(() => scroll.classList.remove("pl-fading"));
  }, CROSSFADE_MS);
}

function renderPlacesList() {
  const list = document.getElementById("places-list");
  const empty = document.getElementById("places-empty");
  const ct = document.getElementById("places-ct");
  if (list) list.dataset.placesRendered = "true";
  _placesDirty = false;

  // Show skeleton placeholders while data is still loading
  if (!placesLoaded) {
    _showPlacesListSkeleton();
    return;
  }

  let filtered = _filterPlacesForCurrentType();

  if (activeTagFilters.size) {
    filtered = filtered.filter((p) =>
      [...activeTagFilters].every((tagId) => p.tags?.[tagId] === true),
    );
  }

  // Open Now filter — only keep places that are currently open
  if (_openNowFilter) {
    filtered = filtered.filter((p) => isPlaceOpenNow(p.hours) === true);
  }

  if (_ratedFilter) {
    filtered = filtered.filter((p) => getPlaceRating(p.id) !== null);
  }

  // Keep the controls available when a filter/search has reduced the results
  // to zero; users need them to recover from an empty result.
  const _preSearchCount = filtered.length +
    (activeTypeFilter === "saved" ? getSavedPins().length + getVisitedIds().length : 0);
  const hasPlacesToRefine = isPhone()
    ? placesLoaded && (placesData.length > 0 || getSavedPins().length > 0 || getVisitedIds().length > 0)
    : _preSearchCount > 0;
  _tfRow.classList.toggle("hide", !hasPlacesToRefine);
  if (!hasPlacesToRefine && _plSearchWrap.classList.contains("open")) {
    _closePlaceSearch();
  }

  // Inline search filter
  const q = placeSearchQuery.trim().toLowerCase();
  const termGroups = getExpandedSearchTerms(q);
  if (q) {
    filtered = filtered.filter((p) => {
      return _matchesSearchText(`${p.name || ""} ${p.address || ""} ${p.type || ""}`, termGroups);
    });
  }

  const sorted = applySort(filtered);
  let customPins = activeTypeFilter === "saved" ? getSavedPins() : [];
  if (q && customPins.length) {
    customPins = customPins.filter((pin) =>
      _matchesSearchText(`${pin.name || ""} ${pin.id || ""}`, termGroups),
    );
  }
  // "Visited" is a separate section from the favourites/pins above, since a
  // place can be visited without being favourited (or vice versa). Manual,
  // unverified marks (see EVT.VISITED_TOGGLED's doc comment in events.js) are
  // not the same list as a future location-verified visitor timeline.
  let visitedPlacesList = activeTypeFilter === "saved"
    ? getVisitedIds().map((id) => placesData.find((p) => p.id === id)).filter(Boolean)
    : [];
  if (q && visitedPlacesList.length) {
    visitedPlacesList = visitedPlacesList.filter((p) =>
      _matchesSearchText(`${p.name || ""} ${p.address || ""} ${p.type || ""}`, termGroups),
    );
  }
  const totalCount = sorted.length + customPins.length + visitedPlacesList.length;

  if (!totalCount) {
    list.innerHTML = "";
    ct.textContent = "";
    empty.classList.remove("hide");
    if (activeTypeFilter === "saved") {
      empty.innerHTML = `
        <div class="empty-anim">
          <svg class="empty-pin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>
          <div class="empty-ping"></div>
        </div>
        <div class="empty-text">
          <span class="empty-title">Nothing saved yet</span>
          <span class="empty-sub">Tap the bookmark on any place to save it here</span>
        </div>`;
    } else if (q) {
      empty.innerHTML = `
        <div class="empty-anim">
          <svg class="empty-pin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <div class="empty-ping"></div>
        </div>
        <div class="empty-text">
          <span class="empty-title">No matches for &ldquo;${esc(placeSearchQuery.trim())}&rdquo;</span>
          <span class="empty-sub">Try a different search term</span>
        </div>`;
    } else {
      empty.innerHTML = `
        <div class="empty-anim">
          <svg class="empty-pin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7z"/><circle cx="12" cy="9" r="2.5"/></svg>
          <div class="empty-ping"></div>
        </div>
        <div class="empty-text">
          <span class="empty-title">${esc(getAppSettings().emptyPlacesText || "No places found")}</span>
          <span class="empty-sub">Try other filters · <button id="suggest-place-btn-empty" class="empty-suggest btn-inline">Add one</button></span>
        </div>`;
    }
    return;
  }

  empty.classList.add("hide");
  ct.textContent = `${totalCount} place${totalCount > 1 ? "s" : ""}`;

  // Entries are type-tagged ({place} or {city, pin}) so a group can mix real
  // places and saved pins under one city header — a saved pin has no .city
  // field of its own, so its city is derived from its reverse-geocoded
  // display name via the same extractCityFromAddress() real places use.
  _lastGroupedData = new Map();
  const sectionCityKey = (sectionKey, city) => `${sectionKey}${GROUP_KEY_SEPARATOR}${city}`;
  const groupHeaderHTML = (key, label, count, collapsed, extraClass = "") =>
    `<li class="pl-section-hdr pl-city-hdr${extraClass ? ` ${extraClass}` : ""}${collapsed ? " is-collapsed" : ""}" data-city-group="${escA(key)}"><button class="pl-city-toggle" type="button"><svg class="pl-city-arrow" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg><span class="pl-city-name">${esc(label)}</span></button><span class="pl-city-count">${count}</span></li>`;
  const groupBodyHTML = (key, innerHTML, collapsed, lazy = false, extraListClass = "") =>
    `<li class="pl-city-group-body${collapsed ? " shut" : ""}" data-city-group-body="${escA(key)}"${lazy ? ' data-lazy="1"' : ""}><div class="pl-city-group-inner"><ul class="pl-city-group-list${extraListClass ? ` ${extraListClass}` : ""}">${innerHTML}</ul></div></li>`;
  const buildSectionHTML = (key, title, count, innerHTML) => {
    if (!count) return "";
    const collapsed = collapsedCityGroups.has(key);
    return groupHeaderHTML(key, title, count, collapsed, "pl-saved-section-hdr")
      + groupBodyHTML(key, innerHTML, collapsed, false, "pl-city-group-list--section");
  };
  const buildGroupedPlacesHTML = (entries, sectionKey = "") => {
    const groups = new Map();
    entries.forEach((entry) => {
      const city = entry.place ? getPlaceCity(entry.place) : entry.city;
      if (!groups.has(city)) groups.set(city, []);
      groups.get(city).push(entry);
    });

    let animationIndex = 0;
    return [...groups.entries()].map(([city, group]) => {
      const key = sectionKey ? sectionCityKey(sectionKey, city) : city;
      const collapsed = collapsedCityGroups.has(key);
      _lastGroupedData.set(key, group);
      const cards = collapsed
        ? ""
        : group.map((entry) => entry.place
          ? _buildCard(entry.place, animationIndex++)
          : _buildPinCardHTML(entry.pin, animationIndex++)).join("");
      if (collapsed) animationIndex += group.length;
      return groupHeaderHTML(key, city, group.length, collapsed)
        + groupBodyHTML(key, cards, collapsed, collapsed);
    }).join("");
  };

  const placeEntries = sorted.map((place) => ({ place }));
  const pinEntries = customPins.map((pin) => ({
    city: String(extractCityFromAddress(pin.name) || "Other places").trim(),
    pin,
  }));
  const shouldGroupMainPlaces = activeTypeFilter === "saved" || activeSortField === "default";
  const flattenSavedSections = isPhone() && activeTypeFilter === "saved";
  const savedPlacesHTML = flattenSavedSections
    ? [...placeEntries, ...pinEntries].map((entry, i) => entry.place
      ? _buildCard(entry.place, i)
      : _buildPinCardHTML(entry.pin, i)).join("")
    : "";
  const regularHTML = shouldGroupMainPlaces
    ? flattenSavedSections
      ? savedPlacesHTML
      : buildGroupedPlacesHTML(
        [...placeEntries, ...pinEntries],
        activeTypeFilter === "saved" ? SAVED_BOOKMARKED_GROUP : "",
      )
    : sorted.map((p, i) => _buildCard(p, i)).join("");
  const pinHTML = shouldGroupMainPlaces
    ? ""
    : customPins.map((pin, pi) => _buildPinCardHTML(pin, sorted.length + pi)).join("");

  // Recently viewed section (skip on saved tab and when searching)
  let recentHtml = "";
  if (activeTypeFilter !== "saved" && !q && recentIds.length) {
    const recentPlaces = recentIds.map((id) => filtered.find((p) => p.id === id)).filter(Boolean);
    if (recentPlaces.length) {
      const recentCollapsed = collapsedCityGroups.has(RECENT_GROUP);
      const recentCards = recentPlaces.map((p, i) => _buildCard(p, i)).join("");
      const mainHdr = (regularHTML || pinHTML)
        ? `<li class="pl-section-hdr pl-section-hdr--main">All places</li>`
        : "";
      recentHtml = groupHeaderHTML(RECENT_GROUP, "Recently viewed", recentPlaces.length, recentCollapsed)
        + groupBodyHTML(RECENT_GROUP, recentCards, recentCollapsed)
        + mainHdr;
    }
  }

  // Phone saved sections stay flat; desktop retains its existing city grouping.
  const bookmarkedHTML = activeTypeFilter === "saved"
    ? buildSectionHTML(SAVED_BOOKMARKED_GROUP, "Bookmarks", sorted.length + customPins.length, regularHTML + pinHTML)
    : regularHTML + pinHTML;

  let visitedHTML = "";
  if (visitedPlacesList.length) {
    const visitedInnerHTML = isPhone()
      ? visitedPlacesList.map((place, i) => _buildCard(place, sorted.length + customPins.length + i)).join("")
      : buildGroupedPlacesHTML(visitedPlacesList.map((place) => ({ place })), SAVED_VISITED_GROUP);
    visitedHTML = buildSectionHTML(SAVED_VISITED_GROUP, "Visited", visitedPlacesList.length, visitedInnerHTML);
  }

  list.innerHTML = recentHtml + bookmarkedHTML + visitedHTML;

  // Render sponsored carousel at the top of the places list
  _renderSponsorCarousel(filtered);
}

// ── Events Button + Overlay ──────────────────────────────────────────────────
const _eventsPill = document.getElementById("events-pill");
const _eventsNavBtn = document.getElementById("events-nav-btn");
const _eventsOverlay = document.getElementById("events-overlay");
const _eventsCard = document.getElementById("events-card");
const _eventsList = document.getElementById("events-list");
const _evFilteredList = document.getElementById("ev-filtered-list");
const _evEmptyState = document.getElementById("ev-empty-state");
const _evMosqueFilter = document.getElementById("ev-mosque-filter");
const _evRefineRow = document.getElementById("ev-refine-row");
const _evSearchWrap = document.getElementById("ev-search-wrap");
const _evSearchInput = document.getElementById("ev-search-input");
const _evSearchIcnBtn = document.getElementById("ev-search-icn-btn");
const _evFilterWrap = document.getElementById("ev-filter-wrap");
const _evFilterToggle = document.getElementById("ev-filter-toggle");
const _evFilterCount = document.getElementById("ev-filter-count");
const _evFilterDropdown = document.getElementById("ev-filter-dropdown");
const _evLocationOptions = document.getElementById("ev-location-options");
const _evGroupCityOption = document.getElementById("ev-group-city-option");
const _evSortWrap = document.getElementById("ev-sort-wrap");
const _evSortToggle = document.getElementById("ev-sort-toggle");
const _evSortLabel = document.getElementById("ev-sort-label");
const _evSortDropdown = document.getElementById("ev-sort-dropdown");
const _evClearFilters = document.getElementById("events-clear-filters");

let _evActiveFilter = "all";
let _evNearbySort = false;
let _evSortField = "date";
let _evSortDir = "asc";
let _evSearchQuery = "";
let _evSearchDebounce = 0;
let _evGroupByCity = true;
const _evCollapsedCities = new Set();
const _EV_SORT_LABELS = { date: "Date", name: "Name", location: "Location" };
const EVENT_RECENT_KEY = "hf_recent_events";
const EVENT_SAVED_KEY = "hf_saved_events";
const EVENT_ATTENDED_KEY = "hf_attended_events";
const _readEventIdList = (key) => {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(value) ? value.map((id) => String(id)) : [];
  } catch (_) {
    return [];
  }
};
let _evRecentIds = _readEventIdList(EVENT_RECENT_KEY);
let _evSavedIds = new Set(_readEventIdList(EVENT_SAVED_KEY));
let _evAttendedIds = new Set(_readEventIdList(EVENT_ATTENDED_KEY));
const _eventDetailEl = document.getElementById("event-detail-sheet");
const _eventDetailToolbar = document.getElementById("event-detail-toolbar");
const _eventDetailTitle = document.getElementById("event-detail-title");
const _eventDetailBody = document.getElementById("event-detail-body");
const _eventDetailActions = document.getElementById("event-detail-actions");
const _eventDetailCloseBtn = document.getElementById("event-detail-close");
let _eventDetailFromEvents = false;
let _eventDetailEventOnly = false;

function _trackRecentlyViewedEvent(id) {
  const key = String(id);
  const nextIds = [key, ..._evRecentIds.filter((item) => item !== key)].slice(0, 5);
  const changed = nextIds.length !== _evRecentIds.length
    || nextIds.some((value, index) => value !== _evRecentIds[index]);
  _evRecentIds = nextIds;
  try { localStorage.setItem(EVENT_RECENT_KEY, JSON.stringify(_evRecentIds)); } catch (_) {}
  if (changed) {
    window.dispatchEvent(new CustomEvent(EVT.RECENTLY_VIEWED_CHANGED, {
      detail: { kind: "event", id: key },
    }));
  }
}

function _isEventSaved(id) {
  return _evSavedIds.has(String(id));
}

function _setEventSaved(id, saved) {
  const key = String(id);
  if (saved) _evSavedIds.add(key);
  else _evSavedIds.delete(key);
  try { localStorage.setItem(EVENT_SAVED_KEY, JSON.stringify([..._evSavedIds])); } catch (_) {}
}

function _isEventAttended(id) {
  return _evAttendedIds.has(String(id));
}

function _setEventAttended(id, attended) {
  const key = String(id);
  if (attended) _evAttendedIds.add(key);
  else _evAttendedIds.delete(key);
  try { localStorage.setItem(EVENT_ATTENDED_KEY, JSON.stringify([..._evAttendedIds])); } catch (_) {}
}

function _eventBookmarkSVG(saved) {
  return `<svg width="14" height="14" viewBox="0 0 24 24" fill="${saved ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`;
}

function _syncEventSaveControls(id) {
  const key = String(id);
  const saved = _isEventSaved(key);
  document.querySelectorAll(".ev-overlay-save-btn, .ev-detail-save-btn").forEach((button) => {
    if (String(button.dataset.evSaveId || button.dataset.eventSaveId) !== key) return;
    button.classList.toggle("active", saved);
    const label = saved ? "Remove from saved" : "Save event";
    button.setAttribute("aria-label", label);
    button.setAttribute("aria-pressed", String(saved));
    button.title = label;
    button.innerHTML = _eventBookmarkSVG(saved);
  });
}

function _toggleEventSaved(id) {
  const saved = !_isEventSaved(id);
  const event = eventsData.find((item) => String(item.id) === String(id));
  _setEventSaved(id, saved);
  track("event_saved", { event_id: String(id), saved });
  _syncEventSaveControls(id);
  _renderEventsList({ animate: false });
  showToast(saved ? "Event saved" : "Event removed from saved", saved ? "check" : "info", event?.title || "Event");
}

function _syncEventAttendanceControls(id) {
  const key = String(id);
  const attended = _isEventAttended(key);
  document.querySelectorAll(".ev-detail-attend-btn").forEach((button) => {
    if (String(button.dataset.eventAttendId) !== key) return;
    button.classList.toggle("active", attended);
    button.dataset.state = attended ? "yes" : "";
    const label = attended ? "Attended" : "Mark as attended";
    button.setAttribute("aria-label", label);
    button.title = label;
    button.setAttribute("aria-pressed", String(attended));
  });
}

function _toggleEventAttended(id) {
  const attended = !_isEventAttended(id);
  const event = eventsData.find((item) => String(item.id) === String(id));
  _setEventAttended(id, attended);
  track("event_attended", { event_id: String(id), attended });
  _syncEventAttendanceControls(id);
  _renderEventsList({ animate: false });
  showToast(attended ? "Event marked as attended" : "Attendance removed", attended ? "check" : "info", event?.title || "Event");
}

export function renderEventsPill() {
  // Events now has a permanent destination in the five-item navigation.
  // Keep the legacy top shortcut as a hidden event proxy so older integrations
  // can still dispatch its click without presenting duplicate navigation.
  _eventsPill.classList.add("hide");

  // Count upcoming events for badge
  const today = _todayMidnight();
  const upcomingCount = eventsData.filter((ev) => {
    if (eventHasEnded(ev)) return false;
    if (ev.recurring) return true;
    if (ev.date) return new Date(ev.date + "T00:00:00") >= today;
    return false;
  }).length;
  let badge = _eventsPill.querySelector(".pill-count");
  if (!badge) {
    badge = document.createElement("span");
    badge.className = "pill-count";
    _eventsPill.appendChild(badge);
  }
  badge.classList.toggle("hide", upcomingCount === 0);
  badge.textContent = upcomingCount;

  _populateEvMosqueFilter();
  _updateEventFilterButton();
  _updateEventSortButton();
  _updateEventClearButton();
  _renderEventsList();
}

function _updateEventClearButton() {
  const dirty = _evActiveFilter !== "all"
    || Boolean(_evMosqueFilter?.value)
    || _evNearbySort
    || _evSortField !== "date"
    || _evSortDir !== "asc"
    || Boolean(_evSearchQuery.trim())
    || !_evGroupByCity;
  _evClearFilters?.classList.toggle("hide", !dirty);
}

function _updateEventFilterButton() {
  if (!_evFilterToggle || !_evFilterDropdown) return;
  const hasLocation = Boolean(_evMosqueFilter?.value);
  const filterCount = hasLocation ? 1 : 0;
  _evFilterCount?.classList.toggle("hide", filterCount === 0);
  if (_evFilterCount) _evFilterCount.textContent = String(filterCount);
  _evFilterToggle.classList.toggle("has-active", filterCount > 0);
  _evFilterToggle.classList.toggle("open", !_evFilterDropdown.classList.contains("shut"));
  _evFilterToggle.setAttribute("aria-expanded", String(!_evFilterDropdown.classList.contains("shut")));
  _evFilterDropdown.querySelectorAll("[data-event-location]").forEach((button) => {
    const active = button.dataset.eventLocation === (_evMosqueFilter?.value || "");
    button.classList.toggle("active", active);
    button.setAttribute("aria-checked", String(active));
  });
  _evGroupCityOption?.classList.toggle("active", _evGroupByCity);
  _evGroupCityOption?.setAttribute("aria-pressed", String(_evGroupByCity));
  _updateEventClearButton();
}

function _closeEventFilterDropdown() {
  _evFilterDropdown?.classList.add("shut");
  _evFilterToggle?.classList.remove("open");
  _evFilterToggle?.setAttribute("aria-expanded", "false");
}

function _updateEventSortButton() {
  if (!_evSortLabel || !_evSortDropdown || !_evSortToggle) return;
  const isActive = _evSortField !== "date" || _evSortDir !== "asc";
  const arrow = _evSortDir === "asc" ? "↑" : "↓";
  _evSortLabel.textContent = isActive ? `${_EV_SORT_LABELS[_evSortField]} ${arrow}` : _EV_SORT_LABELS.date;
  _evSortToggle.classList.toggle("has-active", isActive);
  _evSortToggle.setAttribute("aria-expanded", String(!_evSortDropdown.classList.contains("shut")));
  _evSortDropdown.querySelectorAll("[data-sort-field]").forEach((button) =>
    button.classList.toggle("active", button.dataset.sortField === _evSortField),
  );
  _evSortDropdown.querySelectorAll("[data-sort-dir]").forEach((button) => {
    button.classList.toggle("active", button.dataset.sortDir === _evSortDir);
  });
  _updateEventClearButton();
}

function _closeEventSortDropdown() {
  _evSortDropdown?.classList.add("shut");
  _evSortToggle?.classList.remove("open");
  _evSortToggle?.setAttribute("aria-expanded", "false");
}

function _openEventSearch() {
  _evRefineRow?.classList.add("pl-searching");
  _evSearchWrap?.classList.add("open");
  setTimeout(() => _evSearchInput?.focus(), 60);
}

function _closeEventSearch() {
  _evRefineRow?.classList.remove("pl-searching");
  _evSearchWrap?.classList.remove("open");
  if (_evSearchQuery) {
    _evSearchQuery = "";
    _evSearchInput.value = "";
    _renderEventsList();
  }
  if (_evSearchInput) _evSearchInput.value = "";
  _updateEventClearButton();
}

/** Populate the location dropdown filter with directory places that have events. */
function _populateEvMosqueFilter() {
  if (!_evMosqueFilter) return;
  const placeIds = new Set(eventsData.map((ev) => ev.placeId).filter(Boolean));
  const places = placesData.filter((p) => placeIds.has(p.id)).sort((a, b) => a.name.localeCompare(b.name));
  _evMosqueFilter.innerHTML = `<option value="">All locations</option>` +
    places.map((p) => `<option value="${escA(p.id)}">${esc(p.name)}</option>`).join("");
  if (_evLocationOptions) {
    _evLocationOptions.innerHTML = `<button class="sort-opt active" type="button" role="menuitemradio" aria-checked="true" data-event-location="">All locations</button>` +
      places.map((p) => `<button class="sort-opt" type="button" role="menuitemradio" aria-checked="false" data-event-location="${escA(p.id)}">${esc(p.name)}</button>`).join("");
  }
}

/**
 * Filter events based on the active date filter and mosque filter.
 * @returns {Array<{ev: object, nextDate: Date|null, dist: number|null}>}
 */
function _filterEvents() {
  const today = _todayMidnight();
  const mosqueId = _evMosqueFilter ? _evMosqueFilter.value : "";
  const searchQuery = _evSearchQuery.trim().toLowerCase();
  const searchTerms = searchQuery ? getExpandedSearchTerms(searchQuery) : [];

  // Date range for this-week and this-month
  const endOfWeek = new Date(today);
  endOfWeek.setDate(endOfWeek.getDate() + (7 - endOfWeek.getDay()));
  const endOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0);

  // Get user location for proximity
  const loc = getCurrentLocationState();
  const hasLoc = loc.active && loc.lat != null && loc.lng != null;

  return eventsData.map((ev) => {
    const nd = _nextEventDate(ev);
    const place = placesData.find((p) => p.id === ev.placeId);
    const lat = ev.lat != null ? ev.lat : place?.lat;
    const lng = ev.lng != null ? ev.lng : place?.lng;
    const dist = hasLoc && lat != null && lng != null
      ? haversineDistance(loc.lat, loc.lng, lat, lng)
      : null;
    return { ev, nextDate: nd, dist, place };
  }).filter(({ ev, nextDate, place }) => {
    if (searchTerms.length && !_matchesSearchText([
      ev.title,
      ev.location,
      ev.locationName,
      ev.organizerName,
      ev.description,
      place?.name,
    ].filter(Boolean).join(" "), searchTerms)) return false;

    // Location filter (only applies to events anchored to an existing place)
    if (mosqueId && ev.placeId !== mosqueId) return false;

    const isPast = eventHasEnded(ev);
    if (_evActiveFilter === "saved") return _isEventSaved(ev.id) || _isEventAttended(ev.id);
    if (_evActiveFilter === "past") return Boolean(isPast);
    if (isPast) return false;

    // Date filter
    switch (_evActiveFilter) {
      case "today":
        if (!nextDate) return false;
        return nextDate.getTime() === today.getTime();
      case "this-week":
        if (!nextDate) return false;
        return nextDate >= today && nextDate <= endOfWeek;
      case "this-month":
        if (!nextDate) return false;
        return nextDate >= today && nextDate <= endOfMonth;
      case "upcoming":
        // Show all future events (recurring always pass)
        if (ev.recurring) return true;
        return nextDate != null;
      case "all":
        return true;
      default:
        return true;
    }
  }).sort((a, b) => {
    const direction = _evSortDir === "desc" ? -1 : 1;

    // If nearby sort active, sort by distance
    if (_evNearbySort && a.dist != null && b.dist != null) {
      return a.dist - b.dist;
    }

    if (_evSortField === "name") {
      return direction * String(a.ev.title || "").localeCompare(String(b.ev.title || ""));
    }
    if (_evSortField === "location") {
      const aLocation = a.place?.name || a.ev.locationName || a.ev.location || "";
      const bLocation = b.place?.name || b.ev.locationName || b.ev.location || "";
      return direction * String(aLocation).localeCompare(String(bLocation));
    }

    // Default: by next occurrence date
    if (a.nextDate && b.nextDate) return direction * (a.nextDate - b.nextDate);
    if (a.nextDate) return -1;
    if (b.nextDate) return 1;
    return 0;
  });
}

function _eventCityLabel({ ev, place }) {
  return String(place
    ? getPlaceCity(place)
    : ev.city || ev.cityName || extractCityFromAddress(ev.address || ev.location) || "Other places").trim();
}

function _buildEventsListCard({ ev, nextDate, dist, place, recent = false }) {
  const location = place?.name || ev.locationName || ev.location || ev.address || "Location to be announced";
  const dateStr = _formatEventDate(ev);
  const timeStr = ev.time ? ev.time + (ev.endTime ? ` - ${ev.endTime}` : "") : "";
  const dateLabel = nextDate
    ? nextDate.toLocaleDateString("en-GB", { weekday: "short", month: "short", day: "numeric" })
    : (dateStr || "Date to be announced");
  const distanceLabel = dist != null
    ? (dist < 1 ? Math.round(dist * 1000) + " m" : dist.toFixed(1) + " km")
    : "";
  const saved = _isEventSaved(ev.id);
  return `<div class="ev-overlay-card ev-place-card pl-card" role="button" tabindex="0" data-event-recent="${recent ? "true" : "false"}" data-event-city="${escA(_eventCityLabel({ ev, place }))}" data-place-id="${escA(ev.placeId || "")}" data-ev-url="${escA(ev.url || "")}" data-ev-id="${escA(ev.id)}">
    <span class="ev-card-icon" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg></span>
    <span class="ev-card-name"><span class="ev-card-title">${esc(ev.title || "Event")}</span></span>
    <span class="ev-card-location">${esc(location)}</span>
    <span class="ev-card-meta">
      <span class="ev-card-date">${esc(dateLabel)}</span>
      ${timeStr ? `<span class="ev-card-time">${esc(timeStr)}</span>` : ""}
      ${ev.recurring ? `<span class="ev-card-badge">${esc(formatRecurrence(ev.recurrence) || "Recurring")}</span>` : ""}
      ${ev.organizerName ? `<span class="ev-card-organizer">${esc(ev.organizerName)}</span>` : ""}
      ${distanceLabel ? `<span class="ev-card-distance pl-dist">${esc(distanceLabel)}</span>` : ""}
    </span>
    <span class="ev-card-acts">
      <button type="button" class="ev-overlay-save-btn${saved ? " active" : ""}" data-ev-save-id="${escA(ev.id)}" title="${saved ? "Remove from saved" : "Save event"}" aria-label="${saved ? "Remove from saved" : "Save event"}">${_eventBookmarkSVG(saved)}</button>
      ${ev.url ? `<a href="${escA(ev.url)}" target="_blank" rel="noopener noreferrer" class="ev-overlay-link-btn" title="Open event page" aria-label="Open event page"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></a>` : ""}
      <span class="ev-card-arrow" aria-hidden="true"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg></span>
    </span>
  </div>`;
}

function _buildEventShareUrl(ev) {
  return `${location.origin}${location.pathname}?event=${encodeURIComponent(ev.id)}`;
}

function _buildEventCityGroup(key, label, cards, extraClass = "") {
  const section = document.createElement("section");
  section.className = `ev-city-group${extraClass ? ` ${extraClass}` : ""}`;
  section.dataset.cityGroup = key;
  const header = document.createElement("div");
  header.className = "ev-city-hdr pl-city-hdr";
  header.dataset.cityGroup = key;
  if (_evCollapsedCities.has(key)) header.classList.add("is-collapsed");
  const toggle = document.createElement("button");
  toggle.className = "ev-city-toggle pl-city-toggle";
  toggle.type = "button";
  toggle.setAttribute("aria-expanded", String(!_evCollapsedCities.has(key)));
  const arrow = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  arrow.classList.add("ev-city-arrow", "pl-city-arrow");
  arrow.setAttribute("width", "12");
  arrow.setAttribute("height", "12");
  arrow.setAttribute("viewBox", "0 0 24 24");
  arrow.setAttribute("fill", "none");
  arrow.setAttribute("stroke", "currentColor");
  arrow.setAttribute("stroke-width", "2.5");
  arrow.setAttribute("stroke-linecap", "round");
  arrow.setAttribute("stroke-linejoin", "round");
  arrow.innerHTML = "<polyline points=\"6 9 12 15 18 9\" />";
  const name = document.createElement("span");
  name.className = "ev-city-name pl-city-name";
  name.textContent = label;
  const count = document.createElement("span");
  count.className = "ev-city-count pl-city-count";
  toggle.append(arrow, name);
  header.append(toggle, count);
  const body = document.createElement("div");
  body.className = "ev-city-group-body pl-city-group-body";
  body.dataset.cityGroupBody = key;
  if (_evCollapsedCities.has(key)) body.classList.add("shut");
  const inner = document.createElement("div");
  inner.className = "pl-city-group-inner";
  const list = document.createElement("ul");
  list.className = "ev-city-group-list pl-city-group-list";
  list.append(...cards);
  count.textContent = String(cards.length);
  inner.append(list);
  body.append(inner);
  section.append(header, body);
  return section;
}

function _buildEventSavedSection(key, label, items) {
  const holder = document.createElement("div");
  holder.innerHTML = items.map((item) => _buildEventsListCard(item)).join("");
  return _buildEventCityGroup(key, label, [...holder.children], "ev-saved-section");
}

function _eventSkeletonHTML(count = 4) {
  return Array.from({ length: count }, (_, index) =>
    `<div class="ev-overlay-card ev-overlay-card--skeleton" style="--i:${index}" aria-hidden="true"><span class="skel-bone"></span><span class="skel-bone"></span><span class="skel-bone"></span></div>`
  ).join("");
}

function _renderEventsList({ animate = !_eventsOverlay?.classList.contains("hide") } = {}) {
  if (!_evFilteredList) return;
  const filtered = _filterEvents();
  const phoneCount = document.getElementById("phone-events-count");
  if (phoneCount) {
    const countLabel = !eventsLoaded
      ? ""
      : filtered.length
        ? `${filtered.length} event${filtered.length === 1 ? "" : "s"}`
        : "No events";
    phoneCount.textContent = !eventsLoaded ? "" : isPhone() ? countLabel : `${countLabel} nearby`;
  }

  animateElementHeight(_eventsCard, () => {
  if (!eventsLoaded) {
    _evEmptyState.classList.add("hide");
    _evFilteredList.setAttribute("aria-busy", "true");
    if (!_evFilteredList.querySelector(".ev-overlay-card--skeleton")) {
      _evFilteredList.innerHTML = _eventSkeletonHTML();
    }
    return;
  }
  _evFilteredList.setAttribute("aria-busy", "false");
  if (!filtered.length) {
    _evFilteredList.innerHTML = "";
    _evEmptyState.classList.remove("hide");
    return;
  }
  _evEmptyState.classList.add("hide");

  if (_evActiveFilter === "saved") {
    const bookmarked = filtered.filter(({ ev }) => _isEventSaved(ev.id));
    const attended = filtered.filter(({ ev }) => _isEventAttended(ev.id));
    _evFilteredList.replaceChildren(
      ...(bookmarked.length ? [_buildEventSavedSection("__saved_bookmarked_events__", "Bookmarks", bookmarked)] : []),
      ...(attended.length ? [_buildEventSavedSection("__saved_attended_events__", "Attended", attended)] : []),
    );
    return;
  }

  const recentEvents = _evActiveFilter === "all" && !_evSearchQuery.trim() && !_evMosqueFilter?.value
    ? _evRecentIds.map((id) => filtered.find((item) => String(item.ev.id) === id)).filter(Boolean)
    : [];
  const eventCardsHTML = filtered.map((item) => _buildEventsListCard(item)).join("");
  const recentCardsHTML = recentEvents
    .map((item) => _buildEventsListCard({ ...item, recent: true }))
    .join("");
  /*
  const legacyEventCardsHTML = filtered.map(({ ev, nextDate, dist, place }) => {
    const placeName = place ? esc(place.name) : (ev.locationName ? esc(ev.locationName) : "");
    const organizerLine = ev.organizerName ? `<span class="ev-overlay-organizer">Organized by ${esc(ev.organizerName)}</span>` : "";
    const dateStr = _formatEventDate(ev);
    const timeStr = ev.time ? ev.time + (ev.endTime ? `–${ev.endTime}` : "") : "";
    const recurBadge = ev.recurring
      ? `<span class="ev-recur-badge">${esc(formatRecurrence(ev.recurrence) || "Recurring")}</span>`
      : "";
    const nextDateBadge = nextDate
      ? (isPhone()
        ? `<span class="ev-date-badge" aria-label="${escA(nextDate.toLocaleDateString("en-GB", { weekday: "short", month: "short", day: "numeric" }))}"><small>${esc(nextDate.toLocaleDateString("en-GB", { month: "short" }))}</small><strong>${esc(nextDate.toLocaleDateString("en-GB", { day: "numeric" }))}</strong></span>`
        : `<span class="ev-date-badge">${esc(nextDate.toLocaleDateString("en-GB", { weekday: "short", month: "short", day: "numeric" }))}</span>`)
      : (dateStr && !ev.recurring ? `<span class="ev-date-badge">${esc(dateStr)}</span>` : "");
    const distBadge = dist != null
      ? `<span class="ev-dist-badge">${dist < 1 ? Math.round(dist * 1000) + " m" : dist.toFixed(1) + " km"}</span>`
      : "";
    return `<div class="ev-overlay-card" role="button" tabindex="0" data-event-city="${escA(_eventCityLabel({ ev, place }))}" data-place-id="${escA(ev.placeId || "")}" data-ev-url="${escA(ev.url || "")}" data-ev-id="${escA(ev.id)}">
      <div class="ev-overlay-top">
        <div class="ev-overlay-info">
          <span class="ev-overlay-title">${esc(ev.title)}</span>
          ${placeName ? `<span class="ev-overlay-mosque">${placeName}</span>` : ""}
          ${organizerLine}
        </div>
        <div class="ev-overlay-actions">
          <button type="button" class="ev-overlay-edit-btn" data-ev-id="${escA(ev.id)}" title="Edit event" aria-label="Edit event"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>
          ${ev.url ? `<a href="${escA(ev.url)}" target="_blank" rel="noopener noreferrer" class="ev-overlay-link-btn" title="Open event page" aria-label="Open event page"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg></a>` : ""}
        </div>
      </div>
      <div class="ev-overlay-meta">
        ${recurBadge}${nextDateBadge}${timeStr ? `<span class="ev-time-badge">${esc(timeStr)}</span>` : ""}${distBadge}
      </div>
      ${ev.description ? `<p class="ev-overlay-desc">${esc(ev.description)}</p>` : ""}
    </div>`;
  }).join(""); */
  _evFilteredList.innerHTML = recentCardsHTML + eventCardsHTML;
  if (_evGroupByCity) {
    const recentCards = [..._evFilteredList.querySelectorAll('.ev-overlay-card[data-event-recent="true"]')];
    const groups = new Map();
    _evFilteredList.querySelectorAll('.ev-overlay-card[data-event-recent="false"]').forEach((card) => {
      const city = card.dataset.eventCity || "Other places";
      const key = city.toLocaleLowerCase();
      let group = groups.get(key);
      if (!group) {
        group = { cards: [], city };
        groups.set(key, group);
      }
      group.cards.push(card);
    });
    const sections = [];
    if (recentCards.length) {
      sections.push(_buildEventCityGroup("__recent_events__", "Recently viewed", recentCards, "ev-recent-group"));
      if (groups.size) {
        const divider = document.createElement("div");
        divider.className = "ev-section-hdr ev-section-hdr--main";
        divider.textContent = "All events";
        sections.push(divider);
      }
    }
    sections.push(...[...groups.entries()].map(([key, group]) => _buildEventCityGroup(key, group.city, group.cards)));
    _evFilteredList.replaceChildren(...sections);
  }
  }, { skip: !animate || _eventsOverlay?.classList.contains("hide") });
}

function _recentEventsForRenderedList() {
  if (_evActiveFilter !== "all" || _evSearchQuery.trim() || _evMosqueFilter?.value) return [];
  const filtered = _filterEvents();
  return _evRecentIds
    .map((id) => filtered.find((item) => String(item.ev.id) === id))
    .filter(Boolean);
}

function _eventCardElements(items) {
  const cards = document.createElement("template");
  cards.innerHTML = items
    .map((item) => _buildEventsListCard({ ...item, recent: true }))
    .join("");
  return [...cards.content.children];
}

function _refreshRecentlyViewedEventsSection() {
  if (!_evFilteredList) return;

  const recentEvents = _recentEventsForRenderedList();
  if (_evGroupByCity) {
    const recentGroup = [..._evFilteredList.children]
      .find((child) => child.dataset.cityGroup === "__recent_events__");

    if (!recentEvents.length) {
      recentGroup?.remove();
      _evFilteredList.querySelector(":scope > .ev-section-hdr--main")?.remove();
      return;
    }

    const cards = _eventCardElements(recentEvents);
    if (recentGroup) {
      const recentList = recentGroup.querySelector(":scope > .ev-city-group-body .ev-city-group-list");
      if (recentList) recentList.replaceChildren(...cards);
      recentGroup.querySelector(".ev-city-count").textContent = String(cards.length);
      return;
    }

    const section = _buildEventCityGroup("__recent_events__", "Recently viewed", cards, "ev-recent-group");
    const firstAllGroup = [..._evFilteredList.children]
      .find((child) => child.classList.contains("ev-city-group"));
    const fragment = document.createDocumentFragment();
    fragment.append(section);
    if (firstAllGroup) {
      const divider = document.createElement("div");
      divider.className = "ev-section-hdr ev-section-hdr--main";
      divider.textContent = "All events";
      fragment.append(divider);
    }
    _evFilteredList.insertBefore(fragment, firstAllGroup || null);
    return;
  }

  const currentRecentCards = [..._evFilteredList.children]
    .filter((child) => child.dataset.eventRecent === "true");
  currentRecentCards.forEach((card) => card.remove());
  if (!recentEvents.length) return;

  const cards = _eventCardElements(recentEvents);
  const firstAllCard = [..._evFilteredList.children]
    .find((child) => child.dataset.eventRecent !== "true");
  cards.forEach((card) => _evFilteredList.insertBefore(card, firstAllCard || null));
}

// ── Filter bar event handlers ────────────────────────────────────────────────
document.getElementById("ev-filter-bar")?.addEventListener("click", (e) => {
  const chip = e.target.closest(".ev-filter-chip");
  if (!chip) return;
  const filter = chip.dataset.filter;

  if (filter === "nearby") {
    // Toggle proximity sort
    _evNearbySort = !_evNearbySort;
    chip.classList.toggle("active", _evNearbySort);
    if (_evNearbySort) {
      const loc = getCurrentLocationState();
      if (!loc.active || loc.lat == null) {
        requestLocation();
        showToast("Getting your location…", "info");
      }
    }
  } else {
    // Date filter chips — mutual exclusion
    document.querySelectorAll("#ev-filter-bar .ev-filter-chip:not(.ev-filter-proximity)").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    _evActiveFilter = filter;
  }
  _updateEventClearButton();
  _renderEventsList();
});

_evClearFilters?.addEventListener("click", () => {
  _evActiveFilter = "all";
  _evNearbySort = false;
  _evSortField = "date";
  _evSortDir = "asc";
  _evSearchQuery = "";
  _evGroupByCity = true;
  _evCollapsedCities.clear();
  if (_evMosqueFilter) _evMosqueFilter.value = "";
  if (_evSearchInput) _evSearchInput.value = "";
  _evRefineRow?.classList.remove("pl-searching");
  _evSearchWrap?.classList.remove("open");
  _closeEventFilterDropdown();
  _closeEventSortDropdown();
  document.querySelectorAll("#ev-filter-bar .ev-filter-chip").forEach((chip) => {
    chip.classList.toggle("active", chip.dataset.filter === "all");
  });
  _updateEventFilterButton();
  _updateEventSortButton();
  _updateEventClearButton();
  _eventsList.scrollTop = 0;
  _renderEventsList();
});

_evMosqueFilter?.addEventListener("change", () => {
  _updateEventFilterButton();
  _renderEventsList();
});

_evFilterToggle?.addEventListener("click", (event) => {
  event.stopPropagation();
  if (_evSearchWrap?.classList.contains("open")) _closeEventSearch();
  _closeEventSortDropdown();
  const isOpen = !_evFilterDropdown.classList.contains("shut");
  _evFilterDropdown.classList.toggle("shut", isOpen);
  _updateEventFilterButton();
});

_evFilterDropdown?.addEventListener("click", (event) => {
  event.stopPropagation();
  const locationOption = event.target.closest("[data-event-location]");
  if (locationOption) {
    _evMosqueFilter.value = locationOption.dataset.eventLocation || "";
    _updateEventFilterButton();
    _closeEventFilterDropdown();
    _renderEventsList();
    return;
  }
  const groupOption = event.target.closest("[data-group-by-city]");
  if (groupOption) {
    _evGroupByCity = !_evGroupByCity;
    _updateEventFilterButton();
    _closeEventFilterDropdown();
    _renderEventsList();
  }
});

_evSearchIcnBtn?.addEventListener("click", (event) => {
  event.stopPropagation();
  if (_evSearchWrap?.classList.contains("open")) {
    _closeEventSearch();
    _evSearchInput?.blur();
  } else {
    _closeEventSortDropdown();
    _openEventSearch();
  }
});

_evSearchInput?.addEventListener("input", () => {
  clearTimeout(_evSearchDebounce);
  _evSearchQuery = _evSearchInput.value;
  _updateEventClearButton();
  _evSearchDebounce = setTimeout(() => _renderEventsList(), 120);
});

_evSearchInput?.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    _closeEventSearch();
    _evSearchInput.blur();
  }
});

_evSortToggle?.addEventListener("click", (event) => {
  event.stopPropagation();
  if (_evSearchWrap?.classList.contains("open")) _closeEventSearch();
  const isOpen = !_evSortDropdown.classList.contains("shut");
  _evSortDropdown.classList.toggle("shut", isOpen);
  _evSortToggle.classList.toggle("open", !isOpen);
  _updateEventSortButton();
});

_evSortDropdown?.addEventListener("click", (event) => {
  const option = event.target.closest(".sort-opt");
  if (!option) return;
  if (option.dataset.sortField) _evSortField = option.dataset.sortField;
  if (option.dataset.sortDir) _evSortDir = option.dataset.sortDir;
  _updateEventSortButton();
  _renderEventsList();
  _closeEventSortDropdown();
});

document.addEventListener("click", (event) => {
  if (!_evSearchWrap?.contains(event.target)) _closeEventSearch();
  if (!_evFilterWrap?.contains(event.target)) _closeEventFilterDropdown();
  if (!_evSortWrap?.contains(event.target)) _closeEventSortDropdown();
});

function _openEventsNavigation() {
  if (isPhone()) navigatePhonePage("events");
  _renderEventsList({ animate: false });
  _eventsOverlay.classList.remove("hide");
}

function _closeEventsNavigation({ leavePhonePage = false } = {}) {
  if (isPhone()) {
    if (!leavePhonePage && getPhonePage() === "events") goBackPhonePage();
    if (leavePhonePage) return;
  }
  _eventsOverlay.classList.add("hide");
  if (_eventsNavBtn?.classList.contains("active-tab")) setActiveTab(null);
}

function _eventPlaceAndCoords(ev) {
  const place = placesData.find((item) => String(item.id) === String(ev.placeId));
  const latValue = ev.lat ?? place?.lat;
  const lngValue = ev.lng ?? place?.lng;
  const lat = latValue == null ? null : Number(latValue);
  const lng = lngValue == null ? null : Number(lngValue);
  return { place, lat: Number.isFinite(lat) ? lat : null, lng: Number.isFinite(lng) ? lng : null };
}

function _markMapFocusArrival() {
  document.querySelectorAll(".mk-focus-arrive").forEach((element) => element.classList.remove("mk-focus-arrive"));
  const marker = document.querySelector(".place-mk-wrap.mk-selected, .event-mk-wrap.event-mk-selected");
  if (!marker) return;
  marker.classList.add("mk-focus-arrive");
  window.setTimeout(() => marker.classList.remove("mk-focus-arrive"), 360);
}

function _focusPhoneMap(event) {
  if (!isPhone()) return;
  const lat = Number(event.detail?.lat);
  const lng = Number(event.detail?.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  const placeId = event.detail?.placeId || null;
  const eventId = event.detail?.eventId || null;
  const token = ++_mapFocusToken;
  _placeSheetFromListScrollTop = null;
  closePlaceSheet();
  closeEventDetail();
  _mapFocusPlaceId = placeId;
  _mapFocusEventId = eventId;
  navigatePhonePage("map");
  const reducedMotion = isReduceMotionActive();
  window.setTimeout(() => {
    if (token !== _mapFocusToken) return;
    map.resize();
    focusMapPoint([lng, lat], { method: "jumpTo", zoom: reducedMotion ? 16 : 12.6 });
    if (reducedMotion) {
      _setActiveMarker(_mapFocusPlaceId);
      _setActiveEventMarker(_mapFocusEventId);
      return;
    }
    window.setTimeout(() => {
      if (token !== _mapFocusToken) return;
      focusMapPoint([lng, lat], { method: "flyTo", zoom: 16, duration: 760, curve: 1.35, essential: true });
      map.once("moveend", () => {
        if (token !== _mapFocusToken) return;
        _setActiveMarker(_mapFocusPlaceId);
        _setActiveEventMarker(_mapFocusEventId);
        _markMapFocusArrival();
      });
    }, 430);
  }, 60);
}

window.addEventListener(EVT.PHONE_MAP_FOCUS, _focusPhoneMap);

function closeEventDetail() {
  if (!_eventDetailEl || _eventDetailEl.classList.contains("shut")) return;
  _clearDetailLocationMap("event");
  const returnToEvents = _eventDetailFromEvents;
  const eventOnly = _eventDetailEventOnly;
  _eventDetailFromEvents = false;
  _eventDetailEventOnly = false;
  _activeEventDetailId = null;
  _activeEventPlaceId = null;
  clearPhoneWindowState();
  _eventDetailEl._hideTimeout && clearTimeout(_eventDetailEl._hideTimeout);
  _eventDetailEl._hideTimeout = null;
  _eventDetailSnap.close();
  placeSheetScrim.classList.add("hide");
  _setActiveMarker(_mapFocusPlaceId);
  _setActiveEventMarker(_mapFocusEventId);
  if (eventOnly) addEventOnlyMarkers();
  _eventDetailEl._hideTimeout = setTimeout(() => {
    _eventDetailEl.hidden = true;
    _eventDetailSnap.cleanup();
    _eventDetailEl._hideTimeout = null;
  }, 400);
  if (returnToEvents) {
    if (isPhone()) {
      _renderEventsList({ animate: false });
    } else {
      _openEventsNavigation();
    }
  }
}

export function openEventDetail(ev, { fromEventsPage = false } = {}) {
  if (!ev || !_eventDetailEl) return;
  _clearDetailLocationMap("event");
  _trackRecentlyViewedEvent(ev.id);
  const { place, lat, lng } = _eventPlaceAndCoords(ev);
  const location = place?.name || ev.locationName || ev.location || "";
  const directionsName = location || ev.address || ev.title || "Event";
  const date = _nextEventDate(ev);
  const dateLabel = date
    ? date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })
    : (_formatEventDate(ev) || "Date to be announced");
  const timeLabel = ev.time ? `${ev.time}${ev.endTime ? ` - ${ev.endTime}` : ""}` : "Time to be announced";
  const saved = _isEventSaved(ev.id);
  const attended = _isEventAttended(ev.id);
  const canMarkAttended = eventHasOccurred(ev);
  _eventDetailFromEvents = fromEventsPage;
  _eventDetailEventOnly = !place && lat !== null && lng !== null;
  _activeEventDetailId = String(ev.id);
  _activeEventPlaceId = place?.id ?? null;
  _eventDetailCloseBtn?.classList.add("event-detail-close--back");
  _eventDetailCloseBtn?.setAttribute("aria-label", fromEventsPage ? "Back to events" : "Back to map");
  if (_eventDetailCloseBtn) _eventDetailCloseBtn.innerHTML = _BACK_ICON_SVG;
  if (place) {
    _setActiveEventMarker(null);
    _setActiveMarker(place.id);
  } else {
    _setActiveMarker(null);
    if (_eventDetailEventOnly) {
      addEventOnlyMarkers(ev.id);
      _setActiveEventMarker(ev.id);
    }
  }
  if (isPhone()) {
    pushPhoneWindowState("event-detail");
  } else {
    _eventsOverlay.classList.add("hide");
  }
  _eventDetailTitle.textContent = ev.title || "Event";
  const eventVenue = location
    ? `<strong>${esc(location)}</strong>`
    : "";
  const eventAddress = ev.address ? `<span>${esc(ev.address)}</span>` : "";
  const eventLocation = eventVenue || eventAddress
    ? `<div class="pp-addr ev-detail-venue">${eventVenue}${eventAddress}</div>`
    : "";
  const eventContacts = _buildDetailContactPills({
    phone: ev.phone || place?.phone,
    website: ev.website || place?.website,
    mapsUrl: ev.mapsUrl || place?.mapsUrl,
    eventUrl: ev.url,
  });
  _eventDetailBody.innerHTML = `<div class="pp">
    <div class="pp-inner ev-detail-inner">
      <button type="button" class="detail-banner detail-banner--loading" disabled aria-busy="true" aria-label="Loading event photo"></button>
      <div class="detail-content">
        <div class="pp-title-row ev-detail-title-row"></div>
        ${eventLocation}
        <div class="pp-events ev-detail-schedule">
          <div class="ev-detail-schedule-grid">
            <div class="ev-detail-schedule-item"><span class="ev-detail-label">Date</span><strong class="ev-detail-value">${esc(dateLabel)}</strong></div>
            <div class="ev-detail-schedule-item"><span class="ev-detail-label">Time</span><strong class="ev-detail-value">${esc(timeLabel)}</strong></div>
            ${ev.recurring ? `<div class="ev-detail-schedule-item ev-detail-schedule-item--full"><span class="ev-detail-label">Repeats</span><strong class="ev-detail-value">${esc(formatRecurrence(ev.recurrence) || "Recurring")}</strong></div>` : ""}
          </div>
        </div>
        ${ev.organizerName ? `<div class="ev-detail-section"><span class="ev-detail-label">Organized by</span><strong class="ev-detail-location">${esc(ev.organizerName)}</strong></div>` : ""}
        ${ev.description ? `<div class="ev-detail-section"><span class="ev-detail-label">About</span><p class="ev-detail-description">${esc(ev.description)}</p></div>` : ""}
      </div>
    </div>
  </div>`;
  if (isPhone()) _eventDetailBody.scrollTop = 0;
  _loadDetailBanner(_eventDetailBody.querySelector(".detail-banner"), place, "Events");
  if (eventContacts) _eventDetailBody.querySelector(".ev-detail-schedule")?.before(eventContacts);
  const locationPreview = isPhone()
    ? _createDetailLocationSection(location || ev.title || "this event", lat, lng, { placeId: place?.id || "", eventId: place ? "" : ev.id })
    : null;
  if (locationPreview) _eventDetailBody.querySelector(".ev-detail-schedule")?.after(locationPreview.section);
  const titleRow = _eventDetailBody.querySelector(".ev-detail-title-row");
  const titleActions = document.createElement("div");
  titleActions.className = "pp-title-actions";
  titleRow.append(_eventDetailTitle, titleActions);
  const syncTitleActionAlignment = () => {
    const lineHeight = parseFloat(getComputedStyle(_eventDetailTitle).lineHeight) || 0;
    titleRow.classList.toggle("pp-title-row--wrapped", _eventDetailTitle.getBoundingClientRect().height > lineHeight + 1);
  };
  _eventDetailToolbar.innerHTML = `<div class="pp-hdr ev-detail-hdr">
    <span class="pp-icon ev-detail-icon" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span>
    <span class="pp-badge ev-detail-type">Event</span>
    ${ev.recurring ? `<span class="ev-detail-recurring-icon" role="img" aria-label="Recurring event" title="Recurring event"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg></span>` : ""}
  </div><div class="pp-icon-row">
    ${canMarkAttended ? `<button type="button" class="pp-visit-chip pp-icon-action ev-detail-attend-btn${attended ? " active" : ""}" data-state="${attended ? "yes" : ""}" data-event-attend-id="${escA(ev.id)}" title="${attended ? "Attended" : "Mark as attended"}" aria-label="${attended ? "Attended" : "Mark as attended"}" aria-pressed="${attended}"><svg class="pp-visit-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg></button>` : ""}
    <button type="button" class="pp-fav-btn ev-detail-save-btn${saved ? " active" : ""}" data-event-save-id="${escA(ev.id)}" title="${saved ? "Remove from saved" : "Save event"}" aria-label="${saved ? "Remove from saved" : "Save event"}" aria-pressed="${saved}">${_eventBookmarkSVG(saved)}</button>
  </div>`;
  _eventDetailToolbar.querySelector(".ev-detail-save-btn")?.addEventListener("click", (event) => {
    event.stopPropagation();
    _toggleEventSaved(ev.id);
  });
  _eventDetailToolbar.querySelector(".ev-detail-attend-btn")?.addEventListener("click", (event) => {
    event.stopPropagation();
    _toggleEventAttended(ev.id);
  });

  // Match the place window: the timeline control only appears for an event
  // whose current occurrence is inside the one-hour verification window.
  const iconRow = titleActions;
  let eventTimelineBtn = null;
  let eventTimelineCheckInFlight = false;
  const mountEventTimelineAction = () => {
    if (eventTimelineBtn || !iconRow?.isConnected || lat === null || lng === null) return;
    eventTimelineBtn = document.createElement("button");
    eventTimelineBtn.type = "button";
    eventTimelineBtn.className = "pp-timeline-btn pp-timeline-pill ev-detail-timeline-btn";
    eventTimelineBtn.setAttribute("aria-label", "Add to timeline");
    eventTimelineBtn.title = "Add to timeline";
    iconRow.prepend(eventTimelineBtn);
    const renderEventTimelineState = (state) => {
      const labels = { pending: "Checking location…", success: "Added", added: "Added to timeline", idle: "Add to timeline" };
      const label = labels[state] || labels.idle;
      eventTimelineBtn.setAttribute("aria-label", label);
      eventTimelineBtn.title = label;
      eventTimelineBtn.textContent = label;
      eventTimelineBtn.disabled = state === "pending";
      eventTimelineBtn.dataset.state = state;
    };
    const runEventTimelineCheck = async () => {
      if (eventTimelineCheckInFlight || !eventTimelineBtn?.isConnected) return;
      eventTimelineCheckInFlight = true;
      renderEventTimelineState("pending");
      try {
        const result = await addVerifiedEventVisit({ ...ev, lat, lng }, { allowLocationRequest: false });
        if (result.success) {
          renderEventTimelineState("added");
          showToast("Added to your timeline", "check", ev.title || "Event");
        } else if (result.status === "already-added") {
          renderEventTimelineState("added");
          showToast("Already added to timeline", "info", "This occurrence is already recorded");
        } else if (result.status === "signed-out") {
          renderEventTimelineState("idle");
          showToast("Sign in to add events", "info", "Open Menu to continue");
          closeEventDetail();
          requestAnimationFrame(() => import("./menu.js").then(({ openMenuSheet }) => openMenuSheet()).catch(() => {}));
        } else if (result.status === "too-far") {
          const distance = result.distanceMetres >= METRES_PER_KILOMETRE
            ? `${(result.distanceMetres / METRES_PER_KILOMETRE).toFixed(1)} km`
            : `${Math.round(result.distanceMetres)} m`;
          eventTimelineBtn?.remove();
          eventTimelineBtn = null;
          showToast(`You’re about ${distance} away`, "info", "Move closer and try again");
        } else if (result.status === "location-denied" || result.status === "location-off") {
          renderEventTimelineState("idle");
          showActionToast("Location is off", "loc", "Tap to turn on GPS", () => showCurrentLocation({ onFirstFix: () => { void runEventTimelineCheck(); } }));
        } else if (result.status === "outside-window") {
          eventTimelineBtn?.remove();
          eventTimelineBtn = null;
        } else {
          renderEventTimelineState("idle");
          showToast("Couldn’t add this event", "error", "Please try again");
        }
      } finally {
        eventTimelineCheckInFlight = false;
      }
    };
    eventTimelineBtn.addEventListener("click", (event) => { event.stopPropagation(); void runEventTimelineCheck(); });
    renderEventTimelineState("idle");
  };
  void peekEventTimelineEligibility({ ...ev, lat, lng }).then((result) => {
    if (result.status !== "outside-window" && result.status !== "too-far") mountEventTimelineAction();
  }).catch(() => mountEventTimelineAction());
  _eventDetailActions.innerHTML = "";
  _eventDetailActions.hidden = false;
  const edit = document.createElement("button");
  edit.className = "pp-edit-btn ev-detail-edit";
  edit.type = "button";
  edit.title = "Edit event";
  edit.setAttribute("aria-label", "Edit event");
  edit.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>`;
  edit.addEventListener("click", (event) => {
    event.stopPropagation();
    openEventOverlay(null, ev);
  });
  if (lat !== null && lng !== null) {
    const directions = document.createElement("button");
    directions.className = "pp-dir-btn ev-detail-directions";
    directions.type = "button";
    directions.setAttribute("aria-label", "Directions");
    directions.title = "Directions";
    directions.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4l6 6-6 6"/><path d="M4 20v-6a4 4 0 0 1 4-4h12"/></svg>`;
    directions.addEventListener("click", () => {
      resetDirectionsForNewRequest();
      dir.dest = { lat, lng, name: directionsName };
      document.getElementById("dir-to").value = directionsName;
      placeDestMarker(lng, lat);
      updateGoButton();
      _eventDetailFromEvents = false;
      closeEventDetail();
      openDirPanel();
    });
    _eventDetailActions.appendChild(directions);
  }
  const share = document.createElement("button");
  share.className = "pp-share-btn ev-detail-share";
  share.type = "button";
  share.title = "Share this event";
  share.setAttribute("aria-label", "Share this event");
  share.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>`;
  share.addEventListener("click", (event) => {
    event.stopPropagation();
    track("event_shared", { event_id: String(ev.id) });
    shareUrl(_buildEventShareUrl(ev), ev.title || "Event", `${ev.title || "Event"} – Manarah`);
  });
  _eventDetailActions.append(share, edit);
  _eventDetailEl.hidden = false;
  _eventDetailEl.classList.remove("shut");
  placeSheetScrim.classList.remove("hide");
  _eventDetailSnap.open();
  _mountDetailLocationMap("event", locationPreview);
  requestAnimationFrame(syncTitleActionAlignment);
}

const _eventDetailSnap = initSheetDrag(_eventDetailEl, closeEventDetail, { fixedFullScreen: true });
_eventDetailCloseBtn?.addEventListener("click", closeEventDetail);

let _recentPlacesRefreshFrame = 0;
let _recentEventsRefreshFrame = 0;

function _scheduleRecentlyViewedPlacesRefresh() {
  if (_recentPlacesRefreshFrame) return;
  _recentPlacesRefreshFrame = window.requestAnimationFrame(() => {
    _recentPlacesRefreshFrame = 0;
    _refreshRecentlyViewedPlacesSection();
  });
}

function _scheduleRecentlyViewedEventsRefresh() {
  if (_recentEventsRefreshFrame) return;
  _recentEventsRefreshFrame = window.requestAnimationFrame(() => {
    _recentEventsRefreshFrame = 0;
    _refreshRecentlyViewedEventsSection();
  });
}

window.addEventListener(EVT.RECENTLY_VIEWED_CHANGED, (event) => {
  if (event.detail?.kind === "place") _scheduleRecentlyViewedPlacesRefresh();
  if (event.detail?.kind === "event") _scheduleRecentlyViewedEventsRefresh();
});

_eventsPill.addEventListener("click", _openEventsNavigation);
_eventsNavBtn?.addEventListener("click", () => {
  _openEventsNavigation();
});

function _openEventsOverlayToEvent(evId) {
  const ev = eventsData.find((item) => String(item.id) === String(evId));
  if (ev) openEventDetail(ev);
}

document.getElementById("events-close").addEventListener("click", () => {
  _closeEventsNavigation();
});

document.getElementById("events-add-btn").addEventListener("click", () => {
  _closeEventsNavigation({ leavePhonePage: isPhone() });
  openEventOverlay();
});

_eventsOverlay.addEventListener("click", (e) => {
  if (e.target === _eventsOverlay) _closeEventsNavigation();
});

_eventsList.addEventListener("click", (e) => {
  const cityToggle = e.target.closest(".ev-city-toggle");
  if (cityToggle) {
    e.stopPropagation();
    const group = cityToggle.closest(".ev-city-group");
    const city = group?.dataset.cityGroup;
    const body = city ? _evFilteredList.querySelector(`[data-city-group-body="${CSS.escape(city)}"]`) : null;
    if (!city || !body) return;
    const collapsed = _evCollapsedCities.has(city);
    const scrollTop = _eventsList.scrollTop;
    if (collapsed) {
      _evCollapsedCities.delete(city);
      group.querySelector(".ev-city-hdr")?.classList.remove("is-collapsed");
      body.classList.remove("shut");
      cityToggle.setAttribute("aria-expanded", "true");
    } else {
      _evCollapsedCities.add(city);
      group.querySelector(".ev-city-hdr")?.classList.add("is-collapsed");
      body.classList.add("shut");
      cityToggle.setAttribute("aria-expanded", "false");
    }
    _eventsList.scrollTop = scrollTop;
    requestAnimationFrame(() => { _eventsList.scrollTop = scrollTop; });
    return;
  }
  const saveBtn = e.target.closest(".ev-overlay-save-btn");
  if (saveBtn) {
    e.stopPropagation();
    _toggleEventSaved(saveBtn.dataset.evSaveId);
    return;
  }
  // Let link button clicks through to the <a> handler
  if (e.target.closest(".ev-overlay-link-btn")) return;
  const card = e.target.closest(".ev-overlay-card");
  if (!card) return;
  const ev = eventsData.find((item) => String(item.id) === String(card.dataset.evId));
  if (ev) openEventDetail(ev, { fromEventsPage: true });
});

// ── Promos Button + Overlay ──────────────────────────────────────────────────
const _promosPill = document.getElementById("promos-pill");
const _promosOverlay = document.getElementById("promos-overlay");
const _promosList = document.getElementById("promos-list");

void appSettingsReady.then(() => {
  document.body.classList.toggle("promos-disabled", !getAppSettings().promosEnabled);
  renderEventsPill();
  if (!placesLoaded) return;
  renderPromosPill();
  renderPlacesList();
});

function _getPromoItems() {
  return placesData.flatMap((place) => activePromos(place).map((promo) => ({ place, promo })));
}

export function renderPromosPill() {
  const promos = _getPromoItems();
  if (!promos.length) {
    _promosPill.classList.add("hide");
    _promosOverlay.classList.add("hide");
    _promosList.replaceChildren();
    return;
  }
  _promosPill.classList.remove("hide");
  _promosList.innerHTML = promos.map(({ place, promo }) => {
    const visual = _placeVisual(place);
    const cssColor = visual.color;
    const codeHTML = promo.code ? `<span class="promo-code">${esc(promo.code)}</span>` : "";
    const descHTML = promo.description ? `<span class="promo-text">${esc(promo.description)}</span>` : "";
    return `<button class="promo-item" data-promo-code="${escA(promo.code)}" data-promo-text="${escA(promo.description)}">
      <span class="promo-dot" style="background:${cssColor}"><svg viewBox="0 0 24 24" width="14" height="14" fill="#fff">${_placeVisualIconHTML(visual)}</svg></span>
      <span class="promo-name">${esc(place.name)}</span>
      <span class="promo-addr">${esc(place.address)}</span>
      <div class="promo-code-wrap">
        ${codeHTML}${descHTML}
      </div>
    </button>`;
  }).join("");
}

_promosPill.addEventListener("click", () => {
  _promosOverlay.classList.remove("hide");
});

document.getElementById("promos-close").addEventListener("click", () => {
  _promosOverlay.classList.add("hide");
});

_promosOverlay.addEventListener("click", (e) => {
  if (e.target === _promosOverlay) _promosOverlay.classList.add("hide");
});

_promosList.addEventListener("click", (e) => {
  const btn = e.target.closest(".promo-item");
  if (!btn) return;
  e.stopPropagation();
  const code = btn.dataset.promoCode;
  const text = btn.dataset.promoText;
  if (code) {
    copyToClipboard(code);
    showToast(code, "check", text || null);
  } else if (text) {
    showToast(text, "info", null);
  }
});

// ── Sponsored Carousel in places list ───────────────────────────────────────
let _carouselAutoTimer = 0;
let _carouselResumeTimer = 0;
let _carouselAutoActive = false;
let _carouselAnimId = 0;

function _renderSponsorCarousel(filteredPlaces) {
  const scroll = document.getElementById("places-scroll");
  const old = scroll.querySelector(".sponsor-carousel");
  if (old) old.remove();
  _clearCarouselAuto();
  if (!getAppSettings().sponsorCarouselEnabled) return;

  const sponsored = filteredPlaces.filter(p => activeSponsor(p));
  if (!sponsored.length) return;

  const carousel = document.createElement("div");
  carousel.className = "sponsor-carousel";

  // Section header matching the city-group pattern
  const hdr = `<div class="sponsor-carousel-hdr"><svg class="sponsor-carousel-icon" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg><span>Sponsored</span><span class="pl-city-count">${sponsored.length}</span></div>`;

  const cards = sponsored.map(p => {
    const visual = _placeVisual(p);
    const cssColor = visual.color;
    return `<button class="sponsor-card" data-place-id="${p.id}"><span class="sponsor-card-dot" style="background:${cssColor}"><svg viewBox="0 0 24 24" width="14" height="14" fill="#fff">${_placeVisualIconHTML(visual)}</svg></span><div class="sponsor-card-body"><span class="sponsor-card-name">${esc(p.name)}</span><span class="sponsor-card-addr">${esc(p.address)}</span></div></button>`;
  }).join("");

  // 5x duplicated for seamless infinite loop — gives plenty of runway
  // for fast manual swipes before the normalize jump fires
  const loopCards = sponsored.length > 1 ? cards + cards + cards + cards + cards : cards;
  carousel.innerHTML = `${hdr}<div class="sponsor-carousel-viewport"><div class="sponsor-carousel-track">${loopCards}</div></div>`;

  const list = document.getElementById("places-list");
  scroll.insertBefore(carousel, list);

  const track = carousel.querySelector(".sponsor-carousel-track");
  const viewport = carousel.querySelector(".sponsor-carousel-viewport");
  const count = sponsored.length;
  let touchCooldownActive = false;

  if (count > 1) {
    requestAnimationFrame(() => {
      _setCarouselToMiddle(track, count);
      _startCarouselAuto(track, count);
    });
  }

  // Click → open place popup
  track.addEventListener("click", (e) => {
    const card = e.target.closest(".sponsor-card");
    if (!card) return;
    const place = placesData.find(p => p.id === card.dataset.placeId);
    if (place) {
      if (!isPhone()) closePlacesSheet();
      openPlaceSheet(place);
    }
  });

  // Desktop: mouse wheel over carousel → scroll horizontally, not vertically
  viewport.addEventListener("wheel", (e) => {
    if (!track.scrollWidth) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      e.preventDefault();
      track.scrollLeft += e.deltaY;
    }
    _pauseCarouselAuto(track, count);
  }, { passive: false });

  // Normalize loop position after manual scroll settles
  track.addEventListener("scroll", () => {
    // Skip recentering during auto-scroll and touch interaction —
    // modifying scrollLeft mid-momentum kills native inertia on mobile.
    if (!_carouselAutoActive && !touchCooldownActive) {
      _recenterCarouselLoop(track, count);
    }
  }, { passive: true });

  // Desktop: pause while cursor hovers over the carousel area
  viewport.addEventListener("mouseenter", () => _pauseCarouselAuto(track, count));
  viewport.addEventListener("mouseleave", () => {
    _clearCarouselAuto();
    _carouselResumeTimer = setTimeout(() => {
      if (track.isConnected && count > 1) _startCarouselAuto(track, count);
    }, 600);
  });

  // Mobile: 4s cooldown from last touch — no snap, no auto-scroll during cooldown
  let _touchCooldownTimer = 0;
  const touchPause = () => {
    touchCooldownActive = true;
    _clearCarouselAuto();
    clearTimeout(_touchCooldownTimer);
  };
  const touchRelease = () => {
    touchCooldownActive = true;
    _clearCarouselAuto();
    clearTimeout(_touchCooldownTimer);
    _touchCooldownTimer = setTimeout(() => {
      if (!track.isConnected || count < 2) return;
      touchCooldownActive = false;
      _recenterCarouselLoop(track, count);
      // Resume auto-scroll after cooldown
      if (track.isConnected && count > 1) _startCarouselAuto(track, count);
    }, 4000);
  };
  viewport.addEventListener("touchstart", touchPause, { passive: true });
  viewport.addEventListener("touchend", touchRelease, { passive: true });
}

function _startCarouselAuto(track, count) {
  _clearCarouselAuto();
  _carouselAutoActive = true;

  const advance = () => {
    if (!track.isConnected || count < 2) {
      _clearCarouselAuto();
      return;
    }

    const metrics = _getCarouselMetrics(track, count);
    if (!metrics) {
      _clearCarouselAuto();
      return;
    }

    // Recenter into a safe forward band first, then use our own rAF
    // animation instead of scrollTo({ behavior: "smooth" }) which on
    // mobile can be cancelled/reversed by scroll-event recentering.
    _recenterCarouselLoop(track, count);
    const aligned = _prepareCarouselForwardAdvance(track, count, metrics);
    const nextLeft = aligned + metrics.span;
    _animateCarouselTo(track, nextLeft, 1000);

    // Schedule next advance (keep looping forever)
    _carouselAutoTimer = window.setTimeout(advance, 2800);
  };

  _carouselAutoTimer = window.setTimeout(advance, 1200);
}

function _pauseCarouselAuto(track, count) {
  _clearCarouselAuto();
  _carouselResumeTimer = setTimeout(() => {
    if (track.isConnected && count > 1) _startCarouselAuto(track, count);
  }, 2500);
}

function _clearCarouselAuto() {
  _carouselAutoActive = false;
  if (_carouselAnimId) { cancelAnimationFrame(_carouselAnimId); _carouselAnimId = 0; }
  if (_carouselAutoTimer) { clearTimeout(_carouselAutoTimer); _carouselAutoTimer = 0; }
  if (_carouselResumeTimer) { clearTimeout(_carouselResumeTimer); _carouselResumeTimer = 0; }
}

function _getCarouselMetrics(track, count) {
  const card = track.querySelector(".sponsor-card");
  if (!card || count < 2) return null;
  const style = getComputedStyle(track);
  const gap = parseFloat(style.columnGap) || parseFloat(style.gap) || 0;
  const span = card.offsetWidth + gap;
  return { span, oneSet: span * count };
}

function _setCarouselToMiddle(track, count) {
  const metrics = _getCarouselMetrics(track, count);
  if (!metrics) return;
  track.scrollLeft = _getCarouselLoopBounds(metrics).centre;
}

function _getCarouselLoopBounds(metrics) {
  return {
    min: metrics.oneSet,
    centre: metrics.oneSet * 2,
    max: metrics.oneSet * 3,
  };
}

function _recenterCarouselLoop(track, count) {
  const metrics = _getCarouselMetrics(track, count);
  if (!metrics) return null;
  const bounds = _getCarouselLoopBounds(metrics);

  while (track.scrollLeft < bounds.min) {
    track.scrollLeft += metrics.oneSet;
  }
  while (track.scrollLeft >= bounds.max) {
    track.scrollLeft -= metrics.oneSet;
  }

  return metrics;
}

function _getAlignedCarouselLeft(track, count) {
  const metrics = _getCarouselMetrics(track, count);
  if (!metrics) return track.scrollLeft;
  const bounds = _getCarouselLoopBounds(metrics);
  const offset = track.scrollLeft - bounds.centre;
  let aligned = bounds.centre + Math.round(offset / metrics.span) * metrics.span;
  // Clamp into [min, max) — Math.round can overshoot at boundaries
  if (aligned >= bounds.max) aligned -= metrics.oneSet;
  if (aligned < bounds.min) aligned += metrics.oneSet;
  return aligned;
}

function _prepareCarouselForwardAdvance(track, count, metrics) {
  const bounds = _getCarouselLoopBounds(metrics);
  let alignedLeft = _getAlignedCarouselLeft(track, count);

  // Keep the starting point inside the middle loop band with enough room to
  // advance one full card to the right without wrapping the absolute scroll
  // position backwards.
  while (alignedLeft + metrics.span >= bounds.max) {
    alignedLeft -= metrics.oneSet;
  }
  while (alignedLeft < bounds.min) {
    alignedLeft += metrics.oneSet;
  }

  if (track.scrollLeft !== alignedLeft) {
    track.scrollLeft = alignedLeft;
  }

  return alignedLeft;
}

function _getForwardCarouselLeft(alignedLeft, metrics) {
  const bounds = _getCarouselLoopBounds(metrics);
  let nextLeft = alignedLeft + metrics.span;
  while (nextLeft >= bounds.max) {
    nextLeft -= metrics.oneSet;
  }
  while (nextLeft < bounds.min) {
    nextLeft += metrics.oneSet;
  }
  return nextLeft;
}

// Manual rAF animation — immune to mobile browser smooth-scroll quirks
function _animateCarouselTo(track, target, duration) {
  if (_carouselAnimId) cancelAnimationFrame(_carouselAnimId);
  const start = track.scrollLeft;
  const dist = target - start;
  if (Math.abs(dist) < 1) { _carouselAnimId = 0; return; }
  const t0 = performance.now();
  // Cubic ease-out — gentle deceleration, feels natural on mobile
  const ease = t => 1 - Math.pow(1 - t, 3);
  function frame(now) {
    const p = Math.min((now - t0) / duration, 1);
    track.scrollLeft = start + dist * ease(p);
    if (p < 1) _carouselAnimId = requestAnimationFrame(frame);
    else _carouselAnimId = 0;
  }
  _carouselAnimId = requestAnimationFrame(frame);
}

// Snaps scrollLeft to the nearest card-aligned position
function _snapToNearestCard(track, count) {
  const metrics = _recenterCarouselLoop(track, count);
  if (!metrics) return;
  const aligned = _getAlignedCarouselLeft(track, count);
  _animateCarouselTo(track, aligned, 300);
}

function openSuggestOverlay() {
  document.getElementById("suggest-overlay").classList.remove("hide");
  _renderHoursForm(document.getElementById("sg-hours-container"), "sg", null);
}
let _eventEditMode = false;
let _eventEditOriginal = null;

const MAX_EV_COMBO_RESULTS = 8;
const EV_COMBO_SEARCH_DEBOUNCE_MS = 300;
const EV_COMBO_SEARCH_MIN_QUERY_LENGTH = 2;

/**
 * Wires a type-ahead search combobox, with a trailing "use custom / free text"
 * option for when the place isn't found (or the user wants to bypass a match).
 * Without `searchPlaces`, matches are a synchronous filter over `placesData`
 * (used by Organizer). With `searchPlaces`, results come from that async
 * source instead (used by Location, to also search OSM/Digitransit — same
 * halal-places-first behavior as the main places search bar).
 * @param {object} opts
 * @param {HTMLInputElement} opts.input
 * @param {HTMLElement} opts.list - the `<ul>` results dropdown
 * @param {HTMLElement} opts.wrapper - ancestor used to detect outside clicks
 * @param {boolean} opts.customAlwaysVisible - show the custom option even with an empty query
 * @param {(query: string) => string} opts.customLabel
 * @param {(query: string) => Promise<Array<object>>} [opts.searchPlaces] - async result source (debounced)
 * @param {(place: object) => void} opts.onSelectPlace - an existing directory place was picked
 * @param {(geo: {name: string, address: string, lat: number, lng: number}) => void} [opts.onSelectGeocoded] - a non-directory search result (e.g. OSM) was picked
 * @param {(query: string) => void} opts.onSelectCustom
 * @param {() => void} opts.onTyping - called on every keystroke, before re-rendering
 */
function _setupEventPlaceCombo({ input, list, wrapper, customAlwaysVisible, customLabel, searchPlaces, onSelectPlace, onSelectGeocoded, onSelectCustom, onTyping }) {
  let debounceTimer = 0;
  let searchToken = 0;
  const listParent = list.parentNode;
  const listNextSibling = list.nextSibling;
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", list.id);
  input.setAttribute("aria-expanded", "false");
  list.setAttribute("role", "listbox");

  function restoreListParent() {
    if (list.parentNode === listParent) return;
    listParent.insertBefore(list, listNextSibling);
    list.classList.remove("dir-suggest--viewport");
    list.removeAttribute("style");
  }

  function closeList() {
    list.classList.add("hide");
    input.setAttribute("aria-expanded", "false");
    restoreListParent();
  }

  function positionMobileList() {
    if (!window.matchMedia("(max-width: 767px)").matches || list.classList.contains("hide")) return;
    if (list.parentNode !== document.body) document.body.appendChild(list);
    const rect = input.getBoundingClientRect();
    const viewportHeight = window.visualViewport?.height || window.innerHeight;
    const viewportTop = window.visualViewport?.offsetTop || 0;
    const below = viewportTop + viewportHeight - rect.bottom - 12;
    const above = rect.top - viewportTop - 12;
    const openBelow = below >= 160 || below >= above;
    const available = Math.max(96, Math.min(240, openBelow ? below : above));
    list.classList.add("dir-suggest--viewport");
    Object.assign(list.style, {
      left: `${Math.max(8, rect.left)}px`,
      width: `${Math.min(rect.width, window.innerWidth - Math.max(8, rect.left) - 8)}px`,
      maxHeight: `${available}px`,
      top: openBelow ? `${rect.bottom + 4}px` : "auto",
      bottom: openBelow ? "auto" : `${window.innerHeight - rect.top + 4}px`,
    });
    // Clamp the rendered box as a final guard. Mobile browsers can report a
    // visual viewport that differs from the layout viewport while the
    // keyboard or browser chrome is animating.
    const rendered = list.getBoundingClientRect();
    const minTop = viewportTop + 8;
    const maxBottom = viewportTop + viewportHeight - 8;
    if (rendered.top < minTop || rendered.bottom > maxBottom) {
      const clampedTop = Math.max(minTop, Math.min(rendered.top, maxBottom - rendered.height));
      list.style.top = `${clampedTop}px`;
      list.style.bottom = "auto";
    }
  }

  function openList() {
    list.classList.remove("hide");
    input.setAttribute("aria-expanded", "true");
    if (window.matchMedia("(max-width: 767px)").matches) positionMobileList();
    else restoreListParent();
  }

  function renderList(items, q) {
    const showCustom = customAlwaysVisible || q.length > 0;
    const itemsHTML = items.map((item) => {
      const iconSvg = item.placeId
        ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">${(PLACE_CONFIG[item.placeType] || PLACE_CONFIG.mosque).icon}</svg>`
        : typeIcon(item.type, item.cls);
      const dataAttrs = item.placeId
        ? `data-place-id="${escA(item.placeId)}"`
        : `data-geo-lat="${item.lat}" data-geo-lng="${item.lng}" data-geo-name="${escA(item.name)}" data-geo-addr="${escA(item.address || "")}"`;
      return `<li ${dataAttrs}><span class="ds-icon">${iconSvg}</span><div class="ds-text"><div class="ds-name">${_highlightMatch(esc(item.name), q)}</div><div class="ds-addr">${esc(item.address || "")}</div></div></li>`;
    }).join("");
    const customHTML = showCustom
      ? `<li data-custom="1"><span class="ds-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></span><div class="ds-text"><div class="ds-name ev-combo-add-label">${esc(customLabel(q))}</div></div></li>`
      : "";
    if (!items.length && !showCustom) { closeList(); return; }
    list.innerHTML = itemsHTML + customHTML;
    list.querySelectorAll("li").forEach((item) => item.setAttribute("role", "option"));
    openList();
  }

  async function render() {
    const q = input.value.trim();
    if (!searchPlaces) {
      const ql = q.toLowerCase();
      const matches = ql
        ? placesData.filter((p) => p.name.toLowerCase().includes(ql)).slice(0, MAX_EV_COMBO_RESULTS)
        : [];
      renderList(matches.map((p) => ({ placeId: p.id, placeType: p.type, name: p.name, address: p.address })), q);
      return;
    }
    if (q.length < EV_COMBO_SEARCH_MIN_QUERY_LENGTH) { renderList([], q); return; }
    const token = ++searchToken;
    const results = await searchPlaces(q);
    if (token !== searchToken) return; // a newer search superseded this one
    renderList(results, q);
  }

  input.addEventListener("focus", render);
  input.addEventListener("input", () => {
    onTyping();
    clearTimeout(debounceTimer);
    if (searchPlaces) debounceTimer = setTimeout(render, EV_COMBO_SEARCH_DEBOUNCE_MS);
    else render();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeList();
    if (e.key === "Enter") {
      e.preventDefault();
      list.querySelector("li")?.click();
    }
  });
  list.addEventListener("click", (e) => {
    const li = e.target.closest("li");
    if (!li) return;
    if (li.dataset.custom) {
      onSelectCustom(input.value.trim());
    } else if (li.dataset.placeId) {
      const place = placesData.find((p) => p.id === li.dataset.placeId);
      if (place) onSelectPlace(place);
    } else if (li.dataset.geoLat) {
      onSelectGeocoded({
        name: li.dataset.geoName,
        address: li.dataset.geoAddr,
        lat: parseFloat(li.dataset.geoLat),
        lng: parseFloat(li.dataset.geoLng),
      });
    }
    closeList();
  });
  document.addEventListener("click", (e) => {
    if (!wrapper.contains(e.target) && !list.contains(e.target)) closeList();
  });
  wrapper.closest("#event-overlay")?.addEventListener("click", (e) => {
    if (e.target === e.currentTarget || e.target.closest("#event-close")) closeList();
  });
  document.addEventListener("scroll", positionMobileList, true);
  window.addEventListener("resize", positionMobileList);
  window.visualViewport?.addEventListener("resize", positionMobileList);
}

/** Reset the location combo to its empty "existing place" state. */
function _resetLocationCombo() {
  _evLocationMode = "existing";
  _evSelectedPlaceId = "";
  _evGeocodedLocation = null;
  document.getElementById("ev-loc-search").value = "";
  document.getElementById("ev-loc-custom-fields").classList.add("hide");
  document.getElementById("ev-location-gmaps").value = "";
  document.getElementById("ev-location-name").value = "";
}

/** Reset the organizer combo to its empty state. */
function _resetOrganizerCombo() {
  _evSelectedOrganizerPlaceId = "";
  document.getElementById("ev-org-search").value = "";
}

_setupEventPlaceCombo({
  input: document.getElementById("ev-loc-search"),
  list: document.getElementById("ev-loc-suggest"),
  wrapper: document.getElementById("ev-loc-search").closest(".dir-field-wrap"),
  customAlwaysVisible: true,
  customLabel: () => "Use a custom location",
  // Halal directory places first, then OSM/Digitransit for anywhere else —
  // same source the main places search bar and directions fields use.
  searchPlaces: async (q) => {
    const items = await searchDirLocations(q);
    return items.map((item) => ({
      placeId: item._local ? item.id : undefined,
      placeType: item._local ? item.placeType : undefined,
      name: item.name,
      address: item.addr,
      lat: item.lat,
      lng: item.lng,
      type: item.type,
      cls: item.cls,
    }));
  },
  onSelectPlace: (place) => {
    _evLocationMode = "existing";
    _evSelectedPlaceId = place.id;
    _evGeocodedLocation = null;
    document.getElementById("ev-loc-search").value = place.name;
    document.getElementById("ev-loc-custom-fields").classList.add("hide");
  },
  onSelectGeocoded: (geo) => {
    // Already has a name + coordinates from the search result (OSM/Digitransit)
    // — no Google Maps link or custom-fields reveal needed.
    _evLocationMode = "geocoded";
    _evSelectedPlaceId = "";
    _evGeocodedLocation = geo;
    document.getElementById("ev-loc-search").value = geo.name;
    document.getElementById("ev-loc-custom-fields").classList.add("hide");
  },
  onSelectCustom: () => {
    _evLocationMode = "custom";
    _evSelectedPlaceId = "";
    _evGeocodedLocation = null;
    document.getElementById("ev-loc-custom-fields").classList.remove("hide");
    document.getElementById("ev-location-gmaps").focus();
  },
  onTyping: () => {
    _evSelectedPlaceId = "";
    _evGeocodedLocation = null;
    _evLocationMode = "existing";
    document.getElementById("ev-loc-custom-fields").classList.add("hide");
  },
});

_setupEventPlaceCombo({
  input: document.getElementById("ev-org-search"),
  list: document.getElementById("ev-org-suggest"),
  wrapper: document.getElementById("ev-org-search").closest(".dir-field-wrap"),
  customAlwaysVisible: false,
  customLabel: (q) => `Use "${q}" as organizer`,
  onSelectPlace: (place) => {
    _evSelectedOrganizerPlaceId = place.id;
    document.getElementById("ev-org-search").value = place.name;
  },
  onSelectCustom: () => {
    _evSelectedOrganizerPlaceId = "";
  },
  onTyping: () => {
    _evSelectedOrganizerPlaceId = "";
  },
});

/**
 * Open the event form overlay in add or edit mode.
 * @param {string} [preselectedPlaceId] - Pre-select this place as the venue in add mode
 * @param {object} [editEvent] - If provided, opens in edit mode pre-filled with this event
 */
/**
 * Open the event-submission overlay, optionally pre-filled.
 * @param {string} [preselectedPlaceId] - a directory place to pre-select as the venue
 * @param {Object} [editEvent] - an existing event being edited (see the location branches below)
 * @param {{name: string, address?: string, lat: number, lng: number}} [presetLocation] -
 *   pre-fills the "geocoded" location tier for a brand-new event at a custom
 *   dropped pin or an unsaved OSM/Digitransit search result — places that have
 *   no directory place_id at all. Ignored if preselectedPlaceId or editEvent
 *   is given (those take priority, same as the existing location-resolution order).
 * @returns {void}
 */
export function openEventOverlay(preselectedPlaceId, editEvent, presetLocation) {
  const overlay = document.getElementById("event-overlay");
  if (isPhone() && overlay.classList.contains("hide")) pushPhoneWindowState("event");
  const form = document.getElementById("event-form");
  const heading = document.getElementById("ev-heading");
  const submitBtn = document.getElementById("ev-submit");
  form.reset();

  // Set mode
  _eventEditMode = !!editEvent;
  _eventEditOriginal = editEvent || null;
  document.getElementById("ev-edit-id").value = editEvent ? editEvent.id : "";

  // Update heading and submit button text
  heading.textContent = _eventEditMode ? "Edit Event" : "Add Event";
  submitBtn.textContent = _eventEditMode ? "Submit Edit" : "Add Event";

  // Reset schedule chips to one-time
  _evScheduleMode = "oneTime";
  overlay.querySelectorAll(".ev-schedule-chips .ev-sched-chip").forEach((c) => c.classList.remove("active"));
  overlay.querySelector('.ev-schedule-chips .ev-sched-chip[data-value="oneTime"]')?.classList.add("active");

  // Location combo: an event's venue can be any place in the directory (not
  // just mosques) — a restaurant or service can host an event too.
  _resetLocationCombo();
  const linkedPlaceId = editEvent ? (editEvent.placeId || "") : (preselectedPlaceId || "");
  const linkedPlace = linkedPlaceId ? placesData.find((p) => p.id === linkedPlaceId) : null;
  if (linkedPlace) {
    _evSelectedPlaceId = linkedPlace.id;
    document.getElementById("ev-loc-search").value = linkedPlace.name;
  } else if (editEvent && editEvent.locationGmapsLink) {
    // Custom location originally resolved from a pasted Google Maps link.
    _evLocationMode = "custom";
    document.getElementById("ev-loc-custom-fields").classList.remove("hide");
    document.getElementById("ev-location-name").value = editEvent.locationName || "";
    document.getElementById("ev-location-gmaps").value = editEvent.locationGmapsLink;
  } else if (editEvent && (editEvent.locationName || editEvent.lat != null)) {
    // Custom location picked directly from the OSM/Digitransit search results.
    _evLocationMode = "geocoded";
    _evGeocodedLocation = {
      name: editEvent.locationName || "",
      address: editEvent.locationAddress || "",
      lat: editEvent.lat,
      lng: editEvent.lng,
    };
    document.getElementById("ev-loc-search").value = editEvent.locationName || "";
  } else if (presetLocation && presetLocation.lat != null && presetLocation.lng != null) {
    // A brand-new event at a custom dropped pin or an unsaved OSM/Digitransit
    // search result — same "geocoded" tier as the editEvent branch above,
    // just for a fresh submission instead of an edit.
    _evLocationMode = "geocoded";
    _evGeocodedLocation = {
      name: presetLocation.name || "",
      address: presetLocation.address || "",
      lat: presetLocation.lat,
      lng: presetLocation.lng,
    };
    document.getElementById("ev-loc-search").value = presetLocation.name || "";
  }

  // Organizer combo — independent of location; may or may not be a listed place.
  _resetOrganizerCombo();
  const organizerPlace = editEvent?.organizerPlaceId ? placesData.find((p) => p.id === editEvent.organizerPlaceId) : null;
  if (organizerPlace) {
    _evSelectedOrganizerPlaceId = organizerPlace.id;
    document.getElementById("ev-org-search").value = organizerPlace.name;
  } else if (editEvent?.organizerName) {
    document.getElementById("ev-org-search").value = editEvent.organizerName;
  }

  // Show one-time fields by default
  document.getElementById("ev-onetime-fields").classList.remove("hide");
  document.getElementById("ev-recurring-fields").classList.add("hide");
  // Init recurring form chips
  _initRecurringFormChips();
  document.getElementById("ev-recurrence-preview")?.classList.add("hide");
  // Hide sub-fields
  document.getElementById("ev-day-picker")?.classList.add("hide");
  document.getElementById("ev-monthly-opts")?.classList.add("hide");
  document.getElementById("ev-biweekly-anchor")?.classList.add("hide");

  // Pre-fill fields in edit mode
  if (editEvent) {
    document.getElementById("ev-title").value = editEvent.title || "";
    document.getElementById("ev-desc").value = editEvent.description || "";
    document.getElementById("ev-url").value = editEvent.url || "";
    document.getElementById("ev-time").value = editEvent.time || "";
    document.getElementById("ev-end-time").value = editEvent.endTime || "";

    if (editEvent.recurring && editEvent.recurrence) {
      // Switch to recurring mode
      _evScheduleMode = "recurring";
      overlay.querySelectorAll(".ev-schedule-chips .ev-sched-chip").forEach((c) => c.classList.remove("active"));
      overlay.querySelector('.ev-schedule-chips .ev-sched-chip[data-value="recurring"]')?.classList.add("active");
      document.getElementById("ev-onetime-fields").classList.add("hide");
      document.getElementById("ev-recurring-fields").classList.remove("hide");
      _prefillRecurringFromPattern(editEvent.recurrence);
    } else {
      // One-time: pre-fill date
      document.getElementById("ev-date").value = editEvent.date || "";
    }
  }

  overlay.classList.remove("hide");
}

/** Pre-fill recurring form chips from a stored pattern string. */
function _prefillRecurringFromPattern(pattern) {
  const parsed = parsePattern(pattern);
  if (!parsed) return;

  _evFrequency = parsed.type === "monthly-date" || parsed.type === "monthly-day" ? "monthly" : parsed.type;

  // Activate frequency button
  document.querySelectorAll("#ev-freq-chips .ev-seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.value === _evFrequency);
  });

  if (parsed.days) {
    _evDaysOfWeek = new Set(parsed.days);
    _buildDayChips(".ev-day-ring:not(.ev-monthly-day-dow)", _evDaysOfWeek);
  }
  if (parsed.type === "monthly-date" && parsed.monthDates) {
    _evMonthlyType = "date";
    _evMonthDates = new Set(parsed.monthDates);
    _buildMonthDateChips();
  }
  if (parsed.type === "monthly-day") {
    _evMonthlyType = "day";
    if (parsed.ordinals) { _evOrdinals = new Set(parsed.ordinals); _buildOrdinalChips(); }
    if (parsed.days) { _evMonthlyDows = new Set(parsed.days); _buildDayChips(".ev-monthly-day-dow", _evMonthlyDows); }
    // Set monthly toggle to "day"
    _eventOverlay.querySelectorAll(".ev-mtog").forEach((c) => c.classList.remove("active"));
    _eventOverlay.querySelector('.ev-mtog[data-value="day"]')?.classList.add("active");
  }
  if (parsed.type === "biweekly" && parsed.anchor) {
    const anchorInput = document.getElementById("ev-anchor-date");
    if (anchorInput) anchorInput.value = parsed.anchor;
  }

  _syncRecurringFields({ animate: false });
}
function _startAddPlace() {
  document.getElementById("suggest-form").reset();
  sgTypeSelect.classList.add("placeholder");
  clearPinLocation();
  renderSuggestTags();
  openSuggestOverlay();
}

document.getElementById("suggest-place-btn").addEventListener("click", _startAddPlace);
window.addEventListener(EVT.ADD_PLACE_REQUESTED, _startAddPlace);
// suggest-place-btn-empty is rendered dynamically, use delegation
document.getElementById("places-scroll").addEventListener("click", (e) => {
  if (e.target.closest("#suggest-place-btn-empty")) {
    _startAddPlace();
  }
});

/* ── Add Place from dropped pin ── */
const sgPinBadge = document.getElementById("sg-pin-badge");
const sgLatInput = document.getElementById("sg-lat");
const sgLngInput = document.getElementById("sg-lng");

const sgNameInput = document.getElementById("sg-name");
const sgGmapsInput = document.getElementById("sg-gmaps");
const sgNameReq = document.getElementById("sg-name-req");
const sgGmapsReq = document.getElementById("sg-gmaps-req");

function setPinLocation(lat, lng, address) {
  sgLatInput.value = lat;
  sgLngInput.value = lng;
  sgPinBadge.classList.remove("hide");
  if (address) document.getElementById("sg-address").value = address;
  // Pin mode: name required, gmaps optional
  sgNameInput.required = true;
  sgNameReq.classList.remove("hide");
  sgGmapsInput.required = false;
  sgGmapsReq.classList.add("hide");
}

function clearPinLocation() {
  sgLatInput.value = "";
  sgLngInput.value = "";
  sgPinBadge.classList.add("hide");
  // Default mode: gmaps required, name optional
  sgNameInput.required = false;
  sgNameReq.classList.add("hide");
  sgGmapsInput.required = true;
  sgGmapsReq.classList.remove("hide");
}

document.getElementById("sg-pin-clear").addEventListener("click", clearPinLocation);

window.addEventListener("hf:add-place-from-pin", (e) => {
  const { lat, lng, address } = e.detail;
  document.getElementById("suggest-form").reset();
  sgTypeSelect.classList.add("placeholder");
  renderSuggestTags();
  setPinLocation(lat, lng, address);
  openSuggestOverlay();
});

/* ── Floating tag tooltip ── */
const tagTip = document.createElement("div");
tagTip.className = "pl-tag-tip";
document.getElementById("app").appendChild(tagTip);
let tagTipTarget = null;

function showTagTip(el) {
  const raw = el.dataset.tags;
  if (!raw) return;
  tagTipTarget = el;
  const typeName = el.dataset.type || "";
  const typeColor = getComputedStyle(el).getPropertyValue("--type-c").trim() || "";
  const cfg = Object.values(PLACE_CONFIG).find(c => c.label === typeName);
  const iconSVG = cfg ? `<svg width="12" height="12" viewBox="0 0 24 24" fill="${typeColor || "currentColor"}">${cfg.icon}</svg>` : "";
  tagTip.style.setProperty("--type-c", typeColor);
  try {
    const tags = JSON.parse(raw);
    const typeHTML = typeName ? `<div class="pl-tag-type">${iconSVG}${esc(typeName)}</div>` : "";
    const tagHTML = tags.length
      ? tags.map(t => `<span class="pl-tag-chip">${esc(t)}</span>`).join("")
      : '<span class="pl-tag-chip pl-tag-empty">No tags yet</span>';
    tagTip.innerHTML = typeHTML + `<div class="pl-tag-list">${tagHTML}</div>`;
  } catch { tagTip.textContent = raw; }
  tagTip.classList.add("show");
  const r = el.getBoundingClientRect();
  const tipW = tagTip.offsetWidth;
  let left = r.right - tipW;
  if (left < 8) left = 8;
  if (left + tipW > window.innerWidth - 8) left = window.innerWidth - 8 - tipW;
  const spaceBelow = window.innerHeight - r.bottom - 12;
  if (spaceBelow >= tagTip.offsetHeight + 6) {
    tagTip.style.top = `${r.bottom + 6}px`;
    tagTip.style.bottom = "";
  } else {
    tagTip.style.top = "";
    tagTip.style.bottom = `${window.innerHeight - r.top + 6}px`;
  }
  tagTip.style.left = `${left}px`;
}

function hideTagTip() {
  tagTipTarget = null;
  tagTip.classList.remove("show");
}

/* Tag tooltip: hover on desktop, tap-toggle on mobile (no mouseenter) */
const _hasHover = window.matchMedia("(hover: hover)").matches;
if (_hasHover) {
  document.getElementById("places-list").addEventListener("mouseenter", (e) => {
    const el = e.target.closest(".pl-tags-summary");
    if (el) showTagTip(el);
  }, true);
  document.getElementById("places-list").addEventListener("mouseleave", (e) => {
    const el = e.target.closest(".pl-tags-summary");
    if (el && el === tagTipTarget) hideTagTip();
  }, true);
}
document.getElementById("places-scroll").addEventListener("scroll", _syncPlacesRefineForScroll, { passive: true });

document.getElementById("places-list").addEventListener("click", (e) => {
  const cityToggle = e.target.closest(".pl-city-toggle");
  if (cityToggle) {
    e.stopPropagation();
    const cityHdr = cityToggle.closest(".pl-city-hdr[data-city-group]");
    if (!cityHdr) return;
    const city = cityHdr.dataset.cityGroup;
    const body = document.querySelector(`.pl-city-group-body[data-city-group-body="${CSS.escape(city)}"]`);
    if (!body) return;
    const scrollEl = document.getElementById("places-scroll");
    const prevScroll = scrollEl.scrollTop;
    const collapsed = collapsedCityGroups.has(city);
    if (collapsed) {
      // Inject lazy content while SHUT so grid knows its full target height
      // before the transition starts — prevents the instant-snap on expand
      if (body.dataset.lazy) {
        const list = body.querySelector(".pl-city-group-list");
        const group = _lastGroupedData.get(city);
        if (group && list) {
          list.innerHTML = group.map((entry, i) => entry.place
            ? _buildCard(entry.place, i)
            : _buildPinCardHTML(entry.pin, i)).join("");
        }
        delete body.dataset.lazy;
        // Force reflow so browser measures content at 0fr before transitioning to 1fr
        void body.offsetHeight;
      }
      collapsedCityGroups.delete(city);
      cityHdr.classList.remove("is-collapsed");
      body.classList.remove("shut");
    } else {
      collapsedCityGroups.add(city);
      cityHdr.classList.add("is-collapsed");
      body.classList.add("shut");
    }
    scrollEl.scrollTop = prevScroll;
    requestAnimationFrame(() => {
      placesSnap.softRemeasure();
      // Re-assert after softRemeasure's height:auto reflow, which can reset scrollTop on iOS
      scrollEl.scrollTop = prevScroll;
    });
    return;
  }

  // Toggle event drawer via the category dot (on event cards only)
  const dot = e.target.closest(".pl-card--has-events .pl-dot");
  if (dot) {
    e.stopPropagation();
    const card = dot.closest(".pl-card");
    const drawer = card?.querySelector(".pl-ev-drawer");
    if (!drawer) return;
    const expanded = drawer.classList.toggle("open");
    dot.setAttribute("aria-expanded", expanded);
    return;
  }

  // Prevent clicks inside event drawer body from opening the place popup
  // — but catch event card clicks to open the events overlay
  const evCard = e.target.closest(".pl-ev-body .pp-ev-card");
  if (evCard) {
    e.stopPropagation();
    if (!e.target.closest("a")) _openEventsOverlayToEvent(evCard.dataset.evId);
    return;
  }
  if (e.target.closest(".pl-ev-body")) {
    e.stopPropagation();
    return;
  }

  // Toggle tag tooltip on tap/click
  const tagEl = e.target.closest(".pl-tags-summary");
  if (tagEl) {
    e.stopPropagation();
    if (tagTipTarget === tagEl) { hideTagTip(); } else { showTagTip(tagEl); }
    return;
  }
  // Dismiss any open tag tooltip
  hideTagTip();

  // Quick directions from list card
  const dirBtn = e.target.closest(".pl-dir-btn");
  if (dirBtn) {
    e.stopPropagation();
    const { lat, lng, name } = dirBtn.dataset;
    resetDirectionsForNewRequest();
    dir.dest = { lat: +lat, lng: +lng, name };
    document.getElementById("dir-to").value = name;
    placeDestMarker(+lng, +lat);
    updateGoButton();
    const savedScrollTop = document.getElementById("places-scroll").scrollTop;
    closePlacesSheet();
    setFromPlacesContext(savedScrollTop);
    openDirPanel();
    return;
  }
  // Unsave a custom dropped pin
  const unsaveBtn = e.target.closest(".pl-unsave-pin-btn");
  if (unsaveBtn) {
    e.stopPropagation();
    removeSavedPin(unsaveBtn.dataset.pinId);
    addPlaceMarkers();
    renderPlacesList();
    return;
  }
  // Toggle favourite on a regular place
  const favBtn = e.target.closest(".pl-fav-btn");
  if (favBtn) {
    e.stopPropagation();
    const id = favBtn.dataset.favId;
    toggleFavourite(id);
    const saved = isFavourite(id);
    favBtn.classList.toggle("active", saved);
    favBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="${saved ? "currentColor" : "none"}"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg>`;
    if (activeTypeFilter === "saved" && !saved) { addPlaceMarkers(); renderPlacesList(); }
    return;
  }
  // Click on a custom dropped pin row — fly to and open its popup
  const pinLi = e.target.closest("li[data-custom-pin-id]");
  if (pinLi) {
    const pin = getSavedPins().find(p => p.id === pinLi.dataset.customPinId);
    if (pin) {
      closePlacesSheet();
      window.dispatchEvent(new CustomEvent("hf:show-search-marker", { detail: { lng: pin.lng, lat: pin.lat } }));
      focusMapPoint([pin.lng, pin.lat], { method: "flyTo", zoom: Math.max(map.getZoom(), 15), duration: 600 });
    }
    return;
  }
  // Click on a regular place row
  const li = e.target.closest("li[data-place-id]");
  if (!li) return;
  const placeId = li.dataset.placeId;
  const place = placesData.find((p) => String(p.id) === placeId);
  if (place) {
    if (isPhone()) {
      openPlaceSheet(place);
    } else {
      const savedScrollTop = document.getElementById("places-scroll").scrollTop;
      closePlacesSheet();
      openPlaceSheet(place, { fromListScrollTop: savedScrollTop });
    }
  }
});

document.getElementById("suggest-close").addEventListener("click", () => {
  document.getElementById("suggest-overlay").classList.add("hide");
  clearPinLocation();
});
document.getElementById("suggest-overlay").addEventListener("click", (e) => {
  if (e.target === e.currentTarget) { document.getElementById("suggest-overlay").classList.add("hide"); clearPinLocation(); }
});

const sgTypeSelect = document.getElementById("sg-type");
const sgTypeTagsContainer = document.getElementById("sg-type-tags");
const sgTagsContainer = document.getElementById("sg-tags");

function _requiredTypeGroup(type) {
  return REQUIRED_TYPE_GROUPS[_canonicalPlaceType(type)] || "";
}

function _requiredTypeLabel(type) {
  const groupId = _requiredTypeGroup(type);
  const tagType = _canonicalPlaceType(type);
  return (tagsData[tagType] || []).find((t) => t.id === groupId)?.label || "";
}

function _selectedRequiredTypeCount(type, root) {
  const groupId = _requiredTypeGroup(type);
  if (!groupId) return true;
  return root.querySelectorAll(`.sg-subtag.active[data-tag^="${CSS.escape(groupId)}_"]`).length;
}

function _hasExactlyOneRequiredTypeTag(type, root) {
  const groupId = _requiredTypeGroup(type);
  if (!groupId) return true;
  return _selectedRequiredTypeCount(type, root) === 1;
}

function _customTagId(parentId, label) {
  const prefix = CUSTOM_TAG_GROUP_PREFIX[parentId];
  if (!prefix) return "";
  return `${prefix}_${label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "")}`;
}

function _customTagPlaceholder(parentId) {
  if (parentId === "cuisine") return "Add cuisine\u2026";
  if (parentId === "restaurant_type") return "Add food type\u2026";
  if (parentId === "service_type") return "Add service type\u2026";
  if (parentId === "space_type") return "Add space type\u2026";
  return "Add tag\u2026";
}

function _normaliseTypeLabel(label) {
  return String(label || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ");
}

function _findTypeLabelConflict(parentId, label) {
  if (!_typeGroupLabel(parentId)) return null;
  const targetLabel = _normaliseTypeLabel(label);
  if (!targetLabel) return null;
  for (const groupId of Object.values(REQUIRED_TYPE_GROUPS)) {
    if (groupId === parentId) continue;
    const key = `${Object.entries(REQUIRED_TYPE_GROUPS).find(([, id]) => id === groupId)?.[0]}_${groupId}`;
    const match = (tagsData[key] || []).find((tag) => _normaliseTypeLabel(tag.label) === targetLabel);
    if (match) return { label: match.label, category: _typeGroupLabel(groupId) };
  }
  return null;
}

function _collectCustomTags(root) {
  if (!root) return [];
  return [...root.querySelectorAll('.sg-subtag.active[data-custom="true"]')]
    .map((btn) => ({ type: btn.dataset.tagGroup || "", id: btn.dataset.tag || "", label: btn.dataset.label || "" }))
    .filter((t) => t.type && t.id && t.label);
}

function _buildCustomTagAddRow(type, parentId) {
  if (!CUSTOM_TAG_GROUP_PREFIX[parentId]) return "";
  return `<div class="sg-cuisine-add-row" data-tag-group="${escA(`${_canonicalPlaceType(type)}_${parentId}`)}"><input type="text" class="sg-cuisine-input" placeholder="${escA(_customTagPlaceholder(parentId))}" maxlength="40" /><button type="button" class="sg-cuisine-add-btn">Add</button></div>`;
}

function _buildTypeTagsHTML(type, existingTags = {}) {
  const groupId = _requiredTypeGroup(type);
  if (!groupId) return "";
  const tagType = _canonicalPlaceType(type);
  const subtags = tagsData[`${tagType}_${groupId}`] || [];
  const subChips = subtags.map((s) => {
    const isActive = existingTags?.[s.id] === true;
    return `<button type="button" class="sg-subtag${isActive ? " active" : ""}" data-tag="${s.id}">${esc(s.label)}</button>`;
  }).join("");
  const addRow = _buildCustomTagAddRow(type, groupId);
  return (
    `<div class="sg-subtags" data-parent="${groupId}" data-exclusive>` +
    `<div class="sg-subtags-inner">` +
    `<div class="sg-subtag-chips">${subChips}</div>` +
    addRow +
    `</div>` +
    `</div>`
  );
}

function _tagDefById(type, id) {
  const tagType = _canonicalPlaceType(type);
  return (tagsData[tagType] || []).find((tag) => tag.id === id) || null;
}

function _selectedTypeTagId(root) {
  return root?.querySelector(".sg-subtag.active")?.dataset.tag || "";
}

function _selectedTypeTagFromTags(type, tags = {}) {
  const groupId = _requiredTypeGroup(type);
  if (!groupId) return "";
  return Object.keys(tags || {}).find((tag) => tag.startsWith(`${groupId}_`) && tags[tag] === true) || "";
}

function _optionalTagDefsForSelectedType(type, selectedTypeTagId) {
  const tagType = _canonicalPlaceType(type);
  const requiredGroup = _requiredTypeGroup(tagType);
  const fallbackIds = (tagsData[tagType] || []).map((tag) => tag.id).filter((id) => id !== requiredGroup);
  const ids = OPTIONAL_TAGS_BY_TYPE_TAG[selectedTypeTagId] || fallbackIds;
  const tagDefs = ids
    .map((id) => _tagDefById(tagType, id))
    .filter(Boolean);
  if (tagDefs.length || !selectedTypeTagId) return tagDefs;
  return fallbackIds
    .map((id) => _tagDefById(tagType, id))
    .filter(Boolean);
}

function _buildOptionalTagsHTML(type, existingTags = {}, selectedTypeTagId = "") {
  const tagType = _canonicalPlaceType(type);
  const tags = _optionalTagDefsForSelectedType(type, selectedTypeTagId);
  return tags
    .map((t) => {
      const subKey = `${tagType}_${t.id}`;
      const subtags = tagsData[subKey];
      if (subtags) {
        const isExclusive = EXCLUSIVE_GROUPS.has(t.id);
        const hasAny = subtags.some((s) => existingTags?.[s.id] === true);
        const shouldOpen = hasAny || isExclusive;
        const subChips = subtags.map((s) => {
          const isActive = existingTags?.[s.id] === true;
          return `<button type="button" class="sg-subtag${isActive ? " active" : ""}" data-tag="${s.id}">${esc(s.label)}</button>`;
        }).join("");
        const addRow = _buildCustomTagAddRow(tagType, t.id);
        return (
          `<button type="button" class="sg-tag sg-tag-expand${shouldOpen ? " open" : ""}" data-expand="${t.id}">` +
          `<span class="sg-tag-label">${esc(t.label)}</span>` +
          `<svg class="sg-expand-arrow" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>` +
          `</button>` +
          `<div class="sg-subtags${shouldOpen ? "" : " shut"}" data-parent="${t.id}"${isExclusive ? " data-exclusive" : ""}>` +
          `<div class="sg-subtags-inner">` +
          `<div class="sg-subtag-chips">${subChips}</div>` +
          addRow +
          `</div>` +
          `</div>`
        );
      }
      const existingVal = existingTags?.[t.id];
      const state = existingVal === true ? "yes" : existingVal === false ? "no" : "neutral";
      const posLabel = TAG_POS_LABELS[t.id] || t.label;
      const negLabel = TAG_NEG_LABELS[t.id] || t.negLabel || t.label;
      const displayLabel = state === "no" ? negLabel : posLabel;
      return (
        `<button type="button" class="sg-tag" data-tag="${t.id}" data-state="${state}" data-pos-label="${esc(posLabel)}" data-neg-label="${esc(negLabel)}">` +
        `<svg class="sg-tag-icon sg-yes" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>` +
        `<svg class="sg-tag-icon sg-no" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M18 6L6 18M6 6l12 12"/></svg>` +
        `<span class="sg-tag-label">${esc(displayLabel)}</span></button>`
      );
    }).join("");
}

function renderSuggestTags() {
  const type = _canonicalPlaceType(sgTypeSelect.value);
  const typeTagsSection = document.getElementById("sg-type-tags-section");
  const tagsSection = document.getElementById("sg-tags-section");
  if (!type) {
    typeTagsSection.classList.add("hide");
    tagsSection.style.display = "none";
    sgTypeTagsContainer.innerHTML = "";
    sgTagsContainer.innerHTML = "";
    return;
  }
  const hasRequiredType = Boolean(_requiredTypeGroup(type));
  typeTagsSection.classList.toggle("hide", !hasRequiredType);
  sgTypeTagsContainer.innerHTML = hasRequiredType ? _buildTypeTagsHTML(type) : "";
  tagsSection.style.display = "none";
  sgTagsContainer.innerHTML = "";
}

function _renderSuggestOptionalTags() {
  const type = _canonicalPlaceType(sgTypeSelect.value);
  const selectedTypeTagId = _selectedTypeTagId(sgTypeTagsContainer);
  const tagsSection = document.getElementById("sg-tags-section");
  const html = type && selectedTypeTagId && selectedTypeTagId !== EID_SPACE_TYPE_TAG
    ? _buildOptionalTagsHTML(type, {}, selectedTypeTagId)
    : "";
  sgTagsContainer.innerHTML = html;
  tagsSection.style.display = html ? "" : "none";
}

function _isSuggestEidType() {
  return _canonicalPlaceType(sgTypeSelect.value) === "space" && _selectedTypeTagId(sgTypeTagsContainer) === EID_SPACE_TYPE_TAG;
}

function _syncSuggestSpecialFields() {
  const isEid = _isSuggestEidType();
  const eidFields = document.getElementById("sg-eid-fields");
  const wasHidden = eidFields.classList.contains("hide");
  eidFields.classList.toggle("hide", !isEid);
  document.getElementById("sg-hours-section").classList.toggle("hide", isEid);
  if (isEid) document.getElementById("sg-tags-section").style.display = "none";
  if (isEid && wasHidden) {
    requestAnimationFrame(() => eidFields.scrollIntoView({ block: "nearest", behavior: "smooth" }));
  }
  if (isEid) _populateEidOrgDropdown();
}

sgTypeSelect.addEventListener("change", () => {
  renderSuggestTags();
  sgTypeSelect.classList.toggle("placeholder", !sgTypeSelect.value);
  _syncSuggestSpecialFields();
});
sgTypeSelect.classList.toggle("placeholder", !sgTypeSelect.value);
renderSuggestTags();

// ── Eid organizer multi-select ──────────────────────────────────────────────
let _eidSelectedOrgs = [];

function _populateEidOrgDropdown() {
  const select = document.getElementById("sg-eid-org-select");
  const mosques = placesData.filter(_isMosquePlace);
  select.innerHTML = `<option value="" disabled selected>Select a mosque…</option>` +
    mosques.map((m) => `<option value="${escA(m.id)}">${esc(m.name)}</option>`).join("");
}

function _renderEidOrgChips() {
  const container = document.getElementById("sg-eid-org-chips");
  container.innerHTML = _eidSelectedOrgs.map((org, i) =>
    `<span class="sg-eid-org-chip"><span>${esc(org)}</span><button type="button" data-idx="${i}" class="sg-eid-org-remove" aria-label="Remove">&times;</button></span>`
  ).join("");
}

document.getElementById("sg-eid-org-select").addEventListener("change", (e) => {
  const name = e.target.options[e.target.selectedIndex].textContent;
  if (name && !_eidSelectedOrgs.includes(name)) {
    _eidSelectedOrgs.push(name);
    _renderEidOrgChips();
  }
  e.target.selectedIndex = 0;
});

document.getElementById("sg-eid-org-add").addEventListener("click", () => {
  const input = document.getElementById("sg-eid-org-input");
  const val = input.value.trim();
  if (val && !_eidSelectedOrgs.includes(val)) {
    _eidSelectedOrgs.push(val);
    _renderEidOrgChips();
  }
  input.value = "";
});

document.getElementById("sg-eid-org-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); document.getElementById("sg-eid-org-add").click(); }
});

document.getElementById("sg-eid-org-chips").addEventListener("click", (e) => {
  const btn = e.target.closest(".sg-eid-org-remove");
  if (!btn) return;
  _eidSelectedOrgs.splice(parseInt(btn.dataset.idx, 10), 1);
  _renderEidOrgChips();
});

function _handleTypeTagContainerClick(e, container, typeSelect) {
  const subtag = e.target.closest(".sg-subtag");
  if (subtag) {
    container.querySelectorAll(".sg-subtag.active").forEach((btn) => btn.classList.remove("active"));
    subtag.classList.add("active");
    return true;
  }
  const addBtn = e.target.closest(".sg-cuisine-add-btn");
  if (!addBtn) return false;
  const row = addBtn.closest(".sg-cuisine-add-row");
  const input = row.querySelector(".sg-cuisine-input");
  const label = input.value.trim();
  if (!label) return true;
  const parentId = addBtn.closest(".sg-subtags")?.dataset.parent || "";
  const conflict = _findTypeLabelConflict(parentId, label);
  if (conflict) {
    showToast("Type already exists", "error", `${conflict.label} is already a ${conflict.category} type.`);
    return true;
  }
  const id = _customTagId(parentId, label);
  if (!id) return true;
  const chips = addBtn.closest(".sg-subtags").querySelector(".sg-subtag-chips");
  const labelLower = label.toLowerCase();
  const existing = [...chips.querySelectorAll(".sg-subtag")].find(
    (c) => c.dataset.tag === id || c.textContent.trim().toLowerCase() === labelLower
  );
  container.querySelectorAll(".sg-subtag.active").forEach((btn) => btn.classList.remove("active"));
  if (existing) {
    existing.classList.add("active");
    input.value = "";
    return true;
  }
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "sg-subtag active";
  chip.dataset.tag = id;
  chip.dataset.custom = "true";
  chip.dataset.label = label;
  chip.dataset.tagGroup = row.dataset.tagGroup || `${_canonicalPlaceType(typeSelect.value)}_${parentId}`;
  chip.textContent = label;
  chips.appendChild(chip);
  input.value = "";
  return true;
}

sgTypeTagsContainer.addEventListener("click", (e) => {
  if (_handleTypeTagContainerClick(e, sgTypeTagsContainer, sgTypeSelect)) {
    _renderSuggestOptionalTags();
    _syncSuggestSpecialFields();
  }
});

sgTypeTagsContainer.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.classList.contains("sg-cuisine-input")) {
    e.preventDefault();
    const addBtn = e.target.closest(".sg-cuisine-add-row").querySelector(".sg-cuisine-add-btn");
    if (addBtn) addBtn.click();
  }
});

sgTagsContainer.addEventListener("click", (e) => {
  // Expand/collapse group (accordion: only one open at a time)
  const expandBtn = e.target.closest(".sg-tag-expand");
  if (expandBtn) {
    const parentId = expandBtn.dataset.expand;
    const panel = sgTagsContainer.querySelector(`.sg-subtags[data-parent="${parentId}"]`);
    if (panel) {
      const opening = panel.classList.contains("shut");
      if (opening) {
        sgTagsContainer.querySelectorAll(".sg-subtags:not(.shut)").forEach(other => {
          if (other === panel) return;
          other.classList.add("shut");
          const oid = other.dataset.parent;
          const otherBtn = sgTagsContainer.querySelector(`.sg-tag-expand[data-expand="${oid}"]`);
          if (otherBtn) otherBtn.classList.remove("open");
        });
      }
      panel.classList.toggle("shut");
      expandBtn.classList.toggle("open");
    }
    return;
  }
  // Toggle subtag selection
  const subtag = e.target.closest(".sg-subtag");
  if (subtag) {
    const panel = subtag.closest(".sg-subtags");
    if (panel?.hasAttribute("data-exclusive") && !subtag.classList.contains("active")) {
      panel.querySelectorAll(".sg-subtag.active").forEach(s => s.classList.remove("active"));
    }
    subtag.classList.toggle("active");
    return;
  }
  // Add custom grouped tag (cuisine, service type, space type)
  const addBtn = e.target.closest(".sg-cuisine-add-btn");
  if (addBtn) {
    const row = addBtn.closest(".sg-cuisine-add-row");
    const input = row.querySelector(".sg-cuisine-input");
    const label = input.value.trim();
    if (!label) return;
    const parentId = addBtn.closest(".sg-subtags")?.dataset.parent || "";
    const conflict = _findTypeLabelConflict(parentId, label);
    if (conflict) {
      showToast("Type already exists", "error", `${conflict.label} is already a ${conflict.category} type.`);
      return;
    }
    const id = _customTagId(parentId, label);
    if (!id) return;
    const chips = addBtn.closest(".sg-subtags").querySelector(".sg-subtag-chips");
    // Check by ID
    if (chips.querySelector(`[data-tag="${id}"]`)) {
      chips.querySelector(`[data-tag="${id}"]`).classList.add("active");
      input.value = "";
      return;
    }
    // Check by label (case-insensitive) against all existing chips
    const labelLower = label.toLowerCase();
    const existing = [...chips.querySelectorAll(".sg-subtag")].find(
      (c) => c.textContent.trim().toLowerCase() === labelLower
    );
    if (existing) {
      existing.classList.add("active");
      input.value = "";
      return;
    }
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "sg-subtag active";
    chip.dataset.tag = id;
    chip.dataset.custom = "true";
    chip.dataset.label = label;
    chip.dataset.tagGroup = row.dataset.tagGroup || `${_canonicalPlaceType(sgTypeSelect.value)}_${parentId}`;
    chip.textContent = label;
    chips.appendChild(chip);
    input.value = "";
    return;
  }
  // Tri-state toggle for regular tags
  const btn = e.target.closest(".sg-tag");
  if (!btn) return;
  const states = ["neutral", "yes", "no"];
  const next = states[(states.indexOf(btn.dataset.state) + 1) % 3];
  btn.dataset.state = next;
  const labelEl = btn.querySelector(".sg-tag-label");
  if (labelEl) {
    labelEl.textContent = next === "no" ? (btn.dataset.negLabel || labelEl.textContent) : (btn.dataset.posLabel || labelEl.textContent);
  }
});

// Allow Enter key to add custom cuisine in suggest form
sgTagsContainer.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.classList.contains("sg-cuisine-input")) {
    e.preventDefault();
    const addBtn = e.target.closest(".sg-cuisine-add-row").querySelector(".sg-cuisine-add-btn");
    if (addBtn) addBtn.click();
  }
});

const suggestForm = document.getElementById("suggest-form");
suggestForm.addEventListener("focusin", () => track("place_submission_started"), { once: true });
suggestForm.querySelectorAll("[required]").forEach((el) => {
  el.addEventListener("input", () => el.classList.remove("invalid"));
  if (el.tagName === "SELECT") el.addEventListener("change", () => el.classList.remove("invalid"));
});
// Also listen on fields that toggle required dynamically
sgNameInput.addEventListener("input", () => sgNameInput.classList.remove("invalid"));
sgGmapsInput.addEventListener("input", () => sgGmapsInput.classList.remove("invalid"));
document.getElementById("sg-eid-date").addEventListener("input", (e) => e.target.classList.remove("invalid"));

suggestForm.addEventListener("submit", async (e) => {
  e.preventDefault();

  // Hard-block: a signed-in-but-unverified password account never gets to
  // attach its identity to a submission — anonymous submission (this form's
  // own long-standing default) is completely unaffected. See
  // _promptVerifyEmailBlock()'s doc comment.
  const auth = await _getAuthModule();
  if (auth.getCachedAccount() && await auth.isCurrentUserUnverifiedPassword()) {
    await _promptVerifyEmailBlock(auth);
    return;
  }

  let hasEmpty = false;
  suggestForm.querySelectorAll("[required]").forEach((el) => {
    if (!el.value || !el.value.trim()) { el.classList.add("invalid"); hasEmpty = true; }
    else el.classList.remove("invalid");
  });
  if (hasEmpty) return;

  // Must have either a Google Maps link or pin coordinates
  const gmaps = document.getElementById("sg-gmaps").value.trim();
  const pinLat = sgLatInput.value.trim();
  const pinLng = sgLngInput.value.trim();
  if (!gmaps && !pinLat) {
    showToast("Location needed", "error", "Drop a pin or paste a Google Maps link.");
    return;
  }

  // Eid-specific: date is required
  if (_isSuggestEidType()) {
    const eidDateEl = document.getElementById("sg-eid-date");
    if (!eidDateEl.value.trim()) {
      eidDateEl.classList.add("invalid");
      showToast("Date required", "error", "Please set the Eid prayer date.");
      return;
    }
  }

  const submitBtn = document.getElementById("sg-submit");
  const btnOriginal = submitBtn.innerHTML;
  submitBtn.disabled = true;
  submitBtn.innerHTML = '<span class="btn-spinner"></span><span>Sending…</span>';

  const name = document.getElementById("sg-name").value.trim();
  const type = sgTypeSelect.value;
  const address = document.getElementById("sg-address").value.trim();
  const website = document.getElementById("sg-website").value.trim();
  const phone = document.getElementById("sg-phone").value.trim();
  const notes = document.getElementById("sg-notes").value.trim();

  if (!_hasExactlyOneRequiredTypeTag(type, sgTypeTagsContainer)) {
    showToast(`${_requiredTypeLabel(type) || "Type"} required`, "error", "Choose exactly one type.");
    document.getElementById("sg-type-tags-req")?.classList.remove("hide");
    submitBtn.disabled = false;
    submitBtn.innerHTML = btnOriginal;
    return;
  }

  const yesTags = [], noTags = [];
  sgTagsContainer.querySelectorAll(".sg-tag:not(.sg-tag-expand)").forEach((btn) => {
    const tagId = btn.dataset.tag;
    if (btn.dataset.state === "yes") yesTags.push(tagId);
    else if (btn.dataset.state === "no") noTags.push(tagId);
  });
  // Collect selected cuisine subtags
  sgTypeTagsContainer.querySelectorAll(".sg-subtag.active").forEach((btn) => {
    yesTags.push(btn.dataset.tag);
  });
  sgTagsContainer.querySelectorAll(".sg-subtag.active").forEach((btn) => {
    yesTags.push(btn.dataset.tag);
  });
  const tagsStr = [...yesTags, ...noTags.map(t => "!" + t)].join(",");

  // Collect any user-added custom grouped tags to persist to Tags lookup.
  const newCustomTags = [..._collectCustomTags(sgTypeTagsContainer), ..._collectCustomTags(sgTagsContainer)];
  const newCuisines = newCustomTags.filter((t) => t.type === "restaurant_cuisine").map(({ id, label }) => ({ id, label }));

  // Build payload — include pin lat/lng when available
  const isEidType = _isSuggestEidType();
  const sgHoursContainer = document.getElementById("sg-hours-container");
  const openingHours = isEidType ? null : _collectHoursFromForm(sgHoursContainer, "sg");
  const payload = { token: null, formType: isEidType ? "eid" : "new", name, type: isEidType ? "eid_prayer" : type, address, tags: tagsStr, gmaps, notes };
  if (website) payload.website = website;
  if (phone) payload.phone = phone;
  if (openingHours) payload.openingHours = openingHours;
  if (newCuisines.length) payload.newCuisines = newCuisines;
  if (newCustomTags.length) payload.newCustomTags = newCustomTags;
  if (pinLat && pinLng) {
    payload.pinLat = parseFloat(pinLat);
    payload.pinLng = parseFloat(pinLng);
  }
  if (isEidType) {
    payload.eidOrganizer = _eidSelectedOrgs.join(", ");
    payload.eidDate = document.getElementById("sg-eid-date").value.trim();
    // Normalize jamaat times: split by comma/space, ensure HH:MM format
    const rawJamaats = document.getElementById("sg-eid-jamaats").value.trim();
    payload.eidJamaats = rawJamaats
      .split(/[,;]+/)
      .map(t => t.trim())
      .filter(Boolean)
      .map(t => {
        const m = t.match(/^(\d{1,2})(?:[:.]?(\d{2}))?\s*(am|pm)?$/i);
        if (!m) return t;
        let h = parseInt(m[1], 10);
        const min = m[2] || "00";
        const ampm = (m[3] || "").toLowerCase();
        if (ampm === "pm" && h < 12) h += 12;
        if (ampm === "am" && h === 12) h = 0;
        return String(h).padStart(2, "0") + ":" + min;
      })
      .join(",");
  }

  try {
    const token = await getTurnstileToken(TURNSTILE_SITE_KEY, "suggest_place");
    payload.token = token;
    // Optional identity, only when signed in — mirrors reviews.js's
    // _resolveReviewIdentity() exactly. Anonymous submission must stay
    // byte-identical (no idToken key at all) when signed out. This was the
    // one piece of the "my submitted places" feature that never actually
    // got wired in: the backend (functions/api/submit.js) and Code.gs have
    // been ready to accept/store an emailHash since the feature shipped,
    // but this payload never included idToken at all — every submission,
    // signed in or not, landed with a blank emailHash column (reported bug:
    // Profile always showed "0 places added"/"0 edits" regardless of what
    // was actually submitted). `auth` was already resolved at the top of
    // this handler for the unverified-password hard-block check above.
    if (auth.getCachedAccount()) {
      const idToken = await auth.getIdToken();
      if (idToken) payload.idToken = idToken;
    }
    const res = await fetch("/api/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (data.success) {
      track("place_submission_completed", { category: String(type || "") });
      document.getElementById("suggest-form").reset();
      sgTypeSelect.classList.add("placeholder");
      clearPinLocation();
      renderSuggestTags();
      document.getElementById("sg-eid-fields").classList.add("hide");
      document.getElementById("sg-hours-section").classList.remove("hide");
      document.getElementById("sg-type-tags-section").classList.add("hide");
      document.getElementById("sg-tags-section").style.display = "none";
      _eidSelectedOrgs = [];
      _renderEidOrgChips();
      document.getElementById("suggest-overlay").classList.add("hide");
      setTimeout(() => showToast("Place submitted", "check", "It will appear after review."), 200);
    } else {
      showToast("Submission failed", "error", data.error || "Please try again.");
    }
  } catch (err) {
    console.error("Suggest form error:", err);
    showToast("Submission failed", "error", "Check your connection.");
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = btnOriginal;
  }
});

const edTypeSelect = document.getElementById("ed-type");
const edTypeTagsContainer = document.getElementById("ed-type-tags");
const edTagsContainer = document.getElementById("ed-tags");

function renderEditTags(type, existingTags) {
  type = _canonicalPlaceType(type);
  const hasRequiredType = Boolean(_requiredTypeGroup(type));
  document.getElementById("ed-type-tags-section")?.classList.toggle("hide", !hasRequiredType);
  edTypeTagsContainer.innerHTML = hasRequiredType ? _buildTypeTagsHTML(type, existingTags) : "";
  const selectedTypeTagId = _selectedTypeTagFromTags(type, existingTags) || _selectedTypeTagId(edTypeTagsContainer);
  edTagsContainer.innerHTML = selectedTypeTagId ? _buildOptionalTagsHTML(type, existingTags, selectedTypeTagId) : "";
  document.getElementById("ed-tags-section").style.display = selectedTypeTagId ? "" : "none";
}

function openEditOverlay(place) {
  _editOriginalPlace = place;
  document.getElementById("ed-place-id").value = place.id;
  document.getElementById("ed-name").value = place.name || "";
  document.getElementById("ed-address").value = place.address || "";
  document.getElementById("ed-website").value = place.website || "";
  document.getElementById("ed-phone").value = place.phone || "";
  document.getElementById("ed-notes").value = place.notes || "";
  edTypeSelect.value = _formPlaceType(place.type) || "space";
  renderEditTags(edTypeSelect.value, place.tags || {});
  _renderHoursForm(document.getElementById("ed-hours-container"), "ed", place.hours || null);
  document.getElementById("edit-overlay").classList.remove("hide");
}

edTypeSelect.addEventListener("change", () => renderEditTags(edTypeSelect.value, {}));

edTypeTagsContainer.addEventListener("click", (e) => {
  if (_handleTypeTagContainerClick(e, edTypeTagsContainer, edTypeSelect)) {
    const type = _canonicalPlaceType(edTypeSelect.value);
    const selectedTypeTagId = _selectedTypeTagId(edTypeTagsContainer);
    edTagsContainer.innerHTML = selectedTypeTagId ? _buildOptionalTagsHTML(type, {}, selectedTypeTagId) : "";
    document.getElementById("ed-tags-section").style.display = selectedTypeTagId ? "" : "none";
  }
});

edTypeTagsContainer.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.classList.contains("sg-cuisine-input")) {
    e.preventDefault();
    const addBtn = e.target.closest(".sg-cuisine-add-row").querySelector(".sg-cuisine-add-btn");
    if (addBtn) addBtn.click();
  }
});

edTagsContainer.addEventListener("click", (e) => {
  // Expand/collapse group (accordion: only one open at a time)
  const expandBtn = e.target.closest(".sg-tag-expand");
  if (expandBtn) {
    const parentId = expandBtn.dataset.expand;
    const panel = edTagsContainer.querySelector(`.sg-subtags[data-parent="${parentId}"]`);
    if (panel) {
      const opening = panel.classList.contains("shut");
      if (opening) {
        edTagsContainer.querySelectorAll(".sg-subtags:not(.shut)").forEach(other => {
          if (other === panel) return;
          other.classList.add("shut");
          const oid = other.dataset.parent;
          const otherBtn = edTagsContainer.querySelector(`.sg-tag-expand[data-expand="${oid}"]`);
          if (otherBtn) otherBtn.classList.remove("open");
        });
      }
      panel.classList.toggle("shut");
      expandBtn.classList.toggle("open");
    }
    return;
  }
  // Toggle subtag selection
  const subtag = e.target.closest(".sg-subtag");
  if (subtag) {
    const panel = subtag.closest(".sg-subtags");
    if (panel?.hasAttribute("data-exclusive") && !subtag.classList.contains("active")) {
      panel.querySelectorAll(".sg-subtag.active").forEach(s => s.classList.remove("active"));
    }
    subtag.classList.toggle("active");
    return;
  }
  // Add custom grouped tag (cuisine, service type, space type)
  const addBtn = e.target.closest(".sg-cuisine-add-btn");
  if (addBtn) {
    const row = addBtn.closest(".sg-cuisine-add-row");
    const input = row.querySelector(".sg-cuisine-input");
    const label = input.value.trim();
    if (!label) return;
    const parentId = addBtn.closest(".sg-subtags")?.dataset.parent || "";
    const conflict = _findTypeLabelConflict(parentId, label);
    if (conflict) {
      showToast("Type already exists", "error", `${conflict.label} is already a ${conflict.category} type.`);
      return;
    }
    const id = _customTagId(parentId, label);
    if (!id) return;
    const chips = addBtn.closest(".sg-subtags").querySelector(".sg-subtag-chips");
    // Check by ID
    if (chips.querySelector(`[data-tag="${id}"]`)) {
      chips.querySelector(`[data-tag="${id}"]`).classList.add("active");
      input.value = "";
      return;
    }
    // Check by label (case-insensitive) against all existing chips
    const labelLower = label.toLowerCase();
    const existing = [...chips.querySelectorAll(".sg-subtag")].find(
      (c) => c.textContent.trim().toLowerCase() === labelLower
    );
    if (existing) {
      existing.classList.add("active");
      input.value = "";
      return;
    }
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "sg-subtag active";
    chip.dataset.tag = id;
    chip.dataset.custom = "true";
    chip.dataset.label = label;
    chip.dataset.tagGroup = row.dataset.tagGroup || `${_canonicalPlaceType(edTypeSelect.value)}_${parentId}`;
    chip.textContent = label;
    chips.appendChild(chip);
    input.value = "";
    return;
  }
  // Tri-state toggle for regular tags
  const btn = e.target.closest(".sg-tag");
  if (!btn) return;
  const states = ["neutral", "yes", "no"];
  const next = states[(states.indexOf(btn.dataset.state) + 1) % 3];
  btn.dataset.state = next;
  const labelEl = btn.querySelector(".sg-tag-label");
  if (labelEl) {
    labelEl.textContent = next === "no" ? (btn.dataset.negLabel || labelEl.textContent) : (btn.dataset.posLabel || labelEl.textContent);
  }
});

// Allow Enter key to add custom cuisine in edit form
edTagsContainer.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.classList.contains("sg-cuisine-input")) {
    e.preventDefault();
    const addBtn = e.target.closest(".sg-cuisine-add-row").querySelector(".sg-cuisine-add-btn");
    if (addBtn) addBtn.click();
  }
});

document.getElementById("edit-close").addEventListener("click", () => {
  document.getElementById("edit-overlay").classList.add("hide");
});
document.getElementById("edit-overlay").addEventListener("click", (e) => {
  if (e.target === e.currentTarget) document.getElementById("edit-overlay").classList.add("hide");
});

document.getElementById("edit-form").addEventListener("submit", async (e) => {
  e.preventDefault();

  // Hard-block: see the identical check + full rationale on the new-place
  // submit handler above (same bug class, same fix).
  const auth = await _getAuthModule();
  if (auth.getCachedAccount() && await auth.isCurrentUserUnverifiedPassword()) {
    await _promptVerifyEmailBlock(auth);
    return;
  }

  const submitBtn = document.getElementById("ed-submit");
  const btnOriginal = submitBtn.innerHTML;
  submitBtn.disabled = true;
  submitBtn.innerHTML = '<span class="btn-spinner"></span><span>Sending…</span>';

  const placeId = document.getElementById("ed-place-id").value;
  const name = document.getElementById("ed-name").value.trim();
  const type = edTypeSelect.value;
  const address = document.getElementById("ed-address").value.trim();
  const website = document.getElementById("ed-website").value.trim();
  const phone = document.getElementById("ed-phone").value.trim();
  const notes = document.getElementById("ed-notes").value.trim();
  const gmaps = document.getElementById("ed-gmaps").value.trim();

  if (!_hasExactlyOneRequiredTypeTag(type, edTypeTagsContainer)) {
    showToast(`${_requiredTypeLabel(type) || "Type"} required`, "error", "Choose exactly one type.");
    document.getElementById("ed-type-tags-req")?.classList.remove("hide");
    submitBtn.disabled = false;
    submitBtn.innerHTML = btnOriginal;
    return;
  }

  const yesTags = [], noTags = [];
  edTagsContainer.querySelectorAll(".sg-tag:not(.sg-tag-expand)").forEach((btn) => {
    const tagId = btn.dataset.tag;
    if (btn.dataset.state === "yes") yesTags.push(tagId);
    else if (btn.dataset.state === "no") noTags.push(tagId);
  });
  // Collect selected cuisine subtags
  edTypeTagsContainer.querySelectorAll(".sg-subtag.active").forEach((btn) => {
    yesTags.push(btn.dataset.tag);
  });
  edTagsContainer.querySelectorAll(".sg-subtag.active").forEach((btn) => {
    yesTags.push(btn.dataset.tag);
  });
  const tagsStr = [...yesTags, ...noTags.map(t => "!" + t)].join(",");

  // Collect any user-added custom grouped tags to persist to Tags lookup.
  const newCustomTags = [..._collectCustomTags(edTypeTagsContainer), ..._collectCustomTags(edTagsContainer)];
  const newCuisines = newCustomTags.filter((t) => t.type === "restaurant_cuisine").map(({ id, label }) => ({ id, label }));

  const orig = _editOriginalPlace || {};
  const origType = _canonicalPlaceType(orig.type || "");
  const diffs = [];
  if (name && name !== orig.name) diffs.push(`Name: "${orig.name || ""}" → "${name}"`);
  if (type !== origType) {
    const oL = PLACE_CONFIG[orig.type]?.label || orig.type;
    const nL = PLACE_CONFIG[type]?.label || type;
    diffs.push(`Type: ${oL} → ${nL}`);
  }
  if (address && address !== orig.address) diffs.push(`Address: "${orig.address || ""}" → "${address}"`);
  if (gmaps) diffs.push("Maps link: added/updated");
  if (website !== (orig.website || "")) diffs.push(website ? `Website: "${orig.website || ""}" → "${website}"` : "Website removed");
  if (phone !== (orig.phone || "")) diffs.push(phone ? `Phone: "${orig.phone || ""}" → "${phone}"` : "Phone removed");
  if (notes !== (orig.notes || "")) {
    if (!orig.notes && notes) diffs.push(`Notes added: "${notes}"`);
    else if (orig.notes && !notes) diffs.push("Notes removed");
    else if (notes) diffs.push(`Notes: "${orig.notes}" → "${notes}"`);
  }
  if (type === origType) {
    const tagDiffs = [];
    // Check regular tags
    (tagsData[type] || []).forEach((t) => {
      if (tagsData[`${type}_${t.id}`]) return; // skip expandable parents
      const origVal = orig.tags?.[t.id];
      const origState = origVal === true ? "yes" : origVal === false ? "no" : "neutral";
      const newState = yesTags.includes(t.id) ? "yes" : noTags.includes(t.id) ? "no" : "neutral";
      if (origState !== newState) {
        const icon = { yes: "✓ has", no: "✗ missing", neutral: "? unset" };
        tagDiffs.push(`${t.label}: ${icon[origState]} → ${icon[newState]}`);
      }
    });
    // Check subtag changes (cuisine, halal_status, etc.)
    const displayTags = getDisplayTags(type);
    const baseIds = new Set((tagsData[type] || []).map(t => t.id));
    const groupSubtags = displayTags.filter((t) => !baseIds.has(t.id));
    groupSubtags.forEach((t) => {
      const wasSet = orig.tags?.[t.id] === true;
      const isSet = yesTags.includes(t.id);
      if (wasSet && !isSet) tagDiffs.push(`${t.label}: removed`);
      else if (!wasSet && isSet) tagDiffs.push(`${t.label}: added`);
    });
    if (tagDiffs.length) diffs.push(`Tags: ${tagDiffs.join(" | ")}`);
  } else if (yesTags.length || noTags.length) {
    diffs.push(`Tags (new type): ${tagsStr}`);
  }
  const changesSummary = diffs.length ? diffs.join("\n") : "(no changes detected)";

  const edHoursContainer = document.getElementById("ed-hours-container");
  const editOpeningHours = _collectHoursFromForm(edHoursContainer, "ed");

  try {
    const token = await getTurnstileToken(TURNSTILE_SITE_KEY, "edit_place");
    const editPayload = { token, formType: "edit", placeId, name, type, address, tags: tagsStr, gmaps, notes, changesSummary, newCuisines: newCuisines.length ? newCuisines : undefined, newCustomTags: newCustomTags.length ? newCustomTags : undefined };
    if (website) editPayload.website = website;
    if (phone) editPayload.phone = phone;
    if (editOpeningHours) editPayload.openingHours = editOpeningHours;
    // Optional identity, only when signed in — see the identical fix + full
    // rationale on the new-place submit handler just above (same bug, same
    // fix, this was the "edits" half of "0 places added"/"0 edits"). `auth`
    // was already resolved at the top of this handler for the
    // unverified-password hard-block check above.
    if (auth.getCachedAccount()) {
      const idToken = await auth.getIdToken();
      if (idToken) editPayload.idToken = idToken;
    }
    const res = await fetch("/api/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(editPayload),
    });
    const data = await res.json();
    if (data.success) {
      track("place_reported", { place_id: placeId, category: String(type || "") });
      document.getElementById("edit-overlay").classList.add("hide");
      setTimeout(() => showToast("Edit submitted", "check", "It will appear after review."), 200);
    } else {
      showToast("Submission failed", "error", data.error || "Please try again.");
    }
  } catch (err) {
    console.error("Edit form error:", err);
    showToast("Submission failed", "error", "Check your connection.");
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = btnOriginal;
  }
});

// ── My submitted places/edits + submission-status notifications ────────────
// (docs/ACCOUNTS_AND_REDESIGN_PLAN.md Phase 2/3/6). Firebase-only, no
// anonymous variant — mirrors reviews.js's fetchMyReviews() exactly: same
// getCachedAccount()/getIdToken() guard shape, same silent-empty-array
// failure mode on any network/server error, same POST-body convention. These
// two fetches return an empty list gracefully until Phase 6's Code.gs
// `my-submitted-places`/`my-submitted-edits` actions are deployed — that's
// expected, not a bug, during this development window.

// auth.js is dynamically imported (never a static top-level import) so its
// heavy Firebase CDN modules stay lazy — matching reviews.js/account-sync.js.
let _authModulePromise = null;
function _getAuthModule() {
  if (!_authModulePromise) _authModulePromise = import("./auth.js");
  return _authModulePromise;
}

/**
 * Hard-block a new-place/edit submission and offer to resend the
 * verification email — used when the currently signed-in user is a
 * password-provider account whose email isn't verified yet (see
 * src/auth.js's isCurrentUserUnverifiedPassword()). Both submission forms
 * fully support anonymous submission (no idToken at all) by design, so this
 * only ever fires for a user who chose to stay signed in with an unverified
 * account — signing out (or verifying) lets the exact same submission
 * through immediately. Reuses utils.js's showConfirmDialog(), this
 * codebase's one existing modal-dialog pattern for a consequential action,
 * rather than inventing a new blocking-overlay component for these two
 * forms (which, unlike reviews.js, have no pre-existing sign-in-gate
 * scaffolding to extend).
 * @param {Object} auth - the already-loaded src/auth.js module namespace
 * @returns {Promise<void>}
 */
async function _promptVerifyEmailBlock(auth) {
  const email = auth.getCachedAccount()?.email || "your email address";
  const wantsResend = await showConfirmDialog({
    title: "Verify your email to continue",
    message: `We sent a verification link to ${email}. Verify it, then submit again — or resend the link now.`,
    confirmLabel: "Resend email",
    cancelLabel: "Cancel",
    icon: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>`,
  });
  if (!wantsResend) return;
  const result = await auth.resendVerificationEmail();
  if (result.success) {
    showToast("Verification email sent", "check", "Check your inbox and spam folder");
  } else {
    showToast("Could not resend", "error", "Please try again in a moment.");
  }
}

// Namespaced localStorage cache of each submission kind's last-seen
// {id, name, status} snapshot, used by diffSubmissionStatuses()/
// updateSubmissionStatusCache() below to detect pending→live (or
// pending→anything-else) transitions between Profile-page loads.
const STORAGE_KEY_SUBMISSION_STATUS = "hf_submission_status_v1";

/**
 * Fetch every new-place submission made by the signed-in user. Signed-out
 * users get an empty list. Response shape is defensive about the exact key
 * name the backend settles on (`submissions` is the documented contract;
 * `places` is accepted as a fallback) since Phase 6's Code.gs deploy hasn't
 * landed yet — never throws, always resolves to an array.
 * @returns {Promise<{submissions: Array<{id: string, name: string, status: string, submittedAt?: string}>}>}
 */
export async function fetchMySubmittedPlaces() {
  const auth = await _getAuthModule();
  if (!auth.getCachedAccount()) return { submissions: [] };
  const idToken = await auth.getIdToken();
  if (!idToken) return { submissions: [] };

  try {
    const res = await fetch("/api/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ formType: "new", action: "my-submitted-places", idToken }),
    });
    const result = await res.json();
    const list = Array.isArray(result.submissions) ? result.submissions : Array.isArray(result.places) ? result.places : [];
    return { submissions: list };
  } catch {
    return { submissions: [] };
  }
}

/**
 * Fetch every edit submission made by the signed-in user. Same guard shape
 * and defensive response handling as fetchMySubmittedPlaces() above.
 * @returns {Promise<{submissions: Array<{id: string, name: string, status: string, submittedAt?: string}>}>}
 */
export async function fetchMySubmittedEdits() {
  const auth = await _getAuthModule();
  if (!auth.getCachedAccount()) return { submissions: [] };
  const idToken = await auth.getIdToken();
  if (!idToken) return { submissions: [] };

  try {
    const res = await fetch("/api/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ formType: "edit", action: "my-submitted-edits", idToken }),
    });
    const result = await res.json();
    const list = Array.isArray(result.submissions) ? result.submissions : Array.isArray(result.edits) ? result.edits : [];
    return { submissions: list };
  } catch {
    return { submissions: [] };
  }
}

/**
 * Read the last-persisted "last seen status" snapshot for one submission
 * kind, for use as diffSubmissionStatuses()'s `previousList` argument. Empty
 * array if nothing has been cached yet (first-ever check) or on any parse
 * failure.
 * @param {"new"|"edit"} kind
 * @returns {Array<{id: string, name?: string, status: string}>}
 */
export function getSubmissionStatusCache(kind) {
  try {
    const all = JSON.parse(localStorage.getItem(STORAGE_KEY_SUBMISSION_STATUS) || "{}");
    return Array.isArray(all[kind]) ? all[kind] : [];
  } catch {
    return [];
  }
}

/**
 * Compare a previous {id,status} snapshot against a freshly-fetched
 * submissions list and report every transition away from "pending" (not just
 * to "live" — any status change from "pending" is reported, future-proofing
 * against a possible explicit "rejected" status Phase 6 may or may not add).
 * Pure comparison only — does not read or write localStorage itself. Callers
 * should diff first, show toasts for the result, and only then call
 * updateSubmissionStatusCache() to persist the new snapshot, so a
 * toast-display failure can never silently lose a detected transition.
 * @param {Array<{id: string, name?: string, status: string}>} previousList
 * @param {Array<{id: string, name?: string, status: string}>} currentList
 * @returns {Array<{id: string, name: string, oldStatus: string, newStatus: string}>}
 */
export function diffSubmissionStatuses(previousList, currentList) {
  if (!Array.isArray(previousList) || !Array.isArray(currentList)) return [];
  const prevStatusById = new Map(previousList.map((s) => [s.id, s.status]));
  const changes = [];
  for (const item of currentList) {
    const oldStatus = prevStatusById.get(item.id);
    if (oldStatus && oldStatus === "pending" && item.status && item.status !== oldStatus) {
      changes.push({ id: item.id, name: item.name || "", oldStatus, newStatus: item.status });
    }
  }
  return changes;
}

/**
 * Persist the given submissions list as the new "last seen status" snapshot
 * for one submission kind, for future diffSubmissionStatuses() calls. Call
 * this only after the caller has finished displaying toasts for a diff —
 * never atomically with the diff itself (see diffSubmissionStatuses() above).
 * @param {"new"|"edit"} kind
 * @param {Array<{id: string, name?: string, status: string}>} currentList
 * @returns {void}
 */
export function updateSubmissionStatusCache(kind, currentList) {
  try {
    const all = JSON.parse(localStorage.getItem(STORAGE_KEY_SUBMISSION_STATUS) || "{}");
    all[kind] = Array.isArray(currentList)
      ? currentList.map((s) => ({ id: s.id, name: s.name, status: s.status }))
      : [];
    localStorage.setItem(STORAGE_KEY_SUBMISSION_STATUS, JSON.stringify(all));
  } catch {
    /* localStorage unavailable (private browsing quota, etc.) — non-fatal */
  }
}

// ── Event Submission Form ────────────────────────────────────────────────────
const _eventOverlay = document.getElementById("event-overlay");
const _eventForm = document.getElementById("event-form");

document.getElementById("event-close").addEventListener("click", () => {
  clearPhoneWindowState();
  _eventOverlay.classList.add("hide");
});
_eventOverlay.addEventListener("click", (e) => {
  if (e.target === e.currentTarget) {
    clearPhoneWindowState();
    _eventOverlay.classList.add("hide");
  }
});

// ── Location toggle: existing directory place vs geocoded vs custom location ─
let _evLocationMode = "existing"; // "existing" | "geocoded" | "custom"
let _evSelectedPlaceId = "";
let _evGeocodedLocation = null; // { name, address, lat, lng } from an OSM/Digitransit pick
let _evSelectedOrganizerPlaceId = "";

// ── Schedule toggle: one-time vs recurring ───────────────────────────────────
let _evScheduleMode = "oneTime";

// Recurring form state
let _evFrequency = "";
let _evDaysOfWeek = new Set();
let _evMonthlyType = "date";
let _evMonthDates = new Set();
let _evOrdinals = new Set();
let _evMonthlyDows = new Set();

/** Build chip HTML for a list of options (single-select). */
function _buildChipSet(options, containerSelector, activeValue) {
  const el = _eventOverlay.querySelector(containerSelector);
  if (!el) return;
  el.innerHTML = options.map((o) =>
    `<button type="button" class="ev-sched-chip${o.value === String(activeValue) ? " active" : ""}" data-value="${o.value}">${esc(o.label)}</button>`
  ).join("");
}

/** Single-letter day initials for the compact circular picker. */
const _DAY_INITIALS = ["S", "M", "T", "W", "T", "F", "S"];

/** Populate the circular day-of-week buttons (multi-select via Set). */
function _buildDayChips(container, activeSet) {
  const el = typeof container === "string" ? _eventOverlay.querySelector(container) : container;
  if (!el) return;
  el.innerHTML = DAY_NAMES_SHORT.map((name, i) =>
    `<button type="button" class="ev-day-btn${activeSet.has(i) ? " active" : ""}" data-value="${i}" title="${esc(name)}">${_DAY_INITIALS[i]}</button>`
  ).join("");
}

/** Populate month-date buttons 1-31 in a 7-column grid (multi-select). */
function _buildMonthDateChips() {
  const el = _eventOverlay.querySelector(".ev-mdate-grid");
  if (!el) return;
  el.innerHTML = Array.from({ length: 31 }, (_, i) => i + 1).map((d) =>
    `<button type="button" class="ev-mdate-btn${_evMonthDates.has(d) ? " active" : ""}" data-value="${d}">${d}</button>`
  ).join("");
}

/** Populate ordinal pill buttons (multi-select via Set). */
function _buildOrdinalChips() {
  const el = _eventOverlay.querySelector(".ev-ord-row");
  if (!el) return;
  el.innerHTML = ORDINAL_OPTIONS.map((o) =>
    `<button type="button" class="ev-ord-btn${_evOrdinals.has(+o.value) ? " active" : ""}" data-value="${o.value}">${esc(o.label)}</button>`
  ).join("");
}

/** Update the recurrence preview text. */
function _updateRecurrencePreview() {
  const preview = document.getElementById("ev-recurrence-preview");
  if (!preview) return;
  if (!_evFrequency) { preview.classList.add("hide"); return; }
  const pattern = _buildCurrentPattern();
  if (!pattern) { preview.classList.add("hide"); return; }
  const label = formatRecurrence(pattern);
  const nd = nextOccurrence(pattern);
  const nextStr = nd ? ` · Next: ${nd.toLocaleDateString("en-GB", { weekday: "short", month: "short", day: "numeric" })}` : "";
  preview.textContent = label + nextStr;
  preview.classList.remove("hide");
}

/** Build the structured pattern from current form state. */
function _buildCurrentPattern() {
  switch (_evFrequency) {
    case "daily":
      return buildPattern("daily");
    case "weekly":
      return _evDaysOfWeek.size ? buildPattern("weekly", { days: [..._evDaysOfWeek] }) : null;
    case "biweekly": {
      const anchor = document.getElementById("ev-anchor-date")?.value || undefined;
      return _evDaysOfWeek.size ? buildPattern("biweekly", { days: [..._evDaysOfWeek], anchor }) : null;
    }
    case "monthly":
      if (_evMonthlyType === "date") {
        return _evMonthDates.size ? buildPattern("monthly", { monthlyType: "date", monthDates: [..._evMonthDates] }) : null;
      }
      return (_evOrdinals.size && _evMonthlyDows.size)
        ? buildPattern("monthly", { monthlyType: "day", ordinals: [..._evOrdinals], days: [..._evMonthlyDows] })
        : null;
    default:
      return null;
  }
}

/** Show/hide fields based on frequency. */
function _syncRecurringFields({ animate = true } = {}) {
  const dayPicker = document.getElementById("ev-day-picker");
  const monthlyOpts = document.getElementById("ev-monthly-opts");
  const biweeklyAnchor = document.getElementById("ev-biweekly-anchor");
  const card = document.getElementById("event-card");

  const update = () => {
    dayPicker?.classList.toggle("hide", !["weekly", "biweekly"].includes(_evFrequency));
    monthlyOpts?.classList.toggle("hide", _evFrequency !== "monthly");
    biweeklyAnchor?.classList.toggle("hide", _evFrequency !== "biweekly");

    // Monthly sub-fields
    const monthDatePicker = document.getElementById("ev-monthly-date-picker");
    const monthDayPicker = document.getElementById("ev-monthly-day-picker");
    if (_evFrequency === "monthly") {
      monthDatePicker?.classList.toggle("hide", _evMonthlyType !== "date");
      monthDayPicker?.classList.toggle("hide", _evMonthlyType !== "day");
    }

    _updateRecurrencePreview();
  };

  if (!animate) {
    update();
    return;
  }
  _animateWindowCardHeight(card, update);
}

/** Initialize all recurring event form chips. */
function _initRecurringFormChips() {
  // Frequency segmented bar
  const freqContainer = document.getElementById("ev-freq-chips");
  if (freqContainer) {
    freqContainer.innerHTML = FREQUENCY_OPTIONS.map((o) =>
      `<button type="button" class="ev-seg-btn" data-value="${o.value}">${esc(o.label)}</button>`
    ).join("");
  }

  // Reset state
  _evFrequency = "";
  _evDaysOfWeek = new Set();
  _evMonthlyType = "date";
  _evMonthDates = new Set();
  _evOrdinals = new Set();
  _evMonthlyDows = new Set();

  // Day circles (weekly/biweekly)
  _buildDayChips(".ev-day-ring:not(.ev-monthly-day-dow)", _evDaysOfWeek);

  // Month date grid
  _buildMonthDateChips();

  // Ordinal pills
  _buildOrdinalChips();

  // Monthly day-of-week circles
  _buildDayChips(".ev-monthly-day-dow", _evMonthlyDows);

  // Reset monthly toggle
  _eventOverlay.querySelectorAll(".ev-mtog").forEach((c) => c.classList.remove("active"));
  _eventOverlay.querySelector('.ev-mtog[data-value="date"]')?.classList.add("active");
}

// Main schedule toggle (one-time / recurring)
_eventOverlay.querySelector(".ev-schedule-chips")?.addEventListener("click", (e) => {
  const chip = e.target.closest(".ev-sched-chip");
  if (!chip) return;
  _animateWindowCardHeight(chip, () => {
    _eventOverlay.querySelectorAll(".ev-schedule-chips .ev-sched-chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    _evScheduleMode = chip.dataset.value;
    const isRecurring = _evScheduleMode === "recurring";
    document.getElementById("ev-onetime-fields").classList.toggle("hide", isRecurring);
    document.getElementById("ev-recurring-fields").classList.toggle("hide", !isRecurring);
  });
});

// Frequency segmented bar clicks
document.getElementById("ev-freq-chips")?.addEventListener("click", (e) => {
  const btn = e.target.closest(".ev-seg-btn");
  if (!btn) return;
  document.querySelectorAll("#ev-freq-chips .ev-seg-btn").forEach((c) => c.classList.remove("active"));
  btn.classList.add("active");
  _evFrequency = btn.dataset.value;
  _syncRecurringFields();
});

// Day-of-week circular buttons (weekly/biweekly) — toggle multi-select
document.getElementById("ev-day-picker")?.addEventListener("click", (e) => {
  const btn = e.target.closest(".ev-day-btn");
  if (!btn) return;
  const val = +btn.dataset.value;
  if (_evDaysOfWeek.has(val)) {
    _evDaysOfWeek.delete(val);
    btn.classList.remove("active");
  } else {
    _evDaysOfWeek.add(val);
    btn.classList.add("active");
  }
  _animateWindowCardHeight(btn, _updateRecurrencePreview);
});

// Monthly toggle (Date / Day)
_eventOverlay.querySelector(".ev-monthly-toggle")?.addEventListener("click", (e) => {
  const btn = e.target.closest(".ev-mtog");
  if (!btn) return;
  _eventOverlay.querySelectorAll(".ev-mtog").forEach((c) => c.classList.remove("active"));
  btn.classList.add("active");
  _evMonthlyType = btn.dataset.value;
  _syncRecurringFields();
});

// Month date grid buttons (1-31) — toggle multi-select
_eventOverlay.querySelector(".ev-mdate-grid")?.addEventListener("click", (e) => {
  const btn = e.target.closest(".ev-mdate-btn");
  if (!btn) return;
  const val = +btn.dataset.value;
  if (_evMonthDates.has(val)) {
    _evMonthDates.delete(val);
    btn.classList.remove("active");
  } else {
    _evMonthDates.add(val);
    btn.classList.add("active");
  }
  _animateWindowCardHeight(btn, _updateRecurrencePreview);
});

// Ordinal pill buttons (1st, 2nd, …, Last) — toggle multi-select
_eventOverlay.querySelector(".ev-ord-row")?.addEventListener("click", (e) => {
  const btn = e.target.closest(".ev-ord-btn");
  if (!btn) return;
  const val = +btn.dataset.value;
  if (_evOrdinals.has(val)) {
    _evOrdinals.delete(val);
    btn.classList.remove("active");
  } else {
    _evOrdinals.add(val);
    btn.classList.add("active");
  }
  _animateWindowCardHeight(btn, _updateRecurrencePreview);
});

// Monthly day-of-week circular buttons — toggle multi-select
_eventOverlay.querySelector(".ev-monthly-day-dow")?.addEventListener("click", (e) => {
  const btn = e.target.closest(".ev-day-btn");
  if (!btn) return;
  const val = +btn.dataset.value;
  if (_evMonthlyDows.has(val)) {
    _evMonthlyDows.delete(val);
    btn.classList.remove("active");
  } else {
    _evMonthlyDows.add(val);
    btn.classList.add("active");
  }
  _animateWindowCardHeight(btn, _updateRecurrencePreview);
});

// Biweekly anchor date change
document.getElementById("ev-anchor-date")?.addEventListener("change", (e) => {
  _animateWindowCardHeight(e.target, _updateRecurrencePreview);
});

// ── Form submission ──────────────────────────────────────────────────────────
_eventForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const locSearchInput = document.getElementById("ev-loc-search");
  const locationNameInput = document.getElementById("ev-location-name");
  const locationGmapsInput = document.getElementById("ev-location-gmaps");
  const orgSearchInput = document.getElementById("ev-org-search");
  const titleInput = document.getElementById("ev-title");
  const isExistingLocation = _evLocationMode === "existing";
  const isGeocodedLocation = _evLocationMode === "geocoded";
  const isCustomLocation = _evLocationMode === "custom";
  const placeId = isExistingLocation ? _evSelectedPlaceId : "";
  const locationName = isGeocodedLocation
    ? (_evGeocodedLocation?.name || "")
    : isCustomLocation
      ? locationNameInput.value.trim()
      : "";
  const locationGmapsLink = isCustomLocation ? locationGmapsInput.value.trim() : "";
  const locationLat = isGeocodedLocation ? _evGeocodedLocation?.lat : "";
  const locationLng = isGeocodedLocation ? _evGeocodedLocation?.lng : "";
  const locationAddress = isGeocodedLocation ? (_evGeocodedLocation?.address || "") : "";
  const organizerPlaceId = _evSelectedOrganizerPlaceId;
  const organizerName = orgSearchInput.value.trim();
  const title = titleInput.value.trim();

  // Validate required
  let valid = true;
  if (isExistingLocation && !placeId) { locSearchInput.classList.add("invalid"); valid = false; }
  if (isCustomLocation && !locationGmapsLink) { locationGmapsInput.classList.add("invalid"); valid = false; }
  if (!title) { titleInput.classList.add("invalid"); valid = false; }

  const isRecurring = _evScheduleMode === "recurring";

  // One-time: date is mandatory
  const dateInput = document.getElementById("ev-date");
  if (!isRecurring && !dateInput.value) {
    dateInput.classList.add("invalid");
    valid = false;
  }

  // Recurring: must have a valid frequency selected
  if (isRecurring) {
    if (!_evFrequency) {
      showToast("Select a frequency", "error");
      valid = false;
    } else if (["weekly", "biweekly"].includes(_evFrequency) && !_evDaysOfWeek.size) {
      showToast("Select at least one day", "error");
      valid = false;
    } else if (_evFrequency === "monthly" && _evMonthlyType === "date" && !_evMonthDates.size) {
      showToast("Select at least one date", "error");
      valid = false;
    } else if (_evFrequency === "monthly" && _evMonthlyType === "day" && (!_evOrdinals.size || !_evMonthlyDows.size)) {
      showToast("Select which week and day", "error");
      valid = false;
    }
  }

  if (!valid) return;

  const submitBtn = document.getElementById("ev-submit");
  const btnOriginal = submitBtn.innerHTML;
  submitBtn.disabled = true;
  submitBtn.innerHTML = `<span class="btn-spinner"></span>`;

  const recurrencePattern = isRecurring ? (_buildCurrentPattern() || "") : "";

  // Build changes summary for edit mode
  let changesSummary = "";
  if (_eventEditMode && _eventEditOriginal) {
    const orig = _eventEditOriginal;
    const diffs = [];
    if (title !== (orig.title || "")) diffs.push(`Title: "${orig.title || ""}" → "${title}"`);
    if (placeId !== (orig.placeId || "") || locationName !== (orig.locationName || "") || locationGmapsLink !== (orig.locationGmapsLink || "") || locationLat !== (orig.lat ?? "") || locationLng !== (orig.lng ?? "")) {
      diffs.push(`Location changed`);
    }
    if (organizerPlaceId !== (orig.organizerPlaceId || "") || organizerName !== (orig.organizerName || "")) {
      diffs.push(organizerName ? `Organizer changed` : `Organizer removed`);
    }
    const newDesc = document.getElementById("ev-desc").value.trim();
    if (newDesc !== (orig.description || "")) diffs.push(newDesc ? `Description updated` : `Description removed`);
    const newDate = isRecurring ? "" : dateInput.value;
    if (newDate !== (orig.date || "")) diffs.push(`Date: "${orig.date || ""}" → "${newDate}"`);
    const newTime = document.getElementById("ev-time").value;
    if (newTime !== (orig.time || "")) diffs.push(`Time: "${orig.time || ""}" → "${newTime}"`);
    const newEndTime = document.getElementById("ev-end-time").value;
    if (newEndTime !== (orig.endTime || "")) diffs.push(`End time: "${orig.endTime || ""}" → "${newEndTime}"`);
    const wasRecurring = !!orig.recurring;
    if (isRecurring !== wasRecurring) diffs.push(`Schedule: ${wasRecurring ? "recurring" : "one-time"} → ${isRecurring ? "recurring" : "one-time"}`);
    if (isRecurring && recurrencePattern !== (orig.recurrence || "")) diffs.push(`Recurrence pattern changed`);
    const newUrl = document.getElementById("ev-url").value.trim();
    if (newUrl !== (orig.url || "")) diffs.push(newUrl ? `URL updated` : `URL removed`);
    changesSummary = diffs.length ? diffs.join("\n") : "(no changes detected)";
  }

  const isEditMode = _eventEditMode && _eventEditOriginal;
  const payload = {
    token: null,
    formType: isEditMode ? "event-edit" : "event",
    placeId,
    locationName,
    locationGmapsLink,
    locationLat,
    locationLng,
    locationAddress,
    organizerName,
    organizerPlaceId,
    title,
    description: document.getElementById("ev-desc").value.trim(),
    eventDate: isRecurring ? "" : dateInput.value,
    eventTime: document.getElementById("ev-time").value,
    endTime: document.getElementById("ev-end-time").value,
    recurring: isRecurring,
    recurrencePattern,
    url: document.getElementById("ev-url").value.trim(),
  };
  if (isEditMode) {
    payload.eventId = _eventEditOriginal.id;
    payload.changesSummary = changesSummary;
  }

  try {
    const token = await getTurnstileToken(TURNSTILE_SITE_KEY, isEditMode ? "edit_event" : "submit_event");
    payload.token = token;
    const res = await fetch("/api/submit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (data.success) {
      _eventForm.reset();
      _eventEditMode = false;
      _eventEditOriginal = null;
      clearPhoneWindowState();
      _eventOverlay.classList.add("hide");
      const msg = isEditMode ? "Edit submitted" : "Event submitted";
      setTimeout(() => showToast(msg, "check", "It will appear after review."), 200);
    } else {
      showToast("Submission failed", "error", data.error || "Please try again.");
    }
  } catch (err) {
    console.error("Event form error:", err);
    showToast("Submission failed", "error", "Check your connection.");
  } finally {
    submitBtn.disabled = false;
    submitBtn.innerHTML = btnOriginal;
  }
});

// Clear invalid state on input
_eventForm.querySelectorAll("input, select, textarea").forEach((el) => {
  el.addEventListener("input", () => el.classList.remove("invalid"));
  if (el.tagName === "SELECT") el.addEventListener("change", () => el.classList.remove("invalid"));
});
