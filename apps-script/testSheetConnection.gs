function testSheetConnection() {
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('請設定 SPREADSHEET_ID');
  const sheet = SpreadsheetApp.openById(id.trim());
  return sheet.getName();
}
