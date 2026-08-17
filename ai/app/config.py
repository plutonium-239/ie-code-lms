from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    openai_api_key: str = ""
    sarvam_api_key: str = ""
    s3_bucket_name: str = ""
    database_url: str = ""
    # Empty = Sentry disabled (local dev, or an environment without it set up).
    sentry_dsn: str = ""
    sentry_environment: str = "development"
    # Fraction of requests traced, 0-1. Traces are billed per span, so this stays
    # well below 1 in production.
    sentry_traces_sample_rate: float = 0.1

    model_config = {"env_file": ".env", "extra": "ignore"}


settings = Settings()


# Model identifiers
TERRA_MODEL = "gpt-5.6-terra"  # question generation + image description
LUNA_MODEL = "gpt-5.6-luna"  # auto-tagging + hard-context compression

# Per-model input token limits — the hard cap on how much content we send in a
# single call to each model. Content over the limit is chunked (easy/medium,
# auto-tagging) or recursively compressed (hard questions). Both models expose a
# ~1.05M-token context window; these limits sit well under it for accuracy.
TERRA_INPUT_LIMIT = 500_000
LUNA_INPUT_LIMIT = 100_000

# Response reserves (max_completion_tokens per call)
TERRA_RESPONSE_RESERVE = 30_000
LUNA_RESPONSE_RESERVE = 4_000

# --- Hard-question context compression ---
# If the combined hard-question context is under TERRA_INPUT_LIMIT it is fed to
# terra directly; otherwise luna compresses LUNA_INPUT_LIMIT-sized chunks down to
# COMPRESSION_SUMMARY_TOKENS each, repeatedly, until it fits.
COMPRESSION_SUMMARY_TOKENS = 50_000
COMPRESSION_OVERLAP = 0.25
COMPRESSION_MAX_ROUNDS = 3

CHUNK_OVERLAP_FRACTION = 0.25

EMBEDDING_SIMILARITY_THRESHOLD = 0.85
EMBEDDING_MODEL = "text-embedding-3-small"
