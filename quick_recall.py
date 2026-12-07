"""Fast recall from an editorial subject index and public, work-specific metadata."""
import concurrent.futures
import html
import json
import re
import threading
import time
from pathlib import Path
from urllib.parse import quote, unquote, urlencode

from cover_service import CoverService, fetch, normalized

ROOT = Path(__file__).resolve().parent
NETWORK = concurrent.futures.ThreadPoolExecutor(max_workers=6, thread_name_prefix="recall-source")
SLOTS = threading.BoundedSemaphore(6)
_cache = {}
_cache_lock = threading.Lock()


def names(node):
    return list(dict.fromkeys(v for v in [node["title"], node.get("englishTitle"), node.get("originalTitle"), *node.get("aliases", [])] if v))


def category(node):
    k = CoverService._medium_kind(node)
    if k in ("film", "anime", "television", "manga"):
        return "screen"
    if k == "creator":
        role = CoverService._creator_role(node)
        return {"band": "music", "musician": "music", "painter": "painting", "director": "screen"}.get(role, "literature")
    return k


def make(title, medium, reason, origin, url=None, english=None):
    return {"title": title, "medium": medium, "kind": "place" if medium == "地点" else "work",
            "reason": reason, "origin": origin, "englishTitle": english or "", "sources": [{"label": origin, "url": url}] if url else []}


def wiki_topic(cat):
    rules = [(r"(?:Films|Video games) directed by (.+)", "导演"), (r"Albums produced by (.+)", "制作人"),
             (r"(?:Novels|Books|Short stories|Plays) by (.+)", "作者"), (r"Paintings by (.+)", "画家"),
             (r"(?:Operas|Musicals|Ballets) by (.+)", "作曲家"), (r"(.+) buildings(?: in .+)?$", "建筑师"),
             (r"(.+) albums$", "录音作品"), (r"(?:Films|Television shows|Video games|Novels|Songs) about (.+)", "共同题材"),
             (r"(.+) in anime and manga", "动画与漫画中的题材"), (r"(.+) anime and manga", "动画类型"),
             (r"(.+ architecture) in (.+)", "建筑流派"), (r"(Soulslike|Metroidvania|Dark fantasy role-playing|Puzzle-platform|Immersive sim)(?: video games| games|s)?$", "玩法")]
    for pattern, label in rules:
        m = re.fullmatch(pattern, cat, re.I)
        if not m:
            continue
        topic = m[1]
        if re.search(r"award|records|soundtrack|compilation|debut|live |studio|century|\d{3}|language|country|artists|buildings and structures", topic, re.I):
            continue
        return f"{label}：{topic}"


def topics(node, index):
    options = index.get(node["id"], [])
    for page in options:
        if not CoverService._wiki_matches(node, {"pageprops": {"wikibase-shortdesc": page["description"]}}):
            continue
        return [c for c in page["categories"] if wiki_topic(c)]
    return []


def local(anchor, catalog, index, edges=()):
    wanted = category(anchor)
    titles = {normalized(v) for v in names(anchor)}
    cue = anchor.get("cue", "").casefold()
    relations = [(e.get("relation") or e.get("note") or "") for e in edges if anchor["id"] in (e.get("from"), e.get("to"))]
    context = " ".join([anchor.get("medium",""), cue, *relations]).casefold()
    with (ROOT / "recall-themes.json").open(encoding="utf-8-sig") as f:
        themes = json.load(f)
    groups = []
    for medium, lens, keywords, members in themes:
        members = members.split("|")
        if not titles.intersection(map(normalized, members)) and not (
                category({"medium": medium, "title": "", "kind": "place" if medium == "地点" else "work"}) == wanted
                and any(k.casefold() in context for k in keywords.split("|"))):
            continue
        groups.append([make(t, medium, lens, "编辑主题联想") for t in members])
    topic_set = set(topics(anchor, index))
    credit = cue.split("｜", 1)[0].strip() if "｜" in cue else ""
    for n in catalog:
        if n.get("kind") not in ("work", "place") or category(n) != wanted:
            continue
        other = n.get("cue", "").casefold()
        shared = sorted(topic_set.intersection(topics(n, index))) if topic_set else []
        if shared:
            cat = shared[0]
            reason = wiki_topic(cat)
        elif credit and len(credit) >= 2 and other.startswith(credit + "｜") and credit not in {"乐队","歌手","音乐家"}:
            reason = "两张资料卡都提到“" + anchor["cue"].split("｜")[0] + "”。"
        else:
            continue
        groups.insert(0, [{**n, "reason": reason}])
    # Interleave topics so opening a card need not produce five variations on one idea.
    return [group[i] for i in range(max(map(len, groups), default=0)) for group in groups if i < len(group)]


def json_at(base, params, deadline):
    url = base + "?" + urlencode(params)
    with _cache_lock:
        hit = _cache.get(url)
        if hit and time.monotonic() - hit[0] < 86400:
            return hit[1]
    data = json.loads(fetch(url, deadline=deadline)[0])
    with _cache_lock:
        if len(_cache) >= 500:
            _cache.pop(next(iter(_cache)))
        _cache[url] = (time.monotonic(), data)
    return data


def wiki(anchor, index, deadline):
    cats = topics(anchor, index)
    endpoint = "https://en.wikipedia.org/w/api.php"
    if not cats:
        title = anchor.get("englishTitle") or anchor.get("originalTitle") or anchor["title"]
        if not re.search("[A-Za-z]", title):
            return []
        titles = CoverService._wiki_titles(anchor, title)
        if category(anchor) == "screen" and "电视动画" in anchor.get("medium", ""):
            titles.insert(0, title + " (TV series)")
        q = json_at(endpoint, dict(action="query", format="json", titles="|".join(titles), redirects=1, prop="categories|pageprops", clshow="!hidden", cllimit="max"), deadline)
        for page in q.get("query", {}).get("pages", {}).values():
            if CoverService._wiki_matches(anchor, page):
                cats = [x["title"][9:] for x in page.get("categories", []) if wiki_topic(x["title"][9:])]
                if cats:
                    break
    if not cats:
        return []
    def priority(c):
        return 0 if re.search("directed by|produced by|novels by|about |Soulslike|buildings in", c, re.I) else 1
    cat = min(cats, key=priority)
    q = json_at(endpoint, dict(action="query", format="json", generator="categorymembers", gcmtitle="Category:"+cat, gcmnamespace=0, gcmlimit=35,
                               prop="langlinks|pageprops", lllang="zh", lllimit="max"), deadline)
    out = []
    for page in q.get("query", {}).get("pages", {}).values():
        en = page["title"]
        desc = page.get("pageprops", {}).get("wikibase-shortdesc", "")
        if not CoverService._wiki_matches({**anchor, "year": None}, page) or re.match(r"(?:List of|Category:|Discography of)", en):
            continue
        zh = next((l["*"] for l in page.get("langlinks", []) if l["lang"] == "zh"), en)
        out.append(make(zh, anchor["medium"], wiki_topic(cat), "Wikipedia 作品分类", "https://en.wikipedia.org/wiki/" + quote(en.replace(" ","_")), en))
    return out


def music(anchor, index, deadline):
    cue = anchor.get("cue","")
    artist = (anchor.get("englishTitle") or anchor["title"]) if anchor.get("kind") == "creator" else cue.partition("｜")[0] if "｜" in cue else None
    if not artist or len(artist)>55:
        return []
    q = json_at("https://itunes.apple.com/search", dict(term=artist,entity="album",limit=30,country="JP" if re.search("[一-龥ぁ-ヿ]",artist) else "US"), deadline)
    return [make(r["collectionName"],"音乐专辑",f"同一音乐人 {r['artistName']} 的另一张发行。","Apple Music",r["collectionViewUrl"])
            for r in q.get("results",[]) if normalized(r.get("artistName","")) in {normalized(artist),*([normalized(v) for v in names(anchor)] if anchor.get("kind")=="creator" else [])}
            and r.get("collectionViewUrl") and r.get("collectionName") and not re.search(r" - (Single|EP)$|Deluxe|Remaster|Anniversary", r["collectionName"], re.I)]


def steam(anchor, index, deadline):
    app = next((m[1] for src in anchor.get("sources", []) if
                (m := re.match(r"https?://store\.steampowered\.com/app/(\d+)", src.get("url","")))), None)
    if not app:
        return []
    url = "https://store.steampowered.com/recommended/morelike/app/" + app + "/?l=schinese"
    markup = fetch(url,deadline=deadline,allow_truncated=True)[0].decode("utf8","replace")
    head = re.search(r'class="header_image"[^>]*data-ds-tagids="(\[[0-9, ]+\])"',markup)
    if not head:
        return []
    tag_list = json_at("https://store.steampowered.com/tagdata/populartags/schinese",{},deadline)
    tags = {str(row["tagid"]):row["name"] for row in tag_list}
    anchor_tags=set(json.loads(head[1]))
    result=[]
    for block in re.findall(r'<a[^>]*class="similar_grid_capsule"[^>]*>',markup):
        item = re.search(r'https://store\.steampowered\.com/app/(\d+)/([^/?"]+)',block)
        ids = re.search(r'data-ds-tagids="(\[[0-9, ]+\])"',block)
        if not item or not ids or item[1]==app:
            continue
        common=[tags[str(i)] for i in json.loads(ids[1]) if i in anchor_tags and str(i) in tags and i not in (19,21,492)]
        if not common:
            continue
        title=unquote(html.unescape(item[2])).replace("_"," ").strip()
        if title:
            result.append(make(title,"游戏","Steam 相似作品；共同标签："+"、".join(common[:3]),"Steam 商店",
                               "https://store.steampowered.com/app/"+item[1]+"/"))
    return result


def bangumi(anchor,index,deadline):
    if not re.search("动画|動漫|动漫|漫畫|漫画|動畫",anchor.get("medium","")):
        return []
    typ=1 if "漫画" in anchor["medium"] else 2
    hits=json_at("https://api.bgm.tv/search/subject/"+quote(anchor["title"],safe=""),
                 {"type":typ,"responseGroup":"small","max_results":10},deadline).get("list") or []
    keys={normalized(n) for n in names(anchor)}
    exact=[h for h in hits if h.get("type")==typ and any(normalized(h.get(k,"")) in keys for k in ("name","name_cn"))]
    if len(exact)!=1:return []
    url="https://api.bgm.tv/v0/subjects/"+str(int(exact[0]["id"]))+"/subjects"
    rows=json_at(url,{},deadline)
    out=[]
    for r in rows:
        if r.get("type") not in (1,2,4) or not r.get("relation"):continue
        medium={1:"漫画",2:"动画",4:"游戏"}[r["type"]]
        title=r.get("name_cn") or r.get("name")
        if title:
            out.append(make(title,medium,"Bangumi 收录的关联："+r["relation"],"Bangumi",
                            "https://bgm.tv/subject/"+str(int(r["id"])),r.get("name")))
    # Leave space for works beyond the franchise.
    return out[:1]


def online(anchor, index):
    deadline=time.monotonic()+6.0
    tasks=[]
    def run(provider):
        try:
            return provider(anchor,index,deadline)
        finally:
            SLOTS.release()
    providers=[wiki]
    if category(anchor)=="game":providers.insert(0,steam)
    if category(anchor)=="screen":providers.insert(0,bangumi)
    if category(anchor)=="music":
        providers.insert(0,music)
    for provider in providers:
        if SLOTS.acquire(blocking=False):
            tasks.append(NETWORK.submit(run,provider))
    results=[]
    try:
        for f in concurrent.futures.as_completed(tasks,timeout=max(.01,deadline-time.monotonic())):
            try:
                results.extend(f.result())
            except (ValueError,OSError,KeyError):
                pass
            if len(results)>=8:break
    except TimeoutError:
        pass
    return results
