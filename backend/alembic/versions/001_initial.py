from alembic import op

revision = "001"
down_revision = None
from sqlalchemy import *
from sqlalchemy.dialects.postgresql import JSONB
from pgvector.sqlalchemy import Vector
import os

metadata = MetaData()
dimension = int(os.getenv("DIMENSION", "384"))
users = Table(
    "users",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column("name", Text, nullable=False),
    Column("email", Text, nullable=False, unique=True),
    Column("password_hash", Text, nullable=False),
    Column(
        "updated_at",
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    ),
)
sessions = Table(
    "sessions",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column(
        "user_id",
        UUID(as_uuid=False),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column("access", Text, nullable=False, unique=True),
    Column("refresh", Text, nullable=False, unique=True),
    Column("csrf", Text, nullable=False),
    Column("expires", DateTime(timezone=True), nullable=False),
)
companies = Table(
    "companies",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column("company_name", Text, nullable=False),
    Column("ticker", Text, nullable=False, unique=True),
    Column("cik", Text, nullable=True),
    Column("industry", Text, nullable=True),
    Column("sector", Text, nullable=True),
    Column("country", Text, nullable=True),
    Column("exchange", Text, nullable=True),
    Column("website", Text, nullable=True),
)
documents = Table(
    "documents",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column(
        "user_id",
        UUID(as_uuid=False),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column(
        "company_id",
        UUID(as_uuid=False),
        ForeignKey("companies.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column("filename", Text, nullable=False),
    Column("original_filename", Text, nullable=False),
    Column("document_type", Text, nullable=False),
    Column("fiscal_year", Integer, nullable=False, index=True),
    Column("fiscal_period", Text, nullable=False),
    Column("publication_date", Date, nullable=True),
    Column("source_url", Text, nullable=True),
    Column("file_path", Text, nullable=True),
    Column("checksum", Text, nullable=True, index=True),
    Column("file_size", Integer, nullable=True),
    Column("page_count", Integer, nullable=True),
    Column("processing_status", Text, nullable=False, index=True),
    Column("visibility", Text, nullable=False),
    Column(
        "updated_at",
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    ),
)
document_pages = Table(
    "document_pages",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column(
        "document_id",
        UUID(as_uuid=False),
        ForeignKey("documents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column("page_number", Integer, nullable=True),
    Column("raw_text", Text, nullable=False),
    Column("cleaned_text", Text, nullable=False),
    Column("metadata", JSONB, nullable=False),
)
document_chunks = Table(
    "document_chunks",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column(
        "document_id",
        UUID(as_uuid=False),
        ForeignKey("documents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column(
        "parent_chunk_id",
        UUID(as_uuid=False),
        ForeignKey("document_chunks.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    ),
    Column("chunk_index", Integer, nullable=False),
    Column("content", Text, nullable=False),
    Column("token_count", Integer, nullable=False),
    Column("section_heading", Text, nullable=False),
    Column("page_start", Integer, nullable=True),
    Column("page_end", Integer, nullable=True),
    Column("chunk_type", Text, nullable=False),
    Column("chunking_strategy", Text, nullable=False),
    Column("metadata", JSONB, nullable=False),
    Column("terms", JSONB, nullable=False),
)
embeddings = Table(
    "embeddings",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column(
        "chunk_id",
        UUID(as_uuid=False),
        ForeignKey("document_chunks.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
    ),
    Column("embedding", Vector(dimension), nullable=False),
    Column("model_name", Text, nullable=False),
    Column("model_version", Text, nullable=False),
)
extracted_tables = Table(
    "extracted_tables",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column(
        "document_id",
        UUID(as_uuid=False),
        ForeignKey("documents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column("page_number", Integer, nullable=True),
    Column("table_title", Text, nullable=False),
    Column("headers", JSONB, nullable=False),
    Column("rows", JSONB, nullable=False),
    Column("currency", Text, nullable=True),
    Column("units", Text, nullable=True),
    Column("structured_data", JSONB, nullable=False),
    Column("source_coordinates", JSONB, nullable=False),
)
financial_metrics = Table(
    "financial_metrics",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column(
        "company_id",
        UUID(as_uuid=False),
        ForeignKey("companies.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column(
        "document_id",
        UUID(as_uuid=False),
        ForeignKey("documents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column("metric_name", Text, nullable=False),
    Column("metric_value", Numeric, nullable=False),
    Column("currency", Text, nullable=True),
    Column("unit", Text, nullable=False),
    Column("fiscal_year", Integer, nullable=False, index=True),
    Column("fiscal_period", Text, nullable=False),
    Column(
        "source_chunk_id",
        UUID(as_uuid=False),
        ForeignKey("document_chunks.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column(
        "source_table_id",
        UUID(as_uuid=False),
        ForeignKey("extracted_tables.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    ),
)
ingestion_jobs = Table(
    "ingestion_jobs",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column(
        "document_id",
        UUID(as_uuid=False),
        ForeignKey("documents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column("status", Text, nullable=False),
    Column("progress", Integer, nullable=False),
    Column("current_stage", Text, nullable=False),
    Column("error_message", Text, nullable=True),
    Column("started_at", DateTime(timezone=True), nullable=True),
    Column("completed_at", DateTime(timezone=True), nullable=True),
    Column("options", JSONB, nullable=False),
)
conversations = Table(
    "conversations",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column(
        "user_id",
        UUID(as_uuid=False),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column("title", Text, nullable=False),
    Column("selected_companies", JSONB, nullable=False),
    Column("selected_documents", JSONB, nullable=False),
    Column(
        "updated_at",
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    ),
)
messages = Table(
    "messages",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column(
        "conversation_id",
        UUID(as_uuid=False),
        ForeignKey("conversations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column("role", Text, nullable=False),
    Column("content", Text, nullable=False),
    Column("structured_response", JSONB, nullable=False),
    Column("feedback", Text, nullable=True),
)
citations = Table(
    "citations",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column(
        "message_id",
        UUID(as_uuid=False),
        ForeignKey("messages.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column(
        "document_id",
        UUID(as_uuid=False),
        ForeignKey("documents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column(
        "chunk_id",
        UUID(as_uuid=False),
        ForeignKey("document_chunks.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column("page_number", Integer, nullable=True),
    Column("source_text", Text, nullable=False),
    Column("section_heading", Text, nullable=False),
    Column("source_coordinates", JSONB, nullable=False),
)
retrieval_logs = Table(
    "retrieval_logs",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column(
        "message_id",
        UUID(as_uuid=False),
        ForeignKey("messages.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
    ),
    Column("original_query", Text, nullable=False),
    Column("processed_query", Text, nullable=False),
    Column("retrieval_strategy", Text, nullable=False),
    Column("retrieved_chunks", JSONB, nullable=False),
    Column("ranking_scores", JSONB, nullable=False),
    Column("selected_context", JSONB, nullable=False),
    Column("retrieval_latency", Numeric, nullable=False),
    Column("generation_latency", Numeric, nullable=False),
    Column("token_usage", JSONB, nullable=False),
)
evaluation_datasets = Table(
    "evaluation_datasets",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column(
        "user_id",
        UUID(as_uuid=False),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column("name", Text, nullable=False),
)
evaluation_questions = Table(
    "evaluation_questions",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column(
        "dataset_id",
        UUID(as_uuid=False),
        ForeignKey("evaluation_datasets.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column("question", Text, nullable=False),
    Column("expected_answer", Text, nullable=False),
    Column("expected_evidence", JSONB, nullable=False),
    Column("expected_document", Text, nullable=True),
    Column("company", Text, nullable=True),
    Column("fiscal_year", Integer, nullable=True, index=True),
    Column("category", Text, nullable=True),
)
evaluation_runs = Table(
    "evaluation_runs",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column(
        "user_id",
        UUID(as_uuid=False),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column(
        "dataset_id",
        UUID(as_uuid=False),
        ForeignKey("evaluation_datasets.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column("status", Text, nullable=False),
    Column("config", JSONB, nullable=False),
    Column("progress", Integer, nullable=False),
    Column("summary", JSONB, nullable=False),
)
evaluation_results = Table(
    "evaluation_results",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column(
        "run_id",
        UUID(as_uuid=False),
        ForeignKey("evaluation_runs.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column(
        "question_id",
        UUID(as_uuid=False),
        ForeignKey("evaluation_questions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column("result", JSONB, nullable=False),
)
saved_research = Table(
    "saved_research",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column(
        "user_id",
        UUID(as_uuid=False),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    ),
    Column(
        "message_id",
        UUID(as_uuid=False),
        ForeignKey("messages.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    ),
    Column(
        "citation_id",
        UUID(as_uuid=False),
        ForeignKey("citations.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    ),
    Column("collection", Text, nullable=False),
    Column("notes", Text, nullable=False),
)
user_settings = Table(
    "user_settings",
    metadata,
    Column(
        "id",
        UUID(as_uuid=False),
        primary_key=True,
        server_default=text("gen_random_uuid()"),
    ),
    Column(
        "created_at", DateTime(timezone=True), server_default=func.now(), nullable=False
    ),
    Column(
        "user_id",
        UUID(as_uuid=False),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
    ),
    Column("preferences", JSONB, nullable=False),
)
Index(
    "embedding_cosine",
    embeddings.c.embedding,
    postgresql_using="hnsw",
    postgresql_ops={"embedding": "vector_cosine_ops"},
)
Index("unique_file", documents.c.user_id, documents.c.checksum, unique=True)
Index("unique_import", documents.c.user_id, documents.c.source_url, unique=True)
Index(
    "doc_chunk_order",
    document_chunks.c.document_id,
    document_chunks.c.chunk_index,
    unique=True,
)
Index(
    "run_question",
    evaluation_results.c.run_id,
    evaluation_results.c.question_id,
    unique=True,
)


def upgrade():
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    metadata.create_all(op.get_bind())


def downgrade():
    metadata.drop_all(op.get_bind())
