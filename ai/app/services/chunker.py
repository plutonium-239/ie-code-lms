import re

import tiktoken

from app.logging import logger

_encoders: dict[str, tiktoken.Encoding] = {}


def _get_encoder(model: str) -> tiktoken.Encoding:
    if model not in _encoders:
        try:
            _encoders[model] = tiktoken.encoding_for_model(model)
        except Exception:
            _encoders[model] = tiktoken.get_encoding("cl100k_base")
    return _encoders[model]


def count_tokens(text: str, model: str = "gpt-5.6-terra") -> int:
    return len(_get_encoder(model).encode(text))


def should_chunk(text: str, budget: int, model: str = "gpt-5.6-terra") -> bool:
    return count_tokens(text, model) > budget


def truncate_to_tokens(text: str, budget: int, model: str = "gpt-5.6-terra") -> str:
    encoder = _get_encoder(model)
    tokens = encoder.encode(text)
    if len(tokens) <= budget:
        return text
    return encoder.decode(tokens[:budget])


_STRUCTURAL_MARKERS = [
    r"\nSlide \d+:\n",
    r"\nSheet: .+\n",
    r"\n\n+",
]


def _split_into_units(text: str) -> list[str]:
    for marker in _STRUCTURAL_MARKERS:
        parts = re.split(f"({marker})", text)
        if len(parts) > 1:
            units: list[str] = []
            for i in range(0, len(parts), 2):
                chunk = parts[i]
                if i + 1 < len(parts):
                    chunk += parts[i + 1]
                stripped = chunk.strip()
                if stripped:
                    units.append(stripped)
            return units
    return _split_into_sentences(text)


_SENTENCE_PATTERN = re.compile(r"(?<=[.!?])\s+")


def _split_into_sentences(text: str) -> list[str]:
    sentences = _SENTENCE_PATTERN.split(text.strip())
    return [s.strip() for s in sentences if s.strip()]


def _hard_split_tokens(text: str, budget: int, model: str) -> list[str]:
    encoder = _get_encoder(model)
    tokens = encoder.encode(text)
    chunks: list[str] = []
    for i in range(0, len(tokens), budget):
        chunk_tokens = tokens[i : i + budget]
        chunks.append(encoder.decode(chunk_tokens))
    return chunks


def _split_unit_if_too_large(unit: str, budget: int, model: str) -> list[str]:
    if count_tokens(unit, model) <= budget:
        return [unit]
    sentences = _split_into_sentences(unit)
    if len(sentences) > 1:
        result: list[str] = []
        for s in sentences:
            result.extend(_split_unit_if_too_large(s, budget, model))
        return result
    return _hard_split_tokens(unit, budget, model)


def create_chunks(text: str, budget: int, overlap: float = 0.25, model: str = "gpt-5.6-terra") -> list[str]:
    if not text or not text.strip():
        return []

    if not should_chunk(text, budget, model):
        return [text]

    units = _split_into_units(text)
    split_units: list[str] = []
    for unit in units:
        split_units.extend(_split_unit_if_too_large(unit, budget, model))

    chunks: list[str] = []
    current_units: list[str] = []
    current_tokens = 0

    for unit in split_units:
        unit_tokens = count_tokens(unit, model)
        if current_tokens + unit_tokens > budget and current_units:
            chunks.append("\n\n".join(current_units))

            overlap_tokens = int(budget * overlap)
            overlap_units: list[str] = []
            overlap_count = 0
            for u in reversed(current_units):
                ut = count_tokens(u, model)
                if overlap_count + ut > overlap_tokens:
                    break
                overlap_units.insert(0, u)
                overlap_count += ut

            current_units = overlap_units
            current_tokens = overlap_count

        current_units.append(unit)
        current_tokens += unit_tokens

    if current_units:
        chunks.append("\n\n".join(current_units))

    logger.debug(
        f"Created {len(chunks)} chunks — budget={budget}, overlap={overlap}, "
        f"model={model}, source_tokens={count_tokens(text, model)}"
    )
    return chunks
