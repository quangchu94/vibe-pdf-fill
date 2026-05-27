# Docker Redeploy Rules

- After completing a feature, run the project build before reporting completion.
- Rebuild the local Docker image with `docker build -t vibe-pdf-fill-docx .`.
- Redeploy locally with container name `vibe-pdf-fill-local`.
- Stop the old `vibe-pdf-fill-local` container before starting the new one.
- Run local Docker with bind mounts for `data`, `template`, and `config`, plus `ADMIN_PIN`.
- Smoke test `/api/templates`, code+PIN lookup, generated PDF, and admin auth rejection/acceptance.
- Report the local URL and smoke test result in the final response.
