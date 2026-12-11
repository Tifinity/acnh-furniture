const $ = id => document.getElementById(id);
const esc = escapeText;
const BUILTIN = JSON.parse($("catalog").textContent);
const STORAGE_KEY = "acnh-furniture:owned:v1";
const DB_NAME = "acnh-furniture-catalog";
const dataInputs = ["ownership", "version", "size", "channel", "theme", "sort"];
const phone = matchMedia("(max-width: 760px)");
const phoneSelects = [...document.querySelectorAll("[data-phone-filter]")];
const option = (value, label, selected = false) => `<option value="${esc(value)}"${selected ? " selected" : ""}>${esc(label)}</option>`;
const CATEGORY_ICON = {
  "": "FtrIcon/RugOtherLeafM00.png",
  furniture: "FtrIcon/FtrWoodenBedW_Remake_0_0.png",
  small: "FtrIcon/FtrCoffeecup_Remake_0_0.png",
  wall: "FtrIcon/FtrCuteClockW_Remake_0_0.png",
  ceiling: "FtrIcon/FtrChandelierRetroCeilingL_Remake_0_0.png",
  wallpaper: "FtrIcon/RoomTexWallFlower03.png",
  flooring: "FtrIcon/RoomTexFloorParquetArt00.png",
  rug: "FtrIcon/RugRoundLaceM00.png",
  clothing: "FtrIcon/TopsTexTopYshirtsHNookgreen0.png",
  fossils: "FtrIcon/FtrFossilAmmonoidea.png",
  creatures: "BookFishIcon/FishKumanomi.png",
  fish: "BookFishIcon/FishKumanomi.png",
  insects: "BookInsectIcon/InsectMorufuocho.png",
  sea: "BookDiveFishIcon/DiveFishHotate.png",
  plants: "GardeningIcon/PltSuzuran2.png",
};

function updateFilterCount() {
  const count = [filters.ownership, filters.version, filters.size, filters.channel, filters.theme].filter(Boolean).length
    + (filters.colors.size ? 1 : 0);
  const badge = $("filter-active-count");
  if (badge) {
    badge.hidden = count === 0;
    badge.textContent = String(count);
  }
  const reset = $("reset");
  if (reset) reset.toggleAttribute("data-has-filters", count > 0 || Boolean(filters.category) || Boolean(filters.query));
}

function readOwned(value) {
  if (value?.schema !== 1 || !Array.isArray(value.variants) || value.variants.length > 150000 ||
      !value.variants.every(pair => Array.isArray(pair) && pair.length === 2 &&
        pair.every(key => typeof key === "string" && key.length > 0 && key.length <= 300))) {
    throw new Error("拥有记录格式有误。");
  }
  return new Set(value.variants.map(pair => JSON.stringify(pair)));
}

let owned = new Set();
try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) owned = readOwned(JSON.parse(saved));
} catch {}

let pack = BUILTIN;
let byId = new Map();
let index = [];
let selectedData = null;
let detailState = null;
let page = 1;
const filters = { query: "", category: "", version: "", size: "", channel: "", theme: "", ownership: "", sort: "name", colors: new Set() };

function dataStorage(mode, value) {
  return new Promise((resolve, reject) => {
    let request;
    try { request = indexedDB.open(DB_NAME, 1); }
    catch (error) { reject(error); return; }
    request.onupgradeneeded = () => request.result.createObjectStore("data");
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("另一个页面占用了图鉴数据库。"));
    request.onsuccess = () => {
      const db = request.result;
      const reading = mode === "get";
      const tx = db.transaction("data", reading ? "readonly" : "readwrite");
      const table = tx.objectStore("data");
      const dbRequest = reading ? table.get("active") : mode === "put" ? table.put(value, "active") : table.delete("active");
      tx.oncomplete = () => {
        db.close();
        resolve(dbRequest.result);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error || dbRequest.error);
      };
    };
  });
}

function syncPhoneFilters() {
  for (const select of phoneSelects) {
    const key = select.dataset.phoneFilter;
    const value = filters[key];
    const active = key === "sort" ? value !== "name" : Boolean(value);
    select.value = value;
    const label = select.parentElement;
    label.toggleAttribute("data-active", active);
    label.firstElementChild.textContent = active ? select.selectedOptions[0]?.textContent || select.dataset.label : select.dataset.label;
  }
  const color = $("phone-color-toggle");
  color.toggleAttribute("data-active", filters.colors.size > 0);
  color.firstElementChild.textContent = filters.colors.size ? `颜色 ${filters.colors.size}` : "颜色";
  updateFilterCount();
}

function applyFilter(key, value) {
  if (filters[key] === value) return;
  filters[key] = value;
  if (key === "category") {
    for (const chip of $("categories").querySelectorAll("button")) {
      chip.setAttribute("aria-pressed", String(chip.dataset.category === value));
    }
  } else {
    $(key).value = value;
    if (key === "ownership") updateOwnedBadge();
  }
  syncPhoneFilters();
  page = 1;
  renderResults(true);
}

function placePhoneControls() {
  const search = $("search-form");
  const wishlistButton = $("wishlist-open");
  const colorOptions = $("colors");
  const focused = document.activeElement;
  if (phone.matches) {
    $("phone-search-dock").append(search, wishlistButton);
    $("phone-color-options").append(colorOptions);
  } else {
    const menu = $("phone-color-menu");
    if (menu.hidePopover && menu.matches(":popover-open")) menu.hidePopover();
    $("desktop-search").append(search);
    $("desktop-actions").insertBefore(wishlistButton, $("owned-open"));
    $("desktop-color-options").append(colorOptions);
  }
  $("query").placeholder = phone.matches ? "搜索物品" : "搜索简中、英文、日文名称";
  if (focused === $("query") || focused === wishlistButton) focused.focus({ preventScroll: true });
  positionPhoneDock();
}

function positionPhoneDock() {
  const viewport = window.visualViewport;
  const editing = phone.matches && document.activeElement === $("query");
  const inset = editing && viewport && viewport.scale === 1
    ? Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)) : 0;
  $("phone-search-dock").style.setProperty("--keyboard-inset", `${inset}px`);
}

function setPack(newPack, imported = false) {
  pack = newPack;
  byId = new Map(pack.items.map(item => [item.id, item]));
  index = makeIndex(pack.items);
  const groups = new Map();
  const sizes = new Set();
  const channels = new Set();
  const versions = new Set();
  const themes = new Set();
  for (const item of pack.items) {
    const category = filterCategory(item);
    groups.set(category, (groups.get(category) ?? 0) + 1);
    if (item.size) sizes.add(sizeText(item));
    versions.add(item.version);
    item.offers.forEach(offer => channels.add(offer.channel));
    item.themes.forEach(theme => themes.add(theme));
  }
  const fill = (id, all, entries) => {
    if (!entries.some(([value]) => value === filters[id])) filters[id] = "";
    $(id).innerHTML = option("", all) + entries.map(([value, label]) => option(value, label, value === filters[id])).join("");
  };
  const releases = [...versions].sort((first, second) => versionOrder.compare(second, first));
  const branches = [...new Set(releases.map(version => version.split(".").slice(0, 2).join(".")))];
  fill("version", "全部版本", [
    ...branches.map(branch => [branch, branch + " 系列新增"]),
    ...releases.map(version => [version, "仅 " + version + " 新增"]),
  ]);
  fill("size", "全部尺寸", [...sizes].sort(versionOrder.compare).map(value => [value, value]));
  fill("channel", "全部渠道", Object.entries(CHANNEL).filter(([channel]) => channels.has(channel)));
  fill("theme", "全部主题", [...themes].sort(zhOrder.compare).map(theme => [theme, theme]));
  if (!groups.has(filters.category)) filters.category = "";
  const listCategories = [["", "全部", pack.items.length], ...Object.entries(FILTER_CATEGORIES)
    .filter(([key]) => groups.has(key)).map(([key, label]) => [key, label, groups.get(key)])];
  $("categories").innerHTML = listCategories.map(([key, label, count]) => {
    const icon = CATEGORY_ICON[key];
    return `<button type="button" class="chip" data-category="${key}" aria-pressed="${key === filters.category}">${icon ? `<img class="chip-icon-img" src="${catalogImageURL(imageHost + icon)}" alt="" aria-hidden="true" fetchpriority="high" decoding="async" referrerpolicy="no-referrer">` : ""}<span>${label}</span><small>${formatNumber.format(count)}</small></button>`;
  }).join("");
  for (const select of phoneSelects) {
    const key = select.dataset.phoneFilter;
    if (key === "category") {
      select.innerHTML = listCategories.map(([id, label]) => option(id, id ? label : "全部类别")).join("");
    } else {
      select.replaceChildren(...Array.from($(key).options, entry => new Option(entry.textContent, entry.value)));
    }
  }
  syncPhoneFilters();
  $("data-version").textContent = `游戏版本 ${pack.gameVersion} · ${formatNumber.format(pack.items.length)} 件物品`;
  const furnitureCount = pack.items.filter(item => FURNITURE.has(item.category)).length;
  $("footer-count").textContent = `家具口径 ${formatNumber.format(furnitureCount)} 件 · 非官方玩家工具`;
  $("data-info").textContent = `${imported ? "本地导入数据" : "内置数据"} · ${pack.gameVersion} · ${formatNumber.format(pack.items.length)} 件物品`;
  $("restore-data").hidden = !imported;
  page = 1;
  renderResults(true);
  updateOwnedBadge();
  if (detailState) renderDetail();
  if ($("wishlist").open) renderWishlist();
}

function swatches(colors, labels = false) {
  return `<span class="swatches${labels ? " labeled" : ""}">${colors.filter(color => Object.hasOwn(COLOR, color)).map(color =>
    `<span class="color-dot"><i class="swatch" aria-hidden="true" style="background:${COLOR[color][1]}"></i>${labels ? COLOR[color][0] + "色" : `<span class="sr-only">${COLOR[color][0]}色</span>`}</span>`
  ).join("")}</span>`;
}

function cardRenderKey(item, variant, offer) {
  return `${item.id}|${variant.id}|${offer?.id || ""}|${priceLabel(offer)}`;
}

function cardHTML(item, variant) {
  const marked = owned.has(ownedKey(item, variant));
  const offer = item.offers.find(entry => entry.channel === filters.channel) || item.offers[0];
  const name = displayName(item);
  const accessory = [item.size && sizeText(item), item.version].filter(Boolean).join(" · ");
  const key = cardRenderKey(item, variant, offer);
  return `<article class="card" data-catalog-item="${esc(item.id)}" data-card-key="${esc(key)}">
    <button class="card-graphic" type="button" data-item="${esc(item.id)}" data-variant="${esc(variant.id)}" aria-controls="item-detail" aria-expanded="false" aria-label="查看${esc(name)}详情">
      <span class="card-kind">${esc(item.subtype || CATEGORY[item.category])}</span>
      ${footprint(item, variant)}${itemImage(item, variant)}
      <span class="card-owned"${marked ? "" : " hidden"}>已拥有</span>
    </button>
    <div class="card-inner">
      <div class="card-name"><h3><button class="detail-link" type="button" data-item="${esc(item.id)}" data-variant="${esc(variant.id)}" aria-controls="item-detail" aria-expanded="false">${esc(name)}</button></h3>
        <span class="card-phone-names">
          ${item.cn && item.en !== name ? `<span lang="en" title="${esc(item.en)}">${esc(item.en)}</span>` : ""}
          ${item.ja && item.ja !== name ? `<span lang="ja" title="${esc(item.ja)}">${esc(item.ja)}</span>` : ""}
        </span>
      </div>
      <p class="card-en" lang="en">${esc(item.cn ? item.en : item.ja || item.en)}</p>
      <div class="card-meta"><span>${esc(accessory)}</span>${swatches(variant.colors)}</div>
      <div class="card-bottom"><span class="card-offer" title="${esc(offer?.label)}">${esc(priceLabel(offer))}</span>
        <button class="card-own button outline" type="button" data-item="${esc(item.id)}" data-variant="${esc(variant.id)}" aria-label="拥有${esc(name)}" aria-pressed="${marked}">拥有</button>
        <button class="card-add" type="button" data-item="${esc(item.id)}" data-variant="${esc(variant.id)}" aria-label="把${esc(name)}加入采购清单"><span class="card-add-desktop">加入</span><span class="card-add-phone">订购</span></button>
      </div>
    </div>
  </article>`;
}

function syncCardOwnership(card, item, variant) {
  const marked = owned.has(ownedKey(item, variant));
  const badge = card.querySelector(".card-owned");
  if (badge) badge.hidden = !marked;
  const ownBtn = card.querySelector(".card-own");
  if (ownBtn) ownBtn.setAttribute("aria-pressed", String(marked));
}

function parseElement(html) {
  const tpl = document.createElement("template");
  tpl.innerHTML = html.trim();
  return tpl.content.firstElementChild;
}

function renderResults(animate = false) {
  const results = findResults(index, filters, owned);
  const pages = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  page = Math.min(page, pages);
  $("results-count").textContent = `${formatNumber.format(results.length)} 件物品`;
  const container = $("cards");
  if (!results.length) {
    container.classList.remove("bubble-results");
    container.innerHTML = '<div class="empty"><strong>没有匹配的物品</strong><p class="muted">试试更短的名称，或清除部分筛选条件。</p></div>';
  } else {
    const slice = results.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const existing = new Map();
    for (const child of container.children) {
      if (child.dataset?.cardKey) existing.set(child.dataset.cardKey, child);
    }
    let hasNewCard = false;
    const nodes = slice.map(({ item, variant }) => {
      const offer = item.offers.find(entry => entry.channel === filters.channel) || item.offers[0];
      const key = cardRenderKey(item, variant, offer);
      const reused = existing.get(key);
      if (reused) {
        syncCardOwnership(reused, item, variant);
        return reused;
      }
      hasNewCard = true;
      return parseElement(cardHTML(item, variant));
    });
    const sameOrder = nodes.length === container.children.length &&
      nodes.every((node, idx) => container.children[idx] === node);
    container.classList.toggle("bubble-results", Boolean(animate && hasNewCard));
    if (!sameOrder) {
      container.replaceChildren(...nodes);
      syncLoadedImages(container);
    }
  }
  updateDetailSelection();
  $("pagination").innerHTML = pages > 1 ? `
    <button class="button outline" type="button" data-page="${page - 1}"${page === 1 ? " disabled" : ""}>上一页</button>
    <span>第 ${page} / ${pages} 页</span>
    <button class="button outline" type="button" data-page="${page + 1}"${page === pages ? " disabled" : ""}>下一页</button>` : "";
}

function resetFilters() {
  const isPristine = !filters.query && !filters.category && !filters.version && !filters.size &&
    !filters.channel && !filters.theme && !filters.ownership && filters.sort === "name" && filters.colors.size === 0;
  if (isPristine) return;
  Object.assign(filters, { query: "", category: "", version: "", size: "", channel: "", theme: "", ownership: "", sort: "name" });
  filters.colors.clear();
  updateOwnedBadge();
  $("query").value = "";
  dataInputs.forEach(id => { $(id).value = filters[id]; });
  for (const button of $("colors").querySelectorAll("button")) button.setAttribute("aria-pressed", "false");
  for (const button of $("categories").querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.category === ""));
  syncPhoneFilters();
  page = 1;
  renderResults(true);
}

const imageHost = "https://nh-cdn.catalogue.ac/";
const catalogImageSelector = ".item-image, .chip-icon-img, .fossil-assembly-image";
const imageRetryDelays = [800, 3000];
const imageRetries = new WeakMap();
const recoveredImageURLs = new Map();
const desktop = matchMedia("(min-width: 960px)");
const rawItems = new Map(BUILTIN.items.map(item => [item.id, item]));
let detailTrigger = null;

function validImagePath(path) {
  return typeof path === "string" && /^[\w-]+\/[\w-]+\.png$/.test(path);
}

function catalogImageURL(source) {
  return esc(recoveredImageURLs.get(new URL(source, document.baseURI).href) ?? source);
}

function itemImage(item, variant, label = "", eager = false) {
  const original = rawItems.get(item.id)?.variants.find(candidate => candidate.id === variant.id);
  const path = validImagePath(variant.image) ? variant.image : original?.image;
  if (!validImagePath(path)) return "";
  return `<img class="item-image" src="${catalogImageURL(imageHost + path)}" alt="${esc(label)}" ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" referrerpolicy="no-referrer">`;
}

function setFossilImageFallback(img, failed) {
  if (img.classList.contains("fossil-assembly-image")) {
    img.parentElement.querySelector(".fossil-image-fallback").hidden = !failed;
  }
}

function markImageLoaded(img) {
  const state = imageRetries.get(img);
  if (state?.attempts) {
    const original = new URL(img.src);
    original.searchParams.delete("acnh-retry");
    recoveredImageURLs.set(original.href, img.src);
  }
  clearTimeout(state?.timer);
  imageRetries.delete(img);
  delete img.dataset.imageFailed;
  img.dataset.loaded = "";
  img.hidden = false;
  setFossilImageFallback(img, false);
}

function syncLoadedImages(root = document) {
  for (const img of root.querySelectorAll(".item-image")) {
    if (img.complete && img.naturalWidth > 0) markImageLoaded(img);
  }
}

function scheduleImageRetry(img, resumed = false) {
  const state = imageRetries.get(img);
  if (state.timer || document.hidden || !navigator.onLine) return;
  if (resumed) state.attempts = 0;
  const delay = imageRetryDelays[state.attempts];
  if (delay === undefined) return;
  state.timer = setTimeout(() => {
    state.timer = 0;
    if (!img.isConnected || document.hidden || !navigator.onLine) return;
    state.attempts += 1;
    delete img.dataset.imageFailed;
    // Force a fresh request after a browser- or CDN-cached failure.
    const url = new URL(img.src);
    url.searchParams.set("acnh-retry", Date.now());
    img.loading = "eager";
    img.src = url.href;
  }, delay + Math.random() * 400);
}

function retryFailedImages() {
  if (document.hidden || !navigator.onLine) return;
  for (const img of document.querySelectorAll("img[data-image-failed]")) {
    scheduleImageRetry(img, true);
  }
}

function footprint(item, variant) {
  const tint = Object.hasOwn(COLOR, variant.colors[0]) ? COLOR[variant.colors[0]][1] : "#b8cab7";
  const [width, height] = item.size || [1, 1];
  return `<span class="footprint" aria-hidden="true" style="width:${Math.min(84, 20 * width)}px;height:${Math.min(64, 20 * height)}px;background:${tint}"></span>`;
}

function markDetailState(item, variant) {
  const marked = owned.has(ownedKey(item, variant));
  const tally = item.variants.filter(candidate => owned.has(ownedKey(item, candidate))).length;
  $("detail-owned").setAttribute("aria-pressed", String(marked));
  $("detail-owned").textContent = marked ? "取消拥有" : "标记拥有";
  $("detail-badge").textContent = marked ? "已拥有" : "未拥有";
  $("detail-badge").classList.toggle("marked", marked);
  $("variant-tally").textContent = `${tally} / ${item.variants.length} 款已拥有`;
  for (const button of $("detail-content").querySelectorAll("[data-style]")) {
    const candidate = item.variants.find(entry => entry.id === button.dataset.style);
    button.classList.toggle("marked", owned.has(ownedKey(item, candidate)));
    button.querySelector(".owned-check").hidden = !button.classList.contains("marked");
  }
  updateFossilParts(item);
}

const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function shortDates(text) {
  return text.replace(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2})\b/g,
    (_, month, day) => `${monthNames.indexOf(month) + 1}/${day}`);
}

function countdown(text) {
  const match = /^(\d{1,2})\/(\d{1,2})\s*[–—-]\s*(\d{1,2})\/(\d{1,2})$/.exec(text);
  if (!match) return "";
  const [, fromMonth, fromDay, toMonth, toDay] = match.map(Number);
  const today = new Date();
  const year = today.getFullYear();
  const dayNumber = (y, m, d) => Date.UTC(y, m - 1, d) / 86400000;
  const now = dayNumber(year, today.getMonth() + 1, today.getDate());
  const wraps = toMonth * 100 + toDay < fromMonth * 100 + fromDay;
  for (const startYear of [year - 1, year, year + 1]) {
    const from = dayNumber(startYear, fromMonth, fromDay);
    const to = dayNumber(startYear + Number(wraps), toMonth, toDay);
    if (now >= from && now <= to) return "进行中";
    if (from > now) return `还有 ${from - now} 天`;
  }
  return "";
}

function eventHTML(event) {
  const north = shortDates(event.north);
  const south = shortDates(event.south);
  const range = north === south || !south ? north : !north ? south : `北半球 ${north} · 南半球 ${south}`;
  const status = !event.year && north && north === south ? countdown(north) : "";
  return `<div class="event-value"><strong>${esc(event.name)}</strong>${range ?
    `<small>${status ? `<span class="event-status">${status}</span> ` : ""}${event.year ? esc(event.year) + " · " : ""}${esc(range)}</small>` : ""}</div>`;
}

function detailRow(label, content, tone = "") {
  return content ? `<div class="detail-row ${tone}"><dt>${label}</dt><dd>${content}</dd></div>` : "";
}

function captureSchedule(months) {
  const rangesByTime = new Map();
  for (let start = 0; start < months.length;) {
    const hours = months[start];
    let end = start + 1;
    while (end < months.length && months[end] === hours) end += 1;
    if (hours) {
      const range = end - start === 12 ? "全年" : end === start + 1 ? `${end}月` : `${start + 1}–${end}月`;
      if (!rangesByTime.has(hours)) rangesByTime.set(hours, []);
      rangesByTime.get(hours).push(range);
    }
    start = end;
  }
  return Array.from(rangesByTime, ([hours, ranges]) =>
    `<div class="event-value"><strong>${ranges.join("、")}</strong><small>${esc(hours)}</small></div>`).join("");
}

function updateFossilParts(item) {
  const container = $("fossil-parts");
  if (!container) return;
  const group = rawItems.get(item.id).series;
  const ownedParts = [];
  const missingParts = [];
  for (const part of BUILTIN.items) {
    if (part.category !== "fossils" || part.series !== group) continue;
    const active = byId.get(part.id);
    const entry = active ?? part;
    const name = esc(displayName(entry));
    const marked = entry.variants.some(variant => owned.has(ownedKey(entry, variant)));
    const parts = marked ? ownedParts : missingParts;
    const control = part.id === item.id ? `<span aria-current="true">${name}</span>` : active
      ? `<button type="button" data-fossil-part="${esc(part.id)}">${name}</button>` : `<span>${name}</span>`;
    parts.push(`<li>${control}</li>`);
  }
  container.innerHTML = [
    ["owned", "已拥有", ownedParts, "暂无已拥有部件"],
    ["missing", "未拥有", missingParts, "已集齐这套化石"],
  ].map(([status, label, parts, empty]) => `<section class="fossil-part-group ${status}" aria-labelledby="fossil-${status}-title">
    <h4 id="fossil-${status}-title">${label} <span>${parts.length} 件</span></h4>
    ${parts.length ? `<ul class="fossil-parts">${parts.join("")}</ul>` : `<p>${empty}</p>`}
  </section>`).join("");
}

function fossilPreviewHTML(item, original) {
  if (item.category !== "fossils" || !original?.series) return "";
  const group = original.series;
  const preview = fossilPreviewImage(group);
  if (!preview) return "";
  return `<section class="fossil-preview" aria-labelledby="fossil-preview-title">
    <div class="fossil-preview-heading">
      <h3 id="fossil-preview-title">拼接预览</h3><span>${esc(group)}</span>
    </div>
    <figure class="fossil-display">
      <img class="fossil-assembly-image" src="${catalogImageURL(preview.image)}" alt="${esc(group)}完整化石在游戏中的展示外观" loading="lazy" decoding="async" referrerpolicy="no-referrer">
      <p class="fossil-image-fallback muted" hidden>暂时无法载入整套展示图。</p>
      <figcaption>游戏内展示 · <a href="${preview.source}" target="_blank" rel="noopener">${preview.credit}</a></figcaption>
    </figure>
    <div class="fossil-part-groups" id="fossil-parts"></div>
  </section>`;
}

function renderDetail() {
  const item = byId.get(detailState.id);
  if (!item) { closeDetail(); return; }
  const variant = item.variants.find(candidate => candidate.id === detailState.variant) || item.variants[0];
  detailState.variant = variant.id;
  const original = rawItems.get(item.id);
  const catalogStatus = item.catalogStatus ?? original?.catalogStatus;
  const catalogLabels = {
    "For sale": "可从目录订购", Seasonal: "活动期间可订购", "Not for sale": "不可从目录订购", "Not in catalog": "目录未收录",
  };
  const purchase = [...new Set(item.offers.filter(offer => offer.price > 0).map(priceLabel))].join("、");
  const materials = item.materials.map(material => `${esc(material.name)} × ${formatNumber.format(material.quantity)}`).join("、");
  const customize = [];
  if (variant.bodyCustomize || variant.patternCustomize) {
    customize.push(variant.kits !== null ? `工作台 · ${variant.kits} 个改造工具组` : "支持工作台改造");
  }
  if (variant.cyrus > 0) customize.push(`巴猎岛 · ${formatNumber.format(variant.cyrus)} 铃钱`);
  const displayColors = swatches(variant.colors, true);
  const points = item.hhaPoints ?? original?.hhaPoints;
  const capture = item.capture ?? original?.capture;
  const notes = [...new Set(item.offers.filter(offer => !item.capture || offer.channel !== "capture")
    .map(offer => offer.notes).filter(Boolean))];
  const events = item.events ?? original?.events ?? [];
  const styles = item.variants.length;
  $("detail-content").innerHTML = `
    <div class="detail-preview">
      <span class="preview-label style-count">${styles} 款样式</span>
      ${item.size ? `<span class="preview-label detail-size">${esc(sizeText(item))} 格</span>` : ""}
      <div class="preview-image">${footprint(item, variant)}${itemImage(item, variant, displayName(item), true)}</div>
      <span class="preview-label detail-badge" id="detail-badge"></span>
    </div>
    <div class="detail-title-block">
      <p class="detail-category">${esc(item.subtype || CATEGORY[item.category])} · ${esc(item.version)}</p>
      <h2 id="detail-title" tabindex="-1">${esc(displayName(item))}</h2>
      <p class="detail-names">${esc([item.cn ? item.en : "", item.ja].filter(Boolean).join(" · "))}</p>
    </div>
    <div class="ownership-actions">
      <button id="detail-owned" class="button primary" type="button" aria-pressed="false"></button>
      <button id="detail-purchase" class="button outline" type="button">加入清单</button>
      <span id="variant-tally" class="muted"></span>
    </div>
    ${styles > 1 ? `<div class="style-picker">
      <p class="style-picker-title">当前款式 <strong>${esc(variantLabel(variant))}</strong></p>
      <div class="style-options" aria-label="切换款式">${item.variants.map((candidate, index) =>
        `<button class="style-option" type="button" data-style="${esc(candidate.id)}" aria-pressed="${candidate.id === variant.id}"
          aria-label="款式 ${index + 1} ${esc(variantLabel(candidate))}" title="${esc(variantLabel(candidate))}">
          ${swatches(candidate.colors)}${itemImage(item, candidate)}<span class="owned-check" aria-label="已拥有" hidden>✓</span>
        </button>`).join("")}</div>
    </div>` : ""}
    ${fossilPreviewHTML(item, original)}
    <dl class="detail-fields">
      ${detailRow("购买价", [purchase, catalogLabels[catalogStatus]].filter(Boolean).map(esc).join(" · "), "buy-row")}
      ${detailRow("收购价", item.sell !== null ? `${formatNumber.format(item.sell)} 铃钱` : "", "price-row")}
      ${detailRow("快乐家协会基础分", points != null ? `${formatNumber.format(points)} 分` : "", "hha-row")}
      ${detailRow("快乐家协会主题", esc(item.themes.join("、")), "hha-row")}
      ${detailRow("颜色", variant.colors.length ? displayColors : "")}
      ${detailRow("来源", item.offers.map(offer => esc(offer.label)).join("、"))}
      ${capture ? [
        detailRow("捕捉地点", esc(capture.location), "capture-row"),
        detailRow("鱼影", esc(capture.shadow), "capture-row"),
        detailRow("天气", esc(capture.weather), "capture-row"),
        detailRow("北半球出没", captureSchedule(capture.north), "capture-row"),
        detailRow("南半球出没", captureSchedule(capture.south), "capture-row"),
      ].join("") : ""}
      ${detailRow("活动", events.map(eventHTML).join(""), "event-row")}
      ${detailRow("DIY 材料", materials, "diy-row")}
      ${detailRow("改色", esc(customize.join("、")), "diy-row")}
      ${detailRow(item.category === "fossils" ? "化石组合" : "系列", esc(item.series))}
    </dl>
    ${[item.notes, ...notes].filter(Boolean).map(note => `<p class="detail-notes">${esc(note)}</p>`).join("")}`;
  markDetailState(item, variant);
  syncLoadedImages($("detail-content"));
  const current = $("detail-content").querySelector('.style-option[aria-pressed="true"]');
  if (current) {
    const tray = current.parentElement;
    tray.scrollLeft = current.offsetLeft - tray.offsetLeft - (tray.clientWidth - current.clientWidth) / 2;
  }
}

function updateDetailVariant(item, variant) {
  const preview = $("detail-content").querySelector(".preview-image");
  if (preview) {
    preview.innerHTML = footprint(item, variant) + itemImage(item, variant, displayName(item), true);
    syncLoadedImages(preview);
  }
  const pickerName = $("detail-content").querySelector(".style-picker-title > strong");
  if (pickerName) pickerName.textContent = variantLabel(variant);
  for (const button of $("detail-content").querySelectorAll("[data-style]")) {
    button.setAttribute("aria-pressed", String(button.dataset.style === variant.id));
  }
  const fields = $("detail-content").querySelector(".detail-fields");
  if (fields) {
    const colorRow = [...fields.children].find(row => row.querySelector("dt")?.textContent === "颜色");
    const customize = [];
    if (variant.bodyCustomize || variant.patternCustomize) {
      customize.push(variant.kits !== null ? `工作台 · ${variant.kits} 个改造工具组` : "支持工作台改造");
    }
    if (variant.cyrus > 0) customize.push(`巴猎岛 · ${formatNumber.format(variant.cyrus)} 铃钱`);
    const customRow = [...fields.children].find(row => row.querySelector("dt")?.textContent === "改色");
    if ((!colorRow && variant.colors.length) || (!customRow && customize.length)) {
      renderDetail();
      return;
    }
    if (colorRow) {
      if (variant.colors.length) {
        colorRow.hidden = false;
        colorRow.querySelector("dd").innerHTML = swatches(variant.colors, true);
      } else colorRow.hidden = true;
    }
    if (customRow) {
      if (customize.length) {
        customRow.hidden = false;
        customRow.querySelector("dd").textContent = customize.join("、");
      } else customRow.hidden = true;
    }
  }
  markDetailState(item, variant);
}

function updateDetailSelection() {
  const visible = desktop.matches ? !$("detail-sidebar").hidden : $("detail").open;
  for (const card of $("cards").querySelectorAll("[data-catalog-item]")) {
    const selected = card.dataset.catalogItem === detailState?.id;
    card.toggleAttribute("data-selected", selected);
    for (const control of card.querySelectorAll('[aria-controls="item-detail"]')) {
      control.setAttribute("aria-expanded", String(selected && visible));
    }
  }
}

function placeDetail() {
  const sidebar = $("detail-sidebar");
  const dialog = $("detail");
  const panel = $("item-detail");
  const wishlistOpen = $("wishlist").open;
  sidebar.hidden = !detailState || !desktop.matches || wishlistOpen;
  $("wishlist-open").setAttribute("aria-expanded", String(wishlistOpen));
  if (!detailState) {
    if (dialog.open) dialog.close();
    else panel.hidden = true;
  } else {
    panel.hidden = false;
    const host = desktop.matches ? sidebar : dialog;
    if (panel.parentElement !== host) host.append(panel);
    if ((desktop.matches || wishlistOpen) && dialog.open) dialog.close();
    if (!desktop.matches && !dialog.open && !wishlistOpen && !$("data-dialog").open) dialog.showModal();
  }
  updateDetailSelection();
}

function syncPanelMode() {
  if ($("data-dialog").open) return;
  const purchase = $("wishlist");
  if (purchase.open && purchase.matches(":modal") === desktop.matches) {
    purchase.close();
    showWishlistPanel();
  } else {
    placeDetail();
  }
}

function openItem(id, variant, trigger) {
  if ($("wishlist").open) closeWishlist(false);
  const previous = detailState;
  detailTrigger = trigger;
  detailState = { id, variant };
  renderDetail();
  placeDetail();
  if (previous?.id !== id) {
    $("detail-sidebar").scrollTop = 0;
    $("detail").scrollTop = 0;
  }
  if (previous) popBubbleSurface($("detail-content").querySelector(".preview-image"));
  $("detail-title").focus({ preventScroll: true });
}

function closeDetail() {
  const id = detailState?.id;
  detailState = null;
  placeDetail();
  const original = detailTrigger?.isConnected
    ? detailTrigger
    : id && $("cards").querySelector(`[data-catalog-item="${CSS.escape(id)}"] .detail-link`);
  original?.focus({ preventScroll: true });
}

function updateOwnedBadge() {
  const items = new Set();
  for (const key of owned) {
    const [id, variant] = JSON.parse(key);
    if (byId.get(id)?.variants.some(entry => entry.id === variant)) items.add(id);
  }
  $("owned-count").textContent = formatNumber.format(items.size);
  $("owned-open").setAttribute("aria-pressed", String(filters.ownership === "owned"));
}

function saveOwned() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ schema: 1, variants: [...owned].map(key => JSON.parse(key)) }));
    return true;
  } catch {
    return false;
  }
}

function toggleOwnership(item, variant) {
  const key = ownedKey(item, variant);
  const marked = !owned.has(key);
  if (marked) owned.add(key);
  else owned.delete(key);
  const saved = saveOwned();
  updateOwnedBadge();
  return { marked, saved };
}

function toggleOwned() {
  const item = byId.get(detailState.id);
  const variant = item.variants.find(candidate => candidate.id === detailState.variant);
  const { marked, saved } = toggleOwnership(item, variant);
  markDetailState(item, variant);
  popBubbleSurface($("detail-badge"));
  if (!saved) $("variant-tally").textContent += " · 本次未保存，可导出记录";
  if (filters.ownership) {
    renderResults();
  } else {
    const card = $("cards").querySelector(`[data-catalog-item="${CSS.escape(item.id)}"]`);
    const ownBtn = card?.querySelector(".card-own");
    if (card && ownBtn?.dataset.variant === variant.id) {
      card.querySelector(".card-owned").hidden = !marked;
      ownBtn.setAttribute("aria-pressed", String(marked));
    }
  }
}

function toggleCardOwned(item, variant, button) {
  const { marked, saved } = toggleOwnership(item, variant);
  $("phone-owned-status").textContent = saved ? "" : "标记未能保存到此浏览器。";
  if (filters.ownership) {
    renderResults();
    const next = $("cards").querySelector(`[data-catalog-item="${CSS.escape(item.id)}"] .card-own`);
    (next || $("results")).focus({ preventScroll: true });
  } else {
    button.setAttribute("aria-pressed", String(marked));
    button.closest(".card").querySelector(".card-owned").hidden = !marked;
  }
}

function downloadFile(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function previewMessage(text, action) {
  const preview = $("import-preview");
  preview.hidden = false;
  preview.replaceChildren();
  const description = document.createElement("p");
  description.textContent = text;
  preview.append(description);
  if (action) {
    const apply = document.createElement("button");
    apply.type = "button";
    apply.textContent = "应用此数据";
    apply.className = "button primary";
    apply.addEventListener("click", async () => {
      apply.disabled = true;
      await action();
    });
    preview.append(apply);
  }
}

async function previewImport(file) {
  const request = {};
  selectedData = request;
  if (!file) return;
  try {
    if (file.size > 25 * 1024 * 1024) throw new Error("数据文件超过 25 MB。");
    const text = await file.text();
    if (selectedData !== request) return;
    const replacement = /\.csv$/i.test(file.name) ? packFromCSV(text) : validatePack(JSON.parse(text.replace(/^\uFEFF/, "")));
    const incoming = new Map(replacement.items.map(item => [item.id, item]));
    const added = replacement.items.filter(item => !byId.has(item.id)).length;
    const dropped = pack.items.filter(item => !incoming.has(item.id)).length;
    const unavailable = [...owned].map(key => JSON.parse(key)).filter(([id, variant]) =>
      !incoming.get(id)?.variants.some(choice => choice.id === variant)).length;
    previewMessage(`版本 ${replacement.gameVersion} · ${replacement.items.length} 件。新增 ${added} 件，移除 ${dropped} 件。` +
      (unavailable ? ` ${unavailable} 个已拥有款式将暂时无法在图鉴显示，记录会保留。` : ""), async () => {
      try {
        await dataStorage("put", replacement);
        setPack(replacement, true);
        previewMessage("数据已更新并保存到当前浏览器。");
      } catch {
        setPack(replacement, true);
        previewMessage("已在本页应用。浏览器未能保存数据，刷新后将恢复原数据。");
      }
    });
  } catch (error) {
    if (selectedData === request) previewMessage(`导入失败。 ${error.message}`);
  }
}

$("search-form").addEventListener("submit", event => event.preventDefault());
$("query").addEventListener("input", event => {
  filters.query = event.target.value;
  updateFilterCount();
  page = 1;
  renderResults();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && desktop.matches && !document.querySelector("dialog:modal")) {
    if ($("wishlist").open) closeWishlist();
    else if (detailState) closeDetail();
    else return;
    event.preventDefault();
    return;
  }
  if (event.key === "/" && !event.metaKey && !event.ctrlKey && !document.querySelector("dialog[open]") &&
    !event.target.matches("input, textarea, select, [contenteditable]")) {
    event.preventDefault();
    $("query").focus();
  }
});
for (const id of dataInputs) $(id).addEventListener("change", event => applyFilter(id, event.target.value));
for (const select of phoneSelects) {
  select.addEventListener("change", () => applyFilter(select.dataset.phoneFilter, select.value));
}
$("categories").addEventListener("click", event => {
  const button = event.target.closest("[data-category]");
  if (!button) return;
  applyFilter("category", button.dataset.category);
});
$("colors").innerHTML = Object.entries(COLOR).map(([key, [label, tint]]) =>
  `<button type="button" class="color-option" data-color="${key}" aria-pressed="false"><span aria-hidden="true" class="swatch" style="background:${tint}"></span>${label}</button>`
).join("");
$("colors").addEventListener("click", event => {
  const button = event.target.closest("[data-color]");
  if (!button) return;
  const color = button.dataset.color;
  if (filters.colors.has(color)) filters.colors.delete(color);
  else filters.colors.add(color);
  button.setAttribute("aria-pressed", String(filters.colors.has(color)));
  syncPhoneFilters();
  page = 1;
  renderResults(true);
});
$("reset").addEventListener("click", resetFilters);
$("phone-reset").addEventListener("click", resetFilters);
$("cards").addEventListener("click", event => {
  const button = event.target.closest("[data-item]");
  if (!button) return;
  if (button.classList.contains("card-add") || button.classList.contains("card-own")) {
    const item = byId.get(button.dataset.item);
    const variant = item.variants.find(entry => entry.id === button.dataset.variant);
    if (button.classList.contains("card-own")) toggleCardOwned(item, variant, button);
    else openWishlist(item, variant, button);
    return;
  }
  openItem(button.dataset.item, button.dataset.variant, button);
});
$("pagination").addEventListener("click", event => {
  const button = event.target.closest("[data-page]");
  if (!button) return;
  page = Number(button.dataset.page);
  renderResults(true);
  $("results").scrollIntoView({ block: "start", behavior: reducedMotion.matches ? "instant" : "smooth" });
});
$("owned-open").addEventListener("click", () => {
  applyFilter("ownership", filters.ownership === "owned" ? "" : "owned");
});
$("close-detail").addEventListener("click", closeDetail);
$("detail").addEventListener("cancel", event => {
  event.preventDefault();
  closeDetail();
});
$("detail").addEventListener("click", event => {
  if (event.target === $("detail")) closeDetail();
});
desktop.addEventListener("change", syncPanelMode);
$("data-dialog").addEventListener("close", syncPanelMode);
$("detail-content").addEventListener("click", event => {
  if (event.target.closest("#detail-owned")) {
    toggleOwned();
    return;
  }
  if (event.target.closest("#detail-purchase")) {
    const item = byId.get(detailState.id);
    openWishlist(item, item.variants.find(variant => variant.id === detailState.variant), event.target.closest("#detail-purchase"));
    return;
  }
  const fossilPart = event.target.closest("[data-fossil-part]");
  if (fossilPart) {
    const part = byId.get(fossilPart.dataset.fossilPart);
    if (part) openItem(part.id, part.variants[0].id, detailTrigger);
    return;
  }
  const style = event.target.closest("[data-style]");
  if (!style) return;
  if (detailState.variant === style.dataset.style) return;
  const item = byId.get(detailState.id);
  const variant = item?.variants.find(candidate => candidate.id === style.dataset.style);
  if (!item || !variant) return;
  detailState.variant = variant.id;
  updateDetailVariant(item, variant);
  popBubbleSurface($("detail-content").querySelector(".preview-image"));
  style.focus({ preventScroll: true });
});
document.addEventListener("load", event => {
  const img = event.target;
  if (img.matches?.(catalogImageSelector) && img.naturalWidth > 0) markImageLoaded(img);
}, true);
document.addEventListener("error", event => {
  const img = event.target;
  if (!img.matches?.(catalogImageSelector)) return;
  delete img.dataset.loaded;
  img.dataset.imageFailed = "";
  img.hidden = true;
  setFossilImageFallback(img, true);
  if (!imageRetries.has(img)) imageRetries.set(img, { attempts: 0, timer: 0 });
  scheduleImageRetry(img);
}, true);
document.addEventListener("visibilitychange", retryFailedImages);
window.addEventListener("online", retryFailedImages);
window.addEventListener("pageshow", event => {
  if (event.persisted) retryFailedImages();
});
$("export-owned").addEventListener("click", () => {
  downloadFile("动森拥有记录.json", JSON.stringify({ schema: 1, variants: [...owned].map(key => JSON.parse(key)) }), "application/json");
});
$("import-owned").addEventListener("change", async event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    if (file.size > 12 * 1024 * 1024) throw new Error("备份文件超过 12 MB。");
    const incoming = readOwned(JSON.parse((await file.text()).replace(/^\uFEFF/, "")));
    owned = new Set([...owned, ...incoming]);
    $("owned-import-status").textContent = saveOwned() ?
      `已合并拥有记录，共 ${formatNumber.format(owned.size)} 款。` : "已在本页合并。浏览器未能保存，可重新导出记录。";
    updateOwnedBadge();
    renderResults();
    if (detailState) renderDetail();
  } catch (error) {
    $("owned-import-status").textContent = `导入失败。 ${error.message}`;
  }
});
window.addEventListener("storage", event => {
  if (event.key !== STORAGE_KEY) return;
  try { owned = event.newValue ? readOwned(JSON.parse(event.newValue)) : new Set(); }
  catch { return; }
  updateOwnedBadge();
  renderResults();
  if (detailState) renderDetail();
});
$("data-open").addEventListener("click", () => $("data-dialog").showModal());
$("offline-download").hidden = location.protocol === "file:";
$("import-data").addEventListener("change", event => {
  const file = event.target.files[0];
  event.target.value = "";
  void previewImport(file);
});
$("export-json").addEventListener("click", () =>
  downloadFile(`动森图鉴-${pack.gameVersion}.json`, JSON.stringify(pack), "application/json"));
$("export-csv").addEventListener("click", () =>
  downloadFile(`动森图鉴-${pack.gameVersion}.csv`, catalogCSV(pack), "text/csv;charset=utf-8"));
$("restore-data").addEventListener("click", async () => {
  try {
    await dataStorage("delete");
    selectedData = null;
    setPack(BUILTIN);
    previewMessage("已恢复内置数据，拥有记录和采购清单均已保留。");
  } catch {
    setPack(BUILTIN);
    previewMessage("当前页面已恢复内置数据。浏览器未能清除已保存的导入数据。");
  }
});
phone.addEventListener("change", placePhoneControls);
window.visualViewport?.addEventListener("resize", positionPhoneDock);
window.visualViewport?.addEventListener("scroll", positionPhoneDock);
$("query").addEventListener("focus", positionPhoneDock);
$("query").addEventListener("blur", positionPhoneDock);
const scrollTopBtn = $("scroll-top");
if (scrollTopBtn) {
  let scrollTick = false;
  window.addEventListener("scroll", () => {
    if (scrollTick) return;
    scrollTick = true;
    requestAnimationFrame(() => {
      scrollTopBtn.hidden = window.scrollY < 420;
      scrollTick = false;
    });
  }, { passive: true });
  scrollTopBtn.addEventListener("click", () => {
    window.scrollTo({ top: 0, behavior: reducedMotion.matches ? "instant" : "smooth" });
  });
}
placePhoneControls();
setupWishlist();
setPack(BUILTIN);
setupRecognition();
dataStorage("get").then(saved => {
  if (saved && selectedData === null) setPack(validatePack(saved), true);
}).catch(() => {});
