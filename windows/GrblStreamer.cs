using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;

namespace OpenHand;

internal sealed record StreamJob(
    string StreamId,
    string ConnectionId,
    string[] Lines,
    bool[] Buffered,
    int Budget,
    int[] Marks,
    int AckTimeoutMs);

internal readonly record struct StreamSummary(int Acknowledged, int Total);

internal sealed class StreamFailureException : Exception
{
    public StreamFailureException(string message) : base(message) { }
}

/// <summary>
/// Потоковая отправка G-code в GRBL в отдельном потоке, независимом от потока интерфейса.
/// Протокол: счёт символов (character counting). Строка уходит, только если вместе с уже
/// отправленными и ещё не подтверждёнными (ok) строками укладывается в окно Budget.
/// Строки, не являющиеся «буферизуемым движением» (смена пера, паузы G4), отправляются
/// поодиночке после полного опустошения окна: их ok приходит только после того, как
/// планировщик контроллера отработал всё предыдущее.
/// Пауза: пока контроллер сообщает Hold или JS запросил паузу, новые строки не отправляются.
/// Сверка при паузе: в состоянии Hold:0 позиция не должна меняться; иначе поток прерывается.
/// </summary>
internal sealed class GrblStreamer
{
    private const int MaxInFlightLines = 32;
    private const int StatusPollMs = 250;
    private const int WriteTimeoutMs = 5000;
    private const double HoldDriftMm = 0.15;
    private static readonly Regex Dwell = new(@"^G0?4P", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    private static readonly Regex DwellTime = new(@"^G0?4P([0-9.]+)", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    private readonly object _gate = new();
    private readonly Func<byte[], string, Task> _write;
    private readonly Action<string, object> _emit;
    private readonly Queue<(int Index, int Bytes)> _inFlight = new();
    private readonly StringBuilder _tail = new();

    private StreamJob? _job;
    private bool _active;
    private bool _cancelled;
    private string? _failure;
    private bool _userPaused;
    private int _used;
    private int _acknowledged;
    private string _state = "";
    private long _lastStatusAt;
    private long _lastPollAt;
    private long _lastProgressAt;
    private long _lastEmitAt;
    private (string Kind, double X, double Y)? _position;
    private (string Kind, double X, double Y)? _holdPosition;

    public GrblStreamer(Func<byte[], string, Task> write, Action<string, object> emit)
    {
        _write = write;
        _emit = emit;
    }

    private static long Now() => Stopwatch.GetTimestamp();
    private static double ElapsedMs(long since) => (Stopwatch.GetTimestamp() - since) * 1000.0 / Stopwatch.Frequency;

    public Task<StreamSummary> RunAsync(StreamJob job)
    {
        lock (_gate)
        {
            if (_active) throw new InvalidOperationException("Поток команд уже выполняется.");
            _job = job;
            _active = true;
            _cancelled = false;
            _failure = null;
            _inFlight.Clear();
            _tail.Clear();
            _used = 0;
            _acknowledged = 0;
            _state = "";
            _position = null;
            _holdPosition = null;
            var now = Now();
            _lastStatusAt = _lastPollAt = _lastProgressAt = _lastEmitAt = now;
        }

        var completion = new TaskCompletionSource<StreamSummary>(TaskCreationOptions.RunContinuationsAsynchronously);
        var thread = new Thread(() => RunThread(job, completion))
        {
            IsBackground = true,
            Name = "OpenHand-GrblStreamer",
            Priority = ThreadPriority.AboveNormal
        };
        thread.Start();
        return completion.Task;
    }

    private void RunThread(StreamJob job, TaskCompletionSource<StreamSummary> completion)
    {
        StreamSummary summary = default;
        Exception? error = null;
        try { summary = Execute(job); }
        catch (Exception exception) { error = exception; }
        lock (_gate)
        {
            _active = false;
            _userPaused = false;
            _inFlight.Clear();
            _used = 0;
            Monitor.PulseAll(_gate);
        }
        if (error is null) completion.SetResult(summary);
        else completion.SetException(error);
    }

    public void SetPaused(bool paused)
    {
        lock (_gate)
        {
            _userPaused = paused;
            Monitor.PulseAll(_gate);
        }
    }

    public void Cancel()
    {
        lock (_gate)
        {
            if (_active) _cancelled = true;
            _userPaused = false;
            Monitor.PulseAll(_gate);
        }
    }

    /// <summary>
    /// Вызывается потоком чтения для каждого принятого блока. Пока поток активен, строки «ok»
    /// поглощаются (их считает отправитель), остальные строки возвращаются на страницу целиком.
    /// Недописанная строка удерживается до перевода строки, как это делает и сама страница.
    /// </summary>
    public byte[] Consume(byte[] data)
    {
        lock (_gate)
        {
            if (!_active)
            {
                if (_tail.Length == 0) return data;
                var combined = new byte[_tail.Length + data.Length];
                for (var i = 0; i < _tail.Length; i++) combined[i] = (byte)_tail[i];
                Buffer.BlockCopy(data, 0, combined, _tail.Length, data.Length);
                _tail.Clear();
                return combined;
            }

            var output = new StringBuilder(data.Length);
            foreach (var value in data)
            {
                if (value == (byte)'\n')
                {
                    var line = _tail.ToString().TrimEnd('\r');
                    _tail.Clear();
                    if (!HandleLine(line)) output.Append(line).Append('\n');
                }
                else
                {
                    _tail.Append((char)value);
                    if (_tail.Length > 4096)
                    {
                        output.Append(_tail.ToString());
                        _tail.Clear();
                    }
                }
            }

            var bytes = new byte[output.Length];
            for (var i = 0; i < bytes.Length; i++) bytes[i] = (byte)output[i];
            return bytes;
        }
    }

    // ---- вызывается под блокировкой _gate ----

    private bool HandleLine(string line)
    {
        if (line.Length == 0) return true;
        if (line[0] == '<')
        {
            ParseStatus(line);
            return false;
        }
        if (line.Equals("ok", StringComparison.OrdinalIgnoreCase))
        {
            Acknowledge();
            return true;
        }
        if (line.StartsWith("error", StringComparison.OrdinalIgnoreCase))
        {
            var head = _inFlight.Count > 0 ? Describe(_inFlight.Peek().Index) : "?";
            Fail($"Контроллер отклонил строку «{head}»: {line}");
            return false;
        }
        if (line.StartsWith("ALARM", StringComparison.OrdinalIgnoreCase))
        {
            Fail($"Контроллер сообщил: {line}");
            return false;
        }
        if (line.StartsWith("Grbl ", StringComparison.Ordinal))
        {
            Fail("Контроллер перезапущен во время записи.");
            return false;
        }
        return false;
    }

    private string Describe(int index) =>
        _job is { } job && index >= 0 && index < job.Lines.Length ? job.Lines[index] : "G4P0.01";

    private void Acknowledge()
    {
        if (_inFlight.Count == 0 || _job is null) return;
        var (index, bytes) = _inFlight.Dequeue();
        _used = Math.Max(0, _used - bytes);
        if (index >= 0) _acknowledged = Math.Max(_acknowledged, index + 1);
        _lastProgressAt = Now();
        if (index >= 0 && (_acknowledged >= _job.Lines.Length || ElapsedMs(_lastEmitAt) >= 100))
        {
            _lastEmitAt = Now();
            _emit("stream", new { streamId = _job.StreamId, kind = "progress", acknowledged = _acknowledged });
        }
        Monitor.PulseAll(_gate);
    }

    private void ParseStatus(string line)
    {
        var end = line.IndexOfAny(new[] { '|', '>' });
        if (end < 1) return;
        _state = line.Substring(1, end - 1);
        _lastStatusAt = Now();

        var kind = "MPos:";
        var at = line.IndexOf(kind, StringComparison.Ordinal);
        if (at < 0)
        {
            kind = "WPos:";
            at = line.IndexOf(kind, StringComparison.Ordinal);
        }
        if (at >= 0 && TryParsePair(line, at + 5, out var x, out var y)) _position = (kind, x, y);

        if (_state == "Hold:0")
        {
            if (_holdPosition is null) _holdPosition = _position;
            else if (_holdPosition is { } held && _position is { } current && held.Kind == current.Kind)
            {
                var dx = current.X - held.X;
                var dy = current.Y - held.Y;
                if (Math.Sqrt(dx * dx + dy * dy) > HoldDriftMm)
                    Fail($"Позиция изменилась во время паузы ({held.X:0.###}; {held.Y:0.###} → {current.X:0.###}; {current.Y:0.###}). Продолжение небезопасно.");
            }
        }
        else if (!_state.StartsWith("Hold", StringComparison.Ordinal)) _holdPosition = null;

        if (_state.StartsWith("Alarm", StringComparison.OrdinalIgnoreCase)) Fail("Контроллер в состоянии Alarm.");
        Monitor.PulseAll(_gate);
    }

    private static bool TryParsePair(string line, int start, out double x, out double y)
    {
        x = 0;
        y = 0;
        var end = line.IndexOfAny(new[] { '|', '>' }, start);
        if (end < 0) end = line.Length;
        var parts = line.Substring(start, end - start).Split(',');
        return parts.Length >= 2 &&
            double.TryParse(parts[0], NumberStyles.Float, CultureInfo.InvariantCulture, out x) &&
            double.TryParse(parts[1], NumberStyles.Float, CultureInfo.InvariantCulture, out y);
    }

    private void Fail(string message)
    {
        _failure ??= message;
        Monitor.PulseAll(_gate);
    }

    private void ThrowIfStopped()
    {
        if (_cancelled) throw new OperationCanceledException();
        if (_failure is not null) throw new StreamFailureException(_failure);
    }

    private bool IsHeld() => _userPaused || _state.StartsWith("Hold", StringComparison.Ordinal);

    private static bool IsBusyState(string state) =>
        state.StartsWith("Run", StringComparison.Ordinal) || state.StartsWith("Jog", StringComparison.Ordinal) ||
        state.StartsWith("Home", StringComparison.Ordinal) || state.StartsWith("Hold", StringComparison.Ordinal) ||
        state.StartsWith("Door", StringComparison.Ordinal);

    private static int DwellMs(string line)
    {
        var match = DwellTime.Match(line.Replace(" ", ""));
        return match.Success && double.TryParse(match.Groups[1].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var seconds)
            ? (int)Math.Min(120_000, seconds * 1000)
            : 0;
    }

    private void CheckLiveness()
    {
        var job = _job;
        if (job is null) return;
        var busy = _userPaused || (IsBusyState(_state) && ElapsedMs(_lastStatusAt) < 2000);
        if (busy)
        {
            _lastProgressAt = Now();
            return;
        }
        if (_inFlight.Count == 0) return;
        var head = _inFlight.Peek();
        var allowance = job.AckTimeoutMs + DwellMs(Describe(head.Index));
        if (ElapsedMs(_lastProgressAt) > allowance)
            Fail($"Контроллер не подтвердил строку «{Describe(head.Index)}» за {allowance / 1000} с.");
    }

    // ---- выполняется в потоке отправки ----

    private StreamSummary Execute(StreamJob job)
    {
        var marks = new HashSet<int>(job.Marks);
        for (var index = 0; index < job.Lines.Length; index++)
        {
            if (marks.Contains(index)) Checkpoint(job, index);
            var line = job.Lines[index];
            var bytes = line.Length + 1;
            var buffered = job.Buffered[index] && bytes <= job.Budget;
            if (buffered) WaitUntil(() => _used + bytes <= job.Budget && _inFlight.Count < MaxInFlightLines);
            else WaitUntil(() => _inFlight.Count == 0);
            Send(job, line, index);
            if (!buffered) WaitUntil(() => _inFlight.Count == 0);
        }
        WaitUntil(() => _inFlight.Count == 0);
        lock (_gate) return new StreamSummary(_acknowledged, job.Lines.Length);
    }

    /// <summary>Граница безопасного продолжения: всё предыдущее выполнено контроллером, перо поднято.</summary>
    private void Checkpoint(StreamJob job, int mark)
    {
        WaitUntil(() => _inFlight.Count == 0);
        if (mark > 0 && !Dwell.IsMatch(job.Lines[mark - 1].Replace(" ", "")))
        {
            // ok на G4 приходит после опустошения планировщика.
            Send(job, "G4P0.01", -1);
            WaitUntil(() => _inFlight.Count == 0);
        }
        _emit("stream", new { streamId = job.StreamId, kind = "checkpoint", mark });
    }

    private void Send(StreamJob job, string line, int index)
    {
        WaitUntil(() => !IsHeld());
        var data = Encoding.ASCII.GetBytes(line + "\n");
        lock (_gate)
        {
            ThrowIfStopped();
            _inFlight.Enqueue((index, data.Length));
            _used += data.Length;
            if (_inFlight.Count == 1) _lastProgressAt = Now();
        }
        WriteBytes(job, data, "строку G-code");
    }

    private void SendRealtime(StreamJob job, byte value)
    {
        try { _write(new[] { value }, job.ConnectionId).Wait(1000); }
        catch { /* опрос состояния необязателен */ }
    }

    private void WriteBytes(StreamJob job, byte[] data, string what)
    {
        try
        {
            var task = _write(data, job.ConnectionId);
            if (!task.Wait(WriteTimeoutMs))
                throw new TimeoutException($"запись не завершилась за {WriteTimeoutMs / 1000} с");
        }
        catch (Exception exception)
        {
            lock (_gate)
            {
                if (_cancelled) throw new OperationCanceledException();
                var inner = exception is AggregateException aggregate ? aggregate.GetBaseException() : exception;
                Fail($"Не удалось записать {what}: {inner.Message}");
                ThrowIfStopped();
            }
            throw;
        }
    }

    private void WaitUntil(Func<bool> condition)
    {
        var job = _job!;
        while (true)
        {
            var poll = false;
            lock (_gate)
            {
                ThrowIfStopped();
                if (condition()) return;
                Monitor.Wait(_gate, 40);
                ThrowIfStopped();
                if (condition()) return;
                CheckLiveness();
                ThrowIfStopped();
                if (ElapsedMs(_lastPollAt) >= StatusPollMs)
                {
                    _lastPollAt = Now();
                    poll = true;
                }
            }
            if (poll) SendRealtime(job, 0x3F);
        }
    }
}
