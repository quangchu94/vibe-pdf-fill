# Project Architecture Rules

- This project uses a Vite React frontend, an Express backend, and LibreOffice inside Docker to convert DOCX templates to PDF.
- Do not switch to a static-only or browser-only conversion approach unless the user explicitly asks for that architecture again.
- Multi-template support must be configured through `config/templates.json`.
- Do not hard-code new template IDs, data files, or DOCX paths directly into route handlers.
- Keep backward-compatible API aliases only when they are cheap and do not complicate the config-driven flow.
- Public APIs must not expose full records lists or any PIN fields.
- Public lookup must require record code plus the per-record PIN.
- Admin mutations must require `ADMIN_PIN` through the `x-admin-pin` request header.
