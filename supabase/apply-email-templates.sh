#!/usr/bin/env bash
# Applies the branded Chinese auth email templates to the Supabase project
# through the Management API. Usage: ./supabase/apply-email-templates.sh

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [[ -f "$SCRIPT_DIR/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$SCRIPT_DIR/.env"
  set +a
fi

PROJECT_REF="${SUPABASE_PROJECT_REF:-sfmnltmrsqjkzjyanges}"
TEMPLATES_DIR="$SCRIPT_DIR/email-templates"

if [[ -z "${SUPABASE_ACCESS_TOKEN:-}" ]]; then
  echo "error: SUPABASE_ACCESS_TOKEN is not set" >&2
  exit 1
fi

payload="$(mktemp)"
trap 'rm -f "$payload"' EXIT

python3 - "$TEMPLATES_DIR" > "$payload" <<'PY'
import json
import pathlib
import sys

root = pathlib.Path(sys.argv[1])
subjects = {
    "confirmation": "请确认你的 FamilyBudget 注册邮箱",
    "email_change": "请确认你的 FamilyBudget 新登录邮箱",
    "recovery": "修改或重置你的 FamilyBudget 密码",
    "password_changed_notification": "你的 FamilyBudget 密码已修改",
    "email_changed_notification": "你的 FamilyBudget 登录邮箱已更改",
}
files = {
    "confirmation": "confirmation.html",
    "email_change": "email-change.html",
    "recovery": "recovery.html",
    "password_changed_notification": "password-changed-notification.html",
    "email_changed_notification": "email-changed-notification.html",
}
body = {}
for key, filename in files.items():
    body[f"mailer_subjects_{key}"] = subjects[key]
    body[f"mailer_templates_{key}_content"] = (root / filename).read_text(encoding="utf-8")
print(json.dumps(body))
PY

curl --fail-with-body --silent --show-error \
  -X PATCH "https://api.supabase.com/v1/projects/$PROJECT_REF/config/auth" \
  -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  --data-binary @"$payload" > /dev/null

echo "applied branded email templates to project $PROJECT_REF"
