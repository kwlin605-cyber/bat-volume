/* Keep the API executable owner-only. The anonymous web app exposes just doGet. */
const woodTab_ = ['木料設定', ['版本', '更新順序', '木料資料']]
const volumeTab_ = ['體積', ['體積編號', '體積 cm³（原始精度）']]
const recordTab_ = ['秤重紀錄', ['紀錄編號', '時間 ms', '木料版本', '階段', '原料 g', '加工後 g', '體積編號']]
const woodFields_ = ['id', 'name', 'diameterCm', 'lengthCm', 'weightErrorPercent', 'wholeAllowanceMm', 'trimmedAllowanceMm', 'insetPercent', 'referenceDensity', 'weightG']

function book_() {
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID')
  if (!id) throw Error('SPREADSHEET_ID')
  return SpreadsheetApp.openById(id.trim())
}
function tab_(book, spec, create) {
  let sheet = book.getSheetByName(spec[0])
  if (!sheet && create) sheet = book.insertSheet(spec[0])
  if (!sheet) return null
  if (!sheet.getLastRow()) {
    if (!create) return null
    sheet.getRange(1, 1, 1, spec[1].length).setValues([spec[1]])
  }
  const headers = sheet.getRange(1, 1, 1, spec[1].length).getValues()[0]
  if (JSON.stringify(headers) !== JSON.stringify(spec[1])) throw Error('分頁格式不符：' + spec[0])
  return sheet
}
function rows_(sheet, width) {
  const count = sheet ? sheet.getLastRow() - 1 : 0
  return count > 0 ? sheet.getRange(2, 1, count, width).getValues() : []
}
function locked_(work) {
  const lock = LockService.getScriptLock()
  lock.waitLock(15000)
  try { return work() } finally { try { SpreadsheetApp.flush() } finally { lock.releaseLock() } }
}
function positive_(n) { return Number.isFinite(n) && n > 0 }
function profile_(input) {
  const p = {}
  woodFields_.forEach(key => { p[key] = input[key] })
  if (typeof p.id !== 'string' || !p.id || typeof p.name !== 'string' || !p.name.trim() ||
    !positive_(p.diameterCm) || !positive_(p.lengthCm) || !Number.isFinite(p.weightErrorPercent) || p.weightErrorPercent <= -100 ||
    ![p.weightG, p.referenceDensity].every(n => n === null || positive_(n))) throw Error('無效木料')
  if (p.wholeAllowanceMm == null) p.wholeAllowanceMm = 0
  if (p.trimmedAllowanceMm == null) p.trimmedAllowanceMm = 0
  if (p.insetPercent == null) p.insetPercent = 3
  if (![p.wholeAllowanceMm,p.trimmedAllowanceMm,p.insetPercent].every(n => Number.isFinite(n) && n >= 0) || p.insetPercent > 50) throw Error('無效預留')
  return p
}
function versions_(sheet) {
  return rows_(sheet, 3).map(([version, sequence, json], index) => {
    if (!version || !positive_(sequence)) throw Error('無效木料版本')
    return {version, sequence, profile:profile_(JSON.parse(json)), row:index+2}
  })
}
function current_(versions) {
  const latest = new Map()
  for (const entry of versions) {
    const old = latest.get(entry.profile.id)
    if (!old || old.sequence < entry.sequence) latest.set(entry.profile.id, entry)
  }
  return [...latest.values()].map(({version,profile}) => ({version,profile}))
}
function readMaterials() {
  return current_(versions_(tab_(book_(), woodTab_, false)))
}
function doGet() {
  // Fixed allow-list: this handler never reads a weighing or volume tab.
  return ContentService.createTextOutput(JSON.stringify({ schema:1, materials:readMaterials() }))
    .setMimeType(ContentService.MimeType.JSON)
}
function writeMaterial(profile, expected) {
  const p = profile_(profile)
  return locked_(() => {
    const sheet = tab_(book_(), woodTab_, true)
    const versions = versions_(sheet), list = current_(versions)
    const existing = list.find(r => r.profile.id === p.id)
    const json = JSON.stringify(p)
    if (existing && JSON.stringify(existing.profile) === json) return {saved:existing}
    if ((existing ? existing.version : null) !== expected || list.some(r => r.profile.id !== p.id && r.profile.name === p.name)) return {conflict:true}
    const previous = versions.find(r => JSON.stringify(r.profile) === json)
    const version = previous ? previous.version : Utilities.getUuid()
    const sequence = versions.reduce((n,r) => Math.max(n,r.sequence),0)+1
    sheet.getRange(previous ? previous.row : sheet.getLastRow()+1,1,1,3).setValues([[version,sequence,json]])
    return {saved:{version,profile:p}}
  })
}
function saveWeighings(request) {
  if (!request || !/^[a-f0-9-]{36}$/i.test(request.id) || !Array.isArray(request.entries) || !request.entries.length || request.entries.length > 4) throw Error('無效秤重')
  for (const e of request.entries) {
    if (!['whole','trimmed'].includes(e.stage) || ![e.rawG,e.processedG,e.volumeCm3].every(positive_)) throw Error('無效秤重')
  }
  return locked_(() => {
    const book = book_(), woods = versions_(tab_(book,woodTab_,false))
    if (!woods.some(w => w.version === request.version)) throw Error('找不到當時木料版本')
    const volumes = tab_(book,volumeTab_,true), records = tab_(book,recordTab_,true)
    const knownVolumes = new Map(rows_(volumes,2).map(([id,value]) => [value,id]))
    const known = new Map(rows_(records,7).filter(r => String(r[0]).startsWith(request.id + '/')).map(r => [r[0],r]))
    if (known.size && known.size !== request.entries.length) throw Error('紀錄筆數不符')
    const add = [], newVolumes = [], timestamp = Date.now()
    request.entries.forEach((e,i) => {
      // Prefix keeps Sheets from rounding the numeric lookup key.
      const volumeKey = 'cm3:' + e.volumeCm3
      let volumeId = knownVolumes.get(volumeKey)
      if (!volumeId) { volumeId = Utilities.getUuid(); knownVolumes.set(volumeKey,volumeId); newVolumes.push([volumeId,volumeKey]) }
      const id = request.id + '/' + i
      const values = [request.version,e.stage,e.rawG,e.processedG,volumeId]
      const previous = known.get(id)
      if (previous && JSON.stringify(previous.slice(2)) !== JSON.stringify(values)) throw Error('紀錄編號重複')
      if (!previous) add.push([id,timestamp,...values])
    })
    if (newVolumes.length) volumes.getRange(volumes.getLastRow()+1,1,newVolumes.length,2).setValues(newVolumes)
    if (add.length) records.getRange(records.getLastRow()+1,1,add.length,7).setValues(add)
    return {id:request.id,count:request.entries.length}
  })
}
function readWeighings(before) {
  const book = book_(), records = tab_(book,recordTab_,false)
  if (!records || records.getLastRow()<2) return {items:[],before:null}
  const end = Math.min(records.getLastRow(), before == null ? records.getLastRow() : Number(before)-1)
  if (!Number.isInteger(end) || end<2) return {items:[],before:null}
  const start = Math.max(2,end-24)
  const woods = new Map(versions_(tab_(book,woodTab_,false)).map(v => [v.version,v.profile]))
  const volumes = new Map(rows_(tab_(book,volumeTab_,false),2).map(([id,value]) => [id,Number(value.slice(4))]))
  const items = records.getRange(start,1,end-start+1,7).getValues().reverse().map(([id,time,version,stage,rawG,processedG,v]) => {
    const {name,diameterCm,lengthCm} = woods.get(version)
    return {id,time,wood:{name,diameterCm,lengthCm},stage,rawG,processedG,volumeCm3:volumes.get(v)}
  })
  return {items,before:start>2 ? start : null}
}
