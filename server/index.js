import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import JSZip from "jszip";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const dataPath = path.join(rootDir, "data", "data.json");
const templatePath = path.join(rootDir, "template", "template_webapp.docx");
const distDir = path.join(rootDir, "dist");
const port = Number(process.env.PORT || 3001);

const app = express();

const xmlEscape = (input) =>
  String(input ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;")
    .replace(/\s*\r?\n\s*/g, " ")
    .trim();

const readStudents = async () => {
  const raw = await fs.readFile(dataPath, "utf8");
  const data = JSON.parse(raw);
  return Array.isArray(data) ? data : [];
};

const findStudent = async (maThiSinh) => {
  const students = await readStudents();
  return students.find((student) => String(student.ma_thi_sinh ?? "").trim() === maThiSinh);
};

const replacePlaceholders = (xml, replacements) => {
  let result = xml;
  for (const [key, rawValue] of Object.entries(replacements)) {
    result = result.replaceAll(`{${key}}`, xmlEscape(rawValue));
  }
  return result;
};

const renderSkillRows = (documentXml, skills) => {
  const rowPattern = /<w:tr[\s\S]*?<\/w:tr>/g;
  const templateRow = documentXml
    .match(rowPattern)
    ?.find(
      (row) =>
        row.includes("{ten_ky_nang}") &&
        row.includes("{diem}") &&
        row.includes("{trinh_do}") &&
        row.includes("{nhan_xet}"),
    );

  if (!templateRow) {
    throw new Error("Không tìm thấy hàng mẫu ky_nang trong template Word");
  }

  const rows = (Array.isArray(skills) ? skills : []).map((skill) =>
    replacePlaceholders(templateRow, {
      ten_ky_nang: skill?.ten_ky_nang,
      diem: skill?.diem,
      trinh_do: skill?.trinh_do,
      nhan_xet: skill?.nhan_xet,
    }),
  );

  return documentXml.replace(templateRow, rows.join(""));
};

const renderDocx = async (student) => {
  const templateBytes = await fs.readFile(templatePath);
  const zip = await JSZip.loadAsync(templateBytes);
  const documentFile = zip.file("word/document.xml");

  if (!documentFile) {
    throw new Error("Template Word thiếu word/document.xml");
  }

  let documentXml = await documentFile.async("string");
  documentXml = renderSkillRows(documentXml, student.ky_nang);
  documentXml = replacePlaceholders(documentXml, {
    ngay_danh_gia: student.ngay_danh_gia,
    ho_ten: student.ho_ten,
    ngay_sinh: student.ngay_sinh,
    diem_tong_quan: student.diem_tong_quan,
    trinh_do_tong_quan: student.trinh_do_tong_quan,
    mota_nangluc_tong_quan: student.mota_nangluc_tong_quan,
  });

  zip.file("word/document.xml", documentXml);
  return zip.generateAsync({ type: "nodebuffer" });
};

const commandExists = (command) =>
  new Promise((resolve) => {
    const checker = process.platform === "win32" ? "where" : "which";
    execFile(checker, [command], (error) => resolve(!error));
  });

const findSoffice = async () => {
  if (process.env.SOFFICE_PATH) {
    return process.env.SOFFICE_PATH;
  }

  const candidates =
    process.platform === "win32"
      ? [
          "soffice",
          "C:\\Program Files\\LibreOffice\\program\\soffice.exe",
          "C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe",
        ]
      : ["soffice", "libreoffice"];

  for (const candidate of candidates) {
    if (candidate.includes(path.sep)) {
      try {
        await fs.access(candidate);
        return candidate;
      } catch {
        continue;
      }
    }

    if (await commandExists(candidate)) {
      return candidate;
    }
  }

  return "";
};

const runSoffice = (sofficePath, args) =>
  new Promise((resolve, reject) => {
    execFile(sofficePath, args, { timeout: 60000 }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(stderr || stdout || error.message));
        return;
      }
      resolve();
    });
  });

const convertDocxToPdf = async (docxBuffer) => {
  const sofficePath = await findSoffice();
  if (!sofficePath) {
    throw new Error("Runtime chưa có LibreOffice/soffice để convert DOCX sang PDF");
  }

  const jobId = randomUUID();
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "vibe-pdf-fill-"));
  const profileDir = path.join(tempDir, "lo-profile");
  const docxPath = path.join(tempDir, `${jobId}.docx`);
  const pdfPath = path.join(tempDir, `${jobId}.pdf`);

  try {
    await fs.writeFile(docxPath, docxBuffer);
    await runSoffice(sofficePath, [
      "--headless",
      "--nologo",
      "--nofirststartwizard",
      `-env:UserInstallation=file:///${profileDir.replaceAll(path.sep, "/")}`,
      "--convert-to",
      "pdf",
      "--outdir",
      tempDir,
      docxPath,
    ]);
    return await fs.readFile(pdfPath);
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
};

app.get("/api/students", async (_request, response) => {
  try {
    response.json(await readStudents());
  } catch (error) {
    response.status(500).send(error instanceof Error ? error.message : "Không đọc được dữ liệu");
  }
});

app.get("/api/students/:maThiSinh/pdf", async (request, response) => {
  try {
    const student = await findStudent(request.params.maThiSinh);
    if (!student) {
      response.status(404).send("Không tìm thấy thí sinh");
      return;
    }

    const docxBuffer = await renderDocx(student);
    const pdfBuffer = await convertDocxToPdf(docxBuffer);
    const safeName = String(student.ho_ten || `thi-sinh-${student.ma_thi_sinh}`)
      .replace(/[\\/:*?"<>|]+/g, "-")
      .trim();

    response.setHeader("Content-Type", "application/pdf");
    response.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(safeName)}.pdf"`);
    response.send(pdfBuffer);
  } catch (error) {
    response.status(500).send(error instanceof Error ? error.message : "Không tạo được PDF");
  }
});

app.use(express.static(distDir));
app.get("*", (_request, response) => {
  response.sendFile(path.join(distDir, "index.html"));
});

app.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});
