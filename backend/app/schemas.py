from datetime import date, datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict


class ProfileView(BaseModel):
    id: str
    name: str
    email: str


class CompanyView(BaseModel):
    id: str
    ticker: str
    company_name: str
    cik: str | None
    industry: str | None
    sector: str | None
    country: str | None
    exchange: str | None
    website: str | None
    reports: int | None = None


class DocumentView(BaseModel):
    id: str
    user_id: str
    company_id: str
    filename: str
    original_filename: str
    company_name: str | None = None
    ticker: str | None = None
    fiscal_year: int
    fiscal_period: str
    publication_date: date | None
    document_type: str
    visibility: Literal["public", "private"]
    page_count: int | None
    file_size: int | None
    processing_status: str
    source_url: str | None
    created_at: datetime
    updated_at: datetime


class Documents(BaseModel):
    items: list[DocumentView]
    total: int


class Job(BaseModel):
    id: str
    document_id: str
    status: str
    current_stage: str
    progress: int
    error_message: str | None
    started_at: datetime | None
    completed_at: datetime | None


class Source(BaseModel):
    id: str | None = None
    number: int
    document_id: str
    chunk_id: str
    document_title: str
    company: str
    page_number: int | None
    section_heading: str
    source_text: str
    source_url: str | None
    source_coordinates: dict
    similarity: float | None


class Metric(BaseModel):
    model_config = ConfigDict(extra="allow")
    company_name: str
    metric_name: str
    metric_value: str
    fiscal_year: int
    fiscal_period: str
    currency: str | None
    unit: str
    source_ids: list[int]


class Calculation(BaseModel):
    ticker: str
    fiscal_year: int
    fiscal_period: str
    currency: str
    document_type: str
    metric_name: str
    value: str
    unit: str
    formula: str
    inputs: list[dict]


class Chart(BaseModel):
    type: str
    title: str
    labels: list[str]
    series: list[str]
    units: str
    source_ids: list[int]


class ResearchResult(BaseModel):
    message_id: str | None = None
    conversation_id: str | None = None
    answer: str
    key_findings: list[str]
    missing_information: list[str]
    evidence_status: Literal["missing", "cited", "extracts"]
    citations: list[Source]
    financial_metrics: list[Metric]
    comparison_tables: list[Calculation]
    charts: list[Chart]
    retrieval_metadata: dict
