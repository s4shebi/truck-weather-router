#!/usr/bin/env bash
set -euo pipefail
python --version
node --version
npm --version
python -m pip install -r requirements.txt
npm ci --include=dev
npm test
npm run build
python -m unittest -v
python manage.py check --deploy --fail-level WARNING
