# Git Safety Rules

- Never overwrite user-edited data files unless the user explicitly asks.
- Before committing, inspect `git status --short`.
- Do not commit `node_modules`, `dist`, generated PDFs, temp files, or local env files.
- Before push, confirm build and Docker smoke tests passed.
- If `data/*.json` is modified by the user, preserve those changes and call them out in the final response.
- Treat admin-uploaded templates and generated data files as intentional changes only after the user confirms they should be committed.
- Never commit real secret values such as `ADMIN_PIN`.
