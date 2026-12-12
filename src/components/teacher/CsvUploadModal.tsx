import React, { useRef, useState } from 'react';
import { decodeCsvBytes, parseCsvText } from '../../../platform/csv/parser.js';
import { CSV_TEMPLATE_TEXT, SAMPLE_CSV_PACKS } from '../../../platform/csv/samples.js';
import type { CsvParseResult } from '../../../platform/plugin.js';
import { AlertIcon, DownloadIcon, FileIcon } from '../icons/GameIcons.js';

interface CsvUploadModalProps {
  open: boolean;
  currentPackName: string;
  onClose: () => void;
  onApplySample: (packId: string) => void;
  onApplyCustomCsv: (packName: string, csvText: string) => void;
}

// A closed picker must not retain a previous file or a read still in flight.
export const CsvUploadModal: React.FC<CsvUploadModalProps> = (props) =>
  props.open ? <CsvUploadSession {...props} /> : null;

const CsvUploadSession: React.FC<CsvUploadModalProps> = ({
  currentPackName,
  onClose,
  onApplySample,
  onApplyCustomCsv,
}) => {
  const latest = useRef(0);
  const [upload, setUpload] = useState<{
    name: string;
    text: string;
    preview: CsvParseResult;
  } | null>(null);
  const [status, setStatus] = useState('');
  const preview = upload?.preview;

  const handleFile = async (file: File) => {
    const request = ++latest.current;
    setUpload(null);
    setStatus(`${file.name} 읽는 중…`);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (request !== latest.current) return;
      const { text, encoding } = decodeCsvBytes(bytes);
      setUpload({ name: file.name, text, preview: parseCsvText(text, encoding) });
      setStatus('');
    } catch {
      if (request === latest.current) setStatus('파일을 읽지 못했어요. CSV로 저장한 뒤 다시 선택해 주세요.');
    }
  };

  const downloadTemplate = () => {
    const blob = new Blob(['\uFEFF' + CSV_TEMPLATE_TEXT], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'land-board-game-quiz-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-panel fx-float-in csv-picker"
        role="dialog"
        aria-modal="true"
        aria-label="교사 CSV 문제팩 설정"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            padding: '18px 24px',
            background: 'linear-gradient(135deg, #213040 0%, #16202B 100%)',
            color: '#FFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div>
            <strong style={{ fontSize: 18, fontWeight: 900 }}>교사 CSV 문제팩 설정</strong>
            <div style={{ fontSize: 13.5, color: '#CBD5E1', marginTop: 3 }}>
              현재 적용: <strong style={{ color: '#FCE49C' }}>{currentPackName}</strong> (컬러 아틀라스·분기점 공용 포맷)
            </div>
          </div>
          <button className="btn btn-sm btn-ghost-dark" onClick={onClose}>
            닫기
          </button>
        </div>

        <div style={{ padding: 'clamp(14px, 4vw, 26px)', display: 'flex', flexDirection: 'column', gap: 22 }}>
          {/* Built-in Sample Packs */}
          <div>
            <div style={{ fontSize: 14.5, fontWeight: 800, color: 'var(--ink-primary)', marginBottom: 10 }}>
              1. 기본 탑재 샘플 팩 (원클릭 적용)
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(215px, 1fr))', gap: 12 }}>
              {SAMPLE_CSV_PACKS.map((pack, idx) => {
                const active = currentPackName === pack.name;
                return (
                  <button
                    key={pack.id}
                    onClick={() => {
                      onApplySample(pack.id);
                      onClose();
                    }}
                    style={{
                      textAlign: 'left',
                      padding: 15,
                      borderRadius: 14,
                      border: active ? '2px solid #066E50' : '1.5px solid var(--border-light)',
                      background: active ? 'var(--accent-emerald-soft)' : 'var(--surface-ticket)',
                      boxShadow: active ? '0 3px 0 #8AD0B7' : '0 2px 0 #DDD3C0',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <span className={`badge ${idx === 0 ? 'badge-amber' : 'badge-slate'}`}>{pack.badge}</span>
                    <div style={{ fontWeight: 800, fontSize: 15.5, marginTop: 8, color: 'var(--ink-primary)' }}>
                      {pack.name}
                    </div>
                    <div style={{ fontSize: 13, color: 'var(--ink-secondary)', marginTop: 5, lineHeight: 1.45 }}>
                      {pack.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom CSV Upload + Downloadable Templates */}
          <div style={{ borderTop: '1.5px dashed var(--border-strong)', paddingTop: 20, display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: 14 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
              <span style={{ fontSize: 14.5, fontWeight: 800, color: 'var(--ink-primary)' }}>
                2. 내 교과 CSV 양식 다운로드 & 업로드 (UTF-8 / 엑셀 EUC-KR 자동 감지)
              </span>
              <button type="button" className="btn btn-sm btn-agree" onClick={downloadTemplate}>
                ⬇ 빈 양식 CSV 다운로드 (예시 포함)
              </button>
            </div>

            {/* Editable 30-Question Sample CSV Downloads */}
            <div className="csv-template-box">
              <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--ink-secondary)', marginBottom: 10 }}>
                엑셀·구글 스프레드시트에서 바로 수정해 쓸 수 있는 30문항 샘플 CSV
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                <a
                  href="./templates/junction-quiz-template.csv"
                  download="분기점-퀴즈-빈양식.csv"
                  className="btn btn-sm btn-outline"
                >
                  <FileIcon size={15} /> 빈 양식 (6예시)
                </a>
                <a
                  href="./templates/junction-sample-science-eco.csv"
                  download="분기점-샘플-과학기후-30문항.csv"
                  className="btn btn-sm btn-outline"
                >
                  <DownloadIcon size={15} /> 과학·기후 (30문항)
                </a>
                <a
                  href="./templates/junction-sample-history-social.csv"
                  download="분기점-샘플-역사사회-30문항.csv"
                  className="btn btn-sm btn-outline"
                >
                  <DownloadIcon size={15} /> 역사·사회 (30문항)
                </a>
                <a
                  href="./templates/junction-sample-logic-general.csv"
                  download="분기점-샘플-상식논리-30문항.csv"
                  className="btn btn-sm btn-outline"
                >
                  <DownloadIcon size={15} /> 상식·논리 (30문항)
                </a>
              </div>

              <div className="csv-col-preview" aria-label="CSV 열 구성 예시">
                <table>
                  <thead>
                    <tr>
                      <th>문제 (필수)</th>
                      <th>정답 (필수)</th>
                      <th>보기1~4 (객관식)</th>
                      <th>난이도 / 주제</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>광합성이 일어나는 세포 소기관은?</td>
                      <td><strong>엽록체</strong></td>
                      <td>엽록체 | 미토콘드리아 | 핵 | 리보솜</td>
                      <td>하 / 과학</td>
                    </tr>
                    <tr>
                      <td>지구는 태양 주위를 공전한다.</td>
                      <td><strong>O</strong></td>
                      <td>O | X (보기1에 O, 보기2에 X)</td>
                      <td>하 / 지구과학</td>
                    </tr>
                    <tr>
                      <td>우리나라 최초의 국가는?</td>
                      <td><strong>고조선/단군조선</strong></td>
                      <td>(비워두면 자동 단답 · /로 복수정답)</td>
                      <td>중 / 역사</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <label className="csv-select"
              style={{
                display: 'block',
                border: '2px dashed var(--border-strong)',
                borderRadius: 16,
                padding: '22px 18px',
                textAlign: 'center',
                background: 'var(--surface-ticket)',
                cursor: 'pointer',
              }}
            >
              <input
                type="file"
                accept=".csv,text/csv"
                aria-label="문제 CSV 파일 선택"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.currentTarget.value = '';
                  if (file) void handleFile(file);
                }}
              />
              <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--ink-primary)' }}>
                CSV 파일 선택 · 적용 전에 먼저 확인해요
              </div>
              <div style={{ fontSize: 14, color: 'var(--ink-secondary)', marginTop: 6 }}>
                필수 열: <code>문제,정답</code> · 선택 열: <code>보기1~4,난이도,주제,해설</code>
              </div>
              <div style={{ fontSize: 14, color: '#066E50', fontWeight: 700, marginTop: 4 }}>
                권장 최소 문항 수: 30문항 (5라운드 2인 1조 페어 기준 · 중복 출제 방지)
              </div>
            </label>

            <div role="status" aria-live="polite" className="csv-status">{status}</div>
            {upload && preview && (
              <section className="csv-check" aria-label="업로드할 문제팩 확인" aria-live="polite">
                <div className="csv-check-head">
                  <strong><FileIcon size={17} /> {upload.name}</strong>
                  <span className="badge badge-slate">{preview.encoding}</span>
                </div>
                <p className="csv-counts">
                  <strong>적용 가능 {preview.stats.validCount}문항</strong>
                  <span>객관식 {preview.stats.byType.choice} · OX {preview.stats.byType.ox} · 단답 {preview.stats.byType.short}</span>
                </p>
                {preview.issues.length > 0 && (
                  <div className="csv-issues">
                    <strong><AlertIcon size={17} /> 수정할 곳 {preview.issues.length}건 · 원본 CSV의 줄 번호 기준</strong>
                    <ul tabIndex={0} aria-label="수정할 행">
                      {preview.issues.map((issue, idx) => <li key={idx}>{issue.message}</li>)}
                    </ul>
                  </div>
                )}
                {preview.stats.validCount < 3 ? (
                  <p>최소 3문항이 필요해요. 파일을 수정한 뒤 같은 파일을 다시 선택할 수 있어요.</p>
                ) : preview.stats.validCount < 30 && (
                  <p>5라운드 페어 수업에서는 30문항보다 적으면 같은 문제가 다시 나올 수 있어요.</p>
                )}
                <button
                  type="button"
                  className="btn btn-agree"
                  disabled={preview.stats.validCount < 3}
                  onClick={() => {
                    onApplyCustomCsv(upload.name.replace(/\.csv$/i, '') || '교사 업로드 CSV', upload.text);
                    onClose();
                  }}
                >
                  {preview.issues.length > 0 && preview.stats.validCount >= 3 ? '오류 행 제외 · ' : ''}
                  {preview.stats.validCount}문항 적용하기
                </button>
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
