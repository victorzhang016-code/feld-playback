"""Background cover metadata lookup. No model calls; files and provenance are cached locally."""
from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from html.parser import HTMLParser
from io import BytesIO
import hashlib
import ipaddress
import json
from pathlib import Path
import re
import socket
import threading
import time
import unicodedata
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, quote, urlencode, urljoin, urlsplit, urlunsplit
from urllib.request import Request, HTTPRedirectHandler, build_opener, getproxies
import uuid

from PIL import Image, ImageOps

USER_AGENT = "Mozilla/5.0 TasteCanvas/1.0 (local cultural work catalog)"
IMAGE_LIMIT = 8 * 1024 * 1024
PAGE_LIMIT = 2 * 1024 * 1024
ATTEMPT_SECONDS = 45
RESOLVER_VERSION = 12
# Clash's explicit HTTP proxy may return benchmark-space fake DNS for public hosts.
# Restrict this compatibility exception to known public metadata/CDN services.
PROXY_PUBLIC_DOMAINS = {"gooood.cn", "people.com.cn", "wearlog.cn", "wear-log.vercel.app", "musicbrainz.org", "coverartarchive.org", "ghibli.jp", "api.bgm.tv", "lain.bgm.tv", "api.openverse.org", "live.staticflickr.com", "api.jikan.moe", "cdn.myanimelist.net", "itunes.apple.com", "mzstatic.com", "openlibrary.org", "archive.org", "api.tvmaze.com", "static.tvmaze.com", "wikipedia.org", "wikimedia.org", "wikidata.org", "steampowered.com", "steamstatic.com",
                        "ea.com", "evangelion.co.jp", "evangelion.jp", "wiki.gg", "bandcamp.com", "bcbits.com",
                        "southflorida.edu", "ruanyifeng.com", "obsidian.net", "obsidian.com", "netflix.com", "nflxso.net", "m-78.jp", "b-ch.com", "godzilla.com", "bnf.fr", "imagedelivery.net"}
FAKE_DNS = ipaddress.ip_network("198.18.0.0/15")
_JSON_LOCK = threading.Lock()
_JSON_CACHE = {}
_WIKI_NEXT = 0.0
_WIKI_COOLDOWN = 0.0


def normalized(value):
    return re.sub(r"[^\w\u3400-\u9fff]", "", unicodedata.normalize("NFKC", str(value)).casefold())


def safe_url(url):
    p = urlsplit(url)
    if p.scheme not in {"https", "http"} or not p.hostname or p.username or p.password:
        raise ValueError("Unsupported image source")
    if p.port not in {None, 80, 443}:
        raise ValueError("Unsupported source port")
    addresses = socket.getaddrinfo(p.hostname, p.port or (443 if p.scheme == "https" else 80), type=socket.SOCK_STREAM)
    approved_proxy_host = any(p.hostname == domain or p.hostname.endswith("." + domain) for domain in PROXY_PUBLIC_DOMAINS)
    proxy = getproxies().get(p.scheme)
    proxy_public = bool(proxy and approved_proxy_host)
    if not addresses or any(not (ipaddress.ip_address(item[4][0]).is_global or
                                (proxy_public and ipaddress.ip_address(item[4][0]) in FAKE_DNS)) for item in addresses):
        raise ValueError("Private network image source")
    return urlunsplit((p.scheme, p.netloc, quote(p.path, safe="/%:@!$&'()*+,;=-._~"), quote(p.query, safe="=&%/:?@!$'()*+,;[]-._~"), ""))


class SafeRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return super().redirect_request(req, fp, code, msg, headers, safe_url(urljoin(req.full_url, newurl)))


def fetch(url, limit=PAGE_LIMIT, deadline=None, allow_truncated=False):
    if deadline and time.monotonic() >= deadline:
        raise TimeoutError("Cover lookup timed out")
    req = Request(safe_url(url), headers={"User-Agent": USER_AGENT, "Accept": "*/*"})
    timeout = min(10, max(1, deadline - time.monotonic())) if deadline else 10
    with build_opener(SafeRedirect()).open(req, timeout=timeout) as response:
        if int(response.headers.get("Content-Length", "0")) > limit and not allow_truncated:
            raise ValueError("Source is too large")
        body = response.read(limit + 1)
        if len(body) > limit and not allow_truncated:
            raise ValueError("Source is too large")
        return body[:limit], response.headers.get_content_type(), response.geturl()


def get_json(url, deadline):
    global _WIKI_NEXT, _WIKI_COOLDOWN
    wiki = (urlsplit(url).hostname or "").endswith(".wikipedia.org")
    with _JSON_LOCK:
        cached = _JSON_CACHE.get(url)
        if cached and time.monotonic() - cached[0] < 3600:
            return cached[1]
    # One bounded retry handles the local proxy's occasional TLS EOF. Wikipedia
    # lookups are paced globally across workers, and successful metadata is reused.
    for attempt in range(2):
        if wiki:
            with _JSON_LOCK:
                if _WIKI_COOLDOWN > time.monotonic():
                    raise TimeoutError("Wikipedia HTTP 429 cooldown")
                wait = max(0, _WIKI_NEXT - time.monotonic())
                _WIKI_NEXT = time.monotonic() + wait + 1.15
            if time.monotonic() + wait >= deadline:
                raise TimeoutError("Cover lookup timed out")
            if wait:
                time.sleep(wait)
        try:
            body, _, _ = fetch(url, deadline=deadline)
            result = json.loads(body)
            with _JSON_LOCK:
                _JSON_CACHE[url] = (time.monotonic(), result)
                while len(_JSON_CACHE) > 256:
                    _JSON_CACHE.pop(next(iter(_JSON_CACHE)))
            return result
        except (URLError, TimeoutError) as error:
            if wiki and isinstance(error, HTTPError) and error.code == 429:
                raw = error.headers.get("Retry-After", "30")
                cooldown = min(300, max(30, int(raw) if raw.isdigit() else 30))
                with _JSON_LOCK:
                    _WIKI_COOLDOWN = time.monotonic() + cooldown
                raise
            if attempt or (isinstance(error, HTTPError) and error.code not in {403, 500, 502, 503, 504}) or time.monotonic() + 1 >= deadline:
                raise
            time.sleep(.15)


class PageMeta(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.meta = {}
        self.title = ""
        self.in_title = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "meta":
            key = attrs.get("property", attrs.get("name", "")).casefold()
            if key and attrs.get("content") and key not in self.meta:
                self.meta[key] = attrs["content"]
        if tag == "title":
            self.in_title = True

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False

    def handle_data(self, data):
        if self.in_title:
            self.title += data


class ProjectResults(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links = []
        self.current = None
        self.image = ""

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "a":
            href = attrs.get("href", "")
            self.image = ""
            self.current = (href, []) if re.fullmatch(r"/[A-Za-z0-9][A-Za-z0-9-]*\.htm", href) else None
        elif tag == "img" and self.current and attrs.get("alt"):
            self.current[1].append(attrs["alt"])
            self.image = attrs.get("src") or attrs.get("data-src", "")

    def handle_data(self, data):
        if self.current:
            self.current[1].append(data)

    def handle_endtag(self, tag):
        if tag == "a" and self.current:
            path, title = self.current
            self.links.append((path, "".join(title).strip(), self.image))
            self.current = None


def card_thumbnail(source, cache):
    """Cache a display-size raster and keep the original available separately."""
    info = source.stat()
    key = hashlib.sha256(f"{source}:{info.st_size}:{info.st_mtime_ns}:384".encode()).hexdigest()
    target = cache / (key + ".webp")
    if target.is_file():
        return target
    cache.mkdir(parents=True, exist_ok=True)
    temporary = target.with_suffix("." + uuid.uuid4().hex + ".tmp")
    try:
        with Image.open(source) as image:
            if image.width * image.height > 24_000_000:
                return source
            image.thumbnail((384, 384), Image.Resampling.LANCZOS)
            ImageOps.exif_transpose(image).save(temporary, "WEBP", quality=85, method=3)
        temporary.replace(target)
        return target
    except (OSError, ValueError):
        return source
    finally:
        temporary.unlink(missing_ok=True)


class CoverService:
    def __init__(self, root, lock, read_json, atomic_json):
        self.root = Path(root)
        self.lock = lock
        self.read_json = read_json
        self.atomic_json = atomic_json
        self.manifest = self.root / "assets/covers/manifest.json"
        self.cache = self.root / ".backend/cover-cache.json"
        self.output = self.root / "assets/covers/generated"
        self.output.mkdir(parents=True, exist_ok=True)
        saved = self.read_json(self.cache, {})
        self.entries = saved.get("entries", {})
        if saved.get("version") != RESOLVER_VERSION:
            self.entries = {n: e for n, e in self.entries.items() if e.get("status") == "ready"}
        self.pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="taste-cover")

    def _manifest_entries(self):
        saved = self.read_json(self.manifest, [])
        return saved if isinstance(saved, list) else saved.get("assets", saved.get("covers", []))

    def _existing(self, node_id):
        for entry in self._manifest_entries():
            if entry.get("id") != node_id:
                continue
            path = Path(entry.get("path", "")).resolve()
            try:
                rel = path.relative_to((self.root / "assets").resolve())
            except ValueError:
                continue
            if path.is_file():
                return {"id": node_id, "status": "ready", "image": "/assets/" + rel.as_posix(),
                        "imageSource": entry.get("source", ""), "imageRole": entry.get("role", "作品图像"),
                        "message": "配图已就绪"}
        return None

    def get(self, ids):
        with self.lock:
            return {"items": [self._existing(n) or self._public(self.entries.get(n, {"id": n, "status": "missing", "message": "尚未查找配图"})) for n in ids]}

    @staticmethod
    def _public(entry):
        return {k: v for k, v in entry.items() if k in {"id", "status", "image", "imageSource", "imageRole", "message"}}

    def enqueue(self, nodes, retry=False):
        with self.lock:
            for node in nodes:
                node_id = node["id"]
                if self._existing(node_id):
                    continue
                previous = self.entries.get(node_id, {})
                age = time.time() - previous.get("finished", 0)
                if previous.get("status") in {"queued", "running"}:
                    continue
                if previous.get("status") in {"missing", "error"} and age < 300 and not retry:
                    continue
                self.entries[node_id] = {"id": node_id, "status": "queued", "message": "等待查找配图"}
                self.pool.submit(self._worker, dict(node))
            return self.get([n["id"] for n in nodes])

    def _write_cache(self):
        self.atomic_json(self.cache, {"version": RESOLVER_VERSION, "entries": {n: e for n, e in self.entries.items() if e.get("status") not in {"queued", "running"}}})

    def _save(self, node, candidate, deadline):
        url, source, role = candidate
        try:
            body, content_type, final_url = fetch(url, IMAGE_LIMIT, deadline)
        except URLError as error:
            if isinstance(error, HTTPError) and error.code not in {429, 500, 502, 503, 504}:
                raise
            if time.monotonic() + 1 >= deadline:
                raise
            time.sleep(.15)
            body, content_type, final_url = fetch(url, IMAGE_LIMIT, deadline)
        if content_type not in {"image/jpeg", "image/png", "image/webp", "image/gif", "application/octet-stream"}:
            raise ValueError("Unsupported image content")
        with Image.open(BytesIO(body)) as image:
            width, height = image.size
            if min(width, height) < 100 or width * height > 24_000_000 or max(width / height, height / width) > 6:
                raise ValueError("Image dimensions unsuitable for a work card")
            fmt = image.format
            image.verify()
        suffix = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp", "GIF": ".gif"}.get(fmt)
        if suffix is None:
            raise ValueError("Unsupported image format")
        if suffix == ".gif":
            with Image.open(BytesIO(body)) as image:
                stream = BytesIO()
                image.convert("RGB").save(stream, "JPEG", quality=90)
                body, suffix = stream.getvalue(), ".jpg"
        digest = hashlib.sha256((node["id"] + "\n" + final_url).encode()).hexdigest()[:24]
        target = self.output / (digest + suffix)
        temporary = target.with_name(target.name + "." + uuid.uuid4().hex + ".tmp")
        temporary.write_bytes(body)
        temporary.replace(target)
        entry = {"id": node["id"], "url": final_url, "source": source, "role": role,
                 "path": str(target), "size": [width, height], "bytes": len(body),
                 "retrievedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"), "method": "metadata"}
        with self.lock:
            manifest = [e for e in self._manifest_entries() if e.get("id") != node["id"]]
            manifest.append(entry)
            self.atomic_json(self.manifest, manifest)
            return self._existing(node["id"])

    def _inherit(self, node):
        parent_id = node.get("parentWorkId")
        if not parent_id or not (node.get("kind") == "element" or
                                 (node.get("kind") == "place" and self._fictional_place(node))):
            return None
        with self.lock:
            parent = next((e for e in self._manifest_entries() if e.get("id") == parent_id), None)
            if parent and Path(parent.get("path", "")).is_file():
                role = "所属作品图像（虚构地点参考）" if node.get("kind") == "place" else "所属作品图像（元素参考）"
                entry = {**parent, "id": node["id"], "role": role, "method": "parent-work"}
                manifest = [e for e in self._manifest_entries() if e.get("id") != node["id"]]
                manifest.append(entry)
                self.atomic_json(self.manifest, manifest)
                return self._existing(node["id"])
        return None

    def _worker(self, node):
        node_id = node["id"]
        with self.lock:
            self.entries[node_id] = {"id": node_id, "status": "running", "message": "正在查找作品配图"}
        errors = []
        deadline = time.monotonic() + ATTEMPT_SECONDS
        result = None
        try:
            result = self._resolve(node, deadline, errors)
        except Exception as error:
            errors.append(type(error).__name__ + ": " + str(error)[:180])
        if not result:
            network_error = any(re.search(r"URLError|TimeoutError|Connection(?:Reset|Aborted)?Error|HTTP Error (?:408|429|5\d\d)", error) for error in errors)
            limited = any("429" in error for error in errors)
            result = {"id": node_id, "status": "error" if network_error else "missing",
                      "message": "图源暂时限流，请稍后重试" if limited else "图源暂时连接失败，可重试" if network_error else "暂未找到可靠配图，可稍后重试"}
        with self.lock:
            self.entries[node_id] = {**result, "finished": time.time()}
            self._write_cache()
        if errors:
            with (self.root / ".backend/cover-errors.log").open("a", encoding="utf-8") as stream:
                stream.write(json.dumps({"id": node_id, "errors": errors, "status": result["status"]}, ensure_ascii=False) + "\n")

    def _wiki_pages(self, lang, titles, deadline):
        titles = list(dict.fromkeys(titles))[:12]
        params = {"action": "query", "format": "json", "titles": "|".join(titles), "redirects": 1,
                  "converttitles": 1, "prop": "pageimages|info|langlinks|pageprops", "inprop": "url",
                  "pithumbsize": 640, "pilicense": "any", "lllang": "en"}
        data = get_json(f"https://{lang}.wikipedia.org/w/api.php?" + urlencode(params), deadline)
        query = data.get("query", {})
        redirects = {x["from"]: x["to"] for group in ("normalized", "converted", "redirects") for x in query.get(group, [])}
        def resolved(value):
            seen = set()
            while value in redirects and value not in seen:
                seen.add(value); value = redirects[value]
            return value
        order = {normalized(resolved(title)): index for index, title in reversed(list(enumerate(titles)))}
        pages = [page for page in query.get("pages", {}).values()
                 if "missing" not in page and "disambiguation" not in page.get("pageprops", {})]
        return sorted(pages, key=lambda page: order.get(normalized(page["title"]), len(titles)))

    def _wiki_page(self, lang, title, deadline):
        return next(iter(self._wiki_pages(lang, [title], deadline)), None)

    @staticmethod
    def _language(title):
        if re.search(r"[\u3040-\u30ff]", title):
            return "ja"
        return "zh" if re.search(r"[\u3400-\u9fff]", title) else "en"

    @staticmethod
    def _local_place_language(title):
        # Native architectural names often have no English article.
        for language, prefix in (
            ("it", r"cimitero|fondazione|palazzo|piazza|basilica|chiesa"),
            ("ca", r"cementiri|plaça|passeig"),
            ("es", r"cementerio|fundación|iglesia|ermita"),
            ("fr", r"cimetière|fondation|église"),
            ("de", r"friedhof|stiftung|schloss"),
        ):
            if re.match(rf"^(?:{prefix})\b", title, re.I):
                return language
        return None

    def _place_descriptions(self, pages, deadline):
        item_ids = {
            page.get("pageprops", {}).get("wikibase_item", "")
            for page in pages
            if page.get("thumbnail") and not page.get("pageprops", {}).get("wikibase-shortdesc")
        }
        item_ids = sorted(item for item in item_ids if re.fullmatch(r"Q[1-9]\d*", item))
        if not item_ids:
            return pages
        params = {"action": "wbgetentities", "format": "json", "ids": "|".join(item_ids),
                  "props": "descriptions", "languages": "en"}
        entities = get_json("https://www.wikidata.org/w/api.php?" + urlencode(params), deadline).get("entities", {})
        enriched = []
        for page in pages:
            props = page.get("pageprops", {})
            description = entities.get(props.get("wikibase_item"), {}).get("descriptions", {}).get("en", {}).get("value")
            enriched.append({**page, "pageprops": {**props, "wikibase-shortdesc": description}} if description else page)
        return enriched

    @staticmethod
    def _medium_kind(node):
        medium = node.get("medium", "")
        if node.get("kind") == "place":
            return "place"
        if node.get("kind") == "creator":
            return "creator"
        if node.get("kind") in {"element", "clue"}:
            return "element"
        if re.search(r"原声(?:带|歌曲|专辑)|原聲(?:帶|歌曲|專輯)|游戏音乐|遊戲音樂|soundtrack", medium, re.I):
            return "music"
        if re.search(r"剧本|劇本|\b(?:screenplay|script)\b", medium, re.I):
            return "literature"
        if re.search(r"舞台|话剧|話劇|戏剧|戲劇|歌剧|歌劇|音乐剧|音樂劇|戏曲|戲曲|芭蕾|\b(?:stage|theatre|theater|opera|ballet|musical|play)\b", medium, re.I):
            return "stage"
        if re.search(r"服装|服裝|衣物|穿搭|时装|時裝|鞋履|配饰|配飾|\b(?:fashion|clothing|garments?|apparel|outfits?|footwear)\b", medium, re.I):
            return "clothing"
        if re.search(r"绘画|繪畫|油画|油畫|水彩|水墨|国画|國畫|壁画|壁畫|插画|插畫|画作|畫作|版画|版畫|\b(?:paintings?|illustrations?|murals?|watercolou?rs?)\b", medium, re.I):
            return "painting"
        for kind, pattern in (("game", "游戏|遊戲"), ("film", "电影|電影"), ("manga", "漫画|漫畫"),
                              ("anime", "动漫|動畫|动画"), ("television", "电视剧|電視劇"),
                              ("music", "音乐|音樂|歌曲|专辑|專輯|原声|原聲|单曲|單曲"), ("literature", "文学|文學|文字|小说|小說|诗|詩|散文|书籍|書籍|设定书")):
            if re.search(pattern, medium):
                return kind
        return "work"

    @staticmethod
    def _fictional_place(node):
        return bool(node.get("parentWorkId") or re.search(r"fictional|imaginary|虚构|虛構|架空", node.get("medium", ""), re.I))

    @staticmethod
    def _creator_role(node):
        if node.get("kind") != "creator":
            return ""
        hint = node.get("medium", "") + " " + node.get("cue", "")
        if re.search(r"乐队|樂隊|乐团|樂團|音乐组合|音樂組合|バンド|\bband\b", hint, re.I):
            return "band"
        if re.search(r"音乐|音樂|歌手|作曲|制作人|音楽", hint):
            return "musician"
        if re.search(r"画家|畫家|画师|畫師|绘画|繪畫|\bpainter\b", hint, re.I):
            return "painter"
        if re.search(r"作家|诗人|文学|文學", hint):
            return "writer"
        if re.search(r"导演|導演", hint):
            return "director"
        return ""

    @classmethod
    def _wiki_matches(cls, node, page):
        """A title redirect establishes spelling, not identity: verify the medium too."""
        if not page or "disambiguation" in page.get("pageprops", {}):
            return False
        description = page.get("pageprops", {}).get("wikibase-shortdesc", "")
        text = description or page.get("extract", "")
        kind = cls._medium_kind(node)
        if kind == "place":
            fictional = bool(re.search(r"fictional|imaginary|虚构|虛構|架空", text, re.I))
            if fictional != cls._fictional_place(node):
                return False
            place = re.search(r"\b(?:city|town|village|hamlet|municipality|capital|settlement|neighbou?rhood|country|region|district|territory|province|county|prefecture|island|river|lake|mountain|valley|forest|bay|beach|coast|harbou?r|sea|ocean|landscape|square|street|avenue|road|bridge|station|airport|cathedral|church|temple|palace|castle|tower|stadium|library|university|campus|garden|park|promenade|waterfront|building|museum|landmark|monument|cemeter(?:y|ies)|graveyard|cultural institution|location|setting|place|world|universe)\b|城市|都市|城镇|城鎮|村庄|村莊|村落|地区|地區|地点|地點|场所|場所|地理|国家|國家|公园|公園|园林|園林|花园|花園|广场|廣場|建筑|建築|博物馆|博物館|美术馆|美術館|图书馆|圖書館|纪念碑|紀念碑|山脉|山脈|河流|湖泊|岛屿|島嶼|海岸|海港|海滨|海濱|城堡|街区|街區|街道|大桥|大橋|寺庙|寺廟|校园|校園|公墓|墓地|陵园|陵園|文化机构|文化機構|虚构世界|虛構世界|架空の世界", text, re.I)
            if not place:
                return False
            # "Novel set in a city" describes a book; "fictional city in a novel"
            # describes the place. Keep homonymous books and films out of place cards.
            work = re.search(r"\b(?:novels?|films?|songs?|albums?|video games?|television series)\b|小说|小說|电影|電影|电视剧|電視劇|歌曲|专辑|專輯|电子游戏|電子遊戲", text, re.I)
            chinese_place = re.search(r"(?:中|内|內|里|裡)的(?:虚构|虛構|架空)(?:城市|都市|国家|國家|地区|地區|地点|地點|场所|場所|世界)(?:[，。]|$)", text)
            return not work or place.start() < work.start() or bool(chinese_place)
        patterns = {
            "clothing": r"\b(?:garment|dress|jacket|coat|apparel|clothing|shoe|footwear|costume|fashion collection)\b|服装|服裝|衣物|時裝|时装|外套|鞋履|配饰|配飾",
            "painting": r"\b(?:painting|watercolou?r|mural|fresco|print|illustration|woodblock)\b|绘画|繪畫|油画|油畫|水墨|水彩|壁画|壁畫|畫作|画作|浮世绘|浮世絵|插画|插畫",
            "stage": r"\b(?:stage|play|theatre|theater|musical|opera|ballet|operetta)\b|舞台|话剧|話劇|戲劇|戏剧|音乐剧|音樂劇|歌剧|歌劇|戏曲|戲曲|芭蕾",
            "game": r"(?:video|computer|role.playing) game|电子游戏|電子遊戲|电脑游戏|電腦遊戲|角色扮演遊戲|角色扮演游戏|游戏系列|遊戲系列",
            "anime": r"anime|animat(?:ed|ion)|动画|動畫|アニメ",
            "manga": r"manga|comic|漫画|漫畫",
            "television": r"television|TV series|TV drama|电视剧|電視劇|电视连续剧|電視連續劇|テレビドラマ|特撮テレビ",
            "film": r"\bfilm\b|motion picture|电影|電影|映画",
            "music": r"\balbum\b|\bsong\b|\bsingle\b|soundtrack|musical composition|专辑|專輯|歌曲|音乐作品|音樂作品|单曲|單曲",
            "literature": r"\bnovels?\b|\bbooks?\b|short stor|\bpoems?\b|\bpoetry\b|literary|\bnovellas?\b|小说|小說|短篇|文学作品|文學作品|诗集|詩集|散文",
            "creator": r"writer|author|musician|composer|\bband\b|artist|director|writer duo|作家|诗人|詩人|音乐家|音樂家|樂團|乐队|藝術家|艺术家|导演|導演",
            "element": r"fictional|character|video game|novel|anime|虚构|虛構|角色|电子游戏|電子遊戲|小说|小說|动画|動畫"
        }
        if kind == "stage" and re.search(r"\b(?:film|TV series|game|novel|song|album)\b|影视|影視|电影|電影|电视剧|電視劇|小说|小說", text, re.I):
            return False
        if kind == "painting" and re.match(r"(?:(?:\d{4}|[\w-]+) ){0,3}(?:painter|film|song|novel)\b|[^·，。]{0,12}(?:画家|畫家|电影|電影|小说|小說)(?:$|[，。])", description, re.I):
            return False
        if kind == "creator":
            if re.search(r"\b(?:album|song|single|book|film|novel) (?:by|about|from)\b|的(?:专辑|專輯|歌曲|电影|電影)", text, re.I):
                return False
            role = cls._creator_role(node)
            patterns["creator"] = {
                "band": r"\bband\b|musical (?:group|duo|trio)|music group|rock group|樂團|乐团|乐队|樂隊|バンド|音乐组合",
                "musician": r"musician|singer|rapper|composer|guitarist|producer|pianist|vocalist|歌手|音乐家|音樂家|作曲|制作人",
                "painter": r"painter|illustrator|muralist|printmaker|画家|畫家|画师|畫師|插画家|插畫家",
                "writer": r"writer|author|novelist|poet|作家|小说家|詩人|诗人",
                "director": r"director|filmmaker|导演|導演",
            }.get(role, patterns["creator"])
        if kind == "work":
            pattern = "|".join(patterns[k] for k in ("game", "anime", "manga", "television", "film", "music", "literature"))
        else:
            pattern = patterns[kind]
        if not re.search(pattern, text, re.I):
            return False
        # A release year helps distinguish remakes/adaptations of identically named works.
        years = re.findall(r"\b(?:18|19|20)\d{2}\b", description)
        if kind in {"game", "film", "television", "anime"} and node.get("year") and years:
            if str(node["year"]) not in years:
                return False
        return True

    @classmethod
    def _wiki_titles(cls, node, alias):
        kind = cls._medium_kind(node)
        language = cls._language(alias)
        chinese = language == "zh"
        if re.search(r"[（(].+[)）]$", alias):
            return [alias]
        role = cls._creator_role(node)
        if role:
            variants = {"band": ("band", "乐队", "バンド"), "musician": ("musician", "音乐家", "音楽家"),
                        "writer": ("writer", "作家", "作家"), "director": ("director", "导演", "映画監督"),
                        "painter": ("painter", "画家", "画家")}[role]
            qualifier = variants[1 if chinese else 2 if language == "ja" else 0]
            return [alias + " (" + qualifier + ")", alias]
        if kind == "place":
            if cls._fictional_place(node):
                qualifiers = ["虚构地点"] if chinese else ["架空の都市"] if language == "ja" else ["fictional city", "fictional location"]
                return [alias + " (" + q + ")" for q in qualifiers] + [alias]
            qualifiers = ["城市", "公园", "建筑"] if chinese else ["都市", "公園", "建築物"] if language == "ja" else ["city", "park", "building"]
            return [alias] + [alias + " (" + q + ")" for q in qualifiers]
        year = str(node.get("year", ""))
        dated = []
        if re.fullmatch(r"(?:18|19|20)\d{2}", year) and kind in {"film", "television"}:
            qualifier = ({"film": "film", "television": "TV series"} if language == "en" else
                         {"film": "映画", "television": "テレビドラマ"} if language == "ja" else
                         {"film": "电影", "television": "电视剧"})[kind]
            dated = [alias + " (" + year + (" " if language == "en" else "年の" if language == "ja" else "年") + qualifier + ")"]
        if language == "ja":
            qualifier = {"game": "ゲーム", "anime": "アニメ", "manga": "漫画", "television": "テレビドラマ", "film": "映画"}.get(kind)
            return dated + ([alias + " (" + qualifier + ")"] if qualifier else []) + [alias]
        qualifiers = {
            "stage": ["话剧", "舞台剧", "音乐剧"] if chinese else ["play", "musical", "opera"],
            "clothing": ["服装"] if chinese else ["clothing", "fashion"],
            "painting": ["油画", "画作"] if chinese else ["painting", "watercolour"],
            "game": ["游戏", "電子遊戲"] if chinese else ["video game", "video game series"],
            "anime": ["动画", "動畫"] if chinese else ["TV series", "anime"],
            "manga": ["漫画", "漫畫"] if chinese else ["manga"],
            "television": ["电视剧", "電視劇"] if chinese else ["TV series", "television series"],
            "film": ["电影", "電影"] if chinese else ["film"],
            "music": ["专辑", "歌曲"] if chinese else ["album", "song"],
            "literature": ["小说", "小說"] if chinese else ["novel", "short story", "book"]
        }.get(kind, [])
        return dated + [alias + " (" + q + ")" for q in qualifiers] + [alias]

    @staticmethod
    def _specific_source(source):
        url, label = source.get("url", ""), source.get("label", "")
        if not url.startswith("http") or urlsplit(url).path in {"", "/"}:
            return False
        if re.search(r"FAQ|系列.*指南|采访|採訪|灵感|靈感|guide|interview", label, re.I):
            return False
        return not any(x in url for x in ("steamcommunity.com", "/news/posts/", ".pdf"))

    @staticmethod
    def _tv_poster(node, title, deadline):
        records = get_json("https://api.tvmaze.com/search/shows?" + urlencode({"q": title}), deadline)
        shows = [record["show"] for record in records
                 if normalized(record.get("show", {}).get("name", "")) == normalized(title)]
        if node.get("year"):
            shows = [show for show in shows if (show.get("premiered") or "")[:4] == str(node["year"])]
        if len(shows) != 1:
            return None
        show = shows[0]
        image = (show.get("image") or {}).get("medium")
        source = show.get("url", "")
        if image and urlsplit(image).hostname == "static.tvmaze.com" and urlsplit(source).hostname == "www.tvmaze.com":
            return image, source, "剧集海报 · TVmaze"
        return None

    def _providers(self, node):
        kind = self._medium_kind(node)
        providers = []
        if node.get("sources"):
            providers.append(self._linked_art)
        if kind == "game":
            providers.append(self._steam_art)
        if kind in {"anime", "manga"} or (kind == "film" and re.search("动画|動畫", node.get("medium", ""))):
            providers.extend([self._bangumi_art, self._anime_art])
        if kind == "television":
            providers.append(self._series_art)
        if kind in {"film", "music"}:
            providers.append(self._apple_art)
        if kind == "literature":
            providers.append(self._book_art)
        if kind == "place" and not self._fictional_place(node) and re.search(
                r"博物馆|美术馆|文化|版本馆|公园|遗址|剧院|图书馆|建筑|广场|社区|展览馆|书局|纪念馆|艺术|校园|大院",
                node["title"]):
            providers.append(self._project_art)
        providers.append(self._wiki_art)
        if kind == "place" and not self._fictional_place(node):
            providers.append(self._place_photo)
        providers.append(self._wikidata_art)
        if self._creator_role(node) in {"band", "musician"}:
            providers.append(self._artist_release_art)
        return providers

    def _resolve(self, node, deadline, errors):
        names = list(dict.fromkeys(value for value in (
            node.get("englishTitle"), node.get("originalTitle"), node["title"], *node.get("aliases", [])
        ) if value))
        providers = self._providers(node)
        tried = set()
        for index, provider in enumerate(providers):
            now = time.monotonic()
            # Reserve a fair share for every remaining source, including image download.
            end = min(deadline, now + min(18, (deadline - now) / (len(providers) - index)))
            try:
                for candidate in provider(node, names, end, errors):
                    if time.monotonic() >= end:
                        break
                    if candidate[0] in tried:
                        continue
                    tried.add(candidate[0])
                    try:
                        saved = self._save(node, candidate, end)
                        if saved:
                            return saved
                    except Exception as error:
                        errors.append(f"{provider.__name__} image: {type(error).__name__}: {str(error)[:130]}")
            except Exception as error:
                errors.append(f"{provider.__name__}: {type(error).__name__}: {str(error)[:140]}")
        return self._inherit(node)

    def _series_art(self, node, names, deadline, errors):
        for name in names[:3]:
            poster = self._tv_poster(node, name, deadline)
            if poster:
                yield poster

    def _artist_release_art(self, node, names, deadline, errors):
        region = next((code for pattern, code in (("日本|东京", "JP"), ("英国|苏格兰", "GB"), ("美国", "US"),
                       ("中国|中国大陆", "CN"), ("加拿大", "CA")) if re.search(pattern, node.get("cue", ""))), None)
        for name in names[:2]:
            escaped = re.sub(r'[^\w \-]', ' ', name).strip()
            if not escaped:
                continue
            query = 'artist:"' + escaped + '"' + (' AND country:' + region if region else '')
            data = get_json("https://musicbrainz.org/ws/2/artist/?" + urlencode({"query": query, "fmt": "json", "limit": 15}), deadline)
            artists = [a for a in data.get("artists", []) if normalized(a.get("name", "")) == normalized(name)
                       and (not region or a.get("country")==region)
                       and a.get("type") == ("Group" if self._creator_role(node)=="band" else "Person")]
            if len(artists) != 1:
                continue
            artist = artists[0]
            if not re.fullmatch(r"[0-9a-f-]{36}", artist.get("id","")):
                continue
            params = {"artist": artist["id"], "type":"album", "fmt":"json", "limit": 25}
            data = get_json("https://musicbrainz.org/ws/2/release-group/?" + urlencode(params),deadline)
            albums = sorted((g for g in data.get("release-groups",[]) if g.get("primary-type")=="Album"
                             and not g.get("secondary-types") and re.fullmatch(r"[0-9a-f-]{36}",g.get("id",""))),
                            key=lambda g:g.get("first-release-date") or "9999")
            for album in albums[:3]:
                yield ("https://coverartarchive.org/release-group/"+album["id"]+"/front-500",
                       "https://musicbrainz.org/release-group/"+album["id"], "艺人参考图 · 唱片《"+album["title"]+"》")

    def _steam_art(self, node, names, deadline, errors):
        for name in names[:2]:
            hits = get_json("https://store.steampowered.com/api/storesearch/?" + urlencode(
                {"term": name, "l": "english", "cc": "US"}), deadline).get("items", [])
            matches = [h for h in hits if normalized(h.get("name")) == normalized(name) and h.get("type") == "app"]
            if len(matches) == 1:
                app = str(matches[0]["id"])
                if app.isdigit():
                    info = get_json("https://store.steampowered.com/api/appdetails?" + urlencode(
                        {"appids": app, "l": "english"}), deadline).get(app, {}).get("data", {})
                    if info.get("type") == "game" and info.get("header_image") and normalized(info["name"]) == normalized(name):
                        yield info["header_image"], "https://store.steampowered.com/app/" + app, "Steam 游戏图像"

    @staticmethod
    def _anime_format(node):
        medium = node.get("medium", "")
        if re.search(r"电影|電影|剧场|劇場|\bmovie\b", medium, re.I):
            return "movie"
        if re.search(r"OVA|OAD", medium, re.I):
            return "ova"
        if re.search(r"电视|電視|テレビ|\bTV\b", medium, re.I):
            return "tv"
        return None

    def _bangumi_art(self, node, names, deadline, errors):
        category = 1 if self._medium_kind(node) == "manga" else 2
        for name in list(dict.fromkeys(n for n in [node["title"], node.get("originalTitle"), *names] if n))[:3]:
            url = "https://api.bgm.tv/search/subject/" + quote(name, safe="") + "?" + urlencode(
                {"type": category, "responseGroup": "small", "max_results": 12})
            hits = get_json(url, deadline).get("list") or []
            matches = [h for h in hits if h.get("type") == category
                       and any(normalized(h.get(k)) == normalized(name) for k in ("name", "name_cn"))]
            wanted = self._anime_format(node)
            if (wanted or node.get("year")) and 0 < len(matches) <= 5:
                editions = []
                for hit in matches:
                    detail = get_json("https://api.bgm.tv/v0/subjects/" + str(int(hit["id"])), deadline)
                    platform = str(detail.get("platform") or "").casefold()
                    if wanted and platform not in {"tv": {"tv"}, "ova": {"ova", "oad"},
                                                   "movie": {"剧场版", "劇場版", "movie"}}[wanted]:
                        continue
                    if node.get("year") and (detail.get("date") or "")[:4] != str(node["year"]):
                        continue
                    editions.append(detail)
                matches = editions
            if len(matches) == 1:
                hit = matches[0]
                art = (hit.get("images") or {}).get("common") or (hit.get("images") or {}).get("large")
                if art and urlsplit(art).hostname == "lain.bgm.tv":
                    yield art.replace("http://", "https://", 1), "https://bgm.tv/subject/" + str(int(hit["id"])), "Bangumi 封面"

    @staticmethod
    def _project_title(title):
        # Authors, location suffixes and phase names are separate from the project name.
        title = re.split(r"[,，/|｜]", title, maxsplit=1)[0]
        return normalized(re.sub(r"\s*[（(](?:第?[一二三四五六1-6]期|一期工程|Phase\s*[I1-6]+)[）)]\s*$", "", title))

    @staticmethod
    def _project_page(url, deadline):
        try:
            return fetch(url, deadline=deadline, allow_truncated=True)
        except (URLError, TimeoutError) as error:
            if isinstance(error, HTTPError) and error.code < 500:
                raise
            return fetch(url, deadline=deadline, allow_truncated=True)

    @staticmethod
    def _is_project_image(url):
        parsed = urlsplit(url)
        return parsed.scheme == "https" and parsed.hostname == "oss.gooood.cn" and parsed.path.startswith("/uploads/")

    def _project_art(self, node, names, deadline, errors):
        options = [name for name in [node["title"], *names] if self._language(name) == "zh"]
        options = list(dict.fromkeys(re.sub(r"\s*[（(](?:第?[一二三四五六1-6]期|一期工程|Phase\s*[I1-6]+)[）)]\s*$", "", name) for name in options))
        if not options:
            return
        expected = {self._project_title(name) for name in options if len(normalized(name)) >= 4}
        expected -= {"人民公园", "中央公园", "文化中心", "艺术中心", "市民广场", "图书馆", "博物馆", "美术馆"}
        if not expected:
            return
        for title in options[:2]:
            body, _, _ = self._project_page("https://www.gooood.cn/search?" + urlencode({"q": title}), deadline)
            index = ProjectResults()
            index.feed(body.decode("utf-8", "replace"))
            matched = {}
            for path, caption, art in index.links:
                if self._project_title(caption) in expected and (art or path not in matched):
                    matched[path] = art
            for path, art in list(matched.items())[:2]:
                project = "https://www.gooood.cn" + path
                if self._is_project_image(art):
                    yield art, project, "地点项目图 · 谷德"
                body, _, final = self._project_page(project, deadline)
                if urlsplit(final).hostname != "www.gooood.cn":
                    continue
                doc = PageMeta()
                doc.feed(body.decode("utf-8", "replace"))
                if self._project_title(doc.meta.get("og:title") or doc.title) not in expected:
                    continue
                art = doc.meta.get("og:image", "")
                if self._is_project_image(art):
                    yield art, final, "地点项目图 · 谷德"

    def _place_photo(self, node, names, deadline, errors):
        for name in names[:2]:
            # Avoid single common nouns and generic venue names in a photo index.
            words = re.findall(r"[a-zA-Z]{3,}", name.casefold())
            generic = {"the", "national", "city", "museum", "art", "modern", "old", "new", "central",
                       "park", "gallery", "station", "library", "historic", "house", "church", "cathedral"}
            if len(words) < 2 or not set(words).difference(generic):
                continue
            params = {"q": name, "category": "photograph", "page_size": 12}
            hits = get_json("https://api.openverse.org/v1/images/?" + urlencode(params), deadline).get("results", [])
            for hit in hits:
                if normalized(hit.get("title")) != normalized(name) or hit.get("mature"):
                    continue
                if hit.get("url") and hit.get("foreign_landing_url"):
                    credit = " · ".join(x for x in (hit.get("creator"), hit.get("license")) if x)
                    yield hit["url"], hit["foreign_landing_url"], "地点照片 · " + credit

    def _anime_art(self, node, names, deadline, errors):
        route = "manga" if self._medium_kind(node) == "manga" else "anime"
        for name in names[:2]:
            hits = get_json("https://api.jikan.moe/v4/" + route + "?" + urlencode({"q": name, "limit": 12}), deadline).get("data", [])
            matches = [h for h in hits if any(normalized(t.get("title")) == normalized(name) for t in h.get("titles", []))
                       and (not self._anime_format(node) or str(h.get("type")).casefold() == self._anime_format(node))
                       and (not node.get("year") or str(h.get("year") or (h.get("aired", {}).get("from") or "")[:4]) == str(node["year"]))]
            if len(matches) == 1:
                item = matches[0]
                image = item.get("images", {}).get("jpg", {}).get("image_url")
                if image and item.get("url"):
                    yield image, item["url"], "MyAnimeList 封面"

    def _apple_art(self, node, names, deadline, errors):
        film = self._medium_kind(node) == "film"
        evidence = " ".join(str(node.get(k) or "") for k in ("artist", "creator", "cue"))
        artist = node.get("artist") or node.get("creator")
        if not artist:
            cue = node.get("cue", "")
            prefix = re.match(r"^([A-Za-z][A-Za-z0-9 .’'&-]{1,65}?)\s*(?:的|[｜|])", cue)
            artist = prefix.group(1).strip() if prefix else ""
        media = str(node.get("medium", "")) + " " + evidence
        if film:
            entities = ["movie"]
        elif re.search(r"歌曲|单曲|代表曲|代表作曲|曲目|\bsong\b", media, re.I):
            entities = ["song"]
        elif re.search(r"专辑|專輯|\balbum\b", media, re.I):
            entities = ["album"]
        else:
            entities = ["album", "song"]
        for name in names[:2]:
            options = []
            for entity in entities:
                url = "https://itunes.apple.com/search?" + urlencode({"term": name, "entity": entity, "limit": 25,
                    "country": "JP" if self._language(name) == "ja" else "US"})
                hits = get_json(url, deadline).get("results", [])
                field = "collection" if entity == "album" else "track"
                matches = [h for h in hits if normalized(h.get(field + "Name")) == normalized(name)
                           and (not node.get("year") or (h.get("releaseDate") or "")[:4] == str(node["year"]))]
                if not film:
                    if artist:
                        matches = [h for h in matches if normalized(h.get("artistName")) == normalized(artist)]
                    else:
                        credited = [h for h in matches if h.get("artistName") and normalized(h["artistName"]) in normalized(evidence)]
                        matches = credited or matches
                if matches and len({normalized(h.get("artistName")) for h in matches}) == 1 and (not film or len(matches) == 1):
                    hit = matches[0]
                    art, page = hit.get("artworkUrl100"), hit.get(field + "ViewUrl")
                    if art and page:
                        options.append((art.replace("100x100bb", "600x600bb"), page, "Apple 电影海报" if film else "Apple Music 唱片封面"))
            if len(options) == 1:
                yield options[0]

    def _book_art(self, node, names, deadline, errors):
        for name in names[:2]:
            fields = "key,title,author_name,first_publish_year,cover_i"
            hits = get_json("https://openlibrary.org/search.json?" + urlencode(
                {"title": name, "fields": fields, "limit": 15}), deadline).get("docs", [])
            matches = [h for h in hits if normalized(h.get("title")) == normalized(name)
                       and (not node.get("year") or str(h.get("first_publish_year")) == str(node["year"]))]
            authors = lambda hit: tuple(sorted(normalized(a) for a in hit.get("author_name", []) if a))
            evidence = normalized(str(node.get("author") or "") + " " + str(node.get("cue") or ""))
            if node.get("author") or len({authors(h) for h in matches}) > 1:
                matches = [h for h in matches if any(a in evidence for a in authors(h))]
            if len(matches) > 1 and (not authors(matches[0]) or len({authors(h) for h in matches}) != 1):
                continue
            for hit in matches:
                if str(hit.get("cover_i", "")).isdigit() and re.fullmatch(r"/works/OL\d+W", hit.get("key", "")):
                    yield f"https://covers.openlibrary.org/b/id/{hit['cover_i']}-M.jpg?default=false", "https://openlibrary.org" + hit["key"], "Open Library 书封"

    def _wikidata_art(self, node, names, deadline, errors):
        for name in names[:2]:
            params = {"action": "wbsearchentities", "search": name, "language": self._language(name), "uselang": "en", "format": "json", "limit": 8}
            hits = get_json("https://www.wikidata.org/w/api.php?" + urlencode(params), deadline).get("search", [])
            matches = [h for h in hits if any(normalized(v) == normalized(name) for v in (h.get("label", ""), h.get("match", {}).get("text", "")))
                       and self._wiki_matches(node, {"pageprops": {"wikibase-shortdesc": h.get("description", "")}})
                       and re.fullmatch(r"Q\d+", h.get("id", ""))]
            if len(matches) != 1:
                continue
            qid = matches[0]["id"]
            params = {"action": "wbgetclaims", "entity": qid, "property": "P18", "format": "json"}
            claims = get_json("https://www.wikidata.org/w/api.php?" + urlencode(params), deadline).get("claims", {}).get("P18", [])
            for claim in claims[:2]:
                filename = claim.get("mainsnak", {}).get("datavalue", {}).get("value")
                if not isinstance(filename, str) or not re.search(r"\.(jpe?g|png|webp)$", filename, re.I):
                    continue
                params = {"action": "query", "titles": "File:" + filename, "prop": "imageinfo", "iiprop": "url", "iiurlwidth": 640, "format": "json"}
                pages = get_json("https://commons.wikimedia.org/w/api.php?" + urlencode(params), deadline).get("query", {}).get("pages", {})
                for page in pages.values():
                    for info in page.get("imageinfo", []):
                        if info.get("thumburl") and info.get("descriptionurl"):
                            yield info["thumburl"], info["descriptionurl"], "Wikimedia Commons 条目配图"

    def _linked_art(self, node, aliases, deadline, errors):
        title = node["title"]
        sources = node.get("sources", [])
        # Explicit app pages identify the edition; never use a search engine's first game result.
        for source in sources:
            match = re.search(r"^https?://store\.steampowered\.com/app/(\d+)(?:/|$)", source.get("url", ""))
            if match:
                app_id = match.group(1)
                try:
                    info = get_json("https://store.steampowered.com/api/appdetails?" + urlencode({"appids": app_id, "l": "english"}), deadline).get(app_id, {})
                    if info.get("success") and info["data"].get("header_image"):
                        yield info["data"]["header_image"], source["url"], "官方游戏图像 · " + info["data"].get("name", title)
                except Exception as error:
                    errors.append(type(error).__name__ + ": " + str(error)[:180])
        # Only work-specific official source metadata can precede encyclopedic matching.
        for source in sources[:5]:
            url, label = source.get("url", ""), source.get("label", "")
            if not self._specific_source(source) or "store.steampowered.com" in url:
                continue
            if not any(normalized(a) in normalized(label + " " + url) for a in aliases if len(normalized(a)) >= (2 if self._language(a) != "en" else 3)):
                continue
            try:
                body, ctype, final = fetch(url, deadline=deadline, allow_truncated=True)
                if ctype not in {"text/html", "application/xhtml+xml"}:
                    continue
                meta = PageMeta(); meta.feed(body.decode("utf-8", "replace"))
                page_title = meta.meta.get("og:title", meta.title)
                identified = any(normalized(a) in normalized(page_title) for a in aliases if len(normalized(a)) >= (2 if self._language(a) != "en" else 3))
                explicit = normalized(title) in normalized(label) and len(normalized(title)) >= (2 if self._language(title) != "en" else 3)
                if not (identified or explicit):
                    continue
                image_url = meta.meta.get("og:image") or meta.meta.get("twitter:image")
                if urlsplit(final).hostname in {"ghibli.jp", "www.ghibli.jp"} and urlsplit(final).path.startswith("/works/"):
                    slug = urlsplit(final).path.strip("/").split("/")[-1]
                    if not image_url or Path(urlsplit(image_url).path).stem != slug:
                        continue
                if image_url and not re.search(r"(?:favicon|default[-_]?og|site[-_]?logo|placeholder)", image_url, re.I):
                    yield urljoin(final, image_url), final, "作品来源页面图像"
            except Exception as error:
                errors.append(type(error).__name__ + ": " + str(error)[:180])
    def _wiki_art(self, node, aliases, deadline, errors):
        title = node["title"]
        # Query the few known spellings together, in the correct language. This keeps
        # Japanese names and mixed-case English titles from becoming a long miss loop.
        groups = {}
        for alias in aliases[:3]:
            lang = self._language(alias)
            spellings = [alias]
            if lang == "en" and alias != alias.title():
                spellings.append(alias.title())
            for spelling in spellings:
                groups.setdefault(lang, []).extend(self._wiki_titles(node, spelling))
        queries = list(groups.items())[:2]
        native_title = node.get("originalTitle") or title
        native_lang = self._local_place_language(native_title) if self._medium_kind(node) == "place" and not self._fictional_place(node) else None
        if native_lang:
            queries.insert(1, (native_lang, [native_title]))
        seen_pages = set()
        for lang, titles in queries:
            if time.monotonic() >= deadline:
                return
            try:
                raw_pages = self._wiki_pages(lang, titles, deadline)
                if lang == native_lang:
                    # A redirect to the surrounding city can show the wrong location.
                    raw_pages = [p for p in raw_pages if normalized(p["title"]) == normalized(native_title)]
                    try:
                        raw_pages = self._place_descriptions(raw_pages, deadline)
                    except Exception as error:
                        errors.append("Place description: " + type(error).__name__ + ": " + str(error)[:140])
                # English short descriptions provide medium evidence without expensive
                # text extracts. Resolve exact non-English pages through language links.
                english_titles = list(dict.fromkeys(link["*"] for p in raw_pages for link in p.get("langlinks", []) if link.get("lang") == "en"))
                pages = [p for p in raw_pages if self._wiki_matches(node, p)]
                linked = []
                if lang != "en" and english_titles:
                    try:
                        linked = [p for p in self._wiki_pages("en", english_titles, deadline) if self._wiki_matches(node, p)]
                    except Exception as error:
                        errors.append("English title link: " + type(error).__name__ + ": " + str(error)[:140])
                # English pages frequently provide actual covers where Japanese pages
                # omit copyrighted media. A mere logo is not a useful memory cue.
                for found in linked + pages:
                    source = found.get("fullurl", "")
                    if source in seen_pages:
                        continue
                    seen_pages.add(source)
                    thumb = found.get("thumbnail", {})
                    if not thumb or re.search(r"logo|wordmark|logotype", found.get("pageimage", ""), re.I):
                        continue
                    role = "作者条目配图" if node.get("kind") == "creator" else "作品条目配图"
                    if node.get("kind") == "element":
                        role = "作品元素条目配图"
                    elif node.get("kind") == "place":
                        role = "虚构地点条目配图" if self._fictional_place(node) else "地点条目配图"
                    yield thumb["source"], source, role
                aliases.extend(english_titles)
            except Exception as error:
                errors.append(lang + " title lookup: " + type(error).__name__ + ": " + str(error)[:140])
    def shutdown(self):
        self.pool.shutdown(wait=False, cancel_futures=True)
