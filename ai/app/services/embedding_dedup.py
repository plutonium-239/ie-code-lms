import re

from openai import AsyncOpenAI

from app.config import EMBEDDING_MODEL, EMBEDDING_SIMILARITY_THRESHOLD, settings
from app.logging import logger
from app.schemas.ai import GeneratedQuestion


def _normalize_text(text: str) -> str:
    text = text.lower().strip()
    text = re.sub(r"[^\w\s]", "", text)
    text = re.sub(r"\s+", " ", text)
    return text


def _difflib_filter(questions: list[GeneratedQuestion], threshold: float = 0.95) -> list[GeneratedQuestion]:
    import difflib

    kept: list[GeneratedQuestion] = []
    kept_norms: list[str] = []

    for q in questions:
        norm = _normalize_text(q.question)
        is_dup = False
        for existing_norm in kept_norms:
            ratio = difflib.SequenceMatcher(None, norm, existing_norm).ratio()
            if ratio > threshold:
                is_dup = True
                break
        if not is_dup:
            kept.append(q)
            kept_norms.append(norm)

    removed = len(questions) - len(kept)
    logger.debug(f"Difflib pre-filter — removed {removed} near-exact duplicates, {len(kept)} remaining")
    return kept


async def _get_embeddings(texts: list[str]) -> list[list[float]]:
    client = AsyncOpenAI(api_key=settings.openai_api_key)
    response = await client.embeddings.create(
        model=EMBEDDING_MODEL,
        input=texts,
    )
    return [item.embedding for item in response.data]


def _cosine_similarity(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    norm_a = sum(x * x for x in a) ** 0.5
    norm_b = sum(x * x for x in b) ** 0.5
    if norm_a == 0 or norm_b == 0:
        return 0.0
    return dot / (norm_a * norm_b)


class _UnionFind:
    def __init__(self, n: int):
        self.parent = list(range(n))
        self.rank = [0] * n

    def find(self, x: int) -> int:
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, x: int, y: int) -> None:
        px, py = self.find(x), self.find(y)
        if px == py:
            return
        if self.rank[px] < self.rank[py]:
            px, py = py, px
        self.parent[py] = px
        if self.rank[px] == self.rank[py]:
            self.rank[px] += 1


def _cluster_questions(
    questions: list[GeneratedQuestion],
    embeddings: list[list[float]],
    threshold: float,
) -> list[list[int]]:
    n = len(questions)
    uf = _UnionFind(n)

    for i in range(n):
        for j in range(i + 1, n):
            sim = _cosine_similarity(embeddings[i], embeddings[j])
            if sim > threshold:
                uf.union(i, j)

    clusters: dict[int, list[int]] = {}
    for i in range(n):
        root = uf.find(i)
        clusters.setdefault(root, []).append(i)

    return list(clusters.values())


def _pick_best(cluster_members: list[GeneratedQuestion]) -> GeneratedQuestion:
    best = cluster_members[0]
    best_score = (
        len(best.content_reference),
        len(best.correct_answer_note),
        len(best.tags),
    )
    for q in cluster_members[1:]:
        score = (
            len(q.content_reference),
            len(q.correct_answer_note),
            len(q.tags),
        )
        if score > best_score:
            best = q
            best_score = score
    return best


def _merge_cluster(members: list[GeneratedQuestion]) -> GeneratedQuestion:
    best = _pick_best(members)
    merged_refs = set()
    merged_tags = set()
    for m in members:
        merged_refs.update(m.content_reference)
        merged_tags.update(m.tags)
    best.content_reference = list(merged_refs)
    best.tags = list(merged_tags)
    return best


async def deduplicate_questions(
    questions: list[GeneratedQuestion],
    threshold: float = EMBEDDING_SIMILARITY_THRESHOLD,
) -> list[GeneratedQuestion]:
    if len(questions) <= 1:
        return questions

    pre_filtered = _difflib_filter(questions)

    if len(pre_filtered) <= 1:
        return pre_filtered

    texts = [_normalize_text(q.question) for q in pre_filtered]
    logger.debug(f"Requesting embeddings for {len(texts)} question texts")
    embeddings = await _get_embeddings(texts)
    logger.debug(f"Received {len(embeddings)} embeddings")

    clusters = _cluster_questions(pre_filtered, embeddings, threshold)
    logger.debug(f"Embedding clustering — {len(clusters)} clusters from {len(pre_filtered)} questions")

    result = [_merge_cluster([pre_filtered[i] for i in cluster]) for cluster in clusters]
    logger.debug(f"Dedup complete — {len(result)} unique questions from {len(questions)} input")
    return result
