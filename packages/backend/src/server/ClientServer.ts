/**
 * ClientServer.ts
 *
 * HTTP- und WebSocket-Server für alle verbundenen Browser-Clients (Frontend-PWA).
 *
 * Aufgaben:
 *  - GET  /api/settings  → liefert die geladenen Settings als JSON
 *  - POST /api/settings  → speichert neue Settings (atomisch, tmp→rename)
 *  - GET  /api/server-info → { port, addresses } — LAN-Adressen für Geräte-Links
 *  - POST /api/preview-page  → startet temporäre Subscriptions für den Button-Picker-Dialog
 *  - DELETE /api/preview-page → beendet temporäre Subscriptions (Picker geschlossen)
 *  - WebSocket-Verbindungen verwalten (connect, disconnect, broadcast)
 *  - Eingehende KEY-PRESS-Nachrichten vom Browser ans HostManager weiterleiten
 *  - Snapshots bei neuem Client-Connect senden (via onNewClient-Callback)
 *  - Press-Tracker: verfolgt pro Client welche Buttons gerade gedrückt gehalten werden,
 *    damit bei unerwartetem Disconnect automatisch PRESSED=false gesendet wird
 *  - Graceful Shutdown: alle Clients sofort terminieren, Port sauber freigeben
 */
import * as http from 'http'
import * as fs from 'fs'
import * as path from 'path'
import { WebSocketServer, WebSocket } from 'ws'
import {
  BackendToFrontend,
  FrontendToBackend,
  Settings,
  SnapshotMessage,
  VSnapshotMessage,
} from '@cwp/shared'
import { PageNameResolver } from './pageNames'
import { readModuleCatalog, readModuleValue } from './moduleCatalog'
import { companionRpc, runModuleAction } from './moduleActions'
import { getLanAddresses } from './netInfo'

export type PressHandler = (hostId: string, page: number, row: number, col: number, pressed: boolean) => void
export type RotateHandler = (hostId: string, page: number, row: number, col: number, direction: 1 | -1) => void
export type PreviewPageHandler = (hostId: string, page: number, keysPerRow: number, rows: number) => void
export type PreviewPageRemoveHandler = (hostId: string, page: number) => void
export type VPressHandler = (deviceId: string, keyIndex: number, pressed: boolean) => void
export type DiscoveryToggleHandler = () => void

// Eindeutiger Key für einen gehaltenen Button
type PressKey = `${string}:${number}:${number}:${number}`

function pressKey(hostId: string, page: number, row: number, col: number): PressKey {
  return `${hostId}:${page}:${row}:${col}`
}

// Max. POST-Body-Größe (1 MB) — schützt vor Heap-Exhaustion durch bösartige Clients
const MAX_BODY_BYTES = 1024 * 1024

// Modul-Level, einmal alloziert — vorher pro serveStatic-Call neu erzeugt
const STATIC_MIME_TYPES: Record<string, string> = {
  '.html':  'text/html',
  '.js':    'application/javascript',
  '.css':   'text/css',
  '.png':   'image/png',
  '.svg':   'image/svg+xml',
  '.ico':   'image/x-icon',
  '.json':  'application/json',
  '.txt':   'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.woff':  'font/woff',
}

/**
 * HTTP + WebSocket Server für Frontend-Browser-Clients.
 */
export class ClientServer {
  private httpServer: http.Server
  private wss: WebSocketServer
  private clients = new Set<WebSocket>()
  private clientPresses = new Map<WebSocket, Set<PressKey>>()
  private onPress: PressHandler
  private onRotate?: RotateHandler
  private onSettingsUpdate?: (settings: Settings) => void
  private onPreviewPageAdd?: PreviewPageHandler
  private onPreviewPageRemove?: PreviewPageRemoveHandler
  private onVPress?: VPressHandler
  private onDiscoveryStart?: DiscoveryToggleHandler
  private onDiscoveryStop?: DiscoveryToggleHandler
  private settings: Settings
  private settingsPath: string
  private staticDir?: string
  // Seitennamen aus der Companion-HTTP-API (TTL-Cache, graceful bei Fehlern)
  private pageNames = new PageNameResolver()
  private actionHosts = new Set<string>()

  constructor(
    port: number,
    settings: Settings,
    settingsPath: string,
    onPress: PressHandler,
    onSettingsUpdate?: (s: Settings) => void,
    onPreviewPageAdd?: PreviewPageHandler,
    onPreviewPageRemove?: PreviewPageRemoveHandler,
    onRotate?: RotateHandler,
    onVPress?: VPressHandler,
    staticDir?: string,
    onDiscoveryStart?: DiscoveryToggleHandler,
    onDiscoveryStop?: DiscoveryToggleHandler,
  ) {
    this.settings = settings
    this.settingsPath = settingsPath
    this.onPress = onPress
    this.onRotate = onRotate
    this.onSettingsUpdate = onSettingsUpdate
    this.onPreviewPageAdd = onPreviewPageAdd
    this.onPreviewPageRemove = onPreviewPageRemove
    this.onVPress = onVPress
    this.staticDir = staticDir
    this.onDiscoveryStart = onDiscoveryStart
    this.onDiscoveryStop = onDiscoveryStop

    // ─── HTTP Server ────────────────────────────────────────────────────────
    this.httpServer = http.createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')

      if (req.method === 'OPTIONS') {
        res.writeHead(204)
        res.end()
        return
      }

      if (req.method === 'GET' && req.url === '/api/settings') {
        // Kein pretty-print — die API-Response wird nicht menschlich gelesen,
        // Frontend parst JSON sowieso. Spart 5-10 ms pro Request bei großem Settings-Objekt.
        const json = JSON.stringify(this.settings)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(json)

      } else if (req.method === 'GET' && req.url?.split('?')[0] === '/api/server-info') {
        // Netzwerk-Adressen dieses Rechners — der Geräte-Links-Dialog baut daraus
        // Adressen, die auch von anderen Geräten im LAN erreichbar sind (statt localhost).
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ port, addresses: getLanAddresses() }))

      } else if (req.method === 'POST' && req.url?.split('?')[0] === '/api/settings') {
        // Optionaler Query-Parameter ?client=<id>: identifiziert den speichernden Browser,
        // damit dieser den anschließenden settingsChanged-Broadcast ignorieren kann.
        const savingClientId =
          new URLSearchParams(req.url.split('?')[1] ?? '').get('client')?.slice(0, 64) || undefined
        let body = ''
        let aborted = false
        req.on('data', (chunk) => {
          if (aborted) return
          body += chunk
          if (body.length > MAX_BODY_BYTES) {
            aborted = true
            res.writeHead(413, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: 'Body too large' }))
            req.destroy()
          }
        })
        req.on('end', () => {
          if (aborted) return
          try {
            const incoming = JSON.parse(body) as Settings

            if (incoming.version !== '1.8.0') {
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end(JSON.stringify({ error: `Ungültige Schema-Version: ${incoming.version}` }))
              return
            }

            const tmpPath = this.settingsPath + '.tmp'
            fs.writeFileSync(tmpPath, JSON.stringify(incoming, null, 2), 'utf8')
            fs.renameSync(tmpPath, this.settingsPath)

            this.settings = incoming
            this.onSettingsUpdate?.(incoming)

            // Alle verbundenen Browser informieren — andere Geräte laden die Settings neu,
            // statt mit veraltetem Stand weiterzuarbeiten (Last-Write-Wins-Schutz).
            this.broadcast({ t: 'settingsChanged', clientId: savingClientId })

            console.log('[ClientServer] Settings gespeichert')
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: true }))

          } catch (err) {
            console.error('[ClientServer] Fehler beim Speichern der Settings:', err)
            res.writeHead(500, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: 'Interner Fehler beim Speichern' }))
          }
        })

      } else if (req.method === 'POST' && req.url === '/api/preview-page') {
        // Temporäre Subscriptions für den Button-Picker-Dialog starten
        // Body: { hostId, page, keysPerRow, rows }
        let body = ''
        let aborted = false
        req.on('data', (chunk) => {
          if (aborted) return
          body += chunk
          if (body.length > MAX_BODY_BYTES) {
            aborted = true
            res.writeHead(413, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: 'Body too large' }))
            req.destroy()
          }
        })
        req.on('end', () => {
          if (aborted) return
          try {
            const { hostId, page, keysPerRow, rows } = JSON.parse(body)
            if (!hostId || page === undefined || !keysPerRow || !rows) {
              res.writeHead(400, { 'Content-Type': 'application/json' })
              res.end(JSON.stringify({ error: 'hostId, page, keysPerRow, rows erforderlich' }))
              return
            }
            this.onPreviewPageAdd?.(hostId, page, keysPerRow, rows)
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ ok: true }))
          } catch {
            res.writeHead(400, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: 'Ungültiger Request-Body' }))
          }
        })

      } else if (req.method === 'POST' && req.url === '/api/module-action') {
        res.setHeader('Content-Type', 'application/json')
        // This endpoint is same-origin only; clients reference saved widgets, not arbitrary RPC calls.
        const origin = req.headers.origin
        if (origin && origin !== 'http://' + req.headers.host && origin !== 'https://' + req.headers.host) {
          res.writeHead(403); res.end(JSON.stringify({ error: 'Cross-origin action rejected' })); return
        }
        if (!req.headers['content-type']?.startsWith('application/json')) {
          res.writeHead(415); res.end(JSON.stringify({ error: 'JSON required' })); return
        }
        let body = '', aborted = false
        req.on('data', chunk => {
          if (aborted) return
          body += chunk
          if (body.length > 4096) { aborted = true; res.writeHead(413); res.end(); req.destroy() }
        })
        req.on('end', () => {
          if (aborted) return
          let panelId: unknown, elementId: unknown
          try { ({ panelId, elementId } = JSON.parse(body)) } catch { res.writeHead(400); res.end(JSON.stringify({ error: 'Invalid request' })); return }
          const element = this.settings.panels.find(p => p.id === panelId)?.elements.find(e => e.id === elementId)
          if (element?.type !== 'moduleAction') { res.writeHead(404); res.end(JSON.stringify({ error: 'Save the panel before running actions' })); return }
          const host = this.settings.hosts.find(h => h.id === element.action.hostId)
          if (!host) { res.writeHead(404); res.end(JSON.stringify({ error: 'Companion host missing' })); return }
          const key = host.host + ':' + (host.httpPort ?? 8000)
          if (this.actionHosts.has(key)) { res.writeHead(409); res.end(JSON.stringify({ error: 'Another action is being dispatched' })); return }
          this.actionHosts.add(key)
          void runModuleAction(companionRpc(host.host, host.httpPort ?? 8000), element.action)
            .then(() => { res.writeHead(202); res.end(JSON.stringify({ accepted: true })) })
            .catch(error => { console.error('[ModuleAction]', error); res.writeHead(502); res.end(JSON.stringify({ error: error instanceof Error ? error.message : 'Action unavailable' })) })
            .finally(() => this.actionHosts.delete(key))
        })

      } else if (req.method === 'GET' && ['/api/module-catalog', '/api/module-value'].includes(req.url?.split('?')[0] ?? '')) {
        const url = new URL(req.url!, 'http://localhost')
        const host = this.settings.hosts.find(h => h.id === url.searchParams.get('hostId'))
        const label = url.searchParams.get('label')
        const name = url.searchParams.get('name')
        const catalog = url.pathname === '/api/module-catalog'
        res.setHeader('Content-Type', 'application/json')
        res.setHeader('Cache-Control', 'no-store')
        if (!host || (!catalog && (!label || !name || label.length > 256 || name.length > 512))) {
          res.writeHead(400)
          res.end(JSON.stringify({ error: 'Invalid module request' }))
          return
        }
        const request = catalog
          ? readModuleCatalog(host.host, host.httpPort ?? 8000)
          : readModuleValue(host.host, host.httpPort ?? 8000, label!, name!).then(value => ({ value }))
        void request.then(result => {
          res.writeHead(200)
          res.end(JSON.stringify(result))
        }).catch(() => {
          res.writeHead(502)
          res.end(JSON.stringify({ error: 'Companion module data unavailable' }))
        })

      } else if (req.method === 'GET' && req.url?.startsWith('/api/page-names')) {
        // Alle Seitennamen eines Hosts als Batch (1…maxPages, parallel mit
        // Concurrency-Limit, TTL-Cache in pageNames.ts). Antwort: { names: {page: name} }
        const url = new URL(req.url, 'http://localhost')
        const hostId = url.searchParams.get('hostId')
        const host = this.settings.hosts.find((h) => h.id === hostId)
        if (!host) {
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: 'hostId erforderlich' }))
          return
        }
        const pages = Array.from({ length: host.maxPages ?? 99 }, (_, i) => i + 1)
        this.pageNames.resolveMany(host.host, host.httpPort ?? 8000, pages)
          .then((names) => {
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ names }))
          })
          .catch(() => {
            // resolveMany fängt Einzelfehler intern — doppelter Boden
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ names: {} }))
          })

      } else if (req.method === 'GET' && req.url?.startsWith('/api/page-name')) {
        // Seitenname via Companion-HTTP-API (Proxy, siehe pageNames.ts)
        // Query: hostId + page → { name } ('' wenn nicht ermittelbar)
        const url = new URL(req.url, 'http://localhost')
        const hostId = url.searchParams.get('hostId')
        const page = parseInt(url.searchParams.get('page') ?? '', 10)
        const host = this.settings.hosts.find((h) => h.id === hostId)
        if (!host || isNaN(page) || page < 1) {
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: 'hostId und page erforderlich' }))
          return
        }
        this.pageNames.resolve(host.host, host.httpPort ?? 8000, page)
          .then((name) => {
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ name }))
          })
          .catch(() => {
            // resolve() fängt intern schon alles — doppelter Boden
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ name: '' }))
          })

      } else if (req.method === 'POST' && (req.url === '/api/discovery/start' || req.url === '/api/discovery/stop')) {
        // mDNS-Discovery an/aus — Browse-on-demand solange das HostManagerModal offen ist.
        // Kein Body nötig; die Ergebnisse kommen als 'discovery'-Broadcast über den WS.
        if (req.url.endsWith('/start')) this.onDiscoveryStart?.()
        else this.onDiscoveryStop?.()
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: true }))

      } else if (req.method === 'DELETE' && req.url?.startsWith('/api/preview-page')) {
        // Picker-Subscriptions beenden
        // Query-Parameter: hostId + page
        const url = new URL(req.url, `http://localhost`)
        const hostId = url.searchParams.get('hostId')
        const page = parseInt(url.searchParams.get('page') ?? '', 10)
        if (!hostId || isNaN(page)) {
          res.writeHead(400, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ error: 'hostId und page erforderlich' }))
          return
        }
        this.onPreviewPageRemove?.(hostId, page)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: true }))

      } else {
        // Static file serving (für pakettierten Electron-Build)
        if (this.staticDir && req.method === 'GET') {
          this.serveStatic(req.url ?? '/', res)
        } else {
          res.writeHead(404)
          res.end()
        }
      }
    })

    // ─── WebSocket Server ─────────────────────────────────────────────────
    this.wss = new WebSocketServer({ server: this.httpServer })

    this.wss.on('connection', (ws: WebSocket, req: http.IncomingMessage) => {
      const ip = req.socket.remoteAddress ?? 'unknown'
      console.log(`[ClientServer] Client verbunden von ${ip}`)
      this.clients.add(ws)
      this.clientPresses.set(ws, new Set())

      this.emit('newClient', ws)

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as FrontendToBackend
          if (msg.t === 'press') {
            const key = pressKey(msg.hostId, msg.page, msg.row, msg.col)
            const presses = this.clientPresses.get(ws)
            if (presses) {
              if (msg.pressed) presses.add(key)
              else presses.delete(key)
            }
            this.onPress(msg.hostId, msg.page, msg.row, msg.col, msg.pressed)
          } else if (msg.t === 'rotate') {
            this.onRotate?.(msg.hostId, msg.page, msg.row, msg.col, msg.direction)
          } else if (msg.t === 'vPress') {
            this.onVPress?.(msg.deviceId, msg.keyIndex, msg.pressed)
          }
        } catch {
          console.warn('[ClientServer] Ungültige Nachricht vom Client')
        }
      })

      const cleanup = () => {
        this.clients.delete(ws)
        const presses = this.clientPresses.get(ws)
        if (presses && presses.size > 0) {
          console.warn(`[ClientServer] Client ${ip} getrennt mit ${presses.size} offenem/n Press(es) — sende PRESSED=false`)
          for (const key of presses) {
            const parts = key.split(':')
            const hostId = parts[0]
            const page = parseInt(parts[1])
            const row = parseInt(parts[2])
            const col = parseInt(parts[3])
            this.onPress(hostId, page, row, col, false)
          }
        }
        this.clientPresses.delete(ws)
      }

      ws.on('close', () => {
        console.log(`[ClientServer] Client getrennt (${ip})`)
        cleanup()
      })

      ws.on('error', (err) => {
        console.error(`[ClientServer] Client-Fehler: ${err.message}`)
        cleanup()
      })
    })

    this.httpServer.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        console.error(`[ClientServer] Port ${port} ist bereits belegt — laufenden Prozess beenden und neu starten.`)
        process.exit(1)
      } else {
        console.error('[ClientServer] Server-Fehler:', err)
      }
    })

    this.httpServer.listen(port, () => {
      console.log(`[ClientServer] HTTP+WS auf http://localhost:${port}`)
      console.log(`[ClientServer] Settings-API: http://localhost:${port}/api/settings`)
    })
  }

  broadcast(msg: BackendToFrontend): void {
    let json: string
    try {
      json = JSON.stringify(msg)
    } catch (err) {
      console.error('[ClientServer] Serialisierung fehlgeschlagen:', err)
      return
    }
    for (const ws of this.clients) {
      if (ws.readyState === WebSocket.OPEN) ws.send(json)
    }
  }

  sendSnapshotToClient(ws: WebSocket, snapshot: SnapshotMessage): void {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(snapshot))
  }

  sendVSnapshotToClient(ws: WebSocket, snapshot: VSnapshotMessage): void {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(snapshot))
  }

  sendToClient(ws: WebSocket, msg: object): void {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg))
  }

  onNewClient(handler: (ws: WebSocket) => void): void {
    this.newClientListeners.push(handler)
  }

  close(): Promise<void> {
    return new Promise((resolve, reject) => {
      for (const ws of this.clients) ws.terminate()
      this.clients.clear()

      this.wss.close()
      if (typeof (this.httpServer as any).closeAllConnections === 'function') {
        ;(this.httpServer as any).closeAllConnections()
      }
      this.httpServer.close((err) => (err ? reject(err) : resolve()))
    })
  }

  private newClientListeners: Array<(ws: WebSocket) => void> = []

  private emit(event: 'newClient', ws: WebSocket): void {
    if (event === 'newClient') {
      for (const l of this.newClientListeners) l(ws)
    }
  }

  /**
   * Serviert statische Dateien aus this.staticDir.
   * Fallback: index.html für SPA-Routing (alle nicht-gefundenen Pfade → index.html).
   * Nutzt fs.promises.stat — blockiert den Event-Loop nicht.
   */
  private async serveStatic(urlPath: string, res: http.ServerResponse): Promise<void> {
    const staticDir = this.staticDir!
    // URL-Pfad normalisieren (query-string entfernen, path-traversal verhindern)
    const safePath = urlPath.split('?')[0].replace(/\.\./g, '')
    const filePath = safePath === '/' || safePath === ''
      ? path.join(staticDir, 'index.html')
      : path.join(staticDir, safePath)

    const ext = path.extname(filePath)
    const mime = STATIC_MIME_TYPES[ext] ?? 'application/octet-stream'

    try {
      const stat = await fs.promises.stat(filePath)
      if (stat.isFile()) {
        res.writeHead(200, { 'Content-Type': mime })
        fs.createReadStream(filePath).pipe(res)
        return
      }
    } catch {
      // Datei nicht gefunden → SPA-Fallback unten
    }

    // SPA-Fallback: index.html für alle unbekannten Pfade
    const indexPath = path.join(staticDir, 'index.html')
    try {
      await fs.promises.stat(indexPath)
      res.writeHead(200, { 'Content-Type': 'text/html' })
      fs.createReadStream(indexPath).pipe(res)
    } catch {
      res.writeHead(404)
      res.end()
    }
  }
}
