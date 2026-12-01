import Busboy from 'busboy'
import JSZip from 'jszip'
import initSqlJs from 'sql.js'
import { gunzipSync } from 'node:zlib'
import { Readable } from 'node:stream'
import path from 'node:path'
import type { NextRequest } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const MAX_REQUEST_BYTES = 4 * 1024 * 1024
const MAX_EXPANDED_BYTES = 48 * 1024 * 1024
const MAX_ENTRIES = 2500
const MAX_DEPTH = 2
const MAX_FILES = 30

type Upload = { name: string; bytes: Buffer; size: number }
type LedgerRow = { path: string; size: number; parser: string; status: string; category: string }
type Finding = { severity: 'critical' | 'warning' | 'info' | 'healthy'; category: string; title: string; detail: string; advice: string }

type DeviceProps = {
  brand: string | null; manufacturer: string | null; model: string | null; marketName: string | null; device: string | null
  androidVer: string | null; buildId: string | null; fingerprint: string | null; securityPatch: string | null
  oneUiVer: string | null; miuiVer: string | null; hyperOsVer: string | null; colorOsVer: string | null; vivoOsVer: string | null
  iosProduct: string | null; iosOsVersion: string | null; iosBuild: string | null; iosSku: string | null
  iosCarrier: string | null; iosBaseband: string | null; iosBasebandFw: string | null; iosWifiChip: string | null
  iosCapacityGb: number | null; iosDramGb: number | null
}

const newProps = (): DeviceProps => ({
  brand: null, manufacturer: null, model: null, marketName: null, device: null, androidVer: null, buildId: null,
  fingerprint: null, securityPatch: null, oneUiVer: null, miuiVer: null, hyperOsVer: null, colorOsVer: null,
  vivoOsVer: null, iosProduct: null, iosOsVersion: null, iosBuild: null, iosSku: null, iosCarrier: null,
  iosBaseband: null, iosBasebandFw: null, iosWifiChip: null, iosCapacityGb: null, iosDramGb: null,
})

const supportedTextExt = /\.(txt|log|ips|panic|synced|prop|xml|json|ndjson|csv|md)$/i
const appleModelNames: Record<string, string> = {
  'iPhone12,1': 'iPhone 11', 'iPhone12,3': 'iPhone 11 Pro', 'iPhone12,5': 'iPhone 11 Pro Max',
  'iPhone13,1': 'iPhone 12 mini', 'iPhone13,2': 'iPhone 12', 'iPhone13,3': 'iPhone 12 Pro', 'iPhone13,4': 'iPhone 12 Pro Max',
  'iPhone14,2': 'iPhone 13 Pro', 'iPhone14,3': 'iPhone 13 Pro Max', 'iPhone14,4': 'iPhone 13 mini', 'iPhone14,5': 'iPhone 13',
  'iPhone14,7': 'iPhone 14', 'iPhone14,8': 'iPhone 14 Plus', 'iPhone15,2': 'iPhone 14 Pro', 'iPhone15,3': 'iPhone 14 Pro Max',
  'iPhone15,4': 'iPhone 15', 'iPhone15,5': 'iPhone 15 Plus', 'iPhone16,1': 'iPhone 15 Pro', 'iPhone16,2': 'iPhone 15 Pro Max',
  'iPhone17,1': 'iPhone 16 Pro', 'iPhone17,2': 'iPhone 16 Pro Max', 'iPhone17,3': 'iPhone 16', 'iPhone17,4': 'iPhone 16 Plus',
  'iPhone18,1': 'iPhone 17 Pro', 'iPhone18,2': 'iPhone 17 Pro Max', 'iPhone18,3': 'iPhone 17', 'iPhone18,4': 'iPhone 17 Air',
}

function makeCollector() {
  return {
    archiveType: 'Diagnostic File', props: newProps(), ledger: [] as LedgerRow[], previews: {} as Record<string, string[]>,
    totalLines: 0, expandedBytes: 0, entries: 0,
    battery: { healthPct: null as number | null, cycles: null as number | null, capacity: null as number | null, design: null as number | null, level: null as number | null, voltageMv: null as number | null, tempTenthsC: null as number | null, source: 'Not Present' },
    counters: { panics: [] as string[], storageErrors: [] as string[], pmic: [] as string[], modem: 0, lmk: 0, thermal: 0, crashes: new Map<string, number>(), anrs: [] as string[], jetsam: 0, iosCrashes: 0, benign: 0 },
    iosDetected: false,
  }
}
type Collector = ReturnType<typeof makeCollector>

function byteKind(bytes: Buffer) {
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 3 && bytes[3] === 4) return 'zip'
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) return 'gzip'
  if (bytes.subarray(0, 6).toString('ascii') === 'Rar!\x1a\x07') return 'rar'
  if (bytes.subarray(0, 16).toString('ascii') === 'SQLite format 3\0') return 'sqlite'
  const head = bytes.subarray(0, 1024).toString('utf8')
  if (/"bug_type"|"_marker"\s*:\s*"<metadata>"|"panicString"/.test(head)) return 'apple-json'
  return 'text'
}

function addLedger(c: Collector, filePath: string, size: number, parser: string, status: string, category: string) {
  c.ledger.push({ path: filePath, size, parser, status, category })
}

function recordBatteryMetrics(c: Collector, value: unknown, depth = 0) {
  if (depth > 8 || value === null || typeof value !== 'object') return
  const battery = c.battery
  const normalize = (key: string) => key.replace(/[^a-z0-9]/gi, '').toLowerCase()
  const numberValue = (input: unknown) => {
    if (typeof input === 'number' && Number.isFinite(input)) return input
    if (typeof input === 'string') {
      const match = input.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/)
      if (match) return Number(match[0])
    }
    return null
  }
  const assign = (key: string, input: unknown) => {
    const name = normalize(key)
    const number = numberValue(input)
    if (number === null) return
    if (['maximumcapacitypercent', 'maxcapacitypercent', 'batteryhealth', 'stateofhealth', 'soh', 'battsoh', 'uisoh', 'msavedbatteryasoc'].includes(name) && number > 0 && number <= 100 && battery.healthPct === null) {
      battery.healthPct = Math.round(number)
      battery.source = key
    } else if (['cyclecount', 'batterycyclecount', 'batterylifecycles', 'mf02', 'androidbatterycyclecount'].includes(name) && number >= 0 && number < 100000 && battery.cycles === null) {
      battery.cycles = Math.round(number)
      if (battery.source === 'Not Present') battery.source = key
    } else if (name === 'msavedbatteryusage' && number >= 0 && number < 10000000 && battery.cycles === null) {
      battery.cycles = Math.round(number / 100)
      battery.source = 'Samsung mSavedBatteryUsage (÷100)'
    } else if (['nominalchargecapacity', 'applerawmaxcapacity', 'maxcapacity', 'fullchargecapacity', 'fullcapacity', 'mf05'].includes(name) && number > 500 && number < 50000 && battery.capacity === null) {
      battery.capacity = Math.round(number)
      if (battery.source === 'Not Present') battery.source = key
    } else if (['designcapacity', 'mf06'].includes(name) && number > 500 && number < 50000 && battery.design === null) {
      battery.design = Math.round(number)
      if (battery.source === 'Not Present') battery.source = key
    } else if (['level', 'rawlevel', 'batterylevel'].includes(name) && number >= 0 && number <= 100 && battery.level === null) battery.level = Math.round(number)
    else if (['voltage', 'voltagemv'].includes(name) && number > 0 && battery.voltageMv === null) battery.voltageMv = Math.round(number > 100 ? number : number * 1000)
    else if (['temperature', 'temperaturetenths'].includes(name) && battery.tempTenthsC === null) battery.tempTenthsC = Math.round(number > 200 ? number : number * 10)
  }
  if (Array.isArray(value)) {
    for (const item of value) recordBatteryMetrics(c, item, depth + 1)
    return
  }
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    assign(key, item)
    if (item && typeof item === 'object') recordBatteryMetrics(c, item, depth + 1)
  }
  if (battery.healthPct === null && battery.capacity !== null && battery.design !== null) {
    battery.healthPct = Math.min(100, Math.round((battery.capacity / battery.design) * 100))
    battery.source = 'Calculated from reported capacity / design capacity'
  }
}

function recordAppleDiagnostic(c: Collector, filePath: string, value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return
  recordBatteryMetrics(c, value)
  const record = value as Record<string, unknown>
  const bugType = String(record.bug_type ?? '')
  const panicString = String(record.panicString ?? record.panic_string ?? '')
  c.iosDetected = true
  c.props.iosProduct ||= String(record.product ?? record.productName ?? record.productType ?? '') || null
  c.props.iosOsVersion ||= String(record.os_version ?? record.osVersion ?? '') || null
  c.props.iosBuild ||= String(record.build ?? record.os_version ?? '') || null
  if (bugType === '210' || panicString) c.counters.panics.push(`${filePath}: ${(panicString || 'Kernel panic record').slice(0, 220)}`)
  else if (['309', '308', '109'].includes(bugType)) c.counters.iosCrashes++
  else if (bugType === '298') c.counters.jetsam++
  if (/SiriSearchFeedback|SFA-|xp_amp_|proactive_event_tracker|awdd/i.test(filePath)) c.counters.benign++
}

function addText(c: Collector, filePath: string, bytes: Buffer, parser: string) {
  const text = bytes.toString('utf8')
  const lines = text.split(/\r?\n/)
  c.totalLines += lines.length
  const preview = lines.slice(0, 120)
  c.previews[filePath] = preview
  const p = c.props
  const b = c.battery
  const ev = c.counters
  const readMetric = (line: string, regex: RegExp) => Number(line.match(regex)?.[1])

  if (text.trimStart().startsWith('{')) {
    try {
      const parsed = JSON.parse(text)
      recordBatteryMetrics(c, parsed)
      const record = parsed as Record<string, unknown>
      if (record.bug_type !== undefined || record.panicString !== undefined || record._marker !== undefined) recordAppleDiagnostic(c, filePath, parsed)
    } catch { /* Some IPS exports wrap records in a text preamble or NDJSON stream. */ }
  }

  for (const line of lines) {
    const property = line.match(/^\[([^\]]+)\]:\s*\[([^\]]*)\]/) || line.match(/^([a-zA-Z0-9._-]+)=(.*)$/)
    if (property) {
      const [, key, value] = property
      const propMap: Record<string, keyof DeviceProps> = {
        'ro.product.brand': 'brand', 'ro.product.manufacturer': 'manufacturer', 'ro.product.model': 'model',
        'ro.product.marketname': 'marketName', 'ro.vendor.oplus.market.name': 'marketName', 'ro.vivo.market.name': 'marketName',
        'ro.product.device': 'device', 'ro.build.version.release': 'androidVer', 'ro.build.display.id': 'buildId',
        'ro.build.fingerprint': 'fingerprint', 'ro.build.version.security_patch': 'securityPatch',
        'ro.build.version.oneui': 'oneUiVer', 'ro.miui.ui.version.name': 'miuiVer', 'ro.mi.os.version.name': 'hyperOsVer',
        'ro.build.version.oplusrom': 'colorOsVer', 'ro.vivo.os.build.display.id': 'vivoOsVer',
        'ro.product': 'device',
      }
      const slot = propMap[key]
      if (slot && !p[slot]) (p[slot] as string | null) = value.trim()
    }
    if (line.startsWith('Build fingerprint:') && !p.fingerprint) p.fingerprint = line.split('Build fingerprint:')[1].trim().replace(/^'|'$/g, '')
    if (line.includes('mSavedBatteryAsoc')) { b.healthPct = readMetric(line, /mSavedBatteryAsoc[^0-9]{0,100}(\d{1,3})/i) || b.healthPct; b.source = 'Samsung mSavedBatteryAsoc' }
    if (line.includes('mSavedBatteryUsage')) { b.cycles = Math.round((readMetric(line, /mSavedBatteryUsage[^0-9]{0,100}(\d+)/i) || 0) / 100); if (b.source === 'Not Present') b.source = 'Samsung mSavedBatteryUsage' }
    if (line.includes('MF_05')) { b.capacity = readMetric(line, /MF_05[^0-9]{0,100}(\d+)/i) || b.capacity }
    if (line.includes('MF_06')) { b.design = readMetric(line, /MF_06[^0-9]{0,100}(\d+)/i) || b.design; b.source = 'Xiaomi MF_05/MF_06' }
    if (line.includes('MF_02')) b.cycles = readMetric(line, /MF_02[^0-9]{0,100}(\d+)/i) || b.cycles
    if (/batt_soh|ui_soh/i.test(line)) { b.healthPct = readMetric(line, /(?:batt_soh|ui_soh)[:=\s]+(\d+)/) || b.healthPct; b.source = 'OPLUS batt_soh' }
    if (/State of health:/i.test(line)) { b.healthPct = readMetric(line, /State of health:\s*(\d+)/i) || b.healthPct; b.source = 'Android State of Health' }
    if (/Cycle count:/i.test(line)) b.cycles = readMetric(line, /Cycle count:\s*(\d+)/i) || b.cycles
    if (/^\s*level:\s*\d+/i.test(line)) b.level ??= readMetric(line, /level:\s*(\d+)/i)
    if (/^\s*voltage:\s*\d+/i.test(line)) b.voltageMv ??= readMetric(line, /voltage:\s*(\d+)/i)
    if (/^\s*temperature:\s*\d+/i.test(line)) b.tempTenthsC ??= readMetric(line, /temperature:\s*(\d+)/i)
    if (/Battery Health|MaximumCapacityPercent/.test(line)) b.healthPct = readMetric(line, /(?:Battery Health|MaximumCapacityPercent)[^\d]*(\d{1,3})/i) || b.healthPct
    if (/CycleCount/.test(line)) b.cycles = readMetric(line, /CycleCount[^\d]*(\d+)/) || b.cycles
    if (/NominalChargeCapacity/.test(line)) b.capacity = readMetric(line, /NominalChargeCapacity[^\d]*(\d+)/) || b.capacity
    if (/DesignCapacity/.test(line)) b.design = readMetric(line, /DesignCapacity[^\d]*(\d+)/) || b.design
    if (/Data-Free:/i.test(line)) {
      const match = line.match(/Data-Free:\s*(\d+)K\s*\/\s*(\d+)K/i)
      if (match) { (c as Collector & { dataUsedKb?: number; dataTotalKb?: number }).dataTotalKb = Number(match[2]); (c as Collector & { dataUsedKb?: number }).dataUsedKb = Number(match[2]) - Number(match[1]) }
    }
    if (/Kernel panic - not syncing|Unable to handle kernel NULL pointer|BUG: kernel/i.test(line) && ev.panics.length < 15) ev.panics.push(line.trim().slice(0, 220))
    if (/I\/O error, dev (sda|mmcblk|dm-)|EXT4-fs error|F2FS-fs.*error|ufs.*error/i.test(line) && ev.storageErrors.length < 15) ev.storageErrors.push(line.trim().slice(0, 220))
    if (/PMIC.*fault|\bOCP\b|\bOVP\b|\bUVLO\b|qpnp-fg.*error/i.test(line) && ev.pmic.length < 10) ev.pmic.push(line.trim().slice(0, 220))
    if (/lowmemorykiller|lmkd.*Kill/i.test(line)) ev.lmk++
    if (/thermal.*throttl|mi_thermald|CpTdieHot|vivo_thermal/i.test(line)) ev.thermal++
    if (/subsystem_restart.*modem|modem.*crashed/i.test(line)) ev.modem++
    const crash = line.match(/Process:\s+([a-zA-Z0-9._]+),\s*PID:/)
    if (crash) ev.crashes.set(crash[1], (ev.crashes.get(crash[1]) || 0) + 1)
    const anr = line.match(/ANR in ([a-zA-Z0-9._]+)/)
    if (anr && ev.anrs.length < 25) ev.anrs.push(anr[1])
    if (/JetsamEvent/i.test(line)) ev.jetsam++

    if (line.trimStart().startsWith('{')) {
      try {
        const parsed = JSON.parse(line)
        recordBatteryMetrics(c, parsed)
        if (/"bug_type"|"panicString"|"_marker"/.test(line)) recordAppleDiagnostic(c, filePath, parsed)
      } catch { /* CoreAnalytics may be streamed as partial JSON lines. */ }
    }
  }
  if (b.healthPct === null && b.capacity && b.design) { b.healthPct = Math.min(100, Math.round((b.capacity / b.design) * 100)); b.source = 'Calculated from reported capacity / design capacity' }
  addLedger(c, filePath, bytes.length, parser, 'VERIFIED — Full Parse', 'full')
}

let sqlModulePromise: ReturnType<typeof initSqlJs> | null = null

async function parseSqlite(c: Collector, filePath: string, bytes: Buffer) {
  sqlModulePromise ||= initSqlJs({ locateFile: (file) => path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', file) })
  const SQL = await sqlModulePromise
  const db = new SQL.Database(new Uint8Array(bytes))
  const tableRows = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
  const tableNames = tableRows[0]?.values.map((row) => String(row[0])) ?? []
  const text: string[] = []
  for (const table of tableNames.slice(0, 40)) {
    const quoted = `"${table.replaceAll('"', '""')}"`
    const columns = db.exec(`PRAGMA table_info(${quoted})`)[0]?.values.map((row) => String(row[1])) ?? []
    if (!columns.length) continue
    const rows = db.exec(`SELECT * FROM ${quoted} LIMIT 1000`)[0]
    if (!rows) continue
    for (const row of rows.values) {
      const values = row.map((value, index) => `${columns[index]}: ${String(value ?? '').slice(0, 300)}`)
      text.push(values.join(' | '))
    }
  }
  db.close()
  addText(c, filePath, Buffer.from(text.join('\n')), 'Apple Powerlog SQLite')
  const b = c.battery
  if (b.healthPct === null && b.capacity && b.design) b.healthPct = Math.min(100, Math.round((b.capacity / b.design) * 100))
  b.source = 'Apple Powerlog SQLite'
  c.props.iosProduct ||= 'Apple iOS Device'
}

async function scanFile(c: Collector, filePath: string, bytes: Buffer, depth: number) {
  if (++c.entries > MAX_ENTRIES) throw new Error('Archive contains too many entries to scan safely.')
  if (c.expandedBytes + bytes.length > MAX_EXPANDED_BYTES) throw new Error('Expanded diagnostics exceed the 48 MB safety limit.')
  c.expandedBytes += bytes.length
  const kind = byteKind(bytes)
  const lower = filePath.toLowerCase()
  if (kind === 'zip' || lower.endsWith('.zip')) {
    if (c.entries === 1) c.archiveType = 'ZIP Archive'
    if (depth >= MAX_DEPTH) { addLedger(c, filePath, bytes.length, 'ZIP', 'HEADER ONLY — Nested depth limit', 'header'); return }
    const zip = await JSZip.loadAsync(bytes, { checkCRC32: false, createFolders: false })
    const entries = Object.values(zip.files).filter((entry) => !entry.dir)
    const expandedSize = entries.reduce((total, entry) => {
      const size = (entry as typeof entry & { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0
      return total + size
    }, 0)
    if (expandedSize + c.expandedBytes > MAX_EXPANDED_BYTES) throw new Error('Expanded diagnostics exceed the 48 MB safety limit.')
    for (const entry of entries) {
      const entryName = `${filePath}/${entry.name}`
      const data = await entry.async('nodebuffer')
      await scanFile(c, entryName, data, depth + 1)
    }
    return
  }
  if (kind === 'gzip' || lower.endsWith('.gz')) {
    let expanded: Buffer
    try { expanded = gunzipSync(bytes, { maxOutputLength: MAX_EXPANDED_BYTES }) }
    catch { addLedger(c, filePath, bytes.length, 'GZIP', 'ERROR — Unable to decompress', 'error'); return }
    if (c.expandedBytes + expanded.length > MAX_EXPANDED_BYTES) throw new Error('Expanded diagnostics exceed the 48 MB safety limit.')
    c.expandedBytes += expanded.length
    if (c.entries === 1) c.archiveType = lower.endsWith('.tar.gz') || lower.endsWith('.tgz') ? 'TAR.GZ Archive' : 'GZIP Compressed File'
    if (byteKind(expanded) === 'sqlite' || /\.(plsql|epsql|sqlite)(\.gz)?$/i.test(lower)) await parseSqlite(c, filePath, expanded)
    else if (byteKind(expanded) === 'zip' || lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) await scanFile(c, filePath.replace(/\.gz$/i, ''), expanded, depth)
    else addText(c, filePath, expanded, 'GZIP Text Stream')
    return
  }
  if (kind === 'rar' || lower.endsWith('.rar')) {
    const manifest = bytes.toString('latin1').match(/(?:[^\x00-\x20\\/:*?"<>|]{1,160}\.(?:ips|JetsamEvent|panic-full|Powerlog_[^\x00\s]*\.tar\.gz|Analytics-[^\x00\s]+))/gi) || []
    for (const [index, name] of [...new Set(manifest)].entries()) addLedger(c, `${filePath}/${name}`, 0, 'RAR Manifest', 'HEADER ONLY — Content not extracted', 'header')
    if (!manifest.length) addLedger(c, filePath, bytes.length, 'RAR Manifest', 'HEADER ONLY — Archive inventory only', 'header')
    if (c.entries === 1) c.archiveType = 'RAR Manifest'
    return
  }
  if (kind === 'sqlite' || /\.(plsql|epsql|sqlite|db)$/i.test(lower)) { if (c.entries === 1) c.archiveType = 'Apple Powerlog SQLite (.PLSQL)'; await parseSqlite(c, filePath, bytes); return }
  if (lower.endsWith('.tar') || (bytes.length > 512 && bytes.subarray(257, 262).toString('ascii') === 'ustar')) {
    if (c.entries === 1) c.archiveType = 'TAR Archive'
    await scanTar(c, filePath, bytes, depth)
    return
  }
  if (kind === 'text' || kind === 'apple-json' || supportedTextExt.test(lower)) {
    if (c.entries === 1) {
      if (/\.ips(?:\.ca)?(?:\.synced)?$|\.panic$/.test(lower) || kind === 'apple-json') c.archiveType = 'Apple IPS / CoreAnalytics'
      else c.archiveType = 'Plain Text Diagnostic Log'
    }
    addText(c, filePath, bytes, kind === 'apple-json' ? 'Apple IPS / JSON' : 'Text Stream')
    return
  }
  addLedger(c, filePath, bytes.length, 'Binary Sniffer', 'VERIFIED — Non-Log Binary', 'binary')
}

async function scanTar(c: Collector, archiveName: string, data: Buffer, depth: number) {
  let position = 0
  let longName = ''
  let paxPath = ''
  while (position + 512 <= data.length) {
    const header = data.subarray(position, position + 512)
    if (header.every((byte) => byte === 0)) break
    const readString = (start: number, length: number) => header.subarray(start, start + length).toString('utf8').replace(/\0[\s\S]*$/, '').trim()
    const name = [readString(345, 155), readString(0, 100)].filter(Boolean).join('/')
    const size = Number.parseInt(readString(124, 12).replace(/\0/g, '').trim() || '0', 8) || 0
    const type = String.fromCharCode(header[156] || 48)
    const begin = position + 512
    if (begin + size > data.length) { addLedger(c, `${archiveName}/${name}`, size, 'TAR Entry', 'ERROR — Truncated archive entry', 'error'); break }
    const body = data.subarray(begin, begin + size)
    if (type === 'L') longName = body.toString('utf8').replace(/\0[\s\S]*$/, '').trim()
    else if (type === 'x' || type === 'g') {
      const pax = body.toString('utf8')
      paxPath = pax.match(/(?:^|\n)\d+ path=([^\n]+)/)?.[1] ?? paxPath
    } else if (type !== '5') {
      const actualName = paxPath || longName || name
      longName = ''; paxPath = ''
      if (actualName) await scanFile(c, `${archiveName}/${actualName}`, Buffer.from(body), depth + 1)
    }
    position = begin + Math.ceil(size / 512) * 512
  }
}

function synthesize(c: Collector) {
  const p = c.props
  const b = c.battery
  const ev = c.counters
  if (p.fingerprint && (!p.brand || !p.device || !p.androidVer)) {
    const match = p.fingerprint.match(/^([^/]+)\/([^/]+)\/([^:]+):([^/]+)\/([^/]+)/)
    if (match) { p.brand ||= match[1]; p.device ||= match[3]; p.androidVer ||= match[4]; p.buildId ||= match[5] }
  }
  const isApple = c.iosDetected || Boolean(p.iosProduct && !p.brand)
  const oem = isApple ? 'Apple' : (p.brand || p.manufacturer || 'Android / Generic')
  const deviceTitle = isApple ? (appleModelNames[p.iosProduct || ''] || p.iosProduct || 'Apple iOS Device') : `${oem} ${p.marketName || p.model || p.device || 'Device'}`
  const os = p.androidVer ? `Android ${p.androidVer}` : 'Android'
  const deviceSub = isApple ? [p.iosOsVersion, p.iosBuild && `Build ${p.iosBuild}`, p.iosSku && `SKU ${p.iosSku}`].filter(Boolean).join(' • ') : [os, p.oneUiVer && `One UI ${Number(p.oneUiVer) / 10000}`, p.hyperOsVer && `HyperOS ${p.hyperOsVer}`, p.miuiVer && `MIUI ${p.miuiVer}`, p.colorOsVer && `ColorOS ${p.colorOsVer}`, p.vivoOsVer, p.buildId, p.securityPatch && `Patch ${p.securityPatch}`].filter(Boolean).join(' • ')
  const data = c as Collector & { dataUsedKb?: number; dataTotalKb?: number }
  const topCrashes = [...ev.crashes.entries()].sort((a, b) => b[1] - a[1])
  const findings: Finding[] = []
  const add = (severity: Finding['severity'], category: string, title: string, detail: string, advice: string) => findings.push({ severity, category, title, detail, advice })
  if (ev.panics.length) add('critical', 'Kernel Stability', `${ev.panics.length} kernel panic signature(s)`, ev.panics.slice(0, 5).join('\n'), 'Back up important data and seek device diagnostics for repeated kernel panics.')
  if (ev.storageErrors.length) add('critical', 'Storage Health', `${ev.storageErrors.length} storage I/O error(s)`, ev.storageErrors.slice(0, 5).join('\n'), 'Back up data promptly. Repeated flash I/O errors can indicate failing storage.')
  if (ev.pmic.length) add('critical', 'Power / PMIC', `${ev.pmic.length} power-management fault(s)`, ev.pmic.join('\n'), 'Check the battery and charging accessories; request hardware diagnostics if faults persist.')
  if (ev.modem) add('warning', 'Cellular Modem', `${ev.modem} modem subsystem restart(s)`, 'Modem subsystem restart markers were found in the supplied diagnostic files.', 'Check for OS/carrier updates and compare behavior with another SIM if available.')
  if (ev.lmk > 20) add('warning', 'Memory Pressure', `${ev.lmk} low-memory terminations`, 'LowMemoryKiller events appear repeatedly in the uploaded logs.', 'Review background apps and available memory; investigate repeated foreground app closures.')
  if (ev.thermal > 15) add('warning', 'Thermal Management', `${ev.thermal} thermal throttling events`, 'Thermal throttling markers appear repeatedly in the uploaded logs.', 'Check for sustained heavy workloads and confirm the device is operating within normal temperatures.')
  if (topCrashes.length) add('info', 'Application Crashes', `Top crashing package: ${topCrashes[0][0]} (${topCrashes[0][1]}x)`, topCrashes.slice(0, 5).map(([name, count]) => `${name}: ${count} crash(es)`).join('\n'), 'Update or troubleshoot the affected app if the crashes match symptoms you see.')
  if (ev.anrs.length) add('warning', 'UI Responsiveness', `${ev.anrs.length} ANR event(s)`, [...new Set(ev.anrs)].slice(0, 8).join(', '), 'Repeated application-not-responding events may be caused by blocked main-thread work or system pressure.')
  if (b.healthPct !== null && b.healthPct < 80) add('warning', 'Battery Degradation', `Battery health below 80% (${b.healthPct}%)`, `Source: ${b.source}; cycles: ${b.cycles ?? 'not reported'}.`, 'Consider a qualified battery diagnostic if the device also has short runtime or unexpected shutdowns.')
  if (!findings.length && c.ledger.length) add('healthy', 'Overall Health', 'No critical fault signatures detected in parsed files', `Parsed ${c.ledger.length} file(s) and ${c.totalLines.toLocaleString()} diagnostic lines.`, 'No configured critical fault patterns were detected; this is not a guarantee that hardware is fault-free.')
  const criticalCount = findings.filter((f) => f.severity === 'critical').length
  const warningCount = findings.filter((f) => f.severity === 'warning').length
  return {
    oem, isApple, archiveType: c.archiveType, deviceTitle, deviceSub, criticalCount, warningCount,
    totalFiles: c.ledger.length, totalLines: c.totalLines,
    battery: { healthPct: b.healthPct, sourceField: b.source, capDisplay: b.capacity && b.design ? `${b.capacity} / ${b.design} mAh` : '--', cyclesDisplay: b.cycles === null ? '--' : `${b.cycles} cycles`, level: b.level, voltageMv: b.voltageMv, tempC: b.tempTenthsC === null ? null : (b.tempTenthsC / 10).toFixed(1) },
    storage: { iosCapacityGb: p.iosCapacityGb, iosDramGb: p.iosDramGb, dataUsedGb: data.dataUsedKb ? (data.dataUsedKb / 1048576).toFixed(1) : null, dataTotalGb: data.dataTotalKb ? (data.dataTotalKb / 1048576).toFixed(1) : null, ufsWearA: null },
    stability: { panics: ev.panics.length, crashes: ev.iosCrashes + topCrashes.reduce((total, [, count]) => total + count, 0), memoryKills: ev.jetsam + ev.lmk, benignTelemetry: ev.benign },
    radio: { carrier: p.iosCarrier || '--', baseband: p.iosBaseband ? `${p.iosBaseband} (FW ${p.iosBasebandFw || '?'})` : (ev.modem ? `${ev.modem} SSRs` : 'Standard'), wifi: p.iosWifiChip || '--' },
    findings, ledger: c.ledger, previews: c.previews,
  }
}

function receiveUploads(request: NextRequest): Promise<Upload[]> {
  return new Promise((resolve, reject) => {
    if (!request.body) return reject(new Error('Upload body is empty.'))
    const contentType = request.headers.get('content-type') || ''
    if (!contentType.toLowerCase().startsWith('multipart/form-data;')) return reject(new Error('Expected multipart form data.'))
    const parser = Busboy({ headers: { 'content-type': contentType }, limits: { files: MAX_FILES, fileSize: MAX_REQUEST_BYTES, fields: 0, parts: MAX_FILES } })
    const uploads: Upload[] = []
    let totalBytes = 0
    let failure: Error | null = null
    parser.on('file', (_field, stream, info) => {
      const chunks: Buffer[] = []
      let fileBytes = 0
      stream.on('data', (chunk: Buffer) => {
        fileBytes += chunk.length
        totalBytes += chunk.length
        if (fileBytes > MAX_REQUEST_BYTES || totalBytes > MAX_REQUEST_BYTES) {
          failure = new Error('Server analysis accepts up to 4 MiB per request; larger files are processed locally.')
          stream.destroy(failure)
          return
        }
        chunks.push(chunk)
      })
      stream.on('limit', () => { failure = new Error('A file exceeded the server analysis size limit.') })
      stream.on('error', (error: Error) => { failure ||= error })
      stream.on('end', () => {
        if (!failure) uploads.push({ name: path.basename((info.filename || 'diagnostic.bin').replaceAll('\\', '/')), bytes: Buffer.concat(chunks), size: fileBytes })
      })
    })
    parser.on('filesLimit', () => { failure = new Error(`A maximum of ${MAX_FILES} uploaded files is allowed per request.`) })
    parser.on('fieldsLimit', () => { failure ||= new Error('Only file uploads are accepted.') })
    parser.on('error', (error: Error) => { failure ||= error })
    parser.on('finish', () => {
      if (failure) reject(failure)
      else if (!uploads.length) reject(new Error('Choose at least one diagnostic file.'))
      else resolve(uploads)
    })
    const nodeStream = Readable.fromWeb(request.body as import('node:stream/web').ReadableStream<Uint8Array>)
    nodeStream.on('error', (error) => { failure ||= error; parser.destroy(error) })
    nodeStream.pipe(parser)
  })
}

export async function POST(request: NextRequest) {
  const origin = request.headers.get('origin')
  if (origin && origin !== new URL(request.url).origin) {
    return Response.json({ error: 'Cross-origin uploads are not accepted.' }, { status: 403 })
  }

  try {
    const uploads = await receiveUploads(request)
    const collector = makeCollector()
    for (const upload of uploads) await scanFile(collector, upload.name, upload.bytes, 0)
    const report = synthesize(collector)
    return Response.json({ report, processing: 'nodejs', filesReceived: uploads.length })
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to analyze uploaded files.'
    const status = /limit|maximum/i.test(message) ? 413 : 400
    return Response.json({ error: message }, { status })
  }
}
