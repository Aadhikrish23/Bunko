"""Generated insights (T-082-T-085, migrated to NVIDIA NIM in T-106/T-107):
gather the minimum data each feature needs for one user, then ask the model.
Nothing here is stored."""

from __future__ import annotations

from typing import Any

from . import prompts
from .db import connection
from .embeddings import Embedder
from .llm import TRANSLATION_READ_TIMEOUT, Llm, LlmFailed
from .search import search

ASK_EXCERPTS = 12
SUMMARY_ITEMS = 80
INSIGHT_NOTES = 30
RECOMMENDATION_BOOKS = 40


class NoData(Exception):
    """Nothing of the reader's to work from — answered without calling the model."""


def ask(user_id: str, question: str, llm: Llm, embedder: Embedder) -> dict[str, Any]:
    excerpts = search(user_id, question, ASK_EXCERPTS, embedder)
    if not excerpts:
        return {
            "answer": "You don't have any highlights, notes, or reviews indexed yet, so there's nothing of yours to answer from.",
            "citations": [],
            "coveredByNotes": False,
            "model": None,
        }
    result = llm.generate_json(
        system=prompts.ASK_SYSTEM, prompt=prompts.ask_prompt(question, excerpts), schema=prompts.ASK_SCHEMA
    )
    by_id = {e["sourceId"]: e for e in excerpts}
    # Only citations that point at excerpts actually sent count.
    citations = [
        {k: by_id[i][k] for k in ("sourceType", "sourceId", "workId", "title", "excerpt")}
        for i in dict.fromkeys(result.get("citedSourceIds", []))
        if i in by_id
    ]
    return {
        "answer": result["answer"],
        "citations": citations,
        "coveredByNotes": bool(result.get("coveredByNotes")),
        "model": llm.model,
    }


def summarize_work(user_id: str, work_id: str, llm: Llm) -> dict[str, Any]:
    with connection() as conn:
        work = conn.execute(
            """
            SELECT w.title, coalesce(array_agg(a.name) FILTER (WHERE a.name IS NOT NULL), '{}') AS authors
            FROM "Work" w
            JOIN "UserWork" uw ON uw."workId" = w.id AND uw."userId" = %(user_id)s
            LEFT JOIN "WorkAuthor" wa ON wa."workId" = w.id LEFT JOIN "Author" a ON a.id = wa."authorId"
            WHERE w.id = %(work_id)s GROUP BY w.id
            """,
            {"user_id": user_id, "work_id": work_id},
        ).fetchone()
        if work is None:
            raise NoData("This book isn't in your library.")
        params = {"user_id": user_id, "work_id": work_id, "limit": SUMMARY_ITEMS}
        items = [
            (row["kind"], row["text"])
            for row in conn.execute(
                """
                SELECT kind, text FROM (
                  SELECT lower(a.kind::text) AS kind, a.text || coalesce(' (my note: ' || a.note || ')', '') AS text,
                         a."createdAt" AS at
                  FROM "Annotation" a JOIN "Copy" c ON c.id = a."copyId" JOIN "Edition" e ON e.id = c."editionId"
                  WHERE a."userId" = %(user_id)s AND e."workId" = %(work_id)s
                  UNION ALL
                  SELECT 'note', n.body, n."createdAt" FROM "Note" n
                  WHERE n."userId" = %(user_id)s AND n."workId" = %(work_id)s
                  UNION ALL
                  SELECT 'reflection', s.reflection, s."startTime" FROM "ReadingSession" s
                  JOIN "ReadingJourney" j ON j.id = s."journeyId"
                  WHERE s."userId" = %(user_id)s AND j."workId" = %(work_id)s AND s.reflection IS NOT NULL
                ) items ORDER BY at LIMIT %(limit)s
                """,
                params,
            )
        ]
        review = conn.execute(
            'SELECT rating, body FROM "Review" WHERE "userId" = %(user_id)s AND "workId" = %(work_id)s', params
        ).fetchone()

    review_text = None
    if review and (review["body"] or review["rating"]):
        review_text = f"{review['rating']}/5. " if review["rating"] else ""
        review_text += review["body"] or ""
    if not items and not review_text:
        raise NoData("There's nothing to summarize yet — add highlights, notes, or a review first.")

    result = llm.generate_json(
        system=prompts.SUMMARY_SYSTEM,
        prompt=prompts.summary_prompt(work["title"], list(work["authors"]), items, review_text),
        schema=prompts.SUMMARY_SCHEMA,
    )
    return {"summary": result["summary"], "themes": result.get("themes", []), "model": llm.model}


LIBRARY_SQL = """
SELECT w.title, uw.status::text AS status, w.genres,
       coalesce(array_agg(DISTINCT a.name) FILTER (WHERE a.name IS NOT NULL), '{}') AS authors,
       coalesce(array_agg(DISTINCT s.name) FILTER (WHERE s.name IS NOT NULL), '{}') AS shelves,
       r.rating, r.body AS review, coalesce(r."isFavourite", false) AS favourite
FROM "UserWork" uw
JOIN "Work" w ON w.id = uw."workId"
LEFT JOIN "WorkAuthor" wa ON wa."workId" = w.id LEFT JOIN "Author" a ON a.id = wa."authorId"
LEFT JOIN "ShelfWork" sw ON sw."userWorkId" = uw.id LEFT JOIN "Shelf" s ON s.id = sw."shelfId"
LEFT JOIN "Review" r ON r."workId" = w.id AND r."userId" = uw."userId"
WHERE uw."userId" = %(user_id)s
GROUP BY w.id, uw.status, r.rating, r.body, r."isFavourite"
ORDER BY r.rating DESC NULLS LAST, w.title
"""


def _book_line(row: dict[str, Any]) -> str:
    parts = [row["title"]]
    if row["authors"]:
        parts.append("by " + ", ".join(row["authors"]))
    parts.append(f"[{row['status'].lower().replace('_', ' ')}]")
    if row["genres"]:
        parts.append("genres: " + ", ".join(row["genres"]))
    if row.get("shelves"):
        parts.append("shelves: " + ", ".join(row["shelves"]))
    if row["rating"]:
        parts.append(f"rated {row['rating']}/5")
    if row["favourite"]:
        parts.append("a favourite")
    if row["review"]:
        parts.append("review: " + prompts.truncate(row["review"], 300))
    return " — ".join(parts)


def insights(user_id: str, llm: Llm) -> dict[str, Any]:
    with connection() as conn:
        library = conn.execute(LIBRARY_SQL, {"user_id": user_id}).fetchall()
        sessions = conn.execute(
            """
            SELECT count(*) AS sessions, coalesce(sum("durationSeconds"), 0) / 60 AS minutes,
                   count(DISTINCT date_trunc('day', "startTime")) AS days
            FROM "ReadingSession" WHERE "userId" = %(user_id)s AND status = 'ENDED'
            """,
            {"user_id": user_id},
        ).fetchone()
        notes = conn.execute(
            """
            SELECT w.title, x.text FROM (
              SELECT n."workId" AS work_id, n.body AS text, n."createdAt" AS at FROM "Note" n WHERE n."userId" = %(user_id)s
              UNION ALL
              SELECT e."workId", coalesce(a.note, a.text), a."createdAt" FROM "Annotation" a
              JOIN "Copy" c ON c.id = a."copyId" JOIN "Edition" e ON e.id = c."editionId" WHERE a."userId" = %(user_id)s
            ) x JOIN "Work" w ON w.id = x.work_id ORDER BY x.at DESC LIMIT %(limit)s
            """,
            {"user_id": user_id, "limit": INSIGHT_NOTES},
        ).fetchall()

    if not library:
        raise NoData("Add some books first — there's nothing to find patterns in yet.")
    stats = [
        f"{sessions['sessions']} reading sessions, {int(sessions['minutes'])} minutes in total, on {sessions['days']} different days",
        f"{sum(1 for row in library if row['status'] == 'FINISHED')} books finished out of {len(library)} in the library",
    ]
    result = llm.generate_json(
        system=prompts.INSIGHTS_SYSTEM,
        prompt=prompts.insights_prompt(
            [_book_line(row) for row in library[:RECOMMENDATION_BOOKS]],
            stats,
            [(row["title"], row["text"]) for row in notes],
        ),
        schema=prompts.INSIGHTS_SCHEMA,
    )
    return {"insights": result.get("insights", []), "model": llm.model}


def recommendations(user_id: str, llm: Llm) -> dict[str, Any]:
    with connection() as conn:
        library = conn.execute(LIBRARY_SQL, {"user_id": user_id}).fetchall()
    read = [row for row in library if row["status"] in ("FINISHED", "READING") or row["rating"]]
    if not read:
        raise NoData("Finish or rate a few books first, so recommendations can be based on your own taste.")
    titles = [row["title"] for row in library]
    result = llm.generate_json(
        system=prompts.RECOMMENDATIONS_SYSTEM,
        prompt=prompts.recommendations_prompt([_book_line(row) for row in read[:RECOMMENDATION_BOOKS]], titles),
        schema=prompts.RECOMMENDATIONS_SCHEMA,
    )
    owned = {title.strip().lower() for title in titles}
    picks = [item for item in result.get("recommendations", []) if item["title"].strip().lower() not in owned]
    return {"recommendations": picks, "model": llm.model}


# Unicode blocks of the scripts a translation into these languages is written in. A translation
# with many letters from some other script, or mostly Latin letters, is the model losing the plot
# (stray Korean in a Tamil page, English left as it was), not a translation.
SCRIPT_RANGES: dict[str, tuple[tuple[int, int], ...]] = {
    "Tamil": ((0x0B80, 0x0BFF),),
    "Hindi": ((0x0900, 0x097F),),
    "Marathi": ((0x0900, 0x097F),),
    "Bengali": ((0x0980, 0x09FF),),
    "Telugu": ((0x0C00, 0x0C7F),),
    "Kannada": ((0x0C80, 0x0CFF),),
    "Malayalam": ((0x0D00, 0x0D7F),),
    "Arabic": ((0x0600, 0x06FF), (0x0750, 0x077F)),
    "Urdu": ((0x0600, 0x06FF), (0x0750, 0x077F)),
    "Hebrew": ((0x0590, 0x05FF),),
    "Russian": ((0x0400, 0x04FF),),
    "Ukrainian": ((0x0400, 0x04FF),),
    "Thai": ((0x0E00, 0x0E7F),),
    "Japanese": ((0x3040, 0x30FF), (0x4E00, 0x9FFF)),
    "Korean": ((0xAC00, 0xD7AF), (0x1100, 0x11FF)),
    "Chinese (Simplified)": ((0x4E00, 0x9FFF),),
    "Chinese (Traditional)": ((0x4E00, 0x9FFF),),
}
STRAY_SCRIPT_RATIO = 0.03
UNTRANSLATED_LATIN_RATIO = 0.35
GARBLE_CHECKED_FROM_CHARS = 150


def looks_garbled(result: str, target_language: str) -> bool:
    """A translation into a non-Latin-script language that isn't written in that script."""
    ranges = SCRIPT_RANGES.get(target_language)
    if not ranges:
        return False
    letters = [c for c in result if c.isalpha()]
    if len(letters) < 40:
        return False
    in_target = sum(1 for c in letters if any(lo <= ord(c) <= hi for lo, hi in ranges))
    latin = sum(1 for c in letters if c.isascii())
    stray = len(letters) - in_target - latin
    return stray / len(letters) > STRAY_SCRIPT_RATIO or latin / len(letters) > UNTRANSLATED_LATIN_RATIO


# Below this much of the source's length, a long passage's translation is a cut-off or a
# summary, not a translation (Tamil and other scripts run shorter than English, so the bar is low).
MIN_TRANSLATION_RATIO = 0.25
CHECKED_FROM_CHARS = 400


def chapter_summary(title: str, chapter_label: str, text: str, llm: Llm) -> dict[str, Any]:
    """A short summary of one chapter of a book the reader owns. Nothing is stored here."""
    summary = llm.generate_text(
        system=prompts.CHAPTER_SUMMARY_SYSTEM,
        prompt=prompts.chapter_summary_prompt(title, chapter_label, text),
        max_tokens=2_000,
        timeout=45.0,
    )
    return {"summary": prompts.unescape(summary).strip(), "model": llm.model}


def book_answer(title: str, read_through: str, question: str, excerpts: str, llm: Llm) -> dict[str, Any]:
    """A plot question answered from the chapters the reader has read. Nothing is stored here."""
    answer = llm.generate_text(
        system=prompts.BOOK_ANSWER_SYSTEM,
        prompt=prompts.book_answer_prompt(title, read_through, question, excerpts),
        max_tokens=1_000,
        timeout=45.0,
    )
    return {"answer": prompts.unescape(answer).strip(), "model": llm.model}


def translate(text: str, target_language: str, llm: Llm) -> dict[str, Any]:
    """One segment of a chapter, a page, or a selection the reader owns (T-089). Nothing is
    stored here; the Express API keeps the result for that reader only."""
    for _ in range(2):
        translated = llm.generate_text(
            system=prompts.TRANSLATE_SYSTEM,
            prompt=prompts.translate_prompt(text, target_language),
            # A paragraph is not given a chapter's patience: a model that has not answered in this long is
            # slow today, and the next one is tried sooner.
            timeout=min(TRANSLATION_READ_TIMEOUT, 15.0 + len(text) / 40.0),
            translation=True,
        )
        result = prompts.unescape(translated).strip()
        # The shared endpoint sometimes answers a long passage with a few lines; say so rather
        # than hand back a translation with most of the page missing.
        complete = len(text) < CHECKED_FROM_CHARS or len(result) >= MIN_TRANSLATION_RATIO * len(text)
        garbled = len(text) >= GARBLE_CHECKED_FROM_CHARS and looks_garbled(result, target_language)
        if complete and not garbled:
            return {"text": result, "model": llm.model}
        problem = "garbled" if garbled else "incomplete"
    raise LlmFailed(f"The translation came back {problem}")
