from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, model_validator

from app.schemas.ai import GeneratedQuestionsResult
from app.services.autotagging import auto_tag_content
from app.services.question_generator import generate_questions

from ..logging import logger

router = APIRouter(tags=["AI"])


class AutoTagRequest(BaseModel):
    id: str
    title: str
    content_type: str  # "Video", "Presentation", "PDF", "Document", "Spreadsheet", "Image", "Embedded Link"
    s3_key: str
    available_tags: list[str]
    description: str | None = None
    category: str | None = None
    content_url: str | None = None
    extracted_text: str | None = None


class GenerateQuestionsRequest(BaseModel):
    process_id: str
    tags: list[str] | None = None
    content_ids: list[str] | None = None
    num_easy: int = 0
    num_medium: int = 0
    num_hard: int = 0

    @model_validator(mode="after")
    def validate_input(self):
        if not self.tags and not self.content_ids:
            raise ValueError("Either tags or content_ids must be provided")
        if self.num_easy + self.num_medium + self.num_hard == 0:
            raise ValueError("Total number of questions must be greater than 0")
        return self


@router.post("/generate-questions", response_model=GeneratedQuestionsResult)
async def generate_questions_endpoint(req: GenerateQuestionsRequest):
    """Generate questions from content based on tags or content IDs."""
    logger.debug(
        f"Question generation request received — process_id={req.process_id}, "
        f"num_easy={req.num_easy}, num_medium={req.num_medium}, num_hard={req.num_hard}, "
        f"tags={req.tags}, content_ids={req.content_ids}"
    )
    try:
        logger.debug(f"Calling generate_questions service for process_id={req.process_id}")
        questions = await generate_questions(
            process_id=req.process_id,
            num_easy=req.num_easy,
            num_medium=req.num_medium,
            num_hard=req.num_hard,
            tags=req.tags,
            content_ids=req.content_ids,
        )
        logger.success(
            f"Question generation completed for process_id={req.process_id} — {len(questions)} questions generated"
        )
        return GeneratedQuestionsResult(questions=questions)
    except Exception as e:
        logger.opt(exception=e).critical(f"Question generation failed for process_id={req.process_id}")
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/auto-tag")
async def auto_tag(req: AutoTagRequest) -> None:
    """Auto-tag the content using its already-extracted text.

    If `extracted_text` is provided, it is used directly. Otherwise the service
    extracts text from S3, persists it, and uses it for tagging. If extraction
    yields no text, tagging falls back to metadata (title/description/category) only.
    """
    logger.debug(f"Auto-tag request received — title={req.title}, available_tags_count={len(req.available_tags)}")
    try:
        logger.debug(f"Calling auto_tag_content service for title={req.title}")
        result = await auto_tag_content(
            content_id=req.id,
            title=req.title,
            available_tags=req.available_tags,
            description=req.description,
            category=req.category,
            content_url=req.content_url,
            extracted_text=req.extracted_text,
            s3_key=req.s3_key,
            content_type=req.content_type,
        )
        logger.success(f"Auto-tagging completed for title={req.title}")
        return result
    except Exception as e:
        logger.opt(exception=e).critical(f"Auto-tagging failed for title={req.title}")
        raise HTTPException(status_code=500, detail=str(e))
