from fastapi import HTTPException
from openai import OpenAI

from app.config import LUNA_INPUT_LIMIT, LUNA_MODEL, LUNA_RESPONSE_RESERVE, settings
from app.logging import logger
from app.prompts.autotagging import (
    autotag_system_message,
    autotag_user_message,
    chunk_summary_system_message,
    chunk_summary_user_message,
)
from app.schemas.ai import AutoTagResult
from app.services.chunker import count_tokens, create_chunks, should_chunk
from app.services.db import get_pool
from app.services.extractor import extract_and_persist


def _get_client() -> OpenAI:
    logger.debug("Initializing OpenAI client for auto-tagging")
    return OpenAI(api_key=settings.openai_api_key)


def _summarise_chunk(client: OpenAI, chunk: str) -> str:
    logger.debug(f"Summarising chunk for auto-tagging — chunk_tokens={count_tokens(chunk, LUNA_MODEL)}")
    response = client.chat.completions.create(
        model=LUNA_MODEL,
        max_completion_tokens=2000,
        messages=[
            {"role": "system", "content": chunk_summary_system_message()},
            {"role": "user", "content": chunk_summary_user_message(chunk)},
        ],
    )
    result = response.choices[0].message.content or ""
    logger.debug(f"Chunk summary produced — length={len(result)} characters")
    return result


def _build_aggregate_summary(extracted_text: str) -> str:
    client = _get_client()
    chunks = create_chunks(extracted_text, LUNA_INPUT_LIMIT, 0.25, LUNA_MODEL)
    logger.debug(f"Auto-tagging: chunking extracted text into {len(chunks)} chunks for summarisation")

    summaries: list[str] = []
    for i, chunk in enumerate(chunks):
        logger.debug(f"Summarising chunk {i + 1}/{len(chunks)}")
        summary = _summarise_chunk(client, chunk)
        if summary.strip():
            summaries.append(summary.strip())

    aggregate = "\n\n".join(summaries)

    if should_chunk(aggregate, LUNA_INPUT_LIMIT, LUNA_MODEL):
        logger.debug("Auto-tagging: aggregate summary still over budget, recursing")
        aggregate = _build_aggregate_summary(aggregate)

    logger.debug(f"Auto-tagging: aggregate summary built — length={len(aggregate)} characters")
    return aggregate


async def auto_tag_content(
    content_id: str,
    title: str,
    available_tags: list[str],
    description: str | None = None,
    category: str | None = None,
    content_url: str | None = None,
    extracted_text: str | None = None,
    s3_key: str | None = None,
    content_type: str | None = None,
) -> None:
    """
    Given content metadata and available tag names, asks OpenAI to pick
    relevant existing tags and suggest new ones. Returns up to 10 tags total.
    """
    total_limit = 10

    logger.debug(
        f"Building content summary for auto-tagging — title={title}, available_tags_count={len(available_tags)}"
    )

    if not extracted_text and s3_key and content_type:
        try:
            logger.debug(f"Extracting text from S3 for auto-tagging — content_id={content_id}, s3_key={s3_key}")
            extracted_text = await extract_and_persist(content_id, content_type, s3_key)
        except Exception as e:
            logger.error(f"Text extraction failed for auto-tagging — content_id={content_id}: {e}; falling back to metadata-only")

    parts = [f"Title: {title}"]
    if description:
        parts.append(f"Description: {description}")
    if category:
        parts.append(f"Category: {category}")
    if content_url:
        parts.append(f"URL: {content_url}")
    if extracted_text:
        if should_chunk(extracted_text, LUNA_INPUT_LIMIT, LUNA_MODEL):
            logger.debug("Auto-tagging: extracted text exceeds mini context budget, building aggregate summary")
            aggregate = _build_aggregate_summary(extracted_text)
            parts.append(f"Content Summary:\n{aggregate}")
        else:
            parts.append(f"Extracted Content:\n{extracted_text}")

    content_summary = "\n".join(parts)
    logger.debug(f"Content summary built — length={len(content_summary)} characters")

    client = _get_client()

    logger.debug(f"Sending auto-tag request to OpenAI (model={LUNA_MODEL}) for title={title}")
    response = client.beta.chat.completions.parse(
        model=LUNA_MODEL,
        max_completion_tokens=LUNA_RESPONSE_RESERVE,
        messages=[
            {"role": "system", "content": autotag_system_message(total_limit)},
            {"role": "user", "content": autotag_user_message(content_summary, available_tags)},
        ],
        response_format=AutoTagResult,
    )
    logger.debug("Received response from OpenAI for auto-tagging")

    parsed = response.choices[0].message.parsed
    if parsed is None:
        refusal = response.choices[0].message.refusal
        logger.error(f"Auto-tagging: OpenAI returned no structured output — refusal={refusal}")
        raise HTTPException(status_code=500, detail="OpenAI returned no structured output for auto-tagging")
    logger.debug("Successfully parsed OpenAI auto-tag response")

    lower_available = {t.lower(): t for t in available_tags}

    existing: list[str] = [lower_available[t.lower()] for t in parsed.existing if t.lower() in lower_available]

    suggested: list[str] = [t.strip() for t in parsed.suggested if t.lower() not in lower_available and t.strip()]

    # Cap at total_limit
    capped_existing = existing[:total_limit]
    remaining = total_limit - len(capped_existing)
    capped_suggested = suggested[:remaining]

    logger.success(
        f"Auto-tagging completed for title={title} — existing={len(capped_existing)}, suggested={len(capped_suggested)}"
    )

    def normalize_tag(t):
        return t.lower().replace("-", "").replace(",", "")

    all_tag_names = set(normalize_tag(t) for t in capped_existing + capped_suggested)

    # Write to Postgres: insert generated_content_tags (Pending) + update contents.tagging_status
    pool = await get_pool()
    async with pool.acquire() as conn:
        async with conn.transaction():
            if all_tag_names:
                await conn.execute(
                    """
                    INSERT INTO generated_content_tags (content_id, tag_name, status)
                    SELECT $1, unnest($2::text[]), 'Pending'
                    ON CONFLICT (content_id, tag_name) DO NOTHING
                    """,
                    content_id,
                    list(all_tag_names),
                )
            logger.debug(f"Inserted {len(all_tag_names)} generated_content_tags for content_id={content_id}")

            await conn.execute(
                "UPDATE contents SET tagging_status = 'Waiting for Approval' WHERE id = $1",
                content_id,
            )
            logger.debug(f"Updated contents.tagging_status for content_id={content_id}")

    return
