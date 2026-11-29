export interface CommandTicket {
  written: Promise<void>;
  acknowledged: Promise<unknown>;
}

export const MAX_STREAM_RANGE_COMMANDS = 256;
/** Один нативный участок не длиннее этого числа строк; обрезается только по границе штриха. */
export const NATIVE_SEGMENT_MAX_COMMANDS = 5000;

/** Стандартный приёмный буфер GRBL (128 байт, из них 127 пригодны для счёта символов). */
export const GRBL_STANDARD_STREAM_BUDGET = 127;
/**
 * Безопасное окно, если ёмкость контроллера неизвестна (строка [OPT:...] не распознана):
 * одна-две короткие строки, чтобы никогда не переполнить буфер любой прошивки.
 */
export const GRBL_SAFE_STREAM_BUDGET = 48;

/**
 * GRBL $I reports total RX capacity, unlike Bf which reports currently free bytes.
 * Допускаются дополнительные поля после ёмкости (например, у расширенных прошивок).
 */
export function grblReceiveCapacity(line: string): number | null {
  const match = /^\[OPT:[^,\]\r\n]*,\d+,(\d+)(?:,[^\]\r\n]*)?\]$/.exec(line);
  const capacity = match ? Number(match[1]) : NaN;
  return Number.isInteger(capacity) && capacity >= 2 && capacity <= 65536 ? capacity : null;
}

export function grblStreamBudget(capacity: number | null): number {
  if (capacity === null) return GRBL_SAFE_STREAM_BUDGET;
  return Math.max(0, Math.min(capacity - 1, GRBL_STANDARD_STREAM_BUDGET));
}

/** Only explicit linear movement enters the window; configuration and barriers never do. */
export function isBufferedMotion(command: string, budget: number): boolean {
  if (budget <= 0 || command.length + 1 > budget || command.length > 79 || /[^\x09\x20-\x7e]/.test(command)) return false;
  const word = /([A-Z])\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))/gi;
  const words = [...command.matchAll(word)];
  if (!words.length || command.replace(word, "").trim()) return false;
  const seen = new Set<string>();
  const modalGroups = new Set<string>();
  let linear = false, coordinate = false;
  for (const match of words) {
    const key = match[1]!.toUpperCase(), value = Number(match[2]);
    if (!Number.isFinite(value)) return false;
    if (key === "G") {
      const group = value === 1 ? "motion" : value === 90 || value === 91 ? "distance" : value === 94 ? "feed" : null;
      if (!group || modalGroups.has(group)) return false;
      modalGroups.add(group);
      if (value === 1) linear = true;
    } else {
      if (!"XYZF".includes(key) || seen.has(key) || (key === "F" && value <= 0)) return false;
      seen.add(key);
      if (key !== "F") coordinate = true;
    }
  }
  return linear && coordinate;
}

/**
 * Multiple acknowledged-in-order lines, but at most one unfinished host write.
 * The caller owns cancellation, RX framing and controller error handling.
 */
export async function streamMotionRange(commands: readonly string[], start: number, end: number, options: {
  budget: number;
  dispatch: (command: string) => CommandTicket;
  ready: () => Promise<void>;
  assertActive: () => void;
  onAcknowledged: (index: number) => void;
}): Promise<void> {
  type Flight = { bytes: number; settled: boolean; error?: unknown; result: Promise<void> };
  const flights: Flight[] = [];
  let used = 0;
  const collect = () => {
    while (flights[0]?.settled) {
      const flight = flights.shift()!;
      used -= flight.bytes;
      if (flight.error !== undefined) throw flight.error;
    }
  };
  for (let index = start; index < end; index++) {
    const command = commands[index]!;
    if (!isBufferedMotion(command, options.budget)) throw new Error("Команда не подходит для буферизованной отправки.");
    const bytes = command.length + 1; // ASCII plus the single GRBL LF.
    collect();
    while (used + bytes > options.budget || flights.length >= 8) {
      await flights[0]!.result;
      collect();
      options.assertActive();
    }
    await options.ready();
    options.assertActive();
    const ticket = options.dispatch(command);
    const flight: Flight = { bytes, settled: false, result: Promise.resolve() };
    used += bytes;
    flights.push(flight);
    flight.result = ticket.acknowledged.then(() => {
      options.assertActive();
      options.onAcknowledged(index);
    }).catch(error => { flight.error = error; }).finally(() => { flight.settled = true; });
    // Never put an entire stroke into the native/browser writer's own queue:
    // STOP needs to invalidate the current write before another one is issued.
    await Promise.race([ticket.written, ticket.acknowledged.then(() => ticket.written)]);
    collect();
    options.assertActive();
  }
  while (flights.length) {
    await flights[0]!.result;
    collect();
    options.assertActive();
  }
}

/* ---------- Нативный поток отправки (Windows) ----------
 * Участок задания целиком уходит в отдельный поток приложения: он сам считает окно буфера,
 * ждёт `ok`, следит за паузой и таймаутами. Страница получает только события прогресса
 * и контрольных точек, поэтому её заминки больше не останавливают станок.
 * Если нативного моста нет (браузер, macOS), используется прежняя отправка из страницы.
 */

interface NativeBridgeCall {
  call: (action: string, payload?: Record<string, unknown>) => Promise<unknown>;
}
interface NativeStreamWindow {
  __openhandSerialBridge?: NativeBridgeCall;
  chrome?: { webview?: { addEventListener: (type: "message", listener: (event: { data?: unknown }) => void) => void } };
}
interface NativeStreamEvent {
  streamId?: string;
  kind?: string;
  acknowledged?: number;
  mark?: number;
}
interface NativeStreamHandlers {
  progress: (event: { acknowledged: number }) => void;
  checkpoint: (event: { mark: number }) => void;
}

const nativeWindow = (): NativeStreamWindow | null =>
  typeof window === "undefined" ? null : (window as unknown as NativeStreamWindow);

let nativeStreamProbe: Promise<boolean> | null = null;
let nativeStreamKnownAvailable = false;
let nativeStreamListening = false;
const nativeStreamHandlers = new Map<string, NativeStreamHandlers>();

function listenForNativeStreamEvents(): void {
  if (nativeStreamListening) return;
  const host = nativeWindow()?.chrome?.webview;
  if (!host) return;
  nativeStreamListening = true;
  host.addEventListener("message", event => {
    const message = event.data as { bridge?: string; type?: string; payload?: NativeStreamEvent } | undefined;
    if (message?.bridge !== "serial" || message.type !== "stream" || !message.payload?.streamId) return;
    const handlers = nativeStreamHandlers.get(message.payload.streamId);
    if (!handlers) return;
    if (message.payload.kind === "progress" && typeof message.payload.acknowledged === "number")
      handlers.progress({ acknowledged: message.payload.acknowledged });
    else if (message.payload.kind === "checkpoint" && typeof message.payload.mark === "number")
      handlers.checkpoint({ mark: message.payload.mark });
  });
}

/** Есть ли нативный поток отправки. Результат проверяется один раз за сеанс. */
export function nativeStreamAvailable(): Promise<boolean> {
  const bridge = nativeWindow()?.__openhandSerialBridge;
  if (!bridge || typeof bridge.call !== "function") return Promise.resolve(false);
  nativeStreamProbe ??= bridge.call("streamCapabilities").then(
    result => {
      nativeStreamKnownAvailable = Number((result as { version?: number } | null)?.version ?? 0) >= 1;
      return nativeStreamKnownAvailable;
    },
    () => false,
  );
  return nativeStreamProbe;
}

/** Сообщает нативному потоку о паузе и продолжении (кроме самой команды `!` / `~`). */
export function setNativeStreamPaused(paused: boolean): void {
  const bridge = nativeWindow()?.__openhandSerialBridge;
  if (!nativeStreamKnownAvailable || !bridge) return;
  void bridge.call("streamPause", { paused }).catch(() => undefined);
}

function newStreamId(): string {
  return `stream-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Отправляет строки [start, end) нативным потоком. marks — индексы строк (абсолютные),
 * перед которыми задание безопасно можно продолжить (начало штриха): нативный поток дожидается
 * опустошения планировщика и присылает событие, а страница сохраняет точку восстановления.
 */
export async function streamNativeSegment(options: {
  commands: readonly string[];
  start: number;
  end: number;
  budget: number;
  marks: readonly number[];
  ackTimeoutMs: number;
  assertActive: () => void;
  onAcknowledged: (index: number) => void;
  onCheckpoint: (mark: number) => void;
}): Promise<void> {
  const bridge = nativeWindow()?.__openhandSerialBridge;
  if (!bridge) throw new Error("Нативный поток команд недоступен.");
  listenForNativeStreamEvents();
  const { commands, start, end, budget } = options;
  const lines = commands.slice(start, end);
  const modes = lines.map(line => (isBufferedMotion(line, budget) ? "1" : "0")).join("");
  const streamId = newStreamId();
  nativeStreamHandlers.set(streamId, {
    progress: event => {
      if (event.acknowledged <= 0) return;
      try { options.onAcknowledged(start + event.acknowledged - 1); } catch { /* остановка обрабатывается ниже */ }
    },
    checkpoint: event => {
      try { options.onCheckpoint(start + event.mark); } catch { /* сохранение точки не должно ронять поток */ }
    },
  });
  options.assertActive();
  try {
    await bridge.call("streamJob", {
      streamId,
      lines,
      modes,
      budget,
      marks: options.marks.map(mark => mark - start),
      ackTimeoutMs: options.ackTimeoutMs,
    });
  } catch (error) {
    options.assertActive(); // СТОП или отмена сообщаются как остановка, а не как сбой
    throw error;
  } finally {
    nativeStreamHandlers.delete(streamId);
  }
  options.assertActive();
  options.onAcknowledged(end - 1);
}
