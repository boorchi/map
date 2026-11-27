  const crmRow = __CRM_START_ROW__;
  const available = 'Боломжтой';
  const sold = 'Зарагдсан';
  const money = new Intl.NumberFormat('mn-MN', { maximumFractionDigits: 0 });
  const saveButton = byId('crm-save');
  const message = byId('crm-message');
  const refreshButton = byId('crm-refresh');
  let record = null;
  let ready = false;
  let busy = false;
  let unknownCodes = [];

  function callCrm(method, ...args) {
    return new Promise((resolve, reject) => {
      if (!window.google?.script?.run) {
        reject(new Error('Зургийг Google Sheets-ийн Бүүтийн зураг цэснээс нээнэ үү.'));
        return;
      }
      window.google.script.run.withSuccessHandler(resolve).withFailureHandler(reject)[method](...args);
    });
  }

  function boothDescription(booth) {
    if (!booth.live) return 'Төлөв тодорхойгүй';
    const {area, dimensions, zone, price, status} = booth.live;
    return [area == null ? '' : `${area} м²`, dimensions, zone && `Бүс ${zone}`,
      price == null ? '' : `${money.format(price)} ₮`, status].filter(Boolean).join(' · ');
  }

  function setMessage(text, isError = false) {
    message.textContent = text;
    message.classList.toggle('crm-error', isError);
  }

  function sameSelection() {
    const current = new Set(record?.codes ?? []);
    return selected.size === current.size && [...selected].every(code => current.has(code));
  }

  function updateCrmActions() {
    saveButton.hidden = !record;
    saveButton.disabled = !ready || busy || !record || unknownCodes.length > 0 || sameSelection() ||
      [...selected].some(code => booths.get(code)?.live?.status !== available && !record.codes.includes(code));
    refreshButton.disabled = busy;
  }

  function updateInventory(records) {
    const live = new Map(records.map(record => [record.code, record]));
    let open = 0;
    let reserved = 0;
    for (const booth of booths.values()) {
      booth.live = live.get(booth.id);
      const status = booth.live?.status;
      open += status === available;
      reserved += status === sold;
      booth.element.classList.toggle('crm-unavailable', status !== available);
      booth.element.setAttribute('aria-label', `${booth.id}, ${boothDescription(booth)}`);
      let tooltip = booth.element.querySelector('title');
      if (!tooltip) {
        tooltip = document.createElementNS('http://www.w3.org/2000/svg', 'title');
        booth.element.prepend(tooltip);
      }
      tooltip.textContent = `${booth.id} · ${boothDescription(booth)}`;
    }
    const missing = booths.size - open - reserved;
    byId('crm-counts').textContent = `${open} боломжтой · ${reserved} баталгаажсан` +
      (missing ? ` · ${missing} тодорхойгүй` : '');
  }

  function applySnapshot(snapshot, notice = '') {
    record = snapshot.target;
    selected.clear();
    const codes = record?.codes ?? [];
    unknownCodes = codes.filter(code => !booths.has(code));
    for (const code of codes) if (booths.has(code)) selected.add(code);
    updateInventory(snapshot.booths);
    for (const booth of booths.values()) updateBooth(booth, selected.has(booth.id));
    byId('crm-target').textContent = record ? `${record.name} · CRM мөр ${record.row}` : 'Боломжтой бүүтүүд';
    ready = true;
    if (unknownCodes.length) setMessage(`Энэ мөрийн бүүтийн кодыг шалгана уу: ${unknownCodes.join(', ')}`, true);
    else setMessage(notice || (record ? '' : 'Сонголт хадгалахын тулд SALES CRM дээр байгууллагын нэг мөрийг сонгоод зургийг нээнэ үү.'));
    renderSelection();
    renderResults();
  }

  async function refreshCrm() {
    if (busy) return;
    busy = true;
    updateCrmActions();
    setMessage('SALES PLAN CONTROL-оос мэдээлэл уншиж байна…');
    try {
      applySnapshot(await callCrm('loadBoothMap', crmRow));
    } catch (error) {
      ready = false;
      setMessage(error.message || 'Мэдээллийг уншиж чадсангүй.', true);
    } finally {
      busy = false;
      updateCrmActions();
    }
  }

  async function saveCrm() {
    if (saveButton.disabled || !record) return;
    busy = true;
    updateCrmActions();
    setMessage('Хадгалж байна…');
    try {
      const answer = await callCrm('saveBoothMap', record.row, record.version, [...selected]);
      if (answer.conflict) {
        updateInventory(answer.booths);
        selected.delete(answer.conflict);
        updateBooth(booths.get(answer.conflict), false);
        renderSelection();
        setMessage(`${answer.conflict} бүүтийг сонгох боломжгүй болсон. Өөр бүүт сонгоно уу.`, true);
      } else {
        applySnapshot(answer, `CRM-ийн ${answer.target.row}-р мөрөнд хадгаллаа.`);
      }
    } catch (error) {
      setMessage(error.message || 'Сонголтыг хадгалж чадсангүй.', true);
    } finally {
      busy = false;
      updateCrmActions();
    }
  }

  refreshButton.addEventListener('click', refreshCrm);
  saveButton.addEventListener('click', saveCrm);
  refreshCrm();
