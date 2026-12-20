"""Populate the shared model volume without indexing any documents."""

import argparse
from app.indexing import provider
from app.retrieval import ranker

parser = argparse.ArgumentParser()
parser.add_argument("--reranker", action="store_true")
args = parser.parse_args()
provider()
if args.reranker:
    ranker()
