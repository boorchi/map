from base64 import b64encode
from gzip import compress
from pathlib import Path


here = Path(__file__).resolve().parent
map_page = (here.parent/'expo-booth-map.html').read_text()


def replace_once(old, new):
    global map_page
    assert map_page.count(old) == 1, old
    map_page = map_page.replace(old,new)


replace_once('<html lang="en">','<html lang="mn">')
replace_once('<title>Booth map · Tsagaan Sar Expo</title>','<title>Цагаан сар экспо 2027 · Бүүтийн зураг</title>')
replace_once('</style>', '''
  .crm-unavailable:not(.selected) path { fill: #dce1e3; stroke: #849398; }
  .crm-unavailable:not(.selected) text { fill: #37474c; }
  .crm-unavailable:not(.selected) { cursor: default; }
  .crm-status-key { display: flex; flex-wrap: wrap; gap: 12px; }
  .swatch.sold { background: #dce1e3; border: 1px solid #849398; }
  .crm-target { font-size: .88rem; font-weight: 700; margin: 5px 0 13px; overflow-wrap: anywhere; }
  .crm-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; }
  .crm-actions button { border: 1px solid var(--line); border-radius: 8px; background: white; padding: 8px 11px; }
  .crm-actions #crm-save { color: white; background: var(--accent-dark); border-color: var(--accent-dark); }
  .crm-actions button:disabled { opacity: .45; }
  .crm-note { font-size: .82rem; line-height: 1.4; margin-top: 9px; color: var(--muted); }
  .crm-note:empty { display: none; }
  .crm-error { color: #a14432; }
</style>''')
replace_once('<span class="selection-key"><span class="swatch" aria-hidden="true"></span>Selected</span>',
    '<span class="crm-status-key"><span id="crm-counts"></span><span class="selection-key"><span class="swatch sold" aria-hidden="true"></span>Баталгаажсан</span><span class="selection-key"><span class="swatch" aria-hidden="true"></span>Сонгосон</span></span>')
replace_once('      <div class="selection-head">', '      <p class="crm-target" id="crm-target">SALES CRM</p>\n      <div class="selection-head">')
replace_once('      <div class="total" id="total" hidden><span>Total area</span><strong id="area"></strong></div>', '''      <div class="total" id="total" hidden><span>Нийт талбай</span><strong id="area"></strong></div>
      <div class="crm-actions">
        <button id="crm-save" type="button" hidden>CRM-д хадгалах</button>
        <button id="crm-refresh" type="button">Шинэчлэх</button>
      </div>
      <p id="crm-message" class="crm-note" role="status"></p>''')
replace_once('    byId(\'area\').textContent = total + \' m²\';','    byId(\'area\').textContent = total + \' м²\';\n    updateCrmActions();')
replace_once('      total += booth.area;', '      total += booth.live?.area ?? 0;')
replace_once("      dimensions.textContent = booth.area + ' m² · ' + booth.width + ' × ' + booth.depth + ' m · Floor ' + (id[0] === 'A' ? '1' : '2');",
    '      dimensions.textContent = boothDescription(booth);')
replace_once('    const added = !selected.has(booth.id);', '''    if (!ready || busy) return;
    const added = !selected.has(booth.id);
    if (!record) {
      setMessage(`${booth.id} · ${boothDescription(booth)}`);
      return;
    }
    if (added && booth.live?.status !== available) {
      setMessage(`${booth.id} · ${boothDescription(booth)}`, true);
      return;
    }
    if (added && selected.size >= 5) {
      setMessage('Нэг байгууллагад тав хүртэл бүүт сонгоно.', true);
      return;
    }
    setMessage('');''')
replace_once("      details.textContent = booth.area + ' m²' + (selected.has(booth.id) ? ' · Selected' : '');",
    "      details.textContent = boothDescription(booth) + (selected.has(booth.id) ? ' · Сонгосон' : '');")
replace_once("  byId('clear').addEventListener('click', () => {", "  byId('clear').addEventListener('click', () => {\n    if (!record || busy) return;")
for text, translation in {'Selected booths':'Сонгосон бүүт', 'Clear all':'Цэвэрлэх',
        'Find a booth, e.g. A44':'Бүүтийн код хайх, жишээ нь A44', 'No matching booths':'Тохирох бүүт алга',
        'Choose booths on the map or search by booth number.':'Бүүтийг зураг дээрээс эсвэл кодоор нь сонгоно уу.',
        '>Floor plan</h1>':'>Бүүтийн зураг</h1>', '>Fit map</button>':'>Бүтнээр харах</button>'}.items():
    map_page = map_page.replace(text,translation)
replace_once('</script>', (here/'Client.js').read_text()+'\n</script>')

packed = b64encode(compress(map_page.encode(), compresslevel=9, mtime=0)).decode()
chunks = [packed[i:i+100] for i in range(0,len(packed),100)]
encoded = '\nconst BOOTH_PAGE_GZIP = [\n' + ''.join(f"  '{chunk}',\n" for chunk in chunks) + "].join('');\n"
(here/'Code.gs').write_text((here/'Server.gs').read_text()+encoded)
(here/'BoothMap.html').write_text(map_page)
