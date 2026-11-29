import { SettingsDialog } from '../features/batch/settings-dialog'
import { Button } from './ui/button'
import { text } from '../i18n/zh-TW'
import { materialValue, type WoodDifference } from '../domain/material-sync'

interface Props {
  items: WoodDifference[]
  empty: boolean
  busy: boolean
  dismiss: () => void
  decide: (choices: { item: WoodDifference; useLocal: boolean }[]) => void
}
export function MaterialSyncReview({ items, empty, busy, dismiss, decide }: Props) {
  return <SettingsDialog title={text.syncReview} onDismiss={dismiss}>
    {empty ? <>
      <p>{text.importWoods(items.length)}</p>
      <Button disabled={busy} onClick={() => decide(items.map(item => ({ item, useLocal: true })))}>{text.importAll}</Button>
    </> : items.map(item => <section className="wood-compare" key={item.local.id}>
      <h3>{item.local.name}</h3>
      {item.remote ? <table><thead><tr><th aria-label={text.syncReview}></th><th>{text.localVersion}</th><th>{text.cloudVersion}</th></tr></thead>
        <tbody>{item.fields.map(field => <tr key={field}><th>{text.materialConflictLabels[field]}</th>
          <td>{materialValue(item.local, field) ?? text.missingValue}</td><td>{materialValue(item.remote!.profile, field) ?? text.missingValue}</td></tr>)}</tbody></table>
        : <p>{text.onlyLocal}</p>}
      <div className="material-actions"><Button disabled={busy} onClick={() => decide([{ item, useLocal: true }])}>{item.remote ? text.keepLocal : text.addCloudWood}</Button>
        {item.remote && <Button variant="outline" disabled={busy} onClick={() => decide([{ item, useLocal: false }])}>{text.keepCloud}</Button>}
      </div>
    </section>)}
    <div className="material-actions"><Button variant="outline" onClick={dismiss}>{text.later}</Button></div>
  </SettingsDialog>
}
