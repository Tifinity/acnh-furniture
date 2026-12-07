const SCAN_FULL_IMAGE = [0, 0, 1000, 1000];
const SCAN_TYPES = ["image/jpeg", "image/png", "image/webp"];

function scanNameKeys(item) {
  return [item.cn, item.en, item.ja].filter(Boolean).map(cleanSearch);
}

function scanCandidates(names, partial = false) {
  const keys = names.map(cleanSearch).filter(Boolean);
  if (!keys.length) return [];
  const ranked = [];
  for (const item of byId.values()) {
    if (item.category === "creatures" || item.category === "clothing") continue;
    const itemKeys = scanNameKeys(item);
    const exact = keys.findIndex(key => itemKeys.includes(key));
    if (exact >= 0) ranked.push({ id: item.id, rank: exact });
    else if (partial && keys.some(key => itemKeys.some(name => name.includes(key)))) {
      ranked.push({ id: item.id, rank: keys.length });
    }
  }
  return ranked.sort((a, b) => a.rank - b.rank).slice(0, 8).map(match => match.id);
}

function scanSelectedVariant(item, label = "") {
  if (item.variants.length === 1) return item.variants[0].id;
  const key = cleanSearch(label);
  if (!key) return "";
  const matching = item.variants.filter(variant =>
    [variantLabel(variant), variant.name].some(name => cleanSearch(name) === key));
  return matching.length === 1 ? matching[0].id : "";
}

function scanMapBox(box, crop) {
  if (!box) return null;
  const [x, y, right, bottom] = crop;
  return [
    x + box[0] * (right - x) / 1000, y + box[1] * (bottom - y) / 1000,
    x + box[2] * (right - x) / 1000, y + box[3] * (bottom - y) / 1000,
  ];
}

function scanPosition(box) {
  return `left:${box[0] / 10}%;top:${box[1] / 10}%;width:${(box[2] - box[0]) / 10}%;height:${(box[3] - box[1]) / 10}%`;
}

function scanEncodeImage(image, crop) {
  const [left, top, right, bottom] = crop.map((value, index) =>
    Math.round(value * (index % 2 ? image.naturalHeight : image.naturalWidth) / 1000));
  const width = Math.max(1, right - left);
  const height = Math.max(1, bottom - top);
  const scale = Math.min(1, 1800 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d", { alpha: false });
  context.drawImage(image, left, top, width, height, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.9);
}

function setupRecognition() {
  const endpoint = document.querySelector('meta[name="recognition-api"]').content;
  if (!endpoint) return;
  const dialog = $("scan-dialog");
  const image = $("scan-image");
  const canvas = $("scan-canvas");
  const overlay = $("scan-overlay");
  const results = $("scan-results");
  const status = $("scan-status");
  const groupSelect = $("scan-group");
  const fileInput = $("scan-file");
  let imageUrl = "";
  let crop = SCAN_FULL_IMAGE;
  let rows = [];
  let request = null;
  let activeRow = "";
  let drawing = "";
  let drag = null;

  function drawOverlay(draft = null) {
    const cropBox = draft || (crop !== SCAN_FULL_IMAGE ? crop : null);
    overlay.innerHTML = (cropBox ? `<span class="scan-crop-box" style="${scanPosition(cropBox)}"></span>` : "") +
      rows.map((row, index) => row.box && !row.added ?
        `<button type="button" class="scan-marker" data-scan-mark="${esc(row.id)}" style="${scanPosition(row.box)}"
          aria-label="定位第 ${index + 1} 项 ${esc(row.label)}" aria-pressed="${row.id === activeRow}"><span>${index + 1}</span></button>` : "").join("");
  }

  function checkedRows() {
    return rows.filter(row => row.include && !row.added && row.itemId && row.variantId && row.offerId);
  }

  function renderCommit() {
    const count = checkedRows().reduce((sum, row) => sum + row.quantity, 0);
    $("scan-commit").disabled = !count || !!request || !groupSelect.value;
    $("scan-commit").textContent = count ? `加入 ${count} 件物品` : "加入已选物品";
  }

  function showRow(row, index) {
    const item = byId.get(row.itemId);
    const selectedVariant = item?.variants.find(variant => variant.id === row.variantId);
    const candidates = row.candidates.map(id => byId.get(id)).filter(Boolean);
    const checkbox = `<input type="checkbox" data-scan-field="include" aria-label="选中第 ${index + 1} 项"
      ${row.include ? "checked" : ""} ${!row.variantId || !row.offerId ? "disabled" : ""}>`;
    const title = item ? displayName(item) : row.label;
    const statusLabel = row.added ? "已加入" : row.kind === "scene" && !item ? "场景布置" :
      !row.include && (row.uncertain || !selectedVariant) ? "待核对" : "";
    return `<article class="scan-row" id="scan-row-${esc(row.id)}" data-scan-row="${esc(row.id)}" tabindex="-1">
      <header class="scan-row-header">
        <span class="scan-row-number">${index + 1}</span>
        <strong>${esc(title)}</strong>
        ${statusLabel ? `<span class="muted">${statusLabel}</span>` : ""}
        ${row.added ? "" : checkbox}
      </header>
      ${row.added ? "" : `
        ${row.kind === "scene" && !item && !row.searchOpen ? `<div class="scan-row-tools"><button class="button quiet" type="button" data-scan-action="search">匹配图鉴</button></div>` :
          `<form class="scan-lookup" data-scan-lookup>
            <input type="search" name="query" aria-label="搜索第 ${index + 1} 项的图鉴名称" placeholder="按名称搜图鉴" value="${esc(row.query)}" maxlength="120" required>
            <button class="button outline" type="submit">查找</button>
          </form>`}
        ${candidates.length ? `<label class="scan-field">图鉴物品<select data-scan-field="itemId">
          ${option("", "选择物品", !item)}${candidates.map(candidate =>
            option(candidate.id, displayName(candidate), candidate.id === row.itemId)).join("")}
          </select></label>` : ""}
        ${row.noMatch ? '<p class="muted">这个名称在图鉴里没有匹配项。</p>' : ""}
        ${item ? `<div class="scan-item">
          ${selectedVariant ? `<span class="purchase-thumb" aria-hidden="true">${footprint(item, selectedVariant)}${itemImage(item, selectedVariant, "", true)}</span>` : ""}
          <div class="scan-item-fields">
            <label class="scan-field">款式<select data-scan-field="variantId">
              ${option("", "选择款式", !selectedVariant)}${item.variants.map(variant =>
                option(variant.id, variantLabel(variant), variant.id === row.variantId)).join("")}
            </select></label>
            <label class="scan-field">获取<select data-scan-field="offerId">${item.offers.map(offer =>
              option(offer.id, offerLabel(offer), offer.id === row.offerId)).join("")}</select></label>
            <label class="scan-field">数量<input type="number" data-scan-field="quantity" value="${row.quantity}" min="1" max="9999" step="1" required></label>
          </div></div>` : ""}
        <button class="button quiet scan-remove" type="button" data-scan-action="remove" aria-label="移除第 ${index + 1} 项">移除</button>`}
    </article>`;
  }

  function renderRows(focus) {
    results.innerHTML = rows.length ? rows.map(showRow).join("") : '<p class="muted">识别完成后，可以逐项核对，也可以手动补充。</p>';
    syncLoadedImages(results);
    drawOverlay();
    $("scan-purchase").hidden = !rows.some(row => row.itemId && !row.added);
    renderCommit();
    if (focus) {
      const row = $(`scan-row-${activeRow}`);
      (row?.querySelector(focus) || row)?.focus({ preventScroll: true });
    }
  }

  function changeItem(row, itemId, variant = "") {
    const item = byId.get(itemId);
    row.itemId = item?.id || "";
    row.variantId = item ? scanSelectedVariant(item, variant) : "";
    row.offerId = item?.offers[0]?.id || "";
    row.include = false;
  }

  function newRow(data = {}, selection = SCAN_FULL_IMAGE) {
    const candidates = data.kind === "scene" ? [] : scanCandidates([...(data.names || []), data.label || ""]);
    const row = {
      id: newId(), label: data.label || "手动补项", kind: data.kind, uncertain: data.uncertain,
      box: scanMapBox(data.box, selection), candidates, quantity: 1, query: "", searchOpen: false, added: false,
    };
    changeItem(row, candidates.length === 1 ? candidates[0] : "", data.variant);
    row.include = Boolean(row.variantId && row.offerId && !row.uncertain);
    return row;
  }

  function setDrawing(mode = "") {
    drawing = mode;
    drag = null;
    $("scan-crop").setAttribute("aria-pressed", String(mode === "crop"));
    $("scan-box-add").setAttribute("aria-pressed", String(mode === "item"));
    canvas.classList.toggle("scan-drawing", Boolean(mode));
    drawOverlay();
  }

  function setBusy(busy) {
    for (const id of ["scan-run", "scan-crop", "scan-box-add", "scan-reset-crop", "scan-add", "scan-file"]) $(id).disabled = busy;
    results.inert = busy;
    renderCommit();
  }

  for (const id of ["scan-open", "scan-open-phone"]) {
    $(id).hidden = false;
    $(id).addEventListener("click", () => {
      if ($("wishlist").open) closeWishlist(false);
      if ($("detail").open) $("detail").close();
      groupSelect.innerHTML = wishlist.groups.map(group => option(group.id, group.name, group.id === wishlist.active)).join("") ||
        option("", "请先在采购清单中添加分区", true);
      groupSelect.disabled = !wishlist.groups.length;
      renderCommit();
      dialog.showModal();
    });
  }
  dialog.addEventListener("close", () => {
    request?.abort();
    setDrawing();
  });

  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];
    if (!file) return;
    if (!SCAN_TYPES.includes(file.type) || file.size > 20 * 1024 * 1024) {
      fileInput.value = "";
      status.textContent = "请选择 20 MB 以内的 JPEG、PNG 或 WebP 图片。";
      return;
    }
    fileInput.disabled = true;
    $("scan-run").disabled = true;
    status.textContent = "正在读取截图…";
    let url;
    try {
      const bytes = await file.arrayBuffer();
      url = URL.createObjectURL(new Blob([bytes], { type: file.type }));
      const decoded = new Image();
      decoded.src = url;
      await decoded.decode();
      if (imageUrl) URL.revokeObjectURL(imageUrl);
      imageUrl = url;
      image.src = url;
      crop = SCAN_FULL_IMAGE;
      rows = [];
      activeRow = "";
      setDrawing();
      $("scan-reset-crop").hidden = true;
      $("scan-workspace").hidden = false;
      status.textContent = "可以识别整张图，也可以先框选游戏画面。";
      renderRows();
    } catch {
      if (url) URL.revokeObjectURL(url);
      status.textContent = "这张图片无法读取，请重新选择。";
    } finally {
      fileInput.value = "";
      fileInput.disabled = false;
      $("scan-run").disabled = !imageUrl;
    }
  });

  $("scan-crop").addEventListener("click", () => {
    setDrawing(drawing === "crop" ? "" : "crop");
    if (drawing) status.textContent = "在图片上拖动，框出要识别的范围。";
  });
  $("scan-box-add").addEventListener("click", () => {
    setDrawing(drawing === "item" ? "" : "item");
    if (drawing) status.textContent = "在图片上拖动，框出漏掉的物件。";
  });
  $("scan-reset-crop").addEventListener("click", () => {
    crop = SCAN_FULL_IMAGE;
    $("scan-reset-crop").hidden = true;
    setDrawing();
    status.textContent = "下一次识别会使用整张图。";
  });
  function point(event) {
    const bounds = canvas.getBoundingClientRect();
    const clamp = value => Math.max(0, Math.min(1000, value));
    return [clamp((event.clientX - bounds.left) * 1000 / bounds.width),
      clamp((event.clientY - bounds.top) * 1000 / bounds.height)];
  }
  function dragBox(event) {
    const [x, y] = point(event);
    return [Math.min(x, drag.x), Math.min(y, drag.y), Math.max(x, drag.x), Math.max(y, drag.y)];
  }
  canvas.addEventListener("pointerdown", event => {
    if (!drawing || !event.isPrimary || event.button !== 0) return;
    const [x, y] = point(event);
    drag = { x, y, id: event.pointerId };
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", event => {
    if (drag?.id === event.pointerId) drawOverlay(dragBox(event));
  });
  canvas.addEventListener("pointerup", event => {
    if (drag?.id !== event.pointerId) return;
    const box = dragBox(event);
    const mode = drawing;
    setDrawing();
    if (box[2] - box[0] <= 15 || box[3] - box[1] <= 15) return;
    if (mode === "item") {
      addManualRow(box);
      status.textContent = "已标出漏项。请搜索图鉴名称。";
    } else {
      crop = box;
      $("scan-reset-crop").hidden = false;
      status.textContent = "已框选范围。重新识别会更新当前结果。";
      drawOverlay();
    }
  });
  canvas.addEventListener("pointercancel", () => setDrawing());
  overlay.addEventListener("click", event => {
    const marker = event.target.closest("[data-scan-mark]");
    if (!marker || drawing) return;
    activeRow = marker.dataset.scanMark;
    const row = $(`scan-row-${activeRow}`);
    row.scrollIntoView({ block: "nearest" });
    row.focus({ preventScroll: true });
    drawOverlay();
  });

  $("scan-run").addEventListener("click", async () => {
    if (request || !image.naturalWidth) return;
    setDrawing();
    const selection = crop;
    request = new AbortController();
    setBusy(true);
    status.textContent = "MiniMax 正在识别截图…";
    try {
      const response = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ image: scanEncodeImage(image, selection) }), signal: request.signal,
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || `识图接口暂不可用（HTTP ${response.status}）。`);
      if (!Array.isArray(payload.objects)) throw new Error("识图接口未返回有效数据。");
      rows = payload.objects.map(object => newRow(object, selection));
      activeRow = "";
      status.textContent = rows.length ? `找到 ${rows.length} 处布置。请核对物品、款式和数量。` : "这张图没有识别出物件。可以缩小识别范围，或手动补充。";
      renderRows();
    } catch (error) {
      status.textContent = request.signal.aborted ? "已取消本次识别。" : error.message;
    } finally {
      request = null;
      setBusy(false);
    }
  });

  function addManualRow(box) {
    const row = newRow({ box, uncertain: true });
    rows.push(row);
    activeRow = row.id;
    renderRows('input[name="query"]');
    $(`scan-row-${row.id}`).scrollIntoView({ block: "nearest" });
  }
  $("scan-add").addEventListener("click", () => addManualRow());
  results.addEventListener("submit", event => {
    event.preventDefault();
    const row = rows.find(entry => entry.id === event.target.closest("[data-scan-row]")?.dataset.scanRow);
    if (!row) return;
    row.query = new FormData(event.target).get("query").trim();
    const matches = scanCandidates([row.query], true);
    row.noMatch = matches.length === 0;
    row.candidates = [...new Set([...matches, ...row.candidates])];
    if (matches.length === 1 && row.itemId !== matches[0]) changeItem(row, matches[0]);
    activeRow = row.id;
    renderRows(matches.length ? '[data-scan-field="itemId"]' : 'input[name="query"]');
  });
  results.addEventListener("change", event => {
    const field = event.target.dataset.scanField;
    const row = rows.find(entry => entry.id === event.target.closest("[data-scan-row]")?.dataset.scanRow);
    if (!field || !row) return;
    activeRow = row.id;
    if (field === "itemId") changeItem(row, event.target.value);
    else if (field === "include") row.include = event.target.checked;
    else if (field === "quantity") {
      if (event.target.checkValidity()) row.quantity = event.target.valueAsNumber;
      event.target.value = row.quantity;
    } else row[field] = event.target.value;
    if (field === "itemId" || field === "variantId") renderRows(`[data-scan-field="${field}"]`);
    else {
      if (field === "include") {
        const header = $(`scan-row-${row.id}`)?.querySelector(".scan-row-header");
        const badge = header?.querySelector(".muted");
        const statusLabel = !row.include && (row.uncertain || !row.variantId) ? "待核对" : "";
        if (badge) {
          if (statusLabel) badge.textContent = statusLabel;
          else badge.remove();
        } else if (statusLabel && header) {
          const span = document.createElement("span");
          span.className = "muted";
          span.textContent = statusLabel;
          header.insertBefore(span, header.querySelector("input"));
        }
      }
      renderCommit();
    }
  });
  results.addEventListener("click", event => {
    const button = event.target.closest("[data-scan-action]");
    const row = rows.find(entry => entry.id === button?.closest("[data-scan-row]")?.dataset.scanRow);
    if (!row) return;
    if (button.dataset.scanAction === "remove") {
      rows = rows.filter(entry => entry !== row);
      renderRows();
      $("scan-add").focus({ preventScroll: true });
    } else {
      row.searchOpen = true;
      activeRow = row.id;
      renderRows('input[name="query"]');
    }
  });
  $("scan-purchase").addEventListener("submit", event => {
    event.preventDefault();
    const chosen = checkedRows();
    const group = wishlist.groups.find(entry => entry.id === groupSelect.value);
    if (!group || !chosen.length || request) return;
    try {
      addPurchaseLines(group, chosen.map(row => ({ ...row, custom: "" })));
    } catch (error) {
      status.textContent = error.message;
      return;
    }
    for (const row of chosen) row.added = true;
    const quantity = chosen.reduce((sum, row) => sum + row.quantity, 0);
    const message = `已将 ${quantity} 件物品加入${group.name}。`;
    saveWishlist(message);
    status.textContent = $("wishlist-status").textContent;
    renderWishlist();
    renderRows();
    status.setAttribute("tabindex", "-1");
    status.focus({ preventScroll: true });
  });

  $("offline-download").href = "./index.html?offline";
}
