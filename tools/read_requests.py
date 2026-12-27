#!/usr/bin/env python3
"""Читает заявки «улучшить место» из GitHub Issues.

    python3 tools/read_requests.py            # список открытых заявок
    python3 tools/read_requests.py 12         # одна заявка + скачать её фото
    python3 tools/read_requests.py --photos   # скачать фото всех заявок

Фото складываются в docs/photos/<номер>/ и попадают в репозиторий, чтобы
правку можно было делать без повторного похода в интернет.
"""
from __future__ import annotations

import json
import os
import re
import sys
import urllib.parse
import urllib.request

REPO = "r1aven15/krasnoyarsk-blocks"
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PHOTOS = os.path.join(ROOT, "docs", "photos")
LABEL = "место"


def api(path):
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if not token:
        sys.exit("нет GITHUB_TOKEN — без него GitHub не отдаст заявки")
    req = urllib.request.Request(
        f"https://api.github.com/repos/{REPO}/{path}",
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        },
    )
    with urllib.request.urlopen(req, timeout=30) as res:
        return json.load(res)


def issues():
    out = []
    page = 1
    while True:
        batch = api(f"issues?labels={urllib.parse.quote(LABEL)}&state=all&per_page=50&page={page}")
        out.extend(batch)
        if len(batch) < 50:
            return out
        page += 1


def image_urls(text):
    found = re.findall(r"https://(?:user-images\.githubusercontent\.com|github\.com/user-attachments)/[^\s)\"'>]+", text or "")
    seen = []
    for url in found:
        if url not in seen:
            seen.append(url)
    return seen


def download(issue_number, urls):
    if not urls:
        return []
    folder = os.path.join(PHOTOS, str(issue_number))
    os.makedirs(folder, exist_ok=True)
    saved = []
    for i, url in enumerate(urls, 1):
        name = os.path.join(folder, f"{i:02d}.jpg")
        try:
            with urllib.request.urlopen(url, timeout=60) as res, open(name, "wb") as f:
                f.write(res.read())
            saved.append(os.path.relpath(name, ROOT))
        except Exception as e:  # noqa: BLE001
            print(f"  фото {url} не скачалось: {e}")
    return saved


def show(issue, fetch_photos=False):
    print(f"#{issue['number']}  {issue['title']}")
    print(f"  состояние: {issue['state']}  автор: {issue['user']['login']}  {issue['created_at'][:10]}")
    print(f"  {issue['html_url']}")
    body = (issue.get("body") or "").strip()
    for line in body.splitlines():
        print(f"  | {line}")
    urls = image_urls(body) + image_urls(issue.get("comments_url", ""))
    for comment in issue.get("_comments") or []:
        urls += image_urls(comment)
    urls = list(dict.fromkeys(urls))
    if urls:
        print(f"  фото: {len(urls)}")
        if fetch_photos:
            for path in download(issue["number"], urls):
                print(f"    сохранено {path}")
    else:
        print("  фото: нет (без фото правку не делаем)")
    print()


def main():
    args = sys.argv[1:]
    want_photos = "--photos" in args
    nums = [int(a) for a in args if a.isdigit()]
    items = [i for i in issues() if "pull_request" not in i]
    if nums:
        items = [i for i in items if i["number"] in nums]
    if not items:
        print("заявок с меткой «место» нет")
        return 0
    for issue in items:
        try:
            comments = api(f"issues/{issue['number']}/comments?per_page=50")
            issue["_comments"] = [c.get("body") or "" for c in comments]
        except Exception:  # noqa: BLE001
            issue["_comments"] = []
        show(issue, want_photos)
    return 0


if __name__ == "__main__":
    sys.exit(main())
