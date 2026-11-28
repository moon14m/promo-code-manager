# Promo Code Manager

A web app for managing promo codes. Create campaigns and codes, redeem them at checkout, and view budgets, alerts and CSV reports.

Backend is Express with three services: campaign/codes (with login), validation, and reporting. It runs on Floci, or on Vercel with Neon Postgres.

## Run on Floci

```bash
docker compose -f infra/floci/docker-compose.yml up -d
aws configure set aws_access_key_id test --profile floci
aws configure set aws_secret_access_key test --profile floci
aws configure set region us-east-1 --profile floci
cp backend/.env.example backend/.env    # set the SEED_*_PASSWORD values
bash infra/setup-floci.sh
(cd backend && npm install && npm run seed)
```

## Run locally

```bash
cd backend && npm install && npm run dev     # API on :3000
cd frontend && npm install && npm start      # site on :8080
```

## Tests

```bash
cd backend
npm run selfcheck
API_URL=<api url> npm run test:api
API_URL=<api url> npm run test:concurrency
```

## Secrets

`backend/.env` is gitignored. Don't commit it.
