import json


def autotag_system_message(total_limit: int) -> str:
    return f"""You are a content tagger. Given content metadata and a list of available tags, return a JSON object with two arrays:
- "existing": tags picked from the provided list that are relevant
- "suggested": new tags you think should be created (not in the list)

Rules:
- Return exactly {total_limit} tags total (existing + suggested combined)
- Prefer existing tags over suggesting new ones
- Always fill remaining slots with suggested tags to reach {total_limit} total
- If no tags match at all, suggest {total_limit} new relevant tags
- Return valid JSON only"""


def autotag_user_message(content_summary: str, available_tags: list[str]) -> str:
    return f"""Content:
{content_summary}

Available tags:
{json.dumps(available_tags)}

Return the JSON object:"""


def chunk_summary_system_message() -> str:
    return """You are a content analyst. Summarise the given content chunk for the purpose of tagging. Extract the key topics, themes, and subject areas covered. Be concise but preserve all distinct topics and themes. Return a plain text summary, no JSON."""


def chunk_summary_user_message(chunk: str) -> str:
    return f"""Summarise the following content chunk. Focus on topics, themes, and subject areas that would be useful for tagging:

{chunk}"""
