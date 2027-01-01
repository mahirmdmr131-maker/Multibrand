const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

const configPath = process.argv[2] || path.join(__dirname, 'config.json');
if (!fs.existsSync(configPath)) {
  console.error(`Missing ${configPath}. Copy config.example.json to config.json and edit it.`);
  process.exit(1);
}
const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const base = String(config.serverUrl || 'http://192.168.1.14:3000').replace(/\/$/, '');
const headers = () => ({ 'Content-Type': 'application/json', 'X-Print-Agent-Key': String(config.agentKey || '') });

function psQuote(v) { return `'${String(v).replace(/'/g, "''")}'`; }
function runPowerShell(script, args = []) {
  return new Promise((resolve, reject) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script, ...args], { windowsHide: true });
    let stdout = '', stderr = '';
    child.stdout.on('data', d => stdout += d.toString());
    child.stderr.on('data', d => stderr += d.toString());
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve(stdout.trim()) : reject(new Error(stderr.trim() || `PowerShell exited ${code}`)));
  });
}

async function printText(printerName, text) {
  const temp = path.join(os.tmpdir(), `billingam-print-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
  fs.writeFileSync(temp, String(text ?? ''), 'utf8');
  try {
    const script = `$p=${psQuote(printerName)}; $f=${psQuote(temp)}; if (-not (Get-Printer -Name $p -ErrorAction SilentlyContinue)) { throw "Windows printer not found: $p" }; Get-Content -Raw -LiteralPath $f | Out-Printer -Name $p`;
    await runPowerShell(script);
  } finally { try { fs.unlinkSync(temp); } catch {} }
}

async function printPdf(printerName, base64) {
  const temp = path.join(os.tmpdir(), `billingam-print-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`);
  fs.writeFileSync(temp, Buffer.from(base64, 'base64'));
  try {
    const script = `$p=${psQuote(printerName)}; $f=${psQuote(temp)}; if (-not (Get-Printer -Name $p -ErrorAction SilentlyContinue)) { throw "Windows printer not found: $p" }; Start-Process -FilePath $f -Verb Print -PassThru | Out-Null; Start-Sleep -Seconds 3`;
    await runPowerShell(script);
  } finally { setTimeout(() => { try { fs.unlinkSync(temp); } catch {} }, 10000); }
}

async function printJob(job, printer) {
  const payload = job.payload || {};
  if (payload.format === 'pdf' && payload.base64) return printPdf(printer.windowsPrinterName, payload.base64);
  const text = typeof payload === 'string' ? payload : (payload.text ?? payload.content ?? payload.rawText ?? '');
  if (!text) throw new Error('Unsupported print payload: expected text/content/rawText or PDF base64');
  return printText(printer.windowsPrinterName, text);
}

async function post(pathname, body) {
  const res = await fetch(base + pathname, { method: 'POST', headers: headers(), body: JSON.stringify(body) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `${res.status} ${res.statusText}`);
  return data;
}
async function get(pathname) {
  const res = await fetch(base + pathname, { headers: headers() });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error || `${res.status} ${res.statusText}`);
  return data;
}

let running = false;
async function cycle() {
  if (running) return;
  running = true;
  try {
    await post('/api/print-jobs/requeue-stale', { maxAgeMs: config.staleJobMs || 600000 });
    for (const printer of (config.printers || [])) {
      const job = await post('/api/print-jobs/claim', { printerId: printer.printerId, agentId: config.agentId });
      if (!job) continue;
      console.log(`[${new Date().toISOString()}] Printing ${job.id} on ${printer.windowsPrinterName}`);
      try {
        await printJob(job, printer);
        await post(`/api/print-jobs/${encodeURIComponent(job.id)}/complete`, {});
        console.log(`  OK ${job.id}`);
      } catch (e) {
        console.error(`  FAILED ${job.id}: ${e.message}`);
        await post(`/api/print-jobs/${encodeURIComponent(job.id)}/failed`, { error: e.message, retry: (job.attempts || 0) < 3 }).catch(err => console.error('  Could not update failed state:', err.message));
      }
    }
  } catch (e) { console.error(`[${new Date().toISOString()}] Agent cycle error: ${e.message}`); }
  finally { running = false; }
}

async function main() {
  if (process.platform !== 'win32') throw new Error('This print agent is intended for Windows.');
  if (!config.agentKey || config.agentKey.includes('PASTE_')) throw new Error('Set agentKey in print-agent/config.json using PRINT_AGENT_KEY from the server .env');
  console.log(`BillingAM Windows Print Agent: ${config.agentId}`);
  console.log(`Server: ${base}`);
  if (!Array.isArray(config.printers) || config.printers.length === 0) {
    try {
      const serverPrinters = await get('/api/printers');
      const localNamesRaw = await runPowerShell('Get-Printer | Select-Object -ExpandProperty Name | ConvertTo-Json -Compress');
      const parsed = localNamesRaw ? JSON.parse(localNamesRaw) : [];
      const names = Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []);
      const existingByName = new Map((serverPrinters || []).map(p => [p.name, p]));
      const mappings = [];
      for (const name of names) {
        let p = existingByName.get(name);
        if (!p) {
          const suffix = crypto.createHash('sha1').update(`${config.agentId}:${name}`).digest('hex').slice(0, 12);
          p = await post('/api/printers', { id: `win_${suffix}`, name, location: config.agentId, agentId: config.agentId, driver: 'windows', isActive: true, isDefault: (serverPrinters || []).length === 0 && mappings.length === 0, capabilities: { windows: true } });
          console.log(`Registered Windows printer in BillingAM: ${name}`);
        }
        mappings.push({ printerId: p.id, windowsPrinterName: name, mode: 'text' });
      }
      config.printers = mappings;
      console.log(`Auto-discovered printers: ${config.printers.map(p => `${p.printerId} -> ${p.windowsPrinterName}`).join(', ') || 'none'}`);
    } catch (e) {
      console.warn(`Printer auto-discovery failed: ${e.message}`);
      config.printers = [];
    }
  } else {
    console.log(`Configured printers: ${config.printers.map(p => `${p.printerId} -> ${p.windowsPrinterName}`).join(', ')}`);
  }
  await cycle();
  setInterval(cycle, Math.max(1000, Number(config.pollMs || 2000)));
}
main().catch(e => { console.error(e.stack || e.message); process.exit(1); });
