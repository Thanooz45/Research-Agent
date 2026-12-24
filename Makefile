.PHONY: up down api-test web-install web-check eval
up:
	docker compose up --build
down:
	docker compose down
api-test:
	cd backend && python -m pytest
web-install:
	cd frontend && npm install
web-check:
	cd frontend && npm run typecheck && npm run build
eval:
	python evals/run_evals.py
