import { Download, FileText, Loader2, Lock, Search, Settings, Trash2, Upload } from "lucide-react";
import { FormEvent, useEffect, useMemo, useState } from "react";
import type { DataRecord, TemplateSummary } from "./types";

const API_BASE = "/api";

const clean = (value: unknown) => String(value ?? "").trim();

const getPathValue = (source: DataRecord | undefined, fieldPath: string | undefined) => {
  if (!source || !fieldPath) {
    return "";
  }

  return fieldPath.split(".").reduce<unknown>((value, key) => {
    if (value == null || typeof value !== "object") {
      return "";
    }
    return (value as Record<string, unknown>)[key];
  }, source);
};

const getPrimaryText = (template: TemplateSummary | undefined, record: DataRecord | undefined) =>
  clean(getPathValue(record, template?.displayFields?.primary)) || clean(record?.ho_ten) || "Chưa có dữ liệu";

const makeFileName = (template: TemplateSummary | undefined, record: DataRecord | undefined, recordId: string) => {
  const name = getPrimaryText(template, record) || `record-${recordId || "unknown"}`;
  return `${name.replace(/[\\/:*?"<>|]+/g, "-")}.pdf`;
};

const postJson = async (url: string, body: unknown) => {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    throw new Error(await response.text());
  }

  return response;
};

function PublicLookup() {
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [recordId, setRecordId] = useState("");
  const [pin, setPin] = useState("");
  const [record, setRecord] = useState<DataRecord | undefined>();
  const [pdfUrl, setPdfUrl] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState("");

  const selectedTemplate = useMemo(
    () => templates.find((template) => template.id === selectedTemplateId),
    [selectedTemplateId, templates],
  );

  useEffect(() => {
    let cancelled = false;

    fetch(`${API_BASE}/templates`)
      .then((response) => {
        if (!response.ok) {
          throw new Error("Không tải được danh sách template");
        }
        return response.json() as Promise<TemplateSummary[]>;
      })
      .then((data) => {
        if (cancelled) {
          return;
        }
        const items = Array.isArray(data) ? data : [];
        setTemplates(items);
        setSelectedTemplateId(items[0]?.id ?? "");
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Không đọc được templates"));

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setRecord(undefined);
    setPdfUrl((currentUrl) => {
      if (currentUrl) {
        URL.revokeObjectURL(currentUrl);
      }
      return "";
    });
  }, [selectedTemplateId, recordId, pin]);

  useEffect(() => {
    return () => {
      if (pdfUrl) {
        URL.revokeObjectURL(pdfUrl);
      }
    };
  }, [pdfUrl]);

  const lookup = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!selectedTemplate) {
      return;
    }

    setIsGenerating(true);
    setError("");

    try {
      const response = await postJson(`${API_BASE}/templates/${encodeURIComponent(selectedTemplate.id)}/lookup`, {
        recordId,
        pin,
      });
      const data = (await response.json()) as { record: DataRecord };
      setRecord(data.record);
    } catch (err: unknown) {
      setRecord(undefined);
      setError(err instanceof Error ? err.message : "Không tra cứu được dữ liệu");
    } finally {
      setIsGenerating(false);
    }
  };

  const fetchPdfBlob = async () => {
    if (!selectedTemplate) {
      throw new Error("Chưa chọn template");
    }

    const response = await postJson(`${API_BASE}/templates/${encodeURIComponent(selectedTemplate.id)}/pdf`, {
      recordId,
      pin,
    });
    return response.blob();
  };

  const generatePdf = async () => {
    setIsGenerating(true);
    setError("");

    try {
      const blob = await fetchPdfBlob();
      const nextUrl = URL.createObjectURL(blob);
      setPdfUrl((currentUrl) => {
        if (currentUrl) {
          URL.revokeObjectURL(currentUrl);
        }
        return nextUrl;
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Không tạo được PDF");
    } finally {
      setIsGenerating(false);
    }
  };

  const downloadPdf = async () => {
    setIsGenerating(true);
    setError("");

    try {
      const blob = await fetchPdfBlob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = makeFileName(selectedTemplate, record, recordId);
      link.click();
      URL.revokeObjectURL(url);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Không tải được PDF");
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <main className="app-shell">
      <section className="workspace lookup-workspace">
        <aside className="student-panel" aria-label="Tra cứu kết quả">
          <div className="brand-row">
            <FileText aria-hidden="true" />
            <div>
              <h1>PDF Fill</h1>
              <p>Tra cứu bằng mã và PIN</p>
            </div>
          </div>

          <form className="lookup-form" onSubmit={lookup}>
            <label className="select-box">
              <span>Template</span>
              <select value={selectedTemplateId} onChange={(event) => setSelectedTemplateId(event.target.value)}>
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="search-box">
              <Search aria-hidden="true" />
              <input value={recordId} onChange={(event) => setRecordId(event.target.value)} placeholder="Mã thí sinh" />
            </label>

            <label className="search-box">
              <Lock aria-hidden="true" />
              <input value={pin} onChange={(event) => setPin(event.target.value)} placeholder="PIN" type="password" />
            </label>

            <button className="primary-action" disabled={!selectedTemplate || isGenerating} type="submit">
              {isGenerating ? <Loader2 className="spin" aria-hidden="true" /> : <Search aria-hidden="true" />}
              Tra cứu
            </button>
          </form>

          <a className="admin-link" href="/admin">
            <Settings aria-hidden="true" />
            Admin
          </a>
        </aside>

        <section className="document-panel" aria-label="Kết quả PDF">
          <div className="toolbar">
            <div className="selection-summary">
              <span>{selectedTemplate?.label ?? "Chưa có template"}</span>
              <h2>{record ? getPrimaryText(selectedTemplate, record) : "Nhập mã và PIN để tra cứu"}</h2>
            </div>

            <div className="toolbar-actions">
              <button disabled={!record || isGenerating} onClick={generatePdf} type="button">
                {isGenerating ? <Loader2 className="spin" aria-hidden="true" /> : <FileText aria-hidden="true" />}
                Xem PDF
              </button>
              <button disabled={!record || isGenerating} onClick={downloadPdf} type="button">
                <Download aria-hidden="true" />
                Tải PDF
              </button>
            </div>
          </div>

          {error && <div className="error-box">{error}</div>}

          {record && (
            <div className="student-detail">
              <span>Mã: {recordId || "-"}</span>
              <span>Ngày đánh giá: {clean(record.ngay_danh_gia) || "-"}</span>
              <span>Năm sinh: {clean(record.ngay_sinh) || "-"}</span>
              <span>Điểm: {clean(getPathValue(record, selectedTemplate?.displayFields?.detail)) || "-"}</span>
            </div>
          )}

          <div className="preview-surface">
            {pdfUrl ? (
              <iframe title="PDF preview" src={pdfUrl} />
            ) : (
              <div className="preview-placeholder">
                <FileText aria-hidden="true" />
                <span>PDF preview</span>
              </div>
            )}
          </div>
        </section>
      </section>
    </main>
  );
}

function AdminPage() {
  const [adminPin, setAdminPin] = useState("");
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [templateFile, setTemplateFile] = useState<File | null>(null);
  const [form, setForm] = useState({
    templateId: "",
    label: "",
    description: "",
    recordIdField: "ma_thi_sinh",
    pinField: "pin",
    googleSheetUrl: "",
  });
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const adminHeaders = useMemo(() => ({ "x-admin-pin": adminPin }), [adminPin]);

  const loadTemplates = async () => {
    setError("");
    const response = await fetch(`${API_BASE}/admin/templates`, { headers: adminHeaders });
    if (!response.ok) {
      throw new Error(await response.text());
    }
    setTemplates((await response.json()) as TemplateSummary[]);
  };

  const submitTemplate = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setMessage("");
    setError("");

    try {
      const body = new FormData();
      Object.entries(form).forEach(([key, value]) => body.set(key, value));
      if (templateFile) {
        body.set("templateFile", templateFile);
      }

      const response = await fetch(`${API_BASE}/admin/templates`, {
        method: "POST",
        headers: adminHeaders,
        body,
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }

      const result = await response.json();
      setMessage(
        `Đã tạo ${result.template.label}. ${result.recordCount} dòng dữ liệu. Tìm thấy ${
          result.placeholders?.length ?? 0
        } thẻ, đã map ${result.mappedPlaceholders?.length ?? 0}. Chưa map: ${
          result.unmappedPlaceholders?.join(", ") || "không có"
        }`,
      );
      setTemplateFile(null);
      await loadTemplates();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Không lưu được template");
    } finally {
      setIsSaving(false);
    }
  };

  const removeTemplate = async (templateId: string) => {
    setIsSaving(true);
    setMessage("");
    setError("");

    try {
      const response = await fetch(`${API_BASE}/admin/templates/${encodeURIComponent(templateId)}`, {
        method: "DELETE",
        headers: adminHeaders,
      });

      if (!response.ok) {
        throw new Error(await response.text());
      }

      setMessage(`Đã xóa template ${templateId}`);
      await loadTemplates();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Không xóa được template");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <main className="app-shell">
      <section className="admin-shell">
        <div className="brand-row">
          <Settings aria-hidden="true" />
          <div>
            <h1>Template Admin</h1>
            <p>Upload DOCX và đồng bộ Google Sheet public</p>
          </div>
        </div>

        <div className="admin-grid">
          <section className="admin-section">
            <label className="search-box">
              <Lock aria-hidden="true" />
              <input value={adminPin} onChange={(event) => setAdminPin(event.target.value)} placeholder="ADMIN_PIN" type="password" />
            </label>
            <button className="primary-action" disabled={!adminPin || isSaving} onClick={() => loadTemplates().catch((err) => setError(err.message))}>
              <Settings aria-hidden="true" />
              Tải templates
            </button>
          </section>

          <form className="admin-section" onSubmit={submitTemplate}>
            <label className="select-box">
              <span>File DOCX</span>
              <input accept=".docx" onChange={(event) => setTemplateFile(event.target.files?.[0] ?? null)} type="file" />
            </label>
            {Object.entries(form).map(([key, value]) => (
              <label className="select-box" key={key}>
                <span>{key}</span>
                <input
                  value={value}
                  onChange={(event) => setForm((current) => ({ ...current, [key]: event.target.value }))}
                  placeholder={key}
                />
              </label>
            ))}
            <button className="primary-action" disabled={!adminPin || !templateFile || isSaving} type="submit">
              {isSaving ? <Loader2 className="spin" aria-hidden="true" /> : <Upload aria-hidden="true" />}
              Tạo template
            </button>
          </form>

          <section className="admin-section">
            <h2>Templates</h2>
            <div className="admin-list">
              {templates.map((template) => (
                <div className="admin-row" key={template.id}>
                  <div>
                    <strong>{template.label}</strong>
                    <small>{template.id}</small>
                  </div>
                  <button disabled={!adminPin || isSaving} onClick={() => removeTemplate(template.id)} type="button">
                    <Trash2 aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        </div>

        {message && <div className="success-box">{message}</div>}
        {error && <div className="error-box">{error}</div>}

        <a className="admin-link" href="/">
          <FileText aria-hidden="true" />
          Về trang tra cứu
        </a>
      </section>
    </main>
  );
}

function App() {
  return window.location.pathname.startsWith("/admin") ? <AdminPage /> : <PublicLookup />;
}

export default App;
