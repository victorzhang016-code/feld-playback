"""Evidence selection for the FELD report. Layout helps rank, while graph edges supply evidence."""

from collections import Counter, defaultdict
import hashlib
import json
from math import hypot


PREFERENCES = {"influenced": 5, "liked": 3, "resonance": 3, "mildly_liked": 1, "striking": 2}
RELATIONS = {
    "influence": 3, "homage": 3, "adaptation": 4, "authorship": 3, "component": 3,
    "soundtrack": 4, "same_creator": 2, "series": 2, "place_context": 2, "association": 1,
}


def graph_snapshot(state, catalog, category):
    model = state.get("modelContent") or {}
    private = state.get("privateContent") or {}
    positions = private.get("positions") or {}
    nodes = {n["id"]: n for n in [*catalog.get("nodes", []), *model.get("added", [])]}
    changes = {n["id"]: n for n in model.get("changes", [])}
    removed = set(model.get("removed", []))
    seen = {}
    for id_ in sorted(positions.keys() & nodes.keys() - removed):
        node, change = nodes[id_], changes.get(id_, {})
        status = change.get("status") or node.get("status") or "pending"
        if status not in PREFERENCES:
            continue
        seen[id_] = {
            "title": node["title"], "category": category(node), "kind": node.get("kind", "work"),
            "status": status, "cue": (node.get("cue") or "")[:110], "note": (change.get("note", node.get("note")) or "")[:190],
        }
    hidden = set(private.get("hiddenEdges", []))
    active = positions.keys() & nodes.keys() - removed
    links = []
    active_line_count = 0
    for origin, collection in (("catalog", catalog.get("edges", [])), ("local", model.get("links", []))):
        for edge in collection:
            a, b, kind = edge["from"], edge["to"], edge["type"]
            key = edge.get("id") or origin + ":" + json.dumps([a, b, kind], ensure_ascii=False, separators=(",", ":"))
            if key in hidden or a not in active or b not in active or a == b:
                continue
            active_line_count += 1
            if a not in seen or b not in seen:
                continue
            note = (edge.get("relation") or "")[:120]
            # Fallback placement lines do not establish influence or a shared theme.
            if note.startswith("待筛归入"):
                continue
            links.append((a, b, kind, note, bool(edge.get("sources")), edge.get("origin") == "manual"))
    links.sort()
    counts = {"nodes": len(active), "links": active_line_count, "byStatus": dict(Counter(n["status"] for n in seen.values())),
              "byCategory": dict(Counter(n["category"] for n in seen.values()))}
    status_by_category = defaultdict(Counter)
    neighbors = defaultdict(set)
    for entry in seen.values():
        status_by_category[entry["category"]][entry["status"]] += 1
    for a, b, *_ in links:
        neighbors[a].add(b)
        neighbors[b].add(a)
    counts.update(evidenceLinks=len(links), unresolved=len(active) - len(seen),
                  categoryStats=[{"category": category, "total": sum(statuses.values()),
                                  "impact": statuses["influenced"]}
                                 for category, statuses in sorted(status_by_category.items(),
                                     key=lambda item: (-item[1]["influenced"], -sum(item[1].values()), item[0]))],
                  hubs=[{"id": key, "title": seen[key]["title"], "status": seen[key]["status"],
                         "neighbors": len(neighbors[key]),
                         "media": len({seen[other]["category"] for other in neighbors[key]}),
                         "byCategory": dict(Counter(seen[other]["category"] for other in sorted(neighbors[key])))}
                        for key in sorted(neighbors, key=lambda key: (-len(neighbors[key]), seen[key]["title"]))[:8]])
    signature = json.dumps({"nodes": seen, "links": links, "counts": counts}, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return seen, links, positions, counts, hashlib.sha256(signature.encode()).hexdigest()[:24]


def pick_evidence(works, links, positions):
    adjacent = defaultdict(dict)
    def strength(link):
        a, b, kind, _, sourced, manual = link
        x, y = positions[a], positions[b]
        near = max(0, 1 - hypot(x["x"] - y["x"], x["y"] - y["y"]) / 1050)
        diversity = .55 if works[a]["category"] != works[b]["category"] else 0
        return RELATIONS.get(kind, 1) + .70 * sourced + .45 * manual + diversity + .25 * near

    for link in links:
        a, b = link[:2]
        score = strength(link)
        adjacent[a][b] = max(adjacent[a].get(b, 0), score)
        adjacent[b][a] = max(adjacent[b].get(a, 0), score)

    selected, groups = set(), []
    for _ in range(8):
        def hub_score(i):
            count = sum(works[j]["status"] != "striking" for j in adjacent[i])
            diverse = len({works[j]["category"] for j in adjacent[i] if j not in selected})
            novel = sum(j not in selected for j in adjacent[i])
            return (PREFERENCES[works[i]["status"]] * 1.55 + min(count, 12) * .55 +
                    diverse * .75 + min(novel, 8) * .65 +
                    min(sum(adjacent[i].values()), 20) * .10 - (9 if i in selected else 0))

        ordered = [i for i in works if i not in selected and works[i]["status"] != "striking" and adjacent[i]]
        if not ordered:
            break
        hub = max(ordered, key=lambda i: (hub_score(i), i))
        peers = sorted(adjacent[hub], key=lambda j: (adjacent[hub][j] +
                       .68 * PREFERENCES[works[j]["status"]] + (1.25 if j not in selected else 0), j), reverse=True)
        picked, categories = [hub], {works[hub]["category"]}
        for j in peers:
            if works[j]["category"] not in categories:
                picked.append(j)
                categories.add(works[j]["category"])
            if len(picked) == 4:
                break
        picked.extend(j for j in peers if j not in picked and j not in selected)
        picked = picked[:6]
        selected.update(picked)
        groups.append(picked)

    # Preserve sparse, important, and striking records even when graph degree is low.
    for key in sorted({n["category"] for n in works.values()}):
        ranked = sorted((i for i in works if works[i]["category"] == key and i not in selected),
                        key=lambda i: (PREFERENCES[works[i]["status"]], len(adjacent[i]), i), reverse=True)
        selected.update(ranked[:1])
    selected.update(i for i, n in works.items() if n["status"] == "striking")
    ranked = sorted(links, key=strength, reverse=True)
    display_links = [l for l in ranked if l[0] in selected and l[1] in selected][:46]
    rows = [{"id": i, **works[i]} for i in sorted(selected, key=lambda i: (-PREFERENCES[works[i]["status"]], i))][:66]
    permitted = {r["id"] for r in rows}
    return {"works": rows, "groups": [[i for i in group if i in permitted] for group in groups],
            "relationships": [{"from": a, "to": b, "type": kind, "reason": note, "documented": source, "manual": manual}
                              for a, b, kind, note, source, manual in display_links if a in permitted and b in permitted]}


def markdown(report):
    return "\n\n".join([f"# {report['title']}", "## 综合结论", report["summary"], *[
        f"## {entry['title']}\n\n{entry.get('fact', '')}\n\n{entry['finding']}" for entry in report["insights"]
    ]])
