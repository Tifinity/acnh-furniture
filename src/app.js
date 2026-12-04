const $ = id => document.getElementById(id);
const esc = escapeText;
const BUILTIN = JSON.parse($("catalog").textContent);
const STORAGE_KEY = "acnh-furniture:wishlist:v1";
const DB_NAME = "acnh-furniture-catalog";
const dataInputs = ["version", "size", "channel", "theme", "sort"];
const option = (value, label, selected = false) => `<option value="${esc(value)}"${selected ? " selected" : ""}>${esc(label)}</option>`;

function originalList() {
  return { schema: 1, active: "village", groups: [
    { id: "village", name: "西南乡村", lines: [] },
    { id: "museum", name: "博物馆广场", lines: [] },
    { id: "shopping", name: "东北商业街", lines: [] },
  ] };
}

function validateWishlist(value) {
  const validString = text => typeof text === "string" && text.length > 0 && text.length <= 300;
  if (!value || value.schema !== 1 || !Array.isArray(value.groups) || !value.groups.length || value.groups.length > 100) {
    throw new Error("清单备份格式错误。");
  }
  const groupIds = new Set();
  for (const group of value.groups) {
    if (!group || !validString(group.id) || groupIds.has(group.id) || !validString(group.name) ||
      !Array.isArray(group.lines) || group.lines.length > 5000) throw new Error("清单分区格式错误。");
    groupIds.add(group.id);
    const lineIds = new Set();
    for (const line of group.lines) {
      if (!line || ![line.id, line.itemId, line.name, line.variantId, line.offerId].every(validString) ||
        lineIds.has(line.id) || !Number.isInteger(line.quantity) || line.quantity < 1 || line.quantity > 9999 ||
        !["", "kits", "cyrus"].includes(line.custom)) throw new Error("清单物品或数量格式错误。");
      lineIds.add(line.id);
    }
  }
  if (!groupIds.has(value.active)) value.active = value.groups[0].id;
  return value;
}

let storageAvailable = true;
let list = originalList();
try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) list = validateWishlist(JSON.parse(saved));
} catch (error) {
  storageAvailable = false;
}

let pack = BUILTIN;
let byId = new Map();
let index = [];
let selectedData = null;
let usingImport = false;
let toastTimeout;
let detailState = null;
let page = 1;
const filters = { query: "", category: "", version: "", size: "", channel: "", theme: "", sort: "name", colors: new Set() };

function toast(message) {
  $("toast").textContent = message;
  $("toast").hidden = false;
  clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => { $("toast").hidden = true; }, 3800);
}

function saveWishlist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    storageAvailable = true;
  } catch {
    storageAvailable = false;
    toast("浏览器无法保存，请导出清单备份。");
  }
  updateWishlistBadge();
}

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

function setPack(newPack, imported = false) {
  pack = newPack;
  usingImport = imported;
  byId = new Map(pack.items.map(item => [item.id, item]));
  index = makeIndex(pack.items);
  const groups = new Map(Object.keys(CATEGORY).map(category => [category, 0]));
  const sizes = new Set();
  const channels = new Set();
  const versions = new Set();
  const themes = new Set();
  for (const item of pack.items) {
    groups.set(item.category, groups.get(item.category) + 1);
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
  const listCategories = [["", "全部", pack.items.length], ...Object.entries(CATEGORY).map(([key, label]) => [key, label, groups.get(key)])];
  $("categories").innerHTML = listCategories.map(([key, label, count]) =>
    `<button type="button" class="chip" data-category="${key}" aria-pressed="${key === filters.category}">${label}<small>${formatNumber.format(count)}</small></button>`
  ).join("");
  $("data-version").textContent = `游戏版本 ${pack.gameVersion} · ${formatNumber.format(pack.items.length)} 件物品`;
  const furnitureCount = pack.items.filter(item => FURNITURE.has(item.category)).length;
  $("footer-count").textContent = `家具口径 ${formatNumber.format(furnitureCount)} 件 · 非官方玩家工具`;
  $("data-info").textContent = `${imported ? "本地导入数据" : "内置数据"} · ${pack.gameVersion} · ${formatNumber.format(pack.items.length)} 件物品`;
  $("restore-data").hidden = !imported;
  page = 1;
  renderResults();
  updateWishlistBadge();
}

function swatches(colors) {
  return `<span class="swatches">${colors.filter(color => Object.hasOwn(COLOR, color)).map(color =>
    `<span class="swatch" title="${COLOR[color][0]}" aria-label="${COLOR[color][0]}" style="background:${COLOR[color][1]}"></span>`
  ).join("")}</span>`;
}

function cardHTML(item, variant) {
  const tint = COLOR[variant.colors[0]]?.[1] || "#b8cab7";
  const [width, height] = item.size || [1, 1];
  const tileWidth = Math.min(92, 17 * width);
  const tileHeight = Math.min(62, 17 * height);
  const offer = item.offers.find(entry => entry.channel === filters.channel) || item.offers[0];
  const name = displayName(item);
  const accessory = [item.size && sizeText(item), item.version].filter(Boolean).join(" · ");
  return `<article class="card">
    <div class="card-graphic">
      <span class="card-kind">${esc(item.subtype || CATEGORY[item.category])}</span>
      <span class="footprint" aria-hidden="true" style="width:${tileWidth}px;height:${tileHeight}px;background:${tint}"></span>
    </div>
    <div class="card-inner">
      <h3><button class="detail-link" type="button" data-item="${esc(item.id)}" data-variant="${esc(variant.id)}">${esc(name)}</button></h3>
      <p class="card-en" lang="en">${esc(item.cn ? item.en : item.ja || item.en)}</p>
      <div class="card-meta"><span>${esc(accessory)}</span>${swatches(variant.colors)}</div>
      <div class="card-bottom"><span class="card-offer" title="${esc(offer?.label)}">${esc(priceLabel(offer))}</span>
      <button class="card-add" type="button" data-item="${esc(item.id)}" data-variant="${esc(variant.id)}" aria-label="把${esc(name)}加入清单">加入</button></div>
    </div>
  </article>`;
}

function renderResults() {
  const results = findResults(index, filters);
  const pages = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  page = Math.min(page, pages);
  $("results-count").textContent = `${formatNumber.format(results.length)} 件物品`;
  $("cards").innerHTML = results.length
    ? results.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(({ item, variant }) => cardHTML(item, variant)).join("")
    : '<div class="empty"><strong>没有匹配的物品</strong><p class="muted">试试更短的名称，或清除部分筛选条件。</p></div>';
  $("pagination").innerHTML = pages > 1 ? `
    <button class="button outline" type="button" data-page="${page - 1}"${page === 1 ? " disabled" : ""}>上一页</button>
    <span>第 ${page} / ${pages} 页</span>
    <button class="button outline" type="button" data-page="${page + 1}"${page === pages ? " disabled" : ""}>下一页</button>` : "";
}

function resetFilters() {
  Object.assign(filters, { query: "", category: "", version: "", size: "", channel: "", theme: "", sort: "name" });
  filters.colors.clear();
  $("query").value = "";
  dataInputs.forEach(id => { $(id).value = filters[id]; });
  for (const button of $("colors").querySelectorAll("button")) button.setAttribute("aria-pressed", "false");
  for (const button of $("categories").querySelectorAll("button")) button.setAttribute("aria-pressed", String(button.dataset.category === ""));
  page = 1;
  renderResults();
}

function offerLabel(offer) {
  return offer.price === null ? offer.label : `${offer.label} · ${priceLabel(offer)}`;
}

function materialsHTML(materials, multiplier = 1) {
  return materials.map(material => `${esc(material.name)} × ${formatNumber.format(material.quantity * multiplier)}`).join("、");
}

function selectedVariant() {
  return detailState.item.variants.find(variant => variant.id === $("variant-choice").value);
}

function renderVariantInfo() {
  const variant = selectedVariant();
  const descriptions = [];
  if (variant.bodyCustomize || variant.patternCustomize) {
    descriptions.push(variant.kits !== null ? `工作台 ${variant.kits} 个改造工具组` : "支持工作台改造");
  }
  if (variant.cyrus !== null && variant.cyrus > 0) descriptions.push(`巴猎岛 ${formatNumber.format(variant.cyrus)} 铃钱`);
  $("variant-info").innerHTML = `${swatches(variant.colors)} ${esc(descriptions.join(" · "))}`;
  const custom = $("custom-choice");
  const previous = custom.value;
  const choices = [["", "无需另算改色"]];
  if (variant.kits > 0) choices.push(["kits", "计入工作台改色"]);
  if (variant.cyrus > 0) choices.push(["cyrus", "计入巴猎岛改色"]);
  custom.innerHTML = choices.map(([value, label]) => option(value, label, previous === value)).join("");
  $("custom-field").hidden = choices.length === 1;
}

function renderOfferInfo() {
  const { item } = detailState;
  const offer = item.offers.find(choice => choice.id === $("offer-choice").value);
  const text = [];
  if (offer.notes) text.push(esc(offer.notes));
  if (offer.channel === "diy") {
    text.push(item.materials.length ? materialsHTML(item.materials) : "材料待核实。");
  }
  $("offer-info").innerHTML = text.join("<br>");
}

function openItem(id, preferredVariant) {
  const item = byId.get(id);
  const preferredOffer = item.offers.find(choice => choice.channel === filters.channel) || item.offers[0];
  const matchingVariants = variantsFor(item, filters.colors);
  const spec = [
    ["分类", [CATEGORY[item.category], item.subtype].filter(Boolean).join(" / ")],
    ["加入版本", item.version], ["占地", item.size ? sizeText(item) + " 格" : ""],
    ["快乐家主题", item.themes.join(" / ")], ["系列", item.series],
    ["卖出价格", item.sell !== null ? formatNumber.format(item.sell) + " 铃钱" : ""],
  ].filter(([, value]) => value);
  detailState = { item };
  $("detail-heading").innerHTML = `<h2 id="detail-title">${esc(displayName(item))}</h2>
    <p class="muted">${esc([item.cn ? item.en : "", item.ja].filter(Boolean).join(" · "))}</p>`;
  $("detail-body").innerHTML = `
    <dl class="detail-specs">${spec.map(([label, value]) => `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join("")}</dl>
    ${item.notes ? `<p class="detail-notes">${esc(item.notes)}</p>` : ""}
    <form id="add-item" class="detail-form">
      <div class="form-field"><label for="variant-choice">款式</label><select id="variant-choice">
      ${item.variants.map(variant => option(variant.id, variantLabel(variant) + (filters.colors.size && matchingVariants.includes(variant) ? " · 符合筛选" : ""), variant.id === preferredVariant)).join("")}</select>
      <div id="variant-info" class="muted"></div></div>
      <div class="form-field"><label for="offer-choice">获取渠道</label><select id="offer-choice">
      ${item.offers.map(offer => option(offer.id, offerLabel(offer), offer.id === preferredOffer.id)).join("")}</select>
      <p id="offer-info" class="muted"></p></div>
      <div id="custom-field" class="form-field" hidden><label for="custom-choice">改色费用</label><select id="custom-choice"></select></div>
      <div class="add-fields">
        <div class="form-field"><label for="group-choice">加入分区</label><select id="group-choice">${list.groups.map(group => option(group.id, group.name, list.active === group.id)).join("")}</select></div>
        <div class="form-field"><label for="quantity">数量</label><input id="quantity" type="number" min="1" max="9999" step="1" value="1" required></div>
      </div>
      <button class="button primary" type="submit">加入采购清单</button>
    </form>`;
  $("variant-choice").addEventListener("change", renderVariantInfo);
  $("offer-choice").addEventListener("change", renderOfferInfo);
  $("add-item").addEventListener("submit", addToWishlist);
  renderVariantInfo();
  renderOfferInfo();
  $("detail").showModal();
}

function newId() {
  return globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
}

function addToWishlist(event) {
  event.preventDefault();
  const group = list.groups.find(entry => entry.id === $("group-choice").value);
  const { item } = detailState;
  const variantId = $("variant-choice").value;
  const offerId = $("offer-choice").value;
  const quantity = $("quantity").valueAsNumber;
  const custom = $("custom-choice").value;
  const existing = group.lines.find(line => line.itemId === item.id && line.variantId === variantId && line.offerId === offerId && line.custom === custom);
  if (existing && existing.quantity + quantity > 9999) {
    $("quantity").setCustomValidity("该采购条目最多可添加 9999 件。");
    $("quantity").reportValidity();
    $("quantity").addEventListener("input", () => $("quantity").setCustomValidity(""), { once: true });
    return;
  }
  if (existing) existing.quantity += quantity;
  else group.lines.push({ id: newId(), itemId: item.id, name: displayName(item), variantId, offerId, quantity, custom });
  list.active = group.id;
  saveWishlist();
  $("detail").close();
  if (storageAvailable) toast(`已加入${group.name} · ${quantity} 件`);
}

function currentGroup() {
  return list.groups.find(group => group.id === list.active);
}

function updateWishlistBadge() {
  $("wishlist-count").textContent = formatNumber.format(list.groups.reduce((total, group) =>
    total + group.lines.reduce((count, line) => count + line.quantity, 0), 0));
}

function renderBudget(group) {
  const { costs, materials, unknown } = budgetFor(group.lines, byId);
  const totals = [...costs].map(([currency, amount]) => `<li><strong>${formatNumber.format(amount)}</strong> ${esc(CURRENCY[currency] || currency)}</li>`);
  const supplies = [...materials].sort(([left], [right]) => zhOrder.compare(left, right))
    .map(([name, quantity]) => ({ name, quantity }));
  $("budget").innerHTML = `<h3>${esc(group.name)} · 预算</h3>
    ${totals.length ? `<ul aria-label="货币与改造费用">${totals.join("")}</ul>` : '<p class="muted">暂无已知货币支出。</p>'}
    ${supplies.length ? `<p><strong>DIY 材料</strong> ${materialsHTML(supplies)}</p>` : ""}
    ${unknown ? `<p class="muted">${formatNumber.format(unknown)} 件物品的获取成本待核实，未计入总额。</p>` : ""}`;
}

function renderWishlist() {
  const group = currentGroup();
  $("groups").innerHTML = list.groups.map(entry =>
    `<button type="button" class="chip" data-group="${esc(entry.id)}" aria-pressed="${group.id === entry.id}">${esc(entry.name)}</button>`
  ).join("");
  $("list-lines").innerHTML = group.lines.length ? group.lines.map(line => {
    const item = byId.get(line.itemId);
    const variant = item?.variants.find(choice => choice.id === line.variantId);
    const missingOffer = !item?.offers.some(offer => offer.id === line.offerId);
    const name = item ? displayName(item) : line.name;
    return `<article class="list-line" data-line="${esc(line.id)}">
      <div class="line-top"><div class="line-title"><strong>${esc(name)}</strong>
      <small>${esc(variant ? variantLabel(variant) : "当前数据缺少此款式")}${line.custom === "kits" ? " · 工作台改色" : line.custom === "cyrus" ? " · 巴猎岛改色" : ""}</small></div>
      <button type="button" class="button quiet remove-line" aria-label="移除${esc(name)}">移除</button></div>
      <div class="line-controls"><input type="number" min="1" max="9999" step="1" value="${line.quantity}" aria-label="${esc(name)}数量">
      ${item ? `<select aria-label="${esc(name)}获取渠道">
        ${missingOffer ? option(line.offerId, "原渠道待核实", true) : ""}
        ${item.offers.map(offer => option(offer.id, offerLabel(offer), line.offerId === offer.id)).join("")}</select>` : ""}
      </div></article>`;
  }).join("") : '<div class="empty"><strong>分区里还没有物品</strong><p class="muted">从图鉴打开物品，并选择加入此分区。</p></div>';
  renderBudget(group);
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
    const unavailable = list.groups.flatMap(group => group.lines).filter(line => {
      const item = incoming.get(line.itemId);
      return !item?.variants.some(variant => variant.id === line.variantId) || !item?.offers.some(offer => offer.id === line.offerId);
    }).length;
    previewMessage(`版本 ${replacement.gameVersion} · ${replacement.items.length} 件。新增 ${added} 件，移除 ${dropped} 件。` +
      (unavailable ? ` ${unavailable} 条清单记录需要重新核对款式或渠道。` : ""), async () => {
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
  page = 1;
  renderResults();
});
document.addEventListener("keydown", event => {
  if (event.key === "/" && !event.metaKey && !event.ctrlKey && !document.querySelector("dialog[open]") &&
    !event.target.matches("input, textarea, select, [contenteditable]")) {
    event.preventDefault();
    $("query").focus();
  }
});
for (const id of dataInputs) $(id).addEventListener("change", event => {
  filters[id] = event.target.value;
  page = 1;
  renderResults();
});
$("categories").addEventListener("click", event => {
  const button = event.target.closest("[data-category]");
  if (!button) return;
  filters.category = button.dataset.category;
  for (const chip of $("categories").querySelectorAll("button")) chip.setAttribute("aria-pressed", String(chip === button));
  page = 1;
  renderResults();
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
  page = 1;
  renderResults();
});
$("reset").addEventListener("click", resetFilters);
$("cards").addEventListener("click", event => {
  const button = event.target.closest("[data-item]");
  if (button) openItem(button.dataset.item, button.dataset.variant);
});
$("pagination").addEventListener("click", event => {
  const button = event.target.closest("[data-page]");
  if (!button) return;
  page = Number(button.dataset.page);
  renderResults();
  $("results-count").scrollIntoView({ block: "start", behavior: "instant" });
});
$("wishlist-open").addEventListener("click", () => {
  renderWishlist();
  $("wishlist").showModal();
});
$("groups").addEventListener("click", event => {
  const button = event.target.closest("[data-group]");
  if (!button) return;
  list.active = button.dataset.group;
  saveWishlist();
  renderWishlist();
});
$("add-group").addEventListener("submit", event => {
  event.preventDefault();
  const name = $("group-name").value.trim();
  if (!name) return;
  if (list.groups.length >= 100 || list.groups.some(group => group.name === name)) {
    $("group-name").setCustomValidity("分区名称重复，或已达到 100 个分区。");
    $("group-name").reportValidity();
    $("group-name").addEventListener("input", () => $("group-name").setCustomValidity(""), { once: true });
    return;
  }
  const id = newId();
  list.groups.push({ id, name, lines: [] });
  list.active = id;
  $("group-name").value = "";
  saveWishlist();
  renderWishlist();
});
$("list-lines").addEventListener("change", event => {
  const row = event.target.closest("[data-line]");
  if (!row) return;
  const group = currentGroup();
  const line = group.lines.find(entry => entry.id === row.dataset.line);
  if (event.target.matches("input[type=number]")) {
    if (!event.target.checkValidity() || !Number.isInteger(event.target.valueAsNumber)) {
      event.target.value = line.quantity;
      return;
    }
    line.quantity = event.target.valueAsNumber;
  }
  if (event.target.matches("select")) line.offerId = event.target.value;
  saveWishlist();
  renderBudget(group);
});
$("list-lines").addEventListener("click", event => {
  const button = event.target.closest(".remove-line");
  if (!button) return;
  const group = currentGroup();
  group.lines = group.lines.filter(line => line.id !== button.closest("[data-line]").dataset.line);
  saveWishlist();
  renderWishlist();
});
$("export-list").addEventListener("click", () =>
  downloadFile("动森采购清单备份.json", JSON.stringify(list, null, 2), "application/json"));
$("import-list").addEventListener("change", async event => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    if (file.size > 15 * 1024 * 1024) throw new Error("备份文件超过 15 MB。");
    const incoming = validateWishlist(JSON.parse((await file.text()).replace(/^\uFEFF/, "")));
    if (!confirm(`恢复备份中的 ${incoming.groups.length} 个分区，并替换当前清单？`)) return;
    list = incoming;
    saveWishlist();
    renderWishlist();
  } catch (error) {
    alert(`无法恢复清单。 ${error.message}`);
  }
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
    previewMessage("已恢复内置数据，采购清单已保留。");
  } catch {
    setPack(BUILTIN);
    previewMessage("当前页面已恢复内置数据。浏览器未能清除已保存的导入数据。");
  }
});
if (matchMedia("(max-width: 760px)").matches) $("filters-panel").open = false;
setPack(BUILTIN);
dataStorage("get").then(saved => {
  if (saved && selectedData === null) setPack(validatePack(saved), true);
}).catch(() => {});
