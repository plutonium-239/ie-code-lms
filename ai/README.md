# LMS AI Service

AI microservice for the LMS — content extraction, auto-tagging, and question generation. Deployed as a Python FastAPI app on AWS Lambda (container image). Connects directly to the same PostgreSQL database as the backend.

## Stack

- **Runtime**: Python 3.12, FastAPI, Mangum (Lambda adapter)
- **Package manager**: uv (deps defined in `pyproject.toml`)
- **DB**: PostgreSQL via asyncpg (same database as the Bun backend)
- **LLM**: OpenAI (gpt-5.6-terra for question gen + image description, gpt-5.6-luna for auto-tagging + compression, text-embedding-3-small for dedup)
- **STT**: Sarvam AI (saaras:v3 WebSocket streaming for video transcription)
- **Storage**: S3 (content files + persisted extracted text)
- **Infra**: AWS Lambda (container image), ECR, Lambda Function URL

## Endpoints

All routes are mounted under `/api/v1`.

### `POST /api/v1/auto-tag`

Auto-tag content using LLM. Extracts text from S3 (if not provided), asks OpenAI to pick relevant existing tags and suggest new ones, then writes `generated_content_tags` (Pending) + updates `contents.tagging_status` to `Waiting for Approval` in Postgres.

If `extracted_text` is provided, it is used directly. Otherwise the service extracts text from S3 via `s3_key` + `content_type`, persists it to S3 at `extracted-text/{content_id}.txt`, writes the key back to `contents.extracted_text_s3_key`, and uses it for tagging. If extraction yields no text, tagging falls back to metadata (title/description) only.

**Request:**
```json
{
  "id": "uuid",
  "title": "Content title",
  "content_type": "Video|Presentation|PDF|Document|Spreadsheet|Image|Embedded Link",
  "s3_key": "media/uploads/course-content/...",
  "available_tags": ["tag1", "tag2"],
  "description": "optional",
  "category": "optional",
  "content_url": "optional",
  "extracted_text": "optional — pre-extracted text to skip S3 extraction"
}
```

**Response:** `200 OK` (empty body)

### `POST /api/v1/generate-questions`

Generate questions from content. Reads `contents` + `tags` from Postgres, extracts text from S3 (using cached `extracted_text_s3_key` when available), returns structured JSON (no DB writes — the backend persists questions).

**Request:**
```json
{
  "process_id": "uuid",
  "tags": ["tag1"],
  "content_ids": ["uuid"],
  "num_easy": 5,
  "num_medium": 3,
  "num_hard": 2
}
```

Either `tags` or `content_ids` must be provided. Tag-based queries only return `Published` content; `content_ids` fetches by ID regardless of status.

**Response:**
```json
{
  "questions": [
    {
      "question_type": "objective",
      "question": "...",
      "options": [{"option": "...", "is_correct": true}],
      "difficulty": "easy",
      "tags": ["tag1"],
      "content_reference": ["uuid"],
      "correct_answer_note": "..."
    }
  ]
}
```

### `GET /health`

Returns `{"status": "ok"}`.

## Environment Variables

| Variable         | Required        | Description                                       |
|:-----------------|:----------------|:--------------------------------------------------|
| `OPENAI_API_KEY` | yes             | OpenAI API key for LLM calls                      |
| `SARVAM_API_KEY` | yes (for video) | Sarvam AI API key for speech-to-text              |
| `S3_BUCKET_NAME` | yes             | S3 bucket for content files + extracted text      |
| `DATABASE_URL`   | yes             | PostgreSQL connection string (same DB as backend) |

## DB Tables Touched

| Table                    | Operation                          | Where                             |
|:-------------------------|:-----------------------------------|:----------------------------------|
| `contents`               | SELECT (by process+tags or by IDs) | question generation               |
| `contents`               | SELECT (extracted_text_s3_key)     | text reuse check                  |
| `contents`               | UPDATE (extracted_text_s3_key)     | after extraction                  |
| `contents`               | UPDATE (tagging_status)            | auto-tagging                      |
| `tags`                   | SELECT (by process)                | question generation, auto-tagging |
| `content_tags`           | JOIN (content→tag)                 | question generation by tag filter |
| `generated_content_tags` | INSERT (Pending, bulk via unnest)  | auto-tagging                      |

## Local Development

```bash
# Install dependencies
uv sync

# Run the dev server (reads .env for OPENAI_API_KEY, etc.)
uv run uvicorn app.main:app --reload --port 9000

# Or via the monorepo script
bun run dev
```

The backend's `AI_SERVICE_URL` env var must point to this service including the `/api/v1` prefix (e.g. `http://localhost:9000/api/v1`).

## Deployment

The Dockerfile uses `uv pip install --target ${LAMBDA_TASK_ROOT}` to install dependencies from `pyproject.toml` directly into the Lambda task root — no `requirements.txt` or wheel building needed.

```bash
# Build and push to ECR
docker buildx build --platform linux/amd64 --provenance=false -t lms-ai:latest .
# tag, push to ECR, then:
aws lambda update-function-code --function-name lms-ai --image-uri <ecr-uri>:latest --publish
```

## Architecture Notes

- **Extraction caching**: Extracted text is persisted to S3 at `extracted-text/{content_id}.txt` and the key is written to `contents.extracted_text_s3_key`. Subsequent calls (auto-tagging or question generation) reuse the cached text instead of re-extracting.
- **Auto-tagging text extraction**: When `extracted_text` is not provided, auto-tagging calls `extract_and_persist` (the same extractor used by question generation) to extract text from S3 via `s3_key` + `content_type`. On extraction failure, falls back to metadata-only tagging.
- **Content type routing**: `PDF` → PyPDF2, `Document` → python-docx/.txt/.md, `Presentation` → python-pptx, `Spreadsheet` → openpyxl, `Image` → OpenAI vision (terra), `Video` → ffmpeg + Sarvam STT.
- **Question generation pipeline**: inflate counts ×1.4 → per-item easy/medium (map-reduce with chunking) + combined hard (recursive luna compression) → validate against known IDs/tags → embedding dedup (difflib pre-filter + cosine similarity + union-find) → trim to requested counts.
- **DB writes in auto-tagging**: Generated tags are inserted in a single bulk `INSERT ... SELECT unnest` statement within a transaction (`pool.acquire()` → `conn.transaction()`). The `contents.tagging_status` update runs in the same transaction.
