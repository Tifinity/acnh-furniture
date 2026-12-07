const CATEGORY = {
  furniture: "家具", small: "小物件", wall: "壁挂物", ceiling: "天花板装饰",
  wallpaper: "壁纸", flooring: "地板", rug: "地垫", clothing: "服饰", fossils: "化石", creatures: "生物", plants: "植物",
};
const CREATURE_CATEGORIES = { fish: "鱼类", insects: "昆虫", sea: "海洋生物" };
const CREATURE_FILTERS = new Map(Object.entries(CREATURE_CATEGORIES).map(([id, label]) => [label, id]));
const FILTER_CATEGORIES = { ...CATEGORY, ...CREATURE_CATEGORIES };
const CURRENCY = {
  bells: "铃钱", miles: "里数", poki: "波奇币", hotel: "旅馆券",
  hearts: "爱心结晶", points: "狸端机点数", kits: "改造工具组",
};
const CHANNEL = {
  shop: "Nook 商店", shopping: "Nook 购物", diy: "DIY / 烹饪",
  miles: "狸端机里数", hotel: "旅馆纪念品店", poki: "快乐家波奇币",
  amiibo: "amiibo 联动", event: "活动 / 限时", fashion: "服饰商店",
  merchant: "特殊商人", capture: "捕捉 / 钓鱼 / 潜水",
  nature: "采集 / 种植", gift: "礼物 / 奖励", other: "其他",
};
const COLOR = {
  Black: ["黑", "#323d37"], White: ["白", "#fffdf4"], Gray: ["灰", "#a0aba4"],
  Brown: ["棕", "#9a6347"], Beige: ["米", "#ddc6a4"], Red: ["红", "#c85a57"],
  Pink: ["粉", "#dfa1ad"], Orange: ["橙", "#e8a064"], Yellow: ["黄", "#e0c05e"],
  Green: ["绿", "#79a56d"], Aqua: ["浅蓝", "#91c6bf"], Blue: ["蓝", "#638eb7"],
  Purple: ["紫", "#a384b8"], Colorful: ["多色", "#cfaa96"],
};
const FURNITURE = new Set(["furniture", "small", "wall", "ceiling"]);
const PAGE_SIZE = 24;
const formatNumber = new Intl.NumberFormat("zh-CN");
const zhOrder = new Intl.Collator("zh-Hans-u-co-pinyin", { numeric: true });
const versionOrder = new Intl.Collator("en", { numeric: true });
const CN_ALIASES = [
  [/(lego)/i, "乐高"], [/(splatoon|splat|super sea snail|inkling|octoling)/i, "斯普拉遁 喷射战士"],
  [/(zelda|master sword|hyrule|zonai|triforce)/i, "塞尔达 旷野之息"],
];

function cleanSearch(text) {
  return text.normalize("NFKC").toLowerCase().replace(/[\p{P}\p{S}\s]+/gu, "");
}

function displayName(item) {
  return item.cn || item.en;
}

function sizeText(item) {
  return item.size ? item.size.join("×") : "—";
}

function searchKey(item) {
  const aliases = CN_ALIASES.filter(([pattern]) => pattern.test(item.en) || pattern.test(item.series)).map(([, name]) => name);
  return [item.cn, item.en, item.ja, CATEGORY[item.category], item.subtype, item.series, ...aliases]
    .filter(Boolean).map(cleanSearch).join(" ");
}

function isSubsequence(query, word) {
  let index = 0;
  for (const letter of word) {
    if (letter === query[index]) index += 1;
    if (index === query.length) return true;
  }
  return false;
}

function matchScore(key, tokens) {
  let score = 0;
  for (const token of tokens) {
    if (key.includes(token)) continue;
    if (/^[a-z]{3,}$/.test(token) && key.split(" ").some(word => isSubsequence(token, word))) {
      score += 1;
      continue;
    }
    return -1;
  }
  return score;
}

function makeIndex(items) {
  return items.map(item => ({ item, key: searchKey(item) }));
}

function filterCategory(item) {
  return item.category === "creatures" ? CREATURE_FILTERS.get(item.subtype) ?? item.category : item.category;
}

function variantsFor(item, colors) {
  return colors.size ? item.variants.filter(variant => variant.colors.some(color => colors.has(color))) : item.variants;
}

function ownedKey(item, variant) {
  return JSON.stringify([item.id, variant.id]);
}

function findResults(index, filters, owned = new Set()) {
  const tokens = filters.query.trim().split(/\s+/).map(cleanSearch).filter(Boolean);
  const selection = [];
  for (const { item, key } of index) {
    if (filters.category && filterCategory(item) !== filters.category) continue;
    if (filters.version && !(item.version === filters.version || item.version.startsWith(filters.version + "."))) continue;
    if (filters.size && sizeText(item) !== filters.size) continue;
    if (filters.theme && !item.themes.includes(filters.theme)) continue;
    if (filters.channel && !item.offers.some(offer => offer.channel === filters.channel)) continue;
    const variants = variantsFor(item, filters.colors).filter(variant =>
      !filters.ownership || owned.has(ownedKey(item, variant)) === (filters.ownership === "owned"));
    if (!variants.length) continue;
    const score = matchScore(key, tokens);
    if (score >= 0) selection.push({ item, variant: variants[0], score });
  }
  const compareSize = item => item.size ? item.size[0] * item.size[1] : Infinity;
  return selection.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    if (filters.sort === "version" && a.item.version !== b.item.version) return versionOrder.compare(b.item.version, a.item.version);
    if (filters.sort === "size" && compareSize(a.item) !== compareSize(b.item)) return compareSize(a.item) - compareSize(b.item);
    return zhOrder.compare(displayName(a.item), displayName(b.item));
  });
}

function priceLabel(offer) {
  if (!offer) return "渠道待核实";
  if (offer.channel === "diy") return "需制作";
  if (offer.price === null) return offer.label;
  if (offer.price === 0) return ["capture", "nature"].includes(offer.channel) ? offer.label : "免费";
  return `${formatNumber.format(offer.price)} ${CURRENCY[offer.currency] || offer.currency}`;
}

function variantLabel(variant) {
  return [variant.name, variant.pattern].filter(Boolean).join(" / ") || "默认款式";
}

function escapeText(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function validatePack(pack) {
  if (!pack || pack.schema !== 1 || !Array.isArray(pack.items) || !pack.items.length || pack.items.length > 20000) {
    throw new Error("需要本工具格式的图鉴数据，且至少包含一条物品。");
  }
  const asText = value => typeof value === "string" && value.length <= 4000;
  const asCount = value => Number.isSafeInteger(value) && value >= 0 && value <= 100000000;
  const optionalCount = value => value === null || asCount(value);
  if (!asText(pack.gameVersion) || !/^\d+\.\d+\.\d+$/.test(pack.gameVersion)) throw new Error("游戏版本格式错误。");
  const ids = new Set();
  for (const item of pack.items) {
    const validName = item && item.en && ["id", "en", "cn", "ja", "subtype", "version", "notes", "series"]
      .every(field => asText(item[field]));
    if (!validName || !/^(?:wear-)?\d+$/.test(item.id) || ids.has(item.id) || !Object.hasOwn(CATEGORY, item.category)) {
      throw new Error(`物品 ID 重复、分类或必需字段无效（${item?.id ?? "无 ID"}）。`);
    }
    ids.add(item.id);
    const uniqueEntries = entries => Array.isArray(entries) && entries.length > 0 &&
      entries.every(entry => entry && entry.id && asText(entry.id)) && new Set(entries.map(entry => entry.id)).size === entries.length;
    if ((item.size !== null && !(Array.isArray(item.size) && item.size.length === 2 && item.size.every(
      dimension => typeof dimension === "number" && dimension > 0 && dimension <= 99 && Number.isInteger(dimension * 2)
    ))) || !Array.isArray(item.themes) || !item.themes.every(asText) || !optionalCount(item.sell)) {
      throw new Error(`物品 ${item.id} 的尺寸、主题或售价格式错误。`);
    }
    if (!uniqueEntries(item.variants) || !item.variants.every(variant =>
      asText(variant.name) && asText(variant.pattern) && Array.isArray(variant.colors) && variant.colors.every(asText)
      && optionalCount(variant.kits) && optionalCount(variant.cyrus) &&
      typeof variant.bodyCustomize === "boolean" && typeof variant.patternCustomize === "boolean")) {
      throw new Error(`物品 ${item.id} 的款式格式错误。`);
    }
    if (!uniqueEntries(item.offers) || !item.offers.every(offer =>
      Object.hasOwn(CHANNEL, offer.channel) && asText(offer.label) && asText(offer.notes) &&
      asText(offer.currency) && optionalCount(offer.price) && (offer.price === null || offer.price === 0 || offer.currency))) {
      throw new Error(`物品 ${item.id} 的购买渠道或价格格式错误。`);
    }
    if (item.hhaPoints != null && !asCount(item.hhaPoints) ||
        item.catalogStatus != null && !asText(item.catalogStatus) ||
        item.events != null && (!Array.isArray(item.events) || !item.events.every(event =>
          event && ["name", "north", "south", "year"].every(field => asText(event[field]))))) {
      throw new Error(`物品 ${item.id} 的附加详情格式错误。`);
    }
    if (item.capture != null && (!["location", "weather", "shadow"].every(field => asText(item.capture[field])) ||
        ![item.capture.north, item.capture.south].every(months =>
          Array.isArray(months) && months.length === 12 && months.every(asText)))) {
      throw new Error(`物品 ${item.id} 的出没时间格式错误。`);
    }
    if (!asCount(item.recipeYield) || item.recipeYield === 0 || !Array.isArray(item.materials) || !item.materials.every(
      entry => entry && asText(entry.name) && asCount(entry.quantity) && entry.quantity > 0
    )) throw new Error(`物品 ${item.id} 的配方格式错误。`);
  }
  return pack;
}

const OPTIONAL_ITEM_FIELDS = ["hhaPoints", "catalogStatus", "events", "capture"];
const CSV_COLUMNS = ["id", "category", "cn", "en", "ja", "subtype", "version", "series", "size",
  "themes", "variants", "offers", "materials", "recipeYield", "sell", "notes", "gameVersion", ...OPTIONAL_ITEM_FIELDS];
const CSV_STRUCTURED = new Set(["size", "themes", "variants", "offers", "materials", "recipeYield", "sell", "hhaPoints", "events", "capture"]);

function catalogCSV(pack) {
  const quote = value => '"' + String(value).replaceAll('"', '""') + '"';
  return "\uFEFF" + [CSV_COLUMNS.join(","), ...pack.items.map(item => CSV_COLUMNS.map(column => {
    if (CSV_STRUCTURED.has(column)) return quote(JSON.stringify(item[column] ?? null));
    const text = column === "gameVersion" ? pack.gameVersion : item[column] ?? "";
    return quote(/^[=+\-@\t\r]/.test(text) ? "'" + text : text);
  }).join(","))].join("\r\n");
}

function readCSV(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  text = text.replace(/^\uFEFF/, "");
  for (let position = 0; position < text.length; position += 1) {
    const char = text[position];
    if (char === '"' && (quoted || cell === "")) {
      if (quoted && text[position + 1] === '"') {
        cell += '"';
        position += 1;
      } else quoted = !quoted;
    } else if (!quoted && (char === "," || char === "\r" || char === "\n")) {
      row.push(cell);
      cell = "";
      if (char !== ",") {
        if (char === "\r" && text[position + 1] === "\n") position += 1;
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else cell += char;
  }
  if (quoted) throw new Error("CSV 中存在未闭合的引号。");
  if (row.length || cell) rows.push([...row, cell]);
  return rows;
}

function packFromCSV(text) {
  const [header, ...rows] = readCSV(text);
  if (!header || CSV_COLUMNS.some(column => !OPTIONAL_ITEM_FIELDS.includes(column) && !header.includes(column)) || new Set(header).size !== header.length) {
    throw new Error("CSV 列与图鉴格式不匹配。请从数据管理导出格式样例。");
  }
  const versionIndex = header.indexOf("gameVersion");
  const gameVersion = rows[0]?.[versionIndex];
  const items = rows.map((values, index) => {
    if (values.length !== header.length || values[versionIndex] !== gameVersion) {
      throw new Error(`CSV 第 ${index + 2} 行的列数或游戏版本有误。`);
    }
    return Object.fromEntries(header.flatMap((column, position) => {
      if (!CSV_COLUMNS.includes(column) || column === "gameVersion") return [];
      const value = values[position];
      return [[column, CSV_STRUCTURED.has(column) ? JSON.parse(value) : value.replace(/^'(?=[=+\-@\t\r])/, "")]];
    }));
  });
  return validatePack({ schema: 1, gameVersion, items });
}
