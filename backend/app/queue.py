import os
from celery import Celery

queue = Celery(
    "finlens", broker=os.environ["REDIS_URL"], include=["app.jobs", "app.evaluation"]
)
queue.conf.update(
    task_serializer="json",
    accept_content=["json"],
    worker_hijack_root_logger=False,
    task_acks_late=True,
    task_reject_on_worker_lost=True,
    worker_prefetch_multiplier=1,
    broker_transport_options={"visibility_timeout": 3600},
    task_ignore_result=True,
    beat_schedule={"recover": {"task": "recover", "schedule": 60.0}},
)
