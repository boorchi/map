/** @OnlyCurrentDoc */

const BOOTH_CONTROL = 'SALES PLAN CONTROL';
const BOOTH_CRM = 'SALES CRM';
const BOOTH_SOLD = 'Зарагдсан';
const BOOTH_AVAILABLE = 'Боломжтой';
const BOOTH_COMMITTED = new Set(['Баталгаажсан', 'Захиалсан', 'Төлбөр төлсөн']);

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Бүүтийн зураг')
    .addItem('Зураг нээх', 'openBoothMap').addToUi();
}

function openBoothMap() {
  const sheet = SpreadsheetApp.getActiveSheet();
  const active = sheet.getActiveRange();
  const row = sheet.getName() === BOOTH_CRM && active && active.getNumRows() === 1
    ? active.getRow() : 0;
  const page = Utilities.ungzip(Utilities.newBlob(Utilities.base64Decode(BOOTH_PAGE_GZIP), 'application/gzip'))
    .getDataAsString('UTF-8').replace('__CRM_START_ROW__', String(row));
  SpreadsheetApp.getUi().showModalDialog(HtmlService.createHtmlOutput(page)
    .setWidth(1240).setHeight(760), 'Цагаан сар экспо 2027 · Бүүтийн зураг');
}

function loadBoothMap(row) {
  const book = SpreadsheetApp.getActiveSpreadsheet();
  const {sheet, statusColumn, firstBooth} = boothCrmColumns_(book);
  const target = Number.isInteger(row) && row >= 5 && row <= sheet.getLastRow()
    ? boothCrmTarget_(sheet, row, statusColumn, firstBooth) : null;
  return {target, booths: boothInventory_(book)};
}

function saveBoothMap(row, expectedVersion, selections) {
  if (!Number.isInteger(row) || row < 5 || typeof expectedVersion !== 'string' ||
      !Array.isArray(selections) || selections.length > 5 ||
      selections.some(code => typeof code !== 'string' || !/^[AB]\d{1,3}$/.test(code)) ||
      new Set(selections).size !== selections.length) {
    throw new Error('Таван өөр бүүт хүртэл сонгоно уу.');
  }

  const lock = LockService.getDocumentLock();
  lock.waitLock(10000);
  try {
    const book = SpreadsheetApp.getActiveSpreadsheet();
    const {sheet, statusColumn, firstBooth} = boothCrmColumns_(book);
    const current = row <= sheet.getLastRow() ? boothCrmTarget_(sheet, row, statusColumn, firstBooth) : null;
    if (!current || current.version !== expectedVersion) {
      throw new Error('CRM мөр өөрчлөгдсөн байна. Шинэчлээд дахин сонгоно уу.');
    }

    SpreadsheetApp.flush();
    const inventory = new Map(boothInventory_(book).map(booth => [booth.code, booth]));
    const added = selections.filter(code => !current.codes.includes(code));
    const committed = added.length ? boothCommittedElsewhere_(sheet, row, statusColumn, firstBooth) : new Set();
    for (const code of added) {
      if (inventory.get(code)?.status !== BOOTH_AVAILABLE || committed.has(code)) {
        return {conflict: code, booths: [...inventory.values()]};
      }
    }

    // Keep the slot of each retained booth. Put new selections into the first unused slots.
    const wanted = new Set(selections);
    const remaining = new Set(selections);
    const slots = current.slots.map(raw => {
      const code = normalizeBoothCode_(raw);
      if (!wanted.has(code) || !remaining.delete(code)) return '';
      return raw;
    });
    for (const code of remaining) slots[slots.indexOf('')] = code;
    if (slots.some((code, index) => code !== current.slots[index])) {
      sheet.getRange(row, firstBooth, 1, 5).setValues([slots]);
      SpreadsheetApp.flush();
    }
    return {target: boothCrmTarget_(sheet, row, statusColumn, firstBooth), booths: boothInventory_(book)};
  } finally {
    lock.releaseLock();
  }
}

function boothCrmColumns_(book) {
  const sheet = book.getSheetByName(BOOTH_CRM);
  if (!sheet) throw new Error('SALES CRM хуудас олдсонгүй.');
  const headers = sheet.getRange(4, 1, 1, sheet.getLastColumn()).getDisplayValues()[0].map(value => value.trim());
  const statusColumn = headers.indexOf('Борлуулалтын төлөв') + 1;
  const firstBooth = headers.indexOf('Бүүтийн код 1') + 1;
  if (headers[1] !== 'Байгууллагын нэр' || !statusColumn || firstBooth <= statusColumn ||
      ![1, 2, 3, 4, 5].every((number, i) => headers[firstBooth - 1 + i] === 'Бүүтийн код ' + number)) {
    throw new Error('SALES CRM-ийн байгууллага, төлөв эсвэл бүүтийн кодын баганыг шалгана уу.');
  }
  return {sheet, statusColumn, firstBooth};
}

function boothCrmTarget_(sheet, row, statusColumn, firstBooth) {
  const values = sheet.getRange(row, 1, 1, firstBooth + 4).getDisplayValues()[0];
  const name = values[1].trim();
  if (!name) return null;
  const slots = values.slice(firstBooth - 1, firstBooth + 4);
  const codes = slots.filter(Boolean).map(normalizeBoothCode_);
  const version = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,
    JSON.stringify([row, values.slice(0, 4), values[statusColumn - 1], slots]), Utilities.Charset.UTF_8));
  return {row, name, codes, version, slots};
}

function boothInventory_(book) {
  const sheet = book.getSheetByName(BOOTH_CONTROL);
  if (!sheet) throw new Error('SALES PLAN CONTROL хуудас олдсонгүй.');
  const count = sheet.getLastRow() - 6;
  if (count < 1) throw new Error('SALES PLAN CONTROL-д бүүтийн мэдээлэл алга.');
  const firstCol = 2;
  const data = sheet.getRange(6, firstCol, count + 1, 9).getValues();
  const headers = data.shift().map(value => String(value).trim());
  const expected = ['Бүүтийн код', 'Талбай м²', 'Үнийн бүс', '₮ / м² / 16 хоног', 'Суурь үнэ ₮'];
  if (expected.some((name, index) => headers[index] !== name) ||
      headers[7] !== 'Хэмжээс / эх сурвалж' || headers[8] !== 'Бүүтийн төлөв') {
    throw new Error('SALES PLAN CONTROL-ийн Бүүтийн код, Талбай, Үнэ болон Төлөвийн баганыг шалгана уу.');
  }
  const inventory = new Map();
  for (const row of data) {
    const [rawCode, area, zone, , price, , , dimensions, rawStatus] = row;
    const code = normalizeBoothCode_(rawCode);
    if (!code) continue;
    if (inventory.has(code)) throw new Error('Бүүтийн код давхардсан байна: ' + code);
    const status = String(rawStatus).trim();
    inventory.set(code, {
      code, area: typeof area === 'number' ? area : null,
      zone: String(zone).trim(), price: typeof price === 'number' ? price : null,
      dimensions: String(dimensions).split('·')[0].trim(),
      status: [BOOTH_AVAILABLE, BOOTH_SOLD].includes(status) ? status : 'Төлөв тодорхойгүй',
    });
  }
  return [...inventory.values()];
}

function boothCommittedElsewhere_(sheet, row, statusColumn, firstBooth) {
  const rows = sheet.getRange(5, statusColumn, sheet.getLastRow() - 4,
    firstBooth + 5 - statusColumn).getDisplayValues();
  const claimed = new Set();
  rows.forEach((record, index) => {
    if (index + 5 === row || !BOOTH_COMMITTED.has(record[0].trim())) return;
    for (const code of record.slice(firstBooth - statusColumn)) claimed.add(normalizeBoothCode_(code));
  });
  return claimed;
}

function normalizeBoothCode_(value) {
  return String(value ?? '').trim().toUpperCase().replace(/А/g, 'A').replace(/В/g, 'B');
}
