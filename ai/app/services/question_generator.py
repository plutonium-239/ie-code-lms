import asyncio
import math

from openai import AsyncOpenAI

from app.config import (
    COMPRESSION_MAX_ROUNDS,
    COMPRESSION_OVERLAP,
    COMPRESSION_SUMMARY_TOKENS,
    LUNA_INPUT_LIMIT,
    LUNA_MODEL,
    TERRA_INPUT_LIMIT,
    TERRA_MODEL,
    TERRA_RESPONSE_RESERVE,
    settings,
)
from app.logging import logger
from app.prompts.question_generator import (
    compression_system_message,
    compression_user_message,
    hard_question_generation_user_prompt,
    question_generation_system_message,
    question_generation_user_prompt_single,
)
from app.schemas.ai import GeneratedQuestion, GeneratedQuestionsResult
from app.services.chunker import count_tokens, create_chunks, should_chunk, truncate_to_tokens
from app.services.db import get_pool
from app.services.embedding_dedup import deduplicate_questions
from app.services.extractor import extract_and_persist, extract_content, read_text_object

MAX_QUESTIONS_PER_LLM_CALL = 10
INFLATION_FACTOR = 1.4


async def _fetch_content_by_tags(process_id: str, tag_names: list[str]) -> list[dict]:
    """Fetch published content items in a process that have any of the given tags."""
    pool = await get_pool()
    rows = await pool.fetch(
        """
        SELECT c.id, c.title, c.s3_key, c.type, c.extracted_text_s3_key, c.description
        FROM contents c
        WHERE c.process_id = $1 AND c.status = 'Published'
          AND EXISTS (
            SELECT 1 FROM content_tags ct
            JOIN tags t ON ct.tag_id = t.id
            WHERE ct.content_id = c.id AND t.name = ANY($2)
          )
        """,
        process_id,
        tag_names,
    )
    return [dict(row) for row in rows]


async def _fetch_content_by_ids(content_ids: list[str]) -> list[dict]:
    """Fetch content items by their UUIDs."""
    pool = await get_pool()
    rows = await pool.fetch(
        """
        SELECT id, title, s3_key, type, extracted_text_s3_key, description
        FROM contents WHERE id = ANY($1::uuid[])
        """,
        content_ids,
    )
    return [dict(row) for row in rows]


async def _fetch_process_tag_names(process_id: str) -> list[str]:
    """Fetch all tag names for a process."""
    pool = await get_pool()
    rows = await pool.fetch(
        "SELECT name FROM tags WHERE process_id = $1",
        process_id,
    )
    return [row["name"] for row in rows]


async def _extract_content_texts(content_items: list[dict]) -> list[dict]:
    """Resolve text for each content item, preferring persisted extracted text.

    Reads the previously-extracted text from S3 via `extracted_text_s3_key` (fast, no
    re-extraction). Falls back to live extraction only when a content item has no
    persisted text yet or the S3 read fails. After live extraction, the text is
    persisted to S3 and the key is written back to the DB.
    """
    logger.debug(f"Resolving text for {len(content_items)} content items")
    content_texts: list[dict] = []
    for item in content_items:
        s3_key = item.get("s3_key")
        content_type = item.get("type")
        title = item.get("title", "Untitled")
        content_id = str(item["id"])
        extracted_text_key = item.get("extracted_text_s3_key")

        extracted_text: str | None = None

        # 1. Prefer persisted extracted text.
        if extracted_text_key:
            try:
                extracted_text = read_text_object(extracted_text_key)
                logger.debug(
                    f"Using persisted text — id={content_id}, key={extracted_text_key}, "
                    f"length={len(extracted_text or '')}"
                )
            except Exception as e:
                logger.error(
                    f"Failed to read persisted text — id={content_id}, key={extracted_text_key}: {e}; "
                    "falling back to live extraction"
                )
                extracted_text = None

        # 2. Fall back to live extraction when there's no persisted text.
        if not extracted_text:
            if not s3_key or not content_type or content_type == "Embedded Link":
                logger.debug(
                    f"Skipping content item — id={content_id}, s3_key={s3_key}, content_type={content_type}"
                )
                continue
            try:
                logger.debug(f"Live-extracting text for content — id={content_id}, title={title}, type={content_type}")
                extracted_text = await extract_and_persist(content_id, content_type, s3_key)
            except Exception as e:
                logger.error(f"Failed to extract content — id={content_id}: {e}")
                continue

        if extracted_text:
            content_texts.append(
                {
                    "id": content_id,
                    "title": title,
                    "text": extracted_text,
                }
            )
            logger.debug(f"Text resolved for content — id={content_id}, length={len(extracted_text)}")
        else:
            logger.error(f"No text resolved for content — id={content_id}")

    logger.debug(f"Content text resolution complete — {len(content_texts)}/{len(content_items)} items")
    return content_texts


async def _call_llm_for_easy_medium(
    content_id: str,
    content_title: str,
    content_text: str,
    all_tag_names: list[str],
    num_easy: int,
    num_medium: int,
) -> list[GeneratedQuestion]:
    """Generate easy/medium questions for a single content item's text."""
    total = num_easy + num_medium
    if total == 0:
        return []

    logger.debug(
        f"Calling LLM for easy/medium — content_id={content_id}, easy={num_easy}, medium={num_medium}, total={total}"
    )
    prompt = question_generation_user_prompt_single(
        content_id, content_title, content_text, all_tag_names, num_easy, num_medium
    )
    if not prompt:
        return []

    client = AsyncOpenAI(api_key=settings.openai_api_key)
    response = await client.beta.chat.completions.parse(
        model=TERRA_MODEL,
        max_completion_tokens=TERRA_RESPONSE_RESERVE,
        messages=[
            {"role": "system", "content": question_generation_system_message()},
            {"role": "user", "content": prompt},
        ],
        response_format=GeneratedQuestionsResult,
    )

    parsed = response.choices[0].message.parsed
    if parsed is None:
        refusal = response.choices[0].message.refusal
        logger.error(f"Question generation: OpenAI returned no structured output — refusal={refusal}")
        return []

    logger.success(f"LLM call generated {len(parsed.questions)} easy/medium questions for content_id={content_id}")
    return parsed.questions


async def _generate_easy_medium_per_item(
    content_texts: list[dict],
    all_tag_names: list[str],
    inflated_num_easy: int,
    inflated_num_medium: int,
) -> list[GeneratedQuestion]:
    """Per-item map-reduce for easy/medium questions with sliding-window fallback."""
    n_items = len(content_texts)
    if n_items == 0:
        return []

    if inflated_num_easy + inflated_num_medium == 0:
        return []

    per_item_easy = max(1, math.ceil(inflated_num_easy / n_items))
    per_item_medium = max(1, math.ceil(inflated_num_medium / n_items))

    logger.debug(
        f"Easy/medium per-item allocation — {n_items} items, "
        f"per_item_easy={per_item_easy}, per_item_medium={per_item_medium}"
    )

    tasks: list[asyncio.Task] = []

    for ct in content_texts:
        if should_chunk(ct["text"], TERRA_INPUT_LIMIT, TERRA_MODEL):
            chunks = create_chunks(ct["text"], TERRA_INPUT_LIMIT, 0.25, TERRA_MODEL)
            logger.debug(f"Content {ct['id']} chunked into {len(chunks)} pieces for easy/medium generation")
            for chunk in chunks:
                tasks.append(
                    asyncio.create_task(
                        _call_llm_for_easy_medium(
                            ct["id"], ct["title"], chunk, all_tag_names, per_item_easy, per_item_medium
                        )
                    )
                )
        else:
            tasks.append(
                asyncio.create_task(
                    _call_llm_for_easy_medium(
                        ct["id"], ct["title"], ct["text"], all_tag_names, per_item_easy, per_item_medium
                    )
                )
            )

    logger.debug(f"Launching {len(tasks)} concurrent easy/medium LLM calls")
    results = await asyncio.gather(*tasks)

    all_questions: list[GeneratedQuestion] = []
    for batch in results:
        all_questions.extend(batch)
    logger.debug(f"Collected {len(all_questions)} total easy/medium questions before dedup")
    return all_questions


async def _compress_chunk(client: AsyncOpenAI, chunk: str) -> str:
    """Compress a single chunk to ~COMPRESSION_SUMMARY_TOKENS via luna, preserving facts verbatim.

    Uses plain-text `.create()` (not `.parse()`): a truncated summary is still usable, so
    hitting the token cap degrades gracefully instead of raising. On any API error we fall
    back to the raw chunk so the compression loop keeps making progress.
    """
    try:
        response = await client.chat.completions.create(
            model=LUNA_MODEL,
            max_completion_tokens=COMPRESSION_SUMMARY_TOKENS,
            messages=[
                {"role": "system", "content": compression_system_message()},
                {"role": "user", "content": compression_user_message(chunk, COMPRESSION_SUMMARY_TOKENS)},
            ],
        )
        summary = response.choices[0].message.content or ""
        return summary if summary.strip() else chunk
    except Exception as e:
        logger.error(f"Chunk compression failed — falling back to raw chunk: {e}")
        return chunk


def _build_combined_context(content_texts: list[dict]) -> str:
    parts: list[str] = []
    for ct in content_texts:
        parts.append(f"\n---\nContent ID: {ct['id']}\nTitle: {ct['title']}\n{ct['text']}")
    return "\n".join(parts)


async def _compress_to_budget(client: AsyncOpenAI, context: str) -> str:
    """Recursively compress `context` until it fits TERRA_INPUT_LIMIT (or the round cap is hit)."""
    tokens = count_tokens(context, TERRA_MODEL)
    rounds = 0
    while tokens >= TERRA_INPUT_LIMIT and rounds < COMPRESSION_MAX_ROUNDS:
        chunks = create_chunks(context, LUNA_INPUT_LIMIT, COMPRESSION_OVERLAP, TERRA_MODEL)
        logger.debug(
            f"Compression round {rounds + 1}: {tokens} tokens -> {len(chunks)} chunks "
            f"(target <= {COMPRESSION_SUMMARY_TOKENS} tokens each)"
        )
        summaries = await asyncio.gather(*[_compress_chunk(client, c) for c in chunks])
        context = "\n\n".join(s for s in summaries if s.strip())
        tokens = count_tokens(context, TERRA_MODEL)
        rounds += 1
        logger.debug(f"Compression round {rounds} complete — new size={tokens} tokens")

    if tokens >= TERRA_INPUT_LIMIT:
        logger.warning(
            f"Context still {tokens} tokens after {rounds} compression rounds "
            f"(cap={COMPRESSION_MAX_ROUNDS}). Hard-truncating to {TERRA_INPUT_LIMIT} tokens."
        )
        context = truncate_to_tokens(context, TERRA_INPUT_LIMIT, TERRA_MODEL)

    return context


async def _generate_hard_questions(
    content_texts: list[dict],
    all_tag_names: list[str],
    inflated_num_hard: int,
) -> list[GeneratedQuestion]:
    """Compress all content to fit a single terra call, then generate hard questions."""
    if inflated_num_hard == 0:
        return []

    client = AsyncOpenAI(api_key=settings.openai_api_key)

    context = _build_combined_context(content_texts)
    total_tokens = count_tokens(context, TERRA_MODEL)
    logger.debug(f"Hard-question context assembled — {total_tokens} tokens, limit={TERRA_INPUT_LIMIT}")

    if total_tokens >= TERRA_INPUT_LIMIT:
        context = await _compress_to_budget(client, context)
    else:
        logger.debug("Context under budget — skipping compression")

    if not context.strip():
        logger.error("No context available for hard question generation")
        return []

    logger.debug(f"Generating {inflated_num_hard} hard questions from context")
    prompt = hard_question_generation_user_prompt(context, all_tag_names, inflated_num_hard)

    response = await client.beta.chat.completions.parse(
        model=TERRA_MODEL,
        max_completion_tokens=TERRA_RESPONSE_RESERVE,
        messages=[
            {"role": "system", "content": question_generation_system_message()},
            {"role": "user", "content": prompt},
        ],
        response_format=GeneratedQuestionsResult,
    )

    parsed = response.choices[0].message.parsed
    if parsed is None:
        refusal = response.choices[0].message.refusal
        logger.error(f"Hard question generation: OpenAI returned no structured output — refusal={refusal}")
        return []

    logger.success(f"Generated {len(parsed.questions)} hard questions")
    return parsed.questions


def _validate_questions(
    questions: list[GeneratedQuestion],
    valid_content_ids: set[str],
    tag_name_set: set[str],
) -> list[GeneratedQuestion]:
    logger.debug(
        f"Validating {len(questions)} questions against {len(valid_content_ids)} content IDs and {len(tag_name_set)} tags"
    )
    valid = []
    for q in questions:
        q.content_reference = [r for r in q.content_reference if r in valid_content_ids]
        q.tags = [t for t in q.tags if t in tag_name_set]
        valid.append(q)
    logger.debug(f"Validation complete — {len(valid)}/{len(questions)} questions valid")
    return valid


def _trim_to_counts(
    questions: list[GeneratedQuestion],
    num_easy: int,
    num_medium: int,
    num_hard: int,
) -> list[GeneratedQuestion]:
    """Trim deduplicated questions to the originally requested counts per difficulty."""
    by_difficulty: dict[str, list[GeneratedQuestion]] = {"easy": [], "medium": [], "hard": []}
    for q in questions:
        if q.difficulty in by_difficulty:
            by_difficulty[q.difficulty].append(q)

    trimmed = by_difficulty["easy"][:num_easy] + by_difficulty["medium"][:num_medium] + by_difficulty["hard"][:num_hard]
    logger.debug(
        f"Trim complete — easy={len(by_difficulty['easy'][:num_easy])}, "
        f"medium={len(by_difficulty['medium'][:num_medium])}, "
        f"hard={len(by_difficulty['hard'][:num_hard])}"
    )
    return trimmed


async def generate_questions(
    process_id: str,
    num_easy: int,
    num_medium: int,
    num_hard: int,
    tags: list[str] | None = None,
    content_ids: list[str] | None = None,
) -> list[GeneratedQuestion]:
    logger.debug(
        f"Starting question generation — process_id={process_id}, "
        f"easy={num_easy}, medium={num_medium}, hard={num_hard}, "
        f"tags={tags}, content_ids={content_ids}"
    )

    # 1. Resolve content items from DB
    content_items: list[dict] = []
    if tags:
        logger.debug(f"Querying Postgres for content by tags — process_id={process_id}, tags={tags}")
        content_items = await _fetch_content_by_tags(process_id, tags)
    if content_ids:
        logger.debug(f"Querying Postgres for content by IDs — content_ids={content_ids}")
        content_items += await _fetch_content_by_ids(content_ids)
    if not tags and not content_ids:
        logger.error("No tags or content_ids provided")
        return []

    if not content_items:
        logger.error(f"No content items found in Postgres for process_id={process_id}")
        return []
    logger.debug(f"Found {len(content_items)} content items in Postgres")

    # 2. Extract text from content files
    logger.debug("Starting text extraction from content files")
    content_texts = await _extract_content_texts(content_items)
    if not content_texts:
        logger.error(f"No text could be extracted from any content items for process_id={process_id}")
        return []
    logger.debug(f"Successfully extracted text from {len(content_texts)} content items")

    # 3. Get all tags for the process
    logger.debug(f"Fetching all tags for process_id={process_id}")
    all_tag_names = await _fetch_process_tag_names(process_id)
    logger.debug(f"Found {len(all_tag_names)} tags for process_id={process_id}")

    # 4. Inflate counts by 40% to buffer for cross-item deduplication loss
    inflated_num_easy = math.ceil(num_easy * INFLATION_FACTOR)
    inflated_num_medium = math.ceil(num_medium * INFLATION_FACTOR)
    inflated_num_hard = math.ceil(num_hard * INFLATION_FACTOR)
    logger.debug(
        f"Inflated question counts by {int(INFLATION_FACTOR * 100)}% — "
        f"easy={num_easy}->{inflated_num_easy}, medium={num_medium}->{inflated_num_medium}, hard={num_hard}->{inflated_num_hard}"
    )

    # 5. Generate easy/medium (per-item map-reduce) and hard (outline) concurrently
    logger.debug("Launching easy/medium and hard generation concurrently")
    easy_medium_task = asyncio.create_task(
        _generate_easy_medium_per_item(content_texts, all_tag_names, inflated_num_easy, inflated_num_medium)
    )
    hard_task = asyncio.create_task(_generate_hard_questions(content_texts, all_tag_names, inflated_num_hard))

    easy_medium_questions, hard_questions = await asyncio.gather(easy_medium_task, hard_task)

    all_questions: list[GeneratedQuestion] = easy_medium_questions + hard_questions
    logger.debug(f"Collected {len(all_questions)} total questions before dedup")

    # 6. Validate output against known IDs and tags
    valid_content_ids = {str(item["id"]) for item in content_items}
    validated_questions = _validate_questions(all_questions, valid_content_ids, set(all_tag_names))

    # 7. Embedding-based deduplication
    deduped_questions = await deduplicate_questions(validated_questions)
    logger.debug(f"Deduplication complete — {len(deduped_questions)} unique questions")

    # 8. Trim to originally requested counts
    final_questions = _trim_to_counts(deduped_questions, num_easy, num_medium, num_hard)
    logger.success(
        f"Question generation complete for process_id={process_id} — "
        f"generated {len(final_questions)} questions (requested {num_easy + num_medium + num_hard})"
    )
    return final_questions
