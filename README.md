# Vibe PDF Fill

Webapp tao PDF tu template Word va du lieu JSON.

## Chay bang Docker

```bash
docker build -t vibe-pdf-fill-docx .
docker run --rm -p 3001:3001 vibe-pdf-fill-docx
```

Mo app tai `http://localhost:3001`.

## Cau truc du lieu

- Template Word: `template/template_webapp.docx`
- Du lieu: `data/data.json`
- Placeholder trong Word dung dang `{ten_field}`.
- Bang `ky_nang` se duoc lap theo tung object trong mang `ky_nang`.

## Ghi chu

Backend dung LibreOffice headless de convert DOCX sang PDF. Dockerfile da cai san LibreOffice cho moi truong chay app.
