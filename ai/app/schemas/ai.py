from pydantic import BaseModel


class QuestionOption(BaseModel):
    option: str
    is_correct: bool


class GeneratedQuestion(BaseModel):
    question_type: str
    question: str
    options: list[QuestionOption]
    difficulty: str
    tags: list[str]
    content_reference: list[str]
    correct_answer_note: str


class GeneratedQuestionsResult(BaseModel):
    questions: list[GeneratedQuestion]


class AutoTagResult(BaseModel):
    existing: list[str]
    suggested: list[str]
