const WISHLIST_STORAGE_KEY = "acnh-furniture:wishlist:v1";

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
    `<button type="button" class="chip" data-group="${esc(entry.id)}" aria-pressed="${group.id === entry.id}">${esc(entry.name)}</button>`
  ).join("");
  $("group-choice").innerHTML = wishlist.groups.map(entry => option(entry.id, entry.name, entry.id === group.id)).join("");
  $("list-lines").innerHTML = group.lines.length ? group.lines.map(line => {
    const item = byId.get(line.itemId);
    const variant = item?.variants.find(choice => choice.id === line.variantId);
    const selectedOffer = item?.offers.find(offer => offer.id === line.offerId);
    const original = rawItems.get(line.itemId);
    const imageVariant = variant || original?.variants.find(choice => choice.id === line.variantId);
    const artItem = variant ? item : original;
    const name = item ? displayName(item) : line.name;
    const custom = { kits: "工作台改色", cyrus: "巴猎岛改色" }[line.custom];
    const details = [
      imageVariant && variantLabel(imageVariant),
      artItem?.size && sizeText(artItem),
      custom,
      !variant && "当前图鉴缺少此款式",
    ];
    return `<article class="list-line" data-line="${esc(line.id)}">
      ${purchaseItemCard(name, artItem, imageVariant, details, purchasePriceNote(selectedOffer))}
      <button type="button" class="button quiet remove-line" aria-label="移除${esc(name)}">移除</button>
      <div class="line-controls">
        <label class="line-quantity">数量 <input type="number" min="1" max="9999" step="1" value="${line.quantity}" aria-label="${esc(name)}数量"></label>
        ${item ? `<select aria-label="${esc(name)}获取渠道">
          ${!selectedOffer ? option(line.offerId, "原渠道待核实", true) : ""}
          ${item.offers.map(offer => option(offer.id, offer.label, line.offerId === offer.id)).join("")}</select>` : ""}
      </div></article>`;
  }).join("") : '<div class="empty"><strong>分区里还没有物品</strong><p class="muted">从物品详情选择「加入清单」。</p></div>';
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
  if (!wishlist.groups.some(group => group.id === id)) return;
  wishlist.active = id;
  saveWishlist();
  renderWishlist();
  releaseBubbles($("groups").querySelector('[aria-pressed="true"]'));
  popBubbleSurface($("list-lines"));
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
    const button = event.target.closest("[data-group]");
    if (button) {
      selectWishlistGroup(button.dataset.group);
      $("groups").querySelector('[aria-pressed="true"]').focus();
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
    if (wishlist.groups.length >= 100 || wishlist.groups.some(group => group.name === name)) {
      nameField.setCustomValidity("分区名称重复，或已达到 100 个分区。");
      nameField.reportValidity();
      nameField.addEventListener("input", () => nameField.setCustomValidity(""), { once: true });
      return;
    }
    const id = newId();
    wishlist.groups.push({ id, name, lines: [] });
    nameField.value = "";
    selectWishlistGroup(id);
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
    if (!group || !item?.variants.some(variant => variant.id === variantId) || !item.offers.some(offer => offer.id === offerId)) {
      $("wishlist-status").textContent = "物品或分区已变更，请重新选择。";
      return;
    }
    if (!Number.isInteger(amount) || amount < 1 || amount > 9999) return;
    const matching = group.lines.find(line =>
      line.itemId === itemId && line.variantId === variantId && line.offerId === offerId && line.custom === custom);
    if ((matching?.quantity || 0) + amount > 9999 || !matching && group.lines.length >= 5000) {
      $("wishlist-status").textContent = "超过分区容量或单条 9999 件的数量上限。";
      return;
    }
    if (matching) matching.quantity += amount;
    else group.lines.push({ id: newId(), itemId, name: displayName(item), variantId, offerId, quantity: amount, custom });
    wishlist.active = group.id;
    pendingPurchase = null;
    $("add-purchase").hidden = true;
    saveWishlist(`已将 ${amount} 件${displayName(item)}加入${group.name}。`);
    renderWishlist();
    const confirmation = $("wishlist-status");
    confirmation.focus({ preventScroll: true });
    releaseBubbles(confirmation);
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
  $("export-list").addEventListener("click", () =>
    downloadFile("动森采购清单备份.json", JSON.stringify(wishlist, null, 2), "application/json"));
  $("import-list").addEventListener("change", async event => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    try {
      if (file.size > 15 * 1024 * 1024) throw new Error("备份文件超过 15 MB。");
      const incoming = validateWishlist(JSON.parse((await file.text()).replace(/^\uFEFF/, "")));
      if (!confirm(`恢复备份中的 ${incoming.groups.length} 个分区，并替换当前采购清单？`)) return;
      wishlist = incoming;
      saveWishlist(`已恢复 ${incoming.groups.length} 个采购分区。`);
      renderWishlist();
    } catch (error) {
      $("wishlist-status").textContent = `无法恢复清单。 ${error.message}`;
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
