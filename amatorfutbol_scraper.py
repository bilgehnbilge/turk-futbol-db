#!/usr/bin/env python3
"""amatorfutbol.org yerel amatör lig sonuçlarını nazikçe indirir."""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import logging
import random
import re
import sqlite3
import time
import unicodedata
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urljoin, urlparse

import fcntl

import requests
from bs4 import BeautifulSoup, Tag
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry


BASE_URL = "https://www.amatorfutbol.org/"
CITY_RE = re.compile(r"^/askf/([^/]+)/puandurumu-(\d+)\.html$")
WEEK_RE = re.compile(r"-h(\d+)\.html$")
SCORE_RE = re.compile(r"^\s*(\d+)\s*-\s*(\d+)\s*(\*)?\s*$")

MATCH_FIELDS = [
    "match_id", "city", "league", "level", "season", "week", "date", "time",
    "stadium", "stadium_url", "home_team", "home_team_id", "away_team",
    "away_team_id", "score", "home_score", "away_score", "score_note", "status",
    "league_url", "week_url", "head_to_head_url", "detail_url", "detail_status",
]
LEAGUE_FIELDS = ["city", "league", "level", "season", "league_url", "week_count"]
LINEUP_FIELDS = ["match_id", "city", "league", "season", "team", "role", "player", "detail_url"]
GOAL_FIELDS = ["match_id", "city", "league", "season", "team", "player", "minute", "detail_url"]
PROGRESS_FIELDS = ["city", "league", "season", "week", "league_url", "week_url", "completed_at"]


def clean(value: str) -> str:
    return re.sub(r"\s+", " ", value or "").strip()


def ascii_key(value: str) -> str:
    value = value.translate(str.maketrans("ıİşŞğĞüÜöÖçÇ", "iIsSgGuUoOcC"))
    return "".join(c for c in unicodedata.normalize("NFKD", value) if not unicodedata.combining(c)).casefold()


def league_level(label: str) -> str | None:
    key = re.sub(r"\s+", " ", ascii_key(label))
    if "amator" not in key:
        return None
    if "super" in key:
        return "super"
    if re.search(r"(^|\D)1\s*\.?\s*amator", key) or "birinci amator" in key:
        return "1"
    if re.search(r"(^|\D)2\s*\.?\s*amator", key) or "ikinci amator" in key:
        return "2"
    return None


def normalize_season(value: str) -> str:
    if value.casefold() in {"auto", "all"}:
        return value.casefold()
    match = re.fullmatch(r"(20\d{2})\s*[/_-]\s*(\d{2}|20\d{2})", value.strip())
    if not match:
        raise argparse.ArgumentTypeError("Sezon '2026-27', '2026/27', 'auto' veya 'all' olmalı.")
    start = int(match.group(1))
    end = int(match.group(2))
    if end >= 2000:
        end %= 100
    if end != (start + 1) % 100:
        raise argparse.ArgumentTypeError("Sezonun ikinci yılı ilk yıldan bir fazla olmalı.")
    return f"{start}/{end:02d}"


def season_from_page(soup: BeautifulSoup) -> str:
    heading = soup.select_one("#contents h1") or soup.find("h1")
    if not heading:
        return ""
    match = re.search(r"(20\d{2}\s*/\s*\d{2})", clean(heading.get_text(" ", strip=True)))
    return re.sub(r"\s+", "", match.group(1)) if match else ""


def id_from_url(url: str) -> str:
    match = re.search(r"-(\d+)\.html(?:$|\?)", url)
    return match.group(1) if match else ""


class Fetcher:
    def __init__(self, delay: float, timeout: float, user_agent: str, logger: logging.Logger):
        self.delay = max(0.5, delay)
        self.timeout = timeout
        self.logger = logger
        self.last_request = 0.0
        self.session = requests.Session()
        retry = Retry(
            total=3,
            connect=3,
            read=3,
            status=3,
            backoff_factor=1.0,
            status_forcelist=(429, 500, 502, 503, 504),
            allowed_methods=frozenset(["GET"]),
            respect_retry_after_header=True,
        )
        self.session.mount("https://", HTTPAdapter(max_retries=retry))
        self.session.headers.update({"User-Agent": user_agent, "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.5"})

    def get(self, url: str) -> BeautifulSoup | None:
        elapsed = time.monotonic() - self.last_request
        wait = self.delay + random.uniform(0, min(0.5, self.delay / 4)) - elapsed
        if wait > 0:
            time.sleep(wait)
        try:
            response = self.session.get(url, timeout=self.timeout)
            self.last_request = time.monotonic()
            response.raise_for_status()
            if "text/html" not in response.headers.get("Content-Type", ""):
                raise ValueError(f"HTML olmayan yanıt: {response.headers.get('Content-Type', '')}")
            return BeautifulSoup(response.content, "html.parser")
        except Exception as exc:
            self.last_request = time.monotonic()
            self.logger.error("GET başarısız | %s | %s", url, exc)
            return None


@dataclass(frozen=True)
class League:
    city: str
    label: str
    level: str
    url: str


def discover_cities(soup: BeautifulSoup) -> list[tuple[str, str, str]]:
    cities: dict[str, tuple[str, str, str]] = {}
    for anchor in soup.find_all("a", href=True):
        url = urljoin(BASE_URL, anchor["href"])
        parsed = urlparse(url)
        match = CITY_RE.match(parsed.path)
        if not match:
            continue
        slug = match.group(1)
        name = clean(anchor.get_text(" ", strip=True))
        if name and slug not in cities:
            cities[slug] = (slug, name, url)
    return sorted(cities.values(), key=lambda row: ascii_key(row[1]))


def discover_leagues(city: str, page_url: str, soup: BeautifulSoup) -> list[League]:
    found: dict[str, League] = {}
    # Çoğu il nav-tabs, İstanbul gibi çok gruplu iller accordion kullanıyor.
    # Yol deseni hafta/takım/stat bağlantılarını dışarıda bıraktığı için contents
    # içindeki tüm bağlantıları taramak, başka il düzenlerine de dayanıklıdır.
    anchors = soup.select("#contents a[href]")
    for anchor in anchors:
        label = clean(anchor.get_text(" ", strip=True))
        href = anchor.get("href", "")
        url = page_url if href in ("", "#") else urljoin(BASE_URL, href)
        path = urlparse(url).path
        path_match = re.search(r"/askf/[^/]+/(super-amator|1-amator|2-amator)/puandurumu-\d+\.html$", path)
        path_levels = {"super-amator": "super", "1-amator": "1", "2-amator": "2"}
        level = path_levels.get(path_match.group(1)) if path_match else league_level(label)
        if not level:
            continue
        # Ana il URL'si ile kanonik lig URL'si aynı ID'yi gösteriyorsa ilk sayfayı yeniden indirme.
        if id_from_url(url) and id_from_url(url) == id_from_url(page_url):
            url = page_url
        found[url] = League(city, label, level, url)

    heading = soup.select_one("#contents h1")
    if heading:
        label = clean(heading.get_text(" ", strip=True)).split(" - ")[0]
        level = league_level(label)
        if level and page_url not in found:
            found[page_url] = League(city, label, level, page_url)
    return list(found.values())


def discover_archived_leagues(city: str, soup: BeautifulSoup, season: str) -> list[League]:
    """Geçmiş sezonlar arşivindeki belirli bir optgroup'tan hedef ligleri döndürür."""
    found: dict[str, League] = {}
    for group in soup.select("select#sezon_arsivi optgroup"):
        if clean(group.get("label", "")) != season:
            continue
        # Kaynak HTML optgroup kapanışlarını yazmıyor; recursive=False sonraki
        # sezonların iç içe görünerek bu sezona karışmasını engeller.
        for option in group.find_all("option", value=True, recursive=False):
            url = urljoin(BASE_URL, option["value"])
            path = urlparse(url).path
            match = re.search(r"/askf/[^/]+/(super-amator|1-amator|2-amator)/puandurumu-\d+\.html$", path)
            if not match:
                continue
            level = {"super-amator": "super", "1-amator": "1", "2-amator": "2"}[match.group(1)]
            label = clean(option.get_text(" ", strip=True))
            found[url] = League(city, label, level, url)
    return list(found.values())


def discover_all_archived_leagues(city: str, soup: BeautifulSoup) -> list[League]:
    """İl sayfasında listelenen bütün arşiv sezonlarındaki hedef ligleri döndürür."""
    seasons: list[str] = []
    for group in soup.select("select#sezon_arsivi optgroup"):
        season = clean(group.get("label", ""))
        if re.fullmatch(r"20\d{2}/\d{2}", season) and season not in seasons:
            seasons.append(season)
    found: dict[str, League] = {}
    for season in seasons:
        for league in discover_archived_leagues(city, soup, season):
            found[league.url] = league
    return list(found.values())


def discover_weeks(page_url: str, soup: BeautifulSoup) -> list[tuple[int, str]]:
    weeks: dict[int, str] = {}
    for anchor in soup.select('#contents a[href*="puandurumu-"]'):
        url = urljoin(BASE_URL, anchor.get("href", ""))
        match = WEEK_RE.search(urlparse(url).path)
        if match:
            weeks[int(match.group(1))] = url
    current = soup.select_one("#contents .btn.btn-primary")
    if current and clean(current.get_text()).isdigit():
        weeks[int(clean(current.get_text()))] = page_url
    if not weeks:
        weeks[0] = page_url
    return sorted(weeks.items())


def anchor_data(cell: Tag) -> tuple[str, str]:
    anchor = cell.find("a", href=True)
    return clean(cell.get_text(" ", strip=True)), urljoin(BASE_URL, anchor["href"]) if anchor else ""


def recognized_detail_url(cell: Tag) -> str:
    for anchor in cell.find_all("a", href=True):
        url = urljoin(BASE_URL, anchor["href"])
        path = ascii_key(urlparse(url).path)
        if "/karsilasmalar/" in path:
            continue
        if re.search(r"/(mac|match)(-|/|lar/).*", path) or "detay" in path:
            return url
    return ""


def find_match_tables(soup: BeautifulSoup) -> list[Tag]:
    """Normal fikstürü veya ID'siz final/play-off/kupa maç tablolarını bulur."""
    program = soup.select_one("table#program")
    if program:
        return [program]
    found: list[Tag] = []
    for table in soup.select("#contents table.tablo"):
        headers = ascii_key(" ".join(
            cell.get_text(" ", strip=True) for cell in table.select("td.baslik, th.baslik")
        ))
        required = ("tarih", "saat", "stadyum", "misafir", "sonuc")
        if all(label in headers for label in required) and ("ev sahibi" in headers or "evsahibi" in headers):
            found.append(table)
    return found


def parse_matches(
    soup: BeautifulSoup, league: League, season: str, week: int, league_url: str, week_url: str
) -> list[dict[str, str]]:
    tables = find_match_tables(soup)
    if not tables:
        return []
    output: list[dict[str, str]] = []
    seen_keys: set[str] = set()
    for table in tables:
        for row in table.find_all("tr"):
            cells = row.find_all("td", recursive=False)
            if len(cells) < 8 or "baslik" in (cells[0].get("class") or []):
                continue
            date = clean(cells[0].get_text(" ", strip=True))
            match_time = clean(cells[1].get_text(" ", strip=True))
            stadium, stadium_url = anchor_data(cells[2])
            home, home_url = anchor_data(cells[4])
            score = clean(cells[5].get_text(" ", strip=True)).replace("–", "-")
            away, away_url = anchor_data(cells[6])
            if not home or not away:
                continue
            score_pairs = re.findall(r"(\d+)\s*-\s*(\d+)", score)
            home_score = score_pairs[0][0] if score_pairs else ""
            away_score = score_pairs[0][1] if score_pairs else ""
            notes: list[str] = []
            if "*" in score:
                notes.append("hükmen/özel işaret")
            if re.search(r"\(u\)", score, re.IGNORECASE):
                notes.append("uzatma")
            penalty = re.search(r"(\d+)\s*-\s*(\d+)\s*\(p\)", score, re.IGNORECASE)
            if penalty:
                notes.append(f"penaltı {penalty.group(1)}-{penalty.group(2)}")
            score_note = "; ".join(notes)
            score_anchor = cells[5].find("a", href=True)
            head_to_head = ""
            if score_anchor:
                candidate = urljoin(BASE_URL, score_anchor["href"])
                if "/karsilasmalar/" in urlparse(candidate).path:
                    head_to_head = candidate
            detail_url = recognized_detail_url(cells[5])
            status = "played" if score_pairs else ("scheduled" if "-" in score else "unknown")
            raw_key = "|".join([league.city, league.label, season, str(week), date, match_time, home, away])
            if raw_key in seen_keys:
                continue
            seen_keys.add(raw_key)
            output.append({
                "match_id": hashlib.sha1(raw_key.encode("utf-8")).hexdigest()[:16],
                "city": league.city,
                "league": league.label,
                "level": league.level,
                "season": season,
                "week": str(week or ""),
                "date": date,
                "time": match_time,
                "stadium": stadium,
                "stadium_url": stadium_url,
                "home_team": home,
                "home_team_id": id_from_url(home_url),
                "away_team": away,
                "away_team_id": id_from_url(away_url),
                "score": score,
                "home_score": home_score,
                "away_score": away_score,
                "score_note": score_note,
                "status": status,
                "league_url": league_url,
                "week_url": week_url,
                "head_to_head_url": head_to_head,
                "detail_url": detail_url,
                "detail_status": "pending" if detail_url else "not_published",
            })
    return output


def parse_detail(soup: BeautifulSoup, match: dict[str, str]) -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    """Yalnız açıkça etiketlenmiş kadro/gol tablolarını tutucu biçimde ayrıştırır."""
    lineups: list[dict[str, str]] = []
    goals: list[dict[str, str]] = []
    for table in soup.find_all("table"):
        context = clean(" ".join(
            node.get_text(" ", strip=True)
            for node in [table.find_previous(["h1", "h2", "h3", "h4", "caption"]), table.find("tr")]
            if node
        ))
        key = ascii_key(context)
        rows = table.find_all("tr")[1:]
        if any(word in key for word in ("kadro", "ilk 11", "yedek")):
            for row in rows:
                values = [clean(c.get_text(" ", strip=True)) for c in row.find_all(["td", "th"])]
                if not values or not any(values):
                    continue
                lineups.append({
                    "match_id": match["match_id"], "city": match["city"], "league": match["league"],
                    "season": match["season"], "team": values[0] if len(values) > 1 else "",
                    "role": "substitute" if "yedek" in key else "starter", "player": values[-1],
                    "detail_url": match["detail_url"],
                })
        elif "gol" in key:
            for row in rows:
                values = [clean(c.get_text(" ", strip=True)) for c in row.find_all(["td", "th"])]
                if not values or not any(values):
                    continue
                minute = next((v for v in values if re.fullmatch(r"\d{1,3}\s*['’]?", v)), "")
                goals.append({
                    "match_id": match["match_id"], "city": match["city"], "league": match["league"],
                    "season": match["season"], "team": values[0] if len(values) > 2 else "",
                    "player": values[-1], "minute": minute, "detail_url": match["detail_url"],
                })
    return lineups, goals


class IncrementalCsv:
    """Her satırı anında ekler ve mevcut dosyadan yinelenen kayıtları tanır."""

    def __init__(self, path: Path, fields: list[str], key_fields: list[str]):
        self.path = path
        self.fields = fields
        self.key_fields = key_fields
        self.keys: set[tuple[str, ...]] = set()
        if path.exists() and path.stat().st_size:
            with path.open(newline="", encoding="utf-8-sig") as handle:
                for row in csv.DictReader(handle):
                    self.keys.add(self._key(row))
        else:
            with path.open("w", newline="", encoding="utf-8-sig") as handle:
                writer = csv.DictWriter(handle, fieldnames=fields)
                writer.writeheader()
                handle.flush()

    def _key(self, row: dict[str, str]) -> tuple[str, ...]:
        return tuple(row.get(field, "") for field in self.key_fields)

    def contains(self, row: dict[str, str]) -> bool:
        return self._key(row) in self.keys

    def add(self, row: dict[str, str]) -> bool:
        key = self._key(row)
        if key in self.keys:
            return False
        # Her satırda aç/kapat: süreç zorla kapatılsa bile yazılmış sonuçlar diskte kalır.
        with self.path.open("a", newline="", encoding="utf-8") as handle:
            writer = csv.DictWriter(handle, fieldnames=self.fields, extrasaction="ignore")
            writer.writerow(row)
            handle.flush()
        self.keys.add(key)
        return True


class TaskQueue:
    """Kesintilerden etkilenmeyen kalıcı şehir/lig/hafta görev kuyruğu."""

    def __init__(self, path: Path, config: dict[str, object]):
        self.db = sqlite3.connect(path)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.executescript("""
            CREATE TABLE IF NOT EXISTS meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS tasks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                kind TEXT NOT NULL,
                url TEXT NOT NULL,
                payload TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                priority INTEGER NOT NULL DEFAULT 100,
                attempts INTEGER NOT NULL DEFAULT 0,
                last_error TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL,
                UNIQUE(kind, url)
            );
            CREATE INDEX IF NOT EXISTS tasks_status_priority
                ON tasks(status, priority, kind, id);
        """)
        encoded = json.dumps(config, ensure_ascii=False, sort_keys=True)
        existing = self.get_meta("config")
        if existing and existing != encoded:
            raise ValueError(
                "Bu çıktı klasörü farklı parametrelerle oluşturulmuş. "
                "Aynı --season, --levels ve --cities değerlerini kullanın."
            )
        if not existing:
            self.set_meta("config", encoded)
        # Önceki çalışmada başarısız olanlar bu çalışmanın en yüksek önceliğidir.
        self.db.execute("UPDATE tasks SET status='pending', priority=0 WHERE status='failed'")
        self.db.commit()

    @staticmethod
    def now() -> str:
        return datetime.now(timezone.utc).isoformat(timespec="seconds")

    def get_meta(self, key: str) -> str:
        row = self.db.execute("SELECT value FROM meta WHERE key=?", (key,)).fetchone()
        return row["value"] if row else ""

    def set_meta(self, key: str, value: str) -> None:
        self.db.execute(
            "INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (key, value),
        )
        self.db.commit()

    def add(
        self, kind: str, url: str, payload: dict[str, object],
        status: str = "pending", commit: bool = True,
    ) -> None:
        encoded = json.dumps(payload, ensure_ascii=False, sort_keys=True)
        if status == "done":
            self.db.execute(
                """INSERT INTO tasks(kind,url,payload,status,updated_at)
                   VALUES(?,?,?,'done',?)
                   ON CONFLICT(kind,url) DO UPDATE SET status='done', payload=excluded.payload,
                       last_error='', updated_at=excluded.updated_at""",
                (kind, url, encoded, self.now()),
            )
        else:
            self.db.execute(
                """INSERT OR IGNORE INTO tasks(kind,url,payload,status,updated_at)
                   VALUES(?,?,?,'pending',?)""",
                (kind, url, encoded, self.now()),
            )
        if commit:
            self.db.commit()

    def next(self) -> sqlite3.Row | None:
        return self.db.execute(
            """SELECT * FROM tasks WHERE status='pending'
               ORDER BY priority ASC,
                 CASE kind WHEN 'week' THEN 0 WHEN 'league' THEN 1 ELSE 2 END,
                 id ASC LIMIT 1"""
        ).fetchone()

    def done(self, task_id: int) -> None:
        self.db.execute(
            "UPDATE tasks SET status='done', last_error='', updated_at=? WHERE id=?",
            (self.now(), task_id),
        )
        self.db.commit()

    def fail(self, task_id: int, error: str) -> None:
        self.db.execute(
            """UPDATE tasks SET status='failed', attempts=attempts+1, last_error=?,
               updated_at=? WHERE id=?""",
            (error[:1000], self.now(), task_id),
        )
        self.db.commit()

    def count(self, status: str | None = None) -> int:
        if status:
            row = self.db.execute("SELECT COUNT(*) AS n FROM tasks WHERE status=?", (status,)).fetchone()
        else:
            row = self.db.execute("SELECT COUNT(*) AS n FROM tasks").fetchone()
        return int(row["n"])

    def close(self) -> None:
        self.db.close()


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="AmatorFutbol.org yerel amatör lig scraper")
    parser.add_argument("--season", type=normalize_season, default="auto", help="2026-27, auto veya tüm sezonlar için all")
    parser.add_argument("--output", type=Path, default=Path("output"), help="CSV/log klasörü")
    parser.add_argument("--delay", type=float, default=2.0, help="İstekler arası asgari saniye (min. 0.5)")
    parser.add_argument("--timeout", type=float, default=25.0, help="HTTP zaman aşımı")
    parser.add_argument("--cities", help="Test/sınırlama için virgülle ASCII il adları: antalya,istanbul,sanliurfa")
    parser.add_argument("--levels", default="super,1,2", help="Lig seviyeleri: super,1,2")
    parser.add_argument("--max-weeks", type=int, default=0, help="Test için lig başına en çok N hafta; 0=tümü")
    parser.add_argument("--user-agent", default="AmatorFutbolPersonalResearch/1.0", help="HTTP User-Agent")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    args.output.mkdir(parents=True, exist_ok=True)
    logger = logging.getLogger("amatorfutbol")
    logger.setLevel(logging.INFO)
    logger.handlers.clear()
    formatter = logging.Formatter("%(asctime)s | %(levelname)s | %(message)s")
    file_handler = logging.FileHandler(args.output / "errors.log", encoding="utf-8", mode="a")
    file_handler.setLevel(logging.WARNING)
    file_handler.setFormatter(formatter)
    logger.addHandler(file_handler)
    console = logging.StreamHandler()
    console.setFormatter(logging.Formatter("%(levelname)s: %(message)s"))
    logger.addHandler(console)

    levels = {part.strip() for part in args.levels.split(",") if part.strip()}
    invalid = levels - {"super", "1", "2"}
    if invalid:
        logger.error("Geçersiz --levels: %s", ", ".join(sorted(invalid)))
        return 2
    selected_cities = {ascii_key(part.strip()) for part in (args.cities or "").split(",") if part.strip()}
    fetcher = Fetcher(args.delay, args.timeout, args.user_agent, logger)

    league_sink = IncrementalCsv(args.output / "leagues.csv", LEAGUE_FIELDS, ["league_url"])
    match_sink = IncrementalCsv(args.output / "matches.csv", MATCH_FIELDS, ["match_id"])
    lineup_sink = IncrementalCsv(
        args.output / "lineups.csv", LINEUP_FIELDS, ["match_id", "team", "role", "player"]
    )
    goal_sink = IncrementalCsv(
        args.output / "goals.csv", GOAL_FIELDS, ["match_id", "team", "player", "minute"]
    )
    progress_sink = IncrementalCsv(args.output / "progress.csv", PROGRESS_FIELDS, ["week_url"])

    lock_handle = (args.output / ".scraper.lock").open("w")
    try:
        fcntl.flock(lock_handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        logger.error("Bu çıktı klasörü için başka bir scraper zaten çalışıyor. İkinci süreç başlatılmadı.")
        return 3

    config = {
        "season": args.season,
        "levels": sorted(levels),
        "cities": sorted(selected_cities),
        "max_weeks": args.max_weeks,
    }
    try:
        queue = TaskQueue(args.output / "state.sqlite3", config)
    except ValueError as exc:
        logger.error("%s", exc)
        return 2

    def existing_rows(path: Path) -> list[dict[str, str]]:
        if not path.exists() or not path.stat().st_size:
            return []
        with path.open(newline="", encoding="utf-8-sig") as handle:
            return list(csv.DictReader(handle))

    # Eski CSV tabanlı sürümden kalıcı kuyruğa tek seferlik geçiş.
    if queue.get_meta("csv_migrated") != "1":
        for row in existing_rows(args.output / "progress.csv"):
            if row.get("week_url"):
                queue.add("week", row["week_url"], row, status="done", commit=False)
        old_leagues = existing_rows(args.output / "leagues.csv")
        last_old_city = old_leagues[-1].get("city", "") if old_leagues else ""
        completed_old_cities = sorted({
            row.get("city", "") for row in old_leagues
            if row.get("city", "") and row.get("city", "") != last_old_city
        })
        for index, row in enumerate(old_leagues):
            if row.get("league_url"):
                queue.add("league", row["league_url"], {
                    "city": row.get("city", ""), "label": row.get("league", ""),
                    "level": row.get("level", ""), "url": row["league_url"],
                }, status="done" if index < len(old_leagues) - 1 else "pending", commit=False)
        queue.db.commit()
        queue.set_meta("legacy_completed_cities", json.dumps(completed_old_cities, ensure_ascii=False))
        queue.set_meta("csv_migrated", "1")

    if queue.get_meta("cities_seeded") != "1":
        logger.info("İl görevleri ilk kez oluşturuluyor...")
        home = fetcher.get(BASE_URL)
        if home is None:
            queue.close()
            return 1
        cities = discover_cities(home)
        if selected_cities:
            cities = [
                row for row in cities
                if ascii_key(row[0]) in selected_cities or ascii_key(row[1]) in selected_cities
            ]
        completed_old_cities = set(json.loads(queue.get_meta("legacy_completed_cities") or "[]"))
        for slug, city_name, city_url in cities:
            queue.add(
                "city", city_url, {"slug": slug, "name": city_name, "url": city_url},
                status="done" if city_name in completed_old_cities else "pending", commit=False,
            )
        queue.db.commit()
        queue.set_meta("cities_seeded", "1")
        logger.info("%d il kalıcı kuyruğa eklendi.", len(cities))
    else:
        logger.info(
            "Mevcut kalıcı kuyruk açıldı: %d bekleyen, %d önceki hata.",
            queue.count("pending"), queue.count("failed"),
        )

    new_matches = 0
    new_lineups = 0
    new_goals = 0
    try:
        while True:
            task = queue.next()
            if task is None:
                break
            payload = json.loads(task["payload"])
            retry_note = "ÖNCELİKLİ HATA TEKRARI | " if task["priority"] == 0 else ""

            if task["kind"] == "city":
                logger.info("%sİl keşfi: %s", retry_note, payload["name"])
                page = fetcher.get(task["url"])
                if page is None:
                    queue.fail(task["id"], "İl sayfası indirilemedi")
                    continue
                current_season = season_from_page(page)
                if args.season == "all":
                    current = discover_leagues(payload["name"], task["url"], page)
                    archived = discover_all_archived_leagues(payload["name"], page)
                    candidates = list({x.url: x for x in [*current, *archived]}.values())
                elif args.season == "auto" or args.season == current_season:
                    candidates = discover_leagues(payload["name"], task["url"], page)
                else:
                    candidates = discover_archived_leagues(payload["name"], page, args.season)
                for league in candidates:
                    if league.level in levels:
                        queue.add("league", league.url, {
                            "city": league.city, "label": league.label,
                            "level": league.level, "url": league.url,
                        })
                logger.info("  %d lig görevi bulundu.", len(candidates))
                queue.done(task["id"])
                continue

            if task["kind"] == "league":
                logger.info("%sLig: %s / %s", retry_note, payload["city"], payload["label"])
                page = fetcher.get(task["url"])
                if page is None:
                    queue.fail(task["id"], "Lig sayfası indirilemedi")
                    continue
                page_season = season_from_page(page)
                if args.season not in {"auto", "all"} and page_season != args.season:
                    logger.warning(
                        "Sezon uyuşmadı, lig atlandı | istenen=%s bulunan=%s | %s",
                        args.season, page_season or "?", task["url"],
                    )
                    queue.done(task["id"])
                    continue
                season = page_season or (args.season if args.season not in {"auto", "all"} else "")
                weeks = discover_weeks(task["url"], page)
                if args.max_weeks > 0:
                    weeks = weeks[:args.max_weeks]
                league_sink.add({
                    "city": payload["city"], "league": payload["label"], "level": payload["level"],
                    "season": season, "league_url": task["url"], "week_count": str(len(weeks)),
                })
                for week, week_url in weeks:
                    week_payload = {
                        "city": payload["city"], "label": payload["label"], "level": payload["level"],
                        "season": season, "week": week, "league_url": task["url"], "week_url": week_url,
                    }
                    status = "done" if progress_sink.contains({"week_url": week_url}) else "pending"
                    queue.add("week", week_url, week_payload, status=status)
                queue.done(task["id"])
                continue

            logger.info(
                "%sHafta: %s / %s / %s / %s",
                retry_note, payload["city"], payload["season"], payload["label"], payload["week"],
            )
            page = fetcher.get(task["url"])
            if page is None:
                queue.fail(task["id"], "Hafta sayfası indirilemedi")
                continue
            if not find_match_tables(page):
                logger.warning("Geçerli fikstür tablosu bulunamadı; tekrar kuyruğuna alındı | %s", task["url"])
                queue.fail(task["id"], "Geçerli maç tablosu bulunamadı")
                continue
            league = League(payload["city"], payload["label"], payload["level"], payload["league_url"])
            rows = parse_matches(
                page, league, payload["season"], int(payload["week"] or 0),
                payload["league_url"], payload["week_url"],
            )
            for match in rows:
                if match_sink.contains(match):
                    continue
                if match["detail_url"]:
                    detail_page = fetcher.get(match["detail_url"])
                    if detail_page:
                        detail_lineups, detail_goals = parse_detail(detail_page, match)
                        for row in detail_lineups:
                            new_lineups += int(lineup_sink.add(row))
                        for row in detail_goals:
                            new_goals += int(goal_sink.add(row))
                        match["detail_status"] = (
                            "parsed" if detail_lineups or detail_goals else "detail_has_no_structured_data"
                        )
                    else:
                        match["detail_status"] = "fetch_error"
                new_matches += int(match_sink.add(match))
            progress_sink.add({
                "city": payload["city"], "league": payload["label"], "season": payload["season"],
                "week": str(payload["week"] or ""), "league_url": payload["league_url"],
                "week_url": payload["week_url"], "completed_at": TaskQueue.now(),
            })
            queue.done(task["id"])
    except KeyboardInterrupt:
        logger.warning("Kullanıcı durdurdu. Mevcut görev beklemede kaldı; sonraki başlatmada devam edecek.")
        queue.close()
        return 130

    failed = queue.count("failed")
    logger.info(
        "Kuyruk bitti: %d yeni maç, toplam %d maç, %d hatalı görev. Hatalar sonraki başlatmada önce denenecek.",
        new_matches, len(match_sink.keys), failed,
    )
    queue.close()
    return 0 if not failed else 1


if __name__ == "__main__":
    raise SystemExit(main())

