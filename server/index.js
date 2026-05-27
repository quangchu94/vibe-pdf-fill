import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "csv-parse/sync";
import express from "express";
import JSZip from "jszip";
import multer from "multer";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const configPath = path.join(rootDir, "config", "templates.json");
const distDir = path.join(rootDir, "dist");
const port = Number(process.env.PORT || 3001);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const app = express();
app.use(express.json({ limit: "1mb" }));

const xmlEscape = (input) =>
  String(input ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;")
    .replace(/\s*\r?\n\s*/g, " ")
    .trim();

const getPathValue = (source, fieldPath) => {
  if (!fieldPath) {
    return "";
  }

  return String(fieldPath)
    .split(".")
    .reduce((value, key) => (value == null ? undefined : value[key]), source);
};

const sanitizeId = (input) =>
  String(input ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");

const resolveProjectPath = (relativePath, label) => {
  if (!relativePath) {
    throw new Error(`Config thiếu ${label}`);
  }

  const resolvedPath = path.resolve(rootDir, relativePath);
  if (!resolvedPath.startsWith(rootDir)) {
    throw new Error(`${label} không được nằm ngoài project`);
  }

  return resolvedPath;
};

const readJsonFile = async (filePath, emptyMessage) => {
  try {
    return JSON.parse(await fs.readFile(filePath, "utf8"));
  } catch (error) {
    throw new Error(`${emptyMessage}: ${error instanceof Error ? error.message : "unknown error"}`);
  }
};

const writeJsonAtomic = async (filePath, data) => {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.${randomUUID()}.tmp`;
  await fs.writeFile(tempPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  await fs.rename(tempPath, filePath);
};

const readTemplates = async () => {
  const templates = await readJsonFile(configPath, "Không đọc được config/templates.json");
  if (!Array.isArray(templates)) {
    throw new Error("config/templates.json phải là một array");
  }

  return templates.map((template) => ({
    recordIdField: "ma_thi_sinh",
    pinField: "pin",
    searchFields: [],
    scalarMappings: {},
    repeaters: [],
    ...template,
  }));
};

const writeTemplates = async (templates) => writeJsonAtomic(configPath, templates);

const getTemplateConfig = async (templateId) => {
  const templates = await readTemplates();
  const template = templates.find((item) => item.id === templateId);
  if (!template) {
    throw new Error(`Không tìm thấy template: ${templateId}`);
  }

  return template;
};

const toTemplateSummary = (template) => ({
  id: template.id,
  label: template.label ?? template.id,
  description: template.description ?? "",
  recordIdField: template.recordIdField,
  searchFields: template.searchFields ?? [],
  displayFields: template.displayFields ?? {},
});

const readTemplateRecords = async (template) => {
  const dataPath = resolveProjectPath(template.dataPath, "dataPath");
  const data = await readJsonFile(dataPath, `Không đọc được data file cho ${template.id}`);
  if (!Array.isArray(data)) {
    throw new Error(`Data file của ${template.id} phải là một array`);
  }

  return data;
};

const findRecord = async (template, recordId) => {
  const records = await readTemplateRecords(template);
  const idField = template.recordIdField || "ma_thi_sinh";
  return records.find((record) => String(getPathValue(record, idField) ?? "").trim() === recordId);
};

const sanitizeRecord = (template, record) => {
  const pinField = template.pinField || "pin";
  const clone = { ...record };
  delete clone[pinField];
  delete clone.pin;
  return clone;
};

const verifyRecordPin = async (template, recordId, pin) => {
  const cleanedRecordId = String(recordId ?? "").trim();
  const cleanedPin = String(pin ?? "").trim();

  if (!cleanedRecordId) {
    return { ok: false, status: 400, message: "Vui lòng nhập mã thí sinh" };
  }

  if (!cleanedPin) {
    return { ok: false, status: 400, message: "Vui lòng nhập PIN" };
  }

  const record = await findRecord(template, cleanedRecordId);
  if (!record) {
    return { ok: false, status: 404, message: "Không tìm thấy mã thí sinh" };
  }

  const expectedPin = String(getPathValue(record, template.pinField || "pin") ?? "").trim();
  if (cleanedPin !== expectedPin) {
    return { ok: false, status: 401, message: "PIN không đúng" };
  }

  return { ok: true, record };
};

const requireAdmin = (request, response, next) => {
  const expected = String(process.env.ADMIN_PIN || "").trim();
  const received = String(request.header("x-admin-pin") || "").trim();

  if (!expected) {
    response.status(500).send("Server chưa cấu hình ADMIN_PIN");
    return;
  }

  if (received !== expected) {
    response.status(401).send("Admin PIN không đúng");
    return;
  }

  next();
};

const replacePlaceholders = (xml, replacements) => {
  let result = xml;
  for (const [placeholder, rawValue] of Object.entries(replacements)) {
    result = result.replaceAll(`{${placeholder}}`, xmlEscape(rawValue));
  }
  return result;
};

const xmlTextEscape = (input) =>
  String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");

const normalizeReplacementText = (input) =>
  String(input ?? "")
    .replace(/\s*\r?\n\s*/g, " ")
    .trim();

const parseTextRuns = (block) => {
  const runs = [];
  let textOffset = 0;

  for (const match of block.matchAll(/(<w:t\b[^>]*>)([\s\S]*?)(<\/w:t>)/g)) {
    const text = decodeXmlText(match[2]);
    runs.push({
      text,
      start: textOffset,
      end: textOffset + text.length,
    });
    textOffset += text.length;
  }

  return runs;
};

const replaceSpanAcrossRuns = (runTexts, runs, start, end, value) => {
  const affectedIndexes = [];
  for (let index = 0; index < runs.length; index += 1) {
    if (runs[index].end > start && runs[index].start < end) {
      affectedIndexes.push(index);
    }
  }

  if (!affectedIndexes.length) {
    return;
  }

  const firstIndex = affectedIndexes[0];
  const lastIndex = affectedIndexes[affectedIndexes.length - 1];
  const firstRun = runs[firstIndex];
  const lastRun = runs[lastIndex];
  const firstLocalStart = Math.max(0, start - firstRun.start);
  const lastLocalEnd = Math.min(lastRun.text.length, end - lastRun.start);
  const prefix = runTexts[firstIndex].slice(0, firstLocalStart);
  const suffix = runTexts[lastIndex].slice(lastLocalEnd);

  runTexts[firstIndex] = `${prefix}${value}${firstIndex === lastIndex ? suffix : ""}`;
  for (const index of affectedIndexes.slice(1, -1)) {
    runTexts[index] = "";
  }
  if (lastIndex !== firstIndex) {
    runTexts[lastIndex] = suffix;
  }
};

const replacePlaceholdersInTextRuns = (block, replacements) => {
  const runs = parseTextRuns(block);
  if (!runs.length) {
    return block;
  }

  const fullText = runs.map((run) => run.text).join("");
  if (!fullText.includes("{")) {
    return block;
  }

  const matches = [];
  for (const [placeholder, rawValue] of Object.entries(replacements)) {
    const token = `{${placeholder}}`;
    let start = fullText.indexOf(token);
    while (start !== -1) {
      matches.push({
        start,
        end: start + token.length,
        value: normalizeReplacementText(rawValue),
      });
      start = fullText.indexOf(token, start + token.length);
    }
  }

  if (!matches.length) {
    return block;
  }

  matches.sort((left, right) => right.start - left.start);
  const runTexts = runs.map((run) => run.text);
  for (const match of matches) {
    replaceSpanAcrossRuns(runTexts, runs, match.start, match.end, match.value);
  }

  let runIndex = 0;
  return block.replace(/(<w:t\b[^>]*>)([\s\S]*?)(<\/w:t>)/g, (_match, openTag, _content, closeTag) => {
    const text = runTexts[runIndex] ?? "";
    runIndex += 1;
    return `${openTag}${xmlTextEscape(text)}${closeTag}`;
  });
};

const replaceSplitPlaceholdersInXml = (xml, replacements) => {
  const paragraphPattern = /<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
  return xml.replace(paragraphPattern, (block) => replacePlaceholdersInTextRuns(block, replacements));
};

const renderRepeaters = (documentXml, record, repeaters = []) => {
  let result = documentXml;

  for (const repeater of repeaters) {
    const mappings = repeater.mappings ?? {};
    const placeholders = Object.keys(mappings);
    if (!repeater.sourceField || !placeholders.length) {
      continue;
    }

    const rowPattern = /<w:tr[\s\S]*?<\/w:tr>/g;
    const templateRow = result
      .match(rowPattern)
      ?.find((row) => placeholders.every((placeholder) => row.includes(`{${placeholder}}`)));

    if (!templateRow) {
      throw new Error(`Không tìm thấy hàng mẫu repeater ${repeater.sourceField} trong template Word`);
    }

    const items = getPathValue(record, repeater.sourceField);
    const rows = (Array.isArray(items) ? items : []).map((item) => {
      const rowValues = {};
      for (const [placeholder, fieldPath] of Object.entries(mappings)) {
        rowValues[placeholder] = getPathValue(item, fieldPath);
      }
      return replacePlaceholders(templateRow, rowValues);
    });

    result = result.replace(templateRow, rows.join(""));
  }

  return result;
};

const isHeaderWithWatermark = async (zip, headerPath) => {
  const header = zip.file(headerPath);
  if (!header) {
    return false;
  }

  const xml = await header.async("string");
  return xml.includes("behindDoc=\"1\"") || xml.includes("<w:pict") || xml.includes("<w:drawing");
};

const normalizeWatermarkHeaders = async (zip) => {
  const documentFile = zip.file("word/document.xml");
  const relationshipsFile = zip.file("word/_rels/document.xml.rels");
  if (!documentFile || !relationshipsFile) {
    return;
  }

  const documentXml = await documentFile.async("string");
  const relationshipsXml = await relationshipsFile.async("string");
  const headersById = {};

  for (const match of relationshipsXml.matchAll(/<Relationship\b[^>]*Id="([^"]+)"[^>]*Type="[^"]+\/header"[^>]*Target="([^"]+)"[^>]*\/>/g)) {
    headersById[match[1]] = `word/${match[2]}`;
  }

  const referenceMatches = [...documentXml.matchAll(/<w:headerReference\b[^>]*w:type="([^"]+)"[^>]*r:id="([^"]+)"[^>]*\/>/g)];
  const references = await Promise.all(
    referenceMatches.map(async (match) => ({
      full: match[0],
      type: match[1],
      id: match[2],
      hasWatermark: await isHeaderWithWatermark(zip, headersById[match[2]]),
    })),
  );

  const hasDefaultWatermark = references.some((reference) => reference.type === "default" && reference.hasWatermark);
  const hasEvenWatermark = references.some((reference) => reference.type === "even" && reference.hasWatermark);
  if (!hasDefaultWatermark || !hasEvenWatermark) {
    return;
  }

  let nextDocumentXml = documentXml;
  for (const reference of references.filter((item) => item.type === "even" && item.hasWatermark)) {
    nextDocumentXml = nextDocumentXml.replace(reference.full, "");
  }
  zip.file("word/document.xml", nextDocumentXml);
};

const replaceScalarMappingsInDocxParts = async (zip, replacements) => {
  for (const partName of Object.keys(zip.files).filter(isDocxTextPart)) {
    const part = zip.file(partName);
    if (!part) {
      continue;
    }

    const xml = await part.async("string");
    zip.file(partName, replaceSplitPlaceholdersInXml(xml, replacements));
  }
};

const renderDocx = async (template, record) => {
  const templatePath = resolveProjectPath(template.templatePath, "templatePath");
  const templateBytes = await fs.readFile(templatePath);
  const zip = await JSZip.loadAsync(templateBytes);
  const documentFile = zip.file("word/document.xml");

  if (!documentFile) {
    throw new Error("Template Word thiếu word/document.xml");
  }

  let documentXml = await documentFile.async("string");
  documentXml = renderRepeaters(documentXml, record, template.repeaters);

  const scalarValues = {};
  for (const [placeholder, fieldPath] of Object.entries(template.scalarMappings ?? {})) {
    scalarValues[placeholder] = getPathValue(record, fieldPath);
  }
  zip.file("word/document.xml", documentXml);
  await replaceScalarMappingsInDocxParts(zip, scalarValues);
  await normalizeWatermarkHeaders(zip);
  return zip.generateAsync({ type: "nodebuffer" });
};

const decodeXmlText = (text) =>
  String(text ?? "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");

const extractTextFromXmlFragment = (fragment) =>
  [...String(fragment ?? "").matchAll(/<w:t[^>]*>([\s\S]*?)<\/w:t>/g)]
    .map((match) => decodeXmlText(match[1]))
    .join("");

const extractTextBlocksFromXml = (xml) => {
  const blocks = [];
  const blockMatches = [...xml.matchAll(/<(w:(?:tc|p|txbxContent))\b[^>]*>[\s\S]*?<\/\1>/g)];

  for (const match of blockMatches) {
    const text = extractTextFromXmlFragment(match[0]);
    if (text) {
      blocks.push(text);
    }
  }

  const wholePartText = extractTextFromXmlFragment(xml);
  if (wholePartText) {
    blocks.push(wholePartText);
  }

  return blocks;
};

const isDocxTextPart = (name) =>
  name === "word/document.xml" ||
  name === "word/footnotes.xml" ||
  name === "word/endnotes.xml" ||
  /^word\/header\d+\.xml$/.test(name) ||
  /^word\/footer\d+\.xml$/.test(name);

const extractDocxPlaceholders = async (docxBuffer) => {
  const zip = await JSZip.loadAsync(docxBuffer);
  const partNames = Object.keys(zip.files).filter(isDocxTextPart);
  if (!partNames.includes("word/document.xml")) {
    throw new Error("Template Word thiếu word/document.xml");
  }

  const placeholders = new Set();
  const guidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  for (const partName of partNames) {
    const part = zip.file(partName);
    if (!part) {
      continue;
    }

    const xml = await part.async("string");
    for (const text of extractTextBlocksFromXml(xml)) {
      for (const match of text.matchAll(/\{([^{}]+)\}/g)) {
        const placeholder = match[1].trim();
        if (placeholder && !guidPattern.test(placeholder)) {
          placeholders.add(placeholder);
        }
      }
    }
  }

  return [...placeholders].sort();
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

const sendPdf = async (response, template, record, recordId) => {
  const docxBuffer = await renderDocx(template, record);
  const pdfBuffer = await convertDocxToPdf(docxBuffer);
  const safeName = String(
    getPathValue(record, template.displayFields?.primary) ||
      getPathValue(record, template.recordIdField) ||
      `${template.id}-${recordId}`,
  )
    .replace(/[\\/:*?"<>|]+/g, "-")
    .trim();

  response.setHeader("Content-Type", "application/pdf");
  response.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(safeName)}.pdf"`);
  response.send(pdfBuffer);
};

const extractGoogleSheet = (url) => {
  const spreadsheetId = String(url ?? "").match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/)?.[1];
  const gid = String(url ?? "").match(/[?&#]gid=(\d+)/)?.[1] ?? "0";
  if (!spreadsheetId) {
    throw new Error("Google Sheet link không hợp lệ");
  }
  return { spreadsheetId, gid };
};

const fetchGoogleSheetRecords = async (url) => {
  const { spreadsheetId, gid } = extractGoogleSheet(url);
  const csvUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/export?format=csv&gid=${gid}`;
  const response = await fetch(csvUrl);
  if (!response.ok) {
    throw new Error("Không tải được Google Sheet CSV. Hãy kiểm tra link đã public chưa.");
  }

  const csv = await response.text();
  return parse(csv, { columns: true, skip_empty_lines: true, trim: true });
};

const createTemplateFromAdminUpload = async (request) => {
  if (!request.file) {
    throw new Error("Vui lòng upload file DOCX");
  }

  const templateId = sanitizeId(request.body.templateId || request.body.label);
  if (!templateId) {
    throw new Error("Vui lòng nhập template id hoặc label hợp lệ");
  }

  const label = String(request.body.label || templateId).trim();
  const googleSheetUrl = String(request.body.googleSheetUrl || "").trim();
  const recordIdField = String(request.body.recordIdField || "ma_thi_sinh").trim();
  const pinField = String(request.body.pinField || "pin").trim();
  const templates = await readTemplates();

  if (templates.some((template) => template.id === templateId)) {
    throw new Error(`Template id đã tồn tại: ${templateId}`);
  }

  const records = await fetchGoogleSheetRecords(googleSheetUrl);
  if (!records.length) {
    throw new Error("Google Sheet không có dữ liệu");
  }

  const columns = Object.keys(records[0] ?? {});
  if (!columns.includes(recordIdField)) {
    throw new Error(`Google Sheet thiếu cột mã: ${recordIdField}`);
  }
  if (!columns.includes(pinField)) {
    throw new Error(`Google Sheet thiếu cột PIN: ${pinField}`);
  }

  const placeholders = await extractDocxPlaceholders(request.file.buffer);
  const scalarMappings = {};
  const unmappedPlaceholders = [];
  for (const placeholder of placeholders) {
    if (columns.includes(placeholder)) {
      scalarMappings[placeholder] = placeholder;
    } else {
      unmappedPlaceholders.push(placeholder);
    }
  }
  const templatePath = `template/${templateId}.docx`;
  const dataPath = `data/${templateId}.json`;

  await fs.mkdir(path.join(rootDir, "template"), { recursive: true });
  await fs.writeFile(resolveProjectPath(templatePath, "templatePath"), request.file.buffer);
  await writeJsonAtomic(resolveProjectPath(dataPath, "dataPath"), records);

  const nextTemplate = {
    id: templateId,
    label,
    description: String(request.body.description || "").trim(),
    templatePath,
    dataPath,
    recordIdField,
    pinField,
    searchFields: [recordIdField],
    displayFields: {
      primary: columns.find((column) => ["ho_ten", "name", "full_name"].includes(column)) || recordIdField,
      secondary: columns.find((column) => column !== recordIdField && column !== pinField) || "",
      detail: "",
    },
    scalarMappings,
    repeaters: [],
    googleSheetUrl,
  };

  await writeTemplates([...templates, nextTemplate]);

  return {
    template: toTemplateSummary(nextTemplate),
    columns,
    placeholders,
    mappedPlaceholders: Object.keys(scalarMappings),
    unmappedPlaceholders,
    recordCount: records.length,
  };
};

const removeTemplate = async (templateId) => {
  const templates = await readTemplates();
  const template = templates.find((item) => item.id === templateId);
  if (!template) {
    throw new Error(`Không tìm thấy template: ${templateId}`);
  }

  await writeTemplates(templates.filter((item) => item.id !== templateId));
  await fs.rm(resolveProjectPath(template.templatePath, "templatePath"), { force: true });
  await fs.rm(resolveProjectPath(template.dataPath, "dataPath"), { force: true });
};

app.get("/api/templates", async (_request, response) => {
  try {
    const templates = await readTemplates();
    response.json(templates.map(toTemplateSummary));
  } catch (error) {
    response.status(500).send(error instanceof Error ? error.message : "Không đọc được templates");
  }
});

app.post("/api/templates/:templateId/lookup", async (request, response) => {
  try {
    const template = await getTemplateConfig(request.params.templateId);
    const result = await verifyRecordPin(template, request.body?.recordId, request.body?.pin);
    if (!result.ok) {
      response.status(result.status).send(result.message);
      return;
    }

    response.json({ record: sanitizeRecord(template, result.record) });
  } catch (error) {
    response.status(500).send(error instanceof Error ? error.message : "Không tra cứu được dữ liệu");
  }
});

app.post("/api/templates/:templateId/pdf", async (request, response) => {
  try {
    const template = await getTemplateConfig(request.params.templateId);
    const result = await verifyRecordPin(template, request.body?.recordId, request.body?.pin);
    if (!result.ok) {
      response.status(result.status).send(result.message);
      return;
    }

    await sendPdf(response, template, result.record, request.body?.recordId);
  } catch (error) {
    response.status(500).send(error instanceof Error ? error.message : "Không tạo được PDF");
  }
});

app.get("/api/admin/templates", requireAdmin, async (_request, response) => {
  try {
    response.json(await readTemplates());
  } catch (error) {
    response.status(500).send(error instanceof Error ? error.message : "Không đọc được templates");
  }
});

app.post("/api/admin/templates", requireAdmin, upload.single("templateFile"), async (request, response) => {
  try {
    response.status(201).json(await createTemplateFromAdminUpload(request));
  } catch (error) {
    response.status(400).send(error instanceof Error ? error.message : "Không tạo được template");
  }
});

app.post("/api/admin/extract-placeholders", requireAdmin, upload.single("templateFile"), async (request, response) => {
  try {
    if (!request.file) {
      response.status(400).send("Vui lòng upload file DOCX");
      return;
    }
    response.json({ placeholders: await extractDocxPlaceholders(request.file.buffer) });
  } catch (error) {
    response.status(400).send(error instanceof Error ? error.message : "Không đọc được placeholder");
  }
});

app.delete("/api/admin/templates/:templateId", requireAdmin, async (request, response) => {
  try {
    await removeTemplate(request.params.templateId);
    response.status(204).end();
  } catch (error) {
    response.status(400).send(error instanceof Error ? error.message : "Không xóa được template");
  }
});

app.use(express.static(distDir));
app.get("*", (_request, response) => {
  response.sendFile(path.join(distDir, "index.html"));
});

app.listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});
