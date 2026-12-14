// ─── Settings Types (spiegeln CompanionWebpannelSettings.schema.json v1.8.0) ───

export interface Settings {
  version: '1.8.0'
  /** UI language code (e.g. 'de', 'en'). Applied to all clients without a per-device override. */
  language?: string
  /** Custom path to this settings file (~-normalized). Stored so cloud-synced copies can self-identify. */
  settingsPath?: string
  activeHostId: string
  hosts: HostProfile[]
  panels: Panel[]
  /** Backend-Server-Konfiguration (optional — default port: 8080) */
  server?: { port?: number }
  /**
   * Globaler Button-Render-Style (app-weit, alle Panels):
   *   'default'       — Buttons rendern wie konfiguriert (Default)
   *   'broadcast-led' — Broadcast-LED-Overlay: stülpt sich über alle CompanionButtons
   *                     und re-interpretiert die Companion-Farben — bgColor wird zur
   *                     LED-Signalfarbe (durchleuchtet die dunkle Kappe + färbt den
   *                     Text-Glow), textColor bleibt Legenden-Farbe. Dunkle Farben
   *                     (Companion-Schwarz) = LED aus. Spec: BroadcastLED-Style.md.
   * Unabhängig davon: render.physicalStyle (Dome) bleibt eine Per-Button-Option.
   */
  buttonStyle?: 'default' | 'broadcast-led'
}

export interface HostProfile {
  id: string
  name: string
  host: string
  satellite: { wsPort: number }
  /**
   * Admin-/HTTP-API-Port von Companion (Default 8000). Wird für den
   * Seitennamen-Proxy (/api/page-name) genutzt — braucht `http_api_enabled`
   * in Companion (Default: an) und eigene Firewall-Freigabe am Companion-Host.
   */
  httpPort?: number
  notes?: string
  /** Automatisch beim Start verbinden. Default: true */
  autoConnect?: boolean
  /** In der Toolbar als Status-Dot anzeigen. Default: true */
  showInToolbar?: boolean
  /** Buttons pro Zeile im Picker-Grid. Default: 8 */
  gridCols?: number
  /** Zeilen im Picker-Grid. Default: 4 */
  gridRows?: number
  /** Maximale Anzahl Pages im Picker-Dropdown. Default: 99 */
  maxPages?: number
  /** Lokale Page-Namen. Key = Page-Nummer (1-basiert). */
  pageNames?: Record<number, string>
}

// ─── Canvas / Element Types ───────────────────────────────────────────────────

export interface CompanionRef {
  hostId: string
  page: number
  row: number
  col: number
}

export interface BaseElement {
  id: string
  type: string
  x: number
  y: number
  w: number
  h: number
  z: number
  /** Named layer group: 0=Background, 1=Lower, 2=Main, 3=Overlay. Optional — defaults by type. */
  layer?: number
  locked?: boolean
}

/** Default layer for each element type (0=Background … 3=Overlay) */
export function defaultLayerFor(type: string): number {
  if (type === 'shape') return 0
  if (type === 'label') return 3
  return 2 // companionButton, channelStrip, virtualCompanionDeck
}

export interface CompanionButtonElement extends BaseElement {
  type: 'companionButton'
  ref: CompanionRef
  render?: {
    centerBitmap?: boolean
    bitmapSize?: number
    enforceMinSize?: boolean
    /** Bitmap anzeigen (Companion-Grafik). Default: false — Text ist bereits in Bitmap eingebettet */
    showBitmap?: boolean
    /** Bitmap auf Container skalieren (objectFit: contain). Default: true */
    scaleBitmap?: boolean
    /** Text-Overlay anzeigen. Default: true */
    showText?: boolean
    /** Companion bgColor als Hintergrund anwenden. Default: true */
    showBgColor?: boolean
    textAlign?: 'center' | 'top' | 'bottom'
    borderRadius?: number
    opacity?: number
    /** Schriftgröße des Text-Overlays in px. Default: 11 */
    fontSize?: number
    /**
     * Physischer Taster (Dome) — PRO BUTTON, unabhängig vom globalen buttonStyle:
     * matte Gummi-/Kunststoff-Kappe in Vertiefung mit konkaver Mulde. Default: false.
     * Hat Vorrang vor dem globalen Broadcast-LED-Style.
     */
    physicalStyle?: boolean
    /**
     * Nur wirksam bei globalem buttonStyle 'broadcast-led': Kappe bleibt IMMER auf
     * Referenz-Schwarz #1d1f23 — die Companion-Farbe wirkt nur noch als LED
     * (Radial-/Außen-/Text-Glow), auch im Aktiv-Zustand. Default: false.
     */
    forceBlackCap?: boolean
  }
}

export interface ShapeElement extends BaseElement {
  type: 'shape'
  style: {
    fill: string
    stroke?: string
    strokeWidth?: number
    borderRadius?: number
    /** Oberflächen-Finish: 'flat' = flach (Default), 'plastic' = Kunststoff-Relief mit Glanz + Körnung */
    finish?: 'flat' | 'plastic'
  }
}

export type ModuleActionValue = string | number | boolean | null | (string | number | boolean)[]
export interface ModuleActionBinding {
  hostId: string
  connectionId: string
  definitionId: string
  options: Record<string, ModuleActionValue>
}
export interface ModuleActionElement extends BaseElement {
  type: 'moduleAction'
  text: string
  action: ModuleActionBinding
  color?: string
}

export interface ModuleVariableBinding {
  hostId: string
  label: string
  name: string
}

export interface LabelElement extends BaseElement {
  type: 'label'
  text: string
  variable?: ModuleVariableBinding
  style?: {
    color?: string
    fontSize?: number
    fontFamily?: string
    fontWeight?: string
    align?: 'left' | 'center' | 'right'
  }
}

export interface MeterElement extends BaseElement {
  type: 'meter'
  source: {
    ref: CompanionRef
    field: 'text'
    parser: 'db'
  }
  style?: {
    min?: number
    max?: number
    peakHoldMs?: number
    zones?: Array<{ to: number; color: string }>
  }
}

export interface ChannelStripElement extends BaseElement {
  type: 'channelStrip'

  style: {
    /** Accent-Farbe für 20px Color Stripe (hex). Default: '#4a9eff' */
    color: string
    /** Statischer Channel-Name (Fallback wenn kein nameIndex konfiguriert) */
    name?: string
    /** Mono-Modus: nur ein Meter-Bar, Pan-Indicator ausgegraut */
    mono?: boolean
    /** dBFS ab dem Clip-LED blinkt. Default: 0 */
    clipThreshold?: number
    /** Anzahl SUB-ROTATE-Events bei Shift+Scroll. Default: 10 */
    coarseMultiplier?: number
    /** Mute-Logik umkehren: true wenn aktive Feedback-Farbe = unmuted (z.B. vMix invertiert) */
    invertMute?: boolean
    /** Drum Wheel ausblenden (default: true = sichtbar) */
    showWheel?: boolean
  }

  refs: {
    /**
     * Haupt-Button: Mute (SUB-PRESS + bgColor) + Fader (SUB-ROTATE) + Daten (TEXT)
     */
    button: {
      ref: CompanionRef
      /** Trennzeichen für Multi-Wert TEXT-Feld. Default: '|' */
      textSeparator?: string
      /** TEXT-Index für Meter L dB-Wert. Default: 0 */
      meterLIndex?: number
      /** TEXT-Index für Meter R dB-Wert. Optional */
      meterRIndex?: number
      /** TEXT-Index für Fader Level (Fader-Bar + dB-Anzeige). Optional */
      levelIndex?: number
      /** TEXT-Index für Channel Name. Optional — Fallback: style.name */
      nameIndex?: number
    }
    /** Solo-Button (optional). Ausgegraut wenn nicht konfiguriert. */
    solo?: CompanionRef
    /** Pan-Indicator Datenquelle (optional). TEXT = Pan-Wert. */
    pan?: CompanionRef
  }
}

export interface VirtualCompanionDeckElement extends BaseElement {
  type: 'virtualCompanionDeck'
  /** Host-ID aus settings.hosts — gegen diesen Host wird ADD-DEVICE gesendet */
  hostId: string
  /** Stabile Device-ID (Format: "cwp-<8hex>"), einmalig generiert, persistent */
  deviceId: string
  /** Surface-Name wie er in Companions Surface-Configuration-UI erscheint */
  surfaceName: string
  /** Grid-Konfiguration: cols = KEYS_PER_ROW, rows × cols = KEYS_TOTAL */
  grid: { cols: number; rows: number }
  /** Hintergrund-Shape des Decks */
  style: {
    fill: string         // Hintergrundfarbe hex, Default '#1e3a5f'
    opacity: number      // 0–1, Default 0.85
    borderRadius: number // px, Default 8
    padding: number      // px rundum (innen), Default 8
    gap: number          // px zwischen Buttons, Default 5
  }
  /** Button-Darstellung (deck-weit, identisch zu CompanionButtonElement.render) */
  render?: {
    showBitmap?: boolean    // Default false
    scaleBitmap?: boolean   // Default true
    showText?: boolean      // Default true
    showBgColor?: boolean   // Default true
    borderRadius?: number   // Button-Eckenradius px, Default 4
    fontSize?: number       // Text-Overlay px, Default 11
    textAlign?: 'center' | 'top' | 'bottom'
    emptyButtonColor?: string  // Hintergrundfarbe leerer Buttons, Default '#111'
  }
}

export type AnyElement =
  | CompanionButtonElement
  | ShapeElement
  | LabelElement
  | ModuleActionElement
  | MeterElement
  | ChannelStripElement
  | VirtualCompanionDeckElement

export interface Panel {
  id: string
  name: string
  /**
   * @deprecated Zoom ist geräte-lokal (localStorage, siehe frontend utils/deviceView.ts).
   * Das Feld bleibt aus Schema-Kompatibilität bestehen, wird aber nicht mehr gelesen.
   */
  zoom: number
  /** @deprecated Fit-to-Window ist geräte-lokal — wird nicht mehr gelesen. */
  autoZoom?: boolean
  defaultMode: 'view' | 'edit'
  grid: { enabled: boolean; size: number; snap: boolean }
  canvas?: { width?: number; height?: number; background?: string; texture?: string }
  elements: AnyElement[]
}

// ─── WebSocket Messages (Backend ↔ Frontend) ─────────────────────────────────

/** Key state as held in memory */
export interface KeyState {
  bgColor?: string
  textColor?: string
  text?: string
  /** Raw-RGB-Base64 (Companion ≤ 4.3) ODER Data-URL "data:image/webp;base64,…" (ab 5.0) */
  bitmap?: string
}

/** Backend → Frontend: one key changed */
export interface DeltaMessage {
  t: 'delta'
  hostId: string
  page: number
  row: number
  col: number
  bgColor?: string
  textColor?: string
  text?: string
  /** Raw-RGB-Base64 (Companion ≤ 4.3) ODER Data-URL "data:image/webp;base64,…" (ab 5.0) */
  bitmap?: string
}

/** Backend → Frontend: full state dump for a (hostId, page) — sent on connect */
export interface SnapshotMessage {
  t: 'snapshot'
  hostId: string
  page: number
  /** "row:col" → state */
  keys: Record<string, KeyState>
}

/** Backend → Frontend: Companion version info after handshake */
export interface HostInfoMessage {
  t: 'hostInfo'
  hostId: string
  companionVersion: string
  apiVersion: string
}

/** Backend → Frontend: Satellite connection status changed */
export interface SessionStatusMessage {
  t: 'sessionStatus'
  hostId: string
  /**
   * connecting  — Verbindungsaufbau läuft
   * connected   — Companion verbunden, Subscriptions aktiv
   * stale       — Verbindung unterbrochen, Reconnect läuft
   * error       — Verbindungsfehler (generisch)
   * caps-disabled — CAPS SUBSCRIPTIONS=0: Feature in Companion Settings deaktiviert
   */
  status: 'connecting' | 'connected' | 'stale' | 'error' | 'caps-disabled'
}

/** Frontend → Backend: user pressed or released a button */
export interface PressMessage {
  t: 'press'
  hostId: string
  page: number
  row: number
  col: number
  pressed: boolean
}

/** Frontend → Backend: fader rotate via drum wheel */
export interface RotateMessage {
  t: 'rotate'
  hostId: string
  page: number
  row: number
  col: number
  direction: 1 | -1
}

/** Backend → Frontend: ein Virtual-Deck-Button hat sich geändert */
export interface VDeltaMessage {
  t: 'vDelta'
  deviceId: string
  keyIndex: number
  bgColor?: string
  textColor?: string
  text?: string
  bitmap?: string
}

/** Backend → Frontend: mehrere Virtual-Deck-Button-Updates gebündelt (Batch-Optimierung) */
export interface VDeltaBatchMessage {
  t: 'vDeltaBatch'
  deltas: VDeltaMessage[]
}

/** Backend → Frontend: kompletter Snapshot aller Keys eines Virtual Decks — bei Connect */
export interface VSnapshotMessage {
  t: 'vSnapshot'
  deviceId: string
  /** keyIndex als String-Key → KeyState */
  keys: Record<string, KeyState>
}

/** Backend → Frontend: Verbindungsstatus einer VirtualSurfaceSession */
export interface VSessionStatusMessage {
  t: 'vSessionStatus'
  deviceId: string
  status: 'connecting' | 'connected' | 'stale' | 'error' | 'version-error'
}

/** Frontend → Backend: User klickt Button im Virtual Deck */
export interface VPressMessage {
  t: 'vPress'
  deviceId: string
  keyIndex: number
  pressed: boolean
}

/** Per mDNS gefundene Companion-Instanz (Bonjour-Announce ab Companion 5.0) */
export interface DiscoveredHost {
  /** Eindeutig pro Instanz — mDNS fqdn */
  id: string
  /** Instanz-Name aus dem mDNS-Announce */
  name: string
  /** Erste nicht-link-locale IPv4-Adresse */
  address: string
  /** Satellite-WS-Port (Default 16623) */
  port: number
  /** TXT-Record protocolVersion (Satellite-API-Version), falls announced */
  apiVersion?: string
}

/** Backend → Frontend: aktueller Stand der mDNS-Discovery (komplette Liste, kein Delta) */
export interface DiscoveryMessage {
  t: 'discovery'
  hosts: DiscoveredHost[]
}

/**
 * Backend → Frontend: die Settings wurden (von irgendeinem Client) gespeichert.
 * Andere Clients laden daraufhin neu — sonst würde ein Gerät mit altem Stand
 * beim nächsten Speichern die Änderungen des anderen überschreiben.
 */
export interface SettingsChangedMessage {
  t: 'settingsChanged'
  /** ID des speichernden Clients (Query-Parameter ?client= am POST) — dieser ignoriert die Nachricht */
  clientId?: string
}

export type BackendToFrontend =
  | SettingsChangedMessage
  | DeltaMessage
  | SnapshotMessage
  | SessionStatusMessage
  | HostInfoMessage
  | VDeltaMessage
  | VDeltaBatchMessage
  | VSnapshotMessage
  | VSessionStatusMessage
  | DiscoveryMessage
export type FrontendToBackend = PressMessage | RotateMessage | VPressMessage

// ─── Helpers ─────────────────────────────────────────────────────────────────

/** Schlüssel für hostId:page Lookups (z.B. als Snapshot-Prefix) */
export function pageKey(hostId: string, page: number): string {
  return `${hostId}:${page}`
}
