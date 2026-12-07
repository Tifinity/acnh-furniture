"""Normalize the ACNH community exports and build one portable HTML file."""
from collections import Counter, defaultdict
import argparse
import json
import re
from datetime import date

from fetch import ROOT, CACHE, FOSSIL_LOCALE_TABS, LOCALE_TABS, cache_path, read_rows

GAME_VERSION = "3.0.3"
TABLES = {
    "Housewares": ("furniture", ""),
    "Miscellaneous": ("small", ""),
    "Wall-mounted": ("wall", ""),
    "Ceiling Decor": ("ceiling", ""),
    "Artwork": ("furniture", "艺术品"),
    "Wallpaper": ("wallpaper", ""),
    "Floors": ("flooring", ""),
    "Rugs": ("rug", ""),
    "Tops": ("clothing", "上衣"),
    "Bottoms": ("clothing", "下装"),
    "Dress-Up": ("clothing", "连身服"),
    "Headwear": ("clothing", "帽子 / 头饰"),
    "Accessories": ("clothing", "配饰"),
    "Socks": ("clothing", "袜子"),
    "Shoes": ("clothing", "鞋子"),
    "Bags": ("clothing", "包袋"),
    "Umbrellas": ("clothing", "雨伞"),
    "Clothing Other": ("clothing", "潜水服"),
    "Fossils": ("fossils", ""),
    "Insects": ("creatures", "昆虫"),
    "Fish": ("creatures", "鱼类"),
    "Sea Creatures": ("creatures", "海洋生物"),
    "Plants": ("plants", ""),
}
EXCHANGE = {
    "Bells": "bells", "Poki": "poki", "Nook Miles": "miles", "Hotel Tickets": "hotel",
    "Heart Crystals": "hearts", "Nook Points": "points",
}
EXCHANGE_SOURCE = {
    "miles": ("Nook Miles Redemption", "miles", "狸端机里数兑换"),
    "poki": ("HHP Office", "poki", "快乐家波奇币兑换"),
    "hotel": ("Hotel Souvenir Shop", "hotel", "旅馆纪念品店"),
    "hearts": ("Cyrus", "event", "婚礼季 · 爱心结晶"),
    "points": ("NookLink", "other", "NookLink 点数兑换"),
}
ROUTES = {
    "Nook's Cranny": ("shop", "Nook 商店", True),
    "Nook Shopping": ("shopping", "Nook 购物", True),
    "Nook Shopping Daily Selection": ("shopping", "Nook 购物 · 每日精选", True),
    "Nook Shopping Promotion": ("shopping", "Nook 购物 · 宣传商品", True),
    "Nook Shopping Seasonal": ("shopping", "Nook 购物 · 季节商品", True),
    "Crafting": ("diy", "DIY 制作", False),
    "Cooking": ("diy", "烹饪", False),
    "Able Sisters": ("fashion", "服饰商店", True),
    "Label": ("gift", "绵儿的服装挑战", False),
    "Saharah": ("merchant", "骆岚", True),
    "Saharah's Co-op": ("merchant", "巴猎岛 · 骆岚", True),
    "Jolly Redd's Treasure Trawler": ("merchant", "狐利的船", True),
    "Kicks": ("merchant", "薛革", True),
    "Kicks' Co-op": ("merchant", "巴猎岛 · 薛革", True),
    "Leif": ("merchant", "然然", True),
    "Daisy Mae": ("merchant", "曹卖", True),
    "Birthday": ("event", "生日活动", False),
    "Starting items": ("gift", "初始物品", False),
    "Nintendo": ("gift", "任天堂赠礼", False),
    "All villagers": ("gift", "岛民赠礼", False),
    "Recycle box": ("other", "回收箱", False),
    "HHP Café": ("merchant", "快乐家咖啡厅", False),
    "HHP Apparel Shop": ("fashion", "快乐家服饰店", False),
    "Redd's Raffle": ("merchant", "狐利抽奖", True),
}
PLANT_SOURCES = {
    "Seed bag": "播种", "Breeding": "花卉杂交", "Picking flowers": "采花",
    "Digging up a bush": "挖取灌木", "Burying bells in a glowing spot": "在发光点埋铃钱",
    "Picking pumpkins": "采摘南瓜", "Beach": "海滩拾取",
}
CAPTURE_LABEL = {"Insects": "捕虫", "Fish": "钓鱼", "Sea Creatures": "潜水捕捉"}
CAPTURE_LOCATION = {
    "Sea": "海里", "River": "河流", "Pond": "池塘", "Pier": "码头",
    "River (clifftop)": "悬崖上的河流", "River (mouth)": "河口", "Sea (rainy days)": "海里（下雨时）",
    "On the ground": "地面上", "Flying near flowers": "花朵附近飞行", "On trees (any kind)": "树干上（不限树种）",
    "On palm trees": "棕榈树上", "On hardwood/cedar trees": "阔叶树或针叶树上",
    "Flying near water": "水边飞行", "Flying": "空中飞行", "On tree stumps": "树桩上", "On flowers": "花朵上",
    "On rivers/ponds": "河流或池塘水面", "Shaking trees (hardwood or cedar only)": "摇晃阔叶树或针叶树",
    "From hitting rocks": "敲击岩石", "On rotten turnips or candy": "腐烂的大头菜或糖果上",
    "Pushing snowballs": "雪球旁（会推雪球）", "On villagers": "岛民身上", "Disguised on shoreline": "伪装在海岸边",
    "Flying near trash (boots, tires, cans, used fountain fireworks) or rotten turnips": "垃圾（靴子、轮胎、空罐、用过的喷泉烟火）或腐烂的大头菜附近飞行",
    "Underground (dig where noise is loudest)": "地下（在叫声最大的地方挖掘）",
    "Flying near light sources": "光源附近飞行", "On white flowers": "白色花朵上",
    "On blue/purple/black flowers": "蓝色、紫色或黑色花朵上", "On rocks/bushes": "岩石或灌木上",
    "Disguised under trees": "伪装在树下", "Shaking trees": "摇晃树木", "On beach rocks": "海滩岩石上",
}
CAPTURE_WEATHER = {"Any weather": "不限天气", "Any except rain": "下雨时不出现", "Rain only": "仅在下雨时出现"}
FISH_SHADOW = {
    "X-Small": "特小", "Small": "小", "Medium": "中", "Large": "大", "X-Large": "特大",
    "XX-Large": "超大", "X-Large w/Fin": "特大（带背鳍）", "Long": "细长",
}
MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
MATERIAL_ALIASES = {"wood": "木材", "hardwood": "硬木材", "softwood": "软木材",
                    "iron nugget": "铁矿石", "stone": "石头", "clay": "黏土"}


def rows(kind, tab):
    return read_rows(cache_path(kind, tab).read_text())


def clean(value):
    text = (value or "").strip()
    return "" if text.lower() in {"na", "n/a", "nfs", "none", "-"} else text


def as_int(text):
    value = clean(text).replace(",", "")
    return int(value) if value.isdecimal() else None


def key(name):
    return clean(name).casefold().replace("’", "'").replace("\u2060", "")


def locales_index(tabs):
    by_number = defaultdict(list)
    by_name = defaultdict(list)
    details = {}
    for tab in tabs:
        for entry in rows("locale", tab):
            names = (clean(entry["CNzh"]), clean(entry["JPja"]))
            if not any(names):
                continue
            labels = {key(entry["USen"]), key(entry["EUen"])} - {""}
            if tab in {"Item Variant Names", "Item Pattern Names"}:
                match = re.search(r"_(\d+)_(\d+)$", entry["Id"])
                if match:
                    details[(tab, str(int(match[1])), str(int(match[2])))] = (labels, names[0])
                continue
            if tab not in {"HHA Themes", "HHA Situations", "Event Names"}:
                match = re.search(r"(\d+)$", entry["Id"])
                if match:
                    by_number[str(int(match[1]))].append((labels, names))
            for label in labels:
                by_name[label].append(names)
    return by_number, by_name, details


def pick_locale(row, ids, names):
    label = key(row["Name"])
    for item_id in (row.get("Internal ID"), row.get("ClothGroup ID")):
        for labels, localized in ids.get(item_id, []):
            if label in labels:
                return localized
    matches = list(dict.fromkeys(names.get(label, [])))
    return matches[0] if len(matches) == 1 else ("", "")


def acquisition(row, category, tab):
    if tab in CAPTURE_LABEL:
        location = clean(row.get("Where/How"))
        return [offer("capture", CAPTURE_LABEL[tab], "capture", "", 0, CAPTURE_LOCATION.get(location, location))]
    if tab == "Fossils":
        return [offer("Assessing fossils", "化石鉴定", "nature", "", 0, "挖出化石后，交给博物馆的傅达鉴定。")]
    raw = [part.strip() for part in clean(row.get("Source")).split(";") if part.strip()]
    currency = EXCHANGE.get(row.get("Exchange Currency"), "")
    exchange = as_int(row.get("Exchange Price"))
    price = as_int(row.get("Buy"))
    notes = clean(row.get("Source Notes"))
    if row["Internal ID"] == "1323":
        return [offer("shopping", "Nook 购物", "shopping", "bells", 25414, "3.0.3 起可在目录购买。")]
    if row["Internal ID"] == "13821":
        notes = "3.0.0 起可直接在 Nook 购物中订购。"

    choices = []
    for name in raw:
        if name == EXCHANGE_SOURCE.get(currency, ("",))[0] or name.startswith("HHP ") and currency == "poki":
            continue
        channel, label, sells = ROUTES.get(name, ("other", name, False))
        if name == "Nook Shopping Promotion" and (
            version_3_amiibo(row) or "sanrio" in key(row.get("HHA Series")) or "sanrio amiibo" in key(notes)
        ):
            channel, label = "amiibo", "Nook 购物 · amiibo 解锁"
            if version_3_amiibo(row):
                notes = "扫描对应系列的兼容 amiibo 后解锁订购。"
        if category == "plants" and (name in PLANT_SOURCES or name.startswith(("Planting ", "Digging up ", "Picking "))):
            channel, label, sells = "nature", PLANT_SOURCES.get(name, name), False
        if ("villager" in name.casefold() or name in {"Mom", "Gulliver", "Gullivarrr", "Balloons", "Celeste", "Blathers"}) and channel == "other":
            channel = "gift"
        if name in {"Pavé", "Jingle", "Zipper", "Jack", "Franklin", "May Day Tour"}:
            channel = "event"
        choices.append(offer(name, label, channel, "bells" if sells else "", price if sells else None, notes))
    if currency in EXCHANGE_SOURCE and exchange is not None:
        source, channel, label = EXCHANGE_SOURCE[currency]
        choices.append(offer(source, label, channel, currency, exchange, notes))
    if row.get("DIY") == "Yes" and not any(choice["channel"] == "diy" for choice in choices):
        choices.append(offer("Crafting", "DIY 制作", "diy", "", None, ""))
    if not choices:
        choices.append(offer("unknown", "来源待核实", "other", "", None, notes))
    return list({choice["id"]: choice for choice in choices}.values())


def version_3_amiibo(row):
    return row.get("Version Added") == "3.0.0" and (
        row.get("HHA Series") in {"Splatoon", "The Legend of Zelda"} or
        any(term in key(row.get("Source Notes")) for term in ("amiibo", "splatoon", "zelda"))
    )


def offer(id_, label, channel, currency, price, notes):
    return {"id": id_, "label": label, "channel": channel, "currency": currency, "price": price, "notes": notes}


ART_PATH = re.compile(r"^[a-zA-Z0-9_-]+/[a-zA-Z0-9_-]+$")


def image_index():
    source = json.loads((CACHE / "catalogue-images-source.json").read_text())["data"]
    by_path = set()
    critter_or_plant = {}
    for category, group in source.items():
        for id_, entry in group.items():
            images = entry.get("img")
            if not images:
                continue
            paths = [images] if isinstance(images, str) else images
            paths = [entry.get("ipf", "") + path for path in paths if isinstance(path, str)]
            by_path.update(path for path in paths if ART_PATH.fullmatch(path))
            if category in {"fish", "bugs", "sea", "plants"} and paths and ART_PATH.fullmatch(paths[0]):
                critter_or_plant[id_] = paths[0]
    return by_path, critter_or_plant


def image_path(row, category, image_sources):
    known_paths, focus = image_sources
    if category in {"creatures", "plants"}:
        path = focus.get(row["Internal ID"], "")
        return path + ".png" if path else ""
    filename = clean(row.get("Filename"))
    if not filename or not ART_PATH.fullmatch("FtrIcon/" + filename):
        return ""
    path = "FtrIcon/" + filename
    if path not in known_paths and category == "clothing":
        path = "ClosetIcon/" + filename
    return path + ".png"


def event_index():
    translated = {row["Id"]: clean(row["CNzh"]) for row in rows("locale", "Event Names")}
    translated.update({"NewYearsEveSpain": "跨年夜", "NewYearsEveWorld": "跨年夜",
                       "NewYearsEveJapan": "跨年夜", "NewYearsEveGermany": "跨年夜"})
    current_year = str(date.today().year)
    events = {}
    for row in rows("main", "Seasons and Events"):
        name = clean(row["Name"])
        if not name:
            continue
        varies = row["Date Varies by Year"] == "Yes"
        event = {
            "name": translated.get(row["Internal Label"]) or clean(row["Display Name"]) or name,
            "north": clean(row.get(f"{current_year} NH")),
            "south": clean(row.get(f"{current_year} SH")),
            "year": current_year if varies else "",
        }
        events[key(name)] = event
    return events


def furniture_variant(row, category, names, images):
    variant = clean(row.get("Variant ID"))
    variant_id = row["Internal ID"] if category == "clothing" else (variant or "default")
    name = clean(row.get("Variation"))
    pattern = clean(row.get("Pattern"))
    if re.fullmatch(r"\d+_\d+", variant):
        body_index, pattern_index = variant.split("_")
        body_translation = names.get(("Item Variant Names", row["Internal ID"], body_index))
        pattern_translation = names.get(("Item Pattern Names", row["Internal ID"], pattern_index))
        if body_translation and key(name) in body_translation[0]:
            name = body_translation[1] or name
        if pattern_translation and key(pattern) in pattern_translation[0]:
            pattern = pattern_translation[1] or pattern
    return {
        "id": variant_id,
        "image": image_path(row, category, images),
        "name": name,
        "pattern": pattern,
        "colors": list(dict.fromkeys(filter(None, (clean(row.get("Color 1")), clean(row.get("Color 2")))))),
        "kits": as_int(row.get("Kit Cost")),
        "cyrus": as_int(row.get("Cyrus Customize Price")),
        "bodyCustomize": row.get("Body Customize") == "Yes",
        "patternCustomize": row.get("Pattern Customize") == "Yes",
    }


def building_size(row, category):
    if category in {"clothing", "creatures", "plants", "wallpaper", "flooring"}:
        return None
    match = re.fullmatch(r"(\d+(?:\.5)?)x(\d+(?:\.5)?)", clean(row.get("Size")))
    if match:
        return [float(n) if "." in n else int(n) for n in match.groups()]
    if clean(row.get("Size")):
        raise ValueError(f"Unrecognized size for {row['Name']}: {row['Size']}")
    return None


def localized_name(en, names):
    candidates = list(dict.fromkeys(localized[0] for localized in names.get(key(en), []) if localized[0]))
    return candidates[0] if len(candidates) == 1 else en


def capture_hours(value):
    value = clean(value)
    if not value or value == "All day":
        return "全天" if value else ""
    ranges = []
    for interval in value.split(";"):
        times = re.fullmatch(r"\s*(\d{1,2}) (AM|PM)\s*–\s*(\d{1,2}) (AM|PM)\s*", interval)
        if not times:
            raise ValueError(f"Unrecognized capture time: {value}")
        start, start_period, end, end_period = times.groups()
        start_hour = int(start) % 12 + (12 if start_period == "PM" else 0)
        end_hour = int(end) % 12 + (12 if end_period == "PM" else 0)
        next_day = "次日 " if end_hour < start_hour else ""
        ranges.append(f"{start_hour:02}:00–{next_day}{end_hour:02}:00")
    return "、".join(ranges)


def capture_details(row, location):
    weather = clean(row.get("Weather"))
    shadow = clean(row.get("Shadow"))
    return {
        "location": location,
        "weather": CAPTURE_WEATHER.get(weather, weather),
        "shadow": FISH_SHADOW.get(shadow, shadow),
        "north": [capture_hours(row[f"NH {month}"]) for month in MONTHS],
        "south": [capture_hours(row[f"SH {month}"]) for month in MONTHS],
    }


def make_item(tab, id_, variants, localization, recipes, images, events):
    row = variants[0]
    category, subtype = TABLES[tab]
    ids, names, variant_names = localization
    cn, ja = pick_locale(row, ids, names)
    en = row["Name"]
    if tab == "Artwork":
        if row.get("Category") == "Wall-mounted":
            category = "wall"
        if row.get("Genuine") == "No":
            cn = f"{cn}（赝品）" if cn else ""
            ja = f"{ja}（偽物）" if ja else ""
            en += " (fake)"
    recipe = next((recipes[r["Internal ID"]] for r in variants if r["Internal ID"] in recipes), None)
    materials = []
    if recipe:
        for number in range(1, 7):
            material = clean(recipe.get(f"Material {number}"))
            count = as_int(recipe.get(f"#{number}"))
            if material and count:
                materials.append({"name": MATERIAL_ALIASES.get(material, localized_name(material, names)), "quantity": count})
    size = building_size(row, category)
    notes = ""
    if row["Internal ID"] == "1323":
        size = [3, 1]
        notes = "占地暂采用 Nookipedia 的 3×1。社区表为 2×1，待游戏内复核。"
    if tab == "Plants" and (row.get("Source") == "Seed bag" or "Planting" in row.get("Source", "")):
        notes = "选择播种时，清单不会自动计入种子或果实。"
    offers = acquisition(row, category, tab)
    version = clean(row.get("Version Added")) or "1.0.0"
    series = clean(row.get("HHA Series"))
    if tab == "Fossils" and key(row["Fossil Group"]) != key(en):
        series = localized_name(row["Fossil Group"], names)
    item_events = []
    for label in clean(row.get("Season/Event")).split(";"):
        name = clean(label)
        if name:
            item_events.append(events.get(key(name), {"name": name, "north": "", "south": "", "year": ""}))
    return {
        "id": id_,
        "category": category,
        "cn": cn,
        "en": en,
        "ja": ja,
        "subtype": subtype,
        "version": version,
        "series": series,
        "size": size,
        "themes": list(dict.fromkeys(localized_name(theme, names) for field in ("HHA Concept 1", "HHA Concept 2")
                                     if (theme := clean(row.get(field))))),
        "variants": list({v["id"]: v for line in variants if (v := furniture_variant(line, category, variant_names, images))}.values()),
        "offers": offers,
        "materials": materials,
        "recipeYield": 1,
        "sell": as_int(row.get("Sell")),
        "hhaPoints": as_int(row.get("HHA Base Points")),
        "catalogStatus": clean(row.get("Catalog")),
        "events": item_events,
        "notes": notes,
        **({"capture": capture_details(row, offers[0]["notes"])} if tab in {"Fish", "Insects"} else {}),
    }


def build_catalog():
    localization = locales_index(tab for tab in LOCALE_TABS if tab not in FOSSIL_LOCALE_TABS)
    fossil_localization = locales_index(FOSSIL_LOCALE_TABS)
    images = image_index()
    events = event_index()
    recipes = {r["Crafted Item Internal ID"]: r for r in rows("main", "Recipes")}
    items = []
    for tab, (category, _) in TABLES.items():
        groups = defaultdict(list)
        for row in rows("main", tab):
            item_id = row["Internal ID"]
            if not item_id.isdecimal() or item_id == "2779" or row.get("Unlocked?") == "No":
                continue
            group = row.get("ClothGroup ID")
            id_ = f"wear-{group}" if category == "clothing" and group and group.isdecimal() else item_id
            groups[id_].append(row)
        tab_locale = fossil_localization if tab == "Fossils" else localization
        items.extend(make_item(tab, id_, variants, tab_locale, recipes, images, events) for id_, variants in groups.items())
    assert len({item["id"] for item in items}) == len(items), "Duplicate catalog IDs"
    return {"schema": 1, "gameVersion": GAME_VERSION, "items": items}


def build_html(pack):
    payload = json.dumps(pack, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    source = ROOT / "src"
    target = ROOT / "docs" / "index.html"
    html = (source / "index.html").read_text()
    substitutions = {
        "STYLE": (source / "style.css").read_text(),
        "APP": "\n".join((source / part).read_text() for part in (
            "catalog.js", "motion.js", "purchases.js", "recognition.js", "fossil-previews.js", "app.js"
        )),
        "DATA": payload,
    }
    for marker, content in substitutions.items():
        html = html.replace(f"/* BUILD:{marker} */", content)
    target.write_text(html)
    print(f"{target.relative_to(ROOT)}: {target.stat().st_size:,} bytes")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--use-cache-pack", action="store_true", help="Rebuild HTML using the normalized cached data.")
    args = parser.parse_args()
    snapshot = CACHE / "catalog.json"
    if args.use_cache_pack:
        pack = json.loads(snapshot.read_text())
    else:
        pack = build_catalog()
        snapshot.write_text(json.dumps(pack, ensure_ascii=False, separators=(",", ":")))
    counts = Counter(item["category"] for item in pack["items"])
    missing_locale = Counter(item["category"] for item in pack["items"] if not (item["cn"] and item["ja"]))
    baseline = sum(counts[c] for c in ("furniture", "small", "wall", "ceiling"))
    recent = Counter(item["version"] for item in pack["items"] if item["category"] in ("furniture", "small", "wall", "ceiling") and item["version"].startswith("3."))
    print(f"Total: {len(pack['items']):,}. Furniture baseline: {baseline:,}. 3.x furniture: {dict(recent)}.")
    print(f"Categories: {dict(counts)}. Missing Chinese/Japanese: {dict(missing_locale)}.")
    build_html(pack)
