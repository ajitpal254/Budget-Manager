import React, { useRef, useState } from 'react';
import { apiFetch } from '../api.js';
import { compressReceiptImage } from '../receipt.js';
import { readReceiptText } from '../receiptOcr.js';
import { parseStatementText } from '../statementParser.js';

const MAX_FILES = 6;

const fmt = (n) => n.toLocaleString('en-US', { style: 'currency', currency: 'USD' });

const rowProblem = (r) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date)) return 'date';
  if (!r.description.trim() || r.description.length > 100) return 'description';
  if (!r.category.trim() || r.category.length > 50) return 'category';
  if (!(Number(r.amount) > 0)) return 'amount';
  return null;
};

// Scan a bank/card statement or a bill: images are read on-device (OCR),
// proposed rows are shown for review and edit, and only the rows the user
// keeps are sent to the server. The images themselves are never uploaded.
export default function ScanDocument({ categories, pushToast, onClose, onImported }) {
  const [stage, setStage] = useState('pick'); // pick | reading | review | importing
  const [progress, setProgress] = useState({ file: 0, total: 0, pct: 0 });
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [dateOrder, setDateOrder] = useState('auto');
  const [parsed, setParsed] = useState(null); // { kind, dateOrder, skipped }
  const [rows, setRows] = useState([]);
  const nextId = useRef(0);

  const applyParse = (source, order) => {
    const result = parseStatementText(source, { dateOrder: order });
    setParsed({ kind: result.kind, dateOrder: result.dateOrder, skipped: result.skipped });
    setRows(result.rows.map((r) => ({ ...r, id: nextId.current++, include: true })));
    return result;
  };

  const handleFiles = async (e) => {
    const files = Array.from(e.target.files || []).slice(0, MAX_FILES);
    e.target.value = '';
    if (!files.length) return;
    setError('');
    setStage('reading');
    try {
      const texts = [];
      for (let i = 0; i < files.length; i++) {
        setProgress({ file: i + 1, total: files.length, pct: 0 });
        const blob = await compressReceiptImage(files[i], { maxEdge: 2400, quality: 0.9 });
        texts.push(await readReceiptText(blob, (pct) => setProgress({ file: i + 1, total: files.length, pct })));
      }
      const joined = texts.join('\n');
      setText(joined);
      const result = applyParse(joined, dateOrder);
      if (!result.rows.length) {
        setError("Couldn't find any transactions or a bill total in that image. Try a sharper, straight-on screenshot.");
        setStage('pick');
        return;
      }
      setStage('review');
    } catch (err) {
      console.error('Scan failed:', err);
      setError('Could not read the image. Check your connection (the reader downloads once) and try again.');
      setStage('pick');
    }
  };

  const changeDateOrder = (order) => {
    setDateOrder(order);
    applyParse(text, order); // re-reads the same text; manual edits are replaced
  };

  const update = (id, patch) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const chosen = rows.filter((r) => r.include);
  const invalid = chosen.filter((r) => rowProblem(r));
  const totals = chosen.reduce(
    (t, r) => (rowProblem(r) ? t : { ...t, [r.type]: t[r.type] + Number(r.amount) }),
    { income: 0, expense: 0 }
  );

  const handleImport = async () => {
    setStage('importing');
    try {
      const res = await apiFetch('/api/transactions/import-rows', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rows: chosen.map((r) => ({
            date: r.date, description: r.description.trim(), category: r.category.trim(),
            type: r.type, amount: Number(r.amount)
          }))
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Import failed (${res.status})`);
      pushToast('success', `Imported ${data.imported}${data.duplicates ? `, skipped ${data.duplicates} already in your ledger` : ''}.`);
      onImported();
      onClose();
    } catch (err) {
      console.error('Import failed:', err);
      pushToast('error', err.message || 'Could not import. Check your connection.');
      setStage('review');
    }
  };

  // Minimum widths keep every column readable; the table scrolls sideways on small screens.
  const MIN_WIDTH = { date: 135, description: 190, category: 110, type: 120, amount: 90 };
  const cell = (field) => ({ width: '100%', minWidth: MIN_WIDTH[field] });
  const flag = (r, field) => (r.include && rowProblem(r) === field ? { ...cell(field), outline: '2px solid var(--danger, #ef4444)' } : cell(field));

  return (
    <div className="modal show" role="dialog" aria-modal="true" aria-label="Scan a statement or bill">
      <div className="modal-content glass-card" style={{ maxWidth: '1040px', width: '95%' }}>
        <div className="modal-header">
          <h3>Scan a statement or bill</h3>
          <button className="btn-close" aria-label="Close" onClick={onClose}>&times;</button>
        </div>

        {(stage === 'pick' || stage === 'reading') && (
          <div className="form-group">
            <label htmlFor="scan-files">Screenshot or photo (up to {MAX_FILES} pages)</label>
            <input id="scan-files" type="file" accept="image/*" multiple onChange={handleFiles} disabled={stage === 'reading'} />
            <small style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
              Images are read on your device and never uploaded. You review every transaction before anything is saved.
            </small>
            {stage === 'reading' && (
              <div aria-live="polite" style={{ marginTop: '0.75rem' }}>
                <small>Reading page {progress.file} of {progress.total}… {progress.pct}%</small>
                <div role="progressbar" aria-valuenow={progress.pct} aria-valuemin={0} aria-valuemax={100}
                  style={{ height: '4px', borderRadius: '2px', background: 'rgba(255,255,255,0.12)', marginTop: '0.25rem', overflow: 'hidden' }}>
                  <div style={{ height: '100%', width: `${progress.pct}%`, background: 'var(--accent, #4f8cff)', transition: 'width 0.2s' }} />
                </div>
              </div>
            )}
            {error && <p role="alert" className="text-danger" style={{ marginTop: '0.75rem' }}>{error}</p>}
          </div>
        )}

        {(stage === 'review' || stage === 'importing') && parsed && (
          <>
            <p style={{ margin: '0 0 0.75rem' }}>
              {parsed.kind === 'bill'
                ? 'This looks like a bill. Check the details below.'
                : `Found ${rows.length} transaction${rows.length === 1 ? '' : 's'}. Fix anything the reader got wrong and untick rows you do not want.`}
              {parsed.skipped > 0 && ` ${parsed.skipped} line${parsed.skipped === 1 ? '' : 's'} had no readable amount and ${parsed.skipped === 1 ? 'was' : 'were'} left out.`}
            </p>
            {parsed.kind === 'statement' && (
              <div className="form-group" style={{ maxWidth: '22rem' }}>
                <label htmlFor="scan-order">Numeric dates are</label>
                <select id="scan-order" value={dateOrder} onChange={(e) => changeDateOrder(e.target.value)}>
                  <option value="auto">Auto-detect ({parsed.dateOrder === 'dmy' ? 'DD/MM' : 'MM/DD'})</option>
                  <option value="mdy">MM/DD (month first)</option>
                  <option value="dmy">DD/MM (day first)</option>
                </select>
                <small style={{ color: 'var(--text-muted)' }}>Changing this re-reads the page and discards your edits.</small>
              </div>
            )}
            <div className="table-responsive" style={{ maxHeight: '50vh', overflow: 'auto' }}>
              <table className="data-table">
                <thead>
                  <tr><th>Keep</th><th>Date</th><th>Description</th><th>Category</th><th>Type</th><th>Amount</th></tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id} style={r.include ? undefined : { opacity: 0.45 }}>
                      <td><input type="checkbox" checked={r.include} aria-label={`Keep ${r.description}`} onChange={(e) => update(r.id, { include: e.target.checked })} /></td>
                      <td><input type="date" value={r.date} aria-label="Date" style={flag(r, 'date')} onChange={(e) => update(r.id, { date: e.target.value })} /></td>
                      <td><input type="text" value={r.description} maxLength={100} aria-label="Description" style={flag(r, 'description')} onChange={(e) => update(r.id, { description: e.target.value })} /></td>
                      <td><input type="text" list="scan-categories" value={r.category} maxLength={50} aria-label="Category" style={flag(r, 'category')} onChange={(e) => update(r.id, { category: e.target.value })} /></td>
                      <td>
                        <select value={r.type} aria-label="Type" style={cell('type')} onChange={(e) => update(r.id, { type: e.target.value })}>
                          <option value="expense">Expense</option>
                          <option value="income">Income</option>
                        </select>
                      </td>
                      <td><input type="number" step="0.01" min="0.01" value={r.amount} aria-label="Amount" style={flag(r, 'amount')} onChange={(e) => update(r.id, { amount: e.target.value })} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <datalist id="scan-categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
            </div>
            <p style={{ margin: '0.75rem 0 0' }} aria-live="polite">
              {chosen.length} selected · expenses {fmt(totals.expense)} · income {fmt(totals.income)}
              {invalid.length > 0 && <span className="text-danger"> · fix the {invalid.length} highlighted row{invalid.length === 1 ? '' : 's'}</span>}
            </p>
            <div className="modal-footer">
              <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
              <button type="button" className="btn btn-primary" onClick={handleImport}
                disabled={stage === 'importing' || chosen.length === 0 || invalid.length > 0}>
                {stage === 'importing' ? 'Importing…' : `Import ${chosen.length}`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
