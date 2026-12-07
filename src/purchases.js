const WISHLIST_STORAGE_KEY = "acnh-furniture:wishlist:v1";
const MAX_WISHLIST_GROUPS = 100;
const MAX_WISHLIST_TEXT_LENGTH = 300;

function originalList() {
  return { schema: 1, active: "village", groups: [
    { id: "village", name: "西南乡村", lines: [] },
    { id: "museum", name: "博物馆广场", lines: [] },
    { id: "shopping", name: "东北商业街", lines: [] },
  ] };
}

function validateWishlist(value) {
  const validString = text => typeof text === "string" && text.length > 0 && text.length <= MAX_WISHLIST_TEXT_LENGTH;
  if (!value || value.schema !== 1 || !Array.isArray(value.groups) || value.groups.length > MAX_WISHLIST_GROUPS) {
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
  if (!groupIds.has(value.active)) value.active = value.groups[0]?.id ?? null;
  return value;
}

function budgetFor(lines, byId) {
  const costs = new Map();
  const materials = new Map();
  let unknown = 0;
  const add = (map, key, amount) => map.set(key, (map.get(key) || 0) + amount);
  for (const line of lines) {
    const item = byId.get(line.itemId);
    const offer = item?.offers.find(option => option.id === line.offerId);
    const variant = item?.variants.find(option => option.id === line.variantId);
    if (!offer || !variant) {
      unknown += line.quantity;
      continue;
    }
    if (offer.channel === "diy" && item.materials.length) {
      const runs = Math.ceil(line.quantity / item.recipeYield);
      for (const material of item.materials) add(materials, material.name, material.quantity * runs);
    } else if (offer.price === null) {
      unknown += line.quantity;
    } else if (offer.price > 0) {
      add(costs, offer.currency, offer.price * line.quantity);
    }
    if (line.custom === "kits" && Number.isInteger(variant.kits)) add(costs, "kits", variant.kits * line.quantity);
    if (line.custom === "cyrus" && Number.isInteger(variant.cyrus)) add(costs, "bells", variant.cyrus * line.quantity);
  }
  return { costs, materials, unknown };
}

function offerLabel(offer) {
  return offer.price === null ? offer.label : `${offer.label} · ${priceLabel(offer)}`;
}

function materialsHTML(materials) {
  return materials.map(material => `${esc(material.name)} × ${formatNumber.format(material.quantity)}`).join("、");
}

function newId() {
  return globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
}

let wishlist = originalList();
try {
  const saved = localStorage.getItem(WISHLIST_STORAGE_KEY);
  if (saved) wishlist = validateWishlist(JSON.parse(saved));
} catch {}

let pendingPurchase = null;
let wishlistTrigger = null;

function currentGroup() {
  return wishlist.groups.find(group => group.id === wishlist.active);
}

function updateWishlistBadge() {
  const quantity = wishlist.groups.reduce((total, group) =>
    total + group.lines.reduce((count, line) => count + line.quantity, 0), 0);
  $("wishlist-count").textContent = formatNumber.format(quantity);
}

function saveWishlist(message = "") {
  try {
    localStorage.setItem(WISHLIST_STORAGE_KEY, JSON.stringify(wishlist));
  } catch {
    message = [message, "当前浏览器无法保存，请导出清单备份。"].filter(Boolean).join(" ");
  }
  $("wishlist-status").textContent = message;
  updateWishlistBadge();
}

function renderBudget(group) {
  const { costs, materials, unknown } = budgetFor(group.lines, byId);
  const totals = [...costs].map(([currency, amount]) =>
    `<li><strong>${formatNumber.format(amount)}</strong> ${esc(CURRENCY[currency] || currency)}</li>`);
  const supplies = [...materials].sort(([left], [right]) => zhOrder.compare(left, right))
    .map(([name, quantity]) => ({ name, quantity }));
  $("budget").innerHTML = `<h3>${esc(group.name)} · 预算</h3>
    ${totals.length ? `<ul aria-label="货币与改色费用">${totals.join("")}</ul>` : '<p class="muted">暂无已知货币支出。</p>'}
    ${supplies.length ? `<p><strong>DIY 材料</strong> ${materialsHTML(supplies)}</p>` : ""}
    ${unknown ? `<p class="muted">${formatNumber.format(unknown)} 件物品的获取成本待核实，未计入总额。</p>` : ""}`;
}

function addPurchaseLines(group, additions) {
  const lines = group.lines.map(line => ({ ...line }));
  for (const { itemId, variantId, offerId, quantity, custom } of additions) {
    const item = byId.get(itemId);
    if (!item?.variants.some(variant => variant.id === variantId) || !item.offers.some(offer => offer.id === offerId)) {
      throw new Error("物品或款式已变更，请重新选择。");
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) throw new Error("数量需为 1 至 9999 的整数。");
    const matching = lines.find(line =>
      line.itemId === itemId && line.variantId === variantId && line.offerId === offerId && line.custom === custom);
    if ((matching?.quantity || 0) + quantity > 9999 || !matching && lines.length >= 5000) {
      throw new Error("超过分区容量或单条 9999 件的数量上限。");
    }
    if (matching) matching.quantity += quantity;
    else lines.push({ id: newId(), itemId, name: displayName(item), variantId, offerId, quantity, custom });
  }
  group.lines = lines;
  wishlist.active = group.id;
}

function purchasePriceNote(offer) {
  if (!offer || offer.price === null) return "";
  return offer.price === 0 ? " · 免费" : ` · 单价 ${priceLabel(offer)}`;
}

function purchaseItemCard(name, item, variant, details, priceNote = "") {
  const art = item && variant
    ? footprint(item, variant) + itemImage(item, variant)
    : '<span class="no-purchase-image">无图</span>';
  return `<div class="purchase-item-card">
    <span class="purchase-thumb" aria-hidden="true">${art}</span>
    <div class="purchase-item-copy"><strong>${esc(name)}</strong>
    <small>${esc(details.filter(Boolean).join(" · "))}<span class="purchase-unit-price">${esc(priceNote)}</span></small></div>
  </div>`;
}

function renderWishlist() {
  const group = currentGroup();
  $("groups").innerHTML = wishlist.groups.map(entry =>
    `<div class="group-tab">
      <button type="button" class="chip" data-group="${esc(entry.id)}" aria-pressed="${group === entry}"
        title="${esc(entry.name)} · 双击改名" aria-keyshortcuts="F2"><span>${esc(entry.name)}</span></button>
      <button type="button" class="remove-group" data-remove-group="${esc(entry.id)}" aria-label="删除分区「${esc(entry.name)}」">×</button>
    </div>`
  ).join("");
  $("group-choice").innerHTML = wishlist.groups.map(entry => option(entry.id, entry.name, entry === group)).join("") ||
    option("", "请先添加分区", true);
  $("group-choice").disabled = !group;
  $("confirm-purchase").disabled = !group;
  $("copy-group").disabled = !group || wishlist.groups.length >= MAX_WISHLIST_GROUPS;
  renderWishlistContents(group);
}

function renderWishlistContents(group) {
  $("budget").hidden = !group;
  const container = $("list-lines");
  if (!group) {
    container.innerHTML = '<div class="empty"><strong>还没有采购分区</strong><p class="muted">添加分区后即可加入物品。</p></div>';
    return;
  }
  if (!group.lines.length) {
    container.innerHTML = '<div class="empty"><strong>分区里还没有物品</strong><p class="muted">从物品详情选择「加入清单」。</p></div>';
    renderBudget(group);
    return;
  }
  const existing = new Map();
  for (const child of container.children) {
    if (child.dataset?.lineKey) existing.set(child.dataset.lineKey, child);
  }
  const nodes = group.lines.map(line => {
    const item = byId.get(line.itemId);
    const variant = item?.variants.find(choice => choice.id === line.variantId);
    const selectedOffer = item?.offers.find(offer => offer.id === line.offerId);
    const original = rawItems.get(line.itemId);
    const imageVariant = variant || original?.variants.find(choice => choice.id === line.variantId);
    const artItem = variant ? item : original;
    const name = item ? displayName(item) : line.name;
    const custom = { kits: "工作台改色", cyrus: "巴猎岛改色" }[line.custom];
    const lineKey = `${line.id}|${line.itemId}|${line.variantId}|${line.custom}|${Boolean(variant)}`;
    const reused = existing.get(lineKey);
    if (reused) {
      const qtyInput = reused.querySelector('input[type="number"]');
      if (qtyInput && qtyInput.value !== String(line.quantity)) qtyInput.value = String(line.quantity);
      const offerSelect = reused.querySelector("select");
      if (offerSelect && offerSelect.value !== line.offerId) offerSelect.value = line.offerId;
      const unitPrice = reused.querySelector(".purchase-unit-price");
      if (unitPrice) unitPrice.textContent = purchasePriceNote(selectedOffer);
      return reused;
    }
    const details = [
      imageVariant && variantLabel(imageVariant),
      artItem?.size && sizeText(artItem),
      custom,
      !variant && "当前图鉴缺少此款式",
    ];
    return parseElement(`<article class="list-line" data-line="${esc(line.id)}" data-line-key="${esc(lineKey)}">
      ${purchaseItemCard(name, artItem, imageVariant, details, purchasePriceNote(selectedOffer))}
      <button type="button" class="button quiet remove-line" aria-label="移除${esc(name)}">移除</button>
      <div class="line-controls">
        <label class="line-quantity">数量 <input type="number" min="1" max="9999" step="1" value="${line.quantity}" aria-label="${esc(name)}数量"></label>
        ${item ? `<select aria-label="${esc(name)}获取渠道">
          ${!selectedOffer ? option(line.offerId, "原渠道待核实", true) : ""}
          ${item.offers.map(offer => option(offer.id, offer.label, line.offerId === offer.id)).join("")}</select>` : ""}
      </div></article>`);
  });
  const sameOrder = nodes.length === container.children.length &&
    nodes.every((node, idx) => container.children[idx] === node);
  if (!sameOrder) {
    container.replaceChildren(...nodes);
    syncLoadedImages(container);
  }
  renderBudget(group);
}

function showWishlistPanel() {
  const dialog = $("wishlist");
  if (!dialog.open) {
    if (desktop.matches) dialog.show();
    else {
      if ($("detail").open) $("detail").close();
      dialog.showModal();
    }
  }
  placeDetail();
}

function closeWishlist(restoreFocus = true) {
  if (!restoreFocus) wishlistTrigger = null;
  $("wishlist").close();
  placeDetail();
}

function openWishlist(item, variant, trigger) {
  wishlistTrigger = trigger;
  $("wishlist-status").textContent = "";
  $("add-purchase").reset();
  pendingPurchase = item && variant ? { itemId: item.id, variantId: variant.id } : null;
  $("add-purchase").hidden = !pendingPurchase;
  if (pendingPurchase) {
    $("purchase-item").innerHTML = purchaseItemCard(displayName(item), item, variant,
      [variantLabel(variant), item.size && sizeText(item)]);
    syncLoadedImages($("purchase-item"));
    const preferred = item.offers.find(offer => offer.channel === filters.channel) || item.offers[0];
    $("offer-choice").innerHTML = item.offers.map(offer => option(offer.id, offerLabel(offer), offer === preferred)).join("");
    const custom = [option("", "无需改色")];
    if (variant.kits > 0) custom.push(option("kits", `工作台 · ${variant.kits} 个改造工具组`));
    if (variant.cyrus > 0) custom.push(option("cyrus", `巴猎岛 · ${formatNumber.format(variant.cyrus)} 铃钱`));
    $("custom-choice").innerHTML = custom.join("");
    $("purchase-custom").hidden = custom.length === 1;
  }
  renderWishlist();
  showWishlistPanel();
  $("wishlist").scrollTop = 0;
  if (pendingPurchase) $("group-choice").focus({ preventScroll: true });
}

function selectWishlistGroup(id) {
  const group = wishlist.groups.find(entry => entry.id === id);
  if (!group || id === wishlist.active) return;
  wishlist.active = id;
  saveWishlist();
  $("group-choice").value = id;
  for (const button of $("groups").querySelectorAll("[data-group]")) {
    button.setAttribute("aria-pressed", String(button.dataset.group === id));
  }
  renderWishlistContents(group);
  popBubbleSurface($("list-lines"));
}

function renameWishlistGroup(button) {
  const group = wishlist.groups.find(entry => entry.id === button.dataset.group);
  if (!group || button.hidden) return;
  const form = document.createElement("form");
  form.className = "group-rename";
  const field = document.createElement("input");
  field.setAttribute("aria-label", "修改分区名称");
  field.enterKeyHint = "done";
  field.maxLength = MAX_WISHLIST_TEXT_LENGTH;
  field.required = true;
  field.value = group.name;
  form.append(field);

  const removeButton = button.nextElementSibling;
  const cancel = () => {
    field.removeEventListener("blur", cancel);
    button.hidden = false;
    removeButton.hidden = false;
    form.remove();
  };
  field.addEventListener("input", () => field.setCustomValidity(""));
  field.addEventListener("blur", cancel);
  field.addEventListener("keydown", event => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    if (event.isComposing) return;
    event.preventDefault();
    cancel();
    button.focus({ preventScroll: true });
  });
  form.addEventListener("submit", event => {
    event.preventDefault();
    const name = field.value.trim();
    if (!name || (name !== group.name && wishlist.groups.some(entry => entry.name === name))) {
      field.setCustomValidity(name ? "分区名称已存在。" : "请输入分区名称。");
      field.reportValidity();
      return;
    }
    cancel();
    if (name === group.name) {
      button.focus({ preventScroll: true });
      return;
    }
    group.name = name;
    saveWishlist(`已改名为「${name}」。`);
    renderWishlist();
    $("groups").querySelector(`[data-group="${CSS.escape(group.id)}"]`).focus({ preventScroll: true });
  });

  button.hidden = true;
  removeButton.hidden = true;
  button.parentElement.append(form);
  field.focus({ preventScroll: true });
  field.select();
}

function deleteWishlistGroup(id) {
  const index = wishlist.groups.findIndex(group => group.id === id);
  if (index < 0) return;
  const group = wishlist.groups[index];
  if (!confirm(`删除分区「${group.name}」及其中的所有物品？`)) return;
  wishlist.groups.splice(index, 1);
  if (wishlist.active === id) {
    wishlist.active = (wishlist.groups[index] || wishlist.groups[index - 1])?.id ?? null;
  }
  saveWishlist(`已删除分区「${group.name}」。`);
  renderWishlist();
  const focusTarget = $("groups").querySelector('[aria-pressed="true"]') || $("group-name");
  focusTarget.focus({ preventScroll: true });
}

function copyWishlistGroup() {
  const group = currentGroup();
  if (!group || wishlist.groups.length >= MAX_WISHLIST_GROUPS) return;
  const names = new Set(wishlist.groups.map(entry => entry.name));
  let name;
  for (let index = 1; ; index += 1) {
    const suffix = index === 1 ? "（副本）" : `（副本 ${index}）`;
    const prefix = group.name.slice(0, MAX_WISHLIST_TEXT_LENGTH - suffix.length).replace(/[\uD800-\uDBFF]$/, "");
    name = prefix + suffix;
    if (!names.has(name)) break;
  }
  const copy = { id: newId(), name, lines: group.lines.map(line => ({ ...line, id: newId() })) };
  wishlist.groups.push(copy);
  wishlist.active = copy.id;
  saveWishlist(`已复制为「${copy.name}」。`);
  renderWishlist();
  $("groups").querySelector('[aria-pressed="true"]').focus();
}

function setupWishlist() {
  $("wishlist-open").addEventListener("click", event => openWishlist(null, null, event.currentTarget));
  $("wishlist").addEventListener("close", () => {
    if ($("wishlist").open) return;
    pendingPurchase = null;
    placeDetail();
    const trigger = wishlistTrigger;
    wishlistTrigger = null;
    if (trigger?.isConnected && !trigger.closest("[hidden]")) trigger.focus({ preventScroll: true });
    else if (trigger && detailState) $("detail-title").focus({ preventScroll: true });
  });
  $("groups").addEventListener("click", event => {
    const removeButton = event.target.closest("[data-remove-group]");
    if (removeButton) {
      deleteWishlistGroup(removeButton.dataset.removeGroup);
      return;
    }
    const button = event.target.closest("[data-group]");
    if (button) {
      selectWishlistGroup(button.dataset.group);
      button.focus({ preventScroll: true });
    }
  });
  $("groups").addEventListener("dblclick", event => {
    const button = event.target.closest("[data-group]");
    if (button) renameWishlistGroup(button);
  });
  $("groups").addEventListener("keydown", event => {
    const button = event.target.closest("[data-group]");
    if (button && event.key === "F2") {
      event.preventDefault();
      renameWishlistGroup(button);
    }
  });
  $("group-choice").addEventListener("change", event => {
    selectWishlistGroup(event.target.value);
  });
  $("add-group").addEventListener("submit", event => {
    event.preventDefault();
    const nameField = $("group-name");
    const name = nameField.value.trim();
    if (!name) return;
    if (wishlist.groups.length >= MAX_WISHLIST_GROUPS || wishlist.groups.some(group => group.name === name)) {
      nameField.setCustomValidity(`分区名称重复，或已达到 ${MAX_WISHLIST_GROUPS} 个分区。`);
      nameField.reportValidity();
      nameField.addEventListener("input", () => nameField.setCustomValidity(""), { once: true });
      return;
    }
    const id = newId();
    wishlist.groups.push({ id, name, lines: [] });
    nameField.value = "";
    wishlist.active = id;
    saveWishlist();
    renderWishlist();
    popBubbleSurface($("list-lines"));
  });
  $("add-purchase").addEventListener("submit", event => {
    event.preventDefault();
    if (!pendingPurchase) return;
    const { itemId, variantId } = pendingPurchase;
    const item = byId.get(itemId);
    const group = wishlist.groups.find(entry => entry.id === $("group-choice").value);
    const amount = $("quantity").valueAsNumber;
    const offerId = $("offer-choice").value;
    const custom = $("custom-choice").value;
    if (!group || !item) {
      $("wishlist-status").textContent = "物品或分区已变更，请重新选择。";
      return;
    }
    try {
      addPurchaseLines(group, [{ itemId, variantId, offerId, quantity: amount, custom }]);
    } catch (error) {
      $("wishlist-status").textContent = error.message;
      return;
    }
    pendingPurchase = null;
    $("add-purchase").hidden = true;
    saveWishlist(`已将 ${amount} 件${displayName(item)}加入${group.name}。`);
    renderWishlist();
    const confirmation = $("wishlist-status");
    confirmation.focus({ preventScroll: true });
    popBubbleSurface(confirmation);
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
    } else if (event.target.matches("select")) {
      line.offerId = event.target.value;
      const offer = byId.get(line.itemId)?.offers.find(choice => choice.id === line.offerId);
      row.querySelector(".purchase-unit-price").textContent = purchasePriceNote(offer);
    }
    saveWishlist();
    renderBudget(group);
    popBubbleSurface($("budget"));
  });
  $("list-lines").addEventListener("click", event => {
    const button = event.target.closest(".remove-line");
    if (!button) return;
    const group = currentGroup();
    group.lines = group.lines.filter(line => line.id !== button.closest("[data-line]").dataset.line);
    saveWishlist();
    renderWishlist();
    popBubbleSurface($("budget"));
    $("groups").querySelector('[aria-pressed="true"]').focus();
  });
  $("copy-group").addEventListener("click", copyWishlistGroup);
  $("export-list").addEventListener("click", () =>
    downloadFile("动森采购清单备份.json", JSON.stringify(wishlist, null, 2), "application/json"));
  $("import-list").addEventListener("change", async event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    try {
      if (file.size > 15 * 1024 * 1024) throw new Error("备份文件超过 15 MB。");
      const incoming = validateWishlist(JSON.parse((await file.text()).replace(/^\uFEFF/, "")));
      if (!confirm(`导入备份中的 ${incoming.groups.length} 个分区，并替换当前采购清单？`)) return;
      wishlist = incoming;
      saveWishlist(`已导入 ${incoming.groups.length} 个采购分区。`);
      renderWishlist();
    } catch (error) {
      $("wishlist-status").textContent = `无法导入清单。 ${error.message}`;
    }
  });
  window.addEventListener("storage", event => {
    if (event.key !== WISHLIST_STORAGE_KEY) return;
    try { wishlist = event.newValue ? validateWishlist(JSON.parse(event.newValue)) : originalList(); }
    catch { return; }
    updateWishlistBadge();
    if ($("wishlist").open) renderWishlist();
  });
  updateWishlistBadge();
}
