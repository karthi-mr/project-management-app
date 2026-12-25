import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft, Check, FileSpreadsheet, FileUp, Info, LayoutGrid } from 'lucide-react'
import { api, getToken, notifyChanged } from '../api'
import { Field, Modal, Spinner } from '../ui'

/* Bring existing work into Trackly from Excel, CSV, Jira or Trello in three steps:
 * 1. choose the file and the project, 2. check how its columns map, 3. import. */

const SOURCES = [
  { key: 'excel', icon: FileSpreadsheet, title: 'Excel or CSV', how: 'Any sheet with one task per row and the column names in the first row (Excel, Google Sheets, Asana, Monday, …).' },
  { key: 'jira', icon: FileUp, title: 'Jira', how: 'In Jira: Filters → search all issues in the project → Export → Export Excel CSV (all fields). Epics become features and sprints become milestones.' },
  { key: 'trello', icon: LayoutGrid, title: 'Trello', how: 'In Trello: open the board menu → Print, export and share → Export as JSON. Lists become statuses and checklists become sub-tasks.' },
]

const SOURCE_LABEL = { excel: 'Excel', csv: 'CSV', jira: 'Jira', trello: 'Trello' }

export default function ImportWizard({ projects, projectId, onClose, allowNew = false }) {
  const navigate = useNavigate()
  const fileRef = useRef(null)
  const [step, setStep] = useState(1)
  const [file, setFile] = useState(null)
  const [target, setTarget] = useState(projectId ? String(projectId) : projects[0] ? String(projects[0].id) : 'new')
  const [newName, setNewName] = useState('')
  const [newKey, setNewKey] = useState('')
  const [preview, setPreview] = useState(null)
  const [mapping, setMapping] = useState({})
  const [statuses, setStatuses] = useState({})
  const [people, setPeople] = useState({})
  const [options, setOptions] = useState({ day_first: true, epics_as_features: true, add_members: true })
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!newName && file) setNewName(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 60))
  }, [file]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const words = newName.trim().split(/\s+/).filter(Boolean)
    setNewKey((words.length > 1 ? words.map((w) => w[0]).join('') : newName.replace(/[^A-Za-z0-9]/g, '')).toUpperCase().slice(0, 5))
  }, [newName])

  const readFile = async () => {
    setError('')
    setBusy(true)
    try {
      const params = new URLSearchParams({ name: file.name })
      if (target !== 'new') params.set('project_id', target)
      const res = await fetch(`/api/import/preview?${params}`, {
        method: 'POST', headers: { Authorization: `Bearer ${getToken()}`, 'Content-Type': 'application/octet-stream' }, body: file,
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'The file could not be read')
      setPreview(body)
      setMapping(body.mapping)
      setStatuses(body.status_guess)
      setPeople(body.people_guess)
      setStep(2)
    } catch (err) {
      setError(err.message)
    }
    setBusy(false)
  }

  const valuesOf = (column) => (column && preview?.values[column]) || []
  const statusValues = valuesOf(mapping.status)
  const peopleValues = useMemo(() => {
    const out = []
    for (const v of valuesOf(mapping.assignee)) for (const part of v.split(',')) if (part.trim() && !out.includes(part.trim())) out.push(part.trim())
    return out
  }, [preview, mapping.assignee]) // eslint-disable-line react-hooks/exhaustive-deps
  const statusLabel = (key) => preview?.statuses.find((s) => s.key === key)?.label || key

  const runImport = async () => {
    setError('')
    setBusy(true)
    try {
      let pid = target
      if (target === 'new') {
        const created = await api('/projects', { method: 'POST', body: { name: newName.trim(), key: newKey.trim() } })
        pid = created.id
      }
      const done = await api(`/projects/${pid}/import`, { method: 'POST', body: { upload: preview.upload, mapping, statuses, people, ...options } })
      setResult({ ...done, projectId: pid })
      setStep(3)
      notifyChanged()
    } catch (err) {
      setError(err.message)
    }
    setBusy(false)
  }

  const sample = preview?.sample.slice(0, 5) || []
  const show = (row, field) => (mapping[field] ? row[mapping[field]] : '')

  return (
    <Modal title={step === 3 ? 'Import finished' : 'Import work'} onClose={onClose} size="lg">
      {step === 1 && (
        <>
          <div className="modal-body stack">
            <div className="import-sources">
              {SOURCES.map((s) => (
                <div className="import-source" key={s.key}>
                  <s.icon size={18} />
                  <div><b>{s.title}</b><div className="small muted">{s.how}</div></div>
                </div>
              ))}
            </div>
            {error && <div className="form-error">{error}</div>}
            <Field label="File" hint="Excel (.xlsx), CSV or a Trello .json export, up to 10 MB and 5,000 rows.">
              <div className="row row-wrap" style={{ gap: 8 }}>
                <button type="button" className="btn" onClick={() => fileRef.current?.click()}><FileUp size={15} /> {file ? 'Choose another file' : 'Choose a file'}</button>
                {file && <span className="small"><b>{file.name}</b></span>}
              </div>
              <input ref={fileRef} type="file" hidden accept=".xlsx,.csv,.txt,.json" onChange={(e) => { setFile(e.target.files[0] || null); setError('') }} aria-label="File to import" />
            </Field>
            <Field label="Import into">
              <select className="select" value={target} onChange={(e) => setTarget(e.target.value)} aria-label="Import into">
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                {allowNew && <option value="new">A new project…</option>}
              </select>
            </Field>
            {target === 'new' && (
              <div className="form-grid">
                <Field label="New project name"><input className="input" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={120} /></Field>
                <Field label="Key" hint="Starts every issue number, e.g. SHOP-12"><input className="input mono" value={newKey} onChange={(e) => setNewKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10))} /></Field>
              </div>
            )}
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
            <button type="button" className="btn btn-primary" disabled={!file || busy || (target === 'new' && (!newName.trim() || newKey.length < 2))} onClick={readFile}>
              {busy ? <Spinner /> : 'Next: check the columns'}
            </button>
          </div>
        </>
      )}

      {step === 2 && preview && (
        <>
          <div className="modal-body stack">
            <div className="callout"><Info size={16} /><span>
              Read <b>{preview.total}</b> {preview.total === 1 ? 'row' : 'rows'} from {SOURCE_LABEL[preview.source]}{preview.board ? ` board “${preview.board}”` : ''}.
              {' '}Check what each column becomes; the suggestions are already filled in.
            </span></div>
            {error && <div className="form-error">{error}</div>}
            <div className="import-mapping">
              {Object.entries(preview.fields).map(([field, label]) => (
                <Field key={field} label={label + (field === 'title' ? ' *' : '')}>
                  <select className="select input-sm" value={mapping[field] || ''} onChange={(e) => setMapping({ ...mapping, [field]: e.target.value || null })} aria-label={`Column for ${label}`}>
                    <option value="">— not imported —</option>
                    {preview.columns.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </Field>
              ))}
            </div>

            {statusValues.length > 0 && (
              <div>
                <div className="section-title">Statuses</div>
                <div className="import-pairs">
                  {statusValues.map((v) => (
                    <label key={v} className="import-pair"><span className="truncate">{v}</span><span className="faint">→</span>
                      <select className="select input-sm" value={statuses[v] || ''} onChange={(e) => setStatuses({ ...statuses, [v]: e.target.value })} aria-label={`Status for ${v}`}>
                        {preview.statuses.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
              </div>
            )}

            {peopleValues.length > 0 && (
              <div>
                <div className="section-title">People</div>
                <div className="import-pairs">
                  {peopleValues.map((v) => (
                    <label key={v} className="import-pair"><span className="truncate">{v}</span><span className="faint">→</span>
                      <select className="select input-sm" value={people[v] ?? ''} onChange={(e) => setPeople({ ...people, [v]: e.target.value ? Number(e.target.value) : null })} aria-label={`Person for ${v}`}>
                        <option value="">Unassigned</option>
                        {preview.people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                      </select>
                    </label>
                  ))}
                </div>
                <span className="hint">People not yet in Trackly stay unassigned; add them under Users first to keep their tasks with them.</span>
              </div>
            )}

            <div className="stack" style={{ gap: 4 }}>
              <label className="opt-row"><input type="checkbox" checked={options.day_first} onChange={(e) => setOptions({ ...options, day_first: e.target.checked })} /> Dates like 03/04/2027 mean 3 April (day first)</label>
              {mapping.type && <label className="opt-row"><input type="checkbox" checked={options.epics_as_features} onChange={(e) => setOptions({ ...options, epics_as_features: e.target.checked })} /> Turn epics into features, with their tasks under them</label>}
              {mapping.assignee && <label className="opt-row"><input type="checkbox" checked={options.add_members} onChange={(e) => setOptions({ ...options, add_members: e.target.checked })} /> Add assigned people to the project if they are not in it yet</label>}
            </div>

            <div>
              <div className="section-title">Preview</div>
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th>Title</th><th>Status</th><th>Assignee</th><th>Due</th><th>Feature</th></tr></thead>
                  <tbody>
                    {sample.map((row, n) => (
                      <tr key={n}>
                        <td className="truncate" style={{ maxWidth: 260 }}>
                          {show(row, 'title') || <span className="faint">(no title — skipped)</span>}
                          {options.epics_as_features && mapping.type && /epic/i.test(show(row, 'type')) && <span className="tag" style={{ marginLeft: 6 }}>becomes a feature</span>}
                        </td>
                        <td>{mapping.status ? statusLabel(statuses[show(row, 'status')] || '') || '—' : '—'}</td>
                        <td>{(() => { const id = people[(show(row, 'assignee') || '').split(',')[0].trim()]; return preview.people.find((p) => p.id === id)?.full_name || '—' })()}</td>
                        <td>{show(row, 'due_date') || '—'}</td>
                        <td className="truncate" style={{ maxWidth: 160 }}>{show(row, 'feature') || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-ghost" onClick={() => setStep(1)}><ArrowLeft size={14} /> Back</button>
            <button type="button" className="btn btn-primary" disabled={!mapping.title || busy} onClick={runImport}>
              {busy ? <Spinner /> : `Import ${preview.total} ${preview.total === 1 ? 'row' : 'rows'}`}
            </button>
          </div>
        </>
      )}

      {step === 3 && result && (
        <>
          <div className="modal-body stack">
            <div className="import-done"><Check size={20} /> <b>Imported {result.issues} {result.issues === 1 ? 'issue' : 'issues'}</b>
              {result.features > 0 && `, ${result.features} ${result.features === 1 ? 'feature' : 'features'}`}
              {result.milestones > 0 && ` and ${result.milestones} ${result.milestones === 1 ? 'milestone' : 'milestones'}`}.
            </div>
            {result.members_added.length > 0 && <div className="small">Added to the project: {result.members_added.join(', ')}.</div>}
            {result.unassigned.length > 0 && <div className="small muted">Left unassigned (not found in Trackly): {result.unassigned.slice(0, 10).join(', ')}{result.unassigned.length > 10 ? ' and more' : ''}.</div>}
            {result.skipped.length > 0 && <div className="small muted">Skipped {result.skipped.length} {result.skipped.length === 1 ? 'row' : 'rows'} without a title (rows {result.skipped.slice(0, 8).map((s) => s.row).join(', ')}{result.skipped.length > 8 ? ', …' : ''}).</div>}
          </div>
          <div className="modal-footer">
            <button type="button" className="btn btn-ghost" onClick={onClose}>Close</button>
            <button type="button" className="btn btn-primary" onClick={() => { onClose(); navigate(`/projects/${result.projectId}?tab=list`) }}>Open the project</button>
          </div>
        </>
      )}
    </Modal>
  )
}
