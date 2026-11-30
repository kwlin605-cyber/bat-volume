/* Keep the API executable owner-only. The anonymous web app exposes just doGet. */
const woodTab_ = ['木料設定', ['名稱', '直徑（cm）', '長度（cm）', '參考密度（g/cm³）', '估算誤差（%）', '挑料內縮（%）', '下機整支預留（mm）', '粗磨切端後預留（mm）', '木料編號']]
const specTab_ = ['秤重用木料', ['木料編號', '當時直徑（cm）', '當時長度（cm）', '規格編號', '', '已刪除木料編號', '最後名稱']]
const volumeTab_ = ['體積', ['加工後體積（cm³）', '體積編號']]
const recordTab_ = ['秤重紀錄', ['秤重時間', '原料實重（g）', '下機整支實重（g）', '粗磨切端後實重（g）', '木料規格編號', '下機整支體積編號', '粗磨切端後體積編號', '紀錄編號']]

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
function rows_(sheet, width, column = 1) {
  const count = sheet ? sheet.getLastRow() - 1 : 0
  const rows = count > 0 ? sheet.getRange(2, column, count, width).getValues() : []
  while (rows.length && rows[rows.length - 1].every(value => value === '')) rows.pop()
  return rows
}
function locked_(work) {
  const lock = LockService.getScriptLock()
  lock.waitLock(15000)
  try { return work() } finally { try { SpreadsheetApp.flush() } finally { lock.releaseLock() } }
}
function positive_(n) { return Number.isFinite(n) && n > 0 }

// Sheets rounds numeric cells to 15 significant digits. Keep longer values as
// plain decimal text so comparing volumes after a retry uses the original value.
function writeRows_(sheet, row, data, column = 1) {
  if (!data.length) return
  const capacity = sheet.getMaxRows()
  const needed = row + data.length - 1
  if (needed > capacity) sheet.insertRowsAfter(capacity, needed - capacity)
  const range = sheet.getRange(row, column, data.length, data[0].length)
  const cells = data.map(values => values.map(v =>
    typeof v === 'number' && Number(v.toPrecision(15)) !== v ? String(v) : v))
  range.setNumberFormats(cells.map(values => values.map(v =>
    v instanceof Date ? 'yyyy-mm-dd hh:mm:ss' : typeof v === 'string' ? '@' : 'General')))
  range.setValues(cells.map(values => values.map(v =>
    typeof v === 'string' && /^[=']/.test(v) ? "'" + v : v)))
}
function settings_(input) {
  const { name, diameterCm, lengthCm, referenceDensity, weightErrorPercent, id } = input
  const insetPercent = input.insetPercent ?? 3
  const wholeAllowanceMm = input.wholeAllowanceMm ?? 0
  const trimmedAllowanceMm = input.trimmedAllowanceMm ?? 0
  if (typeof id !== 'string' || !id || typeof name !== 'string' || !name.trim() ||
    !positive_(diameterCm) || !positive_(lengthCm) || !positive_(Math.PI * (diameterCm / 2) ** 2 * lengthCm) ||
    !(referenceDensity === null || positive_(referenceDensity)) ||
    !Number.isFinite(weightErrorPercent) || weightErrorPercent <= -100 ||
    ![insetPercent, wholeAllowanceMm, trimmedAllowanceMm].every(n => Number.isFinite(n) && n >= 0) || insetPercent > 50) throw Error('無效木料')
  return { name, diameterCm, lengthCm, referenceDensity, weightErrorPercent, insetPercent, wholeAllowanceMm, trimmedAllowanceMm, id }
}
function version_(profile) {
  const hash = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(profile), Utilities.Charset.UTF_8)
  return Utilities.base64EncodeWebSafe(hash)
}
function woodRows_(sheet) {
  return rows_(sheet, 9).map(([name, diameter, length, density, error, inset, whole, trimmed, id]) => {
    const numeric = n => n === '' ? NaN : Number(n)
    const profile = settings_({ name, id, diameterCm:numeric(diameter), lengthCm:numeric(length),
      referenceDensity:density === '' ? null : numeric(density), weightErrorPercent:numeric(error),
      insetPercent:numeric(inset), wholeAllowanceMm:numeric(whole), trimmedAllowanceMm:numeric(trimmed) })
    return {profile, version:version_(profile)}
  })
}
function readMaterialsV2() {
  return woodRows_(tab_(book_(), woodTab_, false))
}
function doGet() {
  return ContentService.createTextOutput(JSON.stringify({schema:2, materials:readMaterialsV2()}))
    .setMimeType(ContentService.MimeType.JSON)
}
function writableBook_() {
  const book = book_()
  // Check existing headers before creating any missing tabs. Old layouts stay intact.
  const tabs = [woodTab_, recordTab_, specTab_, volumeTab_]
  const existing = tabs.map(spec => tab_(book, spec, false))
  const [woods, records, specs, volumes] = tabs.map((spec,i) => existing[i] || tab_(book,spec,true))
  return { woods, specs, volumes, records }
}
function writeMaterialV2(input, expected) {
  const profile = settings_(input)
  const version = version_(profile)
  return locked_(() => {
    const {woods, specs} = writableBook_()
    if (rows_(specs, 2, 6).some(([id]) => id === profile.id)) return {deleted:true}
    const list = woodRows_(woods)
    const index = list.findIndex(w => w.profile.id === profile.id)
    const existing = list[index]
    if (existing && existing.version === version) return {saved:existing}
    if ((existing ? existing.version : null) !== expected ||
      list.some(w => w.profile.id !== profile.id && w.profile.name === profile.name)) return {conflict:true}
    writeRows_(woods, existing ? index + 2 : woods.getLastRow() + 1, [[profile.name, profile.diameterCm, profile.lengthCm,
      profile.referenceDensity ?? '', profile.weightErrorPercent, profile.insetPercent, profile.wholeAllowanceMm, profile.trimmedAllowanceMm, profile.id]])
    return {saved:{profile,version}}
  })
}
function deleteMaterial(id, expected, localName) {
  if (typeof id !== 'string' || !id || typeof localName !== 'string' || !localName.trim()) throw Error('無效木料')
  return locked_(() => {
    const {woods, specs} = writableBook_()
    const active = woodRows_(woods)
    const index = active.findIndex(w => w.profile.id === id)
    const current = active[index]
    const archived = rows_(specs, 2, 6)
    const alreadyArchived = archived.some(([key]) => key === id)
    if (!alreadyArchived && (current?.version ?? null) !== expected) return {conflict:true}
    if (!alreadyArchived) {
      writeRows_(specs, archived.length + 2, [[id, current?.profile.name ?? localName]], 6)
      SpreadsheetApp.flush()
    }
    if (current) woods.deleteRow(index + 2)
    return {deleted:true}
  })
}
function validateSubmission_(request) {
  if (!request || !/^[a-f0-9-]{36}$/i.test(request.id) || !Number.isSafeInteger(request.time) || !positive_(request.time) ||
    !Number.isFinite(new Date(request.time).getTime()) || !Array.isArray(request.entries) || !request.entries.length || request.entries.length > 4) throw Error('無效秤重')
  const wood = request.wood
  if (!wood || typeof wood.materialId !== 'string' || !wood.materialId || !positive_(wood.diameterCm) || !positive_(wood.lengthCm)) throw Error('無效木料規格')
  for (const e of request.entries) {
    if (!e || !positive_(e.rawG) || !(e.whole || e.trimmed) ||
      ![e.whole,e.trimmed].every(s => s === null || (s && positive_(s.weightG) && positive_(s.volumeCm3)))) throw Error('無效秤重')
  }
}
function saveWeighingsV2(request) {
  validateSubmission_(request)
  return locked_(() => {
    const {woods, specs, volumes, records} = writableBook_()
    const {materialId, diameterCm, lengthCm} = request.wood
    if (!woodRows_(woods).some(w => w.profile.id === materialId) && !rows_(specs,2,6).some(([id]) => id === materialId)) throw Error('找不到木料')
    const specifications = rows_(specs,4)
    const spec = specifications.find(r => r[0] === materialId && Number(r[1]) === diameterCm && Number(r[2]) === lengthCm)
    const specId = spec ? spec[3] : Utilities.getUuid()
    const knownVolumes = new Map(rows_(volumes,2).map(([value,id]) => [Number(value),id]))
    const newVolumes = []
    function volumeId(stage) {
      if (!stage) return ''
      if (!knownVolumes.has(stage.volumeCm3)) {
        const id = Utilities.getUuid()
        knownVolumes.set(stage.volumeCm3,id)
        newVolumes.push([stage.volumeCm3,id])
      }
      return knownVolumes.get(stage.volumeCm3)
    }
    const data = request.entries.map((e,i) => [new Date(request.time), e.rawG, e.whole?.weightG ?? '', e.trimmed?.weightG ?? '',
      specId, volumeId(e.whole), volumeId(e.trimmed), request.id + '/' + i])
    // One contiguous write per submission. On retry verify all stored weights and references.
    const count = records.getLastRow() - 1
    const matches = count ? records.getRange(2,8,count,1).createTextFinder(request.id + '/').findAll() : []
    const previous = matches.map(cell => records.getRange(cell.getRow(),1,1,8).getValues()[0])
    if (previous.length) {
      const existing = new Map(previous.map(r => [r[7],r]))
      if (previous.length !== data.length || !data.every(row => {
        const r = existing.get(row[7])
        return r && Math.round(r[0].getTime()/1000) === Math.round(row[0].getTime()/1000) &&
          [1,2,3].every(i => row[i] === '' ? r[i] === '' : r[i] !== '' && Number(r[i]) === row[i]) &&
          [4,5,6].every(i => row[i] === r[i])
      })) throw Error('紀錄編號重複')
    } else {
      if (!spec) writeRows_(specs, specifications.length+2, [[materialId,diameterCm,lengthCm,specId]])
      writeRows_(volumes, volumes.getLastRow()+1, newVolumes)
      writeRows_(records, records.getLastRow()+1, data)
    }
    return {id:request.id, count:data.length}
  })
}
function readWeighingsV2(before) {
  const book = book_(), records = tab_(book,recordTab_,false)
  if (!records || records.getLastRow()<2) return {items:[],before:null}
  const end = Math.min(records.getLastRow(), before == null ? records.getLastRow() : Number(before)-1)
  if (!Number.isInteger(end) || end<2) return {items:[],before:null}
  const start = Math.max(2,end-24)
  const specSheet = tab_(book,specTab_,false)
  const active = woodRows_(tab_(book,woodTab_,false))
  const names = new Map(rows_(specSheet,2,6))
  for (const {profile} of active) names.set(profile.id,profile.name)
  const specs = new Map(rows_(specSheet,4).map(([id,d,l,key]) =>
    [key,{name:names.get(id),diameterCm:Number(d),lengthCm:Number(l)}]))
  const volumes = new Map(rows_(tab_(book,volumeTab_,false),2).map(([v,id]) => [id,Number(v)]))
  const stage = (g,id) => g === '' && id === '' ? null : {weightG:Number(g),volumeCm3:volumes.get(id)}
  const items = records.getRange(start,1,end-start+1,8).getValues().reverse().map(([time,raw,whole,trimmed,s,v1,v2,id]) =>
    ({id,time:time.getTime(),rawG:Number(raw),wood:specs.get(s),whole:stage(whole,v1),trimmed:stage(trimmed,v2)}))
  return {items,before:start>2 ? start : null}
}
