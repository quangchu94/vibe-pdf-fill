import { Download, FileText, Loader2, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import type { StudentAssessment } from "./types";

const API_BASE = "/api";

const clean = (value: unknown) => String(value ?? "").trim();

const makeFileName = (student: StudentAssessment) => {
  const name = clean(student.ho_ten) || `thi-sinh-${clean(student.ma_thi_sinh) || "unknown"}`;
  return `${name.replace(/[\\/:*?"<>|]+/g, "-")}.pdf`;
};

const pdfEndpoint = (student: StudentAssessment) =>
  `${API_BASE}/students/${encodeURIComponent(clean(student.ma_thi_sinh))}/pdf`;

function App() {
  const [students, setStudents] = useState<StudentAssessment[]>([]);
  const [query, setQuery] = useState("");
  const [selectedCode, setSelectedCode] = useState("");
  const [pdfUrl, setPdfUrl] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    fetch(`${API_BASE}/students`)
      .then((response) => {
        if (!response.ok) {
          throw new Error("Không tải được dữ liệu thí sinh");
        }
        return response.json() as Promise<StudentAssessment[]>;
      })
      .then((data) => {
        if (cancelled) {
          return;
        }
        const records = Array.isArray(data) ? data : [];
        setStudents(records);
        setSelectedCode(clean(records[0]?.ma_thi_sinh));
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Không đọc được dữ liệu");
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const filteredStudents = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) {
      return students;
    }

    return students.filter((student) => {
      const haystack = [student.ma_thi_sinh, student.ho_ten, student.ngay_sinh]
        .map(clean)
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalized);
    });
  }, [query, students]);

  const selectedStudent = useMemo(
    () => students.find((student) => clean(student.ma_thi_sinh) === selectedCode),
    [selectedCode, students],
  );

  useEffect(() => {
    setPdfUrl((currentUrl) => {
      if (currentUrl) {
        URL.revokeObjectURL(currentUrl);
      }
      return "";
    });
  }, [selectedCode]);

  useEffect(() => {
    return () => {
      if (pdfUrl) {
        URL.revokeObjectURL(pdfUrl);
      }
    };
  }, [pdfUrl]);

  const fetchPdfBlob = async (student: StudentAssessment) => {
    const response = await fetch(pdfEndpoint(student));
    if (!response.ok) {
      const message = await response.text();
      throw new Error(message || "Không tạo được PDF");
    }
    return response.blob();
  };

  const generatePdf = async () => {
    if (!selectedStudent) {
      return;
    }

    setIsGenerating(true);
    setError("");

    try {
      const blob = await fetchPdfBlob(selectedStudent);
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
    if (!selectedStudent) {
      return;
    }

    setIsGenerating(true);
    setError("");

    try {
      const blob = await fetchPdfBlob(selectedStudent);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = makeFileName(selectedStudent);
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
      <section className="workspace">
        <aside className="student-panel" aria-label="Danh sách thí sinh">
          <div className="brand-row">
            <FileText aria-hidden="true" />
            <div>
              <h1>PDF Fill</h1>
              <p>{students.length} hồ sơ</p>
            </div>
          </div>

          <label className="search-box">
            <Search aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Mã thí sinh, họ tên"
            />
          </label>

          <div className="student-list">
            {filteredStudents.map((student) => {
              const code = clean(student.ma_thi_sinh);
              return (
                <button
                  className={code === selectedCode ? "student-item active" : "student-item"}
                  key={code || clean(student.ho_ten)}
                  onClick={() => setSelectedCode(code)}
                  type="button"
                >
                  <span>{code || "N/A"}</span>
                  <strong>{clean(student.ho_ten) || "Chưa có tên"}</strong>
                  <small>{clean(student.trinh_do_tong_quan) || "Chưa có trình độ"}</small>
                </button>
              );
            })}

            {!filteredStudents.length && <div className="empty-state">Không tìm thấy hồ sơ</div>}
          </div>
        </aside>

        <section className="document-panel" aria-label="Kết quả PDF">
          <div className="toolbar">
            <div className="selection-summary">
              <span>Mã {clean(selectedStudent?.ma_thi_sinh) || "-"}</span>
              <h2>{clean(selectedStudent?.ho_ten) || "Chưa chọn thí sinh"}</h2>
            </div>

            <div className="toolbar-actions">
              <button disabled={!selectedStudent || isGenerating} onClick={generatePdf} type="button">
                {isGenerating ? <Loader2 className="spin" aria-hidden="true" /> : <FileText aria-hidden="true" />}
                Xem PDF
              </button>
              <button disabled={!selectedStudent || isGenerating} onClick={downloadPdf} type="button">
                <Download aria-hidden="true" />
                Tải PDF
              </button>
            </div>
          </div>

          {error && <div className="error-box">{error}</div>}

          {selectedStudent && (
            <div className="student-detail">
              <span>Ngày đánh giá: {clean(selectedStudent.ngay_danh_gia) || "-"}</span>
              <span>Năm sinh: {clean(selectedStudent.ngay_sinh) || "-"}</span>
              <span>Điểm: {clean(selectedStudent.diem_tong_quan) || "-"}</span>
              <span>Trình độ: {clean(selectedStudent.trinh_do_tong_quan) || "-"}</span>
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

export default App;
