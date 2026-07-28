import json


def question_generation_system_message() -> str:
    return """You are a professional question generator for a Learning Management System. Generate high-quality training and assessment questions based on provided content. Return only valid JSON."""


def question_generation_user_prompt_single(
    content_id: str,
    content_title: str,
    content_text: str,
    all_tag_names: list[str],
    num_easy: int,
    num_medium: int,
) -> str:
    total = num_easy + num_medium
    if total == 0:
        return ""

    return f"""Generate exactly {total} questions from the training content below:
- {num_easy} easy questions (basic recall and understanding)
- {num_medium} medium questions (application and analysis)

Content ID: {content_id}
Title: {content_title}
Text:
{content_text}

Available process tags: {json.dumps(all_tag_names)}

Rules:
- Generate objective (multiple choice with 4 options) questions. Each question may have 1 or more correct answers (single-correct or multi-correct)
- Each question MUST list the Content ID "{content_id}" in content_reference
- Tags must come from the available process tags list. Include all relevant tags even if they were not specifically requested by the trainer
- For objective questions: provide exactly 4 options, each with an is_correct flag (true or false). At least 1 option must be correct
- Include a correct_answer_note for each question: a brief, minimal explanation of why the correct answer(s) is correct and why the wrong answer(s) is wrong
Return a JSON object:
{{
  "questions": [
    {{
      "question_type": "objective",
      "question": "the question text",
      "options": [{{"option": "option text", "is_correct": true or false}}, ...],
      "difficulty": "easy" | "medium",
      "tags": ["tag1", "tag2"],
      "content_reference": ["{content_id}"],
      "correct_answer_note": "brief explanation of why the correct answer(s) is correct and the wrong answer(s) is wrong"
    }}
  ]
}}

Return valid JSON only."""


def hard_question_generation_user_prompt(
    context_text: str,
    all_tag_names: list[str],
    num_hard: int,
) -> str:
    return f"""Generate exactly {num_hard} hard questions from the content and key facts below:
- {num_hard} hard questions (evaluation and synthesis, may span multiple content items)

Content:
{context_text}

Available process tags: {json.dumps(all_tag_names)}

Rules:
- Generate objective (multiple choice with 4 options) questions. Each question may have 1 or more correct answers (single-correct or multi-correct)
- Each question MUST list which Content ID(s) it is based on in content_reference
- If a question draws from multiple content items, list ALL relevant Content IDs
- Tags must come from the available process tags list. Include all relevant tags even if they were not specifically requested by the trainer
- For objective questions: provide exactly 4 options, each with an is_correct flag (true or false). At least 1 option must be correct
- Use the key facts verbatim for factual accuracy in questions and options
- Include a correct_answer_note for each question: a brief, minimal explanation of why the correct answer(s) is correct and why the wrong answer(s) is wrong
Return a JSON object:
{{
  "questions": [
    {{
      "question_type": "objective",
      "question": "the question text",
      "options": [{{"option": "option text", "is_correct": true or false}}, ...],
      "difficulty": "hard",
      "tags": ["tag1", "tag2"],
      "content_reference": ["content_id_1", "content_id_2"],
      "correct_answer_note": "brief explanation of why the correct answer(s) is correct and the wrong answer(s) is wrong"
    }}
  ]
}}

Return valid JSON only."""


def compression_system_message() -> str:
    return """You are a content compressor for a Learning Management System. Compress training content while preserving every fact needed to write assessment questions. Return plain text only."""


def compression_user_message(chunk: str, max_summary_tokens: int) -> str:
    return f"""Compress the training content below to at most {max_summary_tokens} tokens.

Rules:
- Preserve every definition, number, rule, step, named concept, and formula VERBATIM. Do NOT paraphrase these.
- List these key facts as verbatim bullet points.
- After the bullets, add a 1-2 sentence summary of the section's purpose.
- Keep any content headings or identifiers you encounter so facts stay attributable.
- Do not add commentary, preamble, or invented information.

Content:
{chunk}

Return plain text only."""
