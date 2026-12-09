import React, { useState } from 'react';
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

export const CsvUploadModal: React.FC<CsvUploadModalProps> = ({
  open,
  currentPackName,
  onClose,
  onApplySample,
  onApplyCustomCsv,
}) => {
  const [customName, setCustomName] = useState('');
  const [customText, setCustomText] = useState('');
  const [preview, setPreview] = useState<CsvParseResult | null>(null);

  if (!open) return null;

  const handleFile = async (file: File) => {
    const buf = new Uint8Array(await file.arrayBuffer());
    const { text, encoding } = decodeCsvBytes(buf);
    const parsed = parseCsvText(text, encoding);
    setCustomName(file.name.replace(/\.csv$/i, ''));
    setCustomText(text);
    setPreview(parsed);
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
        className="modal-panel fx-float-in"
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

        <div style={{ padding: 26, display: 'flex', flexDirection: 'column', gap: 22 }}>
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
          <div style={{ borderTop: '1.5px dashed var(--border-strong)', paddingTop: 20, display: 'grid', gap: 14 }}>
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
                      <td>(비워두면 자동 OX)</td>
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

            <label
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
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFile(file);
                }}
              />
              <div style={{ fontWeight: 800, fontSize: 16, color: 'var(--ink-primary)' }}>
                작성한 CSV 파일을 클릭해서 업로드하세요
              </div>
              <div style={{ fontSize: 14, color: 'var(--ink-secondary)', marginTop: 6 }}>
                필수 열: <code>문제,정답</code> · 선택 열: <code>보기1~4,난이도,주제,해설</code>
              </div>
              <div style={{ fontSize: 14, color: '#066E50', fontWeight: 700, marginTop: 4 }}>
                권장 최소 문항 수: 30문항 (5라운드 2인 1조 페어 기준 · 중복 출제 방지)
              </div>
            </label>

            {preview && (
              <div
                style={{
                  marginTop: 14,
                  padding: 16,
                  borderRadius: 14,
                  background: '#FFFFFF',
                  border: '1.5px solid var(--border-light)',
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
                  <span className="badge badge-dark">{preview.encoding}</span>
                  <span className="badge badge-green">유효 문항 {preview.stats.validCount}개</span>
                  <span className="badge badge-slate">
                    객관식 {preview.stats.byType.choice} · OX {preview.stats.byType.ox} · 단답 {preview.stats.byType.short}
                  </span>
                  {preview.issues.length > 0 && (
                    <span className="badge badge-red">오류 행 {preview.issues.length}건</span>
                  )}
                </div>

                {preview.stats.validCount < 30 && (
                  <div
                    style={{
                      marginTop: 10,
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: '#FDF4DC',
                      border: '1px solid #E6C477',
                      color: '#6A4205',
                      fontSize: 14,
                      fontWeight: 700,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <AlertIcon size={17} color="#B45309" />
                    <span>권장 문항 수(30문항)보다 적어요 ({preview.stats.validCount}문항). 5라운드 페어 수업 중 일부 문항이 재사용될 수 있어요.</span>
                  </div>
                )}

                {preview.issues.length > 0 && (
                  <ul style={{ margin: '10px 0 0', paddingLeft: 18, fontSize: 13.5, color: 'var(--accent-crimson-ink)' }}>
                    {preview.issues.slice(0, 6).map((iss, idx) => (
                      <li key={idx}>{iss.message}</li>
                    ))}
                  </ul>
                )}

                <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    className="btn btn-agree"
                    disabled={preview.stats.validCount < 3}
                    onClick={() => {
                      onApplyCustomCsv(customName || '교사 업로드 CSV', customText);
                      onClose();
                    }}
                  >
                    이 CSV ({preview.stats.validCount}문항) 적용하기
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
