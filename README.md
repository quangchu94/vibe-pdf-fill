# Vibe PDF Fill

Webapp tao PDF tu template Word va du lieu JSON.

## Chay bang Docker

```bash
docker build -t vibe-pdf-fill-docx .
docker run --rm --name vibe-pdf-fill-local ^
  -p 3001:3001 ^
  -e ADMIN_PIN=change-me ^
  -v ${PWD}/data:/app/data ^
  -v ${PWD}/template:/app/template ^
  -v ${PWD}/config:/app/config ^
  vibe-pdf-fill-docx
```

Mo app tai `http://localhost:3001`.

## Public lookup

- Nguoi dung chon template.
- Nhap ma thi sinh va PIN rieng cua record do.
- Server chi tra record da loai bo field PIN.
- PDF chi duoc tao khi ma va PIN dung.

## Admin

- Mo `http://localhost:3001/admin`.
- Nhap `ADMIN_PIN` da cau hinh trong Docker/env.
- Upload file DOCX, nhap metadata, va nhap Google Sheet public link.
- Google Sheet duoc fetch dang CSV, hang dau tien la field name.
- Placeholder trong DOCX trung ten cot se duoc mapping tu dong theo exact match.
- Backend doc placeholder trong body, header, footer, footnote va endnote cua DOCX.
- Neu placeholder khong co cot tuong ung, admin se thay danh sach chua map de sua ten cot hoac template.
- Xoa template se xoa config entry, DOCX va JSON tuong ung.

## Multi-template

- Cau hinh templates nam trong `config/templates.json`.
- Moi template co `templatePath`, `dataPath`, `recordIdField`, `searchFields`, `scalarMappings`, va optional `repeaters`.
- Placeholder trong Word dung dang `{ten_field}`.
- Bang lap nhu `ky_nang` duoc cau hinh trong `repeaters`.

Vi du hien tai:

- `template/template_webapp.docx`
- `data/data.json`
- Template id: `template_webapp`

## Ghi chu

Backend dung LibreOffice headless de convert DOCX sang PDF. Dockerfile da cai san LibreOffice cho moi truong chay app.
